import { Router } from "express";
import {
  AuthenticatedRequest,
  DomainRouteContext,
  requireAnyPermission,
  requirePermission,
  resolveRouteErrorStatus
} from "./routeContext";
import { createApiRateLimiter } from "../services/securityEngine";
import { createGraphRepo } from "../db/repos/graphRepo";
import { createGovernanceRepo } from "../db/repos/governanceRepo";
import {
  clearAllDomainDataPreservingIamInTx,
  inspectDomainVsIamCounts
} from "../db/portableSnapshot";
import { executeLandscapeWorkbookIngestInDb } from "../services/landscapeWorkbookIngestEngine";
import type { LandscapeWorkbookProfile } from "../services/landscapeWorkbookTypes";
import { parseXlsxWorkbook, type ParsedXlsxWorkbook } from "../services/xlsxGridReader";
import {
  buildEntraSsoOverview,
  ingestEntraApplications,
  SAMPLE_ENTRA_APP_DUMP
} from "../services/entraIngestEngine";
import {
  SAMPLE_MANIFEST_PRESETS,
  scanAndIngestVersions
} from "../services/versionDiscoveryEngine";
import {
  assignProductDomainBulk,
  buildCrossDomainSeamsAndOverlap,
  buildProductDomainPortfolio
} from "../services/productDomainEngine";
import { listInitiativesRecordsInDb } from "../services/initiativesEngine";
import { loadLifecycleVersionsAndBindingsInDb } from "../services/lifecycleEngine";
import {
  buildInformationHierarchyReport,
  getObjectContractTemplate,
  listObjectContractTemplates
} from "../services/dataQualityEngine";
import {
  buildDataQualityAndLeverageReport,
  buildQuestionRegistryReport,
  getQuestionDetailById
} from "../services/questionRegistryEngine";

