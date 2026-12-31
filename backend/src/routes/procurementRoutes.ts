import { Router } from "express";
import type { DecisionScope } from "../../../shared";
import { createTransformationRepo } from "../db/repos/transformationRepo";
import {
  buildDecisionComparisonMatrix,
  deleteAssessmentEvidenceInDb,
  setDecisionReferenceOptionInDb,
  submitDecisionAssessmentsInDb
} from "../services/assessmentEngine";
import {
  decideOrReopenDecisionInDb,
  deleteDecisionInDb,
  getEnrichedDecisionInDb,
  listEnrichedDecisionsInDb,
  upsertDecisionWithLinksInDb
} from "../services/decisionsEngine";
import {
  addReviewedObjectToProcurementInDb,
  getProcurementDetail,
  listProcurements,
  proposeMarketCandidateInDb,
  proposeProcurementReviewsForRoleChangesInDb,
  proposeRequirementsWithChecksInDb,
  recordProcurementGateDecisionInDb,
  resolveProcurementVersionChoiceInDb,
  transitionKravurvalStateInDb,
  upsertProcurementInDb,
  upsertProcurementRequirementInDb
} from "../services/procurementEngine";
import { createApiRateLimiter } from "../services/securityEngine";
import { generateProcurementRfiXlsx } from "../services/xlsxExporter";
import {
  type AuthenticatedRequest,
  type DomainRouteContext,
  requirePermission,
  resolveRouteErrorStatus
} from "./routeContext";

/**
 * Modul 4B: Upphandlingar, kravurval, kandidatsondering, evidensbedömning & RFI-export (Zon 4).
 */
