import assert from "node:assert/strict";
import fs from "node:fs/promises";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import zlib from "node:zlib";
import { PGlite } from "@electric-sql/pglite";
import type { OidcTokenVerifier, VerifiedOidcClaims } from "../adapters/oidcJwksVerifier";
import { createAppBundle } from "../app";
import { runLandscapeWorkbookCli } from "../cli/landscapeWorkbookCli";
import {
  clearAllDomainDataPreservingIamInTx,
  createPgliteDatabase,
  createRepositories,
  inspectDomainVsIamCounts,
  runPendingMigrations,
  seedDatabase
} from "../db";
import { upsertIamUserInDb } from "../services/iamEngine";
import type { LandscapeWorkbookExecutionReport, LandscapeWorkbookProfile } from "../services/landscapeWorkbookTypes";

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      crc = (crc & 1) !== 0 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function escapeXml(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function buildMinimalWorkbookBuffer(): Buffer {
  const sst = ["ID", "Systemnamn", "Typ", "Driftmiljö/plattform", "Status", "SYS-101", "Clean Core App", "Applikation", "Extern SaaS", "I drift"];
  const sstIdx = new Map(sst.map((s, i) => [s, i]));
  const c = (ref: string, text: string) => `<c r="${ref}" t="s"><v>${sstIdx.get(text)}</v></c>`;

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="3">${c("A3", "ID")}${c("B3", "Systemnamn")}${c("C3", "Typ")}${c("D3", "Driftmiljö/plattform")}${c("F3", "Status")}</row><row r="4">${c("A4", "SYS-101")}${c("B4", "Clean Core App")}${c("C4", "Applikation")}${c("D4", "Extern SaaS")}${c("F4", "I drift")}</row></sheetData></worksheet>`;
  const wbXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="System" sheetId="1" r:id="rId1"/></sheets></workbook>`;
  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>`;
  const sstXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${sst.length}" uniqueCount="${sst.length}">${sst.map(s => `<si><t>${escapeXml(s)}</t></si>`).join("")}</sst>`;

  const entries = [
    { name: "xl/workbook.xml", data: Buffer.from(wbXml, "utf8") },
    { name: "xl/_rels/workbook.xml.rels", data: Buffer.from(relsXml, "utf8") },
    { name: "xl/sharedStrings.xml", data: Buffer.from(sstXml, "utf8") },
    { name: "xl/worksheets/sheet1.xml", data: Buffer.from(sheetXml, "utf8") }
  ];

  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const deflated = zlib.deflateRawSync(entry.data);
    const sum = crc32(entry.data);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt32LE(sum, 14);
    localHeader.writeUInt32LE(deflated.length, 18);
    localHeader.writeUInt32LE(entry.data.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localParts.push(localHeader, nameBuf, deflated);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt32LE(sum, 16);
    centralHeader.writeUInt32LE(deflated.length, 20);
    centralHeader.writeUInt32LE(entry.data.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt32LE(offset, 42);
    centralParts.push(centralHeader, nameBuf);

    offset += localHeader.length + nameBuf.length + deflated.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, centralBuf, eocd]);
}

function minimalProfile(): LandscapeWorkbookProfile {
  return {
    profileName: "minimal-clean-profile",
    defaultOwnerTeamId: "team-it",
    staticTeams: [{ id: "team-it", name: "IT", department: "Core", teamType: "Platform" }],
    systemsSheet: {
      sheet: "System",
      dataStartRow: 4,
      idCol: "A",
      nameCol: "B",
      typeCol: "C",
      hostingCol: "D",
      statusCol: "F",
      defaultTypeBySourceType: {
        Applikation: { targetType: "Applikation", applicationRole: "Business" }
      }
    }
  };
}

function createMockOidcVerifier(): OidcTokenVerifier {
  return {
    issuer: "https://idp.example.org",
    audience: "free-apm-ingest-test",
    configured: true,
    verifyIdToken: async (idToken: string): Promise<VerifiedOidcClaims> => {
      const [emailPart, namePart] = idToken.split("|");
      return {
        issuer: "https://idp.example.org",
        audience: "free-apm-ingest-test",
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
  headersIn: Record<string, string>,
  body?: unknown
) {
  const headers: Record<string, string> = { ...headersIn };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(`${baseUrl}${routePath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let data = {} as T & { error?: string };
  if (text) {
    data = JSON.parse(text) as T & { error?: string };
  }
  return { status: res.status, data };
}

test("POST /api/ingest/landscape-workbook enforces admin gate for replace_domain_keep_iam and preserves IAM & sessions (#391)", async () => {
  const sqlDb = createPgliteDatabase(new PGlite());
  await runPendingMigrations(sqlDb);
  await seedDatabase(sqlDb, { appEnv: "production", allowProductionSeed: true });
  await upsertIamUserInDb(sqlDb, { email: "root@example.org", isRoot: true, status: "active" });

  const repos = createRepositories(sqlDb);
  await repos.iam.syncSystemDefaults();
  await repos.iam.upsertCustomRole({
    id: "custom-role-viewer",
    name: "Extern Granskare",
    description: "Anpassad testroll",
    appScope: "apm",
    permissions: ["apm.read"]
  });
  await repos.iam.upsertCustomRoleGroup({
    id: "custom-grp-partners",
    name: "Partnergranskare",
    description: "Anpassad testgrupp",
    roleIds: ["custom-role-viewer"]
  });
  await repos.iam.updateAccessPolicy({
    accessMode: "invite_only",
    defaultGroupId: "custom-grp-partners",
    updatedBy: "root@example.org"
  });

  const bundle = createAppBundle({
    sqlDb,
    requireDatabase: true,
    nodeEnv: "production",
    appEnv: "production",
    instanceId: "ingest-reset-test",
    sharedPassword: null,
    sessionSecret: "ingest-reset-test-secret-0123456789abcd",
    allowedDomains: ["example.org"],
    mcpApiKey: "test-mcp-key-not-for-http-routes",
    oidcVerifier: createMockOidcVerifier()
  });

  const server = await new Promise<import("http").Server>(resolve => {
    const s = bundle.app.listen(0, "127.0.0.1", () => resolve(s));
  });

  try {
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const login = (email: string) =>
      apiJson<{ token: string }>(baseUrl, "POST", "/api/auth/oidc", {}, { idToken: `${email}|${email}` });

    const rootToken = (await login("root@example.org")).data.token;

    await apiJson(
      baseUrl,
      "POST",
      "/api/admin/iam/users",
      { Authorization: `Bearer ${rootToken}` },
      { email: "admin@example.org", directRoleIds: ["sys-role-instance-admin"] }
    );
    await apiJson(
      baseUrl,
      "POST",
      "/api/admin/iam/users",
      { Authorization: `Bearer ${rootToken}` },
      { email: "architect@example.org", groupIds: ["sys-grp-architects"] }
    );
    // Invite a party that has NOT logged in yet (must be preserved!)
    await apiJson(
      baseUrl,
      "POST",
      "/api/admin/iam/users",
      { Authorization: `Bearer ${rootToken}` },
      { email: "invited.partner@example.org", groupIds: ["custom-grp-partners"] }
    );

    const adminToken = (await login("admin@example.org")).data.token;
    const architectToken = (await login("architect@example.org")).data.token;

    const xlsxBase64 = buildMinimalWorkbookBuffer().toString("base64");
    const profile = minimalProfile();

    // 1. Machine key blocked with 403
    const mcpRes = await apiJson(
      baseUrl,
      "POST",
      "/api/ingest/landscape-workbook",
      { "x-mcp-api-key": "test-mcp-key-not-for-http-routes" },
      { xlsxBase64, profile, dryRun: false, mode: "replace_domain_keep_iam", confirmProductionReplace: true }
    );
    assert.equal(mcpRes.status, 403);

    // 2. Dry run succeeds and reports seeded demo counts + preserved IAM counts without modifying DB
    const dryRes = await apiJson<LandscapeWorkbookExecutionReport>(
      baseUrl,
      "POST",
      "/api/ingest/landscape-workbook",
      { Authorization: `Bearer ${architectToken}` },
      { xlsxBase64, profile, dryRun: true, mode: "replace_domain_keep_iam" }
    );
    assert.equal(dryRes.status, 200);
    assert.equal(dryRes.data.dryRun, true);
    assert.ok((dryRes.data.beforeCounts?.graphNodes ?? 0) > 10);
    assert.equal(dryRes.data.beforeCounts?.preservedIamUsers, 4);

    // 3. Architect without instance.admin gets 403 on replace_domain_keep_iam apply
    const nonAdminResetRes = await apiJson(
      baseUrl,
      "POST",
      "/api/ingest/landscape-workbook",
      { Authorization: `Bearer ${architectToken}` },
      { xlsxBase64, profile, dryRun: false, mode: "replace_domain_keep_iam", confirmProductionReplace: true }
    );
    assert.equal(nonAdminResetRes.status, 403);

    // 4. instance.admin in production without confirmProductionReplace gets 400
    const missingConfirmRes = await apiJson(
      baseUrl,
      "POST",
      "/api/ingest/landscape-workbook",
      { Authorization: `Bearer ${adminToken}` },
      { xlsxBase64, profile, dryRun: false, mode: "replace_domain_keep_iam", confirmProductionReplace: false }
    );
    assert.equal(missingConfirmRes.status, 400);

    // 5. instance.admin with confirmProductionReplace replaces ALL seeded demo domain data & keeps IAM + sessions intact
    const resetRes = await apiJson<LandscapeWorkbookExecutionReport>(
      baseUrl,
      "POST",
      "/api/ingest/landscape-workbook",
      { Authorization: `Bearer ${adminToken}` },
      { xlsxBase64, profile, dryRun: false, mode: "replace_domain_keep_iam", confirmProductionReplace: true }
    );
    assert.equal(resetRes.status, 200);
    assert.equal(resetRes.data.dryRun, false);
    assert.ok((resetRes.data.applied?.clearedDomainTables.length ?? 0) >= 15);

    const nodesAfter = await repos.graph.listNodes();
    assert.equal(nodesAfter.length, 2); // Clean Core App + IT team
    assert.equal(nodesAfter.some(n => n.node.name === "Clean Core App"), true);
    assert.equal(nodesAfter.some(n => n.node.id === "app-0"), false);

    assert.equal((await repos.transformation.listInitiatives()).length, 0);
    assert.equal((await repos.workspace.listBoards()).length, 0);

    // IAM users (including invited user), custom roles/groups, policy, and active sessions MUST still exist
    const iamUsersAfter = await repos.iam.listUsers();
    assert.equal(iamUsersAfter.length, 4);
    const invitedAfter = iamUsersAfter.find(u => u.email === "invited.partner@example.org");
    assert.ok(invitedAfter);
    assert.equal(invitedAfter.status, "invited");
    assert.deepEqual(invitedAfter.groupIds, ["custom-grp-partners"]);

    assert.ok(await repos.iam.getRoleById("custom-role-viewer"));
    assert.ok(await repos.iam.getRoleGroupById("custom-grp-partners"));
    const policyAfter = await repos.iam.getAccessPolicy();
    assert.equal(policyAfter.accessMode, "invite_only");
    assert.equal(policyAfter.defaultGroupId, "custom-grp-partners");

    // Existing admin & architect sessions still authenticate immediately after domain reset
    const verifyAdminRes = await apiJson<{ users?: Array<{ email: string }> }>(
      baseUrl,
      "GET",
      "/api/admin/iam/summary",
      { Authorization: `Bearer ${adminToken}` }
    );
    assert.equal(verifyAdminRes.status, 200);
    const verifySessionRes = await apiJson<Array<{ id: string }>>(
      baseUrl,
      "GET",
      "/api/graph/nodes",
      { Authorization: `Bearer ${architectToken}` }
    );
    assert.equal(verifySessionRes.status, 200);
    assert.equal(verifySessionRes.data.length, 2);

    // Inspect counts helper also works directly
    const postCounts = await inspectDomainVsIamCounts(sqlDb);
    assert.equal(postCounts.graphNodes, 2);
    assert.equal(postCounts.preservedIamUsers, 4);

    // Direct helper clearAllDomainDataPreservingIamInTx enforces production guard
    await assert.rejects(
      () =>
        sqlDb.withTransaction(tx =>
          clearAllDomainDataPreservingIamInTx(tx, { appEnv: "production", confirmProductionReplace: false })
        ),
      /confirmProductionReplace/
    );
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    await bundle.closeResources();
  }
});

test("runLandscapeWorkbookCli executes --offline-plan and writes report JSON (#391)", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "cli-workbook-test-"));
  try {
    const xlsxPath = path.join(tmpDir, "sample.xlsx");
    const profilePath = path.join(tmpDir, "profile.json");
    const reportPath = path.join(tmpDir, "report.json");

    await fs.writeFile(xlsxPath, buildMinimalWorkbookBuffer());
    await fs.writeFile(profilePath, JSON.stringify(minimalProfile()), "utf8");

    const report = await runLandscapeWorkbookCli([
      "--xlsx",
      xlsxPath,
      "--profile",
      profilePath,
      "--offline-plan",
      "--out-report",
      reportPath
    ]);

    assert.equal(report.dryRun, true);
    assert.equal(report.summary.totalNodes, 2);
    const written = JSON.parse(await fs.readFile(reportPath, "utf8")) as LandscapeWorkbookExecutionReport;
    assert.equal(written.summary.totalNodes, 2);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
