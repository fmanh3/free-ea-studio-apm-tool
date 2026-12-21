import dotenv from "dotenv";
import { assertSeedAllowedForEnvironment } from "../services/securityEngine";
import { createPgDatabase, runPendingMigrations, seedDatabase } from "./index";

async function main(): Promise<void> {
  dotenv.config({ quiet: true });
  assertSeedAllowedForEnvironment({
    appEnv: process.env.APP_ENV,
    allowProductionSeed: process.env.ALLOW_PRODUCTION_SEED
  });
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL saknas. Ange DATABASE_URL i miljön innan db:seed körs.");
  }

  const sqlDb = createPgDatabase({ connectionString: databaseUrl });
  try {
    const mig = await runPendingMigrations(sqlDb);
    await seedDatabase(sqlDb);
    console.log(
      `[db:seed] PostgreSQL migration & seed completed (applied: ${mig.appliedVersions.length}, skipped: ${mig.skippedVersions.length}).`
    );
  } finally {
    await sqlDb.close();
  }
}

main().catch((err) => {
  console.error("[db:seed] Failed:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
