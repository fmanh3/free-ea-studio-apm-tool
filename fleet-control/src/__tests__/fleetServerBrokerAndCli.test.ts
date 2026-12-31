import { describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";
import fs from "fs";
import os from "os";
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
import {
  DEFAULT_BROKER_ISSUER,
  generateBrokerKeyPair,
  verifyBrokerAssertion
} from "../adapters/brokerSigner";
import {
  OidcVerificationError,
  type OidcTokenVerifier,
  type VerifiedOidcClaims
} from "../adapters/oidcJwksVerifier";
import { runFleetCli } from "../cli";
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
      "token-intruder",
      {
        sub: "sub-intruder",
        email: "intruder@example.org",
        emailVerified: true,
        name: "Vanlig Användare",
        issuer: "https://accounts.google.com",
        audience: "control-client-id"
      }
    ],
    [
      "token-alice",
      {
        sub: "sub-alice",
        email: "alice@example.org",
        emailVerified: true,
        name: "Alice Kund",
        issuer: "https://accounts.google.com",
        audience: "control-client-id"
      }
    ],
    [
      "token-other-domain",
      {
        sub: "sub-bob",
        email: "bob@other.example",
        emailVerified: true,
        name: "Bob Annan",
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
  const deletedDbs: string[] = [];
  const savedSecrets = new Map<string, Map<string, string>>();
  const deletedSecrets: string[] = [];
  const deployedServices = new Map<
    string,
    { releaseSha: string; allowPublicAccess: boolean; serviceUrl: string }
  >();
  const deletedServices: string[] = [];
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
      deletedSecrets.push(instanceId);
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
      deletedServices.push(instanceId);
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
      const baseOrigin = parsed.origin;
      const state = readinessByUrl.get(baseOrigin);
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
    deletedDbs,
    deletedSecrets,
    deletedServices,
    deployedServices,
    archives
  };
}

