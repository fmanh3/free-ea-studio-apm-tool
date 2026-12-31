import test from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";
import type { AddressInfo } from "node:net";
import { PGlite } from "@electric-sql/pglite";
import WebSocket from "ws";
import * as Y from "yjs";
import {
  APP_PERMISSIONS,
  SYSTEM_DEFAULT_READER_GROUP_ID,
  type AppPermission,
  type IamAdminSummaryDto
} from "../../../shared";
import { generateBrokerKeyPair, signBrokerAssertion } from "../adapters/brokerTicketVerifier";
import type { OidcTokenVerifier, VerifiedOidcClaims } from "../adapters/oidcJwksVerifier";
import { createAppBundle } from "../app";
import { createPgliteDatabase, createRepositories, runPendingMigrations, seedDatabase } from "../db";
import { startServer } from "../server";
import {
  syncSystemIamDefaultsInDb,
  updateIamAccessPolicyInDb,
  upsertIamUserInDb
} from "../services/iamEngine";
import { createSignedSessionToken } from "../services/securityEngine";

const lib0Encoding = require("lib0/dist/encoding.cjs") as {
  createEncoder: () => unknown;
  writeVarUint: (encoder: unknown, v: number) => void;
  toUint8Array: (encoder: unknown) => Uint8Array;
};
const lib0Decoding = require("lib0/dist/decoding.cjs") as {
  createDecoder: (buf: Uint8Array) => unknown;
  readVarUint: (decoder: unknown) => number;
};
const ySyncProtocol = require("y-protocols/dist/sync.cjs") as {
  writeSyncStep1: (encoder: unknown, doc: Y.Doc) => void;
  readSyncMessage: (decoder: unknown, encoder: unknown, doc: Y.Doc, origin: unknown) => number;
  writeUpdate: (encoder: unknown, update: Uint8Array) => void;
};

const WS_CLOSE_FORBIDDEN = 4403;

function createMockOidcVerifier(): OidcTokenVerifier {
  return {
    issuer: "https://idp.example.org",
    audience: "free-apm-test-client",
    configured: true,
    verifyIdToken: async (idToken: string): Promise<VerifiedOidcClaims> => {
      const [emailPart, namePart] = idToken.split("|");
      if (!emailPart || !emailPart.includes("@")) {
        throw new Error("Ogiltig mock OIDC-token.");
      }
      return {
        issuer: "https://idp.example.org",
        audience: "free-apm-test-client",
        sub: `sub-${emailPart}`,
        email: emailPart.trim().toLowerCase(),
        emailVerified: true,
        name: namePart?.trim() || emailPart.split("@")[0]
      };
    }
  };
}

