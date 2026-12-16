import { Router, Request } from "express";
import { DomainRouteContext } from "./routeContext";
import {
  detectPortfolioIntersections,
  findOtherInitiativesTouchingObject,
  getDerivedImpactBfs,
  getInitiativeById,
  getInitiativeCapabilityOverlap,
  listInitiatives,
  previewOrFreezeRequirementBaseline,
  submitIndependentP25Review,
  upsertInitiative,
  upsertInitiativeImpact
} from "../services/initiativesEngine";
import {
  compareRequirementVersions,
  createCustomRequirement,
  DeliveryForm,
  getRequirementsForVersion,
  importNewRequirementLibraryVersion,
  listRequirementLibraryVersions
} from "../services/requirementsEngine";
import {
  clearIgnoredProposalKey,
  decideStructuralBatch,
  decideStructuralProposal,
  listStructuralProposals,
  submitStructuralProposalsBatch
} from "../services/proposalsEngine";
import {
  createOrUpdateProcurement,
  getProcurementDetail,
  listProcurements,
  proposeMarketCandidate,
  proposeProcurementReviewsForRoleChanges,
  proposeRequirementsWithChecks,
  recordProcurementGateDecision,
  resolveProcurementVersionChoice,
  transitionKravurvalState,
  upsertProcurementRequirement
} from "../services/procurementEngine";
import {
  buildDecisionComparisonMatrix,
  setDecisionReferenceOption,
  submitDecisionAssessments
} from "../services/assessmentEngine";
import { generateProcurementRfiXlsx } from "../services/xlsxExporter";

import { authorizeHumanGovernanceDecision, createApiRateLimiter, UserSession } from "../services/securityEngine";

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

