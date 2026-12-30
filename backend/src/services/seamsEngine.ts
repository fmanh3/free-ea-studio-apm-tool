import { EANode, EAEdge, GraphStoreAdapter, isTechnicalEANode } from "../types/coreTypes";

export type SeamCategory =
  | "Integrationsskjuvning"
  | "Kontraktsskjuvning (Glidlager)"
  | "Beroendeskjuvning (Plattform)";

export type SeamMoveAction = "Isolera" | "Synkronisera" | "Klyva" | "Sammanfoga";

export interface CalculatedSeam {
  id: string;
  edgeType: string;
  seamCategory: SeamCategory;
  sourceId: string;
  srcName: string;
  srcType: string;
  srcTempo: number;
  targetId: string;
  tgtName: string;
  tgtType: string;
  tgtTempo: number;
  coupling: number;
  delta: number;
  shear: number;
  isCritical: boolean;
  kontrakt: string;
  drag?: string;
}

const SHEAR_ELIGIBLE_NODE_TYPES = new Set(["Applikation", "Service", "Komponent"]);
const SHEAR_EDGE_TYPES = new Set(["INTEGRATES", "EXPOSES_SERVICE", "CONSUMES_SERVICE", "DEPENDS_ON", "COMPOSED_OF"]);
export const SEAM_BUDGET_S_MAX = 0.35;

function defaultTempoForNode(node: EANode): number {
  if (isTechnicalEANode(node) && typeof node.tempo === "number" && node.tempo > 0) return node.tempo;
  if (node.type === "Service") return 12;
  if (node.type === "Komponent") return 24;
  return 12;
}

function defaultCouplingForEdge(edge: EAEdge): number {
  if (typeof edge.coupling === "number" && edge.coupling > 0) return edge.coupling;
  switch (edge.type) {
    case "EXPOSES_SERVICE":
      return 0.20;
    case "CONSUMES_SERVICE":
      return 0.25;
    case "COMPOSED_OF":
      return 0.30;
    case "DEPENDS_ON":
      return 0.40;
    case "INTEGRATES":
    default:
      return 0.50;
  }
}

function resolveSeamCategory(edge: EAEdge, src: EANode, tgt: EANode): SeamCategory {
  if (edge.type === "EXPOSES_SERVICE" || edge.type === "CONSUMES_SERVICE" || src.type === "Service" || tgt.type === "Service") {
    return "Kontraktsskjuvning (Glidlager)";
  }
  if (edge.type === "DEPENDS_ON" || edge.type === "COMPOSED_OF" || src.type === "Komponent" || tgt.type === "Komponent") {
    return "Beroendeskjuvning (Plattform)";
  }
  return "Integrationsskjuvning";
}

function defaultContractLabel(edge: EAEdge, src: EANode, tgt: EANode): string {
  if (edge.kontrakt && edge.kontrakt.trim().length > 0) return edge.kontrakt;
  if (tgt.type === "Service") return tgt.contractRef || `${tgt.serviceType || "API"}-kontrakt (${tgt.name})`;
  if (src.type === "Service") return src.contractRef || `${src.serviceType || "API"}-kontrakt (${src.name})`;
  if (edge.type === "COMPOSED_OF" && tgt.type === "Komponent") {
    return `Intern uppbyggnad (${tgt.componentType || "Komponent"}${tgt.version ? ` v${tgt.version}` : ""})`;
  }
  if (tgt.type === "Komponent") return `Plattformsberoende (${tgt.componentType || "Komponent"}${tgt.version ? ` v${tgt.version}` : ""})`;
  return "Direktintegration (Kontrakt ej formaliserat)";
}

export function calculatePolymorphicSeams(
  nodes: EANode[],
  edges: EAEdge[],
  categoryFilter?: string
): CalculatedSeam[] {
  const nodeMap = new Map(nodes.map(n => [n.id, n]));
  const seams: CalculatedSeam[] = [];

  for (const edge of edges) {
    if (!SHEAR_EDGE_TYPES.has(edge.type)) continue;
    const src = nodeMap.get(edge.sourceId);
    const tgt = nodeMap.get(edge.targetId);
    if (!src || !tgt) continue;
    if (!SHEAR_ELIGIBLE_NODE_TYPES.has(src.type) || !SHEAR_ELIGIBLE_NODE_TYPES.has(tgt.type)) continue;

    const seamCategory = resolveSeamCategory(edge, src, tgt);
    if (categoryFilter && categoryFilter !== "ALL" && seamCategory !== categoryFilter) continue;

    const srcTempo = defaultTempoForNode(src);
    const tgtTempo = defaultTempoForNode(tgt);
    const coupling = Number(defaultCouplingForEdge(edge).toFixed(2));
    const delta = Number(Math.abs(Math.log10(srcTempo) - Math.log10(tgtTempo)).toFixed(2));
    const shear = Number((coupling * delta).toFixed(2));

    seams.push({
      id: edge.id,
      edgeType: edge.type,
      seamCategory,
      sourceId: src.id,
      srcName: src.name,
      srcType: src.type,
      srcTempo,
      targetId: tgt.id,
      tgtName: tgt.name,
      tgtType: tgt.type,
      tgtTempo,
      coupling,
      delta,
      shear,
      isCritical: shear > SEAM_BUDGET_S_MAX,
      kontrakt: defaultContractLabel(edge, src, tgt),
      drag: edge.drag
    });
  }

  return seams.sort((a, b) => b.shear - a.shear);
}

