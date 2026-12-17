import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import { METAMODEL_VERSION } from "../../../shared";
import type { SqlDatabase, SqlExecutor } from "./database";

export const DEFAULT_MIGRATIONS_DIR = path.resolve(__dirname, "migrations");

const MIGRATION_FILE_PATTERN = /^\d{4}_[a-z0-9_]+\.sql$/i;

export interface MigrationFile {
  version: string;
  fileName: string;
  filePath: string;
  sql: string;
  checksum: string;
}

export interface AppliedMigrationsResult {
  appliedVersions: string[];
  skippedVersions: string[];
}

export interface DatabaseReadinessReport {
  ready: boolean;
  status: "ready" | "not_ready";
  reason?: string;
  databaseConnected: boolean;
  schemaVersion: string | null;
  expectedSchemaVersion: string | null;
  pendingMigrations: string[];
  metamodelVersion: number | null;
  expectedMetamodelVersion: number;
}

export class MigrationChecksumMismatchError extends Error {
  constructor(version: string) {
    super(`Migreringsfil ${version} har ändrats efter att den applicerades (checksum mismatch).`);
    this.name = "MigrationChecksumMismatchError";
  }
}

export function computeMigrationChecksum(migrationSql: string): string {
  return crypto.createHash("sha256").update(migrationSql, "utf8").digest("hex");
}

/**
 * Ensures schema_migrations and system_metadata control tables exist.
 * Both tables are intentionally separate so structural schema migrations
 * (ADR 0016) are tracked independently from METAMODEL_VERSION.
 */
