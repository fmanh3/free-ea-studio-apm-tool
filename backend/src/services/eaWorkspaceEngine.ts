import crypto from "crypto";
import { EANode, EAEdge, isTechnicalEANode } from "../types/coreTypes";

export type LocalChangeStatus = "Oförändrad" | "Införs" | "Förändras" | "Avvecklas";

export interface PageCompareNodeCell {
  present: boolean;
  nodeId?: string;
  label?: string;
  type?: string;
  changeStatus?: LocalChangeStatus;
  replacesTarget?: string;
  tempo?: number;
  criticality?: string;
}

export interface PageCompareNodeRow {
  canonicalKey: string;
  displayName: string;
  objectType: string;
  apmId?: string;
  hasDiff: boolean;
  cells: Record<string, PageCompareNodeCell>;
}

export interface PageCompareEdgeRow {
  canonicalEdgeKey: string;
  fromName: string;
  toName: string;
  relationType: string;
  hasDiff: boolean;
  cells: Record<
    string,
    {
      present: boolean;
      label?: string;
      relationType?: string;
      rationale?: string;
    }
  >;
}

export interface PageComparisonResult {
  boardId: string;
  boardName: string;
  comparedPages: Array<{
    id: string;
    name: string;
    architectureState: string;
    nodesCount: number;
    edgesCount: number;
  }>;
  nodeRows: PageCompareNodeRow[];
  edgeRows: PageCompareEdgeRow[];
  summary: {
    totalUniqueNodes: number;
    diffNodeCount: number;
    totalUniqueEdges: number;
    diffEdgeCount: number;
    replacesCount: number;
  };
}

export interface WorkspaceCatalogEntry {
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
}

export interface WorkspaceCanvasNode {
  id: string;
  type?: string;
  name?: string;
  position?: { x: number; y: number };
  width?: number;
  height?: number;
  style?: Record<string, unknown>;
  data?: {
    reference?: string;
    apmId?: string;
    label?: string;
    description?: string;
    changeStatus?: string;
    tempo?: number;
    criticality?: string;
    tint?: string;
    [key: string]: unknown;
  };
}

export interface WorkspaceCanvasEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
  type?: string;
  kind?: string;
  label?: string;
  markerEnd?: Record<string, unknown>;
  style?: Record<string, unknown>;
  data?: {
    relationType?: string;
    label?: string;
    rationale?: string;
    routing?: "orthogonal" | "smooth" | "straight";
    waypoints?: Array<{ x: number; y: number }>;
    labelPosition?: number;
    [key: string]: unknown;
  };
}

export interface WorkspaceBoardPage {
  id: string;
  name: string;
  architectureState?: string;
  reviewStatus?: string;
  defaultLens?: string;
  revision?: number;
  nodes?: WorkspaceCanvasNode[];
  edges?: WorkspaceCanvasEdge[];
}

export interface WorkspaceBoardInput {
  id: string;
  name: string;
  pages?: unknown[];
}

export interface PageVersionSnapshot {
  versionNumber: number;
  id: string;
  boardId: string;
  pageId: string;
  pageName: string;
  label: string;
  savedBy: string;
  savedAt: string;
  revision: number;
  nodesCount: number;
  edgesCount: number;
  nodes: WorkspaceCanvasNode[];
  edges: WorkspaceCanvasEdge[];
}

export interface PageDiffResult {
  boardId: string;
  pageId: string;
  fromLabel: string;
  toLabel: string;
  addedNodes: Array<{ key: string; name: string; type: string }>;
  removedNodes: Array<{ key: string; name: string; type: string }>;
  modifiedNodes: Array<{ key: string; name: string; changes: string[] }>;
  addedEdges: Array<{ key: string; summary: string }>;
  removedEdges: Array<{ key: string; summary: string }>;
}

function isContainer(type?: string): boolean {
  return (
    type === "swimlaneNode" ||
    type === "swimlane" ||
    type === "groupNode" ||
    type === "group" ||
    type === "stickyNode"
  );
}

