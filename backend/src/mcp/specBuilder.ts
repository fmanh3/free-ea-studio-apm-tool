import crypto from "crypto";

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
}

export interface SpecEdge {
  from: string;
  to: string;
  kind?: string;
  label?: string;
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
  board: string;
  folderId?: string;
  page: {
    name: string;
    description?: string;
    architectureState?: "current" | "transition" | "target";
    reviewStatus?: "draft" | "review" | "reviewed";
  };
  workspace?: string;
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
}

interface UndoEntry {
  changeId: string;
  timestamp: number;
  boardId: string;
  pageId: string;
  previousNodes: any[];
  previousEdges: any[];
}

// In-memory undo ledger for agent transactions (valid for 15 minutes)
export const UNDO_STACK = new Map<string, UndoEntry>();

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

export class SpecBuilder {
  public static async applySpec(
    spec: CanvasSpec,
    boardsDb: any[],
    db?: any
  ): Promise<SpecResult> {
    if (!spec.board || !spec.page || !spec.page.name) {
      throw new Error("CanvasSpec kräver både 'board' och 'page.name'.");
    }

    // 1. Locate or create board
    let board = boardsDb.find(
      b => b.name.toLowerCase() === spec.board.toLowerCase() || b.id === spec.board
    );

    if (!board) {
      board = {
        id: `board-${Date.now()}`,
        name: spec.board,
        folderId: spec.folderId || null,
        pages: []
      };
      boardsDb.push(board);
    } else if (spec.folderId) {
      board.folderId = spec.folderId;
    }

    // 2. Locate or create page
    let page = board.pages.find(
      (p: any) => p.name.toLowerCase() === spec.page.name.toLowerCase()
    );

    const isNewPage = !page;
    if (isNewPage) {
      page = {
        id: `page-${Date.now()}`,
        name: spec.page.name,
        nodes: [],
        edges: [],
        architectureState: spec.page.architectureState || "target",
        reviewStatus: spec.page.reviewStatus || "draft"
      };
      board.pages.push(page);
    } else {
      // If page is reviewed/locked, prevent overwrite unless explicitly changed
      if (page.reviewStatus === "reviewed") {
        throw new Error(`Fliken '${page.name}' är fastställd (granskad/låst) och kan inte modifieras av agenter.`);
      }
      if (spec.page.architectureState) page.architectureState = spec.page.architectureState;
      if (spec.page.reviewStatus) page.reviewStatus = spec.page.reviewStatus;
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

    const keyToId = new Map<string, string>();
    const generatedNodes: any[] = [];
    const generatedEdges: any[] = [];

    // 3. Render Lanes (Swimlanes)
    (spec.lanes || []).forEach((lane, idx) => {
      const laneId = `lane-${Date.now()}-${idx}`;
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
      const grpId = `grp-${Date.now()}-${idx}`;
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
      const noteId = `note-${Date.now()}-${idx}`;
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
      const nodeId = `node-mcp-${Date.now()}-${idx}`;
      keyToId.set(n.key, nodeId);

      const isApm = n.kind === "apmRef" || (n.kind === "application" && n.apm);
      const rfType = n.kind === "apmRef" 
        ? "apmRefNode" 
        : KIND_TO_TYPE[n.kind] || (n.kind.endsWith("Node") ? n.kind : `${n.kind}Node`);
      const posX = n.x ?? 80 + (idx % 4) * 220;
      const posY = n.y ?? 80 + Math.floor(idx / 4) * 120;

      // Auto-fallback metadata from pseudo-catalog if an APM reference is set
      const derivedTempo = n.tempo || (n.apm === "sys-1" ? 1 : n.apm === "sys-2" ? 24 : n.apm === "sys-3" ? 60 : n.apm === "sys-4" ? 12 : undefined);
      const derivedCrit = n.criticality || (n.apm === "sys-2" ? "Critical" : n.apm === "sys-1" ? "High" : undefined);

      generatedNodes.push({
        id: nodeId,
        type: rfType,
        position: { x: posX, y: posY },
        data: {
          label: n.name,
          description: n.description || "",
          reference: n.apm || undefined,
          tempo: derivedTempo,
          criticality: derivedCrit,
          tint: n.color ? "custom" : "default",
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
      const edgeId = `edge-mcp-${Date.now()}-${idx}`;

      const relType = e.kind || "association";
      const isCritical = relType === "dependsOn";
      const isDataFlow = relType === "dataFlow";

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
        markerEnd: { type: "arrowclosed", color: isCritical ? "#f43f5e" : "#a855f7" },
        style: {
          strokeWidth: isCritical ? 2.5 : 2,
          stroke: isCritical ? "#f43f5e" : isDataFlow ? "#38bdf8" : "#a855f7",
          strokeDasharray: isDataFlow ? "6 4" : undefined
        },
        data: {
          label: e.label || "",
          relationType: relType,
          routing: e.routing || "orthogonal",
          waypoints: [],
          labelPosition: 0.5
        }
      });
    });

    page.nodes = generatedNodes;
    page.edges = generatedEdges;

    // Sync to Firestore if in production
    if (db) {
      try {
        await db.collection("boards").doc(board.id).set(board, { merge: true });
      } catch (err) {
        console.error("Kunde inte spara board till Firestore i applySpec:", err);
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
      notesCount: spec.notes?.length || 0
    };
  }

  public static async undo(changeId: string, boardsDb: any[], db?: any): Promise<{ success: boolean; message: string }> {
    const entry = UNDO_STACK.get(changeId);
    if (!entry) {
      return { success: false, message: `Ändrings-ID '${changeId}' hittades inte eller har passerat giltighetstiden (15 min).` };
    }

    const board = boardsDb.find(b => b.id === entry.boardId);
    if (!board) {
      return { success: false, message: `Board '${entry.boardId}' hittades inte.` };
    }

    const page = board.pages.find((p: any) => p.id === entry.pageId);
    if (!page) {
      return { success: false, message: `Flik '${entry.pageId}' hittades inte på tavlan.` };
    }

    page.nodes = entry.previousNodes;
    page.edges = entry.previousEdges;
    UNDO_STACK.delete(changeId);

    if (db) {
      try {
        await db.collection("boards").doc(board.id).set(board, { merge: true });
      } catch (err) {
        console.error("Firestore sync error under undo:", err);
      }
    }

    return { success: true, message: `Ändring '${changeId}' har ångrats framgångsrikt på fliken '${page.name}'.` };
  }
}
