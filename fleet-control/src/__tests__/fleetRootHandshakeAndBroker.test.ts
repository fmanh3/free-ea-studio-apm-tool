import { describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";
import path from "path";
import type { AddressInfo } from "node:net";
import { createRequire } from "node:module";
import type express from "express";
import { PGlite } from "@electric-sql/pglite";
import { createPgliteDatabase, type SqlDatabase } from "../db/database";
import { runPendingMigrations } from "../db/migrator";
import { createFleetRepo } from "../db/fleetRepo";
import { createFleetEngine } from "../services/fleetEngine";
import { getInstanceSecretIds } from "../adapters/gcpSecretManagerAdapter";
import { createCloudRunV2Adapter } from "../adapters/cloudRunV2Adapter";
import { createTargetInstanceDbOperator } from "../adapters/targetInstanceDbOperator";
import { createFleetControlApp } from "../app";
import { generateBrokerKeyPair } from "../adapters/brokerSigner";
import { runFleetCli } from "../cli";
import {
  OidcVerificationError,
  type OidcTokenVerifier,
  type VerifiedOidcClaims
} from "../adapters/oidcJwksVerifier";
import type {
  ArchiveStoragePort,
  ComputeProvisionerPort,
  DatabaseProvisionerPort,
  ProvisionedDatabase,
  SecretStorePort
} from "../ports/fleetPorts";

const nodeRequire = createRequire(__filename);

const SHA_1 = "1111111111111111111111111111111111111111";
const RUNTIME_SA = "free-apm-instance-runtime-sa@example.iam.gserviceaccount.com";
const ARCHIVE_BUCKET = "fleet-archive-test-bucket";
const MIGRATIONS_DIR = path.resolve(__dirname, "../../src/db/migrations");
const PUBLIC_DIR = path.resolve(__dirname, "../../public");
const BACKEND_DIST_DB_INDEX = path.resolve(__dirname, "../../../backend/dist/db/index.js");
const BACKEND_DIST_APP = path.resolve(__dirname, "../../../backend/dist/app.js");

interface TargetAppBundle {
  app: express.Express;
  closeResources: () => Promise<void>;
}

interface BackendAppModule {
  createAppBundle: (options: {
    nodeEnv?: string;
    appEnv?: string;
    instanceId?: string;
    releaseSha?: string;
    sessionSecret?: string;
    allowedDomains?: string[];
    authBrokerPublicKey?: string;
    authBrokerIssuer?: string;
    sqlDb?: SqlDatabase;
    serveStatic?: boolean;
  }) => TargetAppBundle;
}

function loadTargetAppModule(): BackendAppModule {
  return nodeRequire(BACKEND_DIST_APP) as BackendAppModule;
}

interface ProvisionInputWithRoot {
  instanceId: string;
  kind: "ephemeral" | "customer";
  displayName: string;
  allowedDomains: string[];
  releaseSha: string;
  releaseChannel?: "pinned" | "canary" | "stable";
  ttlHours?: number;
  seedMode?: "empty" | "sample-landscape" | "archive-snapshot";
  snapshotGzBuffer?: Buffer;
  enableTestPassword?: boolean;
  actorEmail: string;
  rootAdminEmail?: string;
}

function createFakeOidcVerifier(): OidcTokenVerifier {
  const tokenMap = new Map<string, VerifiedOidcClaims>([
    [
      "token-admin",
      {
        sub: "sub-admin",
        email: "admin@example.org",
        emailVerified: true,
        name: "Plattformsadmin",
        issuer: "https://accounts.google.com",
        audience: "control-client-id"
      }
    ],
    [
      "token-dev",
      {
        sub: "sub-dev",
        email: "dev@example.org",
        emailVerified: true,
        name: "Utvecklare Demo",
        issuer: "https://accounts.google.com",
        audience: "control-client-id"
      }
    ],
    [
      "token-lead-partner",
      {
        sub: "sub-lead-partner",
        email: "lead@partner.example.org",
        emailVerified: true,
        name: "Extern Root",
        issuer: "https://accounts.google.com",
        audience: "control-client-id"
      }
    ],
    [
      "token-konsult-ext",
      {
        sub: "sub-konsult-ext",
        email: "konsult@ext.example.org",
        emailVerified: true,
        name: "Extern Konsult",
        issuer: "https://accounts.google.com",
        audience: "control-client-id"
      }
    ],
    [
      "token-intruder-partner",
      {
        sub: "sub-intruder-partner",
        email: "intruder@partner.example.org",
        emailVerified: true,
        name: "Ej Inbjuden Partner",
        issuer: "https://accounts.google.com",
        audience: "control-client-id"
      }
    ],
    [
      "token-colleague-domain",
      {
        sub: "sub-colleague-domain",
        email: "colleague@example.org",
        emailVerified: true,
        name: "Ej Inbjuden Domänkollega",
        issuer: "https://accounts.google.com",
        audience: "control-client-id"
      }
    ],
    [
      "token-chief-acme",
      {
        sub: "sub-chief-acme",
        email: "chief@acme.example.org",
        emailVerified: true,
        name: "Kund Root",
        issuer: "https://accounts.google.com",
        audience: "control-client-id"
      }
    ],
    [
      "token-advisor-partner",
      {
        sub: "sub-advisor-partner",
        email: "advisor@partner.example.org",
        emailVerified: true,
        name: "Rådgivare",
        issuer: "https://accounts.google.com",
        audience: "control-client-id"
      }
    ]
  ]);

  return {
    issuer: "https://accounts.google.com",
    audience: "control-client-id",
    configured: true,
    async verifyIdToken(idToken: string): Promise<VerifiedOidcClaims> {
      if (!idToken || !idToken.trim()) {
        throw new OidcVerificationError("OIDC idToken saknas.", 400);
      }
      const claims = tokenMap.get(idToken.trim());
      if (!claims) {
        throw new OidcVerificationError("Ogiltig test-OIDC-token.", 401);
      }
      return claims;
    }
  };
}

function createRealTargetHarness() {
  let dbCounter = 0;
  const pgliteByUrl = new Map<string, PGlite>();
  const sqlDbByUrl = new Map<string, SqlDatabase>();
  const latestUrlByInstance = new Map<string, string>();
  const provisionedDbs = new Map<string, ProvisionedDatabase>();
  const savedSecrets = new Map<string, Map<string, string>>();
  const deployedServices = new Map<string, { releaseSha: string; allowPublicAccess: boolean; serviceUrl: string }>();
  const archives = new Map<string, { buffer: Buffer; sha256: string }>();
  const readinessByUrl = new Map<string, { ok: boolean; releaseSha: string }>();

  const dbProvisioner: DatabaseProvisionerPort = {
    driver: "neon-project",
    async provisionDatabase(instanceId) {
      dbCounter += 1;
      const unpooledUrl = `pglite://${instanceId}/${dbCounter}`;
      const pglite = new PGlite();
      const sqlDb = createPgliteDatabase(pglite);
      pgliteByUrl.set(unpooledUrl, pglite);
      sqlDbByUrl.set(unpooledUrl, sqlDb);
      latestUrlByInstance.set(instanceId, unpooledUrl);

      const db: ProvisionedDatabase = {
        driver: "neon-project",
        pooledUrl: unpooledUrl,
        unpooledUrl,
        providerMeta: { neonProjectId: `proj-${instanceId}-${dbCounter}` }
      };
      provisionedDbs.set(instanceId, db);
      return db;
    },
    async deprovisionDatabase(instanceId) {
      provisionedDbs.delete(instanceId);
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
    }
  };

  const computeProvisioner: ComputeProvisionerPort = {
    async deployService(input) {
      const serviceUrl = `https://free-apm-${input.instanceId}.run.app`;
      deployedServices.set(input.instanceId, {
        releaseSha: input.releaseSha,
        allowPublicAccess: input.allowPublicAccess,
        serviceUrl
      });
      readinessByUrl.set(serviceUrl, { ok: true, releaseSha: input.releaseSha });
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
    }
  };

  const archiveStorage: ArchiveStoragePort = {
    async uploadArchive(objectPath, gzBuffer) {
      const sha256 = crypto.createHash("sha256").update(gzBuffer).digest("hex");
      const gcsUri = `gs://${ARCHIVE_BUCKET}/${objectPath}`;
      archives.set(gcsUri, { buffer: Buffer.from(gzBuffer), sha256 });
      return { gcsUri, sha256, byteSize: gzBuffer.byteLength };
    },
    async downloadArchive(gcsUri) {
      const item = archives.get(gcsUri);
      if (!item) {
        throw new Error(`Archive not found: ${gcsUri}`);
      }
      return item.buffer;
    }
  };

  const targetDbOperator = createTargetInstanceDbOperator({
    backendDistDir: path.dirname(BACKEND_DIST_DB_INDEX),
    openDatabase(unpooledUrl) {
      const sqlDb = sqlDbByUrl.get(unpooledUrl);
      if (!sqlDb) {
        throw new Error(`No PGlite DB registered for ${unpooledUrl}`);
      }
      return sqlDb;
    }
  });

  const mockFetch: typeof fetch = async (input) => {
    const urlStr = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const parsed = new URL(urlStr);
    if (parsed.pathname === "/readyz") {
      const state = readinessByUrl.get(parsed.origin);
      if (!state) {
        return new Response(JSON.stringify({ ready: false }), {
          status: 503,
          headers: { "Content-Type": "application/json" }
        });
      }
      return new Response(JSON.stringify({ ready: state.ok, releaseSha: state.releaseSha }), {
        status: state.ok ? 200 : 503,
        headers: { "Content-Type": "application/json" }
      });
    }
    throw new Error(`Unexpected fetch URL in harness: ${urlStr}`);
  };

  return {
    dbProvisioner,
    secretStore,
    computeProvisioner,
    archiveStorage,
    targetDbOperator,
    mockFetch,
    getLatestSqlDb(instanceId: string): SqlDatabase {
      const url = latestUrlByInstance.get(instanceId);
      const db = url ? sqlDbByUrl.get(url) : undefined;
      if (!db) throw new Error(`Missing target DB for ${instanceId}`);
      return db;
    },
    async closeAll() {
      for (const db of sqlDbByUrl.values()) {
        await db.close();
      }
      pgliteByUrl.clear();
      sqlDbByUrl.clear();
    }
  };
}

async function startControlPlane() {
  const controlPglite = new PGlite();
  const controlSqlDb = createPgliteDatabase(controlPglite);
  await runPendingMigrations(controlSqlDb, { migrationsDir: MIGRATIONS_DIR });

  const repo = createFleetRepo(controlSqlDb);
  const harness = createRealTargetHarness();
  const keys = generateBrokerKeyPair();

  const engine = createFleetEngine({
    repo,
    dbProvisioner: harness.dbProvisioner,
    secretStore: harness.secretStore,
    computeProvisioner: harness.computeProvisioner,
    archiveStorage: harness.archiveStorage,
    targetDbOperator: harness.targetDbOperator,
    fetchImpl: harness.mockFetch,
    now: () => new Date(),
    config: {
      imageRepo: "europe-west1-docker.pkg.dev/demo/repo/free-apm-app",
      runtimeServiceAccountEmail: RUNTIME_SA,
      authBrokerUrl: "https://free-apm-control.run.app",
      authBrokerPublicKey: keys.publicKeySpkiB64,
      readinessMaxAttempts: 2,
      readinessDelayMs: 0
    }
  });

  const { app } = createFleetControlApp({
    sqlDb: controlSqlDb,
    repo,
    engine,
    oidcVerifier: createFakeOidcVerifier(),
    adminEmails: ["admin@example.org"],
    brokerPrivateKey: keys.privateKeyPem,
    reaperBearerToken: crypto.randomBytes(16).toString("hex"),
    sessionSecret: crypto.randomBytes(16).toString("hex"),
    defaultReleaseSha: SHA_1,
    nodeEnv: "production",
    fetchImpl: harness.mockFetch,
    publicDir: PUBLIC_DIR,
    migrationsDir: MIGRATIONS_DIR,
    now: () => new Date()
  });

  const server = app.listen(0);
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  return {
    baseUrl,
    engine,
    harness,
    keys,
    async close() {
      server.closeAllConnections?.();
      await new Promise<void>((resolve, reject) => {
        server.close(err => (err ? reject(err) : resolve()));
      });
      await harness.closeAll();
      await controlPglite.close();
    }
  };
}

async function startTargetServer(options: {
  instanceId: string;
  appEnv: "staging" | "production";
  allowedDomains: string[];
  brokerPublicKey: string;
  sqlDb: SqlDatabase;
}): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  const { createAppBundle } = loadTargetAppModule();
  const bundle = createAppBundle({
    nodeEnv: "test",
    appEnv: options.appEnv,
    instanceId: options.instanceId,
    releaseSha: SHA_1,
    sessionSecret: crypto.randomBytes(24).toString("hex"),
    allowedDomains: options.allowedDomains,
    authBrokerPublicKey: options.brokerPublicKey,
    sqlDb: options.sqlDb,
    serveStatic: false
  });
  const server = bundle.app.listen(0);
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    baseUrl,
    async close() {
      server.closeAllConnections?.();
      await new Promise<void>((resolve, reject) => {
        server.close(err => (err ? reject(err) : resolve()));
      });
    }
  };
}