export async function applyPolymorphicSeamMove(
  store: GraphStoreAdapter,
  seamId: string,
  action: SeamMoveAction
): Promise<{
  success: boolean;
  message: string;
  seams: CalculatedSeam[];
  S_max: number;
  nodes: EANode[];
  edges: EAEdge[];
}> {
  const { nodes, edges } = await store.getGraph();
  const edge = edges.find(e => e.id === seamId);
  if (!edge) {
    throw new Error(`Sömmen '${seamId}' hittades inte i den aktiva grafen.`);
  }

  const src = nodes.find(n => n.id === edge.sourceId);
  const tgt = nodes.find(n => n.id === edge.targetId);
  if (!src || !tgt) {
    throw new Error("Kopplade objekt för sömmen saknas i grafen.");
  }

  if (action === "Isolera") {
    await store.upsertEdge({
      ...edge,
      coupling: 0.15,
      drag: "Isolera",
      kontrakt: tgt.type === "Service" || src.type === "Service"
        ? "Versionerat kontrakt / Glidlager (Bakåtkompatibelt)"
        : tgt.type === "Komponent"
          ? "Abstraktionsadapter / Anti-Corruption Layer mot plattform"
          : "Anti-Corruption API / Händelsestyrt kontrakt"
    });
  } else if (action === "Synkronisera") {
    const srcTempo = defaultTempoForNode(src);
    const tgtTempo = defaultTempoForNode(tgt);
    if (tgtTempo >= srcTempo && isTechnicalEANode(tgt)) {
      const nextTempo = Math.max(1, Math.min(tgtTempo, Math.max(srcTempo, 3)));
      await store.upsertNode({ ...tgt, tempo: nextTempo });
    } else if (isTechnicalEANode(src)) {
      const nextTempo = Math.max(1, Math.min(srcTempo, Math.max(tgtTempo, 3)));
      await store.upsertNode({ ...src, tempo: nextTempo });
    }
    await store.upsertEdge({
      ...edge,
      drag: "Synkronisera",
      kontrakt: "Synkroniserad leverans- och releasetakt (Embedded Team)"
    });
  } else if (action === "Klyva") {
    const srcTempo = defaultTempoForNode(src);
    const tgtTempo = defaultTempoForNode(tgt);
    const fastId = `${tgt.id}-fast`;
    const coreId = `${tgt.id}-core`;

    const splitFastNode: EANode = isTechnicalEANode(tgt)
      ? {
          ...tgt,
          id: fastId,
          name: `${tgt.name} (Snabb Front/Adapter)`,
          tempo: Math.max(1, Math.min(srcTempo, 2)),
          techDebt: "Low",
          description: `Snabbt förändringslager klyvt ur ${tgt.name} för att matcha konsumenttempot.`
        }
      : {
          ...tgt,
          id: fastId,
          name: `${tgt.name} (Snabb Front/Adapter)`,
          description: `Snabbt förändringslager klyvt ur ${tgt.name} för att matcha konsumenttempot.`
        };
    const splitCoreNode: EANode = isTechnicalEANode(tgt)
      ? {
          ...tgt,
          id: coreId,
          name: `${tgt.name} (Stabil Kärna)`,
          tempo: Math.max(tgtTempo, 24),
          description: `Stabil kärndel klyvd ur ${tgt.name} skyddad bakom strikt kontrakt.`
        }
      : {
          ...tgt,
          id: coreId,
          name: `${tgt.name} (Stabil Kärna)`,
          description: `Stabil kärndel klyvd ur ${tgt.name} skyddad bakom strikt kontrakt.`
        };

    await store.upsertNode(splitFastNode);
    await store.upsertNode(splitCoreNode);

    // Preserve outgoing structural relations (e.g. REALISES, BELONGS_TO_DOMAIN, OWNED_BY) on both or core
    const relatedEdges = edges.filter(e => e.id !== seamId && (e.sourceId === tgt.id || e.targetId === tgt.id));
    for (const rel of relatedEdges) {
      if (rel.sourceId === tgt.id) {
        await store.upsertEdge({
          ...rel,
          id: `${rel.id}-core`,
          sourceId: coreId
        });
      } else if (rel.targetId === tgt.id) {
        await store.upsertEdge({
          ...rel,
          id: `${rel.id}-fast`,
          targetId: fastId
        });
      }
    }

    await store.deleteNode(tgt.id);

    await store.upsertEdge({
      id: `${seamId}-a`,
      sourceId: src.id,
      targetId: fastId,
      type: edge.type,
      coupling: 0.35,
      drag: "Klyvd",
      kontrakt: "Snabb gränssnittskanal i synkroniserat tempo"
    });
    await store.upsertEdge({
      id: `${seamId}-b`,
      sourceId: fastId,
      targetId: coreId,
      type: tgt.type === "Komponent" ? "DEPENDS_ON" : "INTEGRATES",
      coupling: 0.10,
      drag: "Klyvd",
      kontrakt: "Strikt Out-of-Process API-kontrakt (Glidlager)"
    });
  } else if (action === "Sammanfoga") {
    await store.deleteEdge(seamId);
  }

  const updated = await store.getGraph();
  const updatedSeams = calculatePolymorphicSeams(updated.nodes, updated.edges);
  return {
    success: true,
    message: `Arkitekturdrag '${action}' genomfört i skarp graf.`,
    seams: updatedSeams,
    S_max: SEAM_BUDGET_S_MAX,
    nodes: updated.nodes,
    edges: updated.edges
  };
}