async function apiJson<T>(
  baseUrl: string,
  method: string,
  routePath: string,
  token?: string,
  body?: unknown
): Promise<{ status: number; data: T; error?: string }> {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(`${baseUrl}${routePath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    parsed = { raw: text };
  }
  return {
    status: res.status,
    data: parsed as T,
    error: typeof parsed.error === "string" ? parsed.error : undefined
  };
}

async function loginOidc(baseUrl: string, email: string, name?: string) {
  return apiJson<{
    success: boolean;
    token: string;
    accessMode: string;
    user: { email: string; name: string; isRoot: boolean; permissions: AppPermission[] };
  }>(baseUrl, "POST", "/api/auth/oidc", undefined, {
    idToken: `${email}|${name ?? email}`
  });
}

async function expectWsCloseCode(wsUrl: string, headers?: Record<string, string>): Promise<number> {
  return await new Promise<number>((resolve, reject) => {
    const ws = new WebSocket(wsUrl, headers ? { headers } : undefined);
    let settled = false;
    ws.on("unexpected-response", (_req, res) => {
      if (settled) return;
      settled = true;
      resolve(-(res.statusCode ?? 0));
    });
    ws.on("close", (code: number) => {
      if (settled) return;
      settled = true;
      resolve(code);
    });
    ws.on("open", () => {
      setTimeout(() => {
        if (!settled) {
          settled = true;
          ws.close();
          reject(new Error("Expected server to close WebSocket, but it stayed open"));
        }
      }, 400);
    });
    ws.on("error", () => {
      // Handled via close/unexpected-response
    });
  });
}

async function connectYjsClient(wsUrl: string): Promise<{ ws: WebSocket; doc: Y.Doc }> {
  const doc = new Y.Doc();
  const ws = new WebSocket(wsUrl);
  ws.binaryType = "arraybuffer";

  await new Promise<void>((resolve, reject) => {
    let synced = false;
    const timeout = setTimeout(() => {
      if (!synced) reject(new Error("Timed out waiting for Yjs WebSocket sync"));
    }, 3_000);

    ws.on("message", (raw: Buffer | ArrayBuffer | Buffer[]) => {
      const u8 =
        raw instanceof ArrayBuffer
          ? new Uint8Array(raw)
          : Array.isArray(raw)
          ? new Uint8Array(Buffer.concat(raw))
          : new Uint8Array(raw);
      const dec = lib0Decoding.createDecoder(u8);
      const msgType = lib0Decoding.readVarUint(dec);
      if (msgType === 0) {
        const enc = lib0Encoding.createEncoder();
        lib0Encoding.writeVarUint(enc, 0);
        const syncType = ySyncProtocol.readSyncMessage(dec, enc, doc, "ws-remote");
        const reply = lib0Encoding.toUint8Array(enc);
        if (reply.length > 1) {
          ws.send(reply);
        }
        if (syncType === 1 && !synced) {
          synced = true;
          clearTimeout(timeout);
          resolve();
        }
      }
    });

    ws.once("open", () => {
      const enc = lib0Encoding.createEncoder();
      lib0Encoding.writeVarUint(enc, 0);
      ySyncProtocol.writeSyncStep1(enc, doc);
      ws.send(lib0Encoding.toUint8Array(enc));
    });
    ws.once("error", err => {
      clearTimeout(timeout);
      reject(err);
    });
  });

  return { ws, doc };
}

test("Suite 1: fail-closed invite_only login PEP (OIDC & Broker), external consultant, ROOT_ADMIN_EMAILS & GET /api/auth/me (#307)", async () => {
  const sqlDb = createPgliteDatabase(new PGlite());
  await runPendingMigrations(sqlDb);
  await seedDatabase(sqlDb);

  const brokerKeys = generateBrokerKeyPair();
  const prevRootEnv = process.env.ROOT_ADMIN_EMAILS;
  process.env.ROOT_ADMIN_EMAILS = "root.lead@example.org";

  const bundle = createAppBundle({
    sqlDb,
    requireDatabase: true,
    nodeEnv: "production",
    appEnv: "production",
    instanceId: "cust-rbac-test",
    sharedPassword: null,
    sessionSecret: "suite1-rbac-secret-0123456789abcdef",
    allowedDomains: ["example.org"],
    oidcVerifier: createMockOidcVerifier(),
    authBrokerUrl: "https://control.example.org",
    authBrokerPublicKey: brokerKeys.publicKeySpkiB64
  });

  const server = await new Promise<import("http").Server>(resolve => {
    const s = bundle.app.listen(0, "127.0.0.1", () => resolve(s));
  });

  try {
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const nowSec = Math.floor(Date.now() / 1000);

    // 1. Default invite_only: uninvited colleague@example.org is denied (403) on BOTH OIDC & Broker
    const uninvitedOidc = await loginOidc(baseUrl, "colleague@example.org", "Oinbjuden Kollega");
    assert.equal(uninvitedOidc.status, 403);

    const uninvitedTicket = signBrokerAssertion(
      {
        aud: "cust-rbac-test",
        jti: `jti-uninvited-${crypto.randomUUID()}`,
        sub: "sub-uninvited",
        email: "colleague@example.org",
        iat: nowSec,
        exp: nowSec + 60
      },
      brokerKeys.privateKeyPem
    );
    const uninvitedBroker = await apiJson<{ error: string }>(
      baseUrl,
      "POST",
      "/api/auth/broker-exchange",
      undefined,
      { ticket: uninvitedTicket }
    );
    assert.equal(uninvitedBroker.status, 403);

    // 2. ROOT_ADMIN_EMAILS user enters in invite_only with all 7 APP_PERMISSIONS
    const rootLogin = await loginOidc(baseUrl, "Root.Lead@Example.org", "Root Lead");
    assert.equal(rootLogin.status, 200);
    assert.equal(rootLogin.data.user.isRoot, true);
    assert.deepEqual([...rootLogin.data.user.permissions].sort(), [...APP_PERMISSIONS].sort());
    assert.equal(rootLogin.data.accessMode, "invite_only");

    const meRoot = await apiJson<{
      success: boolean;
      accessMode: string;
      user: { email: string; isRoot: boolean; permissions: AppPermission[] };
    }>(baseUrl, "GET", "/api/auth/me", rootLogin.data.token);
    assert.equal(meRoot.status, 200);
    assert.equal(meRoot.data.success, true);
    assert.equal(meRoot.data.user.email, "root.lead@example.org");
    assert.equal(meRoot.data.user.isRoot, true);
    assert.equal(meRoot.data.accessMode, "invite_only");
    assert.deepEqual([...meRoot.data.user.permissions].sort(), [...APP_PERMISSIONS].sort());

    // 3. Invite external consultant outside ALLOWED_DOMAINS (partner.example.org) with group + direct role union
    const inviteRes = await apiJson<{ user: { status: string; effectivePermissions: AppPermission[] } }>(
      baseUrl,
      "POST",
      "/api/admin/iam/users",
      rootLogin.data.token,
      {
        email: "consultant@partner.example.org",
        displayName: "Extern Konsult",
        groupIds: [SYSTEM_DEFAULT_READER_GROUP_ID],
        directRoleIds: ["sys-role-studio-modeler"]
      }
    );
    assert.equal(inviteRes.status, 201);
    assert.equal(inviteRes.data.user.status, "invited");

    // External consultant succeeds via OIDC & transitions invited -> active
    const extOidc = await loginOidc(baseUrl, "consultant@partner.example.org", "Extern Konsult");
    assert.equal(extOidc.status, 200);
    assert.equal(extOidc.data.user.isRoot, false);
    assert.deepEqual([...extOidc.data.user.permissions].sort(), ["apm.read", "studio.read", "studio.write"].sort());

    const meExt = await apiJson<{
      success: boolean;
      accessMode: string;
      user: { email: string; isRoot: boolean; permissions: AppPermission[] };
    }>(baseUrl, "GET", "/api/auth/me", extOidc.data.token);
    assert.equal(meExt.status, 200);
    assert.equal(meExt.data.user.isRoot, false);
    assert.deepEqual([...meExt.data.user.permissions].sort(), ["apm.read", "studio.read", "studio.write"].sort());

    // External consultant also succeeds via SSO Broker exchange
    const extTicket = signBrokerAssertion(
      {
        aud: "cust-rbac-test",
        jti: `jti-ext-consult-${crypto.randomUUID()}`,
        sub: "sub-ext",
        email: "consultant@partner.example.org",
        name: "Extern Konsult",
        iat: nowSec,
        exp: nowSec + 60
      },
      brokerKeys.privateKeyPem
    );
    const extBroker = await apiJson<{ token: string; user: { email: string; permissions: AppPermission[] } }>(
      baseUrl,
      "POST",
      "/api/auth/broker-exchange",
      undefined,
      { ticket: extTicket }
    );
    assert.equal(extBroker.status, 200);
    assert.equal(extBroker.data.user.email, "consultant@partner.example.org");
    assert.deepEqual([...extBroker.data.user.permissions].sort(), ["apm.read", "studio.read", "studio.write"].sort());
  } finally {
    if (prevRootEnv === undefined) delete process.env.ROOT_ADMIN_EMAILS;
    else process.env.ROOT_ADMIN_EMAILS = prevRootEnv;
    await new Promise<void>(resolve => server.close(() => resolve()));
    await bundle.closeResources();
    await sqlDb.close();
  }
});

test("Suite 2: domain_open Reader matrix, requirePermission across routers, MCP tool gating & prod dev_password cap (#307)", async () => {
  const sqlDb = createPgliteDatabase(new PGlite());
  await runPendingMigrations(sqlDb);
  await seedDatabase(sqlDb);

  const prevRootEnv = process.env.ROOT_ADMIN_EMAILS;
  process.env.ROOT_ADMIN_EMAILS = "root.suite2@example.org";

  const bundle = createAppBundle({
    sqlDb,
    requireDatabase: true,
    nodeEnv: "production",
    appEnv: "staging",
    instanceId: "rbac-matrix-test",
    sharedPassword: "prod-ephem-password",
    sessionSecret: "suite2-rbac-secret-0123456789abcdef",
    allowedDomains: ["example.org"],
    oidcVerifier: createMockOidcVerifier()
  });

  const server = await new Promise<import("http").Server>(resolve => {
    const s = bundle.app.listen(0, "127.0.0.1", () => resolve(s));
  });

  try {
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    const rootLogin = await loginOidc(baseUrl, "root.suite2@example.org", "Root Suite2");
    assert.equal(rootLogin.status, 200);

    // Switch instance to domain_open with Läsare (sys-grp-readers: apm.read + studio.read)
    const policyPut = await apiJson<{ policy: { accessMode: string } }>(
      baseUrl,
      "PUT",
      "/api/admin/iam/policy",
      rootLogin.data.token,
      { accessMode: "domain_open", defaultGroupId: SYSTEM_DEFAULT_READER_GROUP_ID }
    );
    assert.equal(policyPut.status, 200);
    assert.equal(policyPut.data.policy.accessMode, "domain_open");

    const readerLogin = await loginOidc(baseUrl, "reader@example.org", "Läsare Kollega");
    assert.equal(readerLogin.status, 200);
    assert.deepEqual([...readerLogin.data.user.permissions].sort(), ["apm.read", "studio.read"].sort());
    const readerToken = readerLogin.data.token;

    // Allowed read endpoints (200)
    const allowedReads: Array<[string, string, unknown?]> = [
      ["GET", "/api/graph/nodes"],
      ["GET", "/api/matrix"],
      ["GET", "/api/proposals"],
      ["GET", "/api/questions"],
      ["GET", "/api/initiatives"],
      ["GET", "/api/procurements"],
      ["GET", "/api/folders"],
      ["GET", "/api/boards"],
      ["POST", "/api/lenses/evaluate", { nodes: [], edges: [], lensId: "standard" }],
      ["POST", "/api/initiatives/init-slag-1/baseline", { freeze: false }],
      ["GET", "/api/objects/app-0/diagram-occurrences"]
    ];
    for (const [method, path, body] of allowedReads) {
      const r = await apiJson(baseUrl, method, path, readerToken, body);
      assert.equal(r.status, 200, `Expected 200 for reader on ${method} ${path}, got ${r.status} (${r.error})`);
    }

    // Forbidden write, govern, mcp, and admin endpoints for Reader (403)
    const forbiddenForReader: Array<[string, string, unknown?]> = [
      ["POST", "/api/graph/nodes", { id: "app-x", name: "Denied App", type: "Applikation" }],
      ["POST", "/api/explorer/bulk-set-field", { objectIds: ["app-0"], fieldName: "tempo", value: 3 }],
      ["POST", "/api/proposals", { objectId: "app-0", fieldName: "tempo", proposedValue: "3" }],
      ["POST", "/api/proposals/prop-1/decide", { decision: "accepted" }],
      ["POST", "/api/initiatives", { name: "Denied Initiative" }],
      ["POST", "/api/initiatives/init-slag-1/baseline", { freeze: true }],
      ["POST", "/api/initiatives/init-slag-1/p25-review", { reviewerPersonId: "person-1", decision: "Approved" }],
      ["POST", "/api/procurements", { initiativeId: "init-slag-1", title: "Denied Proc" }],
      ["POST", "/api/folders", { name: "Denied Folder" }],
      ["POST", "/api/boards", { name: "Denied Board" }],
      ["POST", "/api/auth/mcp-token", { ttlMinutes: 15 }],
      ["POST", "/api/graph/seed", {}],
      ["POST", "/api/graph/bulk-import", { nodes: [], edges: [] }],
      ["GET", "/api/admin/iam/summary"]
    ];
    for (const [method, path, body] of forbiddenForReader) {
      const r = await apiJson(baseUrl, method, path, readerToken, body);
      assert.equal(r.status, 403, `Expected 403 for reader on ${method} ${path}, got ${r.status}`);
    }

    // Production dev_password gets apm.read, apm.write, apm.mcp, studio.read, studio.write — NEVER apm.govern or instance.admin
    const devLogin = await apiJson<{
      token: string;
      user: { isRoot: boolean; permissions: AppPermission[] };
    }>(baseUrl, "POST", "/api/auth/login", undefined, { password: "prod-ephem-password" });
    assert.equal(devLogin.status, 200);
    assert.equal(devLogin.data.user.isRoot, false);
    assert.deepEqual(
      [...devLogin.data.user.permissions].sort(),
      ["apm.mcp", "apm.read", "apm.write", "studio.read", "studio.write"].sort()
    );
    assert.equal((await apiJson(baseUrl, "GET", "/api/admin/iam/summary", devLogin.data.token)).status, 403);
    assert.equal((await apiJson(baseUrl, "POST", "/api/graph/seed", devLogin.data.token, {})).status, 403);
    assert.equal(
      (await apiJson(baseUrl, "POST", "/api/proposals/prop-1/decide", devLogin.data.token, { decision: "accepted" })).status,
      403
    );

    // Custom role with only [apm.read, apm.mcp]: can mint MCP token and run read tool, blocked (403) on write MCP tools
    const mcpRoleRes = await apiJson<{ role: { id: string } }>(
      baseUrl,
      "POST",
      "/api/admin/iam/roles",
      rootLogin.data.token,
      { name: "MCP Läsare", appScope: "apm", permissions: ["apm.read", "apm.mcp"] }
    );
    assert.equal(mcpRoleRes.status, 201);
    await apiJson(baseUrl, "POST", "/api/admin/iam/users", rootLogin.data.token, {
      email: "mcp.reader@example.org",
      groupIds: [],
      directRoleIds: [mcpRoleRes.data.role.id]
    });

    const mcpUserLogin = await loginOidc(baseUrl, "mcp.reader@example.org", "MCP Reader");
    assert.equal(mcpUserLogin.status, 200);
    const mintMcp = await apiJson<{ token: string }>(
      baseUrl,
      "POST",
      "/api/auth/mcp-token",
      mcpUserLogin.data.token,
      { ttlMinutes: 15 }
    );
    assert.equal(mintMcp.status, 200);

    const mcpReadCall = await apiJson<{ result?: { content?: unknown[] }; error?: { code: number } }>(
      baseUrl,
      "POST",
      "/api/mcp",
      mintMcp.data.token,
      { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "find_apm", arguments: { query: "Portal" } } }
    );
    assert.equal(mcpReadCall.status, 200);
    assert.ok(mcpReadCall.data.result?.content);

    const mcpDeniedApmWrite = await apiJson<{ error?: { code: number } }>(
      baseUrl,
      "POST",
      "/api/mcp",
      mintMcp.data.token,
      {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "propose_object", arguments: { type: "Applikation", name: "Denied", rationale: "test" } }
      }
    );
    assert.equal(mcpDeniedApmWrite.status, 403);
    assert.equal(mcpDeniedApmWrite.data.error?.code, -32003);

    const mcpDeniedStudioWrite = await apiJson<{ error?: { code: number } }>(
      baseUrl,
      "POST",
      "/api/mcp",
      mintMcp.data.token,
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "save_page", arguments: { boardId: "board-1", name: "Denied Flik", nodes: [], edges: [] } }
      }
    );
    assert.equal(mcpDeniedStudioWrite.status, 403);
    assert.equal(mcpDeniedStudioWrite.data.error?.code, -32003);
  } finally {
    if (prevRootEnv === undefined) delete process.env.ROOT_ADMIN_EMAILS;
    else process.env.ROOT_ADMIN_EMAILS = prevRootEnv;
    await new Promise<void>(resolve => server.close(() => resolve()));
    await bundle.closeResources();
    await sqlDb.close();
  }
});

test("Suite 3: /api/admin/iam/* CRUD, system protection, Root anti-lockout, non-Root admin guard, immediate revocation & audit_events (#307)", async () => {
  const sqlDb = createPgliteDatabase(new PGlite());
  await runPendingMigrations(sqlDb);
  await seedDatabase(sqlDb);

  const prevRootEnv = process.env.ROOT_ADMIN_EMAILS;
  process.env.ROOT_ADMIN_EMAILS = "env.root@example.org";

  const bundle = createAppBundle({
    sqlDb,
    requireDatabase: true,
    nodeEnv: "production",
    appEnv: "production",
    instanceId: "iam-admin-crud-test",
    sharedPassword: null,
    sessionSecret: "suite3-rbac-secret-0123456789abcdef",
    allowedDomains: ["example.org"],
    oidcVerifier: createMockOidcVerifier()
  });

  const server = await new Promise<import("http").Server>(resolve => {
    const s = bundle.app.listen(0, "127.0.0.1", () => resolve(s));
  });

  try {
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const rootLogin = await loginOidc(baseUrl, "env.root@example.org", "Env Root");
    assert.equal(rootLogin.status, 200);
    const rootToken = rootLogin.data.token;

    // 1. Summary lists 6 system roles, 4 system groups, invite_only policy & env.root
    const summaryRes = await apiJson<IamAdminSummaryDto>(baseUrl, "GET", "/api/admin/iam/summary", rootToken);
    assert.equal(summaryRes.status, 200);
    assert.equal(summaryRes.data.roles.filter(r => r.isSystem).length, 6);
    assert.equal(summaryRes.data.groups.filter(g => g.isSystem).length, 4);

    // 2. Role & group CRUD + 403 on system role/group mutation + duplicate
    const sysRoleEditDenied = await apiJson(
      baseUrl,
      "PUT",
      "/api/admin/iam/roles/sys-role-apm-reader",
      rootToken,
      { name: "Hacked" }
    );
    assert.equal(sysRoleEditDenied.status, 403);
    assert.equal((await apiJson(baseUrl, "DELETE", "/api/admin/iam/groups/sys-grp-readers", rootToken)).status, 403);

    const dupRoleRes = await apiJson<{ role: { id: string; isSystem: boolean } }>(
      baseUrl,
      "POST",
      "/api/admin/iam/roles/sys-role-apm-architect/duplicate",
      rootToken,
      { name: "Egen Arkitektkopia" }
    );
    assert.equal(dupRoleRes.status, 201);
    assert.equal(dupRoleRes.data.role.isSystem, false);

    const editCustomRole = await apiJson<{ role: { name: string } }>(
      baseUrl,
      "PUT",
      `/api/admin/iam/roles/${dupRoleRes.data.role.id}`,
      rootToken,
      { name: "Uppdaterad Egen Roll", permissions: ["apm.read", "apm.write"] }
    );
    assert.equal(editCustomRole.status, 200);
    assert.equal(editCustomRole.data.role.name, "Uppdaterad Egen Roll");

    const dupGroupRes = await apiJson<{ group: { id: string; isSystem: boolean } }>(
      baseUrl,
      "POST",
      "/api/admin/iam/groups/sys-grp-readers/duplicate",
      rootToken,
      { name: "Egen Läsgrupp" }
    );
    assert.equal(dupGroupRes.status, 201);
    assert.equal(dupGroupRes.data.group.isSystem, false);

    // 3. Non-Root Miljöadministratör (instance.admin without isRoot) cannot escalate to Root or edit/delete Root
    await apiJson(baseUrl, "POST", "/api/admin/iam/users", rootToken, {
      email: "delegated.admin@example.org",
      groupIds: [],
      directRoleIds: ["sys-role-instance-admin"]
    });
    const adminLogin = await loginOidc(baseUrl, "delegated.admin@example.org", "Delegated Admin");
    assert.equal(adminLogin.status, 200);
    assert.equal(adminLogin.data.user.isRoot, false);

    const escalateDenied = await apiJson(baseUrl, "POST", "/api/admin/iam/users", adminLogin.data.token, {
      email: "attacker@example.org",
      isRoot: true
    });
    assert.equal(escalateDenied.status, 403);

    const editRootDenied = await apiJson(
      baseUrl,
      "PATCH",
      "/api/admin/iam/users/env.root@example.org",
      adminLogin.data.token,
      { displayName: "Tampered" }
    );
    assert.equal(editRootDenied.status, 403);

    // Env-bootstrapped Root cannot be disabled even by Root itself (409 Anti-Lockout)
    const lockoutEnvRoot = await apiJson(
      baseUrl,
      "PATCH",
      "/api/admin/iam/users/env.root@example.org",
      rootToken,
      { status: "disabled" }
    );
    assert.equal(lockoutEnvRoot.status, 409);

    // 4. Invite regular user, let them authenticate, then immediately revoke via status="disabled"
    await apiJson(baseUrl, "POST", "/api/admin/iam/users", adminLogin.data.token, {
      email: "worker@example.org",
      groupIds: ["sys-grp-architects"]
    });
    const workerLogin = await loginOidc(baseUrl, "worker@example.org", "Arkitekt Worker");
    assert.equal(workerLogin.status, 200);
    const workerToken = workerLogin.data.token;
    assert.equal((await apiJson(baseUrl, "GET", "/api/graph/nodes", workerToken)).status, 200);

    const disableRes = await apiJson<{ revokedSessions: number; user: { status: string } }>(
      baseUrl,
      "PATCH",
      "/api/admin/iam/users/worker@example.org",
      adminLogin.data.token,
      { status: "disabled" }
    );
    assert.equal(disableRes.status, 200);
    assert.equal(disableRes.data.user.status, "disabled");
    assert.ok(disableRes.data.revokedSessions >= 1);

    // Existing Bearer token must fail immediately AND new login must fail with 403
    const afterDisable = await apiJson(baseUrl, "GET", "/api/graph/nodes", workerToken);
    assert.equal(afterDisable.status === 401 || afterDisable.status === 403, true);
    assert.equal((await loginOidc(baseUrl, "worker@example.org")).status, 403);

    // Clean up custom group and custom role, then verify IAM audit events exist in PostgreSQL
    assert.equal(
      (await apiJson(baseUrl, "DELETE", `/api/admin/iam/groups/${dupGroupRes.data.group.id}`, adminLogin.data.token)).status,
      200
    );
    assert.equal(
      (await apiJson(baseUrl, "DELETE", `/api/admin/iam/roles/${dupRoleRes.data.role.id}`, adminLogin.data.token)).status,
      200
    );
    const audits = await createRepositories(sqlDb).governance.listAuditEvents({ limit: 20 });
    assert.equal(audits.some(a => a.eventType.startsWith("IAM_")), true);
  } finally {
    if (prevRootEnv === undefined) delete process.env.ROOT_ADMIN_EMAILS;
    else process.env.ROOT_ADMIN_EMAILS = prevRootEnv;
    await new Promise<void>(resolve => server.close(() => resolve()));
    await bundle.closeResources();
    await sqlDb.close();
  }
});

test("Suite 4 & 5: WebSocket /ws/* Studio gating (4403), binary Yjs read-only enforcement & 503 DB outage (#307)", async () => {
  const sqlDb = createPgliteDatabase(new PGlite());
  await runPendingMigrations(sqlDb);
  await seedDatabase(sqlDb);
  await syncSystemIamDefaultsInDb(sqlDb);
  await upsertIamUserInDb(sqlDb, {
    email: "apm.only@example.org",
    status: "active",
    directRoleIds: ["sys-role-apm-reader"]
  });
  await upsertIamUserInDb(sqlDb, {
    email: "studio.reader@example.org",
    status: "active",
    directRoleIds: ["sys-role-studio-reader"]
  });
  await upsertIamUserInDb(sqlDb, {
    email: "studio.writer@example.org",
    status: "active",
    directRoleIds: ["sys-role-studio-modeler"]
  });
  await updateIamAccessPolicyInDb(sqlDb, {
    accessMode: "domain_open",
    defaultGroupId: SYSTEM_DEFAULT_READER_GROUP_ID,
    actorEmail: "system@example.org"
  });

  process.env.SESSION_SECRET = "suite4-ws-session-secret-0123456789abcdef";
  process.env.ALLOWED_DOMAINS = "example.org";
  const started = await startServer({
    port: 0,
    sqlDb,
    requireDatabase: true,
    runMigrations: false
  });

  const port = (started.server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;
  const wsBase = `ws://127.0.0.1:${port}`;
  let serverStopped = false;

  try {
    // Mint sessions via sessionRepo for our 3 permission tiers
    const repos = createRepositories(sqlDb);
    const { createSignedSessionToken } = await import("../services/securityEngine");
    const secret = process.env.SESSION_SECRET;
    const expiresAt = new Date(Date.now() + 3_600_000).toISOString();

    const makeSessionToken = async (email: string, name: string) => {
      const user = { email, name, authMethod: "oidc" as const };
      const token = createSignedSessionToken(user, secret, 3_600_000);
      await repos.session.createSession(token, user, expiresAt);
      return token;
    };

    const apmOnlyToken = await makeSessionToken("apm.only@example.org", "APM Only");
    const studioReaderToken = await makeSessionToken("studio.reader@example.org", "Studio Reader");
    const studioWriterToken = await makeSessionToken("studio.writer@example.org", "Studio Writer");

    // 1. User without studio.read gets 403 on ws-ticket AND WS 4403 on direct Bearer upgrade
    const noStudioTicket = await apiJson(baseUrl, "POST", "/api/auth/ws-ticket", apmOnlyToken);
    assert.equal(noStudioTicket.status, 403);
    assert.equal(
      await expectWsCloseCode(`${wsBase}/ws/board-1-page-1`, { Authorization: `Bearer ${apmOnlyToken}` }),
      WS_CLOSE_FORBIDDEN
    );

    // 2. Both studio.read (read-only) and studio.write get tickets & connect to same Yjs room
    const readerTicketRes = await apiJson<{ ticket: string }>(baseUrl, "POST", "/api/auth/ws-ticket", studioReaderToken);
    const writerTicketRes = await apiJson<{ ticket: string }>(baseUrl, "POST", "/api/auth/ws-ticket", studioWriterToken);
    assert.equal(readerTicketRes.status, 200);
    assert.equal(writerTicketRes.status, 200);

    const readerClient = await connectYjsClient(
      `${wsBase}/ws/rbac-canvas-room?ticket=${encodeURIComponent(readerTicketRes.data.ticket)}`
    );
    const writerClient = await connectYjsClient(
      `${wsBase}/ws/rbac-canvas-room?ticket=${encodeURIComponent(writerTicketRes.data.ticket)}`
    );

    try {
      // Writer sends update -> broadcasted cleanly to Reader
      writerClient.doc.on("update", (u: Uint8Array, origin: unknown) => {
        if (origin === "local-writer") {
          const enc = lib0Encoding.createEncoder();
          lib0Encoding.writeVarUint(enc, 0);
          ySyncProtocol.writeUpdate(enc, u);
          writerClient.ws.send(lib0Encoding.toUint8Array(enc));
        }
      });
      readerClient.doc.on("update", (u: Uint8Array, origin: unknown) => {
        if (origin === "forged-reader") {
          const enc = lib0Encoding.createEncoder();
          lib0Encoding.writeVarUint(enc, 0);
          ySyncProtocol.writeUpdate(enc, u);
          readerClient.ws.send(lib0Encoding.toUint8Array(enc));
        }
      });

      writerClient.doc.transact(() => {
        writerClient.doc.getMap("nodes").set("n-valid", { id: "n-valid", label: "Godkänd Modellerarnod" });
      }, "local-writer");

      await new Promise(resolve => setTimeout(resolve, 150));
      assert.deepEqual(readerClient.doc.getMap("nodes").get("n-valid"), {
        id: "n-valid",
        label: "Godkänd Modellerarnod"
      });

      // Read-only client tries to send binary Yjs Update injecting "n-forged" -> MUST BE DROPPED server-side
      readerClient.doc.transact(() => {
        readerClient.doc.getMap("nodes").set("n-forged", { id: "n-forged", label: "Olovlig Skrivning" });
      }, "forged-reader");

      await new Promise(resolve => setTimeout(resolve, 200));
      assert.equal(writerClient.doc.getMap("nodes").get("n-forged"), undefined);
      assert.equal(readerClient.ws.readyState, WebSocket.OPEN);

      // Subsequent writer update STILL reaches read-only client
      writerClient.doc.transact(() => {
        writerClient.doc.getMap("nodes").set("n-valid-2", { id: "n-valid-2", label: "Fortsatt Broadcast" });
      }, "local-writer");
      await new Promise(resolve => setTimeout(resolve, 150));
      assert.deepEqual(readerClient.doc.getMap("nodes").get("n-valid-2"), {
        id: "n-valid-2",
        label: "Fortsatt Broadcast"
      });
    } finally {
      readerClient.ws.close();
      writerClient.ws.close();
      readerClient.doc.destroy();
      writerClient.doc.destroy();
    }

    // 3. Suite 5: DB outage returns 503 explicitly on /api/auth/me and /api/admin/iam/summary (ADR 0004)
    serverStopped = true;
    await started.shutdown("TEST");
    await sqlDb.close();

    const closedDb = createPgliteDatabase(new PGlite());
    await closedDb.close();
    const deadSecret = "dead-db-secret-0123456789abcdef01";
    const validSignedToken = createSignedSessionToken(
      { email: "root@example.org", name: "Root Offline", authMethod: "oidc" },
      deadSecret,
      3_600_000
    );
    const deadBundle = createAppBundle({
      sqlDb: closedDb,
      requireDatabase: true,
      nodeEnv: "production",
      sessionSecret: deadSecret
    });
    const deadServer = await new Promise<import("http").Server>(resolve => {
      const s = deadBundle.app.listen(0, "127.0.0.1", () => resolve(s));
    });
    try {
      const deadBase = `http://127.0.0.1:${(deadServer.address() as AddressInfo).port}`;
      const meDead = await apiJson(deadBase, "GET", "/api/auth/me", validSignedToken);
      assert.equal(meDead.status, 503);
      const summaryDead = await apiJson(deadBase, "GET", "/api/admin/iam/summary", validSignedToken);
      assert.equal(summaryDead.status, 503);
    } finally {
      await new Promise<void>(resolve => deadServer.close(() => resolve()));
    }
  } finally {
    if (!serverStopped) {
      await started.shutdown("TEST");
      await sqlDb.close();
    }
    delete process.env.SESSION_SECRET;
    delete process.env.ALLOWED_DOMAINS;
  }
});
