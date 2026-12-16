import { Router, Request } from "express";
import { DomainRouteContext } from "./routeContext";
import { upsertInitiativeImpact, findOtherInitiativesTouchingObject } from "../services/initiativesEngine";
import {
  clearIgnoredProposalKey,
  decideStructuralBatch,
  decideStructuralProposal,
  FieldProposalRecord,
  listStructuralProposals,
  submitStructuralProposalsBatch
} from "../services/proposalsEngine";
import {
  authorizeHumanGovernanceDecision,
  createApiRateLimiter,
  isSafeUpdatableNodeField,
  UserSession
} from "../services/securityEngine";

interface AuthenticatedRequest extends Request {
  user?: UserSession;
}

function resolveHttpStatus(err: unknown, fallback = 500): number {
  if (err && typeof err === "object" && "statusCode" in err && typeof (err as { statusCode?: unknown }).statusCode === "number") {
    return (err as { statusCode: number }).statusCode;
  }
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes("hittades inte")) return 404;
  return fallback;
}

/**
 * Modul 3: Förvaltning & kvalitet — Fältförslag och strukturförslag (Human-in-the-Loop).
 */
export function createGovernanceRouter(ctx: DomainRouteContext): Router {
  const router = Router();
  router.use(createApiRateLimiter());

  router.get("/api/proposals", async (_req, res) => {
    try {
      if (ctx.firestoreDb) {
        try {
          let snapshot = await ctx.firestoreDb.collection("proposals").get();
          if (snapshot.empty) {
            for (const p of ctx.fieldProposalsStore) {
              await ctx.firestoreDb.collection("proposals").doc(p.id).set(p);
            }
            snapshot = await ctx.firestoreDb.collection("proposals").get();
          }
          const list = snapshot.docs.map((doc: any) => ({ id: doc.id, ...doc.data() }));
          return res.json(list);
        } catch (fsErr) {
          console.warn("[GET /api/proposals] Firestore failover to fieldProposalsStore:", fsErr);
        }
      }
      res.json(ctx.fieldProposalsStore);
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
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
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/proposals/:id/decide", async (req: AuthenticatedRequest, res) => {
    const auth = authorizeHumanGovernanceDecision({
      user: req.user,
      nodeEnv: ctx.nodeEnv ?? process.env.NODE_ENV
    });
    if (!auth.allowed) {
      return res.status(auth.statusCode).json({ error: auth.error });
    }

    const { id } = req.params;
    const { decision, comment } = req.body || {};
    if (decision !== "accepted" && decision !== "rejected") {
      return res.status(400).json({ error: "decision måste vara 'accepted' eller 'rejected'." });
    }

    try {
      let proposal: FieldProposalRecord | undefined = ctx.fieldProposalsStore.find(p => p.id === id);
      if (ctx.firestoreDb) {
        try {
          const doc = await ctx.firestoreDb.collection("proposals").doc(id).get();
          if (doc.exists) proposal = { id: doc.id, ...doc.data() } as FieldProposalRecord;
        } catch (fsErr) {
          console.warn("[POST /api/proposals/:id/decide] Firestore read failover:", fsErr);
        }
      }

      if (!proposal) {
        return res.status(404).json({ error: "Förslag hittades inte." });
      }
      if (proposal.status !== "pending") {
        return res.status(409).json({
          error: `Förslag '${id}' har redan status '${proposal.status}' och kan inte beslutas på nytt.`
        });
      }

      const updated: FieldProposalRecord = {
        ...proposal,
        status: decision,
        reviewedBy: auth.reviewerName,
        reviewedByEmail: auth.reviewerEmail,
        reviewedAt: new Date().toISOString(),
        reviewComment: comment
      };

      if (decision === "accepted") {
        if (!isSafeUpdatableNodeField(proposal.field)) {
          return res.status(400).json({ error: `Fältet '${proposal.field}' får inte uppdateras dynamiskt.` });
        }
        const { nodes } = await ctx.getActiveGraphData();
        const targetNode = nodes.find(n => n.id === proposal!.targetId);
        if (targetNode) {
          let nextVal: unknown = proposal.proposedValue;
          if (proposal.field === "tempo") {
            const num = Number(proposal.proposedValue);
            if (!Number.isNaN(num)) nextVal = num;
          } else if (proposal.field === "gdpr") {
            nextVal = proposal.proposedValue === "true";
          }
          await ctx.graphStoreAdapter.upsertNode({ ...targetNode, [proposal.field]: nextVal });
        }
      }

      if (ctx.firestoreDb) {
        try {
          await ctx.firestoreDb.collection("proposals").doc(id).set(updated, { merge: true });
        } catch (fsErr) {
          console.warn("[POST /api/proposals/:id/decide] Firestore write failover:", fsErr);
        }
      }
      const idx = ctx.fieldProposalsStore.findIndex(p => p.id === id);
      if (idx !== -1) ctx.fieldProposalsStore[idx] = updated;
      else ctx.fieldProposalsStore.unshift(updated);

      res.json({ success: true, proposal: updated });
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/structural-proposals", (req, res) => {
    const status = typeof req.query.status === "string" ? req.query.status : undefined;
    const batchId = typeof req.query.batchId === "string" ? req.query.batchId : undefined;
    res.json(listStructuralProposals(status, batchId));
  });

  router.post("/api/structural-proposals", (req, res) => {
    try {
      if (!Array.isArray(req.body?.items)) {
        return res.status(400).json({ error: "items[] krävs." });
      }
      res.json(
        submitStructuralProposalsBatch({
          ...req.body,
          alsoAffectedLookup: findOtherInitiativesTouchingObject
        })
      );
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/structural-proposals/:id/decide", async (req: AuthenticatedRequest, res) => {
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
      const updated = await decideStructuralProposal(
        req.params.id,
        decision,
        auth.reviewerName,
        comment,
        ctx.graphStoreAdapter,
        impact => upsertInitiativeImpact(impact),
        auth.reviewerEmail
      );
      res.json({ success: true, proposal: updated });
    } catch (err: unknown) {
      res.status(resolveHttpStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/structural-proposals/batch/:batchId/decide", async (req: AuthenticatedRequest, res) => {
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
      const updated = await decideStructuralBatch(
        req.params.batchId,
        decision,
        auth.reviewerName,
        comment,
        ctx.graphStoreAdapter,
        impact => upsertInitiativeImpact(impact),
        auth.reviewerEmail
      );
      res.json({ success: true, count: updated.length, proposals: updated });
    } catch (err: unknown) {
      res.status(resolveHttpStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.delete("/api/structural-proposals/ignored/:dedupKey", (req, res) => {
    const removed = clearIgnoredProposalKey(decodeURIComponent(req.params.dedupKey));
    res.json({ success: true, removed });
  });

  return router;
}
