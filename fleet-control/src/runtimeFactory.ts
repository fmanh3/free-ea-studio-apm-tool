import dotenv from "dotenv";
import path from "path";
import { createPgDatabase, type SqlDatabase } from "./db/database";
import { runPendingMigrations } from "./db/migrator";
import { createFleetRepo, type FleetRepo } from "./db/fleetRepo";
import { createMetadataGcpTokenProvider } from "./adapters/gcpAccessToken";
import { createNeonProjectAdapter } from "./adapters/neonProjectAdapter";
import { createPostgresLogicalDbAdapter } from "./adapters/postgresLogicalDbAdapter";
import { createGcpSecretManagerAdapter } from "./adapters/gcpSecretManagerAdapter";
import { createCloudRunV2Adapter } from "./adapters/cloudRunV2Adapter";
import { createGcsArchiveAdapter } from "./adapters/gcsArchiveAdapter";
import { createTargetInstanceDbOperator } from "./adapters/targetInstanceDbOperator";
import { createOidcJwksVerifier, type OidcTokenVerifier } from "./adapters/oidcJwksVerifier";
import { createFleetEngine, type FleetEngine } from "./services/fleetEngine";
import type { DatabaseDriverType, DatabaseProvisionerPort } from "./ports/fleetPorts";

export interface FleetRuntimeBundle {
  sqlDb: SqlDatabase | null;
  repo: FleetRepo | null;
  engine: FleetEngine | null;
  oidcVerifier: OidcTokenVerifier;
  dbDriver: DatabaseDriverType;
  adminEmails: string[];
  brokerPrivateKey: string;
  reaperBearerToken: string;
  defaultReleaseSha: string;
}

/**
 * Wires PostgreSQL, DatabaseProvisionerPort, Secret Manager, Cloud Run v2, GCS Archive,
 * and OIDC verifier from environment variables for server.ts and cli.ts.
 */
export async function createFleetRuntimeFromEnv(): Promise<FleetRuntimeBundle> {
  dotenv.config();

  const dbUrl = (process.env.CONTROL_DATABASE_URL || process.env.DATABASE_URL || "").trim();
  const dbDriver: DatabaseDriverType =
    process.env.FLEET_DB_DRIVER === "postgres-logical-db" ? "postgres-logical-db" : "neon-project";
  const adminEmails = (process.env.CONTROL_ADMIN_EMAILS || "")
    .split(",")
    .map(e => e.trim().toLowerCase())
    .filter(Boolean);
  const brokerPrivateKey = (process.env.AUTH_BROKER_PRIVATE_KEY || "").trim();
  const reaperBearerToken = (process.env.REAPER_BEARER_TOKEN || "").trim();
  const defaultReleaseSha = (process.env.FLEET_DEFAULT_RELEASE_SHA || "").trim().toLowerCase();

  const oidcVerifier = createOidcJwksVerifier({
    issuer: process.env.OIDC_ISSUER,
    audience: process.env.OIDC_AUDIENCE || process.env.GOOGLE_CLIENT_ID,
    jwksUri: process.env.OIDC_JWKS_URI
  });

  if (!dbUrl) {
    return {
      sqlDb: null,
      repo: null,
      engine: null,
      oidcVerifier,
      dbDriver,
      adminEmails,
      brokerPrivateKey,
      reaperBearerToken,
      defaultReleaseSha
    };
  }

  const sqlDb = createPgDatabase({ connectionString: dbUrl });
  await runPendingMigrations(sqlDb, {
    migrationsDir: path.resolve(__dirname, "db/migrations")
  });
  const repo = createFleetRepo(sqlDb);

  const adminConnUrl = (process.env.FLEET_POSTGRES_ADMIN_URL || dbUrl).trim();
  const dbProvisioner: DatabaseProvisionerPort =
    dbDriver === "postgres-logical-db"
      ? createPostgresLogicalDbAdapter({
          adminBaseUrl: adminConnUrl,
          executor: adminConnUrl === dbUrl ? sqlDb : createPgDatabase({ connectionString: adminConnUrl })
        })
      : createNeonProjectAdapter({
          apiKey: process.env.NEON_API_KEY || "",
          orgId: process.env.NEON_ORG_ID,
          regionId: process.env.NEON_REGION_ID || "aws-eu-central-1"
        });

  const gcpProjectId = (process.env.GCP_PROJECT_ID || "").trim();
  const gcpRegion = (process.env.GCP_REGION || "europe-west1").trim();
  const tokenProvider = createMetadataGcpTokenProvider();

  const secretStore = createGcpSecretManagerAdapter({
    projectId: gcpProjectId,
    tokenProvider
  });
  const computeProvisioner = createCloudRunV2Adapter({
    projectId: gcpProjectId,
    region: gcpRegion,
    tokenProvider
  });
  const archiveStorage = createGcsArchiveAdapter({
    bucketName: (process.env.FLEET_ARCHIVE_BUCKET || "").trim(),
    tokenProvider
  });
  const targetDbOperator = createTargetInstanceDbOperator();

  const engine = createFleetEngine({
    repo,
    dbProvisioner,
    secretStore,
    computeProvisioner,
    archiveStorage,
    targetDbOperator,
    config: {
      imageRepo: (process.env.FLEET_APP_IMAGE_REPO || "").trim(),
      runtimeServiceAccountEmail: (process.env.FLEET_RUNTIME_SA_EMAIL || "").trim(),
      authBrokerUrl: (process.env.AUTH_BROKER_URL || "").trim(),
      authBrokerPublicKey: (process.env.AUTH_BROKER_PUBLIC_KEY || "").trim()
    }
  });

  return {
    sqlDb,
    repo,
    engine,
    oidcVerifier,
    dbDriver,
    adminEmails,
    brokerPrivateKey,
    reaperBearerToken,
    defaultReleaseSha
  };
}
