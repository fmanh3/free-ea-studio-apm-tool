import { Router } from "express";
import { APP_PERMISSIONS } from "../../../shared";
import { createWorkspaceRepo } from "../db/repos/workspaceRepo";
import { handleMcpJsonRpc, MCP_TOOLS } from "../mcp/mcpServer";
import { generateCanvasSvg } from "../canvasRenderer";
import {
  buildPageVersionSnapshot,
  compareBoardPages,
  createNextStatePage,
  diffTwoNodeEdgeSets,
  expandNodeFromApmGraph
} from "../services/eaWorkspaceEngine";
import { listInitiativesRecordsInDb } from "../services/initiativesEngine";
import { evaluatePageLens, type LensId } from "../services/lensesEngine";
import { loadLifecycleVersionsAndBindingsInDb } from "../services/lifecycleEngine";
import { createApiRateLimiter } from "../services/securityEngine";
import {
  type AuthenticatedRequest,
  type BoardPageRecord,
  type CanvasEdgeRecord,
  type CanvasNodeRecord,
  DomainRouteContext,
  requireAnyPermission,
  requirePermission,
  resolveRouteErrorStatus,
  sendRouteError
} from "./routeContext";

/**
 * Modul 5 & 6: Ritmiljö (EA Studio — mappar, tavlor, linser, versioner) samt MCP JSON-RPC.
 */
