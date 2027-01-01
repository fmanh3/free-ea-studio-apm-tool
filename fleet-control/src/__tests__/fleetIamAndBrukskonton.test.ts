import { describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";
import path from "path";
import zlib from "zlib";
import type { AddressInfo } from "node:net";
import { PGlite } from "@electric-sql/pglite";
import { createPgliteDatabase } from "../db/database";
import { runPendingMigrations } from "../db/migrator";
import { createFleetRepo } from "../db/fleetRepo";
import { createFleetEngine } from "../services/fleetEngine";
import { getInstanceSecretIds } from "../adapters/gcpSecretManagerAdapter";
import { createFleetControlApp } from "../app";
import { generateBrokerKeyPair } from "../adapters/brokerSigner";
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
  SecretStorePort,
  TargetInstanceDbOperatorPort
} from "../ports/fleetPorts";

const SHA_1 = "1111111111111111111111111111111111111111";
const SHA_2 = "2222222222222222222222222222222222222222";
const RUNTIME_SA = "free-apm-instance-runtime-sa@example.iam.gserviceaccount.com";
const ARCHIVE_BUCKET = "fleet-archive-test-bucket";
const MIGRATIONS_DIR = path.resolve(__dirname, "../../src/db/migrations");
const PUBLIC_DIR = path.resolve(__dirname, "../../public");

interface AuthMeUserPayload {
  email: string;
  name?: string | null;
  isRoot?: boolean;
  permissions?: string[];
  roleLabels?: string[];
}

interface AuthLoginPayload {
  success: boolean;
  token?: string;
  user?: AuthMeUserPayload;
  error?: string;
}

interface IamRolePayload {
  id: string;
  name: string;
  description?: string;
  permissions: string[];
  isSystem: boolean;
}

interface IamGroupPayload {
  id: string;
  name: string;
  description?: string;
  roleIds: string[];
  isSystem: boolean;
}

interface IamUserPayload {
  id: string;
  email: string;
  displayName?: string | null;
  status: string;
  groupIds: string[];
  directRoleIds: string[];
}

