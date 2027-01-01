import test from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { PGlite } from "@electric-sql/pglite";
import type { IamAdminSummaryDto, IamUserDto } from "../../../shared";
import type { OidcTokenVerifier, VerifiedOidcClaims } from "../adapters/oidcJwksVerifier";
import { createAppBundle } from "../app";
import { createPgliteDatabase, createRepositories, runPendingMigrations, seedDatabase } from "../db";
import { bootstrapRootEmailsInDb, upsertIamUserInDb } from "../services/iamEngine";

function createMockOidcVerifier(): OidcTokenVerifier {
  return {
    issuer: "https://idp.example.org",
    audience: "free-apm-bulk-test",
    configured: true,
    verifyIdToken: async (idToken: string): Promise<VerifiedOidcClaims> => {
      const [emailPart, namePart] = idToken.split("|");
      return {
        issuer: "https://idp.example.org",
        audience: "free-apm-bulk-test",
        sub: `sub-${emailPart}`,
        email: emailPart.trim().toLowerCase(),
        emailVerified: true,
        name: namePart?.trim() || emailPart.split("@")[0]
      };
    }
  };
}

async function apiJson<T>(baseUrl: string, method: string, routePath: string, token?: string, body?: unknown) {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(`${baseUrl}${routePath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let data = {} as T & { error?: string };
  try {
    if (text) data = JSON.parse(text) as T & { error?: string };
  } catch (err) {
    console.debug("Non-JSON response:", err);
  }
  return { status: res.status, data };
}

test("POST /api/admin/iam/users/bulk stöder add/remove/replace, sessionsspärr, radering & atomärt Root-skydd (#380)", async () => {
  const sqlDb = createPgliteDatabase(new PGlite());
  await runPendingMigrations(sqlDb);
  await seedDatabase(sqlDb);
  await upsertIamUserInDb(sqlDb, { email: "sole.root@example.org", isRoot: true, status: "active" });

  const bundle = createAppBundle({
    sqlDb,
    requireDatabase: true,
    nodeEnv: "production",
    appEnv: "production",
    instanceId: "iam-bulk-test",
    sharedPassword: null,
    sessionSecret: "iam-bulk-test-secret-0123456789abcdef",
    allowedDomains: ["example.org"],
    oidcVerifier: createMockOidcVerifier()
  });

  const server = await new Promise<import("http").Server>(resolve => {
    const s = bundle.app.listen(0, "127.0.0.1", () => resolve(s));
  });

  try {
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const login = (email: string) =>
      apiJson<{ token: string }>(baseUrl, "POST", "/api/auth/oidc", undefined, { idToken: `${email}|${email}` });

    const rootToken = (await login("sole.root@example.org")).data.token;
    await apiJson(baseUrl, "POST", "/api/admin/iam/users", rootToken, {
      email: "delegated@example.org",
      directRoleIds: ["sys-role-instance-admin"]
    });
    await apiJson(baseUrl, "POST", "/api/admin/iam/users", rootToken, {
      email: "a@partner.example.org",
      groupIds: ["sys-grp-readers"],
      directRoleIds: ["sys-role-studio-modeler"]
    });
    await apiJson(baseUrl, "POST", "/api/admin/iam/users", rootToken, {
      email: "b@partner.example.org",
      groupIds: ["sys-grp-architects"],
      directRoleIds: []
    });
    await apiJson(baseUrl, "POST", "/api/admin/iam/users", rootToken, {
      email: "c@partner.example.org",
      groupIds: ["sys-grp-readers"]
    });

    const delegatedToken = (await login("delegated@example.org")).data.token;
    const userAToken = (await login("a@partner.example.org")).data.token;
    assert.equal((await apiJson(baseUrl, "GET", "/api/graph/nodes", userAToken)).status, 200);

    // 1. update_roles: add preserves existing roles, remove strips specified, replace overwrites
    const addRes = await apiJson<{ affectedCount: number; users: IamUserDto[] }>(
      baseUrl, "POST", "/api/admin/iam/users/bulk", rootToken,
      { emails: ["a@partner.example.org", "b@partner.example.org"], action: "update_roles", rolePatchMode: "add", directRoleIds: ["sys-role-apm-reader"] }
    );
    assert.equal(addRes.status, 200);
    assert.equal(addRes.data.affectedCount, 2);
    assert.deepEqual(addRes.data.users.find(u => u.email === "a@partner.example.org")?.directRoleIds.sort(), ["sys-role-apm-reader", "sys-role-studio-modeler"]);
    assert.deepEqual(addRes.data.users.find(u => u.email === "b@partner.example.org")?.groupIds, ["sys-grp-architects"]);

    const removeRes = await apiJson<{ users: IamUserDto[] }>(
      baseUrl, "POST", "/api/admin/iam/users/bulk", rootToken,
      { emails: ["a@partner.example.org", "b@partner.example.org"], action: "update_roles", rolePatchMode: "remove", directRoleIds: ["sys-role-apm-reader"] }
    );
    assert.equal(removeRes.status, 200);
    assert.deepEqual(removeRes.data.users.find(u => u.email === "a@partner.example.org")?.directRoleIds, ["sys-role-studio-modeler"]);

    const replaceRes = await apiJson<{ users: IamUserDto[] }>(
      baseUrl, "POST", "/api/admin/iam/users/bulk", rootToken,
      { emails: ["b@partner.example.org"], action: "update_roles", rolePatchMode: "replace", groupIds: ["sys-grp-readers"], directRoleIds: [] }
    );
    assert.equal(replaceRes.status, 200);
    assert.deepEqual(replaceRes.data.users[0].groupIds, ["sys-grp-readers"]);

    // 2. Last active Root cannot be disabled or deleted; non-Root cannot touch Root (no partial writes)
    assert.equal(
      (await apiJson(baseUrl, "POST", "/api/admin/iam/users/bulk", rootToken, {
        emails: ["b@partner.example.org", "sole.root@example.org"], action: "set_status", status: "disabled"
      })).status,
      409
    );
    assert.equal(
      (await apiJson(baseUrl, "POST", "/api/admin/iam/users/bulk", rootToken, {
        emails: ["b@partner.example.org", "sole.root@example.org"], action: "delete"
      })).status,
      409
    );
    assert.equal(
      (await apiJson(baseUrl, "POST", "/api/admin/iam/users/bulk", delegatedToken, {
        emails: ["b@partner.example.org", "sole.root@example.org"], action: "set_status", status: "disabled"
      })).status,
      403
    );

    // ROOT_ADMIN_EMAILS account is also rejected atomically (409) even with multiple Roots present
    await bootstrapRootEmailsInDb(sqlDb, "env.root@example.org");
    assert.equal(
      (await apiJson(baseUrl, "POST", "/api/admin/iam/users/bulk", rootToken, {
        emails: ["b@partner.example.org", "env.root@example.org"], action: "delete"
      })).status,
      409
    );
    const midSummary = (await apiJson<IamAdminSummaryDto>(baseUrl, "GET", "/api/admin/iam/summary", rootToken)).data;
    assert.equal(midSummary.users.find(u => u.email === "b@partner.example.org")?.status, "invited");

    // 3. set_status disabled revokes active session immediately; active restores active vs invited
    const disableRes = await apiJson<{ revokedSessions: number; users: IamUserDto[] }>(
      baseUrl, "POST", "/api/admin/iam/users/bulk", rootToken,
      { emails: ["a@partner.example.org", "c@partner.example.org"], action: "set_status", status: "disabled" }
    );
    assert.equal(disableRes.status, 200);
    assert.ok(disableRes.data.revokedSessions >= 1);
    assert.equal((await apiJson(baseUrl, "GET", "/api/graph/nodes", userAToken)).status, 401);

    const reactivateRes = await apiJson<{ users: IamUserDto[] }>(
      baseUrl, "POST", "/api/admin/iam/users/bulk", rootToken,
      { emails: ["a@partner.example.org", "c@partner.example.org"], action: "set_status", status: "active" }
    );
    assert.equal(reactivateRes.status, 200);
    assert.equal(reactivateRes.data.users.find(u => u.email === "a@partner.example.org")?.status, "active");
    assert.equal(reactivateRes.data.users.find(u => u.email === "c@partner.example.org")?.status, "invited");

    // 4. Bulk delete deletes users, revokes active sessions and records audit event
    const userA2Token = (await login("a@partner.example.org")).data.token;
    const deleteRes = await apiJson<{ deletedEmails: string[]; revokedSessions: number }>(
      baseUrl, "POST", "/api/admin/iam/users/bulk", rootToken,
      { emails: ["a@partner.example.org", "b@partner.example.org"], action: "delete" }
    );
    assert.equal(deleteRes.status, 200);
    assert.equal(deleteRes.data.deletedEmails.length, 2);
    assert.ok(deleteRes.data.revokedSessions >= 1);
    assert.equal((await apiJson(baseUrl, "GET", "/api/graph/nodes", userA2Token)).status, 401);

    const audits = await createRepositories(sqlDb).governance.listAuditEvents({ limit: 10 });
    assert.ok(audits.some(a => a.eventType === "IAM_USERS_BULK_DELETED"));
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    await bundle.closeResources();
    await sqlDb.close();
  }
});
