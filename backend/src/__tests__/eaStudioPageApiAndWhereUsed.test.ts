import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { PGlite } from "@electric-sql/pglite";
import * as Y from "yjs";
import { createAppBundle } from "../app";
import {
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

async function withServer(
  fn: (ctx: { baseUrl: string; token: string; mcpApiKey: string; sqlDb: SqlDatabase }) => Promise<void>
): Promise<void> {
  const pglite = new PGlite();
  const sqlDb = createPgliteDatabase(pglite);
  await runPendingMigrations(sqlDb);
  await seedDatabase(sqlDb);

  const sessionSecret = "s2-test-session-secret-0123456789abcdef0123456789";
  const mcpApiKey = "s2-mcp-secret-key-987654";
  const bundle = createAppBundle({
    sqlDb,
    requireDatabase: true,
    nodeEnv: "production",
    sharedPassword: "s2-shared-password",
    rootAdminEmails: ["saga.arkitekt@example.org"],
    sessionSecret,
    mcpApiKey
  });

  const server = await new Promise<import("http").Server>(resolve => {
    const s = bundle.app.listen(0, () => resolve(s));
  });

  try {
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const oidcUser = { name: "Saga Arkitekt", email: "saga.arkitekt@example.org", authMethod: "oidc" as const };
    const token = createSignedSessionToken(oidcUser, sessionSecret, 3_600_000);
    await createRepositories(sqlDb).session.createSession(
      token,
      oidcUser,
      new Date(Date.now() + 3_600_000).toISOString()
    );
    const mcpMintRes = await apiJson<{ token: string }>(baseUrl, "POST", "/api/auth/mcp-token", token, {
      ttlMinutes: 60
    });
    assert.equal(mcpMintRes.status, 200);
    await fn({ baseUrl, token, mcpApiKey: mcpMintRes.data.token, sqlDb });
  } finally {
    await bundle.closeResources().catch(() => {});
    await new Promise<void>(resolve => server.close(() => resolve()));
    await sqlDb.close();
  }
}

describe("Del S2 (#353): Page-Granular HTTP/MCP Endpoints, SQL Catalog & Where-Used", () => {
  it("supports POST/PUT/DELETE /api/boards/:id/pages with independent tab revisions, 409 conflict & Yjs/version cascade", async () => {
    await withServer(async ({ baseUrl, token, sqlDb }) => {
      const repos = createRepositories(sqlDb);
      await repos.workspace.upsertFolder({ id: "fold-s2", name: "Plattformsdomän" });
      await repos.workspace.upsertBoard({
        id: "board-s2",
        name: "Kärnarkitektur S2",
        folderId: "fold-s2",
        pages: [
          {
            id: "page-a",
            name: "Nuläge",
            architectureState: "AsIs",
            reviewStatus: "Draft",
            nodes: [
              { id: "n-a1", type: "appNode", position: { x: 40, y: 40 }, data: { label: "Betalnavet" } }
            ],
            edges: []
          },
          {
            id: "page-b",
            name: "Målbild",
            architectureState: "Target",
            reviewStatus: "Draft",
            nodes: [
              { id: "n-b1", type: "appNode", position: { x: 40, y: 120 }, data: { label: "Orderkärna" } }
            ],
            edges: []
          }
        ]
      });

      // 1. POST creates a third page on the board with canonical fields & synced elements
      const createdRes = await apiJson<{
        id: string;
        boardId: string;
        name: string;
        architectureState: string;
        reviewStatus: string;
        revision: number;
      }>(baseUrl, "POST", "/api/boards/board-s2/pages", token, {
        id: "page-c",
        name: "Omställning Q4",
        architectureState: "Transition",
        reviewStatus: "InReview",
        nodes: [
          {
            id: "n-c1",
            type: "apmRefNode",
            position: { x: 100, y: 100 },
            data: { label: "Kundportal", reference: "app-0", tempo: 99, criticality: "Critical" }
          }
        ],
        edges: []
      });
      assert.equal(createdRes.status, 201);
      assert.equal(createdRes.data.id, "page-c");
      assert.equal(createdRes.data.architectureState, "Transition");
      assert.equal(createdRes.data.reviewStatus, "InReview");
      assert.equal(createdRes.data.revision, 1);

      // Missing board returns 404
      const missingBoardPost = await apiJson(baseUrl, "POST", "/api/boards/board-nonexistent/pages", token, {
        name: "Spökflik"
      });
      assert.equal(missingBoardPost.status, 404);

      // 2. Parallel edits on page-a (rev 1 -> 2) and page-b (rev 1 -> 2) both succeed without overwriting siblings
      const [putARes, putBRes] = await Promise.all([
        apiJson<{ revision: number; nodes: Array<{ id: string; data?: Record<string, unknown> }> }>(
          baseUrl,
          "PUT",
          "/api/boards/board-s2/pages/page-a",
          token,
          {
            name: "Nuläge v2",
            architectureState: "AsIs",
            reviewStatus: "InReview",
            expectedRevision: 1,
            nodes: [
              {
                id: "n-a1",
                type: "appNode",
                position: { x: 50, y: 60 },
                data: { label: "Betalnavet", apmId: "app-0", tempo: 24, criticality: "High", changeStatus: "Förändras" }
              }
            ],
            edges: []
          }
        ),
        apiJson<{ revision: number; nodes: Array<{ id: string }> }>(
          baseUrl,
          "PUT",
          "/api/boards/board-s2/pages/page-b",
          token,
          {
            name: "Målbild v2",
            architectureState: "Target",
            reviewStatus: "Draft",
            expectedRevision: 1,
            nodes: [
              { id: "n-b1", type: "appNode", position: { x: 80, y: 120 }, data: { label: "Orderkärna" } },
              { id: "n-b2", type: "processNode", position: { x: 260, y: 120 }, data: { label: "Bokning" } }
            ],
            edges: []
          }
        )
      ]);
      assert.equal(putARes.status, 200);
      assert.equal(putBRes.status, 200);
      assert.equal(putARes.data.revision, 2);
      assert.equal(putBRes.data.revision, 2);
      assert.equal(putARes.data.nodes[0]?.data?.apmObjectId, "app-0");
      assert.equal(Object.hasOwn(putARes.data.nodes[0]?.data ?? {}, "reference"), false);
      assert.equal(Object.hasOwn(putARes.data.nodes[0]?.data ?? {}, "apmId"), false);
      assert.equal(Object.hasOwn(putARes.data.nodes[0]?.data ?? {}, "tempo"), false);
      assert.equal(Object.hasOwn(putARes.data.nodes[0]?.data ?? {}, "criticality"), false);

      // 3. Stale expectedRevision returns 409 Conflict with structured metadata and leaves page-a untouched
      const conflictRes = await apiJson<{ code?: string; expectedRevision?: number; actualRevision?: number }>(
        baseUrl,
        "PUT",
        "/api/boards/board-s2/pages/page-a",
        token,
        {
          name: "Överskriven flik",
          expectedRevision: 1,
          nodes: [],
          edges: []
        }
      );
      assert.equal(conflictRes.status, 409);
      assert.equal(conflictRes.data.code, "OPTIMISTIC_LOCK_CONFLICT");
      assert.equal(conflictRes.data.expectedRevision, 1);
      assert.equal(conflictRes.data.actualRevision, 2);

      // 4. DELETE removes page-c + cascades board_page_elements, page_versions & yjs_room_updates
      await repos.workspace.savePageVersionSnapshot({
        id: "pv-s2-c1",
        boardId: "board-s2",
        pageId: "page-c",
        versionNumber: 1,
        pageName: "Omställning Q4",
        label: "Snapshot v1",
        savedBy: "Saga Arkitekt",
        savedAt: new Date().toISOString(),
        revision: 1,
        nodesCount: 1,
        edgesCount: 0,
        nodes: [],
        edges: []
      });
      const ydoc = new Y.Doc();
      ydoc.getMap("nodes").set("n-c1", { id: "n-c1", type: "apmRefNode", position: { x: 0, y: 0 }, data: {} });
      const rawUpdate = Y.encodeStateAsUpdate(ydoc);
      await sqlDb.query(
        `INSERT INTO yjs_room_updates (room_key, instance_id, board_id, page_id, update_bytes)
         VALUES ($1, $2, $3, $4, $5)`,
        ["board-s2-page-c", "inst-test-1", "board-s2", "page-c", rawUpdate]
      );

      const delRes = await apiJson<{ success: boolean }>(baseUrl, "DELETE", "/api/boards/board-s2/pages/page-c", token);
      assert.equal(delRes.status, 200);
      assert.equal(delRes.data.success, true);

      const delAgainRes = await apiJson(baseUrl, "DELETE", "/api/boards/board-s2/pages/page-c", token);
      assert.equal(delAgainRes.status, 404);

      const [elementsAfter, versionsAfter, yjsAfter, boardAfter] = await Promise.all([
        repos.workspace.listPageElements("page-c"),
        repos.workspace.listPageVersions("board-s2", "page-c"),
        sqlDb.query<{ cnt: number }>(
          "SELECT COUNT(*)::int AS cnt FROM yjs_room_updates WHERE board_id = $1 AND page_id = $2",
          ["board-s2", "page-c"]
        ),
        repos.workspace.getBoardById("board-s2")
      ]);
      assert.equal(elementsAfter.length, 0);
      assert.equal(versionsAfter.length, 0);
      assert.equal(Number(yjsAfter.rows[0]?.cnt ?? -1), 0);
      assert.deepEqual(
        boardAfter?.pages.map(p => p.id),
        ["page-a", "page-b"]
      );
    });
  });

  it("serves pure-SQL GET /api/workspace/catalog, GET /api/objects/:id/diagram-occurrences, and MCP page + Where-used tools", async () => {
    await withServer(async ({ baseUrl, token, mcpApiKey, sqlDb }) => {
      const repos = createRepositories(sqlDb);
      await repos.workspace.upsertFolder({ id: "fold-core", name: "Kunddomän" });
      await repos.workspace.upsertBoard({
        id: "board-occ-1",
        name: "Betalningskarta",
        folderId: "fold-core",
        pages: [
          {
            id: "page-occ-1",
            name: "Omställning 2026",
            architectureState: "Transition",
            reviewStatus: "InReview",
            nodes: [
              {
                id: "node-pay-ref",
                type: "apmRefNode",
                position: { x: 100, y: 120 },
                data: { label: "Betalningsplattform", apmObjectId: "app-0", changeStatus: "Förändras" }
              },
              {
                id: "node-free",
                type: "processNode",
                position: { x: 300, y: 120 },
                data: { label: "Kreditprövning" }
              }
            ],
            edges: []
          }
        ]
      });

      // 1. SQL-backed GET /api/workspace/catalog?q=...
      const catalogRes = await apiJson<{
        entries: Array<{
          canonicalKey: string;
          name: string;
          objectType: string;
          apmId?: string;
          occurrencesCount: number;
          occurrences: Array<{
            boardId: string;
            boardName: string;
            pageId: string;
            pageName: string;
            architectureState: string;
            nodeId: string;
            changeStatus?: string;
          }>;
        }>;
      }>(baseUrl, "GET", "/api/workspace/catalog?q=Betalningsplattform", token);
      assert.equal(catalogRes.status, 200);
      assert.equal(catalogRes.data.entries.length, 1);
      assert.deepEqual(catalogRes.data.entries[0], {
        canonicalKey: "apm:app-0",
        name: "Betalningsplattform",
        objectType: "apmRef",
        apmId: "app-0",
        occurrencesCount: 1,
        occurrences: [
          {
            boardId: "board-occ-1",
            boardName: "Betalningskarta",
            pageId: "page-occ-1",
            pageName: "Omställning 2026",
            architectureState: "Transition",
            nodeId: "node-pay-ref",
            changeStatus: "Förändras"
          }
        ]
      });

      // 2. Where-used endpoint GET /api/objects/:id/diagram-occurrences
      const occRes = await apiJson<{
        objectId: string;
        occurrences: Array<{
          boardId: string;
          boardName: string;
          folderId: string | null;
          folderName: string | null;
          pageId: string;
          pageName: string;
          architectureState: string;
          reviewStatus: string;
          nodeKind: string;
          label: string;
          canvasNodeId: string;
          localChangeStatus?: string;
        }>;
      }>(baseUrl, "GET", "/api/objects/app-0/diagram-occurrences", token);
      assert.equal(occRes.status, 200);
      assert.equal(occRes.data.objectId, "app-0");
      const matchOcc = occRes.data.occurrences.find(
        o => o.boardId === "board-occ-1" && o.pageId === "page-occ-1"
      );
      assert.deepEqual(matchOcc, {
        boardId: "board-occ-1",
        boardName: "Betalningskarta",
        folderId: "fold-core",
        folderName: "Kunddomän",
        pageId: "page-occ-1",
        pageName: "Omställning 2026",
        architectureState: "Transition",
        reviewStatus: "InReview",
        nodeKind: "apmRefNode",
        label: "Betalningsplattform",
        canvasNodeId: "node-pay-ref",
        localChangeStatus: "Förändras"
      });

      // 3. MCP tools: list, get_diagram_occurrences, save_page & delete_page
      const listTools = await mcpCall<{ tools: Array<{ name: string }> }>(baseUrl, mcpApiKey, "tools/list");
      assert.equal(listTools.status, 200);
      const toolNames = new Set((listTools.result?.tools ?? []).map(t => t.name));
      assert.equal(toolNames.has("save_page"), true);
      assert.equal(toolNames.has("delete_page"), true);
      assert.equal(toolNames.has("get_diagram_occurrences"), true);

      const mcpOcc = await mcpCall<{ objectId: string; occurrences: Array<{ boardId: string; pageId: string }> }>(
        baseUrl,
        mcpApiKey,
        "tools/call",
        { name: "get_diagram_occurrences", arguments: { objectId: "app-0" } }
      );
      assert.equal(mcpOcc.status, 200);
      assert.equal(mcpOcc.error, undefined);
      assert.equal(mcpOcc.result?.objectId, "app-0");
      assert.equal(
        mcpOcc.result?.occurrences.some(o => o.boardId === "board-occ-1" && o.pageId === "page-occ-1"),
        true
      );

      const mcpSavePage = await mcpCall<{ id: string; revision: number }>(
        baseUrl,
        mcpApiKey,
        "tools/call",
        {
          name: "save_page",
          arguments: {
            boardId: "board-occ-1",
            pageId: "page-occ-2",
            name: "MCP-skapad Målbild",
            architectureState: "Target",
            reviewStatus: "Draft",
            nodes: [
              { id: "n-mcp-1", type: "appNode", position: { x: 40, y: 40 }, data: { label: "Ny Modul", apmObjectId: "app-0" } }
            ],
            edges: []
          }
        }
      );
      assert.equal(mcpSavePage.status, 200);
      assert.equal(mcpSavePage.error, undefined);
      assert.equal(mcpSavePage.result?.id, "page-occ-2");
      assert.equal(mcpSavePage.result?.revision, 1);

      const mcpDeletePage = await mcpCall<{ deleted: boolean; pageId: string }>(
        baseUrl,
        mcpApiKey,
        "tools/call",
        {
          name: "delete_page",
          arguments: { boardId: "board-occ-1", pageId: "page-occ-2" }
        }
      );
      assert.equal(mcpDeletePage.status, 200);
      assert.equal(mcpDeletePage.error, undefined);
      assert.equal(mcpDeletePage.result?.deleted, true);
      assert.equal(await repos.workspace.getPageById("page-occ-2"), null);
    });
  });
});
