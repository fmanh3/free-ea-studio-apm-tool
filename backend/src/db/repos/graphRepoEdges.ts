import {
  type EAEdge,
  type EAObjectType,
  resolveEdgeContract,
  resolveEdgeMove
} from "../../types/coreTypes";
import { OptimisticLockConflictError, type SqlExecutor, toIsoTimestamp } from "../database";
import {
  ENTITY_SPEC_BY_TYPE,
  HIERARCHY_SPEC_BY_TYPE,
  assertNoHierarchyCycleInTx,
  parseTextArray,
  syncCapabilityLevelsInTx
} from "./graphRepoNodes";

export interface VersionedEdgeRecord {
  edge: EAEdge;
  revision: number;
  updatedAt: string;
}

export interface RawEdgeViewRow extends Record<string, unknown> {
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
  revision: number;
  updated_at: unknown;
  origin_table?: string;
}

export const V_EA_EDGES_SELECT = `
  id, source_id, target_id, type, coupling, contract, move,
  creates, reads, updates, via_component_ids, revision, updated_at
`;

export function hydrateEdgeViewRow(row: RawEdgeViewRow): VersionedEdgeRecord {
  const edge: EAEdge = {
    id: row.id,
    sourceId: row.source_id,
    targetId: row.target_id,
    type: row.type
  };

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
  const via = parseTextArray(row.via_component_ids) ?? [];
  if (via.length > 0) {
    edge.viaComponentIds = via;
  }

  return {
    edge,
    revision: Number(row.revision),
    updatedAt: toIsoTimestamp(row.updated_at)
  };
}

const DOMAIN_SCOPED_TABLE_BY_TYPE: Partial<Record<EAObjectType, string>> = {
  Applikation: "applications",
  Service: "services",
  Komponent: "components",
  Integration: "integrations",
  Formaga: "capabilities",
  Process: "processes",
  Team: "teams"
};

const TECHNICAL_TABLE_BY_TYPE: Partial<Record<EAObjectType, string>> = {
  Applikation: "applications",
  Service: "services",
  Komponent: "components",
  Integration: "integrations"
};

const REALISER_TYPES = new Set<EAObjectType>(["Applikation", "Service", "Komponent", "Produkt"]);
const PROCESS_TARGET_TYPES = new Set<EAObjectType>(["Formaga", "Information", "Applikation", "Service", "Integration"]);
const INFO_ACTOR_TYPES = new Set<EAObjectType>(["Applikation", "Service", "Komponent", "Integration"]);
const INFO_ACTOR_EDGES = new Set<EAEdge["type"]>([
  "MASTER_OF",
  "READS",
  "WRITES",
  "ACCESSES",
  "PERSISTS",
  "BACKS_UP",
  "TRANSPORTS"
]);
const PROCESS_EDGES = new Set<EAEdge["type"]>(["SUPPORTS_CAPABILITY", "USES_INFORMATION", "SUPPORTED_BY_TECH"]);
const OBJECT_TO_TEAM_ROLES = new Set<EAEdge["type"]>([
  "OWNED_BY",
  "DEVELOPED_BY",
  "OPERATED_BY",
  "SECURED_BY",
  "INTEGRATED_BY",
  "SUPPORTED_BY"
]);
const TEAM_TO_OBJECT_ROLES = new Set<EAEdge["type"]>(["OWNS", "OPERATES", "DEVELOPS", "SECURES", "SUPPORTS"]);
const TEAM_COL_BY_ROLE: Record<string, string> = {
  OWNED_BY: "owner_team_id",
  DEVELOPED_BY: "developed_by_team_id",
  OPERATED_BY: "operated_by_team_id",
  SECURED_BY: "secured_by_team_id",
  INTEGRATED_BY: "integrated_by_team_id",
  SUPPORTED_BY: "supported_by_team_id"
};

async function dedupeMatchedIds(
  tx: SqlExecutor,
  tableName: string,
  rows: ReadonlyArray<{ id: string }>
): Promise<string | null> {
  if (rows.length === 0) return null;
  if (rows.length > 1) {
    await tx.query(`DELETE FROM ${tableName} WHERE id = ANY($1::text[])`, [rows.slice(1).map((r) => r.id)]);
  }
  return rows[0].id;
}

