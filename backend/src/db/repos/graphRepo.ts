import {
  type EAEdge,
  type EANode,
  type EAObjectType,
  type GraphStoreAdapter,
  type TechnicalRelationReviewDto,
  resolveEdgeContract,
  resolveEdgeMove,
  validateEAEdgePayload,
  validateEANodePayload
} from "../../types/coreTypes";
import {
  OptimisticLockConflictError,
  type SqlDatabase,
  type SqlExecutor,
  parseJsonColumn,
  toIsoTimestamp
} from "../database";

export interface VersionedNodeRecord {
  node: EANode;
  revision: number;
  updatedAt: string;
}

export interface VersionedEdgeRecord {
  edge: EAEdge;
  revision: number;
  updatedAt: string;
}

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

const CORE_NODE_KEYS = new Set(["id", "type", "name", "description"]);
const CORE_EDGE_KEYS = new Set([
  "id",
  "sourceId",
  "targetId",
  "type",
  "coupling",
  "contract",
  "kontrakt",
  "move",
  "drag",
  "creates",
  "reads",
  "updates",
  "viaComponentIds"
]);

function extractPropsFromRecord(record: Record<string, unknown>, excludedKeys: Set<string>): Record<string, unknown> {
  const entries: Array<[string, unknown]> = [];
  for (const [key, value] of Object.entries(record)) {
    if (!excludedKeys.has(key) && value !== undefined) {
      entries.push([key, value]);
    }
  }
  return Object.fromEntries(entries);
}

interface RawNodeRow extends Record<string, unknown> {
  id: string;
  type: EAObjectType;
  name: string;
  description: string;
  props: unknown;
  revision: number;
  updated_at: unknown;
}

function hydrateNodeRow(row: RawNodeRow): VersionedNodeRecord {
  const props = parseJsonColumn<Record<string, unknown>>(row.props, {});
  const node: EANode = {
    ...props,
    id: row.id,
    type: row.type,
    name: row.name,
    description: row.description
  } as EANode;
  return {
    node,
    revision: Number(row.revision),
    updatedAt: toIsoTimestamp(row.updated_at)
  };
}

interface RawEdgeRow extends Record<string, unknown> {
  id: string;
  source_id: string;
  target_id: string;
  type: EAEdge["type"];
  coupling: number | null;
  contract: string | null;
  move: string | null;
  creates: boolean | null;
  reads: boolean | null;
  updates: boolean | null;
  via_component_ids: unknown;
  props: unknown;
  revision: number;
  updated_at: unknown;
}

function hydrateEdgeRow(row: RawEdgeRow): VersionedEdgeRecord {
  const props = parseJsonColumn<Record<string, unknown>>(row.props, {});
  const viaComponentIds = parseJsonColumn<string[]>(row.via_component_ids, []);

  const edge: EAEdge = {
    ...props,
    id: row.id,
    sourceId: row.source_id,
    targetId: row.target_id,
    type: row.type
  } as EAEdge;

  if (row.coupling !== null && row.coupling !== undefined) {
    edge.coupling = Number(row.coupling);
  }
  if (row.contract !== null && row.contract !== undefined) {
    edge.contract = row.contract;
    edge.kontrakt = row.contract;
  }
  if (row.move !== null && row.move !== undefined) {
    edge.move = row.move;
    edge.drag = row.move;
  }
  if (row.creates !== null && row.creates !== undefined) {
    edge.creates = Boolean(row.creates);
  }
  if (row.reads !== null && row.reads !== undefined) {
    edge.reads = Boolean(row.reads);
  }
  if (row.updates !== null && row.updates !== undefined) {
    edge.updates = Boolean(row.updates);
  }
  if (viaComponentIds.length > 0) {
    edge.viaComponentIds = viaComponentIds;
  }

  return {
    edge,
    revision: Number(row.revision),
    updatedAt: toIsoTimestamp(row.updated_at)
  };
}

async function upsertNodeWithExecutor(
  tx: SqlExecutor,
  inputNode: EANode,
  expectedRevision?: number
): Promise<VersionedNodeRecord> {
  const validation = validateEANodePayload(inputNode);
  if (!validation.valid) {
    throw new Error(`Ogiltig EA-nod: ${validation.errors.join("; ")}`);
  }
  const node = validation.value;

  if (expectedRevision !== undefined) {
    const existing = await tx.query<{ revision: number }>(
      "SELECT revision FROM ea_nodes WHERE id = $1",
      [node.id]
    );
    const actualRevision = existing.rows[0]?.revision ?? null;
    if (actualRevision === null && expectedRevision !== 0) {
      throw new OptimisticLockConflictError("ea_node", node.id, expectedRevision, null);
    }
    if (actualRevision !== null && Number(actualRevision) !== expectedRevision) {
      throw new OptimisticLockConflictError("ea_node", node.id, expectedRevision, Number(actualRevision));
    }
  }

  const props = extractPropsFromRecord(node as unknown as Record<string, unknown>, CORE_NODE_KEYS);
  const result = await tx.query<RawNodeRow>(
    `INSERT INTO ea_nodes (id, type, name, description, props, revision, updated_at)
     VALUES ($1, $2, $3, $4, $5::jsonb, 1, NOW())
     ON CONFLICT (id) DO UPDATE SET
       type = EXCLUDED.type,
       name = EXCLUDED.name,
       description = EXCLUDED.description,
       props = EXCLUDED.props,
       revision = ea_nodes.revision + 1,
       updated_at = NOW()
     RETURNING id, type, name, description, props, revision, updated_at`,
    [node.id, node.type, node.name, node.description ?? "", JSON.stringify(props)]
  );
  return hydrateNodeRow(result.rows[0]);
}