function canonicalKeyForNode(n: WorkspaceCanvasNode): string {
  const ref = n.data?.reference || n.data?.apmId;
  if (ref) return `apm:${String(ref).trim()}`;
  const normName = String(n.data?.label || n.name || n.id || "")
    .trim()
    .toLowerCase();
  const normType = String(n.type || "node").replace(/Node$/, "").toLowerCase();
  return `name:${normType}:${normName}`;
}

/**
 * Compares 2–10 pages on a board side-by-side across objects, local changeStatus, and relations (incl. `replaces`).
 */
export function compareBoardPages(
  board: WorkspaceBoardInput,
  pageIds?: string[],
  onlyDifferences = false
): PageComparisonResult {
  const allPages = (Array.isArray(board.pages) ? board.pages : []) as WorkspaceBoardPage[];
  let selectedPages =
    pageIds && pageIds.length >= 2
      ? pageIds
          .map(pid => allPages.find(p => p.id === pid || p.name.toLowerCase() === String(pid).toLowerCase()))
          .filter((p): p is WorkspaceBoardPage => Boolean(p))
      : allPages.slice(0, 10);

  if (selectedPages.length < 1 && allPages.length > 0) {
    selectedPages = allPages.slice(0, 10);
  }
  selectedPages = selectedPages.slice(0, 10);

  const nodeBuckets = new Map<
    string,
    {
      displayName: string;
      objectType: string;
      apmId?: string;
      cells: Record<string, PageCompareNodeCell>;
    }
  >();

  const edgeBuckets = new Map<
    string,
    {
      fromName: string;
      toName: string;
      relationType: string;
      cells: Record<string, { present: boolean; label?: string; relationType?: string; rationale?: string }>;
    }
  >();

  let replacesCount = 0;

  for (const page of selectedPages) {
    const pNodes = (page.nodes || []).filter(n => !isContainer(n.type));
    const pNodeById = new Map<string, WorkspaceCanvasNode>(pNodes.map(n => [n.id, n]));

    // Pre-scan `replaces` edges on this page
    const replacesBySourceNodeId = new Map<string, string>();
    for (const e of page.edges || []) {
      const rel = e.data?.relationType || e.kind || "association";
      if (rel === "replaces") {
        const tgt = pNodeById.get(e.target);
        if (tgt) {
          replacesBySourceNodeId.set(e.source, tgt.data?.label || tgt.id);
          replacesCount++;
        }
      }
    }

    for (const n of pNodes) {
      const key = canonicalKeyForNode(n);
      if (!nodeBuckets.has(key)) {
        nodeBuckets.set(key, {
          displayName: n.data?.label || n.name || n.id,
          objectType: String(n.type || "node").replace(/Node$/, ""),
          apmId: n.data?.reference || n.data?.apmId,
          cells: {}
        });
      }
      const entry = nodeBuckets.get(key)!;
      entry.cells[page.id] = {
        present: true,
        nodeId: n.id,
        label: n.data?.label || n.name,
        type: n.type,
        changeStatus: (n.data?.changeStatus as LocalChangeStatus) || "Oförändrad",
        replacesTarget: replacesBySourceNodeId.get(n.id),
        tempo: n.data?.tempo,
        criticality: n.data?.criticality
      };
    }

    for (const e of page.edges || []) {
      const src = pNodeById.get(e.source);
      const tgt = pNodeById.get(e.target);
      if (!src || !tgt) continue;
      const sKey = canonicalKeyForNode(src);
      const tKey = canonicalKeyForNode(tgt);
      const rel = e.data?.relationType || e.kind || "association";
      const eKey = `${sKey}|${rel}|${tKey}`;

      if (!edgeBuckets.has(eKey)) {
        edgeBuckets.set(eKey, {
          fromName: src.data?.label || src.id,
          toName: tgt.data?.label || tgt.id,
          relationType: rel,
          cells: {}
        });
      }
      edgeBuckets.get(eKey)!.cells[page.id] = {
        present: true,
        label: e.data?.label || e.label || "",
        relationType: rel,
        rationale: e.data?.rationale
      };
    }
  }

  const nodeRows: PageCompareNodeRow[] = [];
  for (const [key, entry] of nodeBuckets.entries()) {
    const fullCells: Record<string, PageCompareNodeCell> = {};
    const signatures = new Set<string>();
    for (const p of selectedPages) {
      const cell = entry.cells[p.id] || { present: false };
      fullCells[p.id] = cell;
      signatures.add(
        cell.present
          ? `1:${cell.changeStatus || "Oförändrad"}:${cell.replacesTarget || ""}:${cell.label || ""}`
          : "0"
      );
    }
    const hasDiff =
      signatures.size > 1 ||
      Object.values(fullCells).some(c => c.changeStatus && c.changeStatus !== "Oförändrad");

    if (!onlyDifferences || hasDiff) {
      nodeRows.push({
        canonicalKey: key,
        displayName: entry.displayName,
        objectType: entry.objectType,
        apmId: entry.apmId,
        hasDiff,
        cells: fullCells
      });
    }
  }

  const edgeRows: PageCompareEdgeRow[] = [];
  for (const [eKey, entry] of edgeBuckets.entries()) {
    const fullCells: PageCompareEdgeRow["cells"] = {};
    const signatures = new Set<string>();
    for (const p of selectedPages) {
      const cell = entry.cells[p.id] || { present: false };
      fullCells[p.id] = cell;
      signatures.add(cell.present ? `1:${cell.label || ""}` : "0");
    }
    const hasDiff = signatures.size > 1 || entry.relationType === "replaces";
    if (!onlyDifferences || hasDiff) {
      edgeRows.push({
        canonicalEdgeKey: eKey,
        fromName: entry.fromName,
        toName: entry.toName,
        relationType: entry.relationType,
        hasDiff,
        cells: fullCells
      });
    }
  }

  nodeRows.sort((a, b) => Number(b.hasDiff) - Number(a.hasDiff) || a.displayName.localeCompare(b.displayName, "sv"));
  edgeRows.sort((a, b) => Number(b.hasDiff) - Number(a.hasDiff) || a.fromName.localeCompare(b.fromName, "sv"));

  return {
    boardId: board.id,
    boardName: board.name,
    comparedPages: selectedPages.map(p => ({
      id: p.id,
      name: p.name,
      architectureState: p.architectureState || "target",
      nodesCount: (p.nodes || []).filter(n => !isContainer(n.type)).length,
      edgesCount: (p.edges || []).length
    })),
    nodeRows,
    edgeRows,
    summary: {
      totalUniqueNodes: nodeBuckets.size,
      diffNodeCount: nodeRows.filter(r => r.hasDiff).length,
      totalUniqueEdges: edgeBuckets.size,
      diffEdgeCount: edgeRows.filter(r => r.hasDiff).length,
      replacesCount
    }
  };
}