export function createWorkspaceRouter(ctx: DomainRouteContext): Router {
  const router = Router();
  router.use(createApiRateLimiter());

  function pushToYjs(boardId: string, pageId: string, nodes: CanvasNodeRecord[], edges: CanvasEdgeRecord[]): void {
    ctx.pushPageUpdateToYjs?.(boardId, pageId, nodes, edges);
  }

  router.get("/api/folders", requirePermission("studio.read"), async (_req, res) => {
    try {
      const list = await createWorkspaceRepo(ctx.requireDb()).listFolders();
      res.json(list.map(f => ({ id: f.id, name: f.name, parentId: f.parentId ?? null })));
    } catch (err: unknown) {
      sendRouteError(res, err, "GET /api/folders");
    }
  });

  router.post("/api/folders", requirePermission("studio.write"), async (req, res) => {
    const { id, name, parentId } = (req.body || {}) as { id?: string; name?: string; parentId?: string };
    if (!name) return res.status(400).json({ error: "Namn saknas." });
    const folderId = id || `fold-${Date.now()}`;
    try {
      const saved = await createWorkspaceRepo(ctx.requireDb()).upsertFolder({
        id: folderId,
        name,
        parentId: parentId || undefined
      });
      res.json({ id: saved.id, name: saved.name, parentId: saved.parentId ?? null });
    } catch (err: unknown) {
      sendRouteError(res, err, "POST /api/folders");
    }
  });

  router.delete("/api/folders/:id", requirePermission("studio.write"), async (req, res) => {
    try {
      await createWorkspaceRepo(ctx.requireDb()).deleteFolder(req.params.id);
      res.json({ success: true });
    } catch (err: unknown) {
      sendRouteError(res, err, "DELETE /api/folders/:id");
    }
  });

  router.get("/api/boards", requirePermission("studio.read"), async (req, res) => {
    const { searchElement } = req.query;
    try {
      const query = typeof searchElement === "string" ? searchElement : undefined;
      const summaries = await createWorkspaceRepo(ctx.requireDb()).searchBoardSummaries(query);
      res.json(
        summaries.map(b => ({
          id: b.id,
          name: b.name,
          folderId: b.folderId,
          pageCount: b.pageCount,
          revision: b.revision
        }))
      );
    } catch (err: unknown) {
      sendRouteError(res, err, "GET /api/boards");
    }
  });

  router.get("/api/boards/:id", requirePermission("studio.read"), async (req, res) => {
    try {
      const board = await createWorkspaceRepo(ctx.requireDb()).getBoardById(req.params.id);
      if (!board) return res.status(404).json({ error: "Board hittades inte." });
      res.json(board);
    } catch (err: unknown) {
      sendRouteError(res, err, "GET /api/boards/:id");
    }
  });

  router.get("/api/boards/:id/pages/:pageId/preview", requirePermission("studio.read"), async (req, res) => {
    const { id, pageId } = req.params;
    try {
      const db = ctx.requireDb();
      const workspaceRepo = createWorkspaceRepo(db);
      const board = await workspaceRepo.getBoardById(id);
      if (!board) return res.status(404).json({ error: "Board hittades inte." });

      const pages = Array.isArray(board.pages) ? (board.pages as BoardPageRecord[]) : [];
      const page = pages.find(p => p.id === pageId || p.name?.toLowerCase() === pageId.toLowerCase()) || pages[0];
      if (!page) return res.status(404).json({ error: "Flik hittades inte." });

      const activeLensId = (typeof req.query.lensId === "string" ? req.query.lensId : page.defaultLens || "standard") as LensId;
      let lensEvaluation = undefined;
      if (activeLensId && activeLensId !== "standard") {
        const [{ nodes: gNodes, edges: gEdges }, inits, { versions, bindings }] = await Promise.all([
          ctx.getActiveGraphData(),
          listInitiativesRecordsInDb(db),
          loadLifecycleVersionsAndBindingsInDb(db)
        ]);
        lensEvaluation = evaluatePageLens(page.nodes || [], page.edges || [], gNodes, gEdges, {
          lensId: activeLensId,
          parameterId: typeof req.query.parameterId === "string" ? req.query.parameterId : page.defaultLensParameterId,
          optionId: typeof req.query.optionId === "string" ? req.query.optionId : page.defaultLensOptionId,
          initiatives: inits,
          versions,
          bindings
        });
      }

      const svg = generateCanvasSvg(page.nodes || [], page.edges || [], page.name || "Whiteboard", {
        lensEvaluation
      });

      const format = String(req.query.format || "svg").toLowerCase();
      if (format === "json") {
        return res.json({
          boardId: board.id,
          boardName: board.name,
          pageId: page.id,
          pageName: page.name,
          nodesCount: page.nodes?.length || 0,
          edgesCount: page.edges?.length || 0,
          svg
        });
      }

      res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
      res.send(svg);
    } catch (err: unknown) {
      sendRouteError(res, err, "GET /api/boards/:id/pages/:pageId/preview");
    }
  });

  router.post("/api/boards", requirePermission("studio.write"), async (req, res) => {
    const { id, name, folderId, pages, expectedRevision } = (req.body || {}) as {
      id?: string;
      name?: string;
      folderId?: string;
      pages?: unknown[];
      expectedRevision?: number;
    };
    if (!name) return res.status(400).json({ error: "Namn saknas." });
    const boardId = id || `board-${Date.now()}`;
    try {
      const saved = await createWorkspaceRepo(ctx.requireDb()).upsertBoard(
        {
          id: boardId,
          name,
          folderId: folderId || undefined,
          pages: Array.isArray(pages) ? pages : []
        },
        typeof expectedRevision === "number" ? { expectedRevision } : undefined
      );
      res.json(saved);
    } catch (err: unknown) {
      sendRouteError(res, err, "POST /api/boards");
    }
  });

  router.delete("/api/boards/:id", requirePermission("studio.write"), async (req, res) => {
    try {
      await createWorkspaceRepo(ctx.requireDb()).deleteBoard(req.params.id);
      res.json({ success: true });
    } catch (err: unknown) {
      sendRouteError(res, err, "DELETE /api/boards/:id");
    }
  });

  router.post("/api/boards/:id/pages", requirePermission("studio.write"), async (req, res) => {
    try {
      const workspaceRepo = createWorkspaceRepo(ctx.requireDb());
      const board = await workspaceRepo.getBoardById(req.params.id);
      if (!board) return res.status(404).json({ error: "Board hittades inte." });

      const body = (req.body || {}) as {
        id?: string;
        sortOrder?: number;
        name?: string;
        description?: string;
        architectureState?: string;
        reviewStatus?: string;
        defaultLens?: string;
        defaultLensParameterId?: string;
        defaultLensOptionId?: string;
        viewport?: { x: number; y: number; zoom: number };
        nodes?: CanvasNodeRecord[];
        edges?: CanvasEdgeRecord[];
      };

      const pageId =
        typeof body.id === "string" && body.id.trim().length > 0 ? body.id.trim() : `page-${Date.now()}`;
      const pageName =
        typeof body.name === "string" && body.name.trim().length > 0
          ? body.name.trim()
          : `Flik ${board.pages.length + 1}`;
      const sortOrder = typeof body.sortOrder === "number" ? body.sortOrder : board.pages.length;

      const savedPage = await workspaceRepo.upsertBoardPage({
        id: pageId,
        boardId: board.id,
        sortOrder,
        name: pageName,
        description: body.description,
        architectureState: body.architectureState,
        reviewStatus: body.reviewStatus,
        defaultLens: body.defaultLens,
        defaultLensParameterId: body.defaultLensParameterId,
        defaultLensOptionId: body.defaultLensOptionId,
        viewport: body.viewport,
        nodes: Array.isArray(body.nodes) ? body.nodes : [],
        edges: Array.isArray(body.edges) ? body.edges : []
      });

      pushToYjs(board.id, savedPage.id, savedPage.nodes as CanvasNodeRecord[], savedPage.edges as CanvasEdgeRecord[]);
      res.status(201).json(savedPage);
    } catch (err: unknown) {
      sendRouteError(res, err, "POST /api/boards/:id/pages");
    }
  });

  router.put("/api/boards/:id/pages/:pageId", requirePermission("studio.write"), async (req, res) => {
    try {
      const workspaceRepo = createWorkspaceRepo(ctx.requireDb());
      const board = await workspaceRepo.getBoardById(req.params.id);
      if (!board) return res.status(404).json({ error: "Board hittades inte." });

      const existingPage = await workspaceRepo.getBoardPage(board.id, req.params.pageId);
      const body = (req.body || {}) as {
        sortOrder?: number;
        name?: string;
        description?: string;
        architectureState?: string;
        reviewStatus?: string;
        defaultLens?: string;
        defaultLensParameterId?: string;
        defaultLensOptionId?: string;
        viewport?: { x: number; y: number; zoom: number };
        nodes?: CanvasNodeRecord[];
        edges?: CanvasEdgeRecord[];
        expectedRevision?: number;
      };

      const targetPageId = existingPage?.id ?? req.params.pageId;
      const pageName =
        typeof body.name === "string" && body.name.trim().length > 0
          ? body.name.trim()
          : existingPage?.name || "Flik";

      const savedPage = await workspaceRepo.upsertBoardPage(
        {
          id: targetPageId,
          boardId: board.id,
          sortOrder: body.sortOrder,
          name: pageName,
          description: body.description,
          architectureState: body.architectureState,
          reviewStatus: body.reviewStatus,
          defaultLens: body.defaultLens,
          defaultLensParameterId: body.defaultLensParameterId,
          defaultLensOptionId: body.defaultLensOptionId,
          viewport: body.viewport,
          nodes: Array.isArray(body.nodes) ? body.nodes : undefined,
          edges: Array.isArray(body.edges) ? body.edges : undefined
        },
        typeof body.expectedRevision === "number" ? { expectedRevision: body.expectedRevision } : undefined
      );

      if (body.nodes !== undefined || body.edges !== undefined) {
        pushToYjs(board.id, savedPage.id, savedPage.nodes as CanvasNodeRecord[], savedPage.edges as CanvasEdgeRecord[]);
      }
      res.json(savedPage);
    } catch (err: unknown) {
      sendRouteError(res, err, "PUT /api/boards/:id/pages/:pageId");
    }
  });

  router.delete("/api/boards/:id/pages/:pageId", requirePermission("studio.write"), async (req, res) => {
    try {
      const workspaceRepo = createWorkspaceRepo(ctx.requireDb());
      const board = await workspaceRepo.getBoardById(req.params.id);
      if (!board) return res.status(404).json({ error: "Board hittades inte." });

      const existingPage = await workspaceRepo.getBoardPage(board.id, req.params.pageId);
      if (!existingPage) return res.status(404).json({ error: "Flik hittades inte." });

      const deleted = await workspaceRepo.deleteBoardPage(board.id, existingPage.id);
      if (!deleted) return res.status(404).json({ error: "Flik hittades inte." });
      res.json({ success: true });
    } catch (err: unknown) {
      sendRouteError(res, err, "DELETE /api/boards/:id/pages/:pageId");
    }
  });

  router.post("/api/lenses/evaluate", requirePermission("studio.read"), async (req, res) => {
    try {
      const {
        nodes: pageNodes = [],
        edges: pageEdges = [],
        lensId = "standard",
        parameterId,
        optionId
      } = (req.body || {}) as {
        nodes?: CanvasNodeRecord[];
        edges?: CanvasEdgeRecord[];
        lensId?: string;
        parameterId?: string;
        optionId?: string;
      };
      const db = ctx.requireDb();
      const [{ nodes: gNodes, edges: gEdges }, inits, { versions, bindings }] = await Promise.all([
        ctx.getActiveGraphData(),
        listInitiativesRecordsInDb(db),
        loadLifecycleVersionsAndBindingsInDb(db)
      ]);
      const evaluation = evaluatePageLens(pageNodes, pageEdges, gNodes, gEdges, {
        lensId: lensId as LensId,
        parameterId,
        optionId,
        initiatives: inits,
        versions,
        bindings
      });
      res.json(evaluation);
    } catch (err: unknown) {
      sendRouteError(res, err, "POST /api/lenses/evaluate");
    }
  });

  router.post("/api/boards/:id/pages/:pageId/lens", requirePermission("studio.write"), async (req, res) => {
    try {
      const db = ctx.requireDb();
      const workspaceRepo = createWorkspaceRepo(db);
      const board = await workspaceRepo.getBoardById(req.params.id);
      if (!board) return res.status(404).json({ error: "Board hittades inte." });
      const page = (await workspaceRepo.getBoardPage(board.id, req.params.pageId)) ?? board.pages[0];
      if (!page) return res.status(404).json({ error: "Flik hittades inte." });

      const { lensId = "standard", parameterId, optionId } = (req.body || {}) as {
        lensId?: string;
        parameterId?: string;
        optionId?: string;
      };

      const savedPage = await workspaceRepo.upsertBoardPage(
        {
          id: page.id,
          boardId: board.id,
          sortOrder: page.sortOrder,
          name: page.name,
          description: page.description,
          architectureState: page.architectureState,
          reviewStatus: page.reviewStatus,
          defaultLens: lensId,
          defaultLensParameterId: parameterId || "",
          defaultLensOptionId: optionId || "",
          viewport: page.viewport,
          nodes: page.nodes,
          edges: page.edges
        },
        { expectedRevision: page.revision }
      );

      const [{ nodes: gNodes, edges: gEdges }, inits, { versions, bindings }] = await Promise.all([
        ctx.getActiveGraphData(),
        listInitiativesRecordsInDb(db),
        loadLifecycleVersionsAndBindingsInDb(db)
      ]);
      const evaluation = evaluatePageLens(
        (savedPage.nodes || []) as CanvasNodeRecord[],
        (savedPage.edges || []) as CanvasEdgeRecord[],
        gNodes,
        gEdges,
        {
          lensId: lensId as LensId,
          parameterId,
          optionId,
          initiatives: inits,
          versions,
          bindings
        }
      );
      res.json(evaluation);
    } catch (err: unknown) {
      sendRouteError(res, err, "POST /api/boards/:id/pages/:pageId/lens");
    }
  });

  router.get("/api/boards/:id/compare", requirePermission("studio.read"), async (req, res) => {
    try {
      const board = await createWorkspaceRepo(ctx.requireDb()).getBoardById(req.params.id);
      if (!board) return res.status(404).json({ error: "Board hittades inte." });
      const rawPageIds = typeof req.query.pageIds === "string" ? req.query.pageIds.split(",").filter(Boolean) : undefined;
      const onlyDiff = req.query.onlyDifferences === "true" || req.query.onlyDifferences === "1";
      res.json(compareBoardPages(board, rawPageIds, onlyDiff));
    } catch (err: unknown) {
      sendRouteError(res, err, "GET /api/boards/:id/compare");
    }
  });

  router.get("/api/workspace/catalog", requirePermission("studio.read"), async (req, res) => {
    try {
      const q = typeof req.query.q === "string" ? req.query.q : "";
      const entries = await createWorkspaceRepo(ctx.requireDb()).queryWorkspaceCatalogEntries(q);
      res.json({ entries });
    } catch (err: unknown) {
      sendRouteError(res, err, "GET /api/workspace/catalog");
    }
  });

  router.get(
    "/api/objects/:id/diagram-occurrences",
    requireAnyPermission(["apm.read", "studio.read"]),
    async (req, res) => {
      try {
        const objectId = req.params.id;
        const occurrences = await createWorkspaceRepo(ctx.requireDb()).listDetailedDiagramOccurrencesForObject(objectId);
        res.json({ objectId, occurrences });
      } catch (err: unknown) {
        sendRouteError(res, err, "GET /api/objects/:id/diagram-occurrences");
      }
    }
  );

  router.post("/api/boards/:id/pages/:pageId/next-state", requirePermission("studio.write"), async (req, res) => {
    try {
      const workspaceRepo = createWorkspaceRepo(ctx.requireDb());
      const board = await workspaceRepo.getBoardById(req.params.id);
      if (!board) return res.status(404).json({ error: "Board hittades inte." });
      const cloned = structuredClone(board);
      const newPage = createNextStatePage(cloned, req.params.pageId, {
        pruneRetired: Boolean(req.body?.pruneRetired),
        customName: req.body?.customName
      });
      const savedPage = await workspaceRepo.upsertBoardPage({
        id: newPage.id,
        boardId: board.id,
        sortOrder: board.pages.length,
        name: newPage.name,
        architectureState: newPage.architectureState,
        reviewStatus: newPage.reviewStatus,
        defaultLens: newPage.defaultLens,
        nodes: newPage.nodes,
        edges: newPage.edges
      });
      const savedBoard = await workspaceRepo.getBoardById(board.id);
      res.json({ success: true, page: savedPage, board: savedBoard });
    } catch (err: unknown) {
      sendRouteError(res, err, "POST /api/boards/:id/pages/:pageId/next-state");
    }
  });

  router.post("/api/ea/expand-node", requirePermission("studio.read"), async (req, res) => {
    try {
      const { anchorNodeId, anchorX = 200, anchorY = 200, apmId, label, nodeType, existingApmIds = [] } =
        (req.body || {}) as {
          anchorNodeId?: string;
          anchorX?: number;
          anchorY?: number;
          apmId?: string;
          label?: string;
          nodeType?: string;
          existingApmIds?: string[];
        };
      if (!anchorNodeId) return res.status(400).json({ error: "anchorNodeId krävs." });
      const { nodes: gNodes, edges: gEdges } = await ctx.getActiveGraphData();
      const expanded = expandNodeFromApmGraph(
        { anchorNodeId, anchorX, anchorY, apmId, label, nodeType, existingApmIds },
        gNodes,
        gEdges
      );
      res.json(expanded);
    } catch (err: unknown) {
      sendRouteError(res, err, "POST /api/ea/expand-node");
    }
  });

  router.get("/api/boards/:id/pages/:pageId/versions", requirePermission("studio.read"), async (req, res) => {
    try {
      const versions = await createWorkspaceRepo(ctx.requireDb()).listPageVersions(req.params.id, req.params.pageId);
      res.json({ versions });
    } catch (err: unknown) {
      sendRouteError(res, err, "GET /api/boards/:id/pages/:pageId/versions");
    }
  });

  router.post("/api/boards/:id/pages/:pageId/versions", requirePermission("studio.write"), async (req: AuthenticatedRequest, res) => {
    try {
      const workspaceRepo = createWorkspaceRepo(ctx.requireDb());
      const board = await workspaceRepo.getBoardById(req.params.id);
      if (!board) return res.status(404).json({ error: "Board hittades inte." });
      const pages = Array.isArray(board.pages) ? (board.pages as BoardPageRecord[]) : [];
      const page = pages.find(p => p.id === req.params.pageId) || pages[0];
      if (!page) return res.status(404).json({ error: "Flik hittades inte." });

      const existingVersions = await workspaceRepo.listPageVersions(board.id, page.id);
      const snap = buildPageVersionSnapshot(board, page, existingVersions, {
        label: req.body?.label,
        savedBy: req.body?.savedBy || req.user?.name || "Arkitekt"
      });
      const savedSnap = await workspaceRepo.savePageVersionSnapshot(snap);
      res.json(savedSnap);
    } catch (err: unknown) {
      sendRouteError(res, err, "POST /api/boards/:id/pages/:pageId/versions");
    }
  });

  router.post("/api/boards/:id/pages/:pageId/versions/:versionNumber/restore", requirePermission("studio.write"), async (req, res) => {
    try {
      const workspaceRepo = createWorkspaceRepo(ctx.requireDb());
      const board = await workspaceRepo.getBoardById(req.params.id);
      if (!board) return res.status(404).json({ error: "Board hittades inte." });
      const page = (await workspaceRepo.getBoardPage(board.id, req.params.pageId)) ?? board.pages[0];
      if (!page) return res.status(404).json({ error: "Flik hittades inte." });

      const snap = await workspaceRepo.getPageVersion(
        board.id,
        page.id,
        Number(req.params.versionNumber)
      );
      if (!snap) {
        return res.status(404).json({ error: `Version v${req.params.versionNumber} hittades inte.` });
      }
      const restoredPage = await workspaceRepo.upsertBoardPage(
        {
          id: page.id,
          boardId: board.id,
          sortOrder: page.sortOrder,
          name: page.name,
          description: page.description,
          architectureState: page.architectureState,
          reviewStatus: page.reviewStatus,
          defaultLens: page.defaultLens,
          defaultLensParameterId: page.defaultLensParameterId,
          defaultLensOptionId: page.defaultLensOptionId,
          viewport: page.viewport,
          nodes: structuredClone(snap.nodes),
          edges: structuredClone(snap.edges)
        },
        { expectedRevision: page.revision }
      );
      pushToYjs(board.id, restoredPage.id, restoredPage.nodes as CanvasNodeRecord[], restoredPage.edges as CanvasEdgeRecord[]);
      res.json({ success: true, page: restoredPage, restoredVersion: snap.versionNumber });
    } catch (err: unknown) {
      sendRouteError(res, err, "POST /api/boards/:id/pages/:pageId/versions/:versionNumber/restore");
    }
  });

  router.get("/api/boards/:id/pages/:pageId/diff", requirePermission("studio.read"), async (req, res) => {
    try {
      const workspaceRepo = createWorkspaceRepo(ctx.requireDb());
      const board = await workspaceRepo.getBoardById(req.params.id);
      if (!board) return res.status(404).json({ error: "Board hittades inte." });
      const pages = Array.isArray(board.pages) ? (board.pages as BoardPageRecord[]) : [];
      const page = pages.find(p => p.id === req.params.pageId) || pages[0];
      if (!page) return res.status(404).json({ error: "Flik hittades inte." });

      let baseNodes: CanvasNodeRecord[] = [];
      let baseEdges: CanvasEdgeRecord[] = [];
      let baseLabel = "Tom baslinje";

      if (req.query.againstVersion !== undefined) {
        const vers = await workspaceRepo.listPageVersions(board.id, page.id);
        const v = vers.find(x => x.versionNumber === Number(req.query.againstVersion));
        if (!v) return res.status(404).json({ error: `Version v${req.query.againstVersion} hittades inte.` });
        baseNodes = v.nodes as CanvasNodeRecord[];
        baseEdges = v.edges as CanvasEdgeRecord[];
        baseLabel = v.label;
      } else if (typeof req.query.againstPageId === "string") {
        const other = pages.find(p => p.id === req.query.againstPageId);
        if (!other) return res.status(404).json({ error: "Jämförelseflik hittades inte." });
        baseNodes = other.nodes || [];
        baseEdges = other.edges || [];
        baseLabel = other.name;
      }

      const diff = diffTwoNodeEdgeSets(
        board.id,
        page.id,
        baseLabel,
        baseNodes,
        baseEdges,
        page.name,
        page.nodes || [],
        page.edges || []
      );
      res.json(diff);
    } catch (err: unknown) {
      sendRouteError(res, err, "GET /api/boards/:id/pages/:pageId/diff");
    }
  });

  router.get("/api/mcp", (_req, res) => {
    res.json({
      status: "ok",
      name: "free-ea-studio-mcp",
      protocolVersion: "2024-11-05",
      toolsCount: MCP_TOOLS.length,
      tools: MCP_TOOLS.map(t => ({ name: t.name, description: t.description }))
    });
  });

  router.post("/api/mcp", async (req: AuthenticatedRequest, res) => {
    try {
      const grantedPermissions = req.authz
        ? req.authz.isRoot
          ? new Set(APP_PERMISSIONS)
          : req.authz.permissions
        : undefined;
      const response = (await handleMcpJsonRpc(req.body, {
        sqlDb: ctx.sqlDb,
        requireDatabase: true,
        getGraph: ctx.getActiveGraphData,
        graphStoreAdapter: ctx.graphStoreAdapter,
        createProposal: ctx.createProposalRecord,
        onPageUpdated: pushToYjs,
        grantedPermissions
      })) as { error?: { data?: { statusCode?: number } } } | null;
      const errStatus = response?.error?.data?.statusCode;
      if (errStatus === 503 || errStatus === 403) {
        return res.status(errStatus).json(response);
      }
      res.json(response);
    } catch (err: unknown) {
      const status = resolveRouteErrorStatus(err);
      const reqId = (req.body as { id?: string | number | null } | undefined)?.id ?? null;
      res.status(status).json({
        jsonrpc: "2.0",
        id: reqId,
        error: {
          code: -32000,
          message: err instanceof Error ? err.message : "Internt MCP-serverfel",
          ...(status !== 500 ? { data: { statusCode: status } } : {})
        }
      });
    }
  });

  return router;
}
