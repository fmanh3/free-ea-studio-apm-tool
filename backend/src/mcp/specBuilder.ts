import crypto from "crypto";
import { AutoLayout, AutoLayoutOptions } from "./autoLayout";
import { LayoutValidator, LayoutValidationResult } from "./layoutValidator";
import { routeCanvasEdges, placeEdgeLabels } from "../services/canvasRouting";

export interface SpecNode {
  key: string;
  kind: string;
  name: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  description?: string;
  color?: string;
  apm?: string;
  tempo?: number;
  criticality?: string;
  changeStatus?: "Oförändrad" | "Införs" | "Förändras" | "Avvecklas";
}

export interface SpecEdge {
  from: string;
  to: string;
  kind?: string;
  label?: string;
  rationale?: string;
  routing?: "orthogonal" | "smooth" | "straight";
  anchors?: [string, string];
}

export interface SpecGroup {
  name: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  roleKind?: string;
  tint?: "pink" | "blue" | "green" | "purple" | "yellow" | "default";
  description?: string;
}

export interface SpecNote {
  text: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  color?: "yellow" | "pink" | "blue" | "green" | string;
}

export interface CanvasSpec {
  boardId?: string;
  board: string;
  folderId?: string;
  page: {
    id?: string;
    name: string;
    description?: string;
    architectureState?: "current" | "transition" | "target";
    reviewStatus?: "draft" | "review" | "reviewed";
  };
  workspace?: string;
  baseRevision?: number;
  dryRun?: boolean;
  autoLayout?: boolean;
  layoutDirection?: "TB" | "BT" | "LR" | "RL";
  layoutOptions?: AutoLayoutOptions;
  nodes?: SpecNode[];
  edges?: SpecEdge[];
  lanes?: SpecGroup[];
  groups?: SpecGroup[];
  notes?: SpecNote[];
}

export interface SpecResult {
  changeId: string;
  boardId: string;
  pageId: string;
  boardName: string;
  pageName: string;
  nodesCount: number;
  edgesCount: number;
  groupsCount: number;
  notesCount: number;
  revision?: number;
  dryRun?: boolean;
  layoutValidation?: LayoutValidationResult;
}

import type { WorkspaceBoardInput, WorkspaceBoardPage, WorkspaceCanvasEdge, WorkspaceCanvasNode } from "../services/eaWorkspaceEngine";

interface UndoEntry {
  changeId: string;
  timestamp: number;
  boardId: string;
  pageId: string;
  previousNodes: WorkspaceCanvasNode[];
  previousEdges: WorkspaceCanvasEdge[];
}

// In-memory undo ledger for agent transactions (valid for 15 minutes)
const UNDO_TTL_MS = 15 * 60 * 1000;
export const UNDO_STACK = new Map<string, UndoEntry>();

function pruneUndoStack(): void {
  const now = Date.now();
  for (const [key, entry] of UNDO_STACK.entries()) {
    if (now - entry.timestamp > UNDO_TTL_MS) {
      UNDO_STACK.delete(key);
    }
  }
}

const shortUid = () => crypto.randomUUID().split("-")[0];

// Kind to ReactFlow node type mapping
const KIND_TO_TYPE: Record<string, string> = {
  process: "processNode",
  actor: "actorNode",
  team: "actorNode",
  person: "actorNode",
  vendor: "actorNode",
  role: "roleNode",
  service: "serviceNode",
  businessService: "serviceNode",
  interface: "interfaceNode",
  integration: "interfaceNode",
  event: "eventNode",
  decision: "decisionNode",
  application: "appNode",
  applicationService: "appServiceNode",
  component: "componentNode",
  information: "infoNode",
  technology: "techNode",
  technologyService: "techServiceNode",
  dataStore: "dataStoreNode",
  capability: "capabilityNode",
  productArea: "capabilityNode",
  resource: "resourceNode",
  action: "actionNode",
  valueStream: "valueStreamNode",
  valueStage: "valueStageNode",
  driver: "driverNode",
  goal: "goalNode",
  outcome: "outcomeNode",
  value: "valueNode",
  stakeholder: "stakeholderNode",
  businessObject: "businessObjectNode"
};

export interface ApplySpecOptions {
  apmNodes?: Array<{ id: string; tempo?: number; criticality?: string; description?: string }>;
  onPageUpdated?: (boardId: string, pageId: string, nodes: WorkspaceCanvasNode[], edges: WorkspaceCanvasEdge[]) => void;
  persistBoard?: (board: WorkspaceBoardInput & { folderId?: string | null; revision?: number }) => Promise<void>;
}

export class SpecBuilder {
  private static yjsSyncHandler?: (
    boardId: string,
    pageId: string,
    nodes: WorkspaceCanvasNode[],
    edges: WorkspaceCanvasEdge[]
  ) => void;