/**
 * Workspace-wide catalog of all modeled architectural objects across every board and page (#82).
 */
export function buildWorkspaceCatalogIndex(
  boards: WorkspaceBoardInput[],
  searchQuery = ""
): WorkspaceCatalogEntry[] {
  const index = new Map<string, WorkspaceCatalogEntry>();
  const q = searchQuery.trim().toLowerCase();

  for (const board of boards || []) {
    const pages = (Array.isArray(board.pages) ? board.pages : []) as WorkspaceBoardPage[];
    for (const page of pages) {
      for (const node of page.nodes || []) {
        if (isContainer(node.type)) continue;
        const key = canonicalKeyForNode(node);
        const name = String(node.data?.label || node.name || node.id);
        const objectType = String(node.type || "node").replace(/Node$/, "");
        const apmId = node.data?.reference || node.data?.apmId;

        if (!index.has(key)) {
          index.set(key, {
            canonicalKey: key,
            name,
            objectType,
            apmId,
            occurrencesCount: 0,
            occurrences: []
          });
        }
        const rec = index.get(key)!;
        if (!rec.apmId && apmId) rec.apmId = apmId;
        rec.occurrencesCount += 1;
        rec.occurrences.push({
          boardId: board.id,
          boardName: board.name,
          pageId: page.id,
          pageName: page.name,
          architectureState: page.architectureState || "target",
          nodeId: node.id,
          changeStatus: node.data?.changeStatus
        });
      }
    }
  }

  let list = Array.from(index.values());
  if (q) {
    list = list.filter(
      e =>
        e.name.toLowerCase().includes(q) ||
        e.objectType.toLowerCase().includes(q) ||
        (e.apmId && e.apmId.toLowerCase().includes(q)) ||
        e.occurrences.some(o => o.boardName.toLowerCase().includes(q) || o.pageName.toLowerCase().includes(q))
    );
  }

  return list.sort((a, b) => b.occurrencesCount - a.occurrencesCount || a.name.localeCompare(b.name, "sv"));
}