async function upsertEdgeWithExecutor(
  tx: SqlExecutor,
  inputEdge: EAEdge,
  expectedRevision?: number
): Promise<VersionedEdgeRecord> {
  const validation = validateEAEdgePayload(inputEdge);
  if (!validation.valid) {
    throw new Error(`Ogiltig EA-relation: ${validation.errors.join("; ")}`);
  }
  const edge = validation.value;

  if (expectedRevision !== undefined) {
    const existing = await tx.query<{ revision: number }>(
      "SELECT revision FROM ea_edges WHERE id = $1",
      [edge.id]
    );
    const actualRevision = existing.rows[0]?.revision ?? null;
    if (actualRevision === null && expectedRevision !== 0) {
      throw new OptimisticLockConflictError("ea_edge", edge.id, expectedRevision, null);
    }
    if (actualRevision !== null && Number(actualRevision) !== expectedRevision) {
      throw new OptimisticLockConflictError("ea_edge", edge.id, expectedRevision, Number(actualRevision));
    }
  }

  const contract = resolveEdgeContract(edge) ?? null;
  const move = resolveEdgeMove(edge) ?? null;
  const viaComponentIds = Array.isArray(edge.viaComponentIds) ? edge.viaComponentIds : [];
  const props = extractPropsFromRecord(edge as unknown as Record<string, unknown>, CORE_EDGE_KEYS);

  const result = await tx.query<RawEdgeRow>(
    `INSERT INTO ea_edges (
       id, source_id, target_id, type, coupling, contract, move,
       creates, reads, updates, via_component_ids, props, revision, updated_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::jsonb, 1, NOW())
     ON CONFLICT (id) DO UPDATE SET
       source_id = EXCLUDED.source_id,
       target_id = EXCLUDED.target_id,
       type = EXCLUDED.type,
       coupling = EXCLUDED.coupling,
       contract = EXCLUDED.contract,
       move = EXCLUDED.move,
       creates = EXCLUDED.creates,
       reads = EXCLUDED.reads,
       updates = EXCLUDED.updates,
       via_component_ids = EXCLUDED.via_component_ids,
       props = EXCLUDED.props,
       revision = ea_edges.revision + 1,
       updated_at = NOW()
     RETURNING id, source_id, target_id, type, coupling, contract, move,
               creates, reads, updates, via_component_ids, props, revision, updated_at`,
    [
      edge.id,
      edge.sourceId,
      edge.targetId,
      edge.type,
      edge.coupling ?? null,
      contract,
      move,
      edge.creates ?? null,
      edge.reads ?? null,
      edge.updates ?? null,
      JSON.stringify(viaComponentIds),
      JSON.stringify(props)
    ]
  );
  return hydrateEdgeRow(result.rows[0]);
}

