import { Router, Request } from "express";
import { DomainRouteContext, resolveRouteErrorStatus } from "./routeContext";
import { bindTransactionAsDatabase } from "../db/database";
import { createGovernanceRepo } from "../db/repos/governanceRepo";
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
  previewOrFreezeRequirementBaseline
} from "../services/initiativesEngine";
import {
  buildCustomRequirementRecord,
  compareRequirementVersions,
  DeliveryForm,
  getRequirementsForVersion,
  listRequirementLibraryVersions,
  prepareImportedRequirementLibraryVersion
} from "../services/requirementsEngine";
import {
  buildP24ReviewProposalForImpactRow,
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
import {
  buildDecisionComparisonMatrix,
  setDecisionReferenceOptionInDb,
  submitDecisionAssessmentsInDb
} from "../services/assessmentEngine";
import { buildStructuralProposalsBatch } from "../services/proposalsEngine";
import { generateProcurementRfiXlsx } from "../services/xlsxExporter";
import { createApiRateLimiter, UserSession } from "../services/securityEngine";

interface AuthenticatedRequest extends Request {
  user?: UserSession;
}

/**
 * Modul 4: Initiativ, krav & upphandling (Zon 4).
 */
export function createTransformationRouter(ctx: DomainRouteContext): Router {
  const router = Router();
  router.use(createApiRateLimiter());

  router.get("/api/initiatives", async (_req, res) => {
    try {
      const repos = ctx.getRepos();
      const entries = await repos.transformation.listInitiatives();
      res.json(listInitiatives(undefined, entries.map(e => e.record)));
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/initiatives/:id", async (req, res) => {
    try {
      const repos = ctx.getRepos();
      const entries = await repos.transformation.listInitiatives();
      const optId = typeof req.query.optionId === "string" ? req.query.optionId : undefined;
      res.json(getInitiativeById(req.params.id, optId, entries.map(e => e.record)));
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/initiatives", async (req, res) => {
    try {
      if (!req.body?.name) return res.status(400).json({ error: "name krävs." });
      const repos = ctx.getRepos();
      const existing = req.body?.id ? await repos.transformation.getInitiativeById(String(req.body.id)) : null;
      const next = buildUpsertedInitiativeRecord(req.body, existing?.record);
      const saved = await repos.transformation.upsertInitiative(
        next,
        existing ? { expectedRevision: existing.revision } : undefined
      );
      res.json(saved.record);
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/initiatives/:id/impacts", async (req, res) => {
    try {
      const { objectId, objectName, objectType, changeType } = req.body || {};
      if (!objectId || !objectName || !changeType) {
        return res.status(400).json({ error: "objectId, objectName och changeType krävs." });
      }
      const db = ctx.requireDb();
      const row = await db.withTransaction(async tx => {
        const txDb = bindTransactionAsDatabase(tx, db.dialect);
        const transRepo = createTransformationRepo(txDb);
        const govRepo = createGovernanceRepo(txDb);

        const existing = await transRepo.getInitiativeById(req.params.id);
        if (!existing) throw new Error(`Initiativ '${req.params.id}' hittades inte.`);

        const { updatedInitiative, row: impactRow } = applyInitiativeImpactToRecord(existing.record, {
          ...req.body,
          objectId: String(objectId),
          objectName: String(objectName),
          objectType: objectType || "Applikation",
          changeType
        });
        await transRepo.upsertInitiative(updatedInitiative, { expectedRevision: existing.revision });

        const allProcs = await transRepo.listProcurements();
        const targetProc = allProcs.find(p => p.record.initiativeId === req.params.id)?.record;
        const p24Item = buildP24ReviewProposalForImpactRow(req.params.id, impactRow, targetProc);
        if (p24Item) {
          const pending = await govRepo.listProposals({ category: "structural", status: "pending" });
          const ignored = await govRepo.listIgnoredDedupKeys();
          const ignoredMap = new Map(ignored.map(k => [k, { reason: "Ignoreringslista" }]));
          const batch = buildStructuralProposalsBatch(
            {
              batchTitle: `P24 Automatisk prövning vid rollbyte (${impactRow.objectName})`,
              agentSource: "P24 Rollbytesvakt",
              dryRun: false,
              items: [p24Item]
            },
            pending
              .filter((p): p is Extract<typeof p, { category: "structural" }> => p.category === "structural")
              .map(p => p.record),
            ignoredMap
          );
          for (const prop of batch.proposals) {
            await govRepo.upsertStructuralProposal(prop);
          }
        }
        return impactRow;
      });
      res.json(row);
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/initiatives/:id/derived-impact", async (req, res) => {
    try {
      const repos = ctx.getRepos();
      const [{ nodes, edges }, initEntries] = await Promise.all([
        ctx.getActiveGraphData(),
        repos.transformation.listInitiatives()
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

  router.get("/api/intersections", async (_req, res) => {
    try {
      const repos = ctx.getRepos();
      const [{ nodes, edges }, initEntries] = await Promise.all([
        ctx.getActiveGraphData(),
        repos.transformation.listInitiatives()
      ]);
      res.json({ intersections: detectPortfolioIntersections(nodes, edges, initEntries.map(e => e.record)) });
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/initiatives-overlap", async (_req, res) => {
    try {
      const repos = ctx.getRepos();
      const [{ nodes, edges }, initEntries] = await Promise.all([
        ctx.getActiveGraphData(),
        repos.transformation.listInitiatives()
      ]);
      res.json({ overlap: getInitiativeCapabilityOverlap(nodes, edges, initEntries.map(e => e.record)) });
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/requirement-libraries", async (_req, res) => {
    try {
      const repos = ctx.getRepos();
      const versions = await repos.transformation.listRequirementLibraryVersions();
      res.json(listRequirementLibraryVersions(versions.length > 0 ? versions : undefined));
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/requirement-libraries/requirements", async (req, res) => {
    try {
      const repos = ctx.getRepos();
      const [versions, custom] = await Promise.all([
        repos.transformation.listRequirementLibraryVersions(),
        repos.transformation.listCustomRequirements()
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

  router.get("/api/requirement-libraries/compare", async (req, res) => {
    try {
      const repos = ctx.getRepos();
      const versions = await repos.transformation.listRequirementLibraryVersions();
      const fromVer = Number(req.query.from || 1);
      const toVer = Number(req.query.to || 2);
      res.json(compareRequirementVersions(fromVer, toVer, versions.length > 0 ? versions : undefined));
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err, 400)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/requirement-libraries/import", async (req, res) => {
    try {
      if (!Array.isArray(req.body?.requirements)) {
        return res.status(400).json({ error: "requirements[] krävs." });
      }
      const repos = ctx.getRepos();
      const existing = await repos.transformation.listRequirementLibraryVersions();
      const prepared = prepareImportedRequirementLibraryVersion(
        req.body,
        existing.length > 0 ? existing : undefined
      );
      if (!prepared.dryRun) {
        await repos.transformation.upsertRequirementLibraryVersion(prepared.version);
      }
      res.json(prepared);
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/requirement-libraries/custom", async (req: AuthenticatedRequest, res) => {
    try {
      const { title, requirementText, area, mustOrShould, deliveryForms, leveransformer, initiativeId, createdBy } = req.body || {};
      if (!title || !requirementText) {
        return res.status(400).json({ error: "title och requirementText krävs." });
      }
      const repos = ctx.getRepos();
      const existingCustom = await repos.transformation.listCustomRequirements();
      const rawForms = Array.isArray(deliveryForms) ? deliveryForms : leveransformer;
      const resolvedForms =
        Array.isArray(rawForms) && rawForms.length > 0 ? rawForms : ["SaaS", "Egen drift", "On-prem"];
      const created = buildCustomRequirementRecord(
        {
          title,
          requirementText,
          area: area || "Verksamhetsspecifikt",
          mustOrShould: mustOrShould === "Bör" ? "Bör" : "Skall",
          deliveryForms: resolvedForms,
          leveransformer: resolvedForms,
          initiativeId,
          createdBy: createdBy || req.user?.name || "Arkitekt"
        },
        existingCustom
      );
      const saved = await repos.transformation.upsertCustomRequirement(created);
      res.json(saved);
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/initiatives/:id/baseline", async (req: AuthenticatedRequest, res) => {
    try {
      const repos = ctx.getRepos();
      const [{ nodes, edges }, initEntry, versions, customReqs] = await Promise.all([
        ctx.getActiveGraphData(),
        repos.transformation.getInitiativeById(req.params.id),
        repos.transformation.listRequirementLibraryVersions(),
        repos.transformation.listCustomRequirements()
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
        await repos.transformation.upsertInitiative(result.updatedInitiative, {
          expectedRevision: initEntry.revision
        });
      }
      res.json(result);
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/initiatives/:id/p25-review", async (req, res) => {
    try {
      const { reviewerPersonId, reviewerName, decision, comment } = req.body || {};
      if (!reviewerPersonId || !decision) {
        return res.status(400).json({ error: "reviewerPersonId och decision krävs." });
      }
      const repos = ctx.getRepos();
      const allInits = await repos.transformation.listInitiatives();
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
      await repos.transformation.upsertInitiative(result.updatedInitiative, {
        expectedRevision: targetEntry.revision
      });
      res.json({ success: true, p25Review: result.p25Review });
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/procurements", async (req, res) => {
    try {
      const repos = ctx.getRepos();
      const [{ nodes }, procs, inits, versions] = await Promise.all([
        ctx.getActiveGraphData(),
        repos.transformation.listProcurements(),
        repos.transformation.listInitiatives(),
        repos.transformation.listRequirementLibraryVersions()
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

  router.post("/api/procurements", async (req, res) => {
    try {
      const { id, initiativeId, title, type, description, actor } = req.body || {};
      if (!initiativeId || !title) {
        return res.status(400).json({ error: "initiativeId och title krävs." });
      }
      res.json(await upsertProcurementInDb(ctx.requireDb(), { id, initiativeId, title, type, description, actor }));
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/procurements/:id", async (req, res) => {
    try {
      const repos = ctx.getRepos();
      const [{ nodes }, procEntry, inits, versions] = await Promise.all([
        ctx.getActiveGraphData(),
        repos.transformation.getProcurementById(req.params.id),
        repos.transformation.listInitiatives(),
        repos.transformation.listRequirementLibraryVersions()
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

  router.post("/api/procurements/:id/requirements", async (req, res) => {
    try {
      res.json(await upsertProcurementRequirementInDb(ctx.requireDb(), req.params.id, req.body || {}));
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/procurements/:id/state", async (req, res) => {
    try {
      const { action, actorPersonId = "person-0", actorName = "Alex Exempel", comment } = req.body || {};
      res.json(
        await transitionKravurvalStateInDb(ctx.requireDb(), req.params.id, action, actorPersonId, actorName, comment)
      );
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/procurements/:id/version-choice", async (req, res) => {
    try {
      const { choice, rationale, actor = "Arkitekt" } = req.body || {};
      res.json(await resolveProcurementVersionChoiceInDb(ctx.requireDb(), req.params.id, choice, rationale, actor));
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/procurements/:id/gates/:gateKind/decide", async (req, res) => {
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

  router.post("/api/initiatives/:id/requirements/proposals", async (req, res) => {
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

  router.post("/api/initiatives/:id/review-proposals", async (req, res) => {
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

  router.post("/api/procurements/:id/candidate-proposals", async (req, res) => {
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

  router.get("/api/decisions/:id/assessments", async (req, res) => {
    try {
      const repos = ctx.getRepos();
      const [{ nodes }, procs, inits] = await Promise.all([
        ctx.getActiveGraphData(),
        repos.transformation.listProcurements(),
        repos.transformation.listInitiatives()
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
      const assessments = await repos.transformation.listAssessmentsForProcurement(targetProc.id);
      res.json(
        buildDecisionComparisonMatrix(
          req.params.id,
          nodes,
          procurementId,
          procList,
          assessments.map(a => a.record),
          inits.map(i => i.record)
        )
      );
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err, 404)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/decisions/:id/assessments", async (req, res) => {
    try {
      const { optionId, rows = [], actor, dryRun, procurementId } = req.body || {};
      if (!optionId) {
        return res.status(400).json({ error: "optionId krävs för kravbedömning." });
      }
      res.json(
        await submitDecisionAssessmentsInDb(ctx.requireDb(), {
          decisionOrProcId: req.params.id,
          procurementId,
          optionId,
          actor,
          dryRun: Boolean(dryRun),
          rows
        })
      );
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/decisions/:id/reference-option", async (req, res) => {
    try {
      const { optionId } = req.body || {};
      if (!optionId) return res.status(400).json({ error: "optionId krävs." });
      res.json(await setDecisionReferenceOptionInDb(ctx.requireDb(), req.params.id, optionId));
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/procurements/:id/requirements-matrix.xlsx", async (req, res) => {
    try {
      const repos = ctx.getRepos();
      const [procEntry, inits, versions] = await Promise.all([
        repos.transformation.getProcurementById(req.params.id),
        repos.transformation.listInitiatives(),
        repos.transformation.listRequirementLibraryVersions()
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