/**
 * Clones a tab to the next architecture state (current -> transition -> target) preserving canonical APM identity (#82).
 */
export function createNextStatePage(
  board: WorkspaceBoardInput,
  sourcePageId: string,
  options?: { pruneRetired?: boolean; customName?: string }
): WorkspaceBoardPage {
  const pages = (Array.isArray(board.pages) ? board.pages : (board.pages = [])) as WorkspaceBoardPage[];
  const srcPage = pages.find(p => p.id === sourcePageId) || pages[0];
  if (!srcPage) {
    throw new Error(`Källfliken '${sourcePageId}' hittades inte.`);
  }

  const currState = srcPage.architectureState || "current";
  const nextState: "current" | "transition" | "target" =
    currState === "current" ? "transition" : "target";
  const stateLabel =
    nextState === "transition" ? "Omställning" : currState === "target" ? "Alternativ Målbild" : "Målbild";

  const newPageId = `page-${crypto.randomUUID().split("-")[0]}`;
  const idMap = new Map<string, string>();
  const retiredIds = new Set<string>();

  const clonedNodes: WorkspaceCanvasNode[] = [];
  for (const n of srcPage.nodes || []) {
    if (options?.pruneRetired && n.data?.changeStatus === "Avvecklas") {
      retiredIds.add(n.id);
      continue;
    }
    const nextNodeId = `${n.id.split("-next-")[0]}-next-${Math.random().toString(36).slice(2, 6)}`;
    idMap.set(n.id, nextNodeId);

    const prevStatus = n.data?.changeStatus as LocalChangeStatus | undefined;
    const nextChangeStatus: LocalChangeStatus | undefined =
      options?.pruneRetired && (prevStatus === "Införs" || prevStatus === "Förändras")
        ? "Oförändrad"
        : prevStatus;

    clonedNodes.push({
      ...JSON.parse(JSON.stringify(n)),
      id: nextNodeId,
      data: {
        ...JSON.parse(JSON.stringify(n.data || {})),
        changeStatus: nextChangeStatus
      }
    });
  }

  const clonedEdges: WorkspaceCanvasEdge[] = [];
  for (const e of srcPage.edges || []) {
    if (retiredIds.has(e.source) || retiredIds.has(e.target)) continue;
    const mappedSrc = idMap.get(e.source);
    const mappedTgt = idMap.get(e.target);
    if (!mappedSrc || !mappedTgt) continue;
    if (options?.pruneRetired && (e.data?.relationType === "replaces" || e.kind === "replaces")) continue;

    clonedEdges.push({
      ...JSON.parse(JSON.stringify(e)),
      id: `edge-next-${Math.random().toString(36).slice(2, 8)}`,
      source: mappedSrc,
      target: mappedTgt
    });
  }

  const newPage: WorkspaceBoardPage = {
    id: newPageId,
    name: options?.customName || `${srcPage.name.replace(/\s*\((Nuläge|Omställning|Målbild)\)$/i, "")} (${stateLabel})`,
    architectureState: nextState,
    reviewStatus: "draft",
    defaultLens: srcPage.defaultLens || "standard",
    revision: 1,
    nodes: clonedNodes,
    edges: clonedEdges
  };

  pages.push(newPage);
  return newPage;
}

