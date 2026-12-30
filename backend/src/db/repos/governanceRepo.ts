import type {
  EAObjectType,
  QualityExceptionDto,
  QualityExceptionScope
} from "../../types/coreTypes";
import type { FieldProposalRecord, StructuralProposalRecord } from "../../services/proposalsEngine";
import type { QualitySealStatus } from "../../services/sealEngine";
import {
  OptimisticLockConflictError,
  type SqlDatabase,
  parseJsonColumn,
  toIsoTimestamp
} from "../database";

export type StoredProposal =
  | {
      category: "field";
      revision: number;
      record: FieldProposalRecord;
    }
  | {
      category: "structural";
      revision: number;
      record: StructuralProposalRecord;
    };

export interface AuditEventInput {
  id: string;
  eventType: string;
  entityType: string;
  entityId: string;
  actorName: string;
  actorEmail?: string;
  authMethod?: string;
  source: string;
  payload?: Record<string, unknown>;
}

export interface AuditEventRecord extends AuditEventInput {
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface QualitySealRecord {
  nodeId: string;
  status: QualitySealStatus;
  confirmedBy?: string;
  confirmedByEmail?: string;
  confirmedAt?: string;
  needsReview: boolean;
  needsReviewReason?: string;
  flaggedBy?: string;
  flaggedAt?: string;
  updatedAt: string;
}

interface RawProposalRow extends Record<string, unknown> {
  id: string;
  proposal_category: "field" | "structural";
  status: "pending" | "accepted" | "rejected";
  payload: unknown;
  reviewed_by: string | null;
  reviewed_by_email: string | null;
  reviewed_at: unknown;
  review_comment: string | null;
  revision: number;
}

function hydrateProposalRow(row: RawProposalRow): StoredProposal {
  const payload = parseJsonColumn<Record<string, unknown>>(row.payload, {});
  const merged: Record<string, unknown> = {
    ...payload,
    id: row.id,
    status: row.status
  };
  if (row.reviewed_by !== null) merged.reviewedBy = row.reviewed_by;
  if (row.reviewed_by_email !== null) merged.reviewedByEmail = row.reviewed_by_email;
  if (row.reviewed_at !== null) merged.reviewedAt = toIsoTimestamp(row.reviewed_at);
  if (row.review_comment !== null) merged.reviewComment = row.review_comment;

  if (row.proposal_category === "field") {
    return {
      category: "field",
      revision: Number(row.revision),
      record: merged as unknown as FieldProposalRecord
    };
  }
  return {
    category: "structural",
    revision: Number(row.revision),
    record: merged as unknown as StructuralProposalRecord
  };
}

interface RawAuditRow extends Record<string, unknown> {
  id: string;
  event_type: string;
  entity_type: string;
  entity_id: string;
  actor_name: string;
  actor_email: string | null;
  auth_method: string | null;
  source: string;
  payload: unknown;
  created_at: unknown;
}

function hydrateAuditRow(row: RawAuditRow): AuditEventRecord {
  const rec: AuditEventRecord = {
    id: row.id,
    eventType: row.event_type,
    entityType: row.entity_type,
    entityId: row.entity_id,
    actorName: row.actor_name,
    source: row.source,
    payload: parseJsonColumn<Record<string, unknown>>(row.payload, {}),
    createdAt: toIsoTimestamp(row.created_at)
  };
  if (row.actor_email !== null) rec.actorEmail = row.actor_email;
  if (row.auth_method !== null) rec.authMethod = row.auth_method;
  return rec;
}

interface RawQualitySealRow extends Record<string, unknown> {
  node_id: string;
  status: QualitySealStatus;
  confirmed_by: string | null;
  confirmed_by_email: string | null;
  confirmed_at: unknown;
  needs_review: boolean;
  needs_review_reason: string | null;
  flagged_by: string | null;
  flagged_at: unknown;
  updated_at: unknown;
}

function hydrateQualitySealRow(row: RawQualitySealRow): QualitySealRecord {
  const rec: QualitySealRecord = {
    nodeId: row.node_id,
    status: row.status,
    needsReview: Boolean(row.needs_review),
    updatedAt: toIsoTimestamp(row.updated_at)
  };
  if (row.confirmed_by !== null) rec.confirmedBy = row.confirmed_by;
  if (row.confirmed_by_email !== null) rec.confirmedByEmail = row.confirmed_by_email;
  if (row.confirmed_at !== null) rec.confirmedAt = toIsoTimestamp(row.confirmed_at);
  if (row.needs_review_reason !== null) rec.needsReviewReason = row.needs_review_reason;
  if (row.flagged_by !== null) rec.flaggedBy = row.flagged_by;
  if (row.flagged_at !== null) rec.flaggedAt = toIsoTimestamp(row.flagged_at);
  return rec;
}

interface RawQualityExceptionRow extends Record<string, unknown> {
  id: string;
  object_id: string;
  object_type: EAObjectType;
  exception_scope: QualityExceptionScope;
  reason: string;
  registered_by: string;
  registered_at: unknown;
  review_by: string | null;
}

function hydrateQualityExceptionRow(row: RawQualityExceptionRow): QualityExceptionDto {
  return {
    id: row.id,
    objectId: row.object_id,
    objectType: row.object_type,
    exceptionScope: row.exception_scope,
    reason: row.reason,
    registeredBy: row.registered_by,
    registeredAt: toIsoTimestamp(row.registered_at),
    reviewBy: row.review_by ?? null
  };
}

export function createGovernanceRepo(db: SqlDatabase) {
  return {
    async listProposals(filter?: {
      category?: "field" | "structural";
      status?: "pending" | "accepted" | "rejected";
    }): Promise<StoredProposal[]> {
      if (filter?.category && filter?.status) {
        const result = await db.query<RawProposalRow>(
          `SELECT id, proposal_category, status, payload, reviewed_by, reviewed_by_email,
                  reviewed_at, review_comment, revision
           FROM proposals
           WHERE proposal_category = $1 AND status = $2
           ORDER BY created_at DESC, id ASC`,
          [filter.category, filter.status]
        );
        return result.rows.map(hydrateProposalRow);
      }
      if (filter?.category) {
        const result = await db.query<RawProposalRow>(
          `SELECT id, proposal_category, status, payload, reviewed_by, reviewed_by_email,
                  reviewed_at, review_comment, revision
           FROM proposals
           WHERE proposal_category = $1
           ORDER BY created_at DESC, id ASC`,
          [filter.category]
        );
        return result.rows.map(hydrateProposalRow);
      }
      if (filter?.status) {
        const result = await db.query<RawProposalRow>(
          `SELECT id, proposal_category, status, payload, reviewed_by, reviewed_by_email,
                  reviewed_at, review_comment, revision
           FROM proposals
           WHERE status = $1
           ORDER BY created_at DESC, id ASC`,
          [filter.status]
        );
        return result.rows.map(hydrateProposalRow);
      }
      const result = await db.query<RawProposalRow>(
        `SELECT id, proposal_category, status, payload, reviewed_by, reviewed_by_email,
                reviewed_at, review_comment, revision
         FROM proposals
         ORDER BY created_at DESC, id ASC`
      );
      return result.rows.map(hydrateProposalRow);
    },

    async getProposalById(id: string): Promise<StoredProposal | null> {
      const result = await db.query<RawProposalRow>(
        `SELECT id, proposal_category, status, payload, reviewed_by, reviewed_by_email,
                reviewed_at, review_comment, revision
         FROM proposals WHERE id = $1`,
        [id]
      );
      return result.rows[0] ? hydrateProposalRow(result.rows[0]) : null;
    },

    async upsertFieldProposal(
      proposal: FieldProposalRecord,
      options?: { expectedRevision?: number }
    ): Promise<StoredProposal> {
      return db.withTransaction(async (tx) => {
        if (options?.expectedRevision !== undefined) {
          const existing = await tx.query<{ revision: number }>(
            "SELECT revision FROM proposals WHERE id = $1",
            [proposal.id]
          );
          const actual = existing.rows[0]?.revision ?? null;
          if (actual === null && options.expectedRevision !== 0) {
            throw new OptimisticLockConflictError("proposal", proposal.id, options.expectedRevision, null);
          }
          if (actual !== null && Number(actual) !== options.expectedRevision) {
            throw new OptimisticLockConflictError(
              "proposal",
              proposal.id,
              options.expectedRevision,
              Number(actual)
            );
          }
        }

        const result = await tx.query<RawProposalRow>(
          `INSERT INTO proposals (
             id, proposal_category, proposal_kind, batch_id, dedup_key, status,
             agent_source, confidence, payload, reviewed_by, reviewed_by_email,
             reviewed_at, review_comment, revision, updated_at
           )
           VALUES ($1, 'field', NULL, NULL, NULL, $2, $3, $4, $5::jsonb, $6, $7, $8::timestamptz, $9, 1, NOW())
           ON CONFLICT (id) DO UPDATE SET
             status = EXCLUDED.status,
             agent_source = EXCLUDED.agent_source,
             confidence = EXCLUDED.confidence,
             payload = EXCLUDED.payload,
             reviewed_by = EXCLUDED.reviewed_by,
             reviewed_by_email = EXCLUDED.reviewed_by_email,
             reviewed_at = EXCLUDED.reviewed_at,
             review_comment = EXCLUDED.review_comment,
             revision = proposals.revision + 1,
             updated_at = NOW()
           RETURNING id, proposal_category, status, payload, reviewed_by, reviewed_by_email,
                     reviewed_at, review_comment, revision`,
          [
            proposal.id,
            proposal.status,
            proposal.agentSource,
            proposal.confidence,
            JSON.stringify(proposal),
            proposal.reviewedBy ?? null,
            proposal.reviewedByEmail ?? null,
            proposal.reviewedAt ?? null,
            proposal.reviewComment ?? null
          ]
        );
        return hydrateProposalRow(result.rows[0]);
      });
    },

    async upsertStructuralProposal(
      proposal: StructuralProposalRecord,
      options?: { expectedRevision?: number }
    ): Promise<StoredProposal> {
      return db.withTransaction(async (tx) => {
        if (options?.expectedRevision !== undefined) {
          const existing = await tx.query<{ revision: number }>(
            "SELECT revision FROM proposals WHERE id = $1",
            [proposal.id]
          );
          const actual = existing.rows[0]?.revision ?? null;
          if (actual === null && options.expectedRevision !== 0) {
            throw new OptimisticLockConflictError("proposal", proposal.id, options.expectedRevision, null);
          }
          if (actual !== null && Number(actual) !== options.expectedRevision) {
            throw new OptimisticLockConflictError(
              "proposal",
              proposal.id,
              options.expectedRevision,
              Number(actual)
            );
          }
        }

        const result = await tx.query<RawProposalRow>(
          `INSERT INTO proposals (
             id, proposal_category, proposal_kind, batch_id, dedup_key, status,
             agent_source, confidence, payload, reviewed_by, reviewed_by_email,
             reviewed_at, review_comment, revision, updated_at
           )
           VALUES ($1, 'structural', $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11::timestamptz, $12, 1, NOW())
           ON CONFLICT (id) DO UPDATE SET
             proposal_kind = EXCLUDED.proposal_kind,
             batch_id = EXCLUDED.batch_id,
             dedup_key = EXCLUDED.dedup_key,
             status = EXCLUDED.status,
             agent_source = EXCLUDED.agent_source,
             confidence = EXCLUDED.confidence,
             payload = EXCLUDED.payload,
             reviewed_by = EXCLUDED.reviewed_by,
             reviewed_by_email = EXCLUDED.reviewed_by_email,
             reviewed_at = EXCLUDED.reviewed_at,
             review_comment = EXCLUDED.review_comment,
             revision = proposals.revision + 1,
             updated_at = NOW()
           RETURNING id, proposal_category, status, payload, reviewed_by, reviewed_by_email,
                     reviewed_at, review_comment, revision`,
          [
            proposal.id,
            proposal.proposalKind,
            proposal.batchId,
            proposal.dedupKey,
            proposal.status,
            proposal.agentSource,
            proposal.confidence,
            JSON.stringify(proposal),
            proposal.reviewedBy ?? null,
            proposal.reviewedByEmail ?? null,
            proposal.reviewedAt ?? null,
            proposal.reviewComment ?? null
          ]
        );
        return hydrateProposalRow(result.rows[0]);
      });
    },

    async decideProposal(params: {
      id: string;
      decision: "accepted" | "rejected";
      reviewedBy: string;
      reviewedByEmail?: string;
      comment?: string;
      expectedRevision?: number;
    }): Promise<StoredProposal | null> {
      return db.withTransaction(async (tx) => {
        const existing = await tx.query<RawProposalRow>(
          `SELECT id, proposal_category, status, payload, reviewed_by, reviewed_by_email,
                  reviewed_at, review_comment, revision
           FROM proposals WHERE id = $1`,
          [params.id]
        );
        const current = existing.rows[0];
        if (!current) {
          return null;
        }
        if (
          params.expectedRevision !== undefined &&
          Number(current.revision) !== params.expectedRevision
        ) {
          throw new OptimisticLockConflictError(
            "proposal",
            params.id,
            params.expectedRevision,
            Number(current.revision)
          );
        }

        const updatedAtIso = new Date().toISOString();
        const payload = parseJsonColumn<Record<string, unknown>>(current.payload, {});
        const nextPayload = {
          ...payload,
          status: params.decision,
          reviewedBy: params.reviewedBy,
          reviewedByEmail: params.reviewedByEmail,
          reviewedAt: updatedAtIso,
          reviewComment: params.comment
        };

        const updated = await tx.query<RawProposalRow>(
          `UPDATE proposals
           SET status = $2,
               reviewed_by = $3,
               reviewed_by_email = $4,
               reviewed_at = $5::timestamptz,
               review_comment = $6,
               payload = $7::jsonb,
               revision = revision + 1,
               updated_at = NOW()
           WHERE id = $1
           RETURNING id, proposal_category, status, payload, reviewed_by, reviewed_by_email,
                     reviewed_at, review_comment, revision`,
          [
            params.id,
            params.decision,
            params.reviewedBy,
            params.reviewedByEmail ?? null,
            updatedAtIso,
            params.comment ?? null,
            JSON.stringify(nextPayload)
          ]
        );
        return hydrateProposalRow(updated.rows[0]);
      });
    },

    async ignoreDedupKey(dedupKey: string, ignoredBy?: string, reason?: string): Promise<void> {
      await db.query(
        `INSERT INTO ignored_dedup_keys (dedup_key, ignored_by, reason)
         VALUES ($1, $2, $3)
         ON CONFLICT (dedup_key) DO UPDATE SET
           ignored_by = EXCLUDED.ignored_by,
           reason = EXCLUDED.reason`,
        [dedupKey, ignoredBy ?? null, reason ?? null]
      );
    },

    async unignoreDedupKey(dedupKey: string): Promise<boolean> {
      const result = await db.query("DELETE FROM ignored_dedup_keys WHERE dedup_key = $1", [dedupKey]);
      return (result.rowCount ?? 0) > 0;
    },

    async listIgnoredDedupKeys(): Promise<string[]> {
      const result = await db.query<{ dedup_key: string }>(
        "SELECT dedup_key FROM ignored_dedup_keys ORDER BY dedup_key ASC"
      );
      return result.rows.map((r) => r.dedup_key);
    },

    async isDedupKeyIgnored(dedupKey: string): Promise<boolean> {
      const result = await db.query<{ dedup_key: string }>(
        "SELECT dedup_key FROM ignored_dedup_keys WHERE dedup_key = $1",
        [dedupKey]
      );
      return result.rows.length > 0;
    },

    async appendAuditEvent(event: AuditEventInput): Promise<AuditEventRecord> {
      const result = await db.query<RawAuditRow>(
        `INSERT INTO audit_events (
           id, event_type, entity_type, entity_id, actor_name, actor_email,
           auth_method, source, payload
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
         RETURNING id, event_type, entity_type, entity_id, actor_name, actor_email,
                   auth_method, source, payload, created_at`,
        [
          event.id,
          event.eventType,
          event.entityType,
          event.entityId,
          event.actorName,
          event.actorEmail ?? null,
          event.authMethod ?? null,
          event.source,
          JSON.stringify(event.payload ?? {})
        ]
      );
      return hydrateAuditRow(result.rows[0]);
    },

    async listAuditEvents(filter?: {
      entityType?: string;
      entityId?: string;
      limit?: number;
    }): Promise<AuditEventRecord[]> {
      const limit = Math.min(Math.max(1, filter?.limit ?? 100), 1000);
      if (filter?.entityType && filter?.entityId) {
        const result = await db.query<RawAuditRow>(
          `SELECT id, event_type, entity_type, entity_id, actor_name, actor_email,
                  auth_method, source, payload, created_at
           FROM audit_events
           WHERE entity_type = $1 AND entity_id = $2
           ORDER BY created_at DESC, id ASC
           LIMIT $3`,
          [filter.entityType, filter.entityId, limit]
        );
        return result.rows.map(hydrateAuditRow);
      }
      const result = await db.query<RawAuditRow>(
        `SELECT id, event_type, entity_type, entity_id, actor_name, actor_email,
                auth_method, source, payload, created_at
         FROM audit_events
         ORDER BY created_at DESC, id ASC
         LIMIT $1`,
        [limit]
      );
      return result.rows.map(hydrateAuditRow);
    },

    async upsertQualitySeal(seal: Omit<QualitySealRecord, "updatedAt">): Promise<QualitySealRecord> {
      const result = await db.query<RawQualitySealRow>(
        `INSERT INTO quality_seals (
           node_id, status, confirmed_by, confirmed_by_email, confirmed_at,
           needs_review, needs_review_reason, flagged_by, flagged_at, updated_at
         )
         VALUES ($1, $2, $3, $4, $5::timestamptz, $6, $7, $8, $9::timestamptz, NOW())
         ON CONFLICT (node_id) DO UPDATE SET
           status = EXCLUDED.status,
           confirmed_by = EXCLUDED.confirmed_by,
           confirmed_by_email = EXCLUDED.confirmed_by_email,
           confirmed_at = EXCLUDED.confirmed_at,
           needs_review = EXCLUDED.needs_review,
           needs_review_reason = EXCLUDED.needs_review_reason,
           flagged_by = EXCLUDED.flagged_by,
           flagged_at = EXCLUDED.flagged_at,
           updated_at = NOW()
         RETURNING node_id, status, confirmed_by, confirmed_by_email, confirmed_at,
                   needs_review, needs_review_reason, flagged_by, flagged_at, updated_at`,
        [
          seal.nodeId,
          seal.status,
          seal.confirmedBy ?? null,
          seal.confirmedByEmail ?? null,
          seal.confirmedAt ?? null,
          seal.needsReview,
          seal.needsReviewReason ?? null,
          seal.flaggedBy ?? null,
          seal.flaggedAt ?? null
        ]
      );
      return hydrateQualitySealRow(result.rows[0]);
    },

    async getQualitySeal(nodeId: string): Promise<QualitySealRecord | null> {
      const result = await db.query<RawQualitySealRow>(
        `SELECT node_id, status, confirmed_by, confirmed_by_email, confirmed_at,
                needs_review, needs_review_reason, flagged_by, flagged_at, updated_at
         FROM quality_seals WHERE node_id = $1`,
        [nodeId]
      );
      return result.rows[0] ? hydrateQualitySealRow(result.rows[0]) : null;
    },

    async listQualitySeals(): Promise<QualitySealRecord[]> {
      const result = await db.query<RawQualitySealRow>(
        `SELECT node_id, status, confirmed_by, confirmed_by_email, confirmed_at,
                needs_review, needs_review_reason, flagged_by, flagged_at, updated_at
         FROM quality_seals ORDER BY node_id ASC`
      );
      return result.rows.map(hydrateQualitySealRow);
    },

    async breakQualitySeal(
      nodeId: string,
      flaggedBy: string,
      reason: string
    ): Promise<QualitySealRecord | null> {
      const result = await db.query<RawQualitySealRow>(
        `UPDATE quality_seals
         SET status = 'Behöver kontroll',
             needs_review = TRUE,
             needs_review_reason = $3,
             flagged_by = $2,
             flagged_at = NOW(),
             updated_at = NOW()
         WHERE node_id = $1
         RETURNING node_id, status, confirmed_by, confirmed_by_email, confirmed_at,
                   needs_review, needs_review_reason, flagged_by, flagged_at, updated_at`,
        [nodeId, flaggedBy, reason]
      );
      return result.rows[0] ? hydrateQualitySealRow(result.rows[0]) : null;
    },

    async listQualityExceptions(filter?: {
      objectId?: string;
      objectType?: EAObjectType;
      exceptionScope?: QualityExceptionScope;
    }): Promise<QualityExceptionDto[]> {
      const clauses: string[] = [];
      const params: unknown[] = [];
      if (filter?.objectId) {
        params.push(filter.objectId);
        clauses.push(`object_id = $${params.length}`);
      }
      if (filter?.objectType) {
        params.push(filter.objectType);
        clauses.push(`object_type = $${params.length}`);
      }
      if (filter?.exceptionScope) {
        params.push(filter.exceptionScope);
        clauses.push(`exception_scope = $${params.length}`);
      }
      const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
      const result = await db.query<RawQualityExceptionRow>(
        `SELECT id, object_id, object_type, exception_scope, reason, registered_by, registered_at, review_by
         FROM quality_exceptions
         ${whereSql}
         ORDER BY registered_at DESC, id ASC`,
        params
      );
      return result.rows.map(hydrateQualityExceptionRow);
    },

    async getQualityExceptionById(id: string): Promise<QualityExceptionDto | null> {
      const result = await db.query<RawQualityExceptionRow>(
        `SELECT id, object_id, object_type, exception_scope, reason, registered_by, registered_at, review_by
         FROM quality_exceptions
         WHERE id = $1`,
        [id]
      );
      return result.rows[0] ? hydrateQualityExceptionRow(result.rows[0]) : null;
    },

    async upsertQualityException(
      input: Omit<QualityExceptionDto, "registeredAt"> & { registeredAt?: string }
    ): Promise<QualityExceptionDto> {
      return db.withTransaction(async (tx) => {
        const existing = await tx.query<{ id: string }>(
          "SELECT id FROM quality_exceptions WHERE id = $1 OR (object_id = $2 AND exception_scope = $3)",
          [input.id, input.objectId, input.exceptionScope]
        );
        if (existing.rows.length > 1) {
          await tx.query("DELETE FROM quality_exceptions WHERE id = ANY($1::text[])", [
            existing.rows.slice(1).map((r) => r.id)
          ]);
        }
        if (existing.rows[0]) {
          const updated = await tx.query<RawQualityExceptionRow>(
            `UPDATE quality_exceptions
             SET id = $2,
                 object_id = $3,
                 object_type = $4,
                 exception_scope = $5,
                 reason = $6,
                 registered_by = $7,
                 registered_at = COALESCE($8::timestamptz, NOW()),
                 review_by = $9
             WHERE id = $1
             RETURNING id, object_id, object_type, exception_scope, reason, registered_by, registered_at, review_by`,
            [
              existing.rows[0].id,
              input.id,
              input.objectId,
              input.objectType,
              input.exceptionScope,
              input.reason,
              input.registeredBy,
              input.registeredAt ?? null,
              input.reviewBy ?? null
            ]
          );
          return hydrateQualityExceptionRow(updated.rows[0]);
        }
        const inserted = await tx.query<RawQualityExceptionRow>(
          `INSERT INTO quality_exceptions (
             id, object_id, object_type, exception_scope, reason, registered_by, registered_at, review_by
           )
           VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7::timestamptz, NOW()), $8)
           RETURNING id, object_id, object_type, exception_scope, reason, registered_by, registered_at, review_by`,
          [
            input.id,
            input.objectId,
            input.objectType,
            input.exceptionScope,
            input.reason,
            input.registeredBy,
            input.registeredAt ?? null,
            input.reviewBy ?? null
          ]
        );
        return hydrateQualityExceptionRow(inserted.rows[0]);
      });
    },

    async deleteQualityException(id: string): Promise<boolean> {
      const result = await db.query("DELETE FROM quality_exceptions WHERE id = $1", [id]);
      return (result.rowCount ?? 0) > 0;
    }
  };
}

export type GovernanceRepo = ReturnType<typeof createGovernanceRepo>;