  public static setYjsSyncHandler(
    handler: (
      boardId: string,
      pageId: string,
      nodes: WorkspaceCanvasNode[],
      edges: WorkspaceCanvasEdge[]
    ) => void
  ): void {
    SpecBuilder.yjsSyncHandler = handler;
  }

  public static async applySpec(
    spec: CanvasSpec,
    boardsDb: Array<WorkspaceBoardInput & { folderId?: string | null; revision?: number }>,
    _db?: unknown,
    options?: ApplySpecOptions
  ): Promise<SpecResult> {
    if (!spec.board || !spec.page || !spec.page.name) {
      throw new Error("CanvasSpec kräver både 'board' och 'page.name'.");
    }

    pruneUndoStack();

    // 1. Locate or create board
    let board = boardsDb.find(
      b =>
        (spec.boardId && b.id === spec.boardId) ||
        b.name.toLowerCase() === spec.board.toLowerCase() ||
        b.id === spec.board
    );

    const isNewBoard = !board;
    if (!board) {
      board = {
        id: spec.boardId || `board-${shortUid()}`,
        name: spec.board,
        folderId: spec.folderId || null,
        pages: []
      };
      if (!spec.dryRun) {
        boardsDb.push(board);
      }
    } else if (spec.folderId && !spec.dryRun) {
      board.folderId = spec.folderId;
    }

    // 2. Locate or create page
    const boardPages = (Array.isArray(board.pages) ? board.pages : (board.pages = [])) as WorkspaceBoardPage[];
    let page = boardPages.find(
      p =>
        (spec.page.id && p.id === spec.page.id) ||
        p.name.toLowerCase() === spec.page.name.toLowerCase()
    );

    const isNewPage = !page;
    if (!page) {
      page = {
        id: spec.page.id || `page-${shortUid()}`,
        name: spec.page.name,
        nodes: [],
        edges: [],
        architectureState: spec.page.architectureState || "target",
        reviewStatus: spec.page.reviewStatus || "draft"
      };
      boardPages.push(page);
    } else {
      // If page is reviewed/locked, prevent overwrite unless explicitly changed
      if (page.reviewStatus === "reviewed") {
        throw new Error(`Fliken '${page.name}' är fastställd (granskad/låst) och kan inte modifieras av agenter.`);
      }
      if (
        spec.baseRevision !== undefined &&
        typeof page.revision === "number" &&
        page.revision !== spec.baseRevision
      ) {
        throw new Error(
          `Revisionskonflikt på fliken '${page.name}': förväntade baseRevision=${spec.baseRevision}, men aktuell revision är ${page.revision}.`
        );
      }
      if (!spec.dryRun) {
        if (spec.page.architectureState) page.architectureState = spec.page.architectureState;
        if (spec.page.reviewStatus) page.reviewStatus = spec.page.reviewStatus;
      }
    }

    // Capture state for Undo
    const changeId = `chg-${crypto.randomBytes(6).toString("hex")}`;
    UNDO_STACK.set(changeId, {
      changeId,
      timestamp: Date.now(),
      boardId: board.id,
      pageId: page.id,
      previousNodes: JSON.parse(JSON.stringify(page.nodes || [])),
      previousEdges: JSON.parse(JSON.stringify(page.edges || []))
    });

    // Check if auto-layout is requested or if nodes lack explicit coordinates
    const needsAutoLayout = spec.autoLayout || (spec.nodes && spec.nodes.length > 0 && spec.nodes.some(n => n.x === undefined || n.y === undefined));
    if (needsAutoLayout) {
      spec = AutoLayout.layoutSpec(spec, {
        direction: spec.layoutDirection || spec.layoutOptions?.direction || "TB",
        ...spec.layoutOptions
      });
    }

    const keyToId = new Map<string, string>();
    const generatedNodes: WorkspaceCanvasNode[] = [];
    const generatedEdges: import("../services/canvasRouting").RoutableEdge[] = [];

    // 3. Render Lanes (Swimlanes)
    (spec.lanes || []).forEach((lane, idx) => {
      const laneId = `lane-${shortUid()}-${idx}`;
      generatedNodes.push({
        id: laneId,
        type: "swimlaneNode",
        position: { x: lane.x ?? 40, y: lane.y ?? 40 + idx * 240 },
        data: {
          label: lane.name,
          roleKind: lane.roleKind || "role",
          description: lane.description,
          createdBy: "AI-Agent (MCP)"
        },
        style: { width: lane.width ?? 1200, height: lane.height ?? 220 }
      });
    });

    // 4. Render Groups
    (spec.groups || []).forEach((grp, idx) => {
      const grpId = `grp-${shortUid()}-${idx}`;
      generatedNodes.push({
        id: grpId,
        type: "groupNode",
        position: { x: grp.x ?? 40, y: grp.y ?? 300 + idx * 240 },
        data: {
          label: grp.name,
          tint: grp.tint || "default",
          description: grp.description,
          createdBy: "AI-Agent (MCP)"
        },
        style: { width: grp.width ?? 600, height: grp.height ?? 240 }
      });
    });

    // 5. Render Notes (Post-its)
    (spec.notes || []).forEach((note, idx) => {
      const noteId = `note-${shortUid()}-${idx}`;
      generatedNodes.push({
        id: noteId,
        type: "stickyNode",
        position: { x: note.x ?? 1260, y: note.y ?? 40 + idx * 180 },
        data: {
          label: note.text,
          color: note.color || "yellow",
          createdBy: "AI-Agent (MCP)"
        },
        style: { width: note.width ?? 220, height: note.height ?? 160 }
      });
    });

    // 6. Render Architectural Nodes
    (spec.nodes || []).forEach((n, idx) => {
      const nodeId = `node-mcp-${shortUid()}-${idx}`;
      keyToId.set(n.key, nodeId);

      const rfType = n.kind === "apmRef"
        ? "apmRefNode"
        : KIND_TO_TYPE[n.kind] || (n.kind.endsWith("Node") ? n.kind : `${n.kind}Node`);
      const posX = n.x ?? 80 + (idx % 4) * 220;
      const posY = n.y ?? 80 + Math.floor(idx / 4) * 120;

      // Lookup metadata from active APM graph when available
      const apmMatch = n.apm && options?.apmNodes
        ? options.apmNodes.find(a => a.id === n.apm)
        : undefined;
      const derivedTempo = n.tempo ?? apmMatch?.tempo ?? (n.apm === "sys-1" ? 1 : n.apm === "sys-2" ? 24 : n.apm === "sys-3" ? 60 : n.apm === "sys-4" ? 12 : undefined);
      const derivedCrit = n.criticality ?? apmMatch?.criticality ?? (n.apm === "sys-2" ? "Critical" : n.apm === "sys-1" ? "High" : undefined);

      generatedNodes.push({
        id: nodeId,
        type: rfType,
        position: { x: posX, y: posY },
        data: {
          label: n.name,
          description: n.description || apmMatch?.description || "",
          reference: n.apm || undefined,
          tempo: derivedTempo,
          criticality: derivedCrit,
          color: n.color || undefined,
          tint: n.color ? "custom" : "default",
          changeStatus: n.changeStatus || undefined,
          createdBy: "AI-Agent (MCP)",
          createdAt: new Date().toLocaleString("sv-SE")
        },
        style: n.width && n.height ? { width: n.width, height: n.height } : undefined
      });
    });

    // 7. Render Edges
    (spec.edges || []).forEach((e, idx) => {
      const srcId = keyToId.get(e.from) || e.from;
      const tgtId = keyToId.get(e.to) || e.to;
      const edgeId = `edge-mcp-${shortUid()}-${idx}`;

      const relType = e.kind || "association";
      const isCritical = relType === "dependsOn";
      const isDataFlow = relType === "dataFlow";
      const isReplaces = relType === "replaces";

      // Multi-Anchor calculation (Top, Right, Bottom, Left)
      const srcNode = generatedNodes.find(n => n.id === srcId);
      const tgtNode = generatedNodes.find(n => n.id === tgtId);

      let srcHandle = "bottom";
      let tgtHandle = "top";

      const cleanHandle = (h?: string) => {
        if (!h) return h;
        const [side, pos] = h.split(":");
        if (pos === "0.5") return side;
        return h;
      };

      if (e.anchors && e.anchors.length === 2) {
        srcHandle = cleanHandle(e.anchors[0]) || "bottom";
        tgtHandle = cleanHandle(e.anchors[1]) || "top";
      } else if (srcNode && tgtNode) {
        const dx = (tgtNode.position?.x ?? 0) - (srcNode.position?.x ?? 0);
        const dy = (tgtNode.position?.y ?? 0) - (srcNode.position?.y ?? 0);
        if (Math.abs(dx) > Math.abs(dy) * 1.2) {
          // Dominant horizontal relationship
          srcHandle = dx > 0 ? "right" : "left";
          tgtHandle = dx > 0 ? "left" : "right";
        } else {
          // Dominant vertical relationship
          srcHandle = dy > 0 ? "bottom" : "top";
          tgtHandle = dy > 0 ? "top" : "bottom";
        }
      }

      generatedEdges.push({
        id: edgeId,
        source: srcId,
        target: tgtId,
        sourceHandle: srcHandle,
        targetHandle: tgtHandle,
        type: "relationship",
        markerEnd: { type: "arrowclosed", color: isReplaces ? "#fb923c" : isCritical ? "#f43f5e" : "#a855f7" },
        style: {
          strokeWidth: isCritical || isReplaces ? 2.5 : 2,
          stroke: isReplaces ? "#fb923c" : isCritical ? "#f43f5e" : isDataFlow ? "#38bdf8" : "#a855f7",
          strokeDasharray: isReplaces ? "7 4" : isDataFlow ? "6 4" : undefined
        },
        data: {
          label: e.label || (isReplaces ? "Ersätts av" : ""),
          rationale: e.rationale || undefined,
          relationType: relType,
          routing: e.routing || "orthogonal",
          waypoints: [],
          labelPosition: 0.5
        }
      });
    });

    // 8. Run A* orthogonal router & port separation + label anti-collision (#79)
    const routedMap = routeCanvasEdges(generatedNodes, generatedEdges);
    const labelMap = placeEdgeLabels(generatedNodes, generatedEdges, routedMap);
    for (const ge of generatedEdges) {
      const geom = routedMap.get(ge.id);
      if (geom) {
        ge.sourceHandle = geom.sourceHandle;
        ge.targetHandle = geom.targetHandle;
        if (ge.data && ge.data.routing !== "smooth" && ge.data.routing !== "straight") {
          ge.data.waypoints = geom.waypoints;
          ge.data.autoRouted = true;
        }
      }
      const placedLbl = labelMap.get(ge.id);
      if (placedLbl && ge.data) {
        ge.data.labelPosition = placedLbl.fraction;
      }
    }

    // Run geometric layout validation
    const layoutValidation = LayoutValidator.validate(spec);

    if (spec.dryRun) {
      UNDO_STACK.delete(changeId);
      if (isNewPage && !isNewBoard) {
        board.pages = boardPages.filter(p => p.id !== page.id);
      }
      return {
        changeId: `dryrun-${changeId}`,
        boardId: board.id,
        pageId: page.id,
        boardName: board.name,
        pageName: page.name,
        nodesCount: generatedNodes.length,
        edgesCount: generatedEdges.length,
        groupsCount: (spec.lanes?.length || 0) + (spec.groups?.length || 0),
        notesCount: spec.notes?.length || 0,
        revision: typeof page.revision === "number" ? page.revision : 1,
        dryRun: true,
        layoutValidation
      };
    }

    page.nodes = generatedNodes;
    page.edges = generatedEdges;
    page.revision = (typeof page.revision === "number" ? page.revision : 0) + 1;

    // Persist updated board when a persistence handler is supplied
    if (options?.persistBoard) {
      await options.persistBoard(board);
    }

    // Bridge to live Yjs room if active
    const syncHandler = options?.onPageUpdated || SpecBuilder.yjsSyncHandler;
    if (syncHandler) {
      try {
        syncHandler(board.id, page.id, generatedNodes, generatedEdges);
      } catch (err) {
        console.error("Kunde inte synka applySpec till aktivt Yjs-rum:", err);
      }
    }

    return {
      changeId,
      boardId: board.id,
      pageId: page.id,
      boardName: board.name,
      pageName: page.name,
      nodesCount: generatedNodes.length,
      edgesCount: generatedEdges.length,
      groupsCount: (spec.lanes?.length || 0) + (spec.groups?.length || 0),
      notesCount: spec.notes?.length || 0,
      revision: page.revision,
      dryRun: false,
      layoutValidation
    };
  }