/**
 * Context-aware 1-click expansion from the live APM graph onto the EA Studio canvas (#82).
 * Supports:
 * - Formaga / capabilityNode -> sub-capabilities + realizing applications
 * - Information / infoNode -> Master (SoR) + S/L/Ä applications + Datakategori
 * - Applikation / appNode -> exposed/consumed Services + shared Components + peer integrations
 */
export function expandNodeFromApmGraph(
  params: {
    anchorNodeId: string;
    anchorX: number;
    anchorY: number;
    apmId?: string;
    label?: string;
    nodeType?: string;
    existingApmIds?: string[];
  },
  graphNodes: EANode[],
  graphEdges: EAEdge[]
): {
  matchedApmNode?: { id: string; name: string; type: string };
  spawnedNodes: WorkspaceCanvasNode[];
  spawnedEdges: WorkspaceCanvasEdge[];
  summary: string;
} {
  const existingSet = new Set(params.existingApmIds || []);
  let root = params.apmId ? graphNodes.find(g => g.id === params.apmId) : undefined;
  if (!root && params.label) {
    const q = params.label.trim().toLowerCase();
    root = graphNodes.find(g => String(g.name || "").trim().toLowerCase() === q);
  }
  if (!root) {
    return {
      spawnedNodes: [],
      spawnedEdges: [],
      summary: "Hittade inget matchande objekt i APM-grafen. Knyt noden till APM-registret först."
    };
  }

  const nodeById = new Map(graphNodes.map(n => [n.id, n]));
  const candidates: Array<{
    apmNode: EANode;
    rfType: string;
    relationType: string;
    edgeLabel: string;
    direction: "fromAnchor" | "toAnchor";
  }> = [];

  if (root.type === "Formaga") {
    // 1. Sub-capabilities (CHILD_OF -> root)
    for (const e of graphEdges) {
      if (e.type === "CHILD_OF" && e.targetId === root.id) {
        const sub = nodeById.get(e.sourceId);
        if (sub) {
          candidates.push({
            apmNode: sub,
            rfType: "capabilityNode",
            relationType: "composition",
            edgeLabel: "Delförmåga",
            direction: "fromAnchor"
          });
        }
      }
      // Direct REALISES -> root
      if (e.type === "REALISES" && e.targetId === root.id) {
        const realizer = nodeById.get(e.sourceId);
        if (realizer) {
          candidates.push({
            apmNode: realizer,
            rfType: realizer.type === "Service" ? "appServiceNode" : "appNode",
            relationType: "realizes",
            edgeLabel: "Realiserar",
            direction: "toAnchor"
          });
        }
      }
    }
  } else if (root.type === "Information") {
    for (const e of graphEdges) {
      if (e.targetId === root.id) {
        const actor = nodeById.get(e.sourceId);
        if (!actor) continue;
        const isMaster = e.type === "MASTER_OF" || Boolean(e.creates);
        const sla: string[] = [];
        if (e.creates) sla.push("S");
        if (e.reads) sla.push("L");
        if (e.updates) sla.push("Ä");
        candidates.push({
          apmNode: actor,
          rfType: actor.type === "Applikation" ? "appNode" : "actorNode",
          relationType: isMaster ? "creates" : "accesses",
          edgeLabel: isMaster ? `Master (${sla.join("/") || "S/L/Ä"})` : sla.join("/") || e.type,
          direction: "toAnchor"
        });
      }
      if (e.sourceId === root.id && e.type === "BELONGS_TO_DOMAIN") {
        const cat = nodeById.get(e.targetId);
        if (cat) {
          candidates.push({
            apmNode: cat,
            rfType: "infoNode",
            relationType: "association",
            edgeLabel: "Domän",
            direction: "fromAnchor"
          });
        }
      }
    }
  } else if (root.type === "Process") {
    for (const e of graphEdges) {
      if (e.sourceId !== root.id) continue;
      const tgt = nodeById.get(e.targetId);
      if (!tgt) continue;
      if (e.type === "SUPPORTS_CAPABILITY" || tgt.type === "Formaga") {
        candidates.push({
          apmNode: tgt,
          rfType: "capabilityNode",
          relationType: "supports",
          edgeLabel: "Stödjer förmåga",
          direction: "fromAnchor"
        });
      } else if (e.type === "USES_INFORMATION" || tgt.type === "Information") {
        candidates.push({
          apmNode: tgt,
          rfType: "infoNode",
          relationType: "accesses",
          edgeLabel: "Använder information",
          direction: "fromAnchor"
        });
      } else if (e.type === "SUPPORTED_BY_TECH") {
        candidates.push({
          apmNode: tgt,
          rfType:
            tgt.type === "Service"
              ? "appServiceNode"
              : tgt.type === "Komponent"
              ? "componentNode"
              : "appNode",
          relationType: "serves",
          edgeLabel: "Stöds av",
          direction: "fromAnchor"
        });
      } else if (e.type === "CHILD_OF" && tgt.type === "Process") {
        candidates.push({
          apmNode: tgt,
          rfType: "processNode",
          relationType: "composition",
          edgeLabel: "Delprocess av",
          direction: "fromAnchor"
        });
      }
    }
  } else {
    // Applikation / Service / Komponent
    for (const e of graphEdges) {
      if (e.sourceId === root.id) {
        const tgt = nodeById.get(e.targetId);
        if (!tgt) continue;
        if (tgt.type === "Service" || tgt.type === "Komponent" || tgt.type === "Applikation" || tgt.type === "Information") {
          candidates.push({
            apmNode: tgt,
            rfType:
              tgt.type === "Service"
                ? "appServiceNode"
                : tgt.type === "Komponent"
                ? "componentNode"
                : tgt.type === "Information"
                ? "infoNode"
                : "appNode",
            relationType: e.type === "DEPENDS_ON" ? "dependsOn" : e.type === "EXPOSES_SERVICE" ? "realizes" : "dataFlow",
            edgeLabel: e.kontrakt || e.type,
            direction: "fromAnchor"
          });
        }
      } else if (e.targetId === root.id) {
        const src = nodeById.get(e.sourceId);
        if (!src) continue;
        if (src.type === "Applikation" || src.type === "Service" || src.type === "Team") {
          candidates.push({
            apmNode: src,
            rfType: src.type === "Service" ? "appServiceNode" : src.type === "Team" ? "actorNode" : "appNode",
            relationType: e.type === "OWNED_BY" ? "association" : "dataFlow",
            edgeLabel: e.kontrakt || e.type,
            direction: "toAnchor"
          });
        }
      }
    }
  }

  const deduped = new Map<string, (typeof candidates)[0]>();
  for (const c of candidates) {
    if (existingSet.has(c.apmNode.id) || c.apmNode.id === root.id) continue;
    if (!deduped.has(c.apmNode.id)) deduped.set(c.apmNode.id, c);
  }

  const list = Array.from(deduped.values()).slice(0, 8);
  const spawnedNodes: WorkspaceCanvasNode[] = [];
  const spawnedEdges: WorkspaceCanvasEdge[] = [];

  list.forEach((item, idx) => {
    const cols = Math.min(3, Math.max(1, list.length));
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const offsetX = (col - (cols - 1) / 2) * 240;
    const offsetY = 155 + row * 125;

    const newNodeId = `node-exp-${crypto.randomUUID().split("-")[0]}-${idx}`;
    spawnedNodes.push({
      id: newNodeId,
      type: item.rfType,
      position: {
        x: Math.round(params.anchorX + offsetX),
        y: Math.round(params.anchorY + offsetY)
      },
      data: {
        label: item.apmNode.name,
        description: item.apmNode.description || "",
        reference: item.apmNode.id,
        apmId: item.apmNode.id,
        tempo: isTechnicalEANode(item.apmNode) ? item.apmNode.tempo : undefined,
        criticality:
          isTechnicalEANode(item.apmNode) || item.apmNode.type === "Formaga" || item.apmNode.type === "Produkt"
            ? item.apmNode.criticality
            : undefined,
        tint: "default"
      }
    });

    const src = item.direction === "fromAnchor" ? params.anchorNodeId : newNodeId;
    const tgt = item.direction === "fromAnchor" ? newNodeId : params.anchorNodeId;
    const isCrit = item.relationType === "dependsOn";
    const isData = item.relationType === "dataFlow";

    spawnedEdges.push({
      id: `edge-exp-${crypto.randomUUID().split("-")[0]}-${idx}`,
      source: src,
      target: tgt,
      type: "relationship",
      markerEnd: { type: "arrowclosed", color: isCrit ? "#f43f5e" : isData ? "#38bdf8" : "#a855f7" },
      style: {
        strokeWidth: isCrit ? 2.5 : 2,
        stroke: isCrit ? "#f43f5e" : isData ? "#38bdf8" : "#a855f7",
        strokeDasharray: isData ? "6 4" : undefined
      },
      data: {
        label: item.edgeLabel,
        relationType: item.relationType,
        routing: "orthogonal",
        waypoints: [],
        labelPosition: 0.5
      }
    });
  });

  return {
    matchedApmNode: { id: root.id, name: root.name, type: root.type },
    spawnedNodes,
    spawnedEdges,
    summary:
      spawnedNodes.length > 0
        ? `Hämtade ${spawnedNodes.length} relaterade objekt från APM-grafen kring '${root.name}'.`
        : `Alla kända grannar till '${root.name}' finns redan utritade på fliken.`
  };
}

