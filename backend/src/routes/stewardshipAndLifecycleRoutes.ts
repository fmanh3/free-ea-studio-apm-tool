import crypto from "crypto";
import { Router } from "express";
import {
  type AuthenticatedRequest,
  DomainRouteContext,
  requirePermission,
  resolveRouteErrorStatus,
  sendRouteError
} from "./routeContext";
import {
  createPortfolioRepo,
  type PortfolioObsolescenceRecord,
  type PortfolioReplacementCandidateRecord
} from "../db/repos/portfolioRepo";
import { createGraphRepo } from "../db/repos/graphRepo";
import {
  buildTechnicalObjectPortfolio,
  reviewTechnicalObjectRelationsInDb
} from "../services/technicalPortfolioEngine";
import { buildCrossMatrix, MatrixPresetId } from "../services/matrixEngine";
import {
  buildAppVersionBindingRecord,
  buildComponentVersionRecord,
  buildLifecycleHorizonReport,
  syncEndOfLifeProducts
} from "../services/lifecycleEngine";
import {
  buildStewardshipAndQualitySummary,
  confirmNodeStewardshipSealInDb,
  flagNodeStewardshipReviewInDb
} from "../services/sealEngine";
import {
  analyzeIntegrationsAndExternalFlows,
  ingestDiscoveredNetworkFlow
} from "../services/integrationAnalysis";
import {
  acknowledgeHorizonAlertInDb,
  getHorizonAlertsSnapshotInDb,
  runEcosystemHorizonScanInDb
} from "../services/horizonEngine";
import {
  CAPABILITY_CATEGORIES,
  CAPABILITY_PERSPECTIVES,
  isCapabilityCoverageStatusDto,
  type CapabilityCategory,
  type CapabilityPerspective
} from "../types/coreTypes";
import {
  type CapabilityLinkInput,
  addUnmappedCapabilityFindingInDb,
  createCapabilityInDb,
  deleteCapabilityInDb,
  deleteUnmappedCapabilityFindingInDb,
  getCapabilityPortfolioMapInDb,
  linkObjectToCapabilityInDb,
  overrideOrResetObjectLifecycleInDb,
  unlinkEdgeFromCapabilityInDb,
  updateCapabilityInDb
} from "../services/capabilityMapEngine";
import { authorizeHumanGovernanceDecision, createApiRateLimiter } from "../services/securityEngine";

