import {
  type EAEdge,
  type EANode,
  type EAObjectType,
  type GraphStoreAdapter,
  type TechnicalRelationReviewDto,
  validateEAEdgePayload,
  validateEANodePayload
} from "../../types/coreTypes";
import { type SqlDatabase, parseJsonColumn, toIsoTimestamp } from "../database";
import {
  type RawEdgeViewRow,
  V_EA_EDGES_SELECT,
  type VersionedEdgeRecord,
  deleteEdgeInTx,
  hydrateEdgeViewRow,
  upsertValidatedEdgeInTx
} from "./graphRepoEdges";
import { type VersionedNodeRecord, loadNodesByIds, upsertValidatedNodeInTx } from "./graphRepoNodes";

export type { VersionedNodeRecord, VersionedEdgeRecord };

export interface CapabilityRollupRow {
  capabilityId: string;
  capabilityName: string;
  level: number;
  directRealisingIds: string[];
  rolledUpRealisingIds: string[];
}

export interface BlastRadiusResult {
  rootNodeId: string;
  maxHops: number;
  impactedNodes: Array<{ node: EANode; hopDistance: number }>;
  traversedEdgeIds: string[];
}

export interface UpsertTechnicalRelationReviewInput {
  objectId: string;
  objectType: TechnicalRelationReviewDto["objectType"];
  fingerprint: string;
  reviewedBy: string;
  note?: string | null;
}

interface RawRelationReviewRow extends Record<string, unknown> {
  object_id: string;
  object_type: TechnicalRelationReviewDto["objectType"];
  fingerprint: string;
  reviewed_by: string;
  reviewed_at: unknown;
  note: string | null;
}

function hydrateRelationReviewRow(row: RawRelationReviewRow): TechnicalRelationReviewDto {
  return {
    objectId: row.object_id,
    objectType: row.object_type,
    fingerprint: row.fingerprint,
    reviewedBy: row.reviewed_by,
    reviewedAt: toIsoTimestamp(row.reviewed_at),
    note: row.note ?? null
  };
}

