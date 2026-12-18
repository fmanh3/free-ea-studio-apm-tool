import { Router } from "express";
import { type AuthenticatedRequest, DomainRouteContext, resolveRouteErrorStatus } from "./routeContext";
import { toIsoTimestamp } from "../db/database";
import { createGovernanceRepo } from "../db/repos/governanceRepo";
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

  router.get("/api/proposals", async (_req, res) => {
    try {
      const entries = await createGovernanceRepo(ctx.requireDb()).listProposals({ category: "field" });
      res.json(entries.map(e => e.record));
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/proposals", async (req, res) => {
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

  router.post("/api/proposals/:id/decide", async (req: AuthenticatedRequest<{ id: string }>, res) => {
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

  router.get("/api/structural-proposals", async (req, res) => {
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

  router.post("/api/structural-proposals", async (req, res) => {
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

  router.post("/api/structural-proposals/:id/decide", async (req: AuthenticatedRequest<{ id: string }>, res) => {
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

  router.post("/api/structural-proposals/batch/:batchId/decide", async (req: AuthenticatedRequest<{ batchId: string }>, res) => {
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

  router.delete("/api/structural-proposals/ignored/:dedupKey", async (req, res) => {
    try {
      const removed = await createGovernanceRepo(ctx.requireDb()).unignoreDedupKey(
        decodeURIComponent(req.params.dedupKey)
      );
      res.json({ success: true, removed });
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  return router;
}