async function fetchViewEdgeOrThrow(tx: SqlExecutor, id: string): Promise<VersionedEdgeRecord> {
  const res = await tx.query<RawEdgeViewRow>(
    `SELECT ${V_EA_EDGES_SELECT} FROM v_ea_edges WHERE id = $1`,
    [id]
  );
  if (!res.rows[0]) {
    throw new Error(`Kunde inte läsa sparad EA-relation '${id}' från v_ea_edges.`);
  }
  return hydrateEdgeViewRow(res.rows[0]);
}

async function replaceViaComponents(
  tx: SqlExecutor,
  tableName: "architecture_relation_via_components" | "information_handling_via_components",
  fkCol: "relation_id" | "handling_id",
  parentId: string,
  viaIds: readonly string[]
): Promise<void> {
  await tx.query(`DELETE FROM ${tableName} WHERE ${fkCol} = $1`, [parentId]);
  for (let i = 0; i < viaIds.length; i += 1) {
    await tx.query(
      `INSERT INTO ${tableName} (${fkCol}, component_id, sort_order)
       VALUES ($1, $2, $3)
       ON CONFLICT (${fkCol}, component_id) DO UPDATE SET sort_order = EXCLUDED.sort_order`,
      [parentId, viaIds[i], i]
    );
  }
}