// ==================== PURE WORKSPACE COMPARISON & VERSION SNAPSHOTS (#82) ====================

export function buildPageVersionSnapshot(
  board: WorkspaceBoardInput,
  page: WorkspaceBoardPage,
  existingVersions: readonly PageVersionSnapshot[] = [],
  options?: { label?: string; savedBy?: string }
): PageVersionSnapshot {
  const nextVer =
    existingVersions.length > 0 ? Math.max(...existingVersions.map(v => v.versionNumber)) + 1 : 1;
  const rev = typeof page.revision === "number" ? page.revision : nextVer;

  return {
    versionNumber: nextVer,
    id: `ver-${board.id}-${page.id}-v${nextVer}`,
    boardId: board.id,
    pageId: page.id,
    pageName: page.name,
    label: options?.label || `Version v${nextVer} (${page.architectureState || "target"})`,
    savedBy: options?.savedBy || "Arkitekt",
    savedAt: new Date().toISOString(),
    revision: rev,
    nodesCount: (page.nodes || []).length,
    edgesCount: (page.edges || []).length,
    nodes: JSON.parse(JSON.stringify(page.nodes || [])),
    edges: JSON.parse(JSON.stringify(page.edges || []))
  };
}

export function applyPageVersionSnapshotToPage(
  page: WorkspaceBoardPage,
  target: PageVersionSnapshot
): PageVersionSnapshot {
  page.nodes = JSON.parse(JSON.stringify(target.nodes));
  page.edges = JSON.parse(JSON.stringify(target.edges));
  page.revision = (typeof page.revision === "number" ? page.revision : 1) + 1;
  return target;
}