interface IamSummaryPayload {
  success: boolean;
  permissions?: Array<{ key: string; label: string }>;
  roles: IamRolePayload[];
  roleGroups: IamGroupPayload[];
  users: IamUserPayload[];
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
      "token-lead",
      {
        sub: "sub-lead",
        email: "lead@example.org",
        emailVerified: true,
        name: "Uppdragsledare Release",
        issuer: "https://accounts.google.com",
        audience: "control-client-id"
      }
    ],
    [
      "token-intruder",
      {
        sub: "sub-intruder",
        email: "intruder@example.org",
        emailVerified: true,
        name: "Ej Inbjuden",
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

function createHarnessAdapters() {
  const provisionedDbs = new Map<string, ProvisionedDatabase>();
  const savedSecrets = new Map<string, Map<string, string>>();
  const deployedServices = new Map<string, { releaseSha: string; allowPublicAccess: boolean; serviceUrl: string }>();
  const archives = new Map<string, { buffer: Buffer; sha256: string }>();
  const snapshotContentByUrl = new Map<string, string>();
  const readinessByUrl = new Map<string, { ok: boolean; releaseSha: string }>();

  const dbProvisioner: DatabaseProvisionerPort = {
    driver: "neon-project",
    async provisionDatabase(instanceId) {
      const db: ProvisionedDatabase = {
        driver: "neon-project",
        pooledUrl: `postgresql://pool-user:secret-pass@pool.example/${instanceId}?sslmode=require`,
        unpooledUrl: `postgresql://direct-user:secret-pass@direct.example/${instanceId}?sslmode=require`,
        providerMeta: { neonProjectId: `proj-${instanceId}` }
      };
      provisionedDbs.set(instanceId, db);
      snapshotContentByUrl.set(db.unpooledUrl, `snapshot-payload-${instanceId}`);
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

  const targetDbOperator: TargetInstanceDbOperatorPort = {
    async initializeSchema(input) {
      if (input.seedMode === "archive-snapshot" && input.snapshotGzBuffer) {
        snapshotContentByUrl.set(
          input.unpooledUrl,
          zlib.gunzipSync(input.snapshotGzBuffer).toString("utf8")
        );
      }
      return { appliedMigrations: ["0001_init", "0004_broker_ticket_nonces"] };
    },
    async exportSnapshotGzip(input) {
      const text = snapshotContentByUrl.get(input.unpooledUrl) || `snapshot:${input.sourceInstanceId}`;
      const gzBuffer = zlib.gzipSync(Buffer.from(text, "utf8"));
      const sha256 = crypto.createHash("sha256").update(gzBuffer).digest("hex");
      return { gzBuffer, sha256 };
    },
    async runMigrations() {
      return { appliedMigrations: [] };
    }
  };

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
    mockFetch
  };
}

async function startTestControlApp() {
  const pglite = new PGlite();
  const sqlDb = createPgliteDatabase(pglite);
  await runPendingMigrations(sqlDb, { migrationsDir: MIGRATIONS_DIR });

  const repo = createFleetRepo(sqlDb);
  const adapters = createHarnessAdapters();
  const keys = generateBrokerKeyPair();
  const nowMs = Date.parse("2026-12-31T19:00:00.000Z");

  const engine = createFleetEngine({
    repo,
    dbProvisioner: adapters.dbProvisioner,
    secretStore: adapters.secretStore,
    computeProvisioner: adapters.computeProvisioner,
    archiveStorage: adapters.archiveStorage,
    targetDbOperator: adapters.targetDbOperator,
    fetchImpl: adapters.mockFetch,
    now: () => new Date(nowMs),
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
    sqlDb,
    repo,
    engine,
    oidcVerifier: createFakeOidcVerifier(),
    adminEmails: ["admin@example.org"],
    brokerPrivateKey: keys.privateKeyPem,
    reaperBearerToken: crypto.randomBytes(16).toString("hex"),
    sessionSecret: crypto.randomBytes(16).toString("hex"),
    defaultReleaseSha: SHA_1,
    nodeEnv: "production",
    fetchImpl: adapters.mockFetch,
    publicDir: PUBLIC_DIR,
    migrationsDir: MIGRATIONS_DIR,
    now: () => new Date(nowMs)
  });

  const server = app.listen(0);
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  return {
    baseUrl,
    sqlDb,
    async close() {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
      await pglite.close();
    }
  };
}

async function loginOidc(baseUrl: string, idToken: string): Promise<{ status: number; body: AuthLoginPayload }> {
  const res = await fetch(`${baseUrl}/api/admin/auth/oidc`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ idToken })
  });
  const body = (await res.json()) as AuthLoginPayload;
  return { status: res.status, body };
}

