import dotenv from "dotenv";
import fs from "fs/promises";
import path from "path";
import {
  createPgDatabase,
  decodeSnapshotBuffer,
  encodeSnapshotGzip,
  exportPortableSnapshot,
  restorePortableSnapshot,
  runPendingMigrations
} from "./index";

function parseCliArgs(argv: string[]): {
  command: string;
  outPath: string;
  inPath: string;
  instanceId: string;
  replace: boolean;
  confirmProductionReplace: boolean;
} {
  const [command = "", ...rest] = argv;
  let outPath = "";
  let inPath = "";
  let instanceId = process.env.INSTANCE_ID || "";
  let replace = false;
  let confirmProductionReplace = false;

  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    if (arg === "--out" && rest[i + 1]) {
      outPath = rest[i + 1];
      i += 1;
    } else if (arg === "--in" && rest[i + 1]) {
      inPath = rest[i + 1];
      i += 1;
    } else if (arg === "--instance-id" && rest[i + 1]) {
      instanceId = rest[i + 1];
      i += 1;
    } else if (arg === "--replace") {
      replace = true;
    } else if (arg === "--confirm-production-replace") {
      confirmProductionReplace = true;
    }
  }

  return { command, outPath, inPath, instanceId, replace, confirmProductionReplace };
}

async function main(): Promise<void> {
  dotenv.config({ quiet: true });
  const parsed = parseCliArgs(process.argv.slice(2));
  const databaseUrl = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL_UNPOOLED eller DATABASE_URL saknas i miljön.");
  }

  const sqlDb = createPgDatabase({ connectionString: databaseUrl });
  try {
    if (parsed.command === "backup") {
      if (!parsed.outPath) {
        throw new Error("Ange utfil med --out <fil.json.gz>.");
      }
      const snapshot = await exportPortableSnapshot(sqlDb, {
        sourceInstanceId: parsed.instanceId || null
      });
      const absOut = path.resolve(parsed.outPath);
      await fs.mkdir(path.dirname(absOut), { recursive: true });
      const payload = absOut.endsWith(".gz")
        ? encodeSnapshotGzip(snapshot)
        : Buffer.from(JSON.stringify(snapshot, null, 2), "utf8");
      await fs.writeFile(absOut, payload);
      console.log(
        `[db:backup] Wrote portable snapshot '${absOut}' (sha256=${snapshot.manifest.sha256.slice(0, 12)}, metamodel=${snapshot.manifest.metamodelVersion}).`
      );
      return;
    }

    if (parsed.command === "restore") {
      if (!parsed.inPath) {
        throw new Error("Ange infil med --in <fil.json.gz>.");
      }
      const rawBuf = await fs.readFile(path.resolve(parsed.inPath));
      const envelope = decodeSnapshotBuffer(rawBuf);
      await runPendingMigrations(sqlDb);
      const result = await restorePortableSnapshot(sqlDb, envelope, {
        mode: parsed.replace ? "replace" : "empty-only",
        appEnv: process.env.APP_ENV,
        confirmProductionReplace:
          parsed.confirmProductionReplace || process.env.CONFIRM_PRODUCTION_REPLACE === "true"
      });
      console.log(
        `[db:restore] Restored ${result.totalRowsRestored} rows across ${result.restoredTables.length} tables (metamodel=${result.metamodelVersion}).`
      );
      return;
    }

    throw new Error("Okänt kommando. Använd: backup --out <fil> | restore --in <fil>");
  } finally {
    await sqlDb.close();
  }
}

main().catch(err => {
  console.error("[snapshotCli] Failed:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
