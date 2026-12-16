import {
  CanonicalEdgeType,
  EAEdge,
  isCanonicalEdgeType,
  resolveEdgeContract,
  resolveEdgeMove
} from "../types/coreTypes";

/**
 * Kanonisk Cypher-projektion för alla `EAEdge`-egenskaper (inkl. engelska `contract`/`move` + bakåtkompatibla alias
 * samt S/L/Ä `creates`/`reads`/`updates` och `viaComponentIds` enligt Issue #128 & #135).
 */
export const CYPHER_EDGE_RETURN_PROJECTION = `{
  id: r.id,
  sourceId: s.id,
  targetId: t.id,
  type: type(r),
  coupling: r.coupling,
  contract: coalesce(r.contract, r.kontrakt),
  move: coalesce(r.move, r.drag),
  kontrakt: coalesce(r.kontrakt, r.contract),
  drag: coalesce(r.drag, r.move),
  creates: r.creates,
  reads: r.reads,
  updates: r.updates,
  viaComponentIds: r.viaComponentIds
}`;

export function sanitizeRelationshipType(rawType: string): CanonicalEdgeType {
  const cleaned = String(rawType || "").replace(/[^a-zA-Z0-9_]/g, "");
  if (!isCanonicalEdgeType(cleaned)) {
    throw new Error(`Icke-kanonisk relationstyp '${String(rawType)}' avvisad av stängd metamodell (ADR 0017).`);
  }
  return cleaned;
}

export interface SerializedNeo4jEdgeParams {
  id: string;
  sourceId: string;
  targetId: string;
  cleanType: CanonicalEdgeType;
  props: {
    id: string;
    coupling: number | null;
    contract: string | null;
    move: string | null;
    kontrakt: string | null;
    drag: string | null;
    creates: boolean | null;
    reads: boolean | null;
    updates: boolean | null;
    viaComponentIds: string[] | null;
  };
}

export function serializeEdgeForNeo4j(edge: EAEdge): SerializedNeo4jEdgeParams {
  const cleanType = sanitizeRelationshipType(edge.type);
  const resolvedContract = resolveEdgeContract(edge) ?? null;
  const resolvedMove = resolveEdgeMove(edge) ?? null;
  return {
    id: edge.id,
    sourceId: edge.sourceId,
    targetId: edge.targetId,
    cleanType,
    props: {
      id: edge.id,
      coupling: typeof edge.coupling === "number" ? edge.coupling : null,
      contract: resolvedContract,
      move: resolvedMove,
      kontrakt: resolvedContract,
      drag: resolvedMove,
      creates: typeof edge.creates === "boolean" ? edge.creates : null,
      reads: typeof edge.reads === "boolean" ? edge.reads : null,
      updates: typeof edge.updates === "boolean" ? edge.updates : null,
      viaComponentIds: Array.isArray(edge.viaComponentIds) ? edge.viaComponentIds : null
    }
  };
}

export function buildNeo4jMergeEdgeCypher(cleanType: string): string {
  const safeType = sanitizeRelationshipType(cleanType);
  return `
    MATCH (s {id: $sourceId})
    MATCH (t {id: $targetId})
    MERGE (s)-[r:${safeType} {id: $id}]->(t)
    SET r += $props
    RETURN r
  `;
}

/**
 * Normaliserar en Neo4j-rad (där tomma fält kommer tillbaka som `null`) till ett rent `EAEdge`-objekt
 * utan `null`-läckage, så att Neo4j-läsningar och In-Memory-läsningar har identisk form.
 */
export function normalizeNeo4jEdgeRecord(raw: Record<string, unknown>): EAEdge {
  const rawType = String(raw.type ?? "");
  if (!isCanonicalEdgeType(rawType)) {
    throw new Error(`Odeklarerad relationstyp '${rawType}' från Neo4j-post '${String(raw.id ?? "")}'.`);
  }
  const edge: EAEdge = {
    id: String(raw.id ?? ""),
    sourceId: String(raw.sourceId ?? ""),
    targetId: String(raw.targetId ?? ""),
    type: rawType
  };

  if (typeof raw.coupling === "number") edge.coupling = raw.coupling;
  const contractVal = typeof raw.contract === "string" ? raw.contract : typeof raw.kontrakt === "string" ? raw.kontrakt : undefined;
  if (contractVal !== undefined) {
    edge.contract = contractVal;
    edge.kontrakt = contractVal;
  }
  const moveVal = typeof raw.move === "string" ? raw.move : typeof raw.drag === "string" ? raw.drag : undefined;
  if (moveVal !== undefined) {
    edge.move = moveVal;
    edge.drag = moveVal;
  }
  if (typeof raw.creates === "boolean") edge.creates = raw.creates;
  if (typeof raw.reads === "boolean") edge.reads = raw.reads;
  if (typeof raw.updates === "boolean") edge.updates = raw.updates;
  if (Array.isArray(raw.viaComponentIds)) {
    edge.viaComponentIds = raw.viaComponentIds.map(v => String(v));
  }

  return edge;
}