export function createGraphRepo(db: SqlDatabase) {
  return {
    async listNodes(filter?: { type?: EAObjectType }): Promise<VersionedNodeRecord[]> {
      const result = filter?.type
        ? await db.query<RawNodeRow>(
            "SELECT id, type, name, description, props, revision, updated_at FROM ea_nodes WHERE type = $1 ORDER BY id ASC",
            [filter.type]
          )
        : await db.query<RawNodeRow>(
            "SELECT id, type, name, description, props, revision, updated_at FROM ea_nodes ORDER BY id ASC"
          );
      return result.rows.map(hydrateNodeRow);
    },

    async getNodeById(id: string): Promise<VersionedNodeRecord | null> {
      const result = await db.query<RawNodeRow>(
        "SELECT id, type, name, description, props, revision, updated_at FROM ea_nodes WHERE id = $1",
        [id]
      );
      return result.rows[0] ? hydrateNodeRow(result.rows[0]) : null;
    },

    async upsertNode(node: EANode, options?: { expectedRevision?: number }): Promise<VersionedNodeRecord> {
      return db.withTransaction((tx) => upsertNodeWithExecutor(tx, node, options?.expectedRevision));
    },

    async upsertNodesBatch(nodes: EANode[]): Promise<VersionedNodeRecord[]> {
      return db.withTransaction(async (tx) => {
        const saved: VersionedNodeRecord[] = [];
        for (const node of nodes) {
          saved.push(await upsertNodeWithExecutor(tx, node));
        }
        return saved;
      });
    },

    async deleteNode(id: string): Promise<boolean> {
      const result = await db.query("DELETE FROM ea_nodes WHERE id = $1", [id]);
      return (result.rowCount ?? 0) > 0;
    },

    async listEdges(filter?: { type?: EAEdge["type"]; nodeId?: string }): Promise<VersionedEdgeRecord[]> {
      if (filter?.type && filter?.nodeId) {
        const result = await db.query<RawEdgeRow>(
          `SELECT id, source_id, target_id, type, coupling, contract, move,
                  creates, reads, updates, via_component_ids, props, revision, updated_at
           FROM ea_edges
           WHERE type = $1 AND (source_id = $2 OR target_id = $2)
           ORDER BY id ASC`,
          [filter.type, filter.nodeId]
        );
        return result.rows.map(hydrateEdgeRow);
      }
      if (filter?.type) {
        const result = await db.query<RawEdgeRow>(
          `SELECT id, source_id, target_id, type, coupling, contract, move,
                  creates, reads, updates, via_component_ids, props, revision, updated_at
           FROM ea_edges WHERE type = $1 ORDER BY id ASC`,
          [filter.type]
        );
        return result.rows.map(hydrateEdgeRow);
      }
      if (filter?.nodeId) {
        const result = await db.query<RawEdgeRow>(
          `SELECT id, source_id, target_id, type, coupling, contract, move,
                  creates, reads, updates, via_component_ids, props, revision, updated_at
           FROM ea_edges WHERE source_id = $1 OR target_id = $1 ORDER BY id ASC`,
          [filter.nodeId]
        );
        return result.rows.map(hydrateEdgeRow);
      }
      const result = await db.query<RawEdgeRow>(
        `SELECT id, source_id, target_id, type, coupling, contract, move,
                creates, reads, updates, via_component_ids, props, revision, updated_at
         FROM ea_edges ORDER BY id ASC`
      );
      return result.rows.map(hydrateEdgeRow);
    },

    async getEdgeById(id: string): Promise<VersionedEdgeRecord | null> {
      const result = await db.query<RawEdgeRow>(
        `SELECT id, source_id, target_id, type, coupling, contract, move,
                creates, reads, updates, via_component_ids, props, revision, updated_at
         FROM ea_edges WHERE id = $1`,
        [id]
      );
      return result.rows[0] ? hydrateEdgeRow(result.rows[0]) : null;
    },

    async upsertEdge(edge: EAEdge, options?: { expectedRevision?: number }): Promise<VersionedEdgeRecord> {
      return db.withTransaction((tx) => upsertEdgeWithExecutor(tx, edge, options?.expectedRevision));
    },

    async upsertEdgesBatch(edges: EAEdge[]): Promise<VersionedEdgeRecord[]> {
      return db.withTransaction(async (tx) => {
        const saved: VersionedEdgeRecord[] = [];
        for (const edge of edges) {
          saved.push(await upsertEdgeWithExecutor(tx, edge));
        }
        return saved;
      });
    },

    async deleteEdge(id: string): Promise<boolean> {
      const result = await db.query("DELETE FROM ea_edges WHERE id = $1", [id]);
      return (result.rowCount ?? 0) > 0;
    },

    async replaceFullGraph(graph: { nodes: EANode[]; edges: EAEdge[] }): Promise<{ nodes: EANode[]; edges: EAEdge[] }> {
      return db.withTransaction(async (tx) => {
        await tx.exec("DELETE FROM ea_edges; DELETE FROM ea_nodes;");
        const savedNodes: EANode[] = [];
        const savedEdges: EAEdge[] = [];
        for (const node of graph.nodes) {
          const rec = await upsertNodeWithExecutor(tx, node);
          savedNodes.push(rec.node);
        }
        for (const edge of graph.edges) {
          const rec = await upsertEdgeWithExecutor(tx, edge);
          savedEdges.push(rec.edge);
        }
        return { nodes: savedNodes, edges: savedEdges };
      });
    },

    async getGraph(): Promise<{ nodes: EANode[]; edges: EAEdge[] }> {
      const [nodeRows, edgeRows] = await Promise.all([
        this.listNodes(),
        this.listEdges()
      ]);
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
     * upward through Formaga hierarchy (L3 -> L2 -> L1).
     */
    async queryCapabilityRealisationRollup(): Promise<CapabilityRollupRow[]> {
      const result = await db.query<{
        capability_id: string;
        capability_name: string;
        level: number;
        direct_realising_ids: unknown;
        rolled_up_realising_ids: unknown;
      }>(`
        WITH RECURSIVE cap_parent_links AS (
          SELECT n.id AS child_id, p.id AS parent_id
          FROM ea_nodes n
          JOIN ea_nodes p ON p.id = (n.props->>'parentId') AND p.type = 'Formaga'
          WHERE n.type = 'Formaga' AND NULLIF(n.props->>'parentId', '') IS NOT NULL
          UNION
          SELECT e.source_id AS child_id, e.target_id AS parent_id
          FROM ea_edges e
          JOIN ea_nodes c ON c.id = e.source_id AND c.type = 'Formaga'
          JOIN ea_nodes p ON p.id = e.target_id AND p.type = 'Formaga'
          WHERE e.type = 'CHILD_OF'
          UNION
          SELECT e.target_id AS child_id, e.source_id AS parent_id
          FROM ea_edges e
          JOIN ea_nodes p ON p.id = e.source_id AND p.type = 'Formaga'
          JOIN ea_nodes c ON c.id = e.target_id AND c.type = 'Formaga'
          WHERE e.type = 'PARENT_OF'
        ),
        cap_ancestors AS (
          SELECT n.id AS descendant_id, n.id AS ancestor_id, ARRAY[n.id]::TEXT[] AS visited
          FROM ea_nodes n
          WHERE n.type = 'Formaga'
          UNION ALL
          SELECT ca.descendant_id, l.parent_id AS ancestor_id, ca.visited || l.parent_id
          FROM cap_ancestors ca
          JOIN cap_parent_links l ON l.child_id = ca.ancestor_id
          WHERE NOT (l.parent_id = ANY(ca.visited))
        ),
        direct_realisations AS (
          SELECT e.target_id AS capability_id, e.source_id AS realiser_id
          FROM ea_edges e
          JOIN ea_nodes src ON src.id = e.source_id AND src.type IN ('Applikation', 'Service', 'Komponent', 'Produkt')
          JOIN ea_nodes dst ON dst.id = e.target_id AND dst.type = 'Formaga'
          WHERE e.type = 'REALISES'
        )
        SELECT
          cap.id AS capability_id,
          cap.name AS capability_name,
          COALESCE((cap.props->>'level')::INTEGER, 1) AS level,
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
        FROM ea_nodes cap
        WHERE cap.type = 'Formaga'
        ORDER BY COALESCE((cap.props->>'level')::INTEGER, 1) ASC, cap.id ASC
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
     * WITH RECURSIVE undirected 1-3 hop blast radius traversal with cycle prevention.
     */
    async queryBlastRadius(rootNodeId: string, maxHops = 3): Promise<BlastRadiusResult> {
      const hops = Math.min(Math.max(1, Math.trunc(maxHops)), 3);

      const result = await db.query<RawNodeRow & { hop_distance: number; via_edge_id: string }>(
        `WITH RECURSIVE blast AS (
           SELECT
             n.id AS node_id,
             0 AS hop_distance,
             ARRAY[n.id]::TEXT[] AS visited,
             NULL::TEXT AS via_edge_id
           FROM ea_nodes n
           WHERE n.id = $1
           UNION ALL
           SELECT
             CASE WHEN e.source_id = b.node_id THEN e.target_id ELSE e.source_id END AS node_id,
             b.hop_distance + 1 AS hop_distance,
             b.visited || CASE WHEN e.source_id = b.node_id THEN e.target_id ELSE e.source_id END,
             e.id AS via_edge_id
           FROM blast b
           JOIN ea_edges e ON e.source_id = b.node_id OR e.target_id = b.node_id
           WHERE b.hop_distance < $2
             AND NOT ((CASE WHEN e.source_id = b.node_id THEN e.target_id ELSE e.source_id END) = ANY(b.visited))
         )
         SELECT
           n.id, n.type, n.name, n.description, n.props, n.revision, n.updated_at,
           b.hop_distance,
           b.via_edge_id
         FROM blast b
         JOIN ea_nodes n ON n.id = b.node_id
         WHERE b.hop_distance > 0
         ORDER BY b.hop_distance ASC, n.id ASC`,
        [rootNodeId, hops]
      );

      const nodeById = new Map<string, { node: EANode; hopDistance: number }>();
      const traversedEdgeIds = new Set<string>();

      for (const row of result.rows) {
        const hopDistance = Number(row.hop_distance);
        if (row.via_edge_id) {
          traversedEdgeIds.add(row.via_edge_id);
        }
        const existing = nodeById.get(row.id);
        if (!existing || hopDistance < existing.hopDistance) {
          nodeById.set(row.id, {
            node: hydrateNodeRow(row).node,
            hopDistance
          });
        }
      }

      return {
        rootNodeId,
        maxHops: hops,
        impactedNodes: Array.from(nodeById.values()),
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
