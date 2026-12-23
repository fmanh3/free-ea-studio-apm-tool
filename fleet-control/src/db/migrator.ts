import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import type { SqlDatabase, SqlExecutor } from "./database";

export const DEFAULT_MIGRATIONS_DIR = path.resolve(__dirname, "migrations");

const MIGRATION_FILE_PATTERN = /^\d{4}_[a-z0-9_]+\.sql$/i;

export interface AppliedMigrationsResult {
  appliedVersions: string[];
  skippedVersions: string[];
}

export function computeMigrationChecksum(migrationSql: string): string {
  return crypto.createHash("sha256").update(migrationSql, "utf8").digest("hex");
}

async function ensureFleetMigrationTables(db: SqlExecutor): Promise<void> {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS fleet_schema_migrations (
      version TEXT PRIMARY KEY,
      checksum TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

export async function runPendingMigrations(
  db: SqlDatabase,
  options: { migrationsDir?: string } = {}
): Promise<AppliedMigrationsResult> {
  const migrationsDir = options.migrationsDir ?? DEFAULT_MIGRATIONS_DIR;
  let entries: string[] = [];
  try {
    entries = await fs.readdir(migrationsDir);
  } catch (err) {
    const nodeErr = err as NodeJS.ErrnoException;
    if (nodeErr.code !== "ENOENT") {
      throw err;
    }
  }

  const sqlFiles = entries
    .filter(entry => MIGRATION_FILE_PATTERN.test(entry))
    .sort((a, b) => a.localeCompare(b, "en"));

  const files = await Promise.all(
    sqlFiles.map(async fileName => {
      const sql = await fs.readFile(path.join(migrationsDir, fileName), "utf8");
      return {
        version: fileName.slice(0, -4),
        sql,
        checksum: computeMigrationChecksum(sql)
      };
    })
  );

  await ensureFleetMigrationTables(db);

  return db.withTransaction(async tx => {
    const existingRes = await tx.query<{ version: string; checksum: string }>(
      "SELECT version, checksum FROM fleet_schema_migrations ORDER BY version ASC"
    );
    const existing = new Map(existingRes.rows.map(r => [r.version, r.checksum]));
    const appliedVersions: string[] = [];
    const skippedVersions: string[] = [];

    for (const migration of files) {
      const prevChecksum = existing.get(migration.version);
      if (prevChecksum !== undefined) {
        if (prevChecksum !== migration.checksum) {
          throw new Error(`Migreringsfil ${migration.version} ändrades efter applicering.`);
        }
        skippedVersions.push(migration.version);
        continue;
      }

      await tx.exec(migration.sql);
      await tx.query("INSERT INTO fleet_schema_migrations (version, checksum) VALUES ($1, $2)", [
        migration.version,
        migration.checksum
      ]);
      appliedVersions.push(migration.version);
    }

    return { appliedVersions, skippedVersions };
  });
}

export interface FleetDatabaseReadinessReport {
  ready: boolean;
  databaseConnected: boolean;
  appliedVersions: string[];
  pendingVersions: string[];
  error?: string;
}

export async function checkFleetDatabaseReadiness(
  db: SqlDatabase | null | undefined,
  options: { migrationsDir?: string } = {}
): Promise<FleetDatabaseReadinessReport> {
  if (!db) {
    return {
      ready: false,
      databaseConnected: false,
      appliedVersions: [],
      pendingVersions: [],
      error: "Databasanslutning saknas (DATABASE_URL är inte konfigurerad)."
    };
  }

  const migrationsDir = options.migrationsDir ?? DEFAULT_MIGRATIONS_DIR;
  let diskVersions: string[] = [];
  try {
    const entries = await fs.readdir(migrationsDir);
    diskVersions = entries
      .filter(entry => MIGRATION_FILE_PATTERN.test(entry))
      .sort((a, b) => a.localeCompare(b, "en"))
      .map(f => f.slice(0, -4));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ready: false,
      databaseConnected: false,
      appliedVersions: [],
      pendingVersions: [],
      error: `Kunde inte läsa migreringskatalog: ${msg}`
    };
  }

  try {
    await db.query("SELECT 1 AS ok");
    const appliedRes = await db.query<{ version: string }>(
      "SELECT version FROM fleet_schema_migrations ORDER BY version ASC"
    );
    const appliedVersions = appliedRes.rows.map(r => r.version);
    const appliedSet = new Set(appliedVersions);
    const pendingVersions = diskVersions.filter(v => !appliedSet.has(v));
    const ready = pendingVersions.length === 0;
    return {
      ready,
      databaseConnected: true,
      appliedVersions,
      pendingVersions,
      ...(ready ? {} : { error: `Väntande SQL-migreringar: ${pendingVersions.join(", ")}` })
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ready: false,
      databaseConnected: false,
      appliedVersions: [],
      pendingVersions: diskVersions,
      error: msg
    };
  }
}
