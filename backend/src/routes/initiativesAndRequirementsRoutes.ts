import { Router } from "express";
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
import { buildP24ReviewProposalForImpactRow } from "../services/procurementEngine";
import { buildStructuralProposalsBatch } from "../services/proposalsEngine";
import {
  buildCustomRequirementRecord,
  compareRequirementVersions,
  type DeliveryForm,
  getRequirementsForVersion,
  listRequirementLibraryVersions,
  prepareImportedRequirementLibraryVersion
} from "../services/requirementsEngine";
import { createApiRateLimiter } from "../services/securityEngine";
import {
  type AuthenticatedRequest,
  type DomainRouteContext,
  resolveRouteErrorStatus
} from "./routeContext";

/**
 * Modul 4A: Initiativportfölj, härledd påverkan, skärningspunkter & kravbibliotek (Zon 4).
 */
export function createInitiativesAndRequirementsRouter(ctx: DomainRouteContext): Router {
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
      const { title, requirementText, area, mustOrShould, deliveryForms, leveransformer, initiativeId, createdBy } =
        req.body || {};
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

  return router;
}
