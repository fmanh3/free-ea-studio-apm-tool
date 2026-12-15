import { EAEdge } from "../types/coreTypes";

/**
 * Kanonisk Cypher-projektion för alla `EAEdge`-egenskaper (inkl. S/L/Ä `creates`/`reads`/`updates`
 * samt mellanled `viaComponentIds` enligt Issue #128).
 */
export const CYPHER_EDGE_RETURN_PROJECTION = `{
  id: r.id,
  sourceId: s.id,
  targetId: t.id,
  type: type(r),
  coupling: r.coupling,
  kontrakt: r.kontrakt,
  drag: r.drag,
  creates: r.creates,
  reads: r.reads,
  updates: r.updates,
  viaComponentIds: r.viaComponentIds
}`;

export function sanitizeRelationshipType(rawType: string): string {
  const cleaned = String(rawType || "").replace(/[^a-zA-Z0-9_]/g, "");
  return cleaned || "RELATES_TO";
}

export interface SerializedNeo4jEdgeParams {
  id: string;
  sourceId: string;
  targetId: string;
  cleanType: string;
  props: {
    id: string;
    coupling: number | null;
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
  return {
    id: edge.id,
    sourceId: edge.sourceId,
    targetId: edge.targetId,
    cleanType,
    props: {
      id: edge.id,
      coupling: typeof edge.coupling === "number" ? edge.coupling : null,
      kontrakt: edge.kontrakt ?? null,
      drag: edge.drag ?? null,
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
  const edge: EAEdge = {
    id: String(raw.id ?? ""),
    sourceId: String(raw.sourceId ?? ""),
    targetId: String(raw.targetId ?? ""),
    type: String(raw.type ?? "RELATES_TO")
  };

  if (typeof raw.coupling === "number") edge.coupling = raw.coupling;
  if (typeof raw.kontrakt === "string") edge.kontrakt = raw.kontrakt;
  if (typeof raw.drag === "string") edge.drag = raw.drag;
  if (typeof raw.creates === "boolean") edge.creates = raw.creates;
  if (typeof raw.reads === "boolean") edge.reads = raw.reads;
  if (typeof raw.updates === "boolean") edge.updates = raw.updates;
  if (Array.isArray(raw.viaComponentIds)) {
    edge.viaComponentIds = raw.viaComponentIds.map(v => String(v));
  }

  return edge;
}
