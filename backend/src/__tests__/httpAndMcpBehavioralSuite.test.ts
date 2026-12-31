import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { PGlite } from "@electric-sql/pglite";
import { createAppBundle } from "../app";
import {
  createPgDatabase,
  createPgliteDatabase,
  createRepositories,
  runPendingMigrations,
  seedDatabase,
  type SqlDatabase
} from "../db";
import { createSignedSessionToken } from "../services/securityEngine";

async function apiJson<T>(
  baseUrl: string,
  method: string,
  urlPath: string,
  token: string,
  body?: unknown
): Promise<{ status: number; data: T }> {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body !== undefined ? { "Content-Type": "application/json" } : {})
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });
  const text = await res.text();
  let parsed: unknown = {};
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }
  return { status: res.status, data: parsed as T };
}

async function mcpCall<T>(
  baseUrl: string,
  mcpBearerToken: string,
  method: string,
  params?: Record<string, unknown>
): Promise<{ status: number; result?: T; rawText?: string; error?: { code: number; message: string } }> {
  const res = await fetch(`${baseUrl}/api/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${mcpBearerToken}`
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: `${method}-${Date.now()}`, method, params })
  });
  const body = (await res.json()) as {
    result?: { content?: Array<{ type: string; text: string }> } & Record<string, unknown>;
    error?: { code: number; message: string };
  };
  const rawText = body.result?.content?.[0]?.text;
  let parsed: unknown = body.result;
  if (typeof rawText === "string") {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = rawText;
    }
  }
  return { status: res.status, result: parsed as T, rawText, error: body.error };
}