export function diffTwoNodeEdgeSets(
  boardId: string,
  pageId: string,
  fromLabel: string,
  fromNodes: WorkspaceCanvasNode[],
  fromEdges: WorkspaceCanvasEdge[],
  toLabel: string,
  toNodes: WorkspaceCanvasNode[],
  toEdges: WorkspaceCanvasEdge[]
): PageDiffResult {
  const fNodes = new Map<string, WorkspaceCanvasNode>();
  for (const n of (fromNodes || []).filter(x => !isContainer(x.type))) {
    fNodes.set(canonicalKeyForNode(n), n);
  }
  const tNodes = new Map<string, WorkspaceCanvasNode>();
  for (const n of (toNodes || []).filter(x => !isContainer(x.type))) {
    tNodes.set(canonicalKeyForNode(n), n);
  }

  const addedNodes: Array<{ key: string; name: string; type: string }> = [];
  const removedNodes: Array<{ key: string; name: string; type: string }> = [];
  const modifiedNodes: Array<{ key: string; name: string; changes: string[] }> = [];

  for (const [k, tn] of tNodes.entries()) {
    const fn = fNodes.get(k);
    if (!fn) {
      addedNodes.push({ key: k, name: tn.data?.label || tn.id, type: tn.type || "node" });
    } else {
      const changes: string[] = [];
      if ((fn.data?.label || "") !== (tn.data?.label || "")) {
        changes.push(`namn: '${fn.data?.label}' -> '${tn.data?.label}'`);
      }
      if ((fn.data?.changeStatus || "Oförändrad") !== (tn.data?.changeStatus || "Oförändrad")) {
        changes.push(`förändringsstatus: ${fn.data?.changeStatus || "Oförändrad"} -> ${tn.data?.changeStatus || "Oförändrad"}`);
      }
      if ((fn.type || "") !== (tn.type || "")) {
        changes.push(`typ: ${fn.type} -> ${tn.type}`);
      }
      if (changes.length > 0) {
        modifiedNodes.push({ key: k, name: tn.data?.label || tn.id, changes });
      }
    }
  }

  for (const [k, fn] of fNodes.entries()) {
    if (!tNodes.has(k)) {
      removedNodes.push({ key: k, name: fn.data?.label || fn.id, type: fn.type || "node" });
    }
  }

  const buildEdgeMap = (nodesArr: WorkspaceCanvasNode[], edgesArr: WorkspaceCanvasEdge[]) => {
    const byId = new Map((nodesArr || []).map(n => [n.id, n]));
    const map = new Map<string, string>();
    for (const e of edgesArr || []) {
      const s = byId.get(e.source);
      const t = byId.get(e.target);
      if (!s || !t) continue;
      const rel = e.data?.relationType || e.kind || "association";
      const key = `${canonicalKeyForNode(s)}|${rel}|${canonicalKeyForNode(t)}`;
      map.set(key, `${s.data?.label || s.id} -[${rel}]-> ${t.data?.label || t.id}`);
    }
    return map;
  };

  const fEdges = buildEdgeMap(fromNodes, fromEdges);
  const tEdges = buildEdgeMap(toNodes, toEdges);

  const addedEdges: Array<{ key: string; summary: string }> = [];
  const removedEdges: Array<{ key: string; summary: string }> = [];

  for (const [k, sum] of tEdges.entries()) {
    if (!fEdges.has(k)) addedEdges.push({ key: k, summary: sum });
  }
  for (const [k, sum] of fEdges.entries()) {
    if (!tEdges.has(k)) removedEdges.push({ key: k, summary: sum });
  }

  return {
    boardId,
    pageId,
    fromLabel,
    toLabel,
    addedNodes,
    removedNodes,
    modifiedNodes,
    addedEdges,
    removedEdges
  };
}

export function deletePageItems(
  page: WorkspaceBoardPage,
  options: { nodeIds?: string[]; edgeIds?: string[] }
): { removedNodesCount: number; removedEdgesCount: number; revision: number } {
  const nodeDel = new Set(options.nodeIds || []);
  const edgeDel = new Set(options.edgeIds || []);

  const beforeNodes = (page.nodes || []).length;
  const beforeEdges = (page.edges || []).length;

  page.nodes = (page.nodes || []).filter(n => !nodeDel.has(n.id));
  page.edges = (page.edges || []).filter(
    e => !edgeDel.has(e.id) && !nodeDel.has(e.source) && !nodeDel.has(e.target)
  );
  page.revision = (typeof page.revision === "number" ? page.revision : 1) + 1;

  return {
    removedNodesCount: beforeNodes - page.nodes.length,
    removedEdgesCount: beforeEdges - page.edges.length,
    revision: page.revision
  };
}
