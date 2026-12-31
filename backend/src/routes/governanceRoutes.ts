import crypto from "crypto";
import { Router, type Response } from "express";
import { type AuthenticatedRequest, DomainRouteContext, requirePermission, resolveRouteErrorStatus } from "./routeContext";
import { bindTransactionAsDatabase, toIsoTimestamp } from "../db/database";
import { createGovernanceRepo } from "../db/repos/governanceRepo";
import { createGraphRepo } from "../db/repos/graphRepo";
import {
  QUALITY_EXCEPTION_SCOPES,
  type QualityExceptionScope
} from "../types/coreTypes";
import {
  decideFieldProposalTransactional,
  decideStructuralBatchTransactional,
  decideStructuralProposalTransactional,
  submitStructuralProposalsBatchInDb
} from "../services/proposalsEngine";
import {
  authorizeHumanGovernanceDecision,
  createApiRateLimiter
} from "../services/securityEngine";

/**
 * Modul 3: Förvaltning & kvalitet — Fältförslag och strukturförslag (Human-in-the-Loop).
 */
export function createGovernanceRouter(ctx: DomainRouteContext): Router {
  const router = Router();
  router.use(createApiRateLimiter());

  router.get("/api/proposals", requirePermission("apm.read"), async (_req, res) => {
    try {
      const entries = await createGovernanceRepo(ctx.requireDb()).listProposals({ category: "field" });
      res.json(entries.map(e => e.record));
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/proposals", requirePermission("apm.write"), async (req, res) => {
    try {
      const { objectId, fieldName, proposedValue, source, rationale, confidence, agentSource, title } = req.body || {};
      if (!objectId || !fieldName || proposedValue === undefined) {
        return res.status(400).json({ error: "objectId, fieldName och proposedValue krävs." });
      }
      const created = await ctx.createProposalRecord({
        objectId: String(objectId),
        fieldName: String(fieldName),
        proposedValue: String(proposedValue),
        source,
        rationale,
        confidence,
        agentSource,
        title
      });
      res.json(created);
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/proposals/:id/decide", requirePermission("apm.govern"), async (req: AuthenticatedRequest<{ id: string }>, res) => {
    const auth = authorizeHumanGovernanceDecision({
      user: req.user,
      nodeEnv: ctx.nodeEnv ?? process.env.NODE_ENV
    });
    if (!auth.allowed) {
      return res.status(auth.statusCode).json({ error: auth.error });
    }

    const { decision, comment, expectedRevision } = req.body || {};
    if (decision !== "accepted" && decision !== "rejected") {
      return res.status(400).json({ error: "decision måste vara 'accepted' eller 'rejected'." });
    }

    try {
      const updated = await decideFieldProposalTransactional(ctx.requireDb(), {
        proposalId: req.params.id,
        decision,
        reviewerName: auth.reviewerName,
        reviewerEmail: auth.reviewerEmail,
        authMethod: req.user?.authMethod,
        comment,
        expectedRevision: typeof expectedRevision === "number" ? expectedRevision : undefined
      });
      res.json({ success: true, proposal: updated });
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/structural-proposals", requirePermission("apm.read"), async (req, res) => {
    try {
      const db = ctx.requireDb();
      const govRepo = createGovernanceRepo(db);
      const status = typeof req.query.status === "string" && req.query.status !== "ALL" ? req.query.status : undefined;
      const batchId = typeof req.query.batchId === "string" ? req.query.batchId : undefined;
      const validStatus =
        status === "pending" || status === "accepted" || status === "rejected" ? status : undefined;

      const allEntries = await govRepo.listProposals({
        category: "structural",
        status: validStatus
      });
      const entries = batchId
        ? allEntries.filter(e => e.category === "structural" && e.record.batchId === batchId)
        : allEntries;
      const ignoredRes = await db.query<{
        dedup_key: string;
        ignored_by: string | null;
        reason: string | null;
        created_at: unknown;
      }>("SELECT dedup_key, ignored_by, reason, created_at FROM ignored_dedup_keys ORDER BY dedup_key ASC");

      res.json({
        proposals: entries.map(e => e.record),
        ignoredKeys: ignoredRes.rows.map(r => ({
          dedupKey: r.dedup_key,
          rejectedBy: r.ignored_by || "Arkitekt",
          rejectedAt: toIsoTimestamp(r.created_at),
          reason: r.reason ?? undefined
        }))
      });
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/structural-proposals", requirePermission("apm.write"), async (req, res) => {
    try {
      if (!Array.isArray(req.body?.items)) {
        return res.status(400).json({ error: "items[] krävs." });
      }
      const batch = await submitStructuralProposalsBatchInDb(ctx.requireDb(), {
        ...req.body,
        resolveAlsoAffectedLookup: ctx.resolveAlsoAffectedLookup
      });
      res.json(batch);
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/structural-proposals/:id/decide", requirePermission("apm.govern"), async (req: AuthenticatedRequest<{ id: string }>, res) => {
    try {
      const auth = authorizeHumanGovernanceDecision({
        user: req.user,
        nodeEnv: ctx.nodeEnv ?? process.env.NODE_ENV
      });
      if (!auth.allowed) {
        return res.status(auth.statusCode).json({ error: auth.error });
      }
      const { decision, comment, expectedRevision } = req.body || {};
      if (decision !== "accepted" && decision !== "rejected") {
        return res.status(400).json({ error: "decision måste vara 'accepted' eller 'rejected'." });
      }
      const updated = await decideStructuralProposalTransactional(ctx.requireDb(), {
        proposalId: req.params.id,
        decision,
        reviewerName: auth.reviewerName,
        reviewerEmail: auth.reviewerEmail,
        authMethod: req.user?.authMethod,
        comment,
        expectedRevision: typeof expectedRevision === "number" ? expectedRevision : undefined,
        applyDomainProposalInTx: ctx.applyDomainProposalInTx
      });
      res.json({ success: true, proposal: updated });
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/structural-proposals/batch/:batchId/decide", requirePermission("apm.govern"), async (req: AuthenticatedRequest<{ batchId: string }>, res) => {
    try {
      const auth = authorizeHumanGovernanceDecision({
        user: req.user,
        nodeEnv: ctx.nodeEnv ?? process.env.NODE_ENV
      });
      if (!auth.allowed) {
        return res.status(auth.statusCode).json({ error: auth.error });
      }
      const { decision, comment } = req.body || {};
      if (decision !== "accepted" && decision !== "rejected") {
        return res.status(400).json({ error: "decision måste vara 'accepted' eller 'rejected'." });
      }
      const updated = await decideStructuralBatchTransactional(ctx.requireDb(), {
        batchId: req.params.batchId,
        decision,
        reviewerName: auth.reviewerName,
        reviewerEmail: auth.reviewerEmail,
        authMethod: req.user?.authMethod,
        comment,
        applyDomainProposalInTx: ctx.applyDomainProposalInTx
      });
      res.json({ success: true, count: updated.length, proposals: updated });
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.delete("/api/structural-proposals/ignored/:dedupKey", requirePermission("apm.govern"), async (req: AuthenticatedRequest<{ dedupKey: string }>, res) => {
    const auth = authorizeHumanGovernanceDecision({
      user: req.user,
      nodeEnv: ctx.nodeEnv ?? process.env.NODE_ENV
    });
    if (!auth.allowed) {
      return res.status(auth.statusCode).json({ error: auth.error });
    }
    try {
      const removed = await createGovernanceRepo(ctx.requireDb()).unignoreDedupKey(
        decodeURIComponent(req.params.dedupKey)
      );
      res.json({ success: true, removed });
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/governance/quality-exceptions", requirePermission("apm.read"), async (_req, res) => {
    try {
      const exceptions = await createGovernanceRepo(ctx.requireDb()).listQualityExceptions();
      res.json({ exceptions });
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  const handleUpsertQualityException = async (req: AuthenticatedRequest, res: Response) => {
    const auth = authorizeHumanGovernanceDecision({
      user: req.user,
      nodeEnv: ctx.nodeEnv ?? process.env.NODE_ENV
    });
    if (!auth.allowed) {
      return res.status(auth.statusCode).json({ error: auth.error });
    }

    const body = (req.body || {}) as {
      id?: unknown;
      objectId?: unknown;
      exceptionScope?: unknown;
      reason?: unknown;
      reviewBy?: unknown;
    };
    const objectId = typeof body.objectId === "string" ? body.objectId.trim() : "";
    const exceptionScope = typeof body.exceptionScope === "string" ? body.exceptionScope : "";
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    const reviewByRaw = typeof body.reviewBy === "string" ? body.reviewBy.trim() : "";

    if (!objectId) {
      return res.status(400).json({ error: "objectId krävs för att registrera ett kvalitetsundantag." });
    }
    if (!(QUALITY_EXCEPTION_SCOPES as readonly string[]).includes(exceptionScope)) {
      return res.status(400).json({
        error: `Ogiltig exceptionScope '${exceptionScope}'. Tillåtna: ${QUALITY_EXCEPTION_SCOPES.join(", ")}.`
      });
    }
    if (reason.length < 5) {
      return res.status(400).json({ error: "Motivering (reason) måste innehålla minst 5 tecken." });
    }
    if (reviewByRaw && !/^\d{4}-\d{2}-\d{2}$/.test(reviewByRaw)) {
      return res.status(400).json({ error: "reviewBy måste anges i formatet YYYY-MM-DD." });
    }

    try {
      const db = ctx.requireDb();
      const targetNode = await createGraphRepo(db).getNodeById(objectId);
      if (!targetNode) {
        return res.status(404).json({ error: `Objektet '${objectId}' hittades inte i grafen.` });
      }

      const scope = exceptionScope as QualityExceptionScope;
      const requestedId =
        typeof body.id === "string" && body.id.trim().length > 0
          ? body.id.trim()
          : `qexc-${objectId}-${scope}`;
      const actorId = auth.reviewerEmail || auth.reviewerName;

      const saved = await db.withTransaction(async tx => {
        const txDb = bindTransactionAsDatabase(tx, db.dialect);
        const txGov = createGovernanceRepo(txDb);
        const rec = await txGov.upsertQualityException({
          id: requestedId,
          objectId,
          objectType: targetNode.node.type,
          exceptionScope: scope,
          reason,
          registeredBy: actorId,
          reviewBy: reviewByRaw || null
        });
        await txGov.appendAuditEvent({
          id: `audit-${crypto.randomUUID()}`,
          eventType: "QUALITY_EXCEPTION_UPSERTED",
          entityType: "quality_exception",
          entityId: rec.id,
          actorName: auth.reviewerName,
          actorEmail: auth.reviewerEmail,
          authMethod: auth.authMethod,
          source: "API",
          payload: {
            objectId,
            objectType: rec.objectType,
            exceptionScope: scope,
            reviewBy: rec.reviewBy ?? null
          }
        });
        return rec;
      });

      return res.json({ exception: saved });
    } catch (err: unknown) {
      return res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  };

  router.put("/api/governance/quality-exceptions", requirePermission("apm.govern"), handleUpsertQualityException);
  router.post("/api/governance/quality-exceptions", requirePermission("apm.govern"), handleUpsertQualityException);

  router.delete("/api/governance/quality-exceptions/:id", requirePermission("apm.govern"), async (req: AuthenticatedRequest<{ id: string }>, res) => {
    const auth = authorizeHumanGovernanceDecision({
      user: req.user,
      nodeEnv: ctx.nodeEnv ?? process.env.NODE_ENV
    });
    if (!auth.allowed) {
      return res.status(auth.statusCode).json({ error: auth.error });
    }

    try {
      const db = ctx.requireDb();
      const targetId = decodeURIComponent(req.params.id);
      const removed = await db.withTransaction(async tx => {
        const txDb = bindTransactionAsDatabase(tx, db.dialect);
        const txGov = createGovernanceRepo(txDb);
        const existing = await txGov.getQualityExceptionById(targetId);
        if (!existing) return null;
        const ok = await txGov.deleteQualityException(existing.id);
        if (!ok) return null;
        await txGov.appendAuditEvent({
          id: `audit-${crypto.randomUUID()}`,
          eventType: "QUALITY_EXCEPTION_DELETED",
          entityType: "quality_exception",
          entityId: existing.id,
          actorName: auth.reviewerName,
          actorEmail: auth.reviewerEmail,
          authMethod: auth.authMethod,
          source: "API",
          payload: {
            objectId: existing.objectId,
            objectType: existing.objectType,
            exceptionScope: existing.exceptionScope
          }
        });
        return existing;
      });

      if (!removed) {
        return res.status(404).json({ error: `Kvalitetsundantag '${req.params.id}' hittades inte.` });
      }
      return res.json({ success: true, removed });
    } catch (err: unknown) {
      return res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  return router;
}
