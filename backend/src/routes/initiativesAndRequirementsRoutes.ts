import { Router } from "express";
import { bindTransactionAsDatabase } from "../db/database";
import { createTransformationRepo } from "../db/repos/transformationRepo";
import {
  applyInitiativeImpactToRecord,
  buildUpsertedInitiativeRecord,
  detectPortfolioIntersections,
  evaluateIndependentP25Review,
  getDerivedImpactBfs,
  getInitiativeById,
  getInitiativeCapabilityOverlap,
  listInitiatives,
  previewOrFreezeRequirementBaseline,
  validateAndNormalizeImpactInput,
  validateDocumentLinkInput,
  validateInitiativeStepInput,
  validateScopeAnchorIds
} from "../services/initiativesEngine";
import { buildP24ReviewProposalForImpactRow } from "../services/procurementEngine";
import { submitStructuralProposalsBatchInDb } from "../services/proposalsEngine";
import {
  buildCustomRequirementRecord,
  compareRequirementVersions,
  type CustomRequirementStatus,
  type DeliveryForm,
  getRequirementsForVersion,
  listRequirementLibraryVersions,
  prepareImportedRequirementLibraryVersion,
  transitionCustomRequirementLifecycleInDb
} from "../services/requirementsEngine";
import { authorizeHumanGovernanceDecision, createApiRateLimiter } from "../services/securityEngine";
import {
  type AuthenticatedRequest,
  type DomainRouteContext,
  requirePermission,
  resolveRouteErrorStatus,
  sendRouteError
} from "./routeContext";

interface ScenarioDecisionAlternative {
  id: string;
  name?: string;
  isApproved?: boolean;
}

interface ScenarioDecision {
  id: string;
  status?: string;
  alternatives: ScenarioDecisionAlternative[];
}

/**
 * Modul 4A: Initiativportfölj, härledd påverkan, skärningspunkter & kravbibliotek (Zon 4).
 */