async function apiJson<T>(
  baseUrl: string,
  pathAndQuery: string,
  options: { method?: string; token?: string; body?: Record<string, unknown> }
): Promise<{ status: number; body: T }> {
  const headers: Record<string, string> = {};
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.body) {
    headers["Content-Type"] = "application/json";
  }
  const res = await fetch(`${baseUrl}${pathAndQuery}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const body = (await res.json()) as T;
  return { status: res.status, body };
}

describe("Del B1 (#310): Fleet IAM, brukskonton, rollunion & omedelbar sessionsåterkallelse", () => {
  it("Root account (CONTROL_ADMIN_EMAILS) receives all 5 permissions, sees 4 system roles & 3 groups, and enforces immutability and Root protection", async () => {
    const ctx = await startTestControlApp();
    try {
      const readyRes = await fetch(`${ctx.baseUrl}/readyz`);
      assert.equal(readyRes.status, 200);
      const readyJson = (await readyRes.json()) as { appliedVersions?: string[] };
      assert.ok(readyJson.appliedVersions?.includes("0003_fleet_iam"), "Expected 0003_fleet_iam migration to be applied");

      const login = await loginOidc(ctx.baseUrl, "token-admin");
      assert.equal(login.status, 200);
      assert.ok(login.body.token);
      assert.equal(login.body.user?.isRoot, true);
      assert.deepEqual(
        [...(login.body.user?.permissions ?? [])].sort(),
        [
          "fleet.customer.manage",
          "fleet.ephemeral.manage",
          "fleet.iam.admin",
          "fleet.read",
          "fleet.rollout.execute"
        ]
      );

      const summary = await apiJson<IamSummaryPayload>(ctx.baseUrl, "/api/admin/iam/summary", {
        token: login.body.token
      });
      assert.equal(summary.status, 200);
      assert.equal(summary.body.roles.filter((r) => r.isSystem).length, 4);
      assert.equal(summary.body.roleGroups.filter((g) => g.isSystem).length, 3);

      const deleteSystemRole = await apiJson<{ error?: string }>(
        ctx.baseUrl,
        "/api/admin/iam/roles/sys-fleet-role-reader",
        { method: "DELETE", token: login.body.token }
      );
      assert.equal(deleteSystemRole.status, 403);

      const duplicateRole = await apiJson<{ success: boolean; role?: IamRolePayload }>(
        ctx.baseUrl,
        "/api/admin/iam/roles/sys-fleet-role-reader/duplicate",
        {
          method: "POST",
          token: login.body.token,
          body: { name: "Egen Läsarroll" }
        }
      );
      assert.equal(duplicateRole.status, 201);
      assert.equal(duplicateRole.body.role?.isSystem, false);
      assert.equal(duplicateRole.body.role?.name, "Egen Läsarroll");

      const rootConflict = await apiJson<{ error?: string }>(ctx.baseUrl, "/api/admin/iam/users", {
        method: "POST",
        token: login.body.token,
        body: {
          email: "admin@example.org",
          displayName: "Kan ej skugga Root",
          groupIds: ["sys-fleet-grp-dev-demo"],
          directRoleIds: []
        }
      });
      assert.equal(rootConflict.status, 409);

      const channelsRes = await apiJson<{ channels?: unknown[] }>(ctx.baseUrl, "/api/admin/channels", {
        token: login.body.token
      });
      assert.equal(channelsRes.status, 200);
      assert.ok(Array.isArray(channelsRes.body.channels));
    } finally {
      await ctx.close();
    }
  });

  it("Utvecklare / Demo brukskonto activates on OIDC login, manages ephem-* lifecycle, and receives 403 on customer, rollout and IAM endpoints", async () => {
    const ctx = await startTestControlApp();
    try {
      const rootLogin = await loginOidc(ctx.baseUrl, "token-admin");
      const rootToken = rootLogin.body.token!;

      const seedCustomer = await apiJson<{ instance?: { instanceId: string } }>(
        ctx.baseUrl,
        "/api/admin/instances",
        {
          method: "POST",
          token: rootToken,
          body: {
            instanceId: "cust-demo1",
            kind: "customer",
            displayName: "Kund Demo 1",
            allowedDomains: ["example.org"],
            releaseChannel: "canary",
            releaseSha: SHA_1,
            rootAdminEmail: "kund-root@example.org"
          }
        }
      );
      assert.equal(seedCustomer.status, 201);

      const inviteDev = await apiJson<{ success: boolean; user?: IamUserPayload }>(
        ctx.baseUrl,
        "/api/admin/iam/users",
        {
          method: "POST",
          token: rootToken,
          body: {
            email: "dev@example.org",
            displayName: "Utvecklare Demo",
            groupIds: ["sys-fleet-grp-dev-demo"],
            directRoleIds: []
          }
        }
      );
      assert.equal(inviteDev.status, 201);
      assert.equal(inviteDev.body.user?.status, "invited");

      const devLogin = await loginOidc(ctx.baseUrl, "token-dev");
      assert.equal(devLogin.status, 200);
      const devToken = devLogin.body.token!;
      assert.equal(devLogin.body.user?.isRoot, false);
      assert.deepEqual([...(devLogin.body.user?.permissions ?? [])].sort(), [
        "fleet.ephemeral.manage",
        "fleet.read"
      ]);

      const afterSummary = await apiJson<IamSummaryPayload>(ctx.baseUrl, "/api/admin/iam/summary", {
        token: rootToken
      });
      const devRecord = afterSummary.body.users.find((u) => u.email === "dev@example.org");
      assert.equal(devRecord?.status, "active");

      const createEphem = await apiJson<{ instance?: { instanceId: string } }>(
        ctx.baseUrl,
        "/api/admin/instances",
        {
          method: "POST",
          token: devToken,
          body: {
            instanceId: "ephem-demo1",
            kind: "ephemeral",
            displayName: "Tillfällig Demo 1",
            allowedDomains: ["example.org"],
            ttlHours: 8,
            releaseSha: SHA_1
          }
        }
      );
      assert.equal(createEphem.status, 201);

      const extendRes = await apiJson<{ success: boolean }>(
        ctx.baseUrl,
        "/api/admin/instances/ephem-demo1/extend-ttl",
        { method: "POST", token: devToken, body: { additionalHours: 4 } }
      );
      assert.equal(extendRes.status, 200);

      const suspendEphem = await apiJson<{ success: boolean }>(
        ctx.baseUrl,
        "/api/admin/instances/ephem-demo1/suspend",
        { method: "POST", token: devToken }
      );
      assert.equal(suspendEphem.status, 200);

      const resumeEphem = await apiJson<{ success: boolean }>(
        ctx.baseUrl,
        "/api/admin/instances/ephem-demo1/resume",
        { method: "POST", token: devToken }
      );
      assert.equal(resumeEphem.status, 200);

      const deleteEphem = await apiJson<{ success: boolean }>(
        ctx.baseUrl,
        "/api/admin/instances/ephem-demo1/delete-ephemeral",
        { method: "POST", token: devToken }
      );
      assert.equal(deleteEphem.status, 200);

      const createCustDenied = await apiJson<{ error?: string }>(
        ctx.baseUrl,
        "/api/admin/instances",
        {
          method: "POST",
          token: devToken,
          body: {
            instanceId: "cust-nope",
            kind: "customer",
            displayName: "Nekad Kund",
            allowedDomains: ["example.org"],
            releaseChannel: "canary",
            releaseSha: SHA_1,
            rootAdminEmail: "kund-root@example.org"
          }
        }
      );
      assert.equal(createCustDenied.status, 403);

      const suspendCustDenied = await apiJson<{ error?: string }>(
        ctx.baseUrl,
        "/api/admin/instances/cust-demo1/suspend",
        { method: "POST", token: devToken }
      );
      assert.equal(suspendCustDenied.status, 403);

      const offboardCustDenied = await apiJson<{ error?: string }>(
        ctx.baseUrl,
        "/api/admin/instances/cust-demo1/offboard",
        { method: "POST", token: devToken }
      );
      assert.equal(offboardCustDenied.status, 403);

      const rolloutDenied = await apiJson<{ error?: string }>(
        ctx.baseUrl,
        "/api/admin/rollouts",
        {
          method: "POST",
          token: devToken,
          body: { channel: "canary", targetSha: SHA_2 }
        }
      );
      assert.equal(rolloutDenied.status, 403);

      const iamDenied = await apiJson<{ error?: string }>(ctx.baseUrl, "/api/admin/iam/summary", {
        token: devToken
      });
      assert.equal(iamDenied.status, 403);
    } finally {
      await ctx.close();
    }
  });

  it("combines groupIds and directRoleIds union, and disabling a user revokes active bearer sessions immediately (401) and blocks OIDC login (403)", async () => {
    const ctx = await startTestControlApp();
    try {
      const rootLogin = await loginOidc(ctx.baseUrl, "token-admin");
      const rootToken = rootLogin.body.token!;

      const inviteLead = await apiJson<{ success: boolean; user?: IamUserPayload }>(
        ctx.baseUrl,
        "/api/admin/iam/users",
        {
          method: "POST",
          token: rootToken,
          body: {
            email: "lead@example.org",
            displayName: "Uppdragsledare Release",
            groupIds: ["sys-fleet-grp-delivery"],
            directRoleIds: ["sys-fleet-role-release-mgr"]
          }
        }
      );
      assert.equal(inviteLead.status, 201);
      const leadUserId = inviteLead.body.user!.id;

      const leadLogin = await loginOidc(ctx.baseUrl, "token-lead");
      assert.equal(leadLogin.status, 200);
      const leadToken = leadLogin.body.token!;
      assert.deepEqual([...(leadLogin.body.user?.permissions ?? [])].sort(), [
        "fleet.customer.manage",
        "fleet.read",
        "fleet.rollout.execute"
      ]);

      const createCust = await apiJson<{ instance?: { instanceId: string } }>(
        ctx.baseUrl,
        "/api/admin/instances",
        {
          method: "POST",
          token: leadToken,
          body: {
            instanceId: "cust-lead1",
            kind: "customer",
            displayName: "Kund Lead 1",
            allowedDomains: ["example.org"],
            releaseChannel: "canary",
            releaseSha: SHA_1,
            rootAdminEmail: "kund-root@example.org"
          }
        }
      );
      assert.equal(createCust.status, 201);

      const rolloutRes = await apiJson<{ success: boolean }>(ctx.baseUrl, "/api/admin/rollouts", {
        method: "POST",
        token: leadToken,
        body: { channel: "canary", targetSha: SHA_2 }
      });
      assert.equal(rolloutRes.status, 200);

      const ephemDenied = await apiJson<{ error?: string }>(ctx.baseUrl, "/api/admin/instances", {
        method: "POST",
        token: leadToken,
        body: {
          instanceId: "ephem-nope",
          kind: "ephemeral",
          displayName: "Ej tillåten",
          allowedDomains: ["example.org"],
          releaseSha: SHA_2
        }
      });
      assert.equal(ephemDenied.status, 403);

      const disableRes = await apiJson<{ success: boolean; user?: IamUserPayload }>(
        ctx.baseUrl,
        `/api/admin/iam/users/${leadUserId}`,
        {
          method: "PATCH",
          token: rootToken,
          body: { status: "disabled" }
        }
      );
      assert.equal(disableRes.status, 200);
      assert.equal(disableRes.body.user?.status, "disabled");

      const revokedMe = await apiJson<{ error?: string }>(ctx.baseUrl, "/api/admin/auth/me", {
        token: leadToken
      });
      assert.equal(revokedMe.status, 401);

      const reLoginDenied = await loginOidc(ctx.baseUrl, "token-lead");
      assert.equal(reLoginDenied.status, 403);
    } finally {
      await ctx.close();
    }
  });

  it("serves admin HTML with #tab-btn-iam, #iam-panel, #role-badge and strict CSP", async () => {
    const ctx = await startTestControlApp();
    try {
      const htmlRes = await fetch(`${ctx.baseUrl}/`);
      assert.equal(htmlRes.status, 200);
      const csp = htmlRes.headers.get("content-security-policy") ?? "";
      assert.ok(csp.includes("script-src 'self' https://accounts.google.com"));

      const html = await htmlRes.text();
      assert.ok(html.includes('id="role-badge"'), "Expected #role-badge in admin HTML");
      assert.ok(html.includes('id="tab-btn-iam"'), "Expected #tab-btn-iam in admin HTML");
      assert.ok(html.includes('id="iam-panel"'), "Expected #iam-panel in admin HTML");
      assert.ok(!/onclick=|onload=|onchange=/i.test(html), "Strict CSP forbids inline event handlers");
    } finally {
      await ctx.close();
    }
  });
});