export function createZon4AndProposalsRouter(ctx: DomainRouteContext): Router {
  const router = Router();
  router.use(createApiRateLimiter());

  router.get("/api/initiatives", (_req, res) => {
    try {
      res.json(listInitiatives());
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/initiatives/:id", (req, res) => {
    try {
      const optId = typeof req.query.optionId === "string" ? req.query.optionId : undefined;
      res.json(getInitiativeById(req.params.id, optId));
    } catch (err: unknown) {
      res.status(resolveHttpStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/initiatives", (req, res) => {
    try {
      if (!req.body?.name) return res.status(400).json({ error: "name krävs." });
      res.json(upsertInitiative(req.body));
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/initiatives/:id/impacts", (req, res) => {
    try {
      const { objectId, objectName, objectType, changeType } = req.body || {};
      if (!objectId || !objectName || !changeType) {
        return res.status(400).json({ error: "objectId, objectName och changeType krävs." });
      }
      const row = upsertInitiativeImpact({
        ...req.body,
        initiativeId: req.params.id,
        objectType: objectType || "Applikation"
      });
      res.json(row);
    } catch (err: unknown) {
      res.status(resolveHttpStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/initiatives/:id/derived-impact", async (req, res) => {
    try {
      const { nodes, edges } = await ctx.getActiveGraphData();
      const maxHops = req.query.maxHops ? Number(req.query.maxHops) : 2;
      const optionId = typeof req.query.optionId === "string" ? req.query.optionId : undefined;
      res.json(getDerivedImpactBfs(req.params.id, nodes, edges, { maxHops, optionId }));
    } catch (err: unknown) {
      res.status(resolveHttpStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/intersections", async (_req, res) => {
    try {
      const { nodes, edges } = await ctx.getActiveGraphData();
      res.json({ intersections: detectPortfolioIntersections(nodes, edges) });
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/initiatives-overlap", async (_req, res) => {
    try {
      const { nodes, edges } = await ctx.getActiveGraphData();
      res.json({ overlap: getInitiativeCapabilityOverlap(nodes, edges) });
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/requirement-libraries", (_req, res) => {
    try {
      res.json(listRequirementLibraryVersions());
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/requirement-libraries/requirements", (req, res) => {
    try {
      const versionNumber = req.query.versionNumber ? Number(req.query.versionNumber) : undefined;
      const area = typeof req.query.area === "string" ? req.query.area : undefined;
      const deliveryFormParam =
        typeof req.query.deliveryForm === "string"
          ? (req.query.deliveryForm as DeliveryForm)
          : typeof req.query.leveransform === "string"
          ? (req.query.leveransform as DeliveryForm)
          : undefined;
      const initiativeId = typeof req.query.initiativeId === "string" ? req.query.initiativeId : undefined;
      res.json(getRequirementsForVersion({ versionNumber, area, deliveryForm: deliveryFormParam, initiativeId }));
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/requirement-libraries/compare", (req, res) => {
    try {
      const fromVer = Number(req.query.from || 1);
      const toVer = Number(req.query.to || 2);
      res.json(compareRequirementVersions(fromVer, toVer));
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/requirement-libraries/import", (req, res) => {
    try {
      if (!Array.isArray(req.body?.requirements)) {
        return res.status(400).json({ error: "requirements[] krävs." });
      }
      res.json(importNewRequirementLibraryVersion(req.body));
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/requirement-libraries/custom", (req: AuthenticatedRequest, res) => {
    try {
      const { title, requirementText, area, mustOrShould, deliveryForms, leveransformer, initiativeId, createdBy } = req.body || {};
      if (!title || !requirementText) {
        return res.status(400).json({ error: "title och requirementText krävs." });
      }
      const rawForms = Array.isArray(deliveryForms) ? deliveryForms : leveransformer;
      const resolvedForms =
        Array.isArray(rawForms) && rawForms.length > 0 ? rawForms : ["SaaS", "Egen drift", "On-prem"];
      const created = createCustomRequirement({
        title,
        requirementText,
        area: area || "Verksamhetsspecifikt",
        mustOrShould: mustOrShould === "Bör" ? "Bör" : "Skall",
        deliveryForms: resolvedForms,
        leveransformer: resolvedForms,
        initiativeId,
        createdBy: createdBy || req.user?.name || "Arkitekt"
      });
      res.json(created);
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/initiatives/:id/baseline", async (req: AuthenticatedRequest, res) => {
    try {
      const { nodes, edges } = await ctx.getActiveGraphData();
      const result = previewOrFreezeRequirementBaseline(req.params.id, nodes, edges, {
        deliveryForm: req.body?.deliveryForm,
        freeze: Boolean(req.body?.freeze),
        frozenBy: req.body?.frozenBy || req.user?.name || "Arkitekt"
      });
      res.json(result);
    } catch (err: unknown) {
      res.status(resolveHttpStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/initiatives/:id/p25-review", (req, res) => {
    try {
      const { reviewerPersonId, reviewerName, decision, comment } = req.body || {};
      if (!reviewerPersonId || !decision) {
        return res.status(400).json({ error: "reviewerPersonId och decision krävs." });
      }
      const result = submitIndependentP25Review({
        initiativeId: req.params.id,
        reviewerPersonId,
        reviewerName: reviewerName || reviewerPersonId,
        decision,
        comment
      });
      if (!result.ok) {
        return res.status(409).json({ error: result.conflictError });
      }
      res.json({ success: true, p25Review: result.p25Review });
    } catch (err: unknown) {
      res.status(resolveHttpStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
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

  router.get("/api/procurements", async (req, res) => {
    try {
      const { nodes } = await ctx.getActiveGraphData();
      const initiativeId = typeof req.query.initiativeId === "string" ? req.query.initiativeId : undefined;
      res.json({ procurements: listProcurements(initiativeId, nodes) });
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/procurements", (req, res) => {
    try {
      const { id, initiativeId, title, type, description, actor } = req.body || {};
      if (!initiativeId || !title) {
        return res.status(400).json({ error: "initiativeId och title krävs." });
      }
      res.json(createOrUpdateProcurement({ id, initiativeId, title, type, description, actor }));
    } catch (err: unknown) {
      res.status(resolveHttpStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/procurements/:id", async (req, res) => {
    try {
      const { nodes } = await ctx.getActiveGraphData();
      res.json(getProcurementDetail(req.params.id, nodes));
    } catch (err: unknown) {
      res.status(404).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/procurements/:id/requirements", (req, res) => {
    try {
      res.json(upsertProcurementRequirement(req.params.id, req.body || {}));
    } catch (err: unknown) {
      res.status(resolveHttpStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/procurements/:id/state", (req, res) => {
    try {
      const { action, actorPersonId = "person-0", actorName = "Alex Exempel", comment } = req.body || {};
      res.json(transitionKravurvalState(req.params.id, action, actorPersonId, actorName, comment));
    } catch (err: unknown) {
      res.status(resolveHttpStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/procurements/:id/version-choice", (req, res) => {
    try {
      const { choice, rationale, actor = "Arkitekt" } = req.body || {};
      res.json(resolveProcurementVersionChoice(req.params.id, choice, rationale, actor));
    } catch (err: unknown) {
      res.status(resolveHttpStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/procurements/:id/gates/:gateKind/decide", async (req, res) => {
    try {
      const gateKind = req.params.gateKind === "GoNoGo" ? "GoNoGo" : "Val";
      const { selectedOptionId, actor = "Beslutsfattare" } = req.body || {};
      res.json(
        await recordProcurementGateDecision(ctx.graphStoreAdapter, req.params.id, gateKind, selectedOptionId, actor)
      );
    } catch (err: unknown) {
      res.status(resolveHttpStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/initiatives/:id/requirements/proposals", (req, res) => {
    try {
      res.json(
        proposeRequirementsWithChecks({
          initiativeId: req.params.id,
          procurementId: req.body?.procurementId,
          dryRun: req.body?.dryRun !== undefined ? Boolean(req.body.dryRun) : true,
          agentSource: req.body?.agentSource,
          items: Array.isArray(req.body?.items) ? req.body.items : []
        })
      );
    } catch (err: unknown) {
      res.status(resolveHttpStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/initiatives/:id/review-proposals", (req, res) => {
    try {
      res.json(
        proposeProcurementReviewsForRoleChanges(req.params.id, {
          procurementId: req.body?.procurementId,
          dryRun: req.body?.dryRun !== undefined ? Boolean(req.body.dryRun) : true
        })
      );
    } catch (err: unknown) {
      res.status(resolveHttpStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/procurements/:id/candidate-proposals", (req, res) => {
    try {
      res.json(
        proposeMarketCandidate({
          ...req.body,
          procurementId: req.params.id,
          dryRun: req.body?.dryRun !== undefined ? Boolean(req.body.dryRun) : true
        })
      );
    } catch (err: unknown) {
      res.status(resolveHttpStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/decisions/:id/assessments", async (req, res) => {
    try {
      const { nodes } = await ctx.getActiveGraphData();
      const procurementId = typeof req.query.procurementId === "string" ? req.query.procurementId : undefined;
      res.json(buildDecisionComparisonMatrix(req.params.id, nodes, procurementId));
    } catch (err: unknown) {
      res.status(resolveHttpStatus(err, 404)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/decisions/:id/assessments", (req, res) => {
    try {
      const { optionId, rows = [], actor, dryRun, procurementId } = req.body || {};
      if (!optionId) {
        return res.status(400).json({ error: "optionId krävs för kravbedömning." });
      }
      res.json(
        submitDecisionAssessments({
          decisionOrProcId: req.params.id,
          procurementId,
          optionId,
          actor,
          dryRun: Boolean(dryRun),
          rows
        })
      );
    } catch (err: unknown) {
      res.status(resolveHttpStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/decisions/:id/reference-option", (req, res) => {
    try {
      const { optionId } = req.body || {};
      if (!optionId) return res.status(400).json({ error: "optionId krävs." });
      res.json(setDecisionReferenceOption(req.params.id, optionId));
    } catch (err: unknown) {
      res.status(resolveHttpStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/procurements/:id/requirements-matrix.xlsx", (req, res) => {
    try {
      const { fileName, buffer } = generateProcurementRfiXlsx(req.params.id);
      res.setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      );
      res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
      res.send(buffer);
    } catch (err: unknown) {
      res.status(404).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  return router;
}