export function createStewardshipAndLifecycleRouter(ctx: DomainRouteContext): Router {
  const router = Router();
  router.use(createApiRateLimiter());

  router.get("/api/matrix", requirePermission("apm.read"), async (req, res) => {
    try {
      const portfolioRepo = createPortfolioRepo(ctx.requireDb());
      const { nodes, edges } = await ctx.getActiveGraphData();
      const [versions, bindings] = await Promise.all([
        portfolioRepo.listComponentVersions(),
        portfolioRepo.listObjectComponentVersions()
      ]);
      const preset = (typeof req.query.preset === "string" ? req.query.preset : "app_x_capability") as MatrixPresetId;
      const rowType = typeof req.query.rowType === "string" ? req.query.rowType : undefined;
      const colType = typeof req.query.colType === "string" ? req.query.colType : undefined;
      const transpose = req.query.transpose === "true" || req.query.transpose === "1";
      const gapsFirst = req.query.gapsFirst !== "false" && req.query.gapsFirst !== "0";
      const domainId = typeof req.query.domainId === "string" ? req.query.domainId : undefined;
      const matrix = buildCrossMatrix(nodes, edges, {
        preset,
        rowType,
        colType,
        transpose,
        gapsFirst,
        domainId,
        versions,
        bindings
      });
      res.json(matrix);
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/lifecycle/horizon", requirePermission("apm.read"), async (_req, res) => {
    try {
      const portfolioRepo = createPortfolioRepo(ctx.requireDb());
      const [{ nodes, edges }, versions, bindings] = await Promise.all([
        ctx.getActiveGraphData(),
        portfolioRepo.listComponentVersions(),
        portfolioRepo.listObjectComponentVersions()
      ]);
      res.json(buildLifecycleHorizonReport(nodes, edges, new Date(), versions, bindings));
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/lifecycle/sync", requirePermission("apm.write"), async (req, res) => {
    try {
      const portfolioRepo = createPortfolioRepo(ctx.requireDb());
      const [{ nodes }, versions] = await Promise.all([
        ctx.getActiveGraphData(),
        portfolioRepo.listComponentVersions()
      ]);
      const slug = typeof req.body?.slug === "string" ? req.body.slug : undefined;
      const result = await syncEndOfLifeProducts(nodes, slug, versions);
      if (result.updatedCount > 0) {
        await portfolioRepo.upsertComponentVersionsBatch(result.versions);
      }
      res.json(result);
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/lifecycle/versions", requirePermission("apm.write"), async (req, res) => {
    try {
      const { componentId, versionCycle } = req.body || {};
      if (!componentId || !versionCycle) {
        return res.status(400).json({ error: "componentId och versionCycle krävs." });
      }
      const portfolioRepo = createPortfolioRepo(ctx.requireDb());
      const record = buildComponentVersionRecord(req.body);
      const saved = await portfolioRepo.upsertComponentVersion(record);
      res.json(saved);
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/lifecycle/bindings", requirePermission("apm.read"), async (req, res) => {
    try {
      const portfolioRepo = createPortfolioRepo(ctx.requireDb());
      const objectId =
        typeof req.query.objectId === "string" && req.query.objectId.trim()
          ? req.query.objectId.trim()
          : typeof req.query.appId === "string" && req.query.appId.trim()
          ? req.query.appId.trim()
          : undefined;
      const objectType =
        req.query.objectType === "Applikation" || req.query.objectType === "Service"
          ? req.query.objectType
          : undefined;
      const componentId =
        typeof req.query.componentId === "string" && req.query.componentId.trim()
          ? req.query.componentId.trim()
          : undefined;
      res.json(await portfolioRepo.listObjectComponentVersions({ objectId, objectType, componentId }));
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/lifecycle/bindings", requirePermission("apm.write"), async (req, res) => {
    try {
      const body = (req.body || {}) as {
        id?: string;
        appId?: string;
        objectId?: string;
        objectType?: "Applikation" | "Service";
        componentId?: string;
        versionId?: string;
        notes?: string;
      };
      const targetId = String(body.objectId || body.appId || "").trim();
      const componentId = String(body.componentId || "").trim();
      if (!targetId || !componentId) {
        return res.status(400).json({ error: "objectId (eller appId) och componentId krävs." });
      }
      if (body.objectType !== undefined && body.objectType !== "Applikation" && body.objectType !== "Service") {
        return res.status(400).json({ error: "objectType måste vara 'Applikation' eller 'Service'." });
      }
      const db = ctx.requireDb();
      const portfolioRepo = createPortfolioRepo(db);
      const graphRepo = createGraphRepo(db);
      const targetNode = await graphRepo.getNodeById(targetId);
      if (!targetNode) {
        return res.status(404).json({ error: `Objekt '${targetId}' hittades inte.` });
      }
      if (targetNode.node.type !== "Applikation" && targetNode.node.type !== "Service") {
        return res.status(400).json({
          error: `Endast Applikation eller Service kan bindas till komponentversion (ej '${targetNode.node.type}').`
        });
      }
      const resolvedType = body.objectType ?? targetNode.node.type;
      const record = buildAppVersionBindingRecord(
        targetId,
        componentId,
        body.versionId ? String(body.versionId) : undefined,
        body.notes,
        body.id,
        resolvedType
      );
      const saved = await portfolioRepo.upsertObjectComponentVersion({
        id: record.id,
        objectId: targetId,
        objectType: resolvedType,
        componentId,
        versionId: record.versionId,
        notes: record.notes
      });
      res.json(saved);
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.delete("/api/lifecycle/bindings/:id", requirePermission("apm.write"), async (req, res) => {
    try {
      const deleted = await createPortfolioRepo(ctx.requireDb()).deleteObjectComponentVersion(req.params.id);
      if (!deleted) {
        return res.status(404).json({ error: `Versionsbindning '${req.params.id}' hittades inte.` });
      }
      res.json({ success: true, deletedId: req.params.id });
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/stewardship", requirePermission("apm.read"), async (req, res) => {
    try {
      const portfolioRepo = createPortfolioRepo(ctx.requireDb());
      const [{ nodes, edges }, versions, bindings] = await Promise.all([
        ctx.getActiveGraphData(),
        portfolioRepo.listComponentVersions(),
        portfolioRepo.listObjectComponentVersions()
      ]);
      const teamId = typeof req.query.teamId === "string" ? req.query.teamId : undefined;
      res.json(buildStewardshipAndQualitySummary(nodes, edges, teamId, { versions, bindings }));
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/stewardship/:nodeId/confirm", requirePermission("apm.govern"), async (req: AuthenticatedRequest, res) => {
    try {
      const auth = authorizeHumanGovernanceDecision({
        user: req.user,
        nodeEnv: ctx.nodeEnv ?? process.env.NODE_ENV
      });
      if (!auth.allowed) {
        return res.status(auth.statusCode).json({ error: auth.error });
      }
      const updated = await confirmNodeStewardshipSealInDb(ctx.requireDb(), {
        nodeId: req.params.nodeId,
        reviewerName: auth.reviewerName,
        reviewerEmail: auth.reviewerEmail
      });
      res.json({ success: true, node: updated });
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/stewardship/:nodeId/flag", requirePermission("apm.write"), async (req: AuthenticatedRequest, res) => {
    try {
      const reason = req.body?.reason || "Behöver förvaltningskontroll";
      const flaggedBy = req.body?.flaggedBy || req.user?.name || "Arkitekt";
      const updated = await flagNodeStewardshipReviewInDb(ctx.requireDb(), {
        nodeId: req.params.nodeId,
        reason,
        flaggedBy
      });
      res.json({ success: true, node: updated });
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/integrations/analysis", requirePermission("apm.read"), async (_req, res) => {
    try {
      const { nodes, edges } = await ctx.getActiveGraphData();
      res.json(analyzeIntegrationsAndExternalFlows(nodes, edges));
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/integrations/discover", requirePermission("apm.write"), async (req, res) => {
    try {
      const { sourceName, targetName } = req.body || {};
      if (!sourceName || !targetName) {
        return res.status(400).json({ error: "sourceName och targetName krävs." });
      }
      ctx.requireDb();
      res.json(await ingestDiscoveredNetworkFlow(ctx.graphStoreAdapter, req.body));
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/horizon/alerts", requirePermission("apm.read"), async (_req, res) => {
    try {
      res.json(await getHorizonAlertsSnapshotInDb(ctx.requireDb()));
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/horizon/scan", requirePermission("apm.write"), async (req, res) => {
    try {
      const report = await runEcosystemHorizonScanInDb(ctx.requireDb(), {
        categories: req.body?.categories,
        minSeverity: req.body?.minSeverity,
        applyGovernanceEffects: req.body?.applyGovernanceEffects !== false,
        customSignals: req.body?.customSignals
      });
      res.json(report);
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/horizon/alerts/:id/acknowledge", requirePermission("apm.write"), async (req: AuthenticatedRequest, res) => {
    try {
      const reviewer = req.body?.reviewerName || req.user?.name || "Arkitekt";
      const updated = await acknowledgeHorizonAlertInDb(ctx.requireDb(), req.params.id, reviewer, req.body?.note);
      res.json({ success: true, alert: updated });
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/portfolio/obsolescence", requirePermission("apm.read"), async (_req, res) => {
    try {
      res.json(await createPortfolioRepo(ctx.requireDb()).listObsolescenceRecords());
    } catch (err: unknown) {
      sendRouteError(res, err, "GET /api/portfolio/obsolescence");
    }
  });

  router.post("/api/portfolio/obsolescence", requirePermission("apm.write"), async (req, res) => {
    try {
      const item = (req.body || {}) as Partial<PortfolioObsolescenceRecord>;
      if (!item.name) return res.status(400).json({ error: "Komponentnamn saknas." });
      const record: PortfolioObsolescenceRecord = {
        ...item,
        id: item.id || `obs-${crypto.randomUUID().split("-")[0]}`,
        name: String(item.name)
      };
      res.json(await createPortfolioRepo(ctx.requireDb()).upsertObsolescenceRecord(record));
    } catch (err: unknown) {
      sendRouteError(res, err, "POST /api/portfolio/obsolescence");
    }
  });

  router.get("/api/portfolio/replacements", requirePermission("apm.read"), async (_req, res) => {
    try {
      res.json(await createPortfolioRepo(ctx.requireDb()).listReplacementCandidates());
    } catch (err: unknown) {
      sendRouteError(res, err, "GET /api/portfolio/replacements");
    }
  });

  router.post("/api/portfolio/replacements", requirePermission("apm.write"), async (req, res) => {
    try {
      const item = (req.body || {}) as Partial<PortfolioReplacementCandidateRecord>;
      if (!item.id && !item.name) return res.status(400).json({ error: "Ogiltig ersättningskandidat." });
      const record: PortfolioReplacementCandidateRecord = {
        ...item,
        id: item.id || `rep-${crypto.randomUUID().split("-")[0]}`,
        name: String(item.name || item.id)
      };
      res.json(await createPortfolioRepo(ctx.requireDb()).upsertReplacementCandidate(record));
    } catch (err: unknown) {
      sendRouteError(res, err, "POST /api/portfolio/replacements");
    }
  });

  router.get("/api/portfolio/technical-objects", requirePermission("apm.read"), async (req, res) => {
    try {
      const graphRepo = createGraphRepo(ctx.requireDb());
      const [{ nodes, edges }, reviews] = await Promise.all([
        graphRepo.getGraph(),
        graphRepo.listRelationReviews()
      ]);
      const capSupport =
        req.query.capabilitySupport === "with" || req.query.capabilitySupport === "without"
          ? req.query.capabilitySupport
          : "all";
      res.json(
        buildTechnicalObjectPortfolio(nodes, edges, reviews, {
          type: typeof req.query.type === "string" ? req.query.type : undefined,
          q: typeof req.query.q === "string" ? req.query.q : undefined,
          reviewStatus: typeof req.query.reviewStatus === "string" ? req.query.reviewStatus : undefined,
          capabilitySupport: capSupport,
          domainId: typeof req.query.domainId === "string" ? req.query.domainId : undefined,
          portfolioAction: typeof req.query.portfolioAction === "string" ? req.query.portfolioAction : undefined,
          deliveryModel: typeof req.query.deliveryModel === "string" ? req.query.deliveryModel : undefined,
          technicalControl: typeof req.query.technicalControl === "string" ? req.query.technicalControl : undefined
        })
      );
    } catch (err: unknown) {
      sendRouteError(res, err, "GET /api/portfolio/technical-objects");
    }
  });

  router.post("/api/portfolio/technical-objects/:id/review-relations", requirePermission("apm.govern"), async (req: AuthenticatedRequest, res) => {
    try {
      const auth = authorizeHumanGovernanceDecision({
        user: req.user,
        nodeEnv: ctx.nodeEnv ?? process.env.NODE_ENV
      });
      if (!auth.allowed) {
        return res.status(auth.statusCode).json({ error: auth.error });
      }
      const note = typeof req.body?.note === "string" ? req.body.note.trim() || null : null;
      const result = await reviewTechnicalObjectRelationsInDb(ctx.requireDb(), {
        objectId: req.params.id,
        reviewedBy: auth.reviewerName,
        note
      });
      res.json({ success: true, ...result });
    } catch (err: unknown) {
      sendRouteError(res, err, "POST /api/portfolio/technical-objects/:id/review-relations");
    }
  });

  router.get("/api/capabilities/map", requirePermission("apm.read"), async (req, res) => {
    try {
      const db = ctx.requireDb();
      const levelRaw = req.query.level !== undefined ? Number(req.query.level) : undefined;
      if (levelRaw !== undefined && (!Number.isInteger(levelRaw) || levelRaw < 1)) {
        return res.status(400).json({ error: `Ogiltig förmågenivå '${String(req.query.level)}' (måste vara heltal >= 1).` });
      }
      const perspectiveRaw = typeof req.query.perspective === "string" ? req.query.perspective.trim() : undefined;
      if (perspectiveRaw && !(CAPABILITY_PERSPECTIVES as readonly string[]).includes(perspectiveRaw)) {
        return res.status(400).json({ error: `Ogiltigt förmågeperspektiv '${perspectiveRaw}'.` });
      }
      const categoryRaw = typeof req.query.capabilityCategory === "string" ? req.query.capabilityCategory.trim() : undefined;
      if (categoryRaw && !(CAPABILITY_CATEGORIES as readonly string[]).includes(categoryRaw)) {
        return res.status(400).json({ error: `Ogiltig förmågekategori '${categoryRaw}'.` });
      }
      const coverageRaw = typeof req.query.coverageStatus === "string" ? req.query.coverageStatus : undefined;
      if (coverageRaw !== undefined && !isCapabilityCoverageStatusDto(coverageRaw)) {
        return res.status(400).json({ error: `Ogiltig täckningsstatus '${coverageRaw}'.` });
      }
      const isDraftFilter =
        req.query.isDraft === "true" || req.query.isDraft === "1"
          ? true
          : req.query.isDraft === "false" || req.query.isDraft === "0"
          ? false
          : undefined;
      const report = await getCapabilityPortfolioMapInDb(db, {
        domainId: typeof req.query.domainId === "string" && req.query.domainId.trim() ? req.query.domainId.trim() : undefined,
        level: levelRaw,
        perspective: perspectiveRaw as CapabilityPerspective | undefined,
        capabilityCategory: categoryRaw as CapabilityCategory | undefined,
        isDraft: isDraftFilter,
        coverageStatus: coverageRaw,
        strategicType:
          typeof req.query.strategicType === "string" && req.query.strategicType.trim()
            ? req.query.strategicType.trim()
            : undefined,
        q: typeof req.query.q === "string" ? req.query.q : undefined,
        onlyOverridden: req.query.onlyOverridden === "true" || req.query.onlyOverridden === "1"
      });
      res.json(report);
    } catch (err: unknown) {
      sendRouteError(res, err, "GET /api/capabilities/map");
    }
  });

  router.post("/api/capabilities", requirePermission("apm.write"), async (req, res) => {
    try {
      const result = await createCapabilityInDb(ctx.requireDb(), req.body || {});
      res.status(201).json(result);
    } catch (err: unknown) {
      sendRouteError(res, err, "POST /api/capabilities");
    }
  });

  router.put("/api/capabilities/:id", requirePermission("apm.write"), async (req, res) => {
    try {
      const result = await updateCapabilityInDb(ctx.requireDb(), req.params.id, req.body || {});
      res.json(result);
    } catch (err: unknown) {
      sendRouteError(res, err, "PUT /api/capabilities/:id");
    }
  });

  router.delete("/api/capabilities/:id", requirePermission("apm.write"), async (req, res) => {
    try {
      const result = await deleteCapabilityInDb(ctx.requireDb(), req.params.id);
      res.json({ success: true, ...result });
    } catch (err: unknown) {
      sendRouteError(res, err, "DELETE /api/capabilities/:id");
    }
  });

  router.post("/api/capabilities/:id/links", requirePermission("apm.write"), async (req, res) => {
    try {
      const body = (req.body || {}) as Partial<CapabilityLinkInput> & {
        id?: string;
        unmappedSourceName?: string;
        note?: string;
      };
      if (!body.objectId && body.unmappedSourceName) {
        const result = await addUnmappedCapabilityFindingInDb(ctx.requireDb(), req.params.id, {
          id: body.id,
          unmappedSourceName: String(body.unmappedSourceName),
          note: body.note ?? null
        });
        return res.status(201).json(result);
      }
      const result = await linkObjectToCapabilityInDb(ctx.requireDb(), req.params.id, {
        objectId: String(body.objectId || ""),
        relationType: (body.relationType || "REALISES") as CapabilityLinkInput["relationType"]
      });
      res.status(201).json(result);
    } catch (err: unknown) {
      sendRouteError(res, err, "POST /api/capabilities/:id/links");
    }
  });

  router.get("/api/capabilities/:id/unmapped-findings", requirePermission("apm.read"), async (req, res) => {
    try {
      const findings = await createGraphRepo(ctx.requireDb()).listUnmappedCapabilityFindings({
        capabilityId: req.params.id
      });
      res.json({ findings });
    } catch (err: unknown) {
      sendRouteError(res, err, "GET /api/capabilities/:id/unmapped-findings");
    }
  });

  router.post("/api/capabilities/:id/unmapped-findings", requirePermission("apm.write"), async (req, res) => {
    try {
      const body = (req.body || {}) as { id?: string; unmappedSourceName?: string; note?: string | null };
      const result = await addUnmappedCapabilityFindingInDb(ctx.requireDb(), req.params.id, {
        id: body.id,
        unmappedSourceName: String(body.unmappedSourceName || ""),
        note: body.note ?? null
      });
      res.status(201).json(result);
    } catch (err: unknown) {
      sendRouteError(res, err, "POST /api/capabilities/:id/unmapped-findings");
    }
  });

  router.delete("/api/capabilities/:id/unmapped-findings/:findingId", requirePermission("apm.write"), async (req, res) => {
    try {
      const result = await deleteUnmappedCapabilityFindingInDb(
        ctx.requireDb(),
        req.params.id,
        req.params.findingId
      );
      res.json({ success: true, ...result });
    } catch (err: unknown) {
      sendRouteError(res, err, "DELETE /api/capabilities/:id/unmapped-findings/:findingId");
    }
  });

  router.delete("/api/capabilities/:id/links/:edgeId", requirePermission("apm.write"), async (req, res) => {
    try {
      const result = await unlinkEdgeFromCapabilityInDb(ctx.requireDb(), req.params.id, req.params.edgeId);
      res.json({ success: true, ...result });
    } catch (err: unknown) {
      sendRouteError(res, err, "DELETE /api/capabilities/:id/links/:edgeId");
    }
  });

  router.patch("/api/capabilities/objects/:objectId/lifecycle", requirePermission("apm.write"), async (req: AuthenticatedRequest, res) => {
    try {
      const actor = req.user?.email || req.user?.name || "Arkitekt";
      const result = await overrideOrResetObjectLifecycleInDb(
        ctx.requireDb(),
        req.params.objectId,
        req.body || {},
        actor
      );
      res.json({ success: true, ...result });
    } catch (err: unknown) {
      sendRouteError(res, err, "PATCH /api/capabilities/objects/:objectId/lifecycle");
    }
  });

  return router;
}
