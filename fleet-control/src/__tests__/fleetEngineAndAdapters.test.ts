import { describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";
import path from "path";
import zlib from "zlib";
import { PGlite } from "@electric-sql/pglite";
import { createPgliteDatabase, createPgDatabase } from "../db/database";
import { runPendingMigrations } from "../db/migrator";
import { createFleetRepo } from "../db/fleetRepo";
import { createFleetEngine, FleetValidationError } from "../services/fleetEngine";
import { createNeonProjectAdapter } from "../adapters/neonProjectAdapter";
import { createPostgresLogicalDbAdapter } from "../adapters/postgresLogicalDbAdapter";
import {
  createGcpSecretManagerAdapter,
  getInstanceSecretIds
} from "../adapters/gcpSecretManagerAdapter";
import { createCloudRunV2Adapter } from "../adapters/cloudRunV2Adapter";
import { createGcsArchiveAdapter } from "../adapters/gcsArchiveAdapter";
import { createTargetInstanceDbOperator } from "../adapters/targetInstanceDbOperator";
import type {
  ArchiveStoragePort,
  ComputeProvisionerPort,
  DatabaseProvisionerPort,
  ProvisionedDatabase,
  SecretStorePort,
  TargetInstanceDbOperatorPort
} from "../ports/fleetPorts";

const SHA_1 = "1111111111111111111111111111111111111111";
const SHA_2 = "2222222222222222222222222222222222222222";
const ARCHIVE_BUCKET = "fleet-archive-test-bucket";
const RUNTIME_SA = "free-apm-instance-runtime-sa@example.iam.gserviceaccount.com";

function createTestAdapters() {
  const provisionedDbs = new Map<string, ProvisionedDatabase>();
  const deletedDbs: string[] = [];
  const savedSecrets = new Map<string, Map<string, string>>();
  const deletedSecretInstances: string[] = [];
  const deployedServices = new Map<
    string,
    {
      releaseSha: string;
      allowPublicAccess: boolean;
      hasSharedPasswordSecret: boolean;
      serviceUrl: string;
    }
  >();
  const deletedServices: string[] = [];
  const archives = new Map<string, { buffer: Buffer; sha256: string }>();
  const initializedSchemas: Array<{ instanceId: string; seedMode: string }> = [];
  const snapshotContentByUrl = new Map<string, string>();
  const migratedUrls: string[] = [];
  const readinessByUrl = new Map<string, { ok: boolean; releaseSha?: string }>();

  let failCloudRunOnInstance: string | null = null;
  let failArchiveUploadOnce = false;
  let failReadyOnUrl: string | null = null;

  const dbProvisioner: DatabaseProvisionerPort = {
    driver: "neon-project",
    async provisionDatabase(instanceId) {
      const db: ProvisionedDatabase = {
        driver: "neon-project",
        pooledUrl: `postgresql://pool/${instanceId}?sslmode=require`,
        unpooledUrl: `postgresql://direct/${instanceId}?sslmode=require`,
        providerMeta: { neonProjectId: `proj-${instanceId}` }
      };
      provisionedDbs.set(instanceId, db);
      snapshotContentByUrl.set(db.unpooledUrl, `state-${instanceId}`);
      return db;
    },
    async deprovisionDatabase(instanceId) {
      provisionedDbs.delete(instanceId);
      deletedDbs.push(instanceId);
    }
  };

  const secretStore: SecretStorePort = {
    async ensureInstanceSecrets(input) {
      const ids = getInstanceSecretIds(input.instanceId, Boolean(input.sharedPassword));
      const map = new Map<string, string>();
      map.set(ids.databaseUrlSecretId, input.databaseUrl);
      map.set(ids.databaseUrlUnpooledSecretId, input.databaseUrlUnpooled);
      map.set(ids.sessionSecretId, input.sessionSecret);
      if (input.sharedPassword && ids.sharedPasswordSecretId) {
        map.set(ids.sharedPasswordSecretId, input.sharedPassword);
      }
      savedSecrets.set(input.instanceId, map);
      return ids;
    },
    async readSecretVersion(secretId) {
      for (const map of savedSecrets.values()) {
        if (map.has(secretId)) {
          return map.get(secretId) ?? null;
        }
      }
      return null;
    },
    async deleteInstanceSecrets(instanceId) {
      savedSecrets.delete(instanceId);
      deletedSecretInstances.push(instanceId);
    }
  };

  const computeProvisioner: ComputeProvisionerPort = {
    async deployService(input) {
      if (failCloudRunOnInstance === input.instanceId) {
        throw new Error(`Simulated Cloud Run failure for ${input.instanceId}`);
      }
      const serviceUrl = `https://free-apm-${input.instanceId}.run.app`;
      deployedServices.set(input.instanceId, {
        releaseSha: input.releaseSha,
        allowPublicAccess: input.allowPublicAccess,
        hasSharedPasswordSecret: Boolean(input.secretRefs.sharedPasswordSecretId),
        serviceUrl
      });
      readinessByUrl.set(serviceUrl, {
        ok: failReadyOnUrl !== serviceUrl,
        releaseSha: input.releaseSha
      });
      return {
        serviceName: `free-apm-${input.instanceId}`,
        serviceUrl
      };
    },
    async setPublicInvokerAccess(instanceId, enabled) {
      const existing = deployedServices.get(instanceId);
      if (existing) {
        existing.allowPublicAccess = enabled;
      }
    },
    async deleteService(instanceId) {
      deployedServices.delete(instanceId);
      deletedServices.push(instanceId);
    }
  };

  const archiveStorage: ArchiveStoragePort = {
    async uploadArchive(objectPath, gzBuffer) {
      if (failArchiveUploadOnce) {
        failArchiveUploadOnce = false;
        throw new Error("Simulated GCS archive upload outage");
      }
      const sha256 = crypto.createHash("sha256").update(gzBuffer).digest("hex");
      const gcsUri = `gs://${ARCHIVE_BUCKET}/${objectPath}`;
      archives.set(gcsUri, { buffer: Buffer.from(gzBuffer), sha256 });
      return { gcsUri, sha256, byteSize: gzBuffer.byteLength };
    },
    async downloadArchive(gcsUri) {
      const entry = archives.get(gcsUri);
      if (!entry) {
        throw new Error(`Archive not found: ${gcsUri}`);
      }
      return entry.buffer;
    }
  };

  const targetDbOperator: TargetInstanceDbOperatorPort = {
    async initializeSchema(input) {
      initializedSchemas.push({ instanceId: input.instanceId, seedMode: input.seedMode });
      if (input.seedMode === "archive-snapshot" && input.snapshotGzBuffer) {
        snapshotContentByUrl.set(
          input.unpooledUrl,
          zlib.gunzipSync(input.snapshotGzBuffer).toString("utf8")
        );
      }
      return { appliedMigrations: ["0001_init", "0004_broker_ticket_nonces"] };
    },
    async exportSnapshotGzip(input) {
      const content = snapshotContentByUrl.get(input.unpooledUrl) || `snapshot:${input.sourceInstanceId}`;
      const gzBuffer = zlib.gzipSync(Buffer.from(content, "utf8"));
      const sha256 = crypto.createHash("sha256").update(gzBuffer).digest("hex");
      return { gzBuffer, sha256 };
    },
    async runMigrations(input) {
      migratedUrls.push(input.unpooledUrl);
      return { appliedMigrations: [] };
    }
  };

  const fetchImpl: typeof fetch = async (input) => {
    const urlStr = String(input);
    const parsed = new URL(urlStr);
    const origin = parsed.origin;
    const statusInfo = readinessByUrl.get(origin);
    if (!statusInfo || !statusInfo.ok) {
      return new Response(JSON.stringify({ ready: false }), {
        status: 503,
        headers: { "Content-Type": "application/json" }
      });
    }
    if (parsed.pathname === "/readyz") {
      return new Response(
        JSON.stringify({ ready: true, releaseSha: statusInfo.releaseSha }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (parsed.pathname === "/api/config") {
      return new Response(
        JSON.stringify({ releaseSha: statusInfo.releaseSha }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    return new Response("Not Found", { status: 404 });
  };

  return {
    dbProvisioner,
    secretStore,
    computeProvisioner,
    archiveStorage,
    targetDbOperator,
    fetchImpl,
    provisionedDbs,
    deletedDbs,
    savedSecrets,
    deletedSecretInstances,
    deployedServices,
    deletedServices,
    archives,
    initializedSchemas,
    snapshotContentByUrl,
    migratedUrls,
    setFailCloudRunOnInstance(id: string | null) {
      failCloudRunOnInstance = id;
    },
    setFailArchiveUploadOnce(flag: boolean) {
      failArchiveUploadOnce = flag;
    },
    setFailReadyOnUrl(url: string | null) {
      failReadyOnUrl = url;
    }
  };
}

describe("Del 2 (#281): Fleet Control Engine, Lifecycle & Adapters", () => {
  it("enforces reserved canonical instance guards, naming prefixes, and ephem vs cust rules", async () => {
    const db = createPgliteDatabase(new PGlite());
    await runPendingMigrations(db);
    let currentTime = new Date("2026-12-23T09:00:00Z");
    const adapters = createTestAdapters();

    const engine = createFleetEngine({
      repo: createFleetRepo(db),
      dbProvisioner: adapters.dbProvisioner,
      secretStore: adapters.secretStore,
      computeProvisioner: adapters.computeProvisioner,
      archiveStorage: adapters.archiveStorage,
      targetDbOperator: adapters.targetDbOperator,
      fetchImpl: adapters.fetchImpl,
      now: () => currentTime,
      config: {
        imageRepo: "europe-west1-docker.pkg.dev/example-proj/repo/free-apm-app",
        runtimeServiceAccountEmail: RUNTIME_SA,
        authBrokerUrl: "https://control.example.org",
        authBrokerPublicKey: "pk-ed25519-base64",
        archiveBucketPrefix: "customer-archives",
        readinessDelayMs: 0,
        readinessMaxAttempts: 2
      }
    });

    try {
      for (const reserved of ["dev", "prod", "control"]) {
        await assert.rejects(
          () =>
            engine.provisionInstance({
              instanceId: reserved,
              kind: "customer",
              displayName: "Canonical",
              allowedDomains: ["example.org"],
              releaseSha: SHA_1,
              actorEmail: "admin@example.org"
            }),
          FleetValidationError
        );
      }

      await assert.rejects(
        () =>
          engine.provisionInstance({
            instanceId: "cust-bad-ttl-check",
            kind: "ephemeral",
            displayName: "Wrong prefix",
            allowedDomains: ["example.org"],
            releaseSha: SHA_1,
            actorEmail: "admin@example.org"
          }),
        FleetValidationError
      );

      await assert.rejects(
        () =>
          engine.provisionInstance({
            instanceId: "ephem-too-short",
            kind: "ephemeral",
            displayName: "Too short TTL",
            allowedDomains: ["example.org"],
            ttlHours: 0.1,
            releaseSha: SHA_1,
            actorEmail: "admin@example.org"
          }),
        FleetValidationError
      );

      await assert.rejects(
        () =>
          engine.provisionInstance({
            instanceId: "cust-no-domains",
            kind: "customer",
            displayName: "No domains",
            allowedDomains: [],
            releaseSha: SHA_1,
            actorEmail: "admin@example.org"
          }),
        FleetValidationError
      );

      await assert.rejects(
        () =>
          engine.provisionInstance({
            instanceId: "cust-seed",
            kind: "customer",
            displayName: "Seed blocked in cust",
            allowedDomains: ["example.org"],
            seedMode: "sample-landscape",
            releaseSha: SHA_1,
            actorEmail: "admin@example.org"
          }),
        FleetValidationError
      );
    } finally {
      await db.close();
    }
  });

  it("provisions ephem-* with default 8h TTL, rolls back leaked resources on deploy failure, extends TTL, and reaps expired ephem-* cleanly", async () => {
    const db = createPgliteDatabase(new PGlite());
    await runPendingMigrations(db);
    let nowMs = Date.parse("2026-12-23T09:00:00Z");
    const adapters = createTestAdapters();

    const engine = createFleetEngine({
      repo: createFleetRepo(db),
      dbProvisioner: adapters.dbProvisioner,
      secretStore: adapters.secretStore,
      computeProvisioner: adapters.computeProvisioner,
      archiveStorage: adapters.archiveStorage,
      targetDbOperator: adapters.targetDbOperator,
      fetchImpl: adapters.fetchImpl,
      now: () => new Date(nowMs),
      config: {
        imageRepo: "europe-west1-docker.pkg.dev/example-proj/repo/free-apm-app",
        runtimeServiceAccountEmail: RUNTIME_SA,
        authBrokerUrl: "https://control.example.org",
        authBrokerPublicKey: "pk-ed25519-base64",
        archiveBucketPrefix: "customer-archives",
        readinessDelayMs: 0,
        readinessMaxAttempts: 2
      }
    });

    try {
      // Failed deploy during provisioning cleans up leaked DB and secrets
      adapters.setFailCloudRunOnInstance("ephem-broken");
      await assert.rejects(
        () =>
          engine.provisionInstance({
            instanceId: "ephem-broken",
            kind: "ephemeral",
            displayName: "Broken Ephem",
            allowedDomains: ["example.org"],
            releaseSha: SHA_1,
            actorEmail: "admin@example.org"
          }),
        /Simulated Cloud Run failure/
      );
      adapters.setFailCloudRunOnInstance(null);
      assert.equal(adapters.provisionedDbs.has("ephem-broken"), false);
      assert.equal(adapters.savedSecrets.has("ephem-broken"), false);

      // Provision valid short-lived and longer-lived ephem instances
      const ephemShort = await engine.provisionInstance({
        instanceId: "ephem-pr-281",
        kind: "ephemeral",
        displayName: "PR 281 Preview",
        allowedDomains: ["example.org"],
        seedMode: "sample-landscape",
        enableTestPassword: true,
        releaseSha: SHA_1,
        actorEmail: "admin@example.org"
      });
      assert.equal(ephemShort.instance.status, "active");
      assert.equal(ephemShort.instance.appEnv, "staging");
      assert.ok(ephemShort.generatedTestPassword);
      assert.equal(adapters.deployedServices.get("ephem-pr-281")?.hasSharedPasswordSecret, true);

      const ephemLong = await engine.provisionInstance({
        instanceId: "ephem-long",
        kind: "ephemeral",
        displayName: "Longer Preview",
        allowedDomains: ["example.org"],
        ttlHours: 24,
        releaseSha: SHA_1,
        actorEmail: "admin@example.org"
      });

      // Extend ephem-long TTL by +12h -> 36h total from original expiry
      const extended = await engine.extendEphemeralTtl("ephem-long", 12, "admin@example.org");
      assert.ok(
        Date.parse(extended.expiresAt!) > Date.parse(ephemLong.instance.expiresAt!)
      );

      // Advance clock 9 hours: ephem-pr-281 (default 8h) expires, ephem-long remains active
      nowMs += 9 * 3_600_000;
      const reapSummary = await engine.reapExpiredInstances("reaper@system");
      assert.deepEqual(reapSummary.cleanedInstanceIds, ["ephem-pr-281"]);
      assert.equal(reapSummary.failed.length, 0);

      // Ephemeral cleanup NEVER writes long-term customer archive snapshots
      assert.equal(adapters.archives.size, 0);
      assert.equal(adapters.deployedServices.has("ephem-pr-281"), false);
      assert.equal(adapters.provisionedDbs.has("ephem-pr-281"), false);
      assert.equal(adapters.savedSecrets.has("ephem-pr-281"), false);
      assert.equal(adapters.deployedServices.has("ephem-long"), true);

      const afterReap = await engine.getInstance("ephem-pr-281");
      assert.equal(afterReap?.status, "expired_cleaned");
    } finally {
      await db.close();
    }
  });

  it("supports cust-* suspend/resume, archive-first offboarding safety, re-hydrate restore, and wave rollout with automatic rollback", async () => {
    const db = createPgliteDatabase(new PGlite());
    await runPendingMigrations(db);
    let nowMs = Date.parse("2026-12-23T10:00:00Z");
    const adapters = createTestAdapters();

    const engine = createFleetEngine({
      repo: createFleetRepo(db),
      dbProvisioner: adapters.dbProvisioner,
      secretStore: adapters.secretStore,
      computeProvisioner: adapters.computeProvisioner,
      archiveStorage: adapters.archiveStorage,
      targetDbOperator: adapters.targetDbOperator,
      fetchImpl: adapters.fetchImpl,
      now: () => new Date(nowMs),
      config: {
        imageRepo: "europe-west1-docker.pkg.dev/example-proj/repo/free-apm-app",
        runtimeServiceAccountEmail: RUNTIME_SA,
        authBrokerUrl: "https://control.example.org",
        authBrokerPublicKey: "pk-ed25519-base64",
        archiveBucketPrefix: "customer-archives",
        readinessDelayMs: 0,
        readinessMaxAttempts: 2
      }
    });

    try {
      const custNordInput: Parameters<typeof engine.provisionInstance>[0] & {
        rootAdminEmail?: string;
      } = {
        instanceId: "cust-nord",
        kind: "customer",
        displayName: "Kund Nord",
        allowedDomains: ["example.org"],
        releaseChannel: "stable",
        releaseSha: SHA_1,
        actorEmail: "admin@example.org",
        rootAdminEmail: "kund-root@example.org"
      };
      const custNord = await engine.provisionInstance(custNordInput);
      assert.equal(custNord.instance.appEnv, "production");
      assert.equal(adapters.deployedServices.get("cust-nord")?.hasSharedPasswordSecret, false);
      adapters.snapshotContentByUrl.set("postgresql://direct/cust-nord?sslmode=require", "kund-nord-important-data");

      const custSydInput: Parameters<typeof engine.provisionInstance>[0] & {
        rootAdminEmail?: string;
      } = {
        instanceId: "cust-syd",
        kind: "customer",
        displayName: "Kund Syd",
        allowedDomains: ["example.org"],
        releaseChannel: "stable",
        releaseSha: SHA_1,
        actorEmail: "admin@example.org",
        rootAdminEmail: "kund-root@example.org"
      };
      await engine.provisionInstance(custSydInput);

      // Suspend & resume toggles public Cloud Run invoker access cleanly
      const suspended = await engine.suspendInstance("cust-nord", "admin@example.org");
      assert.equal(suspended.status, "suspended");
      assert.equal(adapters.deployedServices.get("cust-nord")?.allowPublicAccess, false);
      const resumed = await engine.resumeInstance("cust-nord", "admin@example.org");
      assert.equal(resumed.status, "active");
      assert.equal(adapters.deployedServices.get("cust-nord")?.allowPublicAccess, true);

      // Wave rollout where cust-syd fails readiness -> cust-syd rolls back automatically to SHA_1
      adapters.setFailReadyOnUrl("https://free-apm-cust-syd.run.app");
      const rollout = await engine.rolloutChannel({
        channel: "stable",
        targetSha: SHA_2,
        actorEmail: "admin@example.org",
        batchSize: 1
      });
      assert.equal(rollout.rolledBack.includes("cust-syd"), true);
      const sydAfter = await engine.getInstance("cust-syd");
      assert.equal(sydAfter?.currentReleaseSha, SHA_1);
      adapters.setFailReadyOnUrl(null);

      // Clean rollout updates both active stable instances to SHA_2 and takes pre-deploy backups
      const cleanRollout = await engine.rolloutChannel({
        channel: "stable",
        targetSha: SHA_2,
        actorEmail: "admin@example.org",
        batchSize: 2
      });
      assert.deepEqual(cleanRollout.updated.sort(), ["cust-nord", "cust-syd"]);
      assert.equal(cleanRollout.rolledBack.length, 0);

      // If GCS archive upload fails during offboarding, customer DB/service MUST remain untouched
      adapters.setFailArchiveUploadOnce(true);
      await assert.rejects(
        () => engine.offboardCustomerInstance("cust-nord", "admin@example.org"),
        /Simulated GCS archive upload outage/
      );
      assert.equal(adapters.provisionedDbs.has("cust-nord"), true);
      assert.equal(adapters.deployedServices.has("cust-nord"), true);

      // Successful offboarding uploads verified .json.gz, then deletes Cloud Run + secrets + DB
      const offboarded = await engine.offboardCustomerInstance("cust-nord", "admin@example.org");
      assert.equal(offboarded.status, "decommissioned");
      assert.ok(offboarded.archiveGcsUri?.startsWith(`gs://${ARCHIVE_BUCKET}/customer-archives/cust-nord/`));
      assert.ok(offboarded.archiveSha256);
      assert.equal(adapters.provisionedDbs.has("cust-nord"), false);
      assert.equal(adapters.deployedServices.has("cust-nord"), false);
      assert.equal(adapters.savedSecrets.has("cust-nord"), false);

      // Re-hydrate restores customer data directly from GCS archive into fresh DB & Cloud Run
      const rehydrated = await engine.rehydrateCustomerInstance({
        instanceId: "cust-nord",
        releaseSha: SHA_2,
        actorEmail: "admin@example.org"
      });
      assert.equal(rehydrated.status, "active");
      assert.equal(adapters.deployedServices.has("cust-nord"), true);
      assert.equal(
        adapters.snapshotContentByUrl.get("postgresql://direct/cust-nord?sslmode=require"),
        "kund-nord-important-data"
      );

      const audits = await engine.listAuditEvents("cust-nord");
      const eventTypes = audits.map(a => a.eventType);
      assert.ok(eventTypes.includes("OFFBOARDED_ARCHIVED"));
      assert.ok(eventTypes.includes("REHYDRATED"));
    } finally {
      await db.close();
    }
  });

  it("verifies Neon, Postgres logical DB, Secret Manager, Cloud Run v2, GCS Archive, and real TargetDB adapters", async () => {
    // 1. Neon Project Adapter HTTP contract
    const neonCalls: Array<{ method: string; url: string }> = [];
    const neonAdapter = createNeonProjectAdapter({
      apiKey: "neon-api-key-test",
      orgId: "org-test-1",
      fetchImpl: async (url, init) => {
        neonCalls.push({ method: String(init?.method || "GET"), url: String(url) });
        if (String(init?.method) === "POST") {
          return new Response(
            JSON.stringify({
              project: { id: "neon-proj-123" },
              connection_uris: [
                {
                  connection_uri: "postgresql://neondb_owner:pw@ep-x-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require",
                  connection_parameters: { host: "ep-x-pooler.eu-central-1.aws.neon.tech" }
                },
                {
                  connection_uri: "postgresql://neondb_owner:pw@ep-x.eu-central-1.aws.neon.tech/neondb?sslmode=require",
                  connection_parameters: { host: "ep-x.eu-central-1.aws.neon.tech" }
                }
              ]
            }),
            { status: 201, headers: { "Content-Type": "application/json" } }
          );
        }
        if (String(init?.method) === "DELETE") {
          return new Response(null, { status: 404 });
        }
        return new Response("{}", { status: 200 });
      }
    });
    const neonDb = await neonAdapter.provisionDatabase("ephem-test");
    assert.ok(new URL(neonDb.pooledUrl).hostname.includes("-pooler."));
    assert.equal(new URL(neonDb.unpooledUrl).hostname.includes("-pooler."), false);
    assert.equal(neonDb.providerMeta.neonProjectId, "neon-proj-123");
    await neonAdapter.deprovisionDatabase("ephem-test", neonDb.providerMeta);
    assert.equal(neonCalls[1]?.method, "DELETE");

    // 2. Postgres Logical DB Adapter SQL contract (+ optional live PG test)
    const executedSql: string[] = [];
    const mockAdminExecutor = {
      async query() {
        return { rows: [], rowCount: 0 };
      },
      async exec(sql: string) {
        executedSql.push(sql);
      }
    };
    const logicalAdapter = createPostgresLogicalDbAdapter({
      adminBaseUrl: "postgresql://postgres:adminpw@db.example.org:5432/postgres?sslmode=require",
      executor: mockAdminExecutor
    });
    const logicalDb = await logicalAdapter.provisionDatabase("cust-nord");
    const parsedLogical = new URL(logicalDb.pooledUrl);
    assert.equal(parsedLogical.host, "db.example.org:5432");
    assert.ok(parsedLogical.pathname.startsWith("/apm_inst_cust_nord_"));
    assert.ok(executedSql.some(sql => sql.includes("CREATE ROLE")));
    assert.ok(executedSql.some(sql => sql.includes("CREATE DATABASE")));
    assert.ok(executedSql.some(sql => sql.includes("REVOKE ALL ON DATABASE")));
    await logicalAdapter.deprovisionDatabase("cust-nord", logicalDb.providerMeta);
    assert.ok(executedSql.some(sql => sql.includes("DROP DATABASE IF EXISTS")));
    assert.ok(executedSql.some(sql => sql.includes("DROP ROLE IF EXISTS")));

    if (process.env.DATABASE_URL) {
      const liveAdminDb = createPgDatabase({ connectionString: process.env.DATABASE_URL });
      try {
        const liveAdapter = createPostgresLogicalDbAdapter({
          adminBaseUrl: process.env.DATABASE_URL,
          executor: liveAdminDb
        });
        const liveProv = await liveAdapter.provisionDatabase("ephem-ci-pg");
        const tenantConn = createPgDatabase({ connectionString: liveProv.unpooledUrl });
        const check = await tenantConn.query<{ ok: number }>("SELECT 1 AS ok");
        assert.equal(Number(check.rows[0]?.ok), 1);
        await tenantConn.close();
        await liveAdapter.deprovisionDatabase("ephem-ci-pg", liveProv.providerMeta);
      } finally {
        await liveAdminDb.close();
      }
    }

    // 3. Secret Manager, Cloud Run v2, and GCS Archive HTTP contracts
    const gcpRequests: Array<{ method: string; url: string }> = [];
    let gcsStoredPayload: Buffer | null = null;
    const mockFetch: typeof fetch = async (url, init) => {
      const urlStr = String(url);
      const parsedUrl = new URL(urlStr);
      const method = String(init?.method || "GET").toUpperCase();
      gcpRequests.push({ method, url: urlStr });
      if (parsedUrl.hostname === "secretmanager.googleapis.com") {
        if (method === "GET" && parsedUrl.pathname.endsWith(":access")) {
          return new Response(
            JSON.stringify({ payload: { data: Buffer.from("secret-val", "utf8").toString("base64") } }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response(JSON.stringify({ name: "ok" }), { status: 200 });
      }
      if (parsedUrl.hostname === "run.googleapis.com") {
        if (parsedUrl.pathname.includes("/operations/")) {
          return new Response(
            JSON.stringify({ done: true, response: { uri: "https://free-apm-cust-nord.run.app" } }),
            { status: 200 }
          );
        }
        if (parsedUrl.pathname.endsWith(":setIamPolicy")) {
          return new Response(JSON.stringify({ bindings: [] }), { status: 200 });
        }
        if (method === "POST" || method === "PATCH") {
          return new Response(
            JSON.stringify({ name: "projects/p/locations/europe-west1/operations/op-1" }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ uri: "https://free-apm-cust-nord.run.app" }), { status: 200 });
      }
      if (parsedUrl.hostname === "storage.googleapis.com") {
        if (method === "POST") {
          gcsStoredPayload = Buffer.from(init?.body as Uint8Array);
          return new Response(JSON.stringify({ name: "customer-archives/cust-nord/a.json.gz" }), { status: 200 });
        }
        return new Response(gcsStoredPayload ? new Uint8Array(gcsStoredPayload) : new Uint8Array(), { status: 200 });
      }
      return new Response("Not Found", { status: 404 });
    };

    const tokenProvider = async () => "mock-gcp-token";
    const smAdapter = createGcpSecretManagerAdapter({
      projectId: "example-proj",
      fetchImpl: mockFetch,
      tokenProvider
    });
    const refs = await smAdapter.ensureInstanceSecrets({
      instanceId: "cust-nord",
      databaseUrl: "postgresql://pool",
      databaseUrlUnpooled: "postgresql://direct",
      sessionSecret: "sess-123",
      accessorServiceAccountEmail: RUNTIME_SA
    });
    assert.equal(refs.databaseUrlSecretId, "apm-inst-cust-nord-db-url");
    assert.equal(await smAdapter.readSecretVersion(refs.databaseUrlSecretId), "secret-val");
    assert.ok(gcpRequests.some(r => r.url.includes(":setIamPolicy")));

    const crAdapter = createCloudRunV2Adapter({
      projectId: "example-proj",
      region: "europe-west1",
      fetchImpl: mockFetch,
      tokenProvider,
      pollIntervalMs: 0
    });
    const deployed = await crAdapter.deployService({
      instanceId: "cust-nord",
      appEnv: "production",
      imageUri: "europe-west1-docker.pkg.dev/example-proj/repo/free-apm-app:1111",
      releaseSha: SHA_1,
      runtimeServiceAccountEmail: RUNTIME_SA,
      allowedDomains: ["example.org"],
      authBrokerUrl: "https://control.example.org",
      authBrokerPublicKey: "pk",
      secretRefs: refs,
      allowPublicAccess: true
    });
    assert.equal(deployed.serviceUrl, "https://free-apm-cust-nord.run.app");

    const gcsAdapter = createGcsArchiveAdapter({
      bucketName: ARCHIVE_BUCKET,
      fetchImpl: mockFetch,
      tokenProvider
    });
    const payload = Buffer.from("gzip-bytes-test");
    const uploaded = await gcsAdapter.uploadArchive("customer-archives/cust-nord/a.json.gz", payload);
    const downloaded = await gcsAdapter.downloadArchive(uploaded.gcsUri);
    assert.equal(Buffer.compare(downloaded, payload), 0);

    // 4. TargetInstanceDbOperator real integration against backend/dist/db + PGlite
    const sourceTarget = createPgliteDatabase(new PGlite());
    const restoredTarget = createPgliteDatabase(new PGlite());
    const backendPkgRoot = path.resolve(__dirname, "../../../backend");
    const operator = createTargetInstanceDbOperator({
      backendDistDir: path.join(backendPkgRoot, "dist", "db"),
      openDatabase: url => {
        if (url === "pglite://source") return sourceTarget;
        if (url === "pglite://restored") return restoredTarget;
        throw new Error(`Unexpected URL: ${url}`);
      }
    });
    const initRes = await operator.initializeSchema({
      unpooledUrl: "pglite://source",
      instanceId: "ephem-real",
      appEnv: "staging",
      seedMode: "sample-landscape"
    });
    assert.ok(initRes.appliedMigrations.length >= 4);
    const exported = await operator.exportSnapshotGzip({
      unpooledUrl: "pglite://source",
      sourceInstanceId: "ephem-real"
    });
    assert.equal(exported.gzBuffer[0], 0x1f);
    assert.equal(exported.gzBuffer[1], 0x8b);

    await operator.initializeSchema({
      unpooledUrl: "pglite://restored",
      instanceId: "cust-restored",
      appEnv: "production",
      seedMode: "archive-snapshot",
      snapshotGzBuffer: exported.gzBuffer
    });
  });
});
