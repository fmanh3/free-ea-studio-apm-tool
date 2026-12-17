import dotenv from "dotenv";
import fs from "node:fs/promises";
import path from "node:path";
import {
  createPgDatabase,
  exportFirestoreToSnapshot,
  importFirestoreSnapshotToPostgres,
  runPendingMigrations,
  verifyFirestoreMigration,
  type FirestoreExportSnapshot
} from "../src/db";

interface CliArgs {
  projectId: string;
  databaseId: string;
  backupPath?: string;
  fromSnapshotPath?: string;
  verifyOnly: boolean;
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {
    projectId: process.env.GOOGLE_CLOUD_PROJECT || "joakim-hansson-lab",
    databaseId: "(default)",
    verifyOnly: false
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--project" && argv[i + 1]) {
      args.projectId = argv[++i];
    } else if (token === "--database" && argv[i + 1]) {
      args.databaseId = argv[++i];
    } else if (token === "--backup" && argv[i + 1]) {
      args.backupPath = argv[++i];
    } else if (token === "--from-snapshot" && argv[i + 1]) {
      args.fromSnapshotPath = argv[++i];
    } else if (token === "--verify-only") {
      args.verifyOnly = true;
    }
  }
  return args;
}

async function main(): Promise<void> {
  dotenv.config();
  const args = parseArgs(process.argv.slice(2));
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL saknas. Ange DATABASE_URL innan migrering körs.");
  }

  // Stage 1: Export Firestore (or load pre-exported backup JSON snapshot)
  let snapshot: FirestoreExportSnapshot;
  if (args.fromSnapshotPath) {
    const raw = await fs.readFile(path.resolve(args.fromSnapshotPath), "utf8");
    snapshot = JSON.parse(raw) as FirestoreExportSnapshot;
    console.log(
      `[migrate-firestore] Stage 1 loaded snapshot (${args.fromSnapshotPath}):`,
      JSON.stringify(snapshot.counts)
    );
  } else {
    snapshot = await exportFirestoreToSnapshot({
      projectId: args.projectId,
      databaseId: args.databaseId,
      backupPath: args.backupPath
    });
    console.log(
      `[migrate-firestore] Stage 1 exported Firestore project '${args.projectId}':`,
      JSON.stringify(snapshot.counts)
    );
  }

  const sqlDb = createPgDatabase({ connectionString: databaseUrl });
  try {
    await runPendingMigrations(sqlDb);

    // Stage 2: Transactional PostgreSQL import
    if (!args.verifyOnly) {
      const imported = await importFirestoreSnapshotToPostgres(sqlDb, snapshot);
      console.log("[migrate-firestore] Stage 2 imported:", JSON.stringify(imported));
    }

    // Stage 3: Verification of imported rows and FK integrity
    const verification = await verifyFirestoreMigration(sqlDb, snapshot);
    console.log("[migrate-firestore] Stage 3 verification:", JSON.stringify(verification));
    if (!verification.verified) {
      throw new Error("Migreringsverifiering misslyckades: saknade rader eller trasiga referenser.");
    }
  } finally {
    await sqlDb.close();
  }
}

main().catch(err => {
  console.error("[migrate-firestore] Failed:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