describe("Del 3 (#282): Admin-webbapp, Ed25519 SSO-broker, TTL-reaper endpoint & Fleet CLI", () => {
  it("exposes /livez, /readyz, strict CSP headers, and static admin HTML", async () => {
    const pglite = new PGlite();
    const sqlDb = createPgliteDatabase(pglite);
    await runPendingMigrations(sqlDb, { migrationsDir: MIGRATIONS_DIR });

    const repo = createFleetRepo(sqlDb);
    const adapters = createHarnessAdapters();
    const keys = generateBrokerKeyPair();
    let nowMs = Date.parse("2026-12-23T18:00:00.000Z");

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
    try {
      const port = (server.address() as AddressInfo).port;
      const baseUrl = `http://127.0.0.1:${port}`;

      const liveRes = await fetch(`${baseUrl}/livez`);
      assert.equal(liveRes.status, 200);
      assert.equal((await liveRes.json()).probe, "livez");

      const readyRes = await fetch(`${baseUrl}/readyz`);
      assert.equal(readyRes.status, 200);
      const readyJson = (await readyRes.json()) as { ready: boolean; appliedVersions: string[] };
      assert.equal(readyJson.ready, true);
      assert.ok(readyJson.appliedVersions.includes("0001_fleet_init"));
      assert.ok(readyJson.appliedVersions.includes("0002_fleet_admin_sessions"));

      const csp = readyRes.headers.get("content-security-policy") || "";
      assert.ok(csp.includes("script-src 'self' https://accounts.google.com"));
      assert.ok(!csp.includes("'unsafe-inline'") || !csp.split("script-src")[1].split(";")[0].includes("'unsafe-inline'"));
      assert.ok(!csp.includes("'unsafe-eval'"));
      assert.equal(readyRes.headers.get("x-content-type-options"), "nosniff");

      const htmlRes = await fetch(`${baseUrl}/`);
      assert.equal(htmlRes.status, 200);
      const htmlText = await htmlRes.text();
      assert.ok(htmlText.includes("Fleet Control Plane"));

      nowMs += 1000;
    } finally {
      server.close();
      await sqlDb.close();
    }

    const { app: degradedApp } = createFleetControlApp({
      sqlDb: null,
      repo: null,
      engine: null,
      oidcVerifier: createFakeOidcVerifier(),
      adminEmails: ["admin@example.org"],
      brokerPrivateKey: keys.privateKeyPem,
      nodeEnv: "production",
      publicDir: PUBLIC_DIR,
      migrationsDir: MIGRATIONS_DIR
    });
    const degradedServer = degradedApp.listen(0);
    try {
      const port = (degradedServer.address() as AddressInfo).port;
      const degradedReady = await fetch(`http://127.0.0.1:${port}/readyz`);
      assert.equal(degradedReady.status, 503);
      assert.equal((await degradedReady.json()).ready, false);
    } finally {
      degradedServer.close();
    }
  });

  it("enforces CONTROL_ADMIN_EMAILS OIDC allowlist, PostgreSQL sessions, full admin HTTP lifecycle, SSO broker anti-open-redirect, and internal TTL reaper", async () => {
    const pglite = new PGlite();
    const sqlDb = createPgliteDatabase(pglite);
    await runPendingMigrations(sqlDb, { migrationsDir: MIGRATIONS_DIR });

    const repo = createFleetRepo(sqlDb);
    const adapters = createHarnessAdapters();
    const keys = generateBrokerKeyPair();
    let nowMs = Date.parse("2026-12-23T18:00:00.000Z");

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

    const reaperToken = crypto.randomBytes(16).toString("hex");
    const { app } = createFleetControlApp({
      sqlDb,
      repo,
      engine,
      oidcVerifier: createFakeOidcVerifier(),
      adminEmails: ["admin@example.org"],
      brokerPrivateKey: keys.privateKeyPem,
      reaperBearerToken: reaperToken,
      sessionSecret: crypto.randomBytes(16).toString("hex"),
      defaultReleaseSha: SHA_1,
      nodeEnv: "production",
      fetchImpl: adapters.mockFetch,
      publicDir: PUBLIC_DIR,
      migrationsDir: MIGRATIONS_DIR,
      now: () => new Date(nowMs)
    });

    const server = app.listen(0);
    try {
      const port = (server.address() as AddressInfo).port;
      const baseUrl = `http://127.0.0.1:${port}`;

      // 1. Unauthenticated access rejected with 401
      const unauthOverview = await fetch(`${baseUrl}/api/admin/overview`);
      assert.equal(unauthOverview.status, 401);

      // 2. Valid OIDC user NOT in CONTROL_ADMIN_EMAILS rejected with 403
      const intruderLogin = await fetch(`${baseUrl}/api/admin/auth/oidc`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken: "token-intruder" })
      });
      assert.equal(intruderLogin.status, 403);

      // 3. Valid admin login succeeds and persists HKDF-hashed session in PostgreSQL
      const adminLogin = await fetch(`${baseUrl}/api/admin/auth/oidc`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken: "token-admin" })
      });
      assert.equal(adminLogin.status, 200);
      const loginData = (await adminLogin.json()) as {
        success: boolean;
        token: string;
        user: { email: string; name: string };
      };
      assert.equal(loginData.success, true);
      assert.equal(loginData.user.email, "admin@example.org");
      const adminHeaders = {
        "Content-Type": "application/json",
        Authorization: `Bearer ${loginData.token}`
      };

      const meRes = await fetch(`${baseUrl}/api/admin/auth/me`, { headers: adminHeaders });
      assert.equal(meRes.status, 200);
      assert.equal((await meRes.json()).user.email, "admin@example.org");

      const sessionRows = await sqlDb.query<{ token_hash: string; email: string }>(
        "SELECT token_hash, email FROM fleet_admin_sessions"
      );
      assert.equal(sessionRows.rows.length, 1);
      assert.notEqual(sessionRows.rows[0].token_hash, loginData.token);

      // 4. Reserved IDs rejected with 400
      const reservedRes = await fetch(`${baseUrl}/api/admin/instances`, {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({
          instanceId: "prod",
          kind: "customer",
          displayName: "Reserved",
          allowedDomains: ["example.org"]
        })
      });
      assert.equal(reservedRes.status, 400);

      // 5. Provision ephemeral instance with test password, extend TTL, suspend/resume, health check, delete-ephemeral
      const createEphem = await fetch(`${baseUrl}/api/admin/instances`, {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({
          instanceId: "ephem-uitest",
          kind: "ephemeral",
          displayName: "UI Test Ephemeral",
          allowedDomains: ["example.org"],
          ttlHours: 2,
          seedMode: "sample-landscape",
          enableTestPassword: true,
          actorEmail: "spoofed@example.org"
        })
      });
      assert.equal(createEphem.status, 201);
      const ephemCreated = (await createEphem.json()) as {
        instance: { instanceId: string; status: string; appEnv: string };
        generatedTestPassword: string | null;
      };
      assert.equal(ephemCreated.instance.instanceId, "ephem-uitest");
      assert.equal(ephemCreated.instance.appEnv, "staging");
      assert.ok(ephemCreated.generatedTestPassword?.startsWith("ephem-"));

      const extendRes = await fetch(`${baseUrl}/api/admin/instances/ephem-uitest/extend-ttl`, {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({ additionalHours: 4 })
      });
      assert.equal(extendRes.status, 200);

      const healthRes = await fetch(`${baseUrl}/api/admin/instances/ephem-uitest/health`, {
        headers: adminHeaders
      });
      assert.equal(healthRes.status, 200);
      assert.equal((await healthRes.json()).ready, true);

      const suspendEphem = await fetch(`${baseUrl}/api/admin/instances/ephem-uitest/suspend`, {
        method: "POST",
        headers: adminHeaders
      });
      assert.equal(suspendEphem.status, 200);
      assert.equal((await suspendEphem.json()).instance.status, "suspended");

      // Broker refuses suspended instance
      const suspendedBroker = await fetch(`${baseUrl}/auth/broker/start?instance=ephem-uitest`);
      assert.equal(suspendedBroker.status, 403);

      const resumeEphem = await fetch(`${baseUrl}/api/admin/instances/ephem-uitest/resume`, {
        method: "POST",
        headers: adminHeaders
      });
      assert.equal(resumeEphem.status, 200);
      assert.equal((await resumeEphem.json()).instance.status, "active");

      // Immediate delete-ephemeral succeeds for ephem-uitest
      const deleteEphem = await fetch(`${baseUrl}/api/admin/instances/ephem-uitest/delete-ephemeral`, {
        method: "POST",
        headers: adminHeaders
      });
      assert.equal(deleteEphem.status, 200);
      assert.equal((await deleteEphem.json()).instance.status, "expired_cleaned");

      // 6. Provision customer instance, rollout SHA_2, SSO broker flow, open-redirect blocks, offboard & rehydrate
      const createCust = await fetch(`${baseUrl}/api/admin/instances`, {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({
          instanceId: "cust-nord",
          kind: "customer",
          displayName: "Kund Nord AB",
          allowedDomains: ["example.org"],
          releaseChannel: "stable",
          rootAdminEmail: "alice@example.org"
        })
      });
      assert.equal(createCust.status, 201);

      // delete-ephemeral rejects cust-* (must use archiving offboard)
      const invalidDeleteCust = await fetch(`${baseUrl}/api/admin/instances/cust-nord/delete-ephemeral`, {
        method: "POST",
        headers: adminHeaders
      });
      assert.equal(invalidDeleteCust.status, 400);

      const rolloutRes = await fetch(`${baseUrl}/api/admin/rollouts`, {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({ channel: "stable", targetSha: SHA_2, batchSize: 2 })
      });
      assert.equal(rolloutRes.status, 200);
      const rolloutJson = (await rolloutRes.json()) as { updated: string[]; rolledBack: string[] };
      assert.deepEqual(rolloutJson.updated, ["cust-nord"]);
      assert.deepEqual(rolloutJson.rolledBack, []);

      // Public SSO Broker: Open redirect rejected with 403
      const evilStart = await fetch(
        `${baseUrl}/auth/broker/start?instance=cust-nord&return_origin=${encodeURIComponent("https://evil.example.org")}`
      );
      assert.equal(evilStart.status, 403);

      const validStart = await fetch(
        `${baseUrl}/auth/broker/start?instance=cust-nord&return_origin=${encodeURIComponent("https://free-apm-cust-nord.run.app")}`
      );
      assert.equal(validStart.status, 200);

      const evilComplete = await fetch(`${baseUrl}/auth/broker/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          instanceId: "cust-nord",
          idToken: "token-alice",
          returnOrigin: "https://evil.example.org"
        })
      });
      assert.equal(evilComplete.status, 403);

      // Harmonized SSO broker (#311): broker signs 60s JWS for OIDC user regardless of domain;
      // target instance /api/auth/broker-exchange enforces invite_only / domain_open policy.
      const wrongDomainComplete = await fetch(`${baseUrl}/auth/broker/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          instanceId: "cust-nord",
          idToken: "token-other-domain",
          returnOrigin: "https://free-apm-cust-nord.run.app"
        })
      });
      assert.equal(wrongDomainComplete.status, 200);
      const wrongDomainJson = (await wrongDomainComplete.json()) as {
        success: boolean;
        ticket?: string;
      };
      assert.equal(wrongDomainJson.success, true);
      assert.ok(wrongDomainJson.ticket);

      // Valid SSO broker completion returns 60s Ed25519 JWS bound to aud=cust-nord
      const validComplete = await fetch(`${baseUrl}/auth/broker/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          instanceId: "cust-nord",
          idToken: "token-alice",
          returnOrigin: "https://free-apm-cust-nord.run.app"
        })
      });
      assert.equal(validComplete.status, 200);
      const brokerJson = (await validComplete.json()) as {
        success: boolean;
        ticket: string;
        redirectUrl: string;
        expiresInSeconds: number;
      };
      assert.equal(brokerJson.success, true);
      assert.equal(brokerJson.expiresInSeconds, 60);
      assert.ok(brokerJson.redirectUrl.startsWith("https://free-apm-cust-nord.run.app/#broker_ticket="));

      const verifiedClaims = verifyBrokerAssertion(brokerJson.ticket, {
        publicKey: keys.publicKeySpkiB64,
        expectedAudience: "cust-nord",
        expectedIssuer: DEFAULT_BROKER_ISSUER,
        nowMs: () => nowMs
      });
      assert.equal(verifiedClaims.email, "alice@example.org");
      assert.equal(verifiedClaims.exp - verifiedClaims.iat, 60);

      // Offboard & Rehydrate via HTTP
      const offboardRes = await fetch(`${baseUrl}/api/admin/instances/cust-nord/offboard`, {
        method: "POST",
        headers: adminHeaders
      });
      assert.equal(offboardRes.status, 200);
      assert.equal((await offboardRes.json()).instance.status, "decommissioned");

      const rehydrateRes = await fetch(`${baseUrl}/api/admin/instances/cust-nord/rehydrate`, {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({})
      });
      assert.equal(rehydrateRes.status, 200);
      assert.equal((await rehydrateRes.json()).instance.status, "active");

      // Check audit actorEmail comes from verified session (never spoofed@example.org)
      const overviewRes = await fetch(`${baseUrl}/api/admin/overview`, { headers: adminHeaders });
      assert.equal(overviewRes.status, 200);
      const overview = (await overviewRes.json()) as {
        auditEvents: Array<{ instanceId: string; eventType: string; actorEmail: string }>;
      };
      assert.ok(overview.auditEvents.some(e => e.eventType === "EPHEMERAL_DELETED" && e.actorEmail === "admin@example.org"));
      assert.ok(overview.auditEvents.some(e => e.eventType === "BROKER_TICKET_ISSUED" && e.actorEmail === "alice@example.org"));
      assert.ok(!overview.auditEvents.some(e => e.actorEmail === "spoofed@example.org"));

      // 7. Internal TTL reaper endpoint
      await fetch(`${baseUrl}/api/admin/instances`, {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({
          instanceId: "ephem-short",
          kind: "ephemeral",
          displayName: "Short TTL",
          allowedDomains: ["example.org"],
          ttlHours: 0.5
        })
      });
      nowMs += 45 * 60_000;

      const badReap = await fetch(`${baseUrl}/api/internal/reap-expired`, {
        method: "POST",
        headers: { Authorization: "Bearer wrong-token" }
      });
      assert.equal(badReap.status, 401);

      const goodReap = await fetch(`${baseUrl}/api/internal/reap-expired`, {
        method: "POST",
        headers: { Authorization: `Bearer ${reaperToken}` }
      });
      assert.equal(goodReap.status, 200);
      const reapData = (await goodReap.json()) as { cleanedInstanceIds: string[] };
      assert.deepEqual(reapData.cleanedInstanceIds, ["ephem-short"]);

      // 8. Logout revokes session
      const logoutRes = await fetch(`${baseUrl}/api/admin/auth/logout`, {
        method: "POST",
        headers: adminHeaders
      });
      assert.equal(logoutRes.status, 200);
      const afterLogout = await fetch(`${baseUrl}/api/admin/overview`, { headers: adminHeaders });
      assert.equal(afterLogout.status, 401);
    } finally {
      server.close();
      await sqlDb.close();
    }
  });

  it("supports Fleet CLI commands (create, list, rollout, suspend, resume, offboard, rehydrate, reap-expired) without leaking secrets", async () => {
    const pglite = new PGlite();
    const sqlDb = createPgliteDatabase(pglite);
    await runPendingMigrations(sqlDb, { migrationsDir: MIGRATIONS_DIR });

    const repo = createFleetRepo(sqlDb);
    const adapters = createHarnessAdapters();
    const keys = generateBrokerKeyPair();
    let nowMs = Date.parse("2026-12-23T18:00:00.000Z");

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

    try {
      const createCustCli = await runFleetCli(
        [
          "create",
          "--id",
          "cust-cli",
          "--kind",
          "customer",
          "--name",
          "CLI Kund AB",
          "--domains",
          "example.org",
          "--sha",
          SHA_1,
          "--channel",
          "canary",
          "--root-email",
          "root@example.org",
          "--actor",
          "ops@example.org",
          "--json"
        ],
        { engine }
      );
      assert.equal(createCustCli.exitCode, 0, createCustCli.stderr);
      assert.ok(!createCustCli.stdout.includes("secret-pass"));
      assert.ok(createCustCli.stdout.includes("cust-cli"));

      const createEphemCli = await runFleetCli(
        [
          "create",
          "--id",
          "ephem-cli",
          "--kind",
          "ephemeral",
          "--name",
          "CLI Test",
          "--domains",
          "example.org",
          "--sha",
          SHA_1,
          "--ttl",
          "1",
          "--json"
        ],
        { engine, defaultActorEmail: "ops@example.org" }
      );
      assert.equal(createEphemCli.exitCode, 0, createEphemCli.stderr);

      const listRes = await runFleetCli(["list", "--json"], { engine });
      assert.equal(listRes.exitCode, 0);
      const listParsed = JSON.parse(listRes.stdout) as Array<{ instanceId: string }>;
      assert.equal(listParsed.length, 2);

      const rolloutRes = await runFleetCli(
        ["rollout", "--channel", "canary", "--sha", SHA_2, "--json"],
        { engine, defaultActorEmail: "ops@example.org" }
      );
      assert.equal(rolloutRes.exitCode, 0, rolloutRes.stderr);
      assert.deepEqual(JSON.parse(rolloutRes.stdout).updated, ["cust-cli"]);

      assert.equal((await runFleetCli(["suspend", "--id", "cust-cli"], { engine })).exitCode, 0);
      assert.equal((await runFleetCli(["resume", "--id", "cust-cli"], { engine })).exitCode, 0);
      assert.equal((await runFleetCli(["offboard", "--id", "cust-cli", "--json"], { engine })).exitCode, 0);

      const rehydrateRes = await runFleetCli(["rehydrate", "--id", "cust-cli", "--json"], { engine });
      assert.equal(rehydrateRes.exitCode, 0, rehydrateRes.stderr);
      assert.equal(JSON.parse(rehydrateRes.stdout).status, "active");

      nowMs += 2 * 3_600_000;
      const reapRes = await runFleetCli(["reap-expired", "--json"], { engine });
      assert.equal(reapRes.exitCode, 0);
      assert.deepEqual(JSON.parse(reapRes.stdout).cleanedInstanceIds, ["ephem-cli"]);

      const invalidCli = await runFleetCli(["unknown-cmd"], { engine });
      assert.equal(invalidCli.exitCode, 1);
    } finally {
      await sqlDb.close();
    }
  });

  it("ensures standalone pretest builds backend/dist/db and resolves dist/public inside container layout", async () => {
    const pkgPath = path.resolve(__dirname, "../../package.json");
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as {
      scripts?: Record<string, string>;
    };
    const pretestScript = pkg.scripts?.pretest;
    assert.equal(typeof pretestScript, "string", "fleet-control/package.json måste definiera scripts.pretest");
    assert.ok(pretestScript?.includes("backend"), "pretest måste kontrollera och bygga ../backend");
    assert.ok(pretestScript?.includes("dist"), "pretest måste kontrollera backend/dist/db/index.js");

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-public-dir-"));
    try {
      const distDir = path.join(tmpDir, "work", "dist");
      const distPublicDir = path.join(distDir, "public");
      fs.mkdirSync(distPublicDir, { recursive: true });
      fs.writeFileSync(path.join(distPublicDir, "index.html"), "<html></html>", "utf8");

      const appMod = (await import("../app")) as Record<string, unknown>;
      assert.equal(
        typeof appMod.resolveDefaultPublicDir,
        "function",
        "resolveDefaultPublicDir måste exporteras för containerverifiering"
      );
      const resolveFn = appMod.resolveDefaultPublicDir as (baseDir?: string) => string;
      assert.equal(resolveFn(distDir), distPublicDir);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