export async function ensureMigrationTables(db: SqlExecutor): Promise<void> {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      checksum TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS system_metadata (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

export async function listMigrationFiles(
  migrationsDir: string = DEFAULT_MIGRATIONS_DIR
): Promise<MigrationFile[]> {
  let entries: string[];
  try {
    entries = await fs.readdir(migrationsDir);
  } catch (err) {
    const nodeErr = err as NodeJS.ErrnoException;
    if (nodeErr.code === "ENOENT") {
      return [];
    }
    throw err;
  }

  const sqlFiles = entries
    .filter((entry) => MIGRATION_FILE_PATTERN.test(entry))
    .sort((a, b) => a.localeCompare(b, "en"));

  const files: MigrationFile[] = [];
  for (const fileName of sqlFiles) {
    const filePath = path.join(migrationsDir, fileName);
    const sql = await fs.readFile(filePath, "utf8");
    const version = fileName.slice(0, -4);
    files.push({
      version,
      fileName,
      filePath,
      sql,
      checksum: computeMigrationChecksum(sql)
    });
  }
  return files;
}

/**
 * Applies all unapplied SQL migrations inside a single transaction and records
 * checksums in schema_migrations.
 */
export async function runPendingMigrations(
  db: SqlDatabase,
  options: { migrationsDir?: string } = {}
): Promise<AppliedMigrationsResult> {
  const migrationsDir = options.migrationsDir ?? DEFAULT_MIGRATIONS_DIR;
  const migrationFiles = await listMigrationFiles(migrationsDir);

  await ensureMigrationTables(db);

  return db.withTransaction(async (tx) => {
    const existingResult = await tx.query<{ version: string; checksum: string }>(
      "SELECT version, checksum FROM schema_migrations ORDER BY version ASC"
    );
    const existingByVersion = new Map<string, string>();
    for (const row of existingResult.rows) {
      existingByVersion.set(row.version, row.checksum);
    }

    const appliedVersions: string[] = [];
    const skippedVersions: string[] = [];

    for (const migration of migrationFiles) {
      const appliedChecksum = existingByVersion.get(migration.version);
      if (appliedChecksum !== undefined) {
        if (appliedChecksum !== migration.checksum) {
          throw new MigrationChecksumMismatchError(migration.version);
        }
        skippedVersions.push(migration.version);
        continue;
      }

      await tx.exec(migration.sql);
      await tx.query(
        "INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)",
        [migration.version, migration.checksum]
      );
      appliedVersions.push(migration.version);
    }

    return { appliedVersions, skippedVersions };
  });
}

/**
 * Evaluates /readyz readiness per ADR 0004 and ADR 0016:
 * 1) PostgreSQL responds to SELECT 1
 * 2) Zero pending SQL migrations remain compared to migrationsDir
 * 3) system_metadata.metamodel_version matches expectedMetamodelVersion
 */
export async function checkDatabaseReadiness(
  db: SqlDatabase | null | undefined,
  options: { migrationsDir?: string; expectedMetamodelVersion?: number } = {}
): Promise<DatabaseReadinessReport> {
  const migrationsDir = options.migrationsDir ?? DEFAULT_MIGRATIONS_DIR;
  const expectedMetamodelVersion = options.expectedMetamodelVersion ?? METAMODEL_VERSION;

  const migrationFiles = await listMigrationFiles(migrationsDir);
  const expectedVersions = migrationFiles.map((file) => file.version);
  const expectedSchemaVersion =
    expectedVersions.length > 0 ? expectedVersions[expectedVersions.length - 1] : null;

  if (!db) {
    return {
      ready: false,
      status: "not_ready",
      reason: "Databasanslutning saknas.",
      databaseConnected: false,
      schemaVersion: null,
      expectedSchemaVersion,
      pendingMigrations: expectedVersions,
      metamodelVersion: null,
      expectedMetamodelVersion
    };
  }

  try {
    await db.query("SELECT 1 AS ok");
  } catch {
    return {
      ready: false,
      status: "not_ready",
      reason: "Databasen svarar inte på anslutningskontroll.",
      databaseConnected: false,
      schemaVersion: null,
      expectedSchemaVersion,
      pendingMigrations: expectedVersions,
      metamodelVersion: null,
      expectedMetamodelVersion
    };
  }

  try {
    const appliedResult = await db.query<{ version: string }>(
      "SELECT version FROM schema_migrations ORDER BY version ASC"
    );
    const appliedVersions = appliedResult.rows.map((row) => row.version);
    const appliedSet = new Set(appliedVersions);
    const pendingMigrations = expectedVersions.filter((version) => !appliedSet.has(version));
    const schemaVersion =
      appliedVersions.length > 0 ? appliedVersions[appliedVersions.length - 1] : null;

    const metaResult = await db.query<{ value: string }>(
      "SELECT value FROM system_metadata WHERE key = 'metamodel_version'"
    );
    const rawMetamodelVersion = metaResult.rows[0]?.value;
    const parsedMetamodelVersion =
      rawMetamodelVersion !== undefined ? Number.parseInt(rawMetamodelVersion, 10) : null;
    const metamodelVersion =
      parsedMetamodelVersion !== null && Number.isFinite(parsedMetamodelVersion)
        ? parsedMetamodelVersion
        : null;

    if (pendingMigrations.length > 0) {
      return {
        ready: false,
        status: "not_ready",
        reason: `Oaplicerade migreringar saknas i databasen (${pendingMigrations.join(", ")}).`,
        databaseConnected: true,
        schemaVersion,
        expectedSchemaVersion,
        pendingMigrations,
        metamodelVersion,
        expectedMetamodelVersion
      };
    }

    if (metamodelVersion !== expectedMetamodelVersion) {
      return {
        ready: false,
        status: "not_ready",
        reason: `Metamodellversion i databasen (${metamodelVersion ?? "saknas"}) matchar inte applikationens version (${expectedMetamodelVersion}).`,
        databaseConnected: true,
        schemaVersion,
        expectedSchemaVersion,
        pendingMigrations: [],
        metamodelVersion,
        expectedMetamodelVersion
      };
    }

    return {
      ready: true,
      status: "ready",
      databaseConnected: true,
      schemaVersion,
      expectedSchemaVersion,
      pendingMigrations: [],
      metamodelVersion,
      expectedMetamodelVersion
    };
  } catch {
    return {
      ready: false,
      status: "not_ready",
      reason: "Migrerings- eller metamodelltabeller saknas eller kan inte läsas.",
      databaseConnected: true,
      schemaVersion: null,
      expectedSchemaVersion,
      pendingMigrations: expectedVersions,
      metamodelVersion: null,
      expectedMetamodelVersion
    };
  }
}