export function createInitiativesAndRequirementsRouter(ctx: DomainRouteContext): Router {
  const router = Router();
  router.use(createApiRateLimiter());

  router.get("/api/initiatives", requirePermission("apm.read"), async (_req, res) => {
    try {
      const transRepo = createTransformationRepo(ctx.requireDb());
      const [entries, decEntries] = await Promise.all([
        transRepo.listInitiatives(),
        transRepo.listDecisions()
      ]);
      const decMap = new Map(decEntries.map(d => [d.record.id, d.record]));
      res.json(listInitiatives(undefined, entries.map(e => e.record), decMap));
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/initiatives/hotspots", requirePermission("apm.read"), async (_req, res) => {
    try {
      const transRepo = createTransformationRepo(ctx.requireDb());
      const [{ nodes, edges }, initEntries, decEntries] = await Promise.all([
        ctx.getActiveGraphData(),
        transRepo.listInitiatives(),
        transRepo.listDecisions()
      ]);
      const decMap = new Map(decEntries.map(d => [d.record.id, d.record]));
      const hotspots = detectPortfolioIntersections(
        nodes,
        edges,
        initEntries.map(e => e.record),
        decMap
      );
      res.json({ hotspots, intersections: hotspots });
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/initiatives/:id", requirePermission("apm.read"), async (req, res) => {
    try {
      const transRepo = createTransformationRepo(ctx.requireDb());
      const [entries, decEntries] = await Promise.all([
        transRepo.listInitiatives(),
        transRepo.listDecisions()
      ]);
      const decMap = new Map(decEntries.map(d => [d.record.id, d.record]));
      const optId = typeof req.query.optionId === "string" ? req.query.optionId : undefined;
      res.json(getInitiativeById(req.params.id, optId, entries.map(e => e.record), decMap));
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  const handleUpsertInitiative = async (
    req: AuthenticatedRequest,
    res: import("express").Response,
    pathId?: string
  ) => {
    try {
      const body = req.body || {};
      if (!body.name && !pathId) return res.status(400).json({ error: "name krävs." });
      const transRepo = createTransformationRepo(ctx.requireDb());
      const targetId = pathId || (body.id ? String(body.id) : undefined);
      const [{ nodes }, existing] = await Promise.all([
        ctx.getActiveGraphData(),
        targetId ? transRepo.getInitiativeById(targetId) : Promise.resolve(null)
      ]);
      if (pathId && !existing) {
        return res.status(404).json({ error: `Initiativ '${pathId}' hittades inte.` });
      }
      const nodesById = new Map(nodes.map(n => [n.id, n]));
      if (body.scopeAnchorIds !== undefined) {
        body.scopeAnchorIds = validateScopeAnchorIds(body.scopeAnchorIds, nodesById);
      }
      const next = buildUpsertedInitiativeRecord(
        { ...body, name: body.name || existing?.record.name || "", ...(pathId ? { id: pathId } : {}) },
        existing?.record
      );
      validateScopeAnchorIds(next.scopeAnchorIds, nodesById);
      if (Array.isArray(body.impacts)) {
        next.impacts = body.impacts.map((imp: Parameters<typeof validateAndNormalizeImpactInput>[1]) => {
          const norm = validateAndNormalizeImpactInput(next, imp, nodesById);
          return applyInitiativeImpactToRecord(next, norm).row;
        });
      }
      const saved = await transRepo.upsertInitiative(
        next,
        existing ? { expectedRevision: existing.revision } : undefined
      );
      res.json(saved.record);
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  };

  router.post("/api/initiatives", requirePermission("apm.write"), (req, res) => handleUpsertInitiative(req, res));
  router.put("/api/initiatives/:id", requirePermission("apm.write"), (req, res) =>
    handleUpsertInitiative(req, res, req.params.id)
  );

  router.get("/api/initiatives/:id/steps", requirePermission("apm.read"), async (req, res) => {
    try {
      const transRepo = createTransformationRepo(ctx.requireDb());
      const init = await transRepo.getInitiativeById(req.params.id);
      if (!init) return res.status(404).json({ error: `Initiativ '${req.params.id}' hittades inte.` });
      const steps = await transRepo.listInitiativeSteps(req.params.id);
      res.json({ steps });
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/initiatives/:id/steps", requirePermission("apm.write"), async (req, res) => {
    try {
      const db = ctx.requireDb();
      const transRepo = createTransformationRepo(db);
      const init = await transRepo.getInitiativeById(req.params.id);
      if (!init) return res.status(404).json({ error: `Initiativ '${req.params.id}' hittades inte.` });
      const existingSteps = await transRepo.listInitiativeSteps(req.params.id);
      const existing = req.body?.id ? existingSteps.find(s => s.id === String(req.body.id)) : undefined;
      const step = validateInitiativeStepInput(req.params.id, req.body || {}, existing);
      if (step.eaBoardPageId) {
        const pageRes = await db.query<{ id: string }>(
          `SELECT id FROM board_pages WHERE id = $1`,
          [step.eaBoardPageId]
        );
        if (pageRes.rows.length === 0) {
          return res.status(400).json({
            error: `EA Studio-sida '${step.eaBoardPageId}' hittades inte.`
          });
        }
      }
      const saved = await transRepo.upsertInitiativeStep(step);
      res.json(saved);
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.put("/api/initiatives/:id/steps/:stepId", requirePermission("apm.write"), async (req, res) => {
    try {
      const db = ctx.requireDb();
      const transRepo = createTransformationRepo(db);
      const existingSteps = await transRepo.listInitiativeSteps(req.params.id);
      const existing = existingSteps.find(s => s.id === req.params.stepId);
      if (!existing) {
        return res.status(404).json({ error: `Steg '${req.params.stepId}' hittades inte på initiativ '${req.params.id}'.` });
      }
      const step = validateInitiativeStepInput(req.params.id, req.body || {}, existing);
      if (step.eaBoardPageId) {
        const pageRes = await db.query<{ id: string }>(
          `SELECT id FROM board_pages WHERE id = $1`,
          [step.eaBoardPageId]
        );
        if (pageRes.rows.length === 0) {
          return res.status(400).json({
            error: `EA Studio-sida '${step.eaBoardPageId}' hittades inte.`
          });
        }
      }
      const saved = await transRepo.upsertInitiativeStep(step);
      res.json(saved);
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.delete("/api/initiatives/:id/steps/:stepId", requirePermission("apm.write"), async (req, res) => {
    try {
      const transRepo = createTransformationRepo(ctx.requireDb());
      const steps = await transRepo.listInitiativeSteps(req.params.id);
      if (!steps.some(s => s.id === req.params.stepId)) {
        return res.status(404).json({ error: `Steg '${req.params.stepId}' hittades inte på initiativ '${req.params.id}'.` });
      }
      const deleted = await transRepo.deleteInitiativeStep(req.params.stepId);
      res.json({ deleted, stepId: req.params.stepId });
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/document-links", requirePermission("apm.read"), async (req, res) => {
    try {
      const initiativeId = typeof req.query.initiativeId === "string" ? req.query.initiativeId : undefined;
      const decisionId = typeof req.query.decisionId === "string" ? req.query.decisionId : undefined;
      const documentLinks = await createTransformationRepo(ctx.requireDb()).listDocumentLinks({
        initiativeId,
        decisionId
      });
      res.json({ documentLinks });
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/document-links", requirePermission("apm.write"), async (req: AuthenticatedRequest, res) => {
    try {
      const link = validateDocumentLinkInput({
        ...req.body,
        addedBy: req.body?.addedBy || req.user?.name || "Arkitekt"
      });
      const transRepo = createTransformationRepo(ctx.requireDb());
      if (link.initiativeId) {
        const init = await transRepo.getInitiativeById(link.initiativeId);
        if (!init) return res.status(404).json({ error: `Initiativ '${link.initiativeId}' hittades inte.` });
      }
      if (link.decisionId) {
        const dec = await transRepo.getDecisionById(link.decisionId);
        if (!dec) return res.status(404).json({ error: `Beslut '${link.decisionId}' hittades inte.` });
      }
      const saved = await transRepo.upsertDocumentLink(link);
      res.json(saved);
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.delete("/api/document-links/:id", requirePermission("apm.write"), async (req, res) => {
    try {
      const deleted = await createTransformationRepo(ctx.requireDb()).deleteDocumentLink(req.params.id);
      if (!deleted) return res.status(404).json({ error: `Dokumentlänk '${req.params.id}' hittades inte.` });
      res.json({ deleted: true, id: req.params.id });
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/scenarios", requirePermission("apm.read"), async (_req, res) => {
    try {
      const scenarios = await createTransformationRepo(ctx.requireDb()).listScenarios();
      res.json(scenarios.map(s => s.record));
    } catch (err: unknown) {
      sendRouteError(res, err, "GET /api/scenarios");
    }
  });

  router.post("/api/scenarios/:scenarioId/decide", requirePermission("apm.write"), async (req, res) => {
    try {
      const { scenarioId } = req.params;
      const { decisionId, alternativeId } = (req.body || {}) as { decisionId?: string; alternativeId?: string };
      const repo = createTransformationRepo(ctx.requireDb());
      const list = await repo.listScenarios();
      const entry = list.find(s => s.record.id === scenarioId);
      if (!entry) {
        return res.status(404).json({ error: "Scenario hittades inte." });
      }
      const scenario = structuredClone(entry.record) as typeof entry.record & {
        decisions?: ScenarioDecision[];
      };
      const decisions = Array.isArray(scenario.decisions) ? scenario.decisions : [];
      const decision = decisions.find(d => d.id === decisionId);
      if (!decision) {
        return res.status(404).json({ error: "Beslut hittades inte." });
      }

      decision.status = "Beslutat";
      decision.alternatives.forEach(alt => {
        alt.isApproved = alt.id === alternativeId;
      });
      const saved = await repo.upsertScenario(scenario, { expectedRevision: entry.revision });
      res.json({
        success: true,
        message: `Beslut fattat! Det vinnande alternativet var: ${decision.alternatives.find(a => a.isApproved)?.name}`,
        scenario: saved.record
      });
    } catch (err: unknown) {
      sendRouteError(res, err, "POST /api/scenarios/:scenarioId/decide");
    }
  });

  router.post("/api/initiatives/:id/impacts", requirePermission("apm.write"), async (req, res) => {
    try {
      const { objectId, objectName, objectType, changeType } = req.body || {};
      if (!objectId || !objectName || !changeType) {
        return res.status(400).json({ error: "objectId, objectName och changeType krävs." });
      }
      const db = ctx.requireDb();
      const { nodes } = await ctx.getActiveGraphData();
      const nodesById = new Map(nodes.map(n => [n.id, n]));
      const row = await db.withTransaction(async tx => {
        const txDb = bindTransactionAsDatabase(tx, db.dialect);
        const transRepo = createTransformationRepo(txDb);

        const existing = await transRepo.getInitiativeById(req.params.id);
        if (!existing) throw new Error(`Initiativ '${req.params.id}' hittades inte.`);

        const validatedInput = validateAndNormalizeImpactInput(
          existing.record,
          {
            ...req.body,
            objectId: String(objectId),
            objectName: String(objectName),
            objectType: objectType || "Applikation",
            changeType
          },
          nodesById
        );
        const { updatedInitiative, row: impactRow } = applyInitiativeImpactToRecord(
          existing.record,
          validatedInput
        );
        await transRepo.upsertInitiative(updatedInitiative, { expectedRevision: existing.revision });

        const allProcs = await transRepo.listProcurements();
        const targetProc = allProcs.find(p => p.record.initiativeId === req.params.id)?.record;
        const p24Item = buildP24ReviewProposalForImpactRow(req.params.id, impactRow, targetProc);
        if (p24Item) {
          await submitStructuralProposalsBatchInDb(txDb, {
            batchTitle: `P24 Automatisk prövning vid rollbyte (${impactRow.objectName})`,
            agentSource: "P24 Rollbytesvakt",
            dryRun: false,
            items: [p24Item]
          });
        }
        return impactRow;
      });
      res.json({ ...row, impact: row });
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/initiatives/:id/derived-impact", requirePermission("apm.read"), async (req, res) => {
    try {
      const [{ nodes, edges }, initEntries] = await Promise.all([
        ctx.getActiveGraphData(),
        createTransformationRepo(ctx.requireDb()).listInitiatives()
      ]);
      const maxHops = req.query.maxHops ? Number(req.query.maxHops) : 2;
      const optionId = typeof req.query.optionId === "string" ? req.query.optionId : undefined;
      res.json(
        getDerivedImpactBfs(req.params.id, nodes, edges, { maxHops, optionId }, initEntries.map(e => e.record))
      );
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/intersections", requirePermission("apm.read"), async (_req, res) => {
    try {
      const [{ nodes, edges }, initEntries] = await Promise.all([
        ctx.getActiveGraphData(),
        createTransformationRepo(ctx.requireDb()).listInitiatives()
      ]);
      res.json({ intersections: detectPortfolioIntersections(nodes, edges, initEntries.map(e => e.record)) });
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/initiatives-overlap", requirePermission("apm.read"), async (_req, res) => {
    try {
      const [{ nodes, edges }, initEntries] = await Promise.all([
        ctx.getActiveGraphData(),
        createTransformationRepo(ctx.requireDb()).listInitiatives()
      ]);
      res.json({ overlap: getInitiativeCapabilityOverlap(nodes, edges, initEntries.map(e => e.record)) });
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/requirement-libraries", requirePermission("apm.read"), async (_req, res) => {
    try {
      const versions = await createTransformationRepo(ctx.requireDb()).listRequirementLibraryVersions();
      res.json(listRequirementLibraryVersions(versions.length > 0 ? versions : undefined));
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/requirement-libraries/requirements", requirePermission("apm.read"), async (req, res) => {
    try {
      const transRepo = createTransformationRepo(ctx.requireDb());
      const [versions, custom] = await Promise.all([
        transRepo.listRequirementLibraryVersions(),
        transRepo.listCustomRequirements()
      ]);
      const versionNumber = req.query.versionNumber ? Number(req.query.versionNumber) : undefined;
      const area = typeof req.query.area === "string" ? req.query.area : undefined;
      const deliveryFormParam =
        typeof req.query.deliveryForm === "string"
          ? (req.query.deliveryForm as DeliveryForm)
          : typeof req.query.leveransform === "string"
          ? (req.query.leveransform as DeliveryForm)
          : undefined;
      const initiativeId = typeof req.query.initiativeId === "string" ? req.query.initiativeId : undefined;
      res.json(
        getRequirementsForVersion(
          { versionNumber, area, deliveryForm: deliveryFormParam, initiativeId },
          versions.length > 0 ? versions : undefined,
          custom
        )
      );
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/requirement-libraries/compare", requirePermission("apm.read"), async (req, res) => {
    try {
      const versions = await createTransformationRepo(ctx.requireDb()).listRequirementLibraryVersions();
      const fromVer = Number(req.query.from || 1);
      const toVer = Number(req.query.to || 2);
      res.json(compareRequirementVersions(fromVer, toVer, versions.length > 0 ? versions : undefined));
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err, 400)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/requirement-libraries", requirePermission("apm.write"), async (req: AuthenticatedRequest, res) => {
    try {
      if (!Array.isArray(req.body?.requirements)) {
        return res.status(400).json({ error: "requirements[] krävs." });
      }
      const transRepo = createTransformationRepo(ctx.requireDb());
      const existing = await transRepo.listRequirementLibraryVersions();
      const prepared = prepareImportedRequirementLibraryVersion(
        {
          ...req.body,
          publishedBy: req.body?.publishedBy || req.user?.name || "Arkitekt",
          dryRun: Boolean(req.body?.dryRun)
        },
        existing.length > 0 ? existing : undefined
      );
      if (!prepared.dryRun) {
        await transRepo.upsertRequirementLibraryVersion(prepared.version);
      }
      res.json(prepared.dryRun ? prepared : prepared.version);
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/requirement-libraries/import", requirePermission("apm.write"), async (req, res) => {
    try {
      if (!Array.isArray(req.body?.requirements)) {
        return res.status(400).json({ error: "requirements[] krävs." });
      }
      const transRepo = createTransformationRepo(ctx.requireDb());
      const existing = await transRepo.listRequirementLibraryVersions();
      const prepared = prepareImportedRequirementLibraryVersion(
        req.body,
        existing.length > 0 ? existing : undefined
      );
      if (!prepared.dryRun) {
        await transRepo.upsertRequirementLibraryVersion(prepared.version);
      }
      res.json(prepared);
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/requirement-libraries/custom", requirePermission("apm.write"), async (req: AuthenticatedRequest, res) => {
    try {
      const {
        id,
        title,
        requirementText,
        area,
        mustOrShould,
        weight,
        planDependency,
        status,
        deliveryForms,
        leveransformer,
        initiativeId,
        createdBy
      } = req.body || {};
      if (!title || !requirementText) {
        return res.status(400).json({ error: "title och requirementText krävs." });
      }
      const transRepo = createTransformationRepo(ctx.requireDb());
      const existingCustom = await transRepo.listCustomRequirements();
      const rawForms = Array.isArray(deliveryForms) ? deliveryForms : leveransformer;
      const resolvedForms =
        Array.isArray(rawForms) && rawForms.length > 0 ? rawForms : ["SaaS", "Egen drift", "On-prem"];
      const created = buildCustomRequirementRecord(
        {
          ...(id ? { id: String(id) } : {}),
          title,
          requirementText,
          area: area || "Verksamhetsspecifikt",
          mustOrShould: mustOrShould || "Skall",
          ...(weight !== undefined ? { weight: Number(weight) as 1 | 2 | 3 | 4 | 5 } : {}),
          ...(planDependency ? { planDependency } : {}),
          ...(status ? { status } : {}),
          deliveryForms: resolvedForms,
          leveransformer: resolvedForms,
          initiativeId,
          createdBy: createdBy || req.user?.name || "Arkitekt"
        },
        existingCustom
      );
      const saved = await transRepo.upsertCustomRequirement(created);
      res.json(saved);
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/requirement-libraries/custom/:id/lifecycle", requirePermission("apm.write"), async (req: AuthenticatedRequest, res) => {
    try {
      const { targetStatus, actor, catalogReqId, publishToLibrary, versionLabel } = req.body || {};
      if (!targetStatus) {
        return res.status(400).json({ error: "targetStatus krävs." });
      }
      const out = await transitionCustomRequirementLifecycleInDb(ctx.requireDb(), req.params.id, {
        targetStatus: targetStatus as CustomRequirementStatus,
        actor: actor || req.user?.name || "Arkitekt",
        catalogReqId,
        publishToLibrary,
        versionLabel
      });
      res.json(out);
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post(
    "/api/initiatives/:id/baseline",
    (req, res, next) => requirePermission(req.body?.freeze === true ? "apm.write" : "apm.read")(req, res, next),
    async (req: AuthenticatedRequest, res) => {
    try {
      const transRepo = createTransformationRepo(ctx.requireDb());
      const [{ nodes, edges }, initEntry, versions, customReqs] = await Promise.all([
        ctx.getActiveGraphData(),
        transRepo.getInitiativeById(req.params.id),
        transRepo.listRequirementLibraryVersions(),
        transRepo.listCustomRequirements()
      ]);
      if (!initEntry) throw new Error(`Initiativ '${req.params.id}' hittades inte.`);

      const result = previewOrFreezeRequirementBaseline(
        req.params.id,
        nodes,
        edges,
        {
          deliveryForm: req.body?.deliveryForm,
          freeze: Boolean(req.body?.freeze),
          frozenBy: req.body?.frozenBy || req.user?.name || "Arkitekt",
          versions: versions.length > 0 ? versions : undefined,
          customRequirements: customReqs
        },
        [initEntry.record]
      );
      if (result.frozen && result.updatedInitiative) {
        await transRepo.upsertInitiative(result.updatedInitiative, {
          expectedRevision: initEntry.revision
        });
      }
      res.json(result);
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/initiatives/:id/p25-review", requirePermission("apm.govern"), async (req: AuthenticatedRequest<{ id: string }>, res) => {
    try {
      const auth = authorizeHumanGovernanceDecision({
        user: req.user,
        nodeEnv: ctx.nodeEnv ?? process.env.NODE_ENV
      });
      if (!auth.allowed) {
        return res.status(auth.statusCode).json({ error: auth.error });
      }
      const { reviewerPersonId, reviewerName, decision, comment } = req.body || {};
      if (!reviewerPersonId || !decision) {
        return res.status(400).json({ error: "reviewerPersonId och decision krävs." });
      }
      const transRepo = createTransformationRepo(ctx.requireDb());
      const allInits = await transRepo.listInitiatives();
      const targetEntry = allInits.find(e => e.record.id === req.params.id);
      if (!targetEntry) throw new Error(`Initiativ '${req.params.id}' hittades inte.`);

      const result = evaluateIndependentP25Review(
        {
          initiativeId: req.params.id,
          reviewerPersonId,
          reviewerName: reviewerName || reviewerPersonId,
          decision,
          comment
        },
        allInits.map(e => e.record)
      );
      if (!result.ok) {
        return res.status(409).json({ error: result.conflictError });
      }
      await transRepo.upsertInitiative(result.updatedInitiative, {
        expectedRevision: targetEntry.revision
      });
      res.json({ success: true, p25Review: result.p25Review });
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  return router;
}