export function createProcurementRouter(ctx: DomainRouteContext): Router {
  const router = Router();
  router.use(createApiRateLimiter());

  router.get("/api/procurements", requirePermission("apm.read"), async (req, res) => {
    try {
      const transRepo = createTransformationRepo(ctx.requireDb());
      const [{ nodes }, procs, inits, versions] = await Promise.all([
        ctx.getActiveGraphData(),
        transRepo.listProcurements(),
        transRepo.listInitiatives(),
        transRepo.listRequirementLibraryVersions()
      ]);
      const initiativeId = typeof req.query.initiativeId === "string" ? req.query.initiativeId : undefined;
      res.json({
        procurements: listProcurements(
          initiativeId,
          nodes,
          procs.map(p => p.record),
          inits.map(i => i.record),
          versions.length > 0 ? versions : undefined
        )
      });
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/procurements", requirePermission("apm.write"), async (req: AuthenticatedRequest, res) => {
    try {
      const { id, initiativeId, title, type, description, actor, reviewedObjects } = req.body || {};
      if (!initiativeId || !title) {
        return res.status(400).json({ error: "initiativeId och title krävs." });
      }
      res.json(
        await upsertProcurementInDb(ctx.requireDb(), {
          id,
          initiativeId,
          title,
          type,
          description,
          actor: actor || req.user?.name || "Arkitekt",
          reviewedObjects
        })
      );
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/procurements/:id/reviewed-objects", requirePermission("apm.write"), async (req: AuthenticatedRequest, res) => {
    try {
      const { objectId, triggerReason, actor } = req.body || {};
      if (!objectId) return res.status(400).json({ error: "objectId krävs." });
      res.json(
        await addReviewedObjectToProcurementInDb(ctx.requireDb(), req.params.id, {
          objectId: String(objectId),
          triggerReason,
          actor: actor || req.user?.name || "Arkitekt"
        })
      );
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/procurements/:id", requirePermission("apm.read"), async (req, res) => {
    try {
      const transRepo = createTransformationRepo(ctx.requireDb());
      const [{ nodes }, procEntry, inits, versions] = await Promise.all([
        ctx.getActiveGraphData(),
        transRepo.getProcurementById(req.params.id),
        transRepo.listInitiatives(),
        transRepo.listRequirementLibraryVersions()
      ]);
      if (!procEntry) throw new Error(`Upphandling '${req.params.id}' hittades inte.`);
      res.json(
        getProcurementDetail(
          req.params.id,
          nodes,
          [procEntry.record],
          inits.map(i => i.record),
          versions.length > 0 ? versions : undefined
        )
      );
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err, 404)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/procurements/:id/requirements", requirePermission("apm.write"), async (req, res) => {
    try {
      res.json(await upsertProcurementRequirementInDb(ctx.requireDb(), req.params.id, req.body || {}));
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/procurements/:id/state", requirePermission("apm.write"), async (req, res) => {
    try {
      const { action, actorPersonId = "person-0", actorName = "Alex Exempel", comment } = req.body || {};
      res.json(
        await transitionKravurvalStateInDb(ctx.requireDb(), req.params.id, action, actorPersonId, actorName, comment)
      );
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/procurements/:id/version-choice", requirePermission("apm.write"), async (req: AuthenticatedRequest, res) => {
    try {
      const { choice, action, targetVersionNumber, rationale = "", actor } = req.body || {};
      const resolvedChoice = (action ?? choice) === "stay" ? "stay" : "follow";
      res.json(
        await resolveProcurementVersionChoiceInDb(
          ctx.requireDb(),
          req.params.id,
          resolvedChoice,
          rationale,
          actor || req.user?.name || "Arkitekt",
          targetVersionNumber !== undefined ? Number(targetVersionNumber) : undefined
        )
      );
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/procurements/:id/version-decision", requirePermission("apm.write"), async (req: AuthenticatedRequest, res) => {
    try {
      const { choice, action, targetVersionNumber, rationale = "", actor } = req.body || {};
      const resolvedChoice = (action ?? choice) === "stay" ? "stay" : "follow";
      res.json(
        await resolveProcurementVersionChoiceInDb(
          ctx.requireDb(),
          req.params.id,
          resolvedChoice,
          rationale,
          actor || req.user?.name || "Arkitekt",
          targetVersionNumber !== undefined ? Number(targetVersionNumber) : undefined
        )
      );
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/procurements/:id/gates/:gateKind/decide", requirePermission("apm.write"), async (req, res) => {
    try {
      const gateKind = req.params.gateKind === "GoNoGo" ? "GoNoGo" : "Val";
      const { selectedOptionId, actor = "Beslutsfattare" } = req.body || {};
      res.json(
        await recordProcurementGateDecisionInDb(ctx.requireDb(), req.params.id, gateKind, selectedOptionId, actor)
      );
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/initiatives/:id/requirements/proposals", requirePermission("apm.write"), async (req, res) => {
    try {
      res.json(
        await proposeRequirementsWithChecksInDb(ctx.requireDb(), {
          initiativeId: req.params.id,
          procurementId: req.body?.procurementId,
          dryRun: req.body?.dryRun !== undefined ? Boolean(req.body.dryRun) : true,
          agentSource: req.body?.agentSource,
          items: Array.isArray(req.body?.items) ? req.body.items : []
        })
      );
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/initiatives/:id/review-proposals", requirePermission("apm.write"), async (req, res) => {
    try {
      res.json(
        await proposeProcurementReviewsForRoleChangesInDb(ctx.requireDb(), req.params.id, {
          procurementId: req.body?.procurementId,
          dryRun: req.body?.dryRun !== undefined ? Boolean(req.body.dryRun) : true
        })
      );
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/procurements/:id/candidate-proposals", requirePermission("apm.write"), async (req, res) => {
    try {
      res.json(
        await proposeMarketCandidateInDb(ctx.requireDb(), {
          ...req.body,
          procurementId: req.params.id,
          dryRun: req.body?.dryRun !== undefined ? Boolean(req.body.dryRun) : true
        })
      );
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/decisions", requirePermission("apm.read"), async (req, res) => {
    try {
      const scope = typeof req.query.scope === "string" ? (req.query.scope as DecisionScope) : undefined;
      const initiativeId = typeof req.query.initiativeId === "string" ? req.query.initiativeId : undefined;
      const items = await listEnrichedDecisionsInDb(ctx.requireDb(), { scope, initiativeId });
      res.json({
        decisions: items.map(i => i.decision),
        items
      });
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/decisions/:id", requirePermission("apm.read"), async (req, res) => {
    try {
      const detail = await getEnrichedDecisionInDb(ctx.requireDb(), req.params.id);
      if (!detail) return res.status(404).json({ error: `Beslut '${req.params.id}' hittades inte.` });
      res.json(detail);
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/decisions", requirePermission("apm.write"), async (req, res) => {
    try {
      const result = await upsertDecisionWithLinksInDb(ctx.requireDb(), req.body || {});
      res.json(result);
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.put("/api/decisions/:id", requirePermission("apm.write"), async (req, res) => {
    try {
      const result = await upsertDecisionWithLinksInDb(ctx.requireDb(), {
        ...req.body,
        id: req.params.id
      });
      res.json(result);
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/decisions/:id/decide", requirePermission("apm.write"), async (req: AuthenticatedRequest, res) => {
    try {
      const result = await decideOrReopenDecisionInDb(ctx.requireDb(), req.params.id, {
        ...req.body,
        decidedBy: req.body?.decidedBy || req.user?.name || "Arkitekturbeslut"
      });
      res.json(result);
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.delete("/api/decisions/:id", requirePermission("apm.write"), async (req, res) => {
    try {
      const deleted = await deleteDecisionInDb(ctx.requireDb(), req.params.id);
      if (!deleted) return res.status(404).json({ error: `Beslut '${req.params.id}' hittades inte.` });
      res.json({ deleted: true, id: req.params.id });
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/decisions/:id/assessments", requirePermission("apm.read"), async (req, res) => {
    try {
      const transRepo = createTransformationRepo(ctx.requireDb());
      const [{ nodes }, procs, inits, versions, customReqs] = await Promise.all([
        ctx.getActiveGraphData(),
        transRepo.listProcurements(),
        transRepo.listInitiatives(),
        transRepo.listRequirementLibraryVersions(),
        transRepo.listCustomRequirements()
      ]);
      const procurementId = typeof req.query.procurementId === "string" ? req.query.procurementId : undefined;
      const procList = procs.map(p => p.record);
      const targetProc = procurementId
        ? procList.find(p => p.id === procurementId)
        : procList.find(
            p =>
              p.id === req.params.id ||
              p.valDecision.id === req.params.id ||
              p.goNoGoDecision.id === req.params.id
          );
      if (!targetProc) {
        throw new Error(`Beslut eller upphandling '${req.params.id}' hittades inte.`);
      }
      const assessments = await transRepo.listAssessmentsForProcurement(targetProc.id);
      res.json(
        buildDecisionComparisonMatrix(
          req.params.id,
          nodes,
          procurementId,
          procList,
          assessments.map(a => a.record),
          inits.map(i => i.record),
          versions,
          customReqs
        )
      );
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err, 404)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/decisions/:id/assessments", requirePermission("apm.write"), async (req: AuthenticatedRequest, res) => {
    try {
      const { optionId, reviewedObjectId, rows = [], actor, dryRun, procurementId } = req.body || {};
      if (!optionId && !reviewedObjectId) {
        return res.status(400).json({ error: "Antingen optionId eller reviewedObjectId krävs för kravbedömning." });
      }
      res.json(
        await submitDecisionAssessmentsInDb(ctx.requireDb(), {
          decisionOrProcId: req.params.id,
          procurementId,
          optionId,
          reviewedObjectId,
          actor: actor || req.user?.name || "Granskare",
          dryRun: Boolean(dryRun),
          rows
        })
      );
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.delete("/api/assessments/:assessmentId/evidences/:evidenceId", requirePermission("apm.write"), async (req, res) => {
    try {
      res.json(
        await deleteAssessmentEvidenceInDb(
          ctx.requireDb(),
          req.params.assessmentId,
          req.params.evidenceId
        )
      );
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/decisions/:id/reference-option", requirePermission("apm.write"), async (req, res) => {
    try {
      const { optionId } = req.body || {};
      if (!optionId) return res.status(400).json({ error: "optionId krävs." });
      res.json(await setDecisionReferenceOptionInDb(ctx.requireDb(), req.params.id, optionId));
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/procurements/:id/requirements-matrix.xlsx", requirePermission("apm.read"), async (req, res) => {
    try {
      const transRepo = createTransformationRepo(ctx.requireDb());
      const [procEntry, inits, versions] = await Promise.all([
        transRepo.getProcurementById(req.params.id),
        transRepo.listInitiatives(),
        transRepo.listRequirementLibraryVersions()
      ]);
      if (!procEntry) {
        throw new Error(`Upphandling '${req.params.id}' hittades inte.`);
      }
      const { fileName, buffer } = generateProcurementRfiXlsx(
        req.params.id,
        [procEntry.record],
        inits.map(i => i.record),
        versions.length > 0 ? versions : undefined
      );
      res.setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      );
      res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
      res.send(buffer);
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err, 404)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  return router;
}