export function createDomainIngestAndQualityRouter(ctx: DomainRouteContext): Router {
  const router = Router();
  router.use(createApiRateLimiter());

  router.get("/api/ingest/entra-overview", requirePermission("apm.read"), async (_req, res) => {
    try {
      const { nodes } = await ctx.getActiveGraphData();
      res.json(buildEntraSsoOverview(nodes));
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/ingest/entra-apps", requirePermission("apm.write"), async (req, res) => {
    try {
      const db = ctx.requireDb();
      const entries = Array.isArray(req.body?.entries) ? req.body.entries : SAMPLE_ENTRA_APP_DUMP;
      const dryRun = req.body?.dryRun !== undefined ? Boolean(req.body.dryRun) : true;
      const result = await ingestEntraApplications(ctx.graphStoreAdapter, entries, {
        dryRun,
        agentSource: req.body?.agentSource || "Entra ID Ingest API",
        sqlDb: db
      });
      res.json(result);
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post(
    "/api/ingest/landscape-workbook",
    requireAnyPermission(["apm.write", "instance.admin"]),
    async (req, res) => {
    try {
      const db = ctx.requireDb();
      const authReq = req as AuthenticatedRequest;
      const body = (req.body || {}) as {
        xlsxBase64?: unknown;
        workbook?: ParsedXlsxWorkbook;
        profile?: LandscapeWorkbookProfile;
        dryRun?: unknown;
        mode?: unknown;
        confirmProductionReplace?: unknown;
        batchTitle?: unknown;
      };

      const dryRun = body.dryRun !== undefined ? Boolean(body.dryRun) : true;
      const mode = body.mode === "replace_domain_keep_iam" ? "replace_domain_keep_iam" : "merge";

      if (mode === "replace_domain_keep_iam" && !dryRun) {
        const isAdmin = Boolean(authReq.authz?.isRoot || authReq.authz?.permissions.has("instance.admin"));
        if (!isAdmin || !authReq.user || authReq.user.scope === "mcp") {
          return res.status(403).json({
            error: "Åtkomst nekad: behörigheten 'instance.admin' (mänsklig session) krävs för att ersätta domändata."
          });
        }
      }

      if (!body.profile || typeof body.profile !== "object" || !body.profile.profileName) {
        return res.status(400).json({ error: "En giltig mappningsprofil ('profile') krävs." });
      }

      let workbook: ParsedXlsxWorkbook;
      if (typeof body.xlsxBase64 === "string" && body.xlsxBase64.trim().length > 0) {
        workbook = parseXlsxWorkbook(Buffer.from(body.xlsxBase64, "base64"));
      } else if (body.workbook && Array.isArray(body.workbook.sheetOrder) && body.workbook.sheets) {
        workbook = body.workbook;
      } else {
        return res.status(400).json({ error: "Ange antingen 'xlsxBase64' eller ett parsat 'workbook'-objekt." });
      }

      const appEnv = process.env.APP_ENV || ctx.nodeEnv;
      const report = await executeLandscapeWorkbookIngestInDb(db, workbook, body.profile, {
        dryRun,
        mode,
        appEnv,
        confirmProductionReplace: Boolean(body.confirmProductionReplace),
        batchTitle: typeof body.batchTitle === "string" ? body.batchTitle : undefined,
        agentSource: authReq.user?.email ? `Landskapsimport (${authReq.user.email})` : "Landskapsimport API",
        inspectBeforeCounts: inspectDomainVsIamCounts,
        clearDomainInTx: clearAllDomainDataPreservingIamInTx
      });

      res.json(report);
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/ingest/version-presets", requirePermission("apm.read"), (_req, res) => {
    res.json({ presets: SAMPLE_MANIFEST_PRESETS });
  });

  router.post("/api/ingest/version-scan", requirePermission("apm.write"), async (req, res) => {
    try {
      const db = ctx.requireDb();
      const { targetObjectId, artifacts, cloudRuntime } = req.body || {};
      if (!targetObjectId) {
        return res.status(400).json({ error: "targetObjectId krävs för versionsskanning." });
      }
      const dryRun = req.body?.dryRun !== undefined ? Boolean(req.body.dryRun) : true;
      const report = await scanAndIngestVersions(ctx.graphStoreAdapter, {
        targetObjectId,
        artifacts,
        cloudRuntime,
        dryRun,
        sqlDb: db
      });
      res.json(report);
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/product-domains", requirePermission("apm.read"), async (req, res) => {
    try {
      const db = ctx.requireDb();
      const [{ nodes, edges }, initiatives, { versions, bindings }] = await Promise.all([
        ctx.getActiveGraphData(),
        listInitiativesRecordsInDb(db),
        loadLifecycleVersionsAndBindingsInDb(db)
      ]);
      const domainId = typeof req.query.domainId === "string" ? req.query.domainId : undefined;
      const includeDescendants = req.query.includeDescendants !== "false";
      res.json(
        buildProductDomainPortfolio(nodes, edges, {
          domainId,
          includeDescendants,
          initiatives,
          versions,
          bindings
        })
      );
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/product-domains/cross-seams", requirePermission("apm.read"), async (req, res) => {
    try {
      const { nodes, edges } = await ctx.getActiveGraphData();
      const domainId = typeof req.query.domainId === "string" ? req.query.domainId : undefined;
      res.json(buildCrossDomainSeamsAndOverlap(nodes, edges, domainId));
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/product-domains/assign", requirePermission("apm.write"), async (req, res) => {
    try {
      ctx.requireDb();
      const assignments = Array.isArray(req.body?.assignments) ? req.body.assignments : [];
      const result = await assignProductDomainBulk(ctx.graphStoreAdapter, assignments);
      res.json({ success: true, ...result });
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/questions", requirePermission("apm.read"), async (req, res) => {
    try {
      const { nodes, edges } = await ctx.getActiveGraphData();
      const personas =
        typeof req.query.persona === "string" && req.query.persona.trim()
          ? req.query.persona.split(",").map(s => s.trim())
          : undefined;
      const themeId = typeof req.query.themeId === "string" ? req.query.themeId : undefined;
      res.json(buildQuestionRegistryReport(nodes, edges, { personas, themeId }));
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/questions/:id", requirePermission("apm.read"), async (req, res) => {
    try {
      const { nodes, edges } = await ctx.getActiveGraphData();
      const detail = getQuestionDetailById(req.params.id, nodes, edges);
      if (!detail) {
        return res.status(404).json({ error: `Fråge-ID '${req.params.id}' finns inte i katalogen.` });
      }
      res.json(detail);
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/information/hierarchy", requirePermission("apm.read"), async (_req, res) => {
    try {
      const [{ nodes, edges }, plannedTransitions] = await Promise.all([
        ctx.getActiveGraphData(),
        ctx.getPlannedMastershipTransitions ? ctx.getPlannedMastershipTransitions() : Promise.resolve([])
      ]);
      res.json(buildInformationHierarchyReport(nodes, edges, undefined, plannedTransitions));
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/data-quality", requirePermission("apm.read"), async (_req, res) => {
    try {
      const db = ctx.requireDb();
      const [{ nodes, edges }, relationReviews, qualityExceptions] = await Promise.all([
        ctx.getActiveGraphData(),
        createGraphRepo(db).listRelationReviews(),
        createGovernanceRepo(db).listQualityExceptions()
      ]);
      res.json(buildDataQualityAndLeverageReport(nodes, edges, { relationReviews, qualityExceptions }));
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/data-quality/templates", requirePermission("apm.read"), (_req, res) => {
    res.json({ templates: listObjectContractTemplates() });
  });

  router.get("/api/data-quality/templates/:objectType", requirePermission("apm.read"), (req, res) => {
    const tpl = getObjectContractTemplate(req.params.objectType);
    if (!tpl) {
      return res.status(404).json({ error: `Ingen kontraktsmall för '${req.params.objectType}'.` });
    }
    res.json(tpl);
  });

  return router;
}