export async function upsertValidatedEdgeInTx(
  tx: SqlExecutor,
  edge: EAEdge,
  expectedRevision?: number
): Promise<VersionedEdgeRecord> {
  if (expectedRevision !== undefined) {
    const existing = await tx.query<{ revision: number }>(
      "SELECT revision FROM v_ea_edges WHERE id = $1",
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

  const endRes = await tx.query<{ id: string; object_type: EAObjectType }>(
    "SELECT id, object_type FROM ea_objects WHERE id = ANY($1::text[])",
    [[edge.sourceId, edge.targetId]]
  );
  const typeById = new Map(endRes.rows.map((r) => [r.id, r.object_type]));
  const sourceType = typeById.get(edge.sourceId);
  const targetType = typeById.get(edge.targetId);
  if (!sourceType || !targetType) {
    throw new Error(
      `Ogiltig EA-relation '${edge.id}': källobjekt ('${edge.sourceId}') eller målobjekt ('${edge.targetId}') saknas i ea_objects.`
    );
  }

  const contract = resolveEdgeContract(edge) ?? null;
  const move = resolveEdgeMove(edge) ?? null;
  const coupling = edge.coupling ?? null;
  const creates = edge.creates ?? null;
  const reads = edge.reads ?? null;
  const updates = edge.updates ?? null;
  const viaComponentIds = Array.isArray(edge.viaComponentIds) ? edge.viaComponentIds : [];
  const hasScalarOnlyMeta =
    coupling === null &&
    contract === null &&
    move === null &&
    creates === null &&
    reads === null &&
    updates === null &&
    viaComponentIds.length === 0;

  // 1. Scalar 0..1 projections
  if (edge.type === "BELONGS_TO_DOMAIN" && targetType === "Produktomrade" && hasScalarOnlyMeta) {
    const tbl = DOMAIN_SCOPED_TABLE_BY_TYPE[sourceType];
    if (tbl) {
      await tx.query(`UPDATE ${tbl} SET domain_id = $2, domain_edge_id = $3 WHERE id = $1`, [
        edge.sourceId,
        edge.targetId,
        edge.id
      ]);
      await tx.query("UPDATE ea_objects SET revision = revision + 1, updated_at = NOW() WHERE id = $1", [
        edge.sourceId
      ]);
      return fetchViewEdgeOrThrow(tx, edge.id);
    }
  }

  if (edge.type === "CHILD_OF" && sourceType === targetType) {
    await assertNoHierarchyCycleInTx(tx, sourceType, edge.sourceId, edge.targetId);
  }

  if (edge.type === "CHILD_OF" && sourceType === targetType && hasScalarOnlyMeta) {
    const h = HIERARCHY_SPEC_BY_TYPE[sourceType];
    if (h) {
      await tx.query(`UPDATE ${h.table} SET ${h.col} = $2, parent_edge_id = $3 WHERE id = $1`, [
        edge.sourceId,
        edge.targetId,
        edge.id
      ]);
      if (sourceType === "Formaga") {
        await syncCapabilityLevelsInTx(tx);
      }
      await tx.query("UPDATE ea_objects SET revision = revision + 1, updated_at = NOW() WHERE id = $1", [
        edge.sourceId
      ]);
      return fetchViewEdgeOrThrow(tx, edge.id);
    }
  }

  if (edge.type === "COMMERCIALIZED_AS" && targetType === "Produkt" && hasScalarOnlyMeta) {
    const tbl = TECHNICAL_TABLE_BY_TYPE[sourceType];
    if (tbl) {
      await tx.query(
        `UPDATE ${tbl} SET commercial_product_id = $2, commercial_product_edge_id = $3 WHERE id = $1`,
        [edge.sourceId, edge.targetId, edge.id]
      );
      await tx.query("UPDATE ea_objects SET revision = revision + 1, updated_at = NOW() WHERE id = $1", [
        edge.sourceId
      ]);
      return fetchViewEdgeOrThrow(tx, edge.id);
    }
  }

  if (edge.type === "SUPPLIED_BY" && sourceType === "Produkt" && targetType === "Leverantor" && hasScalarOnlyMeta) {
    await tx.query("UPDATE products SET vendor_id = $2, vendor_edge_id = $3 WHERE id = $1", [
      edge.sourceId,
      edge.targetId,
      edge.id
    ]);
    await tx.query("UPDATE ea_objects SET revision = revision + 1, updated_at = NOW() WHERE id = $1", [
      edge.sourceId
    ]);
    return fetchViewEdgeOrThrow(tx, edge.id);
  }

  // 2. Discrete relation tables
  if (
    edge.type === "REALISES" &&
    REALISER_TYPES.has(sourceType) &&
    targetType === "Formaga" &&
    viaComponentIds.length === 0
  ) {
    const existing = await tx.query<{ id: string }>(
      "SELECT id FROM capability_realisations WHERE id = $1 OR (capability_id = $2 AND realiser_id = $3)",
      [edge.id, edge.targetId, edge.sourceId]
    );
    const keepId = await dedupeMatchedIds(tx, "capability_realisations", existing.rows);
    if (keepId) {
      await tx.query(
        `UPDATE capability_realisations
         SET id = $2, capability_id = $3, realiser_id = $4, realiser_type = $5,
             coupling = $6, contract = $7, move = $8, revision = revision + 1, updated_at = NOW()
         WHERE id = $1`,
        [keepId, edge.id, edge.targetId, edge.sourceId, sourceType, coupling, contract, move]
      );
    } else {
      await tx.query(
        `INSERT INTO capability_realisations (id, capability_id, realiser_id, realiser_type, coupling, contract, move)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [edge.id, edge.targetId, edge.sourceId, sourceType, coupling, contract, move]
      );
    }
    return fetchViewEdgeOrThrow(tx, edge.id);
  }

  if (
    PROCESS_EDGES.has(edge.type) &&
    sourceType === "Process" &&
    PROCESS_TARGET_TYPES.has(targetType) &&
    viaComponentIds.length === 0
  ) {
    const existing = await tx.query<{ id: string }>(
      "SELECT id FROM process_links WHERE id = $1 OR (process_id = $2 AND target_id = $3 AND relation_kind = $4)",
      [edge.id, edge.sourceId, edge.targetId, edge.type]
    );
    const keepId = await dedupeMatchedIds(tx, "process_links", existing.rows);
    if (keepId) {
      await tx.query(
        `UPDATE process_links
         SET id = $2, process_id = $3, target_id = $4, target_type = $5, relation_kind = $6,
             coupling = $7, contract = $8, move = $9, creates = $10, reads = $11, updates = $12,
             revision = revision + 1, updated_at = NOW()
         WHERE id = $1`,
        [
          keepId,
          edge.id,
          edge.sourceId,
          edge.targetId,
          targetType,
          edge.type,
          coupling,
          contract,
          move,
          creates,
          reads,
          updates
        ]
      );
    } else {
      await tx.query(
        `INSERT INTO process_links (
           id, process_id, target_id, target_type, relation_kind, coupling, contract, move, creates, reads, updates
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [edge.id, edge.sourceId, edge.targetId, targetType, edge.type, coupling, contract, move, creates, reads, updates]
      );
    }
    return fetchViewEdgeOrThrow(tx, edge.id);
  }

  const isActorToInfo = INFO_ACTOR_EDGES.has(edge.type) && INFO_ACTOR_TYPES.has(sourceType) && targetType === "Information";
  const isInfoToActor = edge.type === "MASTERED_BY" && sourceType === "Information" && INFO_ACTOR_TYPES.has(targetType);
  if (isActorToInfo || isInfoToActor) {
    const actorId = isActorToInfo ? edge.sourceId : edge.targetId;
    const actorType = isActorToInfo ? sourceType : targetType;
    const infoId = isActorToInfo ? edge.targetId : edge.sourceId;
    const direction = isActorToInfo ? "actor_to_info" : "info_to_actor";

    const existing = await tx.query<{ id: string }>(
      `SELECT id FROM information_handlings
       WHERE id = $1 OR (actor_id = $2 AND information_id = $3 AND relation_type = $4 AND direction = $5)`,
      [edge.id, actorId, infoId, edge.type, direction]
    );
    const keepId = await dedupeMatchedIds(tx, "information_handlings", existing.rows);
    if (keepId) {
      if (keepId !== edge.id) {
        await tx.query("DELETE FROM information_handling_via_components WHERE handling_id = $1", [keepId]);
      }
      await tx.query(
        `UPDATE information_handlings
         SET id = $2, actor_id = $3, actor_type = $4, information_id = $5, relation_type = $6, direction = $7,
             coupling = $8, contract = $9, move = $10, creates = $11, reads = $12, updates = $13,
             revision = revision + 1, updated_at = NOW()
         WHERE id = $1`,
        [
          keepId,
          edge.id,
          actorId,
          actorType,
          infoId,
          edge.type,
          direction,
          coupling,
          contract,
          move,
          creates,
          reads,
          updates
        ]
      );
    } else {
      await tx.query(
        `INSERT INTO information_handlings (
           id, actor_id, actor_type, information_id, relation_type, direction,
           coupling, contract, move, creates, reads, updates
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [edge.id, actorId, actorType, infoId, edge.type, direction, coupling, contract, move, creates, reads, updates]
      );
    }
    await replaceViaComponents(tx, "information_handling_via_components", "handling_id", edge.id, viaComponentIds);
    return fetchViewEdgeOrThrow(tx, edge.id);
  }

  const isObjToTeam = OBJECT_TO_TEAM_ROLES.has(edge.type) && targetType === "Team";
  const isTeamToObj = TEAM_TO_OBJECT_ROLES.has(edge.type) && sourceType === "Team";
  if ((isObjToTeam || isTeamToObj) && viaComponentIds.length === 0) {
    const objectId = isObjToTeam ? edge.sourceId : edge.targetId;
    const objectType = isObjToTeam ? sourceType : targetType;
    const teamId = isObjToTeam ? edge.targetId : edge.sourceId;
    const direction = isObjToTeam ? "object_to_team" : "team_to_object";

    const existing = await tx.query<{ id: string }>(
      `SELECT id FROM object_team_roles
       WHERE id = $1 OR (object_id = $2 AND team_id = $3 AND role = $4 AND direction = $5)`,
      [edge.id, objectId, teamId, edge.type, direction]
    );
    const keepId = await dedupeMatchedIds(tx, "object_team_roles", existing.rows);
    if (keepId) {
      await tx.query(
        `UPDATE object_team_roles
         SET id = $2, object_id = $3, object_type = $4, team_id = $5, role = $6, direction = $7,
             coupling = $8, contract = $9, move = $10, revision = revision + 1, updated_at = NOW()
         WHERE id = $1`,
        [keepId, edge.id, objectId, objectType, teamId, edge.type, direction, coupling, contract, move]
      );
    } else {
      await tx.query(
        `INSERT INTO object_team_roles (
           id, object_id, object_type, team_id, role, direction, coupling, contract, move
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [edge.id, objectId, objectType, teamId, edge.type, direction, coupling, contract, move]
      );
    }

    if (isObjToTeam) {
      const entitySpec = ENTITY_SPEC_BY_TYPE[objectType];
      const matchingCol = entitySpec.teamRoleColumns?.find((tc) => tc.role === edge.type);
      if (matchingCol) {
        await tx.query(
          `UPDATE ${entitySpec.tableName} SET ${matchingCol.col} = COALESCE(${matchingCol.col}, $2) WHERE id = $1`,
          [objectId, teamId]
        );
      }
    }
    return fetchViewEdgeOrThrow(tx, edge.id);
  }

  if (
    (edge.type === "MEMBER_OF" || edge.type === "HOLDS_ROLE") &&
    sourceType === "Person" &&
    targetType === "Team" &&
    viaComponentIds.length === 0
  ) {
    const existing = await tx.query<{ id: string }>(
      "SELECT id FROM team_memberships WHERE id = $1 OR (person_id = $2 AND team_id = $3 AND relation_type = $4)",
      [edge.id, edge.sourceId, edge.targetId, edge.type]
    );
    const keepId = await dedupeMatchedIds(tx, "team_memberships", existing.rows);
    if (keepId) {
      await tx.query(
        `UPDATE team_memberships
         SET id = $2, person_id = $3, team_id = $4, relation_type = $5,
             coupling = $6, contract = $7, move = $8, revision = revision + 1, updated_at = NOW()
         WHERE id = $1`,
        [keepId, edge.id, edge.sourceId, edge.targetId, edge.type, coupling, contract, move]
      );
    } else {
      await tx.query(
        `INSERT INTO team_memberships (id, person_id, team_id, relation_type, coupling, contract, move)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [edge.id, edge.sourceId, edge.targetId, edge.type, coupling, contract, move]
      );
    }
    return fetchViewEdgeOrThrow(tx, edge.id);
  }

  if (edge.type === "SERVICE_VENDOR" && sourceType === "Produkt" && targetType === "Leverantor" && viaComponentIds.length === 0) {
    const existing = await tx.query<{ id: string }>(
      "SELECT id FROM product_service_vendors WHERE id = $1 OR (product_id = $2 AND vendor_id = $3)",
      [edge.id, edge.sourceId, edge.targetId]
    );
    const keepId = await dedupeMatchedIds(tx, "product_service_vendors", existing.rows);
    if (keepId) {
      await tx.query(
        `UPDATE product_service_vendors
         SET id = $2, product_id = $3, vendor_id = $4,
             coupling = $5, contract = $6, move = $7, revision = revision + 1, updated_at = NOW()
         WHERE id = $1`,
        [keepId, edge.id, edge.sourceId, edge.targetId, coupling, contract, move]
      );
    } else {
      await tx.query(
        `INSERT INTO product_service_vendors (id, product_id, vendor_id, coupling, contract, move)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [edge.id, edge.sourceId, edge.targetId, coupling, contract, move]
      );
    }
    return fetchViewEdgeOrThrow(tx, edge.id);
  }

  if (edge.type === "APPLIES_TO" && sourceType === "Avvikelse" && viaComponentIds.length === 0) {
    const existing = await tx.query<{ id: string }>(
      "SELECT id FROM exception_affected_objects WHERE id = $1 OR (exception_id = $2 AND object_id = $3)",
      [edge.id, edge.sourceId, edge.targetId]
    );
    const keepId = await dedupeMatchedIds(tx, "exception_affected_objects", existing.rows);
    if (keepId) {
      await tx.query(
        `UPDATE exception_affected_objects
         SET id = $2, exception_id = $3, object_id = $4, object_type = $5,
             coupling = $6, contract = $7, move = $8, revision = revision + 1, updated_at = NOW()
         WHERE id = $1`,
        [keepId, edge.id, edge.sourceId, edge.targetId, targetType, coupling, contract, move]
      );
    } else {
      await tx.query(
        `INSERT INTO exception_affected_objects (id, exception_id, object_id, object_type, coupling, contract, move)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [edge.id, edge.sourceId, edge.targetId, targetType, coupling, contract, move]
      );
    }
    return fetchViewEdgeOrThrow(tx, edge.id);
  }

  // 3. Fallback: architecture_relations (+ architecture_relation_via_components)
  await tx.query(
    `INSERT INTO architecture_relations (
       id, source_id, source_type, target_id, target_type, relation_type,
       coupling, contract, move, creates, reads, updates, revision, updated_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 1, NOW())
     ON CONFLICT (id) DO UPDATE SET
       source_id = EXCLUDED.source_id,
       source_type = EXCLUDED.source_type,
       target_id = EXCLUDED.target_id,
       target_type = EXCLUDED.target_type,
       relation_type = EXCLUDED.relation_type,
       coupling = EXCLUDED.coupling,
       contract = EXCLUDED.contract,
       move = EXCLUDED.move,
       creates = EXCLUDED.creates,
       reads = EXCLUDED.reads,
       updates = EXCLUDED.updates,
       revision = architecture_relations.revision + 1,
       updated_at = NOW()`,
    [
      edge.id,
      edge.sourceId,
      sourceType,
      edge.targetId,
      targetType,
      edge.type,
      coupling,
      contract,
      move,
      creates,
      reads,
      updates
    ]
  );
  await replaceViaComponents(tx, "architecture_relation_via_components", "relation_id", edge.id, viaComponentIds);
  return fetchViewEdgeOrThrow(tx, edge.id);
}

const SIMPLE_RELATION_TABLES = [
  "architecture_relations",
  "capability_realisations",
  "process_links",
  "information_handlings",
  "team_memberships",
  "product_service_vendors",
  "exception_affected_objects"
] as const;

export async function deleteEdgeInTx(tx: SqlExecutor, id: string): Promise<boolean> {
  for (const tbl of SIMPLE_RELATION_TABLES) {
    const res = await tx.query(`DELETE FROM ${tbl} WHERE id = $1`, [id]);
    if ((res.rowCount ?? 0) > 0) {
      return true;
    }
  }

  const teamDelRes = await tx.query<{
    object_id: string;
    object_type: EAObjectType;
    team_id: string;
    role: string;
    direction: string;
  }>(
    "DELETE FROM object_team_roles WHERE id = $1 RETURNING object_id, object_type, team_id, role, direction",
    [id]
  );
  if (teamDelRes.rows[0]) {
    const row = teamDelRes.rows[0];
    if (row.direction === "object_to_team") {
      const entitySpec = ENTITY_SPEC_BY_TYPE[row.object_type];
      const teamCol = TEAM_COL_BY_ROLE[row.role];
      if (entitySpec && teamCol && entitySpec.teamRoleColumns?.some((t) => t.col === teamCol)) {
        await tx.query(
          `UPDATE ${entitySpec.tableName} SET ${teamCol} = NULL WHERE id = $1 AND ${teamCol} = $2`,
          [row.object_id, row.team_id]
        );
      }
    }
    return true;
  }

  const viewRow = await tx.query<{
    source_id: string;
    target_id: string;
    origin_table: string;
  }>("SELECT source_id, target_id, origin_table FROM v_ea_edges WHERE id = $1", [id]);
  const hit = viewRow.rows[0];
  if (!hit) {
    return false;
  }

  const baseRes = await tx.query<{ object_type: EAObjectType }>(
    "SELECT object_type FROM ea_objects WHERE id = $1",
    [hit.source_id]
  );
  const srcType = baseRes.rows[0]?.object_type;
  if (!srcType) return false;

  if (hit.origin_table === "scalar_domain") {
    const tbl = DOMAIN_SCOPED_TABLE_BY_TYPE[srcType];
    if (tbl) {
      await tx.query(`UPDATE ${tbl} SET domain_id = NULL, domain_edge_id = NULL WHERE id = $1 AND domain_id = $2`, [
        hit.source_id,
        hit.target_id
      ]);
    }
  } else if (hit.origin_table === "scalar_parent") {
    const h = HIERARCHY_SPEC_BY_TYPE[srcType];
    if (h) {
      await tx.query(`UPDATE ${h.table} SET ${h.col} = NULL, parent_edge_id = NULL WHERE id = $1 AND ${h.col} = $2`, [
        hit.source_id,
        hit.target_id
      ]);
      if (srcType === "Formaga") {
        await tx.query("UPDATE capabilities SET level = 1 WHERE id = $1 AND parent_id IS NULL", [hit.source_id]);
        await syncCapabilityLevelsInTx(tx);
      }
    }
  } else if (hit.origin_table === "scalar_commercial") {
    const tbl = TECHNICAL_TABLE_BY_TYPE[srcType];
    if (tbl) {
      await tx.query(
        `UPDATE ${tbl} SET commercial_product_id = NULL, commercial_product_edge_id = NULL WHERE id = $1 AND commercial_product_id = $2`,
        [hit.source_id, hit.target_id]
      );
    }
  } else if (hit.origin_table === "scalar_vendor" && srcType === "Produkt") {
    await tx.query("UPDATE products SET vendor_id = NULL, vendor_edge_id = NULL WHERE id = $1 AND vendor_id = $2", [
      hit.source_id,
      hit.target_id
    ]);
  } else {
    return false;
  }

  await tx.query("UPDATE ea_objects SET revision = revision + 1, updated_at = NOW() WHERE id = $1", [hit.source_id]);
  return true;
}
