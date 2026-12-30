import { generateCanvasSvg } from "../../canvasRenderer";
import { createRepositories } from "../../db";
import {
  normalizePageReviewStatus,
  resolveCanvasNodeApmObjectId
} from "../../types/coreTypes";
import {
  applyPageVersionSnapshotToPage,
  buildPageVersionSnapshot,
  compareBoardPages,
  deletePageItems,
  diffTwoNodeEdgeSets,
  type WorkspaceBoardPage,
  type WorkspaceCanvasEdge,
  type WorkspaceCanvasNode
} from "../../services/eaWorkspaceEngine";
import { evaluatePageLens, type LensId } from "../../services/lensesEngine";
import { LayoutValidator } from "../layoutValidator";
import { SpecBuilder, type CanvasSpec } from "../specBuilder";
import {
  getActiveBoards,
  getBoardPages,
  persistBoardRecord,
  persistPageRecord,
  requireMcpSqlDb,
  resolveBoardAndPage,
  resolveMcpGraph,
  type McpToolHandler
} from "../mcpContext";

export const workspaceCanvasHandlers: Record<string, McpToolHandler> = {
  list_boards: async (_args, context) => {
    const activeBoards = await getActiveBoards(context);
    const boards = activeBoards.map(b => ({
      id: b.id,
      name: b.name,
      pages: getBoardPages(b).map(p => ({
        id: p.id,
        name: p.name,
        architectureState: p.architectureState || "target",
        reviewStatus: p.reviewStatus || "draft",
        nodesCount: p.nodes?.length || 0,
        edgesCount: p.edges?.length || 0
      }))
    }));
    return JSON.stringify(boards, null, 2);
  },

  get_page: async (args, context) => {
    const activeBoards = await getActiveBoards(context);
    const { board, page } = resolveBoardAndPage(activeBoards, args.boardId, args.pageId);
    return JSON.stringify({ boardId: board.id, boardName: board.name, ...page }, null, 2);
  },

  describe_page: async (args, context) => {
    const activeBoards = await getActiveBoards(context);
    const { board, page } = resolveBoardAndPage(activeBoards, args.boardId, args.pageId);

    const nodeSummary = (page.nodes || [])
      .map(n => {
        const ref = resolveCanvasNodeApmObjectId(n);
        return `• [${n.type || "node"}] ${n.data?.label || "Namnlös"} ${ref ? "(APM-knuten: " + ref + ")" : ""}`;
      })
      .join("\n");
    const edgeSummary = (page.edges || [])
      .map(e => `• ${e.source} -> ${e.target} (${e.data?.relationType || "association"}${e.data?.label ? ": " + e.data.label : ""})`)
      .join("\n");

    return `Flik: ${page.name} (Status: ${page.architectureState || "target"} / ${page.reviewStatus || "draft"})\nTavla: ${board.name}\n\nElement (${page.nodes?.length || 0}):\n${nodeSummary || "Inga element"}\n\nKopplingar (${page.edges?.length || 0}):\n${edgeSummary || "Inga kopplingar"}`;
  },

  apply_spec: async (args, context) => {
    const activeBoards = await getActiveBoards(context);
    const graphData = await resolveMcpGraph(context);
    const spec: CanvasSpec = args.spec || (args as unknown as CanvasSpec);
    const specResult = await SpecBuilder.applySpec(spec, activeBoards, undefined, {
      apmNodes: graphData.nodes,
      onPageUpdated: context.onPageUpdated,
      persistBoard: board => persistBoardRecord(context, board)
    });
    return JSON.stringify(specResult, null, 2);
  },

  undo: async (args, context) => {
    const activeBoards = await getActiveBoards(context);
    const undoResult = await SpecBuilder.undo(String(args.changeId || ""), activeBoards, undefined, {
      onPageUpdated: context.onPageUpdated,
      persistBoard: board => persistBoardRecord(context, board)
    });
    return JSON.stringify(undoResult, null, 2);
  },

  validate_canvas_layout: async (args, context) => {
    if (args.spec) {
      return JSON.stringify(LayoutValidator.validate(args.spec as CanvasSpec), null, 2);
    }
    const activeBoards = await getActiveBoards(context);
    const { board, page } = resolveBoardAndPage(activeBoards, args.boardId, args.pageId);

    const isContainer = (type?: string) =>
      type === "groupNode" ||
      type === "swimlaneNode" ||
      type === "group" ||
      type === "swimlane" ||
      type === "stickyNode";
    const specFromPage: CanvasSpec = {
      board: board.name,
      page: { name: page.name },
      nodes: (page.nodes || [])
        .filter(n => !isContainer(n.type))
        .map(n => ({
          key: n.id,
          kind: n.type || "application",
          name: String(n.data?.label || n.id),
          x: n.position?.x ?? 0,
          y: n.position?.y ?? 0,
          width: Number(n.width || n.style?.width || 200),
          height: Number(n.height || n.style?.height || 80)
        })),
      edges: (page.edges || []).map(e => ({
        from: e.source,
        to: e.target,
        kind: String(e.data?.relationType || e.kind || "association"),
        label: String(e.data?.label || e.label || ""),
        routing: (e.data?.routing as "orthogonal" | "smooth" | "straight" | undefined) || "orthogonal",
        anchors: [e.sourceHandle || "bottom", e.targetHandle || "top"] as [string, string]
      }))
    };

    return JSON.stringify(LayoutValidator.validate(specFromPage), null, 2);
  },

  auto_layout_canvas: async (args, context) => {
    const activeBoards = await getActiveBoards(context);
    const { board, page } = resolveBoardAndPage(activeBoards, args.boardId, args.pageId);

    const specToLayout: CanvasSpec = {
      board: board.name,
      boardId: board.id,
      folderId: board.folderId ?? undefined,
      page: {
        id: page.id,
        name: page.name,
        architectureState: page.architectureState as "current" | "transition" | "target" | undefined,
        reviewStatus: page.reviewStatus as "draft" | "review" | "reviewed" | undefined
      },
      autoLayout: true,
      layoutDirection: args.direction || "TB",
      layoutOptions: {
        direction: args.direction || "TB",
        nodeSpacing: args.nodeSpacing,
        layerSpacing: args.layerSpacing
      },
      nodes: (page.nodes || []).map(n => ({
        key: n.id,
        kind: n.type || "application",
        name: String(n.data?.label || n.id),
        description: typeof n.data?.description === "string" ? n.data.description : undefined,
        apm: resolveCanvasNodeApmObjectId(n),
        color: typeof n.data?.color === "string" ? n.data.color : undefined,
        width: typeof (n.width || n.style?.width) === "number" ? Number(n.width || n.style?.width) : undefined,
        height: typeof (n.height || n.style?.height) === "number" ? Number(n.height || n.style?.height) : undefined
      })),
      edges: (page.edges || []).map(e => ({
        from: e.source,
        to: e.target,
        kind: String(e.data?.relationType || e.kind || "association"),
        label: String(e.data?.label || e.label || "")
      }))
    };

    const graphData = await resolveMcpGraph(context);
    const activeBoardsList = await getActiveBoards(context);
    const specResult = await SpecBuilder.applySpec(specToLayout, activeBoardsList, undefined, {
      apmNodes: graphData.nodes,
      onPageUpdated: context.onPageUpdated,
      persistBoard: b => persistBoardRecord(context, b)
    });
    return JSON.stringify(specResult, null, 2);
  },

  get_canvas_preview: async (args, context) => {
    const activeBoards = await getActiveBoards(context);
    const { board, page } = resolveBoardAndPage(activeBoards, args.boardId, args.pageId);
    const pageExtras = page as WorkspaceBoardPage & {
      defaultLensParameterId?: string;
      defaultLensOptionId?: string;
    };

    const activeLensId = (args.lensId || page.defaultLens || "standard") as LensId;
    let lensEvaluation = undefined;
    if (activeLensId && activeLensId !== "standard") {
      const graph = await resolveMcpGraph(context);
      const repos = context.sqlDb ? createRepositories(context.sqlDb) : null;
      const [inits, versions, bindings] = repos
        ? await Promise.all([
            repos.transformation.listInitiatives().then(list => list.map(i => i.record)),
            repos.portfolio.listComponentVersions(),
            repos.portfolio.listObjectComponentVersions()
          ])
        : [undefined, undefined, undefined];
      lensEvaluation = evaluatePageLens(page.nodes || [], page.edges || [], graph.nodes, graph.edges, {
        lensId: activeLensId,
        parameterId: args.parameterId || pageExtras.defaultLensParameterId,
        optionId: pageExtras.defaultLensOptionId,
        initiatives: inits,
        versions,
        bindings
      });
    }

    const svg = generateCanvasSvg(page.nodes || [], page.edges || [], page.name || "Canvas Preview", {
      lensEvaluation
    });
    return JSON.stringify(
      {
        boardId: board.id,
        boardName: board.name,
        pageId: page.id,
        pageName: page.name,
        activeLens: activeLensId,
        nodesCount: page.nodes?.length || 0,
        edgesCount: page.edges?.length || 0,
        svgLength: svg.length,
        svg
      },
      null,
      2
    );
  },

  set_lens: async (args, context) => {
    const activeBoards = await getActiveBoards(context);
    const { board, page } = resolveBoardAndPage(activeBoards, args.boardId, args.pageId);
    const mutablePage = page as WorkspaceBoardPage & {
      defaultLensParameterId?: string;
      defaultLensOptionId?: string;
    };

    mutablePage.defaultLens = args.lensId;
    mutablePage.defaultLensParameterId = args.parameterId || undefined;
    mutablePage.defaultLensOptionId = args.optionId || undefined;

    await persistPageRecord(context, board.id, mutablePage, {
      expectedRevision: typeof page.revision === "number" ? page.revision : undefined
    });

    const graph = await resolveMcpGraph(context);
    const repos = context.sqlDb ? createRepositories(context.sqlDb) : null;
    const [inits, versions, bindings] = repos
      ? await Promise.all([
          repos.transformation.listInitiatives().then(l => l.map(i => i.record)),
          repos.portfolio.listComponentVersions(),
          repos.portfolio.listObjectComponentVersions()
        ])
      : [undefined, undefined, undefined];
    const evalRes = evaluatePageLens(page.nodes || [], page.edges || [], graph.nodes, graph.edges, {
      lensId: args.lensId as LensId,
      parameterId: args.parameterId,
      optionId: args.optionId,
      initiatives: inits,
      versions,
      bindings
    });
    return JSON.stringify(evalRes, null, 2);
  },

  compare_pages: async (args, context) => {
    const activeBoards = await getActiveBoards(context);
    const board = activeBoards.find(
      b => b.id === args.boardId || b.name.toLowerCase() === String(args.boardId).toLowerCase()
    );
    if (!board) throw new Error(`Board '${args.boardId}' hittades inte.`);
    return JSON.stringify(compareBoardPages(board, args.pageIds, Boolean(args.onlyDifferences)), null, 2);
  },

  list_versions: async (args, context) => {
    const activeBoards = await getActiveBoards(context);
    const { board, page } = resolveBoardAndPage(activeBoards, args.boardId, args.pageId);
    const versions = context.sqlDb
      ? await createRepositories(context.sqlDb).workspace.listPageVersions(board.id, page.id)
      : [];
    return JSON.stringify({ versions }, null, 2);
  },

  save_version: async (args, context) => {
    const activeBoards = await getActiveBoards(context);
    const { board, page } = resolveBoardAndPage(activeBoards, args.boardId, args.pageId);
    const existingVersions = context.sqlDb
      ? await createRepositories(context.sqlDb).workspace.listPageVersions(board.id, page.id)
      : [];
    const snap = buildPageVersionSnapshot(board, page, existingVersions, {
      label: args.label,
      savedBy: args.savedBy || "MCP Agent"
    });
    if (context.sqlDb || context.requireDatabase) {
      await createRepositories(requireMcpSqlDb(context)).workspace.savePageVersionSnapshot(snap);
    }
    return JSON.stringify(snap, null, 2);
  },

  restore_version: async (args, context) => {
    const activeBoards = await getActiveBoards(context);
    const { board, page } = resolveBoardAndPage(activeBoards, args.boardId, args.pageId);
    const snap =
      context.sqlDb || context.requireDatabase
        ? await createRepositories(requireMcpSqlDb(context)).workspace.getPageVersion(
            board.id,
            page.id,
            Number(args.versionNumber)
          )
        : null;
    if (!snap) {
      throw new Error(`Version v${args.versionNumber} hittades inte för fliken '${page.name}'.`);
    }
    applyPageVersionSnapshotToPage(page, snap);
    await persistPageRecord(context, board.id, page);
    if (context.onPageUpdated) {
      context.onPageUpdated(board.id, page.id, page.nodes || [], page.edges || []);
    }
    return JSON.stringify(
      { restored: true, versionNumber: snap.versionNumber, revision: page.revision },
      null,
      2
    );
  },

  diff_page: async (args, context) => {
    const activeBoards = await getActiveBoards(context);
    const { board, page } = resolveBoardAndPage(activeBoards, args.boardId, args.pageId);

    let baseNodes: WorkspaceCanvasNode[] = [];
    let baseEdges: WorkspaceCanvasEdge[] = [];
    let baseLabel = "Tom baslinje";

    const vers = context.sqlDb
      ? await createRepositories(context.sqlDb).workspace.listPageVersions(board.id, page.id)
      : [];

    if (args.againstVersion !== undefined) {
      const v = vers.find(x => x.versionNumber === Number(args.againstVersion));
      if (!v) throw new Error(`Version v${args.againstVersion} hittades inte.`);
      baseNodes = v.nodes;
      baseEdges = v.edges;
      baseLabel = v.label;
    } else if (args.againstPageId) {
      const other = getBoardPages(board).find(
        p => p.id === args.againstPageId || p.name.toLowerCase() === String(args.againstPageId).toLowerCase()
      );
      if (!other) throw new Error(`Jämförelseflik '${args.againstPageId}' hittades inte.`);
      baseNodes = other.nodes || [];
      baseEdges = other.edges || [];
      baseLabel = other.name;
    } else if (vers.length > 0) {
      baseNodes = vers[0].nodes;
      baseEdges = vers[0].edges;
      baseLabel = vers[0].label;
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
    return JSON.stringify(diff, null, 2);
  },

  delete_items: async (args, context) => {
    const activeBoards = await getActiveBoards(context);
    const { board, page } = resolveBoardAndPage(activeBoards, args.boardId, args.pageId);
    if (normalizePageReviewStatus(page.reviewStatus) === "Approved") {
      throw new Error(`Fliken '${page.name}' är fastställd/låst och kan inte ändras.`);
    }
    if (
      args.baseRevision !== undefined &&
      typeof page.revision === "number" &&
      page.revision !== args.baseRevision
    ) {
      throw new Error(`Revisionskonflikt: förväntade ${args.baseRevision}, men flikens revision är ${page.revision}.`);
    }
    const expectedRev =
      args.baseRevision !== undefined ? Number(args.baseRevision) : typeof page.revision === "number" ? page.revision : undefined;
    const delRes = deletePageItems(page, { nodeIds: args.nodeIds, edgeIds: args.edgeIds });
    await persistPageRecord(context, board.id, page, { expectedRevision: expectedRev });
    if (context.onPageUpdated) {
      context.onPageUpdated(board.id, page.id, page.nodes || [], page.edges || []);
    }
    return JSON.stringify({ success: true, ...delRes }, null, 2);
  },

  save_page: async (args, context) => {
    const activeBoards = await getActiveBoards(context);
    const boardQuery = String(args.boardId ?? "");
    const board = activeBoards.find(
      b => b.id === boardQuery || b.name.toLowerCase() === boardQuery.toLowerCase()
    );
    if (!board) throw new Error(`Board '${boardQuery}' hittades inte.`);

    const pages = getBoardPages(board);
    const existing = args.pageId
      ? pages.find(p => p.id === String(args.pageId) || p.name.toLowerCase() === String(args.pageId).toLowerCase())
      : undefined;

    const targetPage: WorkspaceBoardPage = {
      id: existing?.id || (args.pageId ? String(args.pageId) : `page-${Date.now()}`),
      name: String(args.name || existing?.name || `Flik ${pages.length + 1}`),
      architectureState: args.architectureState ?? existing?.architectureState ?? "Target",
      reviewStatus: args.reviewStatus ?? existing?.reviewStatus ?? "Draft",
      defaultLens: existing?.defaultLens,
      nodes: (Array.isArray(args.nodes) ? args.nodes : existing?.nodes || []) as WorkspaceCanvasNode[],
      edges: (Array.isArray(args.edges) ? args.edges : existing?.edges || []) as WorkspaceCanvasEdge[],
      revision: existing?.revision
    };

    const saved = await persistPageRecord(context, board.id, targetPage, {
      expectedRevision: typeof args.expectedRevision === "number" ? args.expectedRevision : undefined
    });
    if (context.onPageUpdated) {
      context.onPageUpdated(board.id, saved.id, saved.nodes || [], saved.edges || []);
    }
    return JSON.stringify(saved, null, 2);
  },

  delete_page: async (args, context) => {
    const activeBoards = await getActiveBoards(context);
    const { board, page } = resolveBoardAndPage(activeBoards, args.boardId, args.pageId);
    if (context.sqlDb || context.requireDatabase) {
      const deleted = await createRepositories(requireMcpSqlDb(context)).workspace.deleteBoardPage(board.id, page.id);
      if (!deleted) {
        throw new Error(`Flik '${page.id}' hittades inte på tavlan '${board.name}'.`);
      }
      return JSON.stringify({ deleted: true, boardId: board.id, pageId: page.id }, null, 2);
    }
    board.pages = getBoardPages(board).filter(p => p.id !== page.id);
    return JSON.stringify({ deleted: true, boardId: board.id, pageId: page.id }, null, 2);
  },

  get_diagram_occurrences: async (args, context) => {
    const objectId = String(args.objectId ?? "").trim();
    if (!objectId) throw new Error("objectId krävs för get_diagram_occurrences.");
    if (context.sqlDb || context.requireDatabase) {
      const occurrences = await createRepositories(
        requireMcpSqlDb(context)
      ).workspace.listDetailedDiagramOccurrencesForObject(objectId);
      return JSON.stringify({ objectId, occurrences }, null, 2);
    }
    const activeBoards = await getActiveBoards(context);
    const occurrences = activeBoards.flatMap(b =>
      getBoardPages(b).flatMap(p =>
        (p.nodes || [])
          .filter(n => resolveCanvasNodeApmObjectId(n) === objectId)
          .map(n => ({
            boardId: b.id,
            boardName: b.name,
            folderId: b.folderId ?? null,
            folderName: null,
            pageId: p.id,
            pageName: p.name,
            architectureState: p.architectureState || "Target",
            reviewStatus: p.reviewStatus || "Draft",
            nodeKind: n.type || "node",
            label: String(n.data?.label || n.id),
            canvasNodeId: n.id,
            ...(n.data?.changeStatus ? { localChangeStatus: n.data.changeStatus } : {})
          }))
      )
    );
    return JSON.stringify({ objectId, occurrences }, null, 2);
  }
};