async function loginFleetOidc(baseUrl: string, idToken: string): Promise<string> {
  const res = await fetch(`${baseUrl}/api/admin/auth/oidc`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ idToken })
  });
  assert.equal(res.status, 200);
  const data = (await res.json()) as { token?: string };
  assert.ok(data.token);
  return data.token;
}

describe("Del B2 (#311): Target Root Handshake, SSO-broker-harmonisering & kundarkiv IAM-bevarande", () => {
  it("enforces rootAdminEmail validation, defaults ephem-* rootAdminEmail to actorEmail, sets Cloud Run ROOT_ADMIN_EMAILS, and renders #root-email-input", async () => {
    const ctx = await startControlPlane();
    try {
      const rootToken = await loginFleetOidc(ctx.baseUrl, "token-admin");
      const headers = {
        Authorization: `Bearer ${rootToken}`,
        "Content-Type": "application/json"
      };

      const htmlRes = await fetch(`${ctx.baseUrl}/`);
      assert.equal(htmlRes.status, 200);
      const html = await htmlRes.text();
      assert.ok(html.includes('id="root-email-input"'), "Expected #root-email-input in admin HTML");
      assert.ok(!/onclick=|onload=|onchange=/i.test(html));

      const missingRootCust = await fetch(`${ctx.baseUrl}/api/admin/instances`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          instanceId: "cust-noroot",
          kind: "customer",
          displayName: "Saknar Root",
          allowedDomains: ["example.org"],
          releaseChannel: "stable",
          releaseSha: SHA_1
        })
      });
      assert.equal(missingRootCust.status, 400);

      const cliMissingRoot = await runFleetCli(
        [
          "create",
          "--id",
          "cust-cli-noroot",
          "--kind",
          "customer",
          "--name",
          "CLI Saknar Root",
          "--domains",
          "example.org",
          "--sha",
          SHA_1
        ],
        { engine: ctx.engine }
      );
      assert.equal(cliMissingRoot.exitCode, 1);

      const ephemDefaultRes = await fetch(`${ctx.baseUrl}/api/admin/instances`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          instanceId: "ephem-default-root",
          kind: "ephemeral",
          displayName: "Default Root Test",
          allowedDomains: ["example.org"],
          releaseSha: SHA_1
        })
      });
      assert.equal(ephemDefaultRes.status, 201);
      const overviewRes = await fetch(`${ctx.baseUrl}/api/admin/overview`, { headers });
      const overview = (await overviewRes.json()) as {
        auditEvents: Array<{ instanceId: string; eventType: string; details: Record<string, unknown> }>;
      };
      const provEvt = overview.auditEvents.find(
        e => e.instanceId === "ephem-default-root" && e.eventType === "PROVISIONED"
      );
      assert.equal(provEvt?.details?.rootAdminEmail, "admin@example.org");

      // Cloud Run v2 adapter passes ROOT_ADMIN_EMAILS env var
      let capturedPatchBody: Record<string, unknown> | null = null;
      const crAdapter = createCloudRunV2Adapter({
        projectId: "example-proj",
        region: "europe-west1",
        tokenProvider: async () => "mock-token",
        pollIntervalMs: 0,
        fetchImpl: async (url, init) => {
          const urlStr = String(url);
          if (urlStr.includes(":setIamPolicy")) {
            return new Response(JSON.stringify({ bindings: [] }), { status: 200 });
          }
          if (String(init?.method) === "PATCH") {
            capturedPatchBody = JSON.parse(String(init?.body || "{}")) as Record<string, unknown>;
            return new Response(
              JSON.stringify({ done: true, response: { uri: "https://free-apm-cust-env.run.app" } }),
              { status: 200 }
            );
          }
          return new Response("{}", { status: 200 });
        }
      });

      const crDeployWithRoot = crAdapter as unknown as {
        deployService: (
          input: Parameters<typeof crAdapter.deployService>[0] & { rootAdminEmail?: string }
        ) => ReturnType<typeof crAdapter.deployService>;
      };
      await crDeployWithRoot.deployService({
        instanceId: "cust-env",
        appEnv: "production",
        imageUri: "europe-west1-docker.pkg.dev/example-proj/repo/free-apm-app:1111",
        releaseSha: SHA_1,
        runtimeServiceAccountEmail: RUNTIME_SA,
        allowedDomains: ["example.org"],
        authBrokerUrl: "https://control.example.org",
        authBrokerPublicKey: ctx.keys.publicKeySpkiB64,
        secretRefs: getInstanceSecretIds("cust-env", false),
        allowPublicAccess: true,
        rootAdminEmail: "lead@partner.example.org"
      });

      const template = (capturedPatchBody as { template?: { containers?: Array<{ env?: Array<{ name: string; value?: string }> }> } } | null)?.template;
      const envList = template?.containers?.[0]?.env ?? [];
      assert.ok(
        envList.some(entry => entry.name === "ROOT_ADMIN_EMAILS" && entry.value === "lead@partner.example.org"),
        "Expected ROOT_ADMIN_EMAILS env entry in Cloud Run container payload"
      );
    } finally {
      await ctx.close();
    }
  });

  it("provisions ephem-smoke via Utvecklare / Demo with external rootAdminEmail, harmonizes SSO broker, and enforces target invite_only policy", async () => {
    const ctx = await startControlPlane();
    let targetServer: Awaited<ReturnType<typeof startTargetServer>> | null = null;
    try {
      const rootToken = await loginFleetOidc(ctx.baseUrl, "token-admin");
      const inviteDev = await fetch(`${ctx.baseUrl}/api/admin/iam/users`, {
        method: "POST",
        headers: { Authorization: `Bearer ${rootToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "dev@example.org",
          displayName: "Utvecklare Demo",
          groupIds: ["sys-fleet-grp-dev-demo"],
          directRoleIds: []
        })
      });
      assert.equal(inviteDev.status, 201);

      const devToken = await loginFleetOidc(ctx.baseUrl, "token-dev");
      const createRes = await fetch(`${ctx.baseUrl}/api/admin/instances`, {
        method: "POST",
        headers: { Authorization: `Bearer ${devToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          instanceId: "ephem-smoke",
          kind: "ephemeral",
          displayName: "Smoke Extern Root",
          allowedDomains: ["example.org"],
          rootAdminEmail: "lead@partner.example.org",
          releaseSha: SHA_1
        })
      });
      assert.equal(createRes.status, 201);

      const targetSqlDb = ctx.harness.getLatestSqlDb("ephem-smoke");
      const policyRow = await targetSqlDb.query<{ access_mode: string }>(
        "SELECT access_mode FROM iam_access_policy WHERE id = 'default'"
      );
      assert.equal(policyRow.rows[0]?.access_mode, "invite_only");

      const rootRow = await targetSqlDb.query<{ is_root: boolean; email: string }>(
        "SELECT email, is_root FROM iam_users WHERE email = 'lead@partner.example.org'"
      );
      assert.equal(rootRow.rows[0]?.is_root, true);

      targetServer = await startTargetServer({
        instanceId: "ephem-smoke",
        appEnv: "staging",
        allowedDomains: ["example.org"],
        brokerPublicKey: ctx.keys.publicKeySpkiB64,
        sqlDb: targetSqlDb
      });

      // 1. External root completes Fleet broker despite email domain not in instance allowedDomains
      const brokerLead = await fetch(`${ctx.baseUrl}/auth/broker/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          instanceId: "ephem-smoke",
          idToken: "token-lead-partner",
          returnOrigin: "https://free-apm-ephem-smoke.run.app"
        })
      });
      assert.equal(brokerLead.status, 200);
      const brokerLeadJson = (await brokerLead.json()) as { ticket: string };

      const exchangeLead = await fetch(`${targetServer.baseUrl}/api/auth/broker-exchange`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticket: brokerLeadJson.ticket })
      });
      assert.equal(exchangeLead.status, 200);
      const leadAuth = (await exchangeLead.json()) as {
        token: string;
        accessMode: string;
        user: { email: string; isRoot: boolean; permissions: string[] };
      };
      assert.equal(leadAuth.accessMode, "invite_only");
      assert.equal(leadAuth.user.email, "lead@partner.example.org");
      assert.equal(leadAuth.user.isRoot, true);
      assert.equal(leadAuth.user.permissions.length, 7);

      // 2. External root invites an external domain consultant
      const inviteKonsult = await fetch(`${targetServer.baseUrl}/api/admin/iam/users`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${leadAuth.token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          email: "konsult@ext.example.org",
          displayName: "Extern Konsult",
          groupIds: ["sys-grp-architects"],
          directRoleIds: []
        })
      });
      assert.equal(inviteKonsult.status, 201);

      const brokerKonsult = await fetch(`${ctx.baseUrl}/auth/broker/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          instanceId: "ephem-smoke",
          idToken: "token-konsult-ext",
          returnOrigin: "https://free-apm-ephem-smoke.run.app"
        })
      });
      assert.equal(brokerKonsult.status, 200);
      const konsultTicket = ((await brokerKonsult.json()) as { ticket: string }).ticket;

      const exchangeKonsult = await fetch(`${targetServer.baseUrl}/api/auth/broker-exchange`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticket: konsultTicket })
      });
      assert.equal(exchangeKonsult.status, 200);
      const konsultAuth = (await exchangeKonsult.json()) as {
        user: { email: string; isRoot: boolean; permissions: string[] };
      };
      assert.equal(konsultAuth.user.isRoot, false);
      assert.ok(konsultAuth.user.permissions.includes("studio.write"));

      // 3. Uninvited users (even from allowed domain) get broker ticket 200 but target denies 403
      for (const idTokenValue of ["token-intruder-partner", "token-colleague-domain"]) {
        const brokerUninvited: Response = await fetch(`${ctx.baseUrl}/auth/broker/complete`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            instanceId: "ephem-smoke",
            idToken: idTokenValue,
            returnOrigin: "https://free-apm-ephem-smoke.run.app"
          })
        });
        assert.equal(brokerUninvited.status, 200);
        const ticket = ((await brokerUninvited.json()) as { ticket: string }).ticket;
        const exchangeDenied: Response = await fetch(`${targetServer.baseUrl}/api/auth/broker-exchange`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ticket })
        });
        assert.equal(exchangeDenied.status, 403);
      }
    } finally {
      if (targetServer) await targetServer.close();
      await ctx.close();
    }
  });

  it("preserves full target IAM policy, custom roles, and users across customer offboard -> rehydrate", async () => {
    const ctx = await startControlPlane();
    let targetServer1: Awaited<ReturnType<typeof startTargetServer>> | null = null;
    let targetServer2: Awaited<ReturnType<typeof startTargetServer>> | null = null;
    try {
      const custInput: ProvisionInputWithRoot = {
        instanceId: "cust-acme",
        kind: "customer",
        displayName: "Acme Kund AB",
        allowedDomains: ["acme.example.org"],
        releaseChannel: "stable",
        releaseSha: SHA_1,
        actorEmail: "admin@example.org",
        rootAdminEmail: "chief@acme.example.org"
      };
      await ctx.engine.provisionInstance(custInput);

      const targetDb1 = ctx.harness.getLatestSqlDb("cust-acme");
      targetServer1 = await startTargetServer({
        instanceId: "cust-acme",
        appEnv: "production",
        allowedDomains: ["acme.example.org"],
        brokerPublicKey: ctx.keys.publicKeySpkiB64,
        sqlDb: targetDb1
      });

      const chiefBrokerRes = await fetch(`${ctx.baseUrl}/auth/broker/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          instanceId: "cust-acme",
          idToken: "token-chief-acme",
          returnOrigin: "https://free-apm-cust-acme.run.app"
        })
      });
      assert.equal(chiefBrokerRes.status, 200);
      const chiefTicket = ((await chiefBrokerRes.json()) as { ticket: string }).ticket;

      const chiefExchange = await fetch(`${targetServer1.baseUrl}/api/auth/broker-exchange`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticket: chiefTicket })
      });
      assert.equal(chiefExchange.status, 200);
      const chiefToken = ((await chiefExchange.json()) as { token: string }).token;

      // Create custom role, update access policy to domain_open, invite external advisor
      const customRoleRes = await fetch(`${targetServer1.baseUrl}/api/admin/iam/roles`, {
        method: "POST",
        headers: { Authorization: `Bearer ${chiefToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Kundgranskare",
          description: "Anpassad granskningsroll",
          appScope: "apm",
          permissions: ["apm.read", "apm.govern"]
        })
      });
      assert.equal(customRoleRes.status, 201);
      const customRole = ((await customRoleRes.json()) as { role: { id: string } }).role;

      const policyRes = await fetch(`${targetServer1.baseUrl}/api/admin/iam/policy`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${chiefToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          accessMode: "domain_open",
          defaultGroupId: "sys-grp-readers"
        })
      });
      assert.equal(policyRes.status, 200);

      const inviteAdvisorRes = await fetch(`${targetServer1.baseUrl}/api/admin/iam/users`, {
        method: "POST",
        headers: { Authorization: `Bearer ${chiefToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "advisor@partner.example.org",
          displayName: "Extern Rådgivare",
          groupIds: [],
          directRoleIds: [customRole.id]
        })
      });
      assert.equal(inviteAdvisorRes.status, 201);

      await targetServer1.close();
      targetServer1 = null;

      // Offboard & Rehydrate against brand-new PGlite target DB #2
      await ctx.engine.offboardCustomerInstance("cust-acme", "admin@example.org");
      await ctx.engine.rehydrateCustomerInstance({
        instanceId: "cust-acme",
        actorEmail: "admin@example.org"
      });

      const targetDb2 = ctx.harness.getLatestSqlDb("cust-acme");
      assert.notEqual(targetDb2, targetDb1);
      targetServer2 = await startTargetServer({
        instanceId: "cust-acme",
        appEnv: "production",
        allowedDomains: ["acme.example.org"],
        brokerPublicKey: ctx.keys.publicKeySpkiB64,
        sqlDb: targetDb2
      });

      const chiefBroker2 = await fetch(`${ctx.baseUrl}/auth/broker/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          instanceId: "cust-acme",
          idToken: "token-chief-acme",
          returnOrigin: "https://free-apm-cust-acme.run.app"
        })
      });
      const chiefExchange2 = await fetch(`${targetServer2.baseUrl}/api/auth/broker-exchange`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticket: ((await chiefBroker2.json()) as { ticket: string }).ticket })
      });
      assert.equal(chiefExchange2.status, 200);
      const chiefToken2 = ((await chiefExchange2.json()) as { token: string }).token;

      const summaryRes = await fetch(`${targetServer2.baseUrl}/api/admin/iam/summary`, {
        headers: { Authorization: `Bearer ${chiefToken2}` }
      });
      assert.equal(summaryRes.status, 200);
      const summary = (await summaryRes.json()) as {
        policy: { accessMode: string };
        roles: Array<{ id: string; name: string }>;
        users: Array<{ email: string; isRoot: boolean; directRoleIds: string[] }>;
      };
      assert.equal(summary.policy.accessMode, "domain_open");
      assert.ok(summary.roles.some(r => r.name === "Kundgranskare"), "Expected custom role preserved after rehydrate");
      assert.ok(summary.users.some(u => u.email === "chief@acme.example.org" && u.isRoot));
      assert.ok(summary.users.some(u => u.email === "advisor@partner.example.org" && u.directRoleIds.includes(customRole.id)));

      const advisorBroker = await fetch(`${ctx.baseUrl}/auth/broker/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          instanceId: "cust-acme",
          idToken: "token-advisor-partner",
          returnOrigin: "https://free-apm-cust-acme.run.app"
        })
      });
      const advisorExchange = await fetch(`${targetServer2.baseUrl}/api/auth/broker-exchange`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticket: ((await advisorBroker.json()) as { ticket: string }).ticket })
      });
      assert.equal(advisorExchange.status, 200);
      const advisorAuth = (await advisorExchange.json()) as { user: { permissions: string[] } };
      assert.deepEqual([...advisorAuth.user.permissions].sort(), ["apm.govern", "apm.read"]);
    } finally {
      if (targetServer1) await targetServer1.close();
      if (targetServer2) await targetServer2.close();
      await ctx.close();
    }
  });
});