  public static async undo(
    changeId: string,
    boardsDb: Array<WorkspaceBoardInput & { folderId?: string | null; revision?: number }>,
    _db?: unknown,
    options?: ApplySpecOptions
  ): Promise<{ success: boolean; message: string }> {
    pruneUndoStack();
    const entry = UNDO_STACK.get(changeId);
    if (!entry) {
      return { success: false, message: `Ändrings-ID '${changeId}' hittades inte eller har passerat giltighetstiden (15 min).` };
    }

    const board = boardsDb.find(b => b.id === entry.boardId);
    if (!board) {
      return { success: false, message: `Board '${entry.boardId}' hittades inte.` };
    }

    const pages = (Array.isArray(board.pages) ? board.pages : []) as WorkspaceBoardPage[];
    const page = pages.find(p => p.id === entry.pageId);
    if (!page) {
      return { success: false, message: `Flik '${entry.pageId}' hittades inte på tavlan.` };
    }

    page.nodes = entry.previousNodes;
    page.edges = entry.previousEdges;
    UNDO_STACK.delete(changeId);

    if (options?.persistBoard) {
      await options.persistBoard(board);
    }

    const syncHandler = options?.onPageUpdated || SpecBuilder.yjsSyncHandler;
    if (syncHandler) {
      try {
        syncHandler(board.id, page.id, page.nodes, page.edges);
      } catch (err) {
        console.error("Kunde inte synka undo till aktivt Yjs-rum:", err);
      }
    }

    return { success: true, message: `Ändring '${changeId}' har ångrats framgångsrikt på fliken '${page.name}'.` };
  }
}