export function createGraphRepo(db: SqlDatabase) {
  return {
    async listNodes(filter?: { type?: EAObjectType }): Promise<VersionedNodeRecord[]> {
      return loadNodesByIds(db, undefined, filter?.type);
    },

    async getNodeById(id: string): Promise<VersionedNodeRecord | null> {
      const rows = await loadNodesByIds(db, [id]);
      return rows[0] ?? null;
    },

    async upsertNode(node: EANode, options?: { expectedRevision?: number }): Promise<VersionedNodeRecord> {
      const validation = validateEANodePayload(node);
      if (!validation.valid) {
        throw new Error(`Ogiltig EA-nod: ${validation.errors.join("; ")}`);
      }
      return db.withTransaction((tx) => upsertValidatedNodeInTx(tx, validation.value, options?.expectedRevision));
    },

    async upsertNodesBatch(nodes: EANode[]): Promise<VersionedNodeRecord[]> {
      const validatedNodes: EANode[] = [];
      for (const node of nodes) {
        const validation = validateEANodePayload(node);
        if (!validation.valid) {
          throw new Error(`Ogiltig EA-nod: ${validation.errors.join("; ")}`);
        }
        validatedNodes.push(validation.value);
      }
      const batchTypeById = new Map(validatedNodes.map((n) => [n.id, n.type]));
      return db.withTransaction(async (tx) => {
        const saved: VersionedNodeRecord[] = [];
        for (const node of validatedNodes) {
          saved.push(await upsertValidatedNodeInTx(tx, node, undefined, batchTypeById));
        }
        return saved;
      });
    },

    async deleteNode(id: string): Promise<boolean> {
      const result = await db.query("DELETE FROM ea_objects WHERE id = $1", [id]);
      return (result.rowCount ?? 0) > 0;
    },

    async listEdges(filter?: { type?: EAEdge["type"]; nodeId?: string }): Promise<VersionedEdgeRecord[]> {
      if (filter?.type && filter?.nodeId) {
        const result = await db.query<RawEdgeViewRow>(
          `SELECT ${V_EA_EDGES_SELECT}
           FROM v_ea_edges
           WHERE type = $1 AND (source_id = $2 OR target_id = $2)
           ORDER BY id ASC`,
          [filter.type, filter.nodeId]
        );
        return result.rows.map(hydrateEdgeViewRow);
      }
      if (filter?.type) {
        const result = await db.query<RawEdgeViewRow>(
          `SELECT ${V_EA_EDGES_SELECT} FROM v_ea_edges WHERE type = $1 ORDER BY id ASC`,
          [filter.type]
        );
        return result.rows.map(hydrateEdgeViewRow);
      }
      if (filter?.nodeId) {
        const result = await db.query<RawEdgeViewRow>(
          `SELECT ${V_EA_EDGES_SELECT} FROM v_ea_edges WHERE source_id = $1 OR target_id = $1 ORDER BY id ASC`,
          [filter.nodeId]
        );
        return result.rows.map(hydrateEdgeViewRow);
      }
      const result = await db.query<RawEdgeViewRow>(`SELECT ${V_EA_EDGES_SELECT} FROM v_ea_edges ORDER BY id ASC`);
      return result.rows.map(hydrateEdgeViewRow);
    },

    async getEdgeById(id: string): Promise<VersionedEdgeRecord | null> {
      const result = await db.query<RawEdgeViewRow>(
        `SELECT ${V_EA_EDGES_SELECT} FROM v_ea_edges WHERE id = $1`,
        [id]
      );
      return result.rows[0] ? hydrateEdgeViewRow(result.rows[0]) : null;
    },

    async upsertEdge(edge: EAEdge, options?: { expectedRevision?: number }): Promise<VersionedEdgeRecord> {
      const validation = validateEAEdgePayload(edge);
      if (!validation.valid) {
        throw new Error(`Ogiltig EA-relation: ${validation.errors.join("; ")}`);
      }
      return db.withTransaction((tx) => upsertValidatedEdgeInTx(tx, validation.value, options?.expectedRevision));
    },

    async upsertEdgesBatch(edges: EAEdge[]): Promise<VersionedEdgeRecord[]> {
      const validatedEdges: EAEdge[] = [];
      for (const edge of edges) {
        const validation = validateEAEdgePayload(edge);
        if (!validation.valid) {
          throw new Error(`Ogiltig EA-relation: ${validation.errors.join("; ")}`);
        }
        validatedEdges.push(validation.value);
      }
      return db.withTransaction(async (tx) => {
        const saved: VersionedEdgeRecord[] = [];
        for (const edge of validatedEdges) {
          saved.push(await upsertValidatedEdgeInTx(tx, edge));
        }
        return saved;
      });
    },

    async deleteEdge(id: string): Promise<boolean> {
      return db.withTransaction((tx) => deleteEdgeInTx(tx, id));
    },

    async replaceFullGraph(graph: { nodes: EANode[]; edges: EAEdge[] }): Promise<{ nodes: EANode[]; edges: EAEdge[] }> {
      const validatedNodes: EANode[] = [];
      for (const node of graph.nodes) {
        const validation = validateEANodePayload(node);
        if (!validation.valid) {
          throw new Error(`Ogiltig EA-nod: ${validation.errors.join("; ")}`);
        }
        validatedNodes.push(validation.value);
      }
      const validatedEdges: EAEdge[] = [];
      for (const edge of graph.edges) {
        const validation = validateEAEdgePayload(edge);
        if (!validation.valid) {
          throw new Error(`Ogiltig EA-relation: ${validation.errors.join("; ")}`);
        }
        validatedEdges.push(validation.value);
      }
      const batchTypeById = new Map(validatedNodes.map((n) => [n.id, n.type]));

      return db.withTransaction(async (tx) => {
        await tx.exec("DELETE FROM ea_objects;");
        const savedNodes: EANode[] = [];
        const savedEdges: EAEdge[] = [];
        for (const node of validatedNodes) {
          const rec = await upsertValidatedNodeInTx(tx, node, undefined, batchTypeById);
          savedNodes.push(rec.node);
        }
        for (const edge of validatedEdges) {
          const rec = await upsertValidatedEdgeInTx(tx, edge);
          savedEdges.push(rec.edge);
        }
        return { nodes: savedNodes, edges: savedEdges };
      });
    },

    async getGraph(): Promise<{ nodes: EANode[]; edges: EAEdge[] }> {
      const [nodeRows, edgeRows] = await Promise.all([this.listNodes(), this.listEdges()]);
      return {
        nodes: nodeRows.map((record) => record.node),
        edges: edgeRows.map((record) => record.edge)
      };
    },

    async listRelationReviews(): Promise<TechnicalRelationReviewDto[]> {
      const result = await db.query<RawRelationReviewRow>(
        `SELECT object_id, object_type, fingerprint, reviewed_by, reviewed_at, note
         FROM technical_relation_reviews
         ORDER BY object_id ASC`
      );
      return result.rows.map(hydrateRelationReviewRow);
    },

    async getRelationReview(objectId: string): Promise<TechnicalRelationReviewDto | null> {
      const result = await db.query<RawRelationReviewRow>(
        `SELECT object_id, object_type, fingerprint, reviewed_by, reviewed_at, note
         FROM technical_relation_reviews
         WHERE object_id = $1`,
        [objectId]
      );
      return result.rows[0] ? hydrateRelationReviewRow(result.rows[0]) : null;
    },

    async upsertRelationReview(input: UpsertTechnicalRelationReviewInput): Promise<TechnicalRelationReviewDto> {
      const result = await db.query<RawRelationReviewRow>(
        `INSERT INTO technical_relation_reviews (object_id, object_type, fingerprint, reviewed_by, reviewed_at, note)
         VALUES ($1, $2, $3, $4, NOW(), $5)
         ON CONFLICT (object_id) DO UPDATE SET
           object_type = EXCLUDED.object_type,
           fingerprint = EXCLUDED.fingerprint,
           reviewed_by = EXCLUDED.reviewed_by,
           reviewed_at = NOW(),
           note = EXCLUDED.note
         RETURNING object_id, object_type, fingerprint, reviewed_by, reviewed_at, note`,
        [input.objectId, input.objectType, input.fingerprint, input.reviewedBy, input.note ?? null]
      );
      return hydrateRelationReviewRow(result.rows[0]);
    },

    async deleteRelationReview(objectId: string): Promise<boolean> {
      const result = await db.query("DELETE FROM technical_relation_reviews WHERE object_id = $1", [objectId]);
      return (result.rowCount ?? 0) > 0;
    },

    /**
     * WITH RECURSIVE rollup propagating direct Applikation/Service/Komponent/Produkt REALISES edges
     * upward through Formaga hierarchy at arbitrary depth (L1..LN) with cycle prevention.
     */
    async queryCapabilityRealisationRollup(): Promise<CapabilityRollupRow[]> {
      const result = await db.query<{
        capability_id: string;
        capability_name: string;
        level: number;
        direct_realising_ids: unknown;
        rolled_up_realising_ids: unknown;
      }>(`
        WITH RECURSIVE cap_ancestors AS (
          SELECT c.id AS descendant_id, c.id AS ancestor_id, ARRAY[c.id]::TEXT[] AS visited
          FROM capabilities c
          UNION ALL
          SELECT ca.descendant_id, p.parent_id AS ancestor_id, ca.visited || p.parent_id
          FROM cap_ancestors ca
          JOIN capabilities p ON p.id = ca.ancestor_id
          WHERE p.parent_id IS NOT NULL
            AND NOT (p.parent_id = ANY(ca.visited))
        ),
        direct_realisations AS (
          SELECT cr.capability_id, cr.realiser_id
          FROM capability_realisations cr
          WHERE cr.realiser_id IS NOT NULL
        )
        SELECT
          cap.id AS capability_id,
          obj.name AS capability_name,
          COALESCE(cap.level, 1) AS level,
          COALESCE(
            (SELECT jsonb_agg(DISTINCT dr.realiser_id ORDER BY dr.realiser_id)
             FROM direct_realisations dr
             WHERE dr.capability_id = cap.id),
            '[]'::jsonb
          ) AS direct_realising_ids,
          COALESCE(
            (SELECT jsonb_agg(DISTINCT dr.realiser_id ORDER BY dr.realiser_id)
             FROM cap_ancestors ca
             JOIN direct_realisations dr ON dr.capability_id = ca.descendant_id
             WHERE ca.ancestor_id = cap.id),
            '[]'::jsonb
          ) AS rolled_up_realising_ids
        FROM capabilities cap
        JOIN ea_objects obj ON obj.id = cap.id
        ORDER BY COALESCE(cap.level, 1) ASC, cap.id ASC
      `);

      return result.rows.map((row) => ({
        capabilityId: row.capability_id,
        capabilityName: row.capability_name,
        level: Number(row.level),
        directRealisingIds: parseJsonColumn<string[]>(row.direct_realising_ids, []),
        rolledUpRealisingIds: parseJsonColumn<string[]>(row.rolled_up_realising_ids, [])
      }));
    },

    /**
     * WITH RECURSIVE undirected 1-3 hop blast radius traversal over v_ea_edges with cycle prevention.
     */
    async queryBlastRadius(rootNodeId: string, maxHops = 3): Promise<BlastRadiusResult> {
      const hops = Math.min(Math.max(1, Math.trunc(maxHops)), 3);

      const blastRows = await db.query<{ node_id: string; hop_distance: number; via_edge_id: string }>(
        `WITH RECURSIVE blast AS (
           SELECT
             o.id AS node_id,
             0 AS hop_distance,
             ARRAY[o.id]::TEXT[] AS visited,
             NULL::TEXT AS via_edge_id
           FROM ea_objects o
           WHERE o.id = $1
           UNION ALL
           SELECT
             CASE WHEN e.source_id = b.node_id THEN e.target_id ELSE e.source_id END AS node_id,
             b.hop_distance + 1 AS hop_distance,
             b.visited || CASE WHEN e.source_id = b.node_id THEN e.target_id ELSE e.source_id END,
             e.id AS via_edge_id
           FROM blast b
           JOIN v_ea_edges e ON e.source_id = b.node_id OR e.target_id = b.node_id
           WHERE b.hop_distance < $2
             AND NOT ((CASE WHEN e.source_id = b.node_id THEN e.target_id ELSE e.source_id END) = ANY(b.visited))
         )
         SELECT node_id, hop_distance, via_edge_id
         FROM blast
         WHERE hop_distance > 0
         ORDER BY hop_distance ASC, node_id ASC`,
        [rootNodeId, hops]
      );

      const minHopById = new Map<string, number>();
      const traversedEdgeIds = new Set<string>();
      for (const row of blastRows.rows) {
        const hopDistance = Number(row.hop_distance);
        if (row.via_edge_id) {
          traversedEdgeIds.add(row.via_edge_id);
        }
        const existing = minHopById.get(row.node_id);
        if (existing === undefined || hopDistance < existing) {
          minHopById.set(row.node_id, hopDistance);
        }
      }

      const loaded = await loadNodesByIds(db, Array.from(minHopById.keys()));
      const impactedNodes = loaded
        .map((rec) => ({
          node: rec.node,
          hopDistance: minHopById.get(rec.node.id) ?? 1
        }))
        .sort((a, b) => a.hopDistance - b.hopDistance || a.node.id.localeCompare(b.node.id, "en"));

      return {
        rootNodeId,
        maxHops: hops,
        impactedNodes,
        traversedEdgeIds: Array.from(traversedEdgeIds).sort((a, b) => a.localeCompare(b, "en"))
      };
    }
  };
}

export type GraphRepo = ReturnType<typeof createGraphRepo>;

export function createSqlGraphStoreAdapter(db: SqlDatabase): GraphStoreAdapter {
  const repo = createGraphRepo(db);
  return {
    getGraph: () => repo.getGraph(),
    upsertNode: async (node) => (await repo.upsertNode(node)).node,
    deleteNode: async (id) => {
      await repo.deleteNode(id);
    },
    upsertEdge: async (edge) => (await repo.upsertEdge(edge)).edge,
    deleteEdge: async (id) => {
      await repo.deleteEdge(id);
    }
  };
}
