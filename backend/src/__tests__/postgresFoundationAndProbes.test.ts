import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "fs/promises";
import os from "os";
import path from "path";
import type { AddressInfo } from "net";
import { PGlite } from "@electric-sql/pglite";
import { createAppBundle } from "../app";
import { startServer } from "../server";
import {
  createPgDatabase,
  createPgliteDatabase,
  type SqlDatabase
} from "../db/database";
import {
  DEFAULT_MIGRATIONS_DIR,
  MigrationChecksumMismatchError,
  checkDatabaseReadiness,
  runPendingMigrations
} from "../db/migrator";

async function copyBaselineMigrations(targetDir: string): Promise<string[]> {
  const entries = (await fs.readdir(DEFAULT_MIGRATIONS_DIR))
    .filter((f) => /^\d{4}_[a-z0-9_]+\.sql$/i.test(f))
    .sort((a, b) => a.localeCompare(b, "en"));
  for (const file of entries) {
    await fs.copyFile(path.join(DEFAULT_MIGRATIONS_DIR, file), path.join(targetDir, file));
  }
  return entries.map((f) => f.slice(0, -4));
}

describe("Epic 3 Del 1: PostgreSQL foundation, migrator & liveness/readiness probes (#171)", () => {
  it("fails fast when requireDatabase is enabled without sqlDb/DATABASE_URL (ADR 0004)", async () => {
    assert.throws(
      () => createAppBundle({ requireDatabase: true }),
      /Databasanslutning/
    );

    await assert.rejects(
      () =>
        startServer({
          port: 0,
          requireDatabase: true,
          databaseUrl: ""
        }),
      /Databasanslutning saknas/
    );
  });

  it("separates /livez (200 without DB) and /readyz (503 without DB -> 200 after migration -> 503 on metamodel mismatch & closed DB)", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "free-apm-mig-"));
    const baselineVersions = await copyBaselineMigrations(tmpDir);
    const latestBaselineVersion = baselineVersions[baselineVersions.length - 1];

    // 1. /livez returns 200 and /readyz returns 503 when no DB is configured
    const noDbBundle = createAppBundle({ migrationsDir: tmpDir });
    const noDbServer = await new Promise<ReturnType<typeof noDbBundle.app.listen>>((resolve) => {
      const s = noDbBundle.app.listen(0, () => resolve(s));
    });
    try {
      const addr = noDbServer.address() as AddressInfo;
      const baseUrl = `http://127.0.0.1:${addr.port}`;

      const liveRes = await fetch(`${baseUrl}/livez`);
      assert.equal(liveRes.status, 200);

      const healthRes = await fetch(`${baseUrl}/healthz`);
      assert.equal(healthRes.status, 200);

      const readyRes = await fetch(`${baseUrl}/readyz`);
      assert.equal(readyRes.status, 503);
      const readyBody = (await readyRes.json()) as { ready: boolean; databaseConnected: boolean };
      assert.equal(readyBody.ready, false);
      assert.equal(readyBody.databaseConnected, false);
    } finally {
      await new Promise<void>((resolve) => noDbServer.close(() => resolve()));
      await noDbBundle.closeResources();
    }

    // 2. Real database lifecycle with PGlite
    const db = createPgliteDatabase(new PGlite());
    const bundle = createAppBundle({ sqlDb: db, migrationsDir: tmpDir, requireDatabase: true });
    const server = await new Promise<ReturnType<typeof bundle.app.listen>>((resolve) => {
      const s = bundle.app.listen(0, () => resolve(s));
    });

    try {
      const addr = server.address() as AddressInfo;
      const baseUrl = `http://127.0.0.1:${addr.port}`;

      // Before migrations: /readyz must return 503
      const preMigRes = await fetch(`${baseUrl}/readyz`);
      assert.equal(preMigRes.status, 503);

      // Run pending migrations idempotently
      const firstRun = await runPendingMigrations(db, { migrationsDir: tmpDir });
      assert.deepEqual(firstRun.appliedVersions, baselineVersions);
      assert.equal(firstRun.appliedVersions.includes("0005_metamodel_v2_trefoil_lcm_and_provenance"), true);
      assert.equal(firstRun.appliedVersions.includes("0006_metamodel_v3_capability_lifecycle"), true);
      assert.deepEqual(firstRun.skippedVersions, []);

      const secondRun = await runPendingMigrations(db, { migrationsDir: tmpDir });
      assert.deepEqual(secondRun.appliedVersions, []);
      assert.deepEqual(secondRun.skippedVersions, baselineVersions);

      // After baseline migration: /readyz returns 200
      const readyRes = await fetch(`${baseUrl}/readyz`);
      assert.equal(readyRes.status, 200);
      const readyJson = (await readyRes.json()) as {
        ready: boolean;
        schemaVersion: string;
        metamodelVersion: number;
        pendingMigrations: string[];
      };
      assert.equal(readyJson.ready, true);
      assert.equal(readyJson.schemaVersion, latestBaselineVersion);
      assert.equal(readyJson.metamodelVersion, 4);
      assert.deepEqual(readyJson.pendingMigrations, []);

      // ADR 0016: Non-metamodel migration (index-only) blocks /readyz until applied,
      // then succeeds WITHOUT altering system_metadata.metamodel_version
      await fs.writeFile(
        path.join(tmpDir, "9999_index_only.sql"),
        "CREATE INDEX IF NOT EXISTS idx_system_metadata_updated_at ON system_metadata (updated_at);\n",
        "utf8"
      );
      const unappliedMigRes = await fetch(`${baseUrl}/readyz`);
      assert.equal(unappliedMigRes.status, 503);
      const unappliedBody = (await unappliedMigRes.json()) as {
        pendingMigrations: string[];
        metamodelVersion: number;
      };
      assert.deepEqual(unappliedBody.pendingMigrations, ["9999_index_only"]);
      assert.equal(unappliedBody.metamodelVersion, 4);

      const thirdRun = await runPendingMigrations(db, { migrationsDir: tmpDir });
      assert.deepEqual(thirdRun.appliedVersions, ["9999_index_only"]);

      const afterIndexRes = await fetch(`${baseUrl}/readyz`);
      assert.equal(afterIndexRes.status, 200);
      const afterIndexJson = (await afterIndexRes.json()) as {
        schemaVersion: string;
        metamodelVersion: number;
      };
      assert.equal(afterIndexJson.schemaVersion, "9999_index_only");
      assert.equal(afterIndexJson.metamodelVersion, 4);

      // ADR 0016: Metamodel version mismatch triggers 503 even when zero migrations are pending
      await db.query("UPDATE system_metadata SET value = '999' WHERE key = 'metamodel_version'");
      const mismatchRes = await fetch(`${baseUrl}/readyz`);
      assert.equal(mismatchRes.status, 503);
      const mismatchJson = (await mismatchRes.json()) as {
        ready: boolean;
        pendingMigrations: string[];
        metamodelVersion: number;
        expectedMetamodelVersion: number;
      };
      assert.equal(mismatchJson.ready, false);
      assert.deepEqual(mismatchJson.pendingMigrations, []);
      assert.equal(mismatchJson.metamodelVersion, 999);
      assert.equal(mismatchJson.expectedMetamodelVersion, 4);

      // Tampering with an already-applied migration checksum must throw
      await fs.writeFile(
        path.join(tmpDir, "9999_index_only.sql"),
        "CREATE INDEX IF NOT EXISTS idx_system_metadata_updated_at ON system_metadata (updated_at); -- modified\n",
        "utf8"
      );
      await assert.rejects(
        () => runPendingMigrations(db, { migrationsDir: tmpDir }),
        MigrationChecksumMismatchError
      );

      // Closing the database must turn /readyz into 503 while /livez remains 200
      await db.close();
      const closedReadyRes = await fetch(`${baseUrl}/readyz`);
      assert.equal(closedReadyRes.status, 503);
      const closedLiveRes = await fetch(`${baseUrl}/livez`);
      assert.equal(closedLiveRes.status, 200);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await bundle.closeResources();
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("verifies migrations and readiness against PostgreSQL when DATABASE_URL is configured (CI postgres:17-alpine)", async () => {
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) {
      return;
    }

    const schemaName = `test_foundation_${Date.now()}`;
    const adminDb: SqlDatabase = createPgDatabase({ connectionString: databaseUrl });
    await adminDb.exec(`CREATE SCHEMA IF NOT EXISTS ${schemaName}`);

    const pgDb = createPgDatabase({ connectionString: databaseUrl, searchPath: schemaName });
    try {
      const preReport = await checkDatabaseReadiness(pgDb);
      assert.equal(preReport.ready, false);
      assert.equal(preReport.databaseConnected, true);

      const migrationRes = await runPendingMigrations(pgDb);
      assert.equal(migrationRes.appliedVersions.includes("0001_initial_schema"), true);
      assert.equal(migrationRes.appliedVersions.includes("0005_metamodel_v2_trefoil_lcm_and_provenance"), true);
      assert.equal(migrationRes.appliedVersions.includes("0006_metamodel_v3_capability_lifecycle"), true);

      const postReport = await checkDatabaseReadiness(pgDb);
      assert.equal(postReport.ready, true);
      assert.equal(postReport.metamodelVersion, 4);
      assert.deepEqual(postReport.pendingMigrations, []);
    } finally {
      await pgDb.close();
      await adminDb.exec(`DROP SCHEMA IF EXISTS ${schemaName} CASCADE`);
      await adminDb.close();
    }
  });
});