async function runFullHttpAndMcpBehavioralSuite(sqlDb: SqlDatabase): Promise<void> {
  await runPendingMigrations(sqlDb);
  await seedDatabase(sqlDb);

  const sessionSecret = "behav-session-secret-0123456789abcdef0123456789";
  const mcpApiKey = "mcp-behav-secret-key-987654";
  const bundle = createAppBundle({
    sqlDb,
    requireDatabase: true,
    nodeEnv: "production",
    sharedPassword: "behav-shared-password",
    rootAdminEmails: ["alex.arkitekt@example.org"],
    sessionSecret,
    mcpApiKey
  });

  const server = await new Promise<import("http").Server>(resolve => {
    const s = bundle.app.listen(0, () => resolve(s));
  });

  try {
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    // 1. Auth setup: dev_password session (for 403 on human decisions in prod) + verified OIDC session
    const devLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "behav-shared-password" })
    });
    assert.equal(devLogin.status, 200);
    const devToken = ((await devLogin.json()) as { token: string }).token;

    const oidcUser = { name: "Alex Arkitekt", email: "alex.arkitekt@example.org", authMethod: "oidc" as const };
    const token = createSignedSessionToken(oidcUser, sessionSecret, 3_600_000);
    await createRepositories(sqlDb).session.createSession(
      token,
      oidcUser,
      new Date(Date.now() + 3_600_000).toISOString()
    );

    const configRes = await fetch(`${baseUrl}/api/config`);
    assert.equal(configRes.status, 200);

    // 2. Workspace folders, boards, versions, diff, lens evaluate, preview, expand-node & catalog (#177)
    const foldCreate = await apiJson<{ id: string }>(baseUrl, "POST", "/api/folders", token, {
      id: "fold-behav",
      name: "Beteendetest-mapp"
    });
    assert.equal(foldCreate.status, 200);
    const foldList = await apiJson<Array<{ id: string }>>(baseUrl, "GET", "/api/folders", token);
    assert.equal(foldList.status, 200);
    assert.equal(foldList.data.some(f => f.id === "fold-behav"), true);

    const boardCreate = await apiJson<{ id: string; revision: number }>(baseUrl, "POST", "/api/boards", token, {
      id: "board-behav",
      name: "Beteendetavla",
      folderId: "fold-behav",
      pages: [
        {
          id: "page-as-is",
          name: "As-Is",
          architectureState: "current",
          nodes: [
            { id: "cn-1", type: "appNode", position: { x: 80, y: 80 }, data: { label: "Betalnav", reference: "app-0" } },
            { id: "cn-2", type: "appNode", position: { x: 340, y: 80 }, data: { label: "Fakturatjänst", reference: "app-1", changeStatus: "Avvecklas" } }
          ],
          edges: [
            { id: "ce-1", source: "cn-1", target: "cn-2", data: { relationType: "dependsOn", label: "Kräver" } }
          ]
        }
      ]
    });
    assert.equal(boardCreate.status, 200);
    assert.equal(typeof boardCreate.data.revision, "number");

    const boardConflict = await apiJson(baseUrl, "POST", "/api/boards", token, {
      id: "board-behav",
      name: "Stale Revision",
      pages: [],
      expectedRevision: boardCreate.data.revision + 99
    });
    assert.equal(boardConflict.status, 409);

    const boardsFiltered = await apiJson<Array<{ id: string }>>(
      baseUrl,
      "GET",
      "/api/boards?searchElement=Betalnav",
      token
    );
    assert.equal(boardsFiltered.status, 200);
    assert.equal(boardsFiltered.data.some(b => b.id === "board-behav"), true);

    const v1Res = await apiJson<{ versionNumber: number }>(
      baseUrl,
      "POST",
      "/api/boards/board-behav/pages/page-as-is/versions",
      token,
      { label: "Baseline v1" }
    );
    assert.equal(v1Res.status, 200);
    assert.equal(v1Res.data.versionNumber, 1);

    const nextStateRes = await apiJson<{ success: boolean; page: { id: string; nodes: unknown[] } }>(
      baseUrl,
      "POST",
      "/api/boards/board-behav/pages/page-as-is/next-state",
      token,
      { pruneRetired: true, customName: "To-Be Pruned" }
    );
    assert.equal(nextStateRes.status, 200);
    assert.equal(nextStateRes.data.success, true);

    const compareRes = await apiJson<{ summary: Record<string, unknown> }>(
      baseUrl,
      "GET",
      "/api/boards/board-behav/compare?onlyDifferences=true",
      token
    );
    assert.equal(compareRes.status, 200);
    assert.ok(compareRes.data.summary);

    const diffRes = await apiJson<{ addedNodes: unknown[]; removedNodes: unknown[] }>(
      baseUrl,
      "GET",
      `/api/boards/board-behav/pages/${nextStateRes.data.page.id}/diff?againstPageId=page-as-is`,
      token
    );
    assert.equal(diffRes.status, 200);
    assert.equal(diffRes.data.removedNodes.length, 1);

    const diffVerRes = await apiJson(
      baseUrl,
      "GET",
      "/api/boards/board-behav/pages/page-as-is/diff?againstVersion=1",
      token
    );
    assert.equal(diffVerRes.status, 200);

    const restoreMissing = await apiJson(
      baseUrl,
      "POST",
      "/api/boards/board-behav/pages/page-as-is/versions/999/restore",
      token
    );
    assert.equal(restoreMissing.status, 404);

    const restoreOk = await apiJson<{ success: boolean; restoredVersion: number }>(
      baseUrl,
      "POST",
      "/api/boards/board-behav/pages/page-as-is/versions/1/restore",
      token
    );
    assert.equal(restoreOk.status, 200);
    assert.equal(restoreOk.data.restoredVersion, 1);

    const lensEval = await apiJson<{ lensId: string }>(baseUrl, "POST", "/api/lenses/evaluate", token, {
      lensId: "tempo",
      nodes: [{ id: "cn-1", data: { label: "Betalnav", reference: "app-0" } }],
      edges: []
    });
    assert.equal(lensEval.status, 200);
    assert.equal(lensEval.data.lensId, "tempo");

    const lensSave = await apiJson<{ lensId: string }>(
      baseUrl,
      "POST",
      "/api/boards/board-behav/pages/page-as-is/lens",
      token,
      { lensId: "lifecycle" }
    );
    assert.equal(lensSave.status, 200);
    assert.equal(lensSave.data.lensId, "lifecycle");

    const previewSvgRes = await fetch(`${baseUrl}/api/boards/board-behav/pages/page-as-is/preview?lensId=lifecycle`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(previewSvgRes.status, 200);
    assert.ok((await previewSvgRes.text()).includes("<svg"));

    const previewJsonRes = await apiJson<{ svg: string }>(
      baseUrl,
      "GET",
      "/api/boards/board-behav/pages/page-as-is/preview?format=json",
      token
    );
    assert.equal(previewJsonRes.status, 200);
    assert.ok(previewJsonRes.data.svg.includes("<svg"));

    const catalogRes = await apiJson<{ entries: unknown[] }>(
      baseUrl,
      "GET",
      "/api/workspace/catalog?q=Betalnav",
      token
    );
    assert.equal(catalogRes.status, 200);
    assert.ok(catalogRes.data.entries.length >= 1);

    const expandRes = await apiJson<{ spawnedNodes: unknown[] }>(baseUrl, "POST", "/api/ea/expand-node", token, {
      anchorNodeId: "cn-1",
      apmId: "app-0"
    });
    assert.equal(expandRes.status, 200);
    assert.ok(Array.isArray(expandRes.data.spawnedNodes));

    // 3. Graph, Seams, Coverage, Scenarios, Portfolio, Copilot & Stewardship/Lifecycle/Horizon
    const badNode = await apiJson(baseUrl, "POST", "/api/graph/nodes", token, {
      id: "sys-invalid",
      type: "System",
      name: "Ogiltig",
      description: ""
    });
    assert.equal(badNode.status, 400);

    const nodeSave = await apiJson<{ id: string }>(baseUrl, "POST", "/api/graph/nodes", token, {
      id: "app-behav-1",
      type: "Applikation",
      name: "Behavioral App",
      description: "Testapp",
      tempo: 3,
      criticality: "High"
    });
    assert.equal(nodeSave.status, 200);

    const invalidAppCand = await apiJson(baseUrl, "POST", "/api/graph/nodes", token, {
      id: "app-cand-invalid",
      type: "Applikation",
      name: "Invalid Candidate App",
      description: "isCandidate tillhör enbart Produkt/Leverantör i v4",
      isCandidate: true
    });
    assert.equal(invalidAppCand.status, 400);

    const candNodeSave = await apiJson(baseUrl, "POST", "/api/graph/nodes", token, {
      id: "prod-cand-behav-1",
      type: "Produkt",
      name: "Candidate Product",
      description: "Kandidat",
      isCandidate: true
    });
    assert.equal(candNodeSave.status, 200);

    const candBlock = await apiJson(baseUrl, "POST", "/api/graph/edges", token, {
      id: "edge-cand-block",
      sourceId: "app-behav-1",
      targetId: "prod-cand-behav-1",
      type: "INTEGRATES"
    });
    assert.equal(candBlock.status, 409);

    const edgeSave = await apiJson(baseUrl, "POST", "/api/graph/edges", token, {
      id: "edge-behav-1",
      sourceId: "app-behav-1",
      targetId: "app-0",
      type: "INTEGRATES",
      coupling: 0.7
    });
    assert.equal(edgeSave.status, 200);

    const blastOk = await apiJson<{ riskScore: number }>(baseUrl, "GET", "/api/graph/blast-radius/app-behav-1", token);
    assert.equal(blastOk.status, 200);
    assert.equal(typeof blastOk.data.riskScore, "number");

    const blast404 = await apiJson(baseUrl, "GET", "/api/graph/blast-radius/does-not-exist", token);
    assert.equal(blast404.status, 404);

    const seamsRes = await apiJson<{ seams: Array<{ id: string }> }>(baseUrl, "GET", "/api/seams", token);
    assert.equal(seamsRes.status, 200);
    const badSeamAction = await apiJson(baseUrl, "POST", "/api/seams/any/action", token, { action: "InvalidMove" });
    assert.equal(badSeamAction.status, 400);
    if (seamsRes.data.seams.length > 0) {
      const seamOk = await apiJson(
        baseUrl,
        "POST",
        `/api/seams/${encodeURIComponent(seamsRes.data.seams[0].id)}/action`,
        token,
        { action: "Isolera" }
      );
      assert.equal(seamOk.status, 200);
    }

    const covRes = await apiJson<{ coverage: unknown[] }>(baseUrl, "GET", "/api/capabilities/coverage", token);
    assert.equal(covRes.status, 200);

    const scenList = await apiJson<Array<{ id: string; decisions?: Array<{ id: string; alternatives: Array<{ id: string }> }> }>>(
      baseUrl,
      "GET",
      "/api/scenarios",
      token
    );
    assert.equal(scenList.status, 200);
    if (scenList.data[0]?.decisions?.[0]?.alternatives?.[0]) {
      const d = scenList.data[0].decisions[0];
      const decideScen = await apiJson(baseUrl, "POST", `/api/scenarios/${scenList.data[0].id}/decide`, token, {
        decisionId: d.id,
        alternativeId: d.alternatives[0].id
      });
      assert.equal(decideScen.status, 200);
    }

    const chatRes = await apiJson<{ response: string }>(baseUrl, "POST", "/api/copilot/chat", token, {
      message: "Vilka GDPR-klassade informationsnoder finns?"
    });
    assert.equal(chatRes.status, 200);
    assert.ok(chatRes.data.response.includes("GDPR"));

    assert.equal((await apiJson(baseUrl, "GET", "/api/portfolio/obsolescence", token)).status, 200);
    assert.equal(
      (await apiJson(baseUrl, "POST", "/api/portfolio/obsolescence", token, { name: "Node.js 18", eolDate: "2025-04-30" })).status,
      200
    );
    assert.equal((await apiJson(baseUrl, "GET", "/api/portfolio/replacements", token)).status, 200);
    assert.equal(
      (await apiJson(baseUrl, "POST", "/api/portfolio/replacements", token, { name: "Node.js 22" })).status,
      200
    );

    assert.equal((await apiJson(baseUrl, "GET", "/api/matrix?preset=app-info", token)).status, 200);
    assert.equal((await apiJson(baseUrl, "GET", "/api/lifecycle/horizon", token)).status, 200);
    assert.equal(
      (await apiJson(baseUrl, "POST", "/api/graph/nodes", token, {
        id: "comp-pg",
        type: "Komponent",
        name: "PostgreSQL Test",
        description: "DB-komponent för livscykelbindning",
        componentType: "PlatformService"
      })).status,
      200
    );
    assert.equal(
      (await apiJson(baseUrl, "POST", "/api/lifecycle/versions", token, { componentId: "comp-pg", versionCycle: "17" })).status,
      200
    );
    assert.equal(
      (await apiJson(baseUrl, "POST", "/api/lifecycle/bindings", token, { appId: "app-0", componentId: "comp-pg" })).status,
      200
    );
    assert.equal((await apiJson(baseUrl, "POST", "/api/lifecycle/sync", token, { targetSlug: "nodejs" })).status, 200);
    assert.equal((await apiJson(baseUrl, "GET", "/api/stewardship", token)).status, 200);

    // dev_password gets 403 on stewardship confirm in production; OIDC gets 200
    assert.equal((await apiJson(baseUrl, "POST", "/api/stewardship/app-behav-1/confirm", devToken)).status, 403);
    assert.equal((await apiJson(baseUrl, "POST", "/api/stewardship/app-behav-1/confirm", token)).status, 200);
    assert.equal(
      (await apiJson(baseUrl, "POST", "/api/stewardship/app-behav-1/flag", token, { reason: "Behöver granskning" })).status,
      200
    );
    assert.equal((await apiJson(baseUrl, "GET", "/api/integrations/analysis", token)).status, 200);
    assert.equal(
      (await apiJson(baseUrl, "POST", "/api/integrations/discover", token, {
        sourceName: "Behavioral App",
        targetName: "Kundregister",
        protocol: "HTTPS"
      })).status,
      200
    );
    const scanRes = await apiJson<{ alerts: Array<{ id: string }> }>(baseUrl, "POST", "/api/horizon/scan", token, {
      minSeverity: "Medium"
    });
    assert.equal(scanRes.status, 200);
    assert.equal((await apiJson(baseUrl, "GET", "/api/horizon/alerts", token)).status, 200);
    if (scanRes.data.alerts.length > 0) {
      assert.equal(
        (await apiJson(baseUrl, "POST", `/api/horizon/alerts/${scanRes.data.alerts[0].id}/acknowledge`, token, { note: "Noterat" })).status,
        200
      );
    }

    // 4. Governance & all structural proposal kinds (dryRun, accept, reject dedup ignore, unignore, batch)
    const propCreate = await apiJson<{ id: string }>(baseUrl, "POST", "/api/proposals", token, {
      objectId: "app-behav-1",
      fieldName: "description",
      proposedValue: "Uppdaterad beskrivning",
      rationale: "Beteendetest"
    });
    assert.equal(propCreate.status, 200);
    assert.equal(
      (await apiJson(baseUrl, "POST", `/api/proposals/${propCreate.data.id}/decide`, devToken, { decision: "accepted" })).status,
      403
    );
    assert.equal(
      (await apiJson(baseUrl, "POST", `/api/proposals/${propCreate.data.id}/decide`, token, { decision: "accepted" })).status,
      200
    );

    const dryStruct = await apiJson<{ dryRun: boolean; proposals: unknown[] }>(
      baseUrl,
      "POST",
      "/api/structural-proposals",
      token,
      {
        batchTitle: "DryRun batch",
        dryRun: true,
        items: [
          {
            proposalKind: "NyttObjekt",
            rationale: "Testa ny applikation",
            nodePayload: { id: "app-struct-1", type: "Applikation", name: "Struct App", description: "Via proposal" }
          }
        ]
      }
    );
    assert.equal(dryStruct.status, 200);
    assert.equal(dryStruct.data.dryRun, true);

    const liveBatch = await apiJson<{ batchId: string; proposals: Array<{ id: string; dedupKey: string }> }>(
      baseUrl,
      "POST",
      "/api/structural-proposals",
      token,
      {
        batchTitle: "Live struct batch",
        dryRun: false,
        items: [
          {
            proposalKind: "NyttObjekt",
            rationale: "Skapa nod",
            nodePayload: { id: "app-struct-1", type: "Applikation", name: "Struct App", description: "Via proposal" }
          },
          {
            proposalKind: "NyRelation",
            rationale: "Ny koppling",
            edgePayload: { id: "edge-struct-1", sourceId: "app-behav-1", targetId: "app-0", type: "ACCESSES", reads: true }
          },
          {
            proposalKind: "Paverkan",
            rationale: "Initiativpåverkan",
            impactPayload: {
              initiativeId: "init-slag-1",
              initiativeName: "Slag 1",
              objectId: "app-behav-1",
              objectName: "Behavioral App",
              objectType: "Applikation",
              changeType: "Förändras"
            }
          },
          {
            proposalKind: "TaBortRelation",
            rationale: "Avveckla tillfällig koppling",
            targetEdgeId: "edge-behav-1"
          }
        ]
      }
    );
    assert.equal(liveBatch.status, 200);
    assert.equal(liveBatch.data.proposals.length, 4);

    // Reject one item (adds to ignored_dedup_keys), then unignore it
    const lastItem = liveBatch.data.proposals[3];
    const rejectOne = await apiJson(
      baseUrl,
      "POST",
      `/api/structural-proposals/${lastItem.id}/decide`,
      token,
      { decision: "rejected", comment: "Avslås" }
    );
    assert.equal(rejectOne.status, 200);

    // Approve remaining items via batch decide
    const batchApprove = await apiJson<{ success: boolean; count: number }>(
      baseUrl,
      "POST",
      `/api/structural-proposals/batch/${liveBatch.data.batchId}/decide`,
      token,
      { decision: "accepted", comment: "Godkänt" }
    );
    assert.equal(batchApprove.status, 200);
    assert.equal(batchApprove.data.count, 3);

    const unignoreRes = await apiJson(
      baseUrl,
      "DELETE",
      `/api/structural-proposals/ignored/${encodeURIComponent(lastItem.dedupKey)}`,
      token
    );
    assert.equal(unignoreRes.status, 200);

    // 5. Transformation (Zon 4) & Domain Ingest / Quality endpoints
    const initCreate = await apiJson<{ id: string }>(baseUrl, "POST", "/api/initiatives", token, {
      id: "init-behav-1",
      name: "Beteendeinitiativ"
    });
    assert.equal(initCreate.status, 200);
    assert.equal((await apiJson(baseUrl, "GET", "/api/initiatives", token)).status, 200);
    assert.equal((await apiJson(baseUrl, "GET", "/api/initiatives/init-behav-1", token)).status, 200);
    assert.equal(
      (await apiJson(baseUrl, "POST", "/api/initiatives/init-behav-1/impacts", token, {
        objectId: "app-behav-1",
        objectName: "Behavioral App",
        objectType: "Applikation",
        changeType: "Modify"
      })).status,
      200
    );
    assert.equal((await apiJson(baseUrl, "GET", "/api/initiatives/init-behav-1/derived-impact", token)).status, 200);
    assert.equal((await apiJson(baseUrl, "GET", "/api/intersections", token)).status, 200);
    assert.equal((await apiJson(baseUrl, "GET", "/api/initiatives-overlap", token)).status, 200);
    assert.equal((await apiJson(baseUrl, "GET", "/api/requirement-libraries", token)).status, 200);
    assert.equal((await apiJson(baseUrl, "GET", "/api/requirement-libraries/requirements", token)).status, 200);

    assert.equal((await apiJson(baseUrl, "GET", "/api/procurements", token)).status, 200);
    assert.equal((await apiJson(baseUrl, "GET", "/api/procurements/proc-billing-1", token)).status, 200);
    assert.equal((await apiJson(baseUrl, "GET", "/api/decisions/proc-billing-1/assessments", token)).status, 200);

    const xlsxRes = await fetch(`${baseUrl}/api/procurements/proc-billing-1/requirements-matrix.xlsx`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(xlsxRes.status, 200);
    const xlsxBytes = new Uint8Array(await xlsxRes.arrayBuffer());
    assert.equal(xlsxBytes[0], 0x50);
    assert.equal(xlsxBytes[1], 0x4b);

    assert.equal((await apiJson(baseUrl, "GET", "/api/ingest/entra-overview", token)).status, 200);
    assert.equal((await apiJson(baseUrl, "POST", "/api/ingest/entra-apps", token, { dryRun: true })).status, 200);
    assert.equal((await apiJson(baseUrl, "GET", "/api/ingest/version-presets", token)).status, 200);
    assert.equal(
      (await apiJson(baseUrl, "POST", "/api/ingest/version-scan", token, {
        targetObjectId: "app-0",
        artifacts: [{ fileName: "package.json", content: '{"dependencies":{"react":"19.0.0"}}' }],
        dryRun: true
      })).status,
      200
    );
    assert.equal((await apiJson(baseUrl, "GET", "/api/product-domains", token)).status, 200);
    assert.equal((await apiJson(baseUrl, "GET", "/api/product-domains/cross-seams", token)).status, 200);
    assert.equal((await apiJson(baseUrl, "GET", "/api/questions", token)).status, 200);
    assert.equal((await apiJson(baseUrl, "GET", "/api/data-quality", token)).status, 200);
    assert.equal((await apiJson(baseUrl, "GET", "/api/data-quality/templates", token)).status, 200);
    assert.equal((await apiJson(baseUrl, "GET", "/api/data-quality/templates/Applikation", token)).status, 200);

    // 6. MCP JSON-RPC end-to-end over HTTP (/api/mcp)
    const unauthMcp = await fetch(`${baseUrl}/api/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" })
    });
    assert.equal(unauthMcp.status, 401);

    const mcpInfo = await fetch(`${baseUrl}/api/mcp`);
    assert.equal(mcpInfo.status, 200);

    // Static MCP_API_KEY is disabled on /api/mcp in production (ADR 0022); mint short-lived scoped MCP token instead
    const staticKeyRejected = await fetch(`${baseUrl}/api/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-mcp-api-key": mcpApiKey },
      body: JSON.stringify({ jsonrpc: "2.0", id: "static-key-prod", method: "initialize" })
    });
    assert.equal(staticKeyRejected.status, 401);

    const mcpTokenMint = await apiJson<{ token: string; scope: string }>(
      baseUrl,
      "POST",
      "/api/auth/mcp-token",
      token,
      { ttlMinutes: 60 }
    );
    assert.equal(mcpTokenMint.status, 200);
    assert.equal(mcpTokenMint.data.scope, "mcp");
    const prodMcpToken = mcpTokenMint.data.token;

    const initMcp = await mcpCall<{ serverInfo: { name: string } }>(baseUrl, prodMcpToken, "initialize");
    assert.equal(initMcp.status, 200);
    assert.equal(initMcp.result?.serverInfo.name, "free-ea-studio-mcp");

    const toolsMcp = await mcpCall<{ tools: unknown[] }>(baseUrl, prodMcpToken, "tools/list");
    assert.equal(toolsMcp.status, 200);
    assert.ok((toolsMcp.result?.tools?.length ?? 0) >= 52);

    const applyRes = await mcpCall<{ changeId: string; boardId: string; pageId: string }>(
      baseUrl,
      prodMcpToken,
      "tools/call",
      {
        name: "apply_spec",
        arguments: {
          boardId: "board-behav",
          board: "Beteendetavla",
          page: { id: "page-mcp", name: "MCP Flik" },
          autoLayout: true,
          nodes: [
            { key: "n1", kind: "application", name: "Betalnav", apm: "app-0" },
            { key: "n2", kind: "information", name: "Betalorder", apm: "info-0" }
          ],
          edges: [{ from: "n1", to: "n2", kind: "dataFlow", label: "Läser" }]
        }
      }
    );
    assert.equal(applyRes.status, 200);
    assert.ok(applyRes.result?.changeId);

    const mcpToolCalls: Array<{ name: string; arguments: Record<string, unknown> }> = [
      { name: "list_boards", arguments: {} },
      { name: "get_page", arguments: { boardId: "board-behav", pageId: "page-mcp" } },
      { name: "describe_page", arguments: { boardId: "board-behav", pageId: "page-mcp" } },
      { name: "validate_canvas_layout", arguments: { boardId: "board-behav", pageId: "page-mcp" } },
      { name: "get_canvas_preview", arguments: { boardId: "board-behav", pageId: "page-mcp" } },
      { name: "set_lens", arguments: { boardId: "board-behav", pageId: "page-mcp", lensId: "tempo" } },
      { name: "save_version", arguments: { boardId: "board-behav", pageId: "page-mcp", label: "MCP v1" } },
      { name: "list_versions", arguments: { boardId: "board-behav", pageId: "page-mcp" } },
      { name: "diff_page", arguments: { boardId: "board-behav", pageId: "page-mcp", againstVersion: 1 } },
      { name: "restore_version", arguments: { boardId: "board-behav", pageId: "page-mcp", versionNumber: 1 } },
      { name: "compare_pages", arguments: { boardId: "board-behav", onlyDifferences: true } },
      { name: "find_apm", arguments: { query: "Betal" } },
      { name: "get_vocabulary", arguments: {} },
      { name: "get_matrix", arguments: { preset: "app-info" } },
      { name: "get_data_quality", arguments: {} },
      { name: "get_data_quality_leverage", arguments: {} },
      { name: "get_contract_template", arguments: { objectType: "Applikation" } },
      { name: "list_questions", arguments: { persona: "A8" } },
      { name: "get_product_domain_portfolio", arguments: {} },
      { name: "get_cross_domain_seams", arguments: {} },
      { name: "get_entra_sso_compliance", arguments: {} },
      { name: "scan_ecosystem_horizon_changes", arguments: { minSeverity: "High" } },
      { name: "list_initiatives", arguments: {} },
      { name: "list_intersections", arguments: {} },
      { name: "get_initiative_overlap", arguments: {} },
      { name: "list_requirement_libraries", arguments: {} },
      { name: "get_procurement", arguments: { procurementId: "proc-billing-1" } },
      { name: "get_decision_assessment", arguments: { decisionOrProcId: "proc-billing-1" } },
      { name: "list_proposals", arguments: {} }
    ];

    for (const tc of mcpToolCalls) {
      const res = await mcpCall(baseUrl, prodMcpToken, "tools/call", tc);
      assert.equal(res.status, 200, `MCP tool '${tc.name}' failed: ${res.error?.message}`);
      assert.equal(res.error, undefined, `MCP tool '${tc.name}' returned error: ${res.error?.message}`);
    }

    const undoRes = await mcpCall<{ success: boolean }>(baseUrl, prodMcpToken, "tools/call", {
      name: "undo",
      arguments: { changeId: applyRes.result!.changeId }
    });
    assert.equal(undoRes.status, 200);
    assert.equal(undoRes.result?.success, true);

    const unknownToolRes = await mcpCall(baseUrl, prodMcpToken, "tools/call", {
      name: "non_existent_tool_xyz",
      arguments: {}
    });
    assert.equal(unknownToolRes.error?.code, -32601);

    // Cleanup board & folder + delete node/edge via REST
    assert.equal((await apiJson(baseUrl, "DELETE", "/api/graph/edges/edge-behav-1", token)).status, 200);
    assert.equal((await apiJson(baseUrl, "DELETE", "/api/graph/nodes/app-behav-1", token)).status, 200);
    assert.equal((await apiJson(baseUrl, "DELETE", "/api/boards/board-behav", token)).status, 200);
    assert.equal((await apiJson(baseUrl, "DELETE", "/api/folders/fold-behav", token)).status, 200);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    await bundle.closeResources();
  }
}

describe("Epic 5 (#177): Comprehensive HTTP & MCP Behavioral Suite (PGlite & Postgres)", () => {
  it("executes all REST routers and MCP workflows against PGlite", async () => {
    const sqlDb = createPgliteDatabase(new PGlite());
    await runFullHttpAndMcpBehavioralSuite(sqlDb);
  });

  it("executes all REST routers and MCP workflows against PostgreSQL when DATABASE_URL is configured (CI postgres:17)", async () => {
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) {
      return;
    }

    const schemaName = `test_behavioral_${Date.now()}`;
    const adminDb = createPgDatabase({ connectionString: databaseUrl });
    await adminDb.exec(`CREATE SCHEMA IF NOT EXISTS ${schemaName}`);

    const pgDb = createPgDatabase({ connectionString: databaseUrl, searchPath: schemaName });
    try {
      await runFullHttpAndMcpBehavioralSuite(pgDb);
    } finally {
      await pgDb.close();
      await adminDb.exec(`DROP SCHEMA IF EXISTS ${schemaName} CASCADE`);
      await adminDb.close();
    }
  });
});
