import crypto from "crypto";
import fs from "fs";
import path from "path";
import type { SqlDatabase } from "../db/database";
import type { TargetInstanceDbOperatorPort } from "../ports/fleetPorts";

interface BackendDbModule {
  createPgDatabase: (opts: { connectionString: string }) => SqlDatabase;
  runPendingMigrations: (db: SqlDatabase) => Promise<{ appliedVersions: string[] }>;
  seedDatabase: (db: SqlDatabase, options?: { appEnv?: string }) => Promise<unknown>;
  exportPortableSnapshot: (db: SqlDatabase, opts: { sourceInstanceId?: string | null }) => Promise<unknown>;
  encodeSnapshotGzip: (snapshot: unknown) => Buffer;
  restorePortableSnapshot: (
    db: SqlDatabase,
    gzBuffer: Buffer,
    opts?: { mode?: "empty-only" | "replace"; appEnv?: string | null }
  ) => Promise<unknown>;
}

export interface TargetInstanceDbOperatorOptions {
  backendDistDir?: string;
  openDatabase?: (unpooledUrl: string) => SqlDatabase;
}

export function createTargetInstanceDbOperator(
  options: TargetInstanceDbOperatorOptions = {}
): TargetInstanceDbOperatorPort {
  const backendDistDir = path.resolve(
    options.backendDistDir || path.resolve(__dirname, "../../../backend/dist/db")
  );

  function loadBackendDb(): BackendDbModule {
    const indexPath = path.join(backendDistDir, "index.js");
    if (!fs.existsSync(indexPath)) {
      throw new Error(
        `Byggd backend-databasmodul saknas på '${indexPath}'. Kör 'npm --prefix backend run build' först.`
      );
    }
    return require(indexPath) as BackendDbModule;
  }

  async function withTargetDb<T>(
    unpooledUrl: string,
    fn: (dbMod: BackendDbModule, sqlDb: SqlDatabase) => Promise<T>
  ): Promise<T> {
    const dbMod = loadBackendDb();
    const ownsConnection = !options.openDatabase;
    const sqlDb = options.openDatabase
      ? options.openDatabase(unpooledUrl)
      : dbMod.createPgDatabase({ connectionString: unpooledUrl });
    try {
      return await fn(dbMod, sqlDb);
    } finally {
      if (ownsConnection) {
        await sqlDb.close();
      }
    }
  }

  return {
    async initializeSchema(input) {
      return withTargetDb(input.unpooledUrl, async (dbMod, sqlDb) => {
        const mig = await dbMod.runPendingMigrations(sqlDb);
        if (input.seedMode === "sample-landscape") {
          if (input.appEnv === "production") {
            throw new Error("sample-landscape seed är förbjuden i APP_ENV=production (ADR 0023).");
          }
          await dbMod.seedDatabase(sqlDb, { appEnv: input.appEnv });
        } else if (input.seedMode === "archive-snapshot") {
          if (!input.snapshotGzBuffer) {
            throw new Error("snapshotGzBuffer krävs för seedMode='archive-snapshot'.");
          }
          await dbMod.restorePortableSnapshot(sqlDb, input.snapshotGzBuffer, {
            mode: "empty-only",
            appEnv: input.appEnv
          });
        }
        return { appliedMigrations: mig.appliedVersions };
      });
    },

    async exportSnapshotGzip(input) {
      return withTargetDb(input.unpooledUrl, async (dbMod, sqlDb) => {
        const snapshot = await dbMod.exportPortableSnapshot(sqlDb, {
          sourceInstanceId: input.sourceInstanceId
        });
        const gzBuffer = dbMod.encodeSnapshotGzip(snapshot);
        const sha256 = crypto.createHash("sha256").update(gzBuffer).digest("hex");
        return { gzBuffer, sha256 };
      });
    },

    async runMigrations(input) {
      return withTargetDb(input.unpooledUrl, async (dbMod, sqlDb) => {
        const mig = await dbMod.runPendingMigrations(sqlDb);
        return { appliedMigrations: mig.appliedVersions };
      });
    }
  };
}
