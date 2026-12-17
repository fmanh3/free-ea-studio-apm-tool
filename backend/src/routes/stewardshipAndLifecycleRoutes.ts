import { Router } from "express";
import type { EAEdge, EANode } from "../types/coreTypes";
import { type AuthenticatedRequest, DomainRouteContext, resolveRouteErrorStatus } from "./routeContext";
import { bindTransactionAsDatabase } from "../db/database";
import { createGovernanceRepo } from "../db/repos/governanceRepo";
import { createGraphRepo } from "../db/repos/graphRepo";
import { buildCrossMatrix, MatrixPresetId } from "../services/matrixEngine";
import {
  buildAppVersionBindingRecord,
  buildComponentVersionRecord,
  buildLifecycleHorizonReport,
  syncEndOfLifeProducts
} from "../services/lifecycleEngine";
import {
  buildStewardshipAndQualitySummary,
  confirmNodeStewardshipSeal,
  flagNodeStewardshipReview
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
import { authorizeHumanGovernanceDecision, createApiRateLimiter } from "../services/securityEngine";

export function createStewardshipAndLifecycleRouter(ctx: DomainRouteContext): Router {
  const router = Router();
  router.use(createApiRateLimiter());

  router.get("/api/matrix", async (req, res) => {
    try {
      const repos = ctx.getRepos();
      const { nodes, edges } = await ctx.getActiveGraphData();
      const [versions, bindings] = await Promise.all([
        repos.portfolio.listComponentVersions(),
        repos.portfolio.listReplacements()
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

  router.get("/api/lifecycle/horizon", async (_req, res) => {
    try {
      const repos = ctx.getRepos();
      const [{ nodes, edges }, versions, bindings] = await Promise.all([
        ctx.getActiveGraphData(),
        repos.portfolio.listComponentVersions(),
        repos.portfolio.listReplacements()
      ]);
      res.json(buildLifecycleHorizonReport(nodes, edges, new Date(), versions, bindings));
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/lifecycle/sync", async (req, res) => {
    try {
      const repos = ctx.getRepos();
      const [{ nodes }, versions] = await Promise.all([
        ctx.getActiveGraphData(),
        repos.portfolio.listComponentVersions()
      ]);
      const slug = typeof req.body?.slug === "string" ? req.body.slug : undefined;
      const result = await syncEndOfLifeProducts(nodes, slug, versions);
      if (result.updatedCount > 0) {
        await repos.portfolio.upsertComponentVersionsBatch(result.versions);
      }
      res.json(result);
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/lifecycle/versions", async (req, res) => {
    try {
      const { componentId, versionCycle } = req.body || {};
      if (!componentId || !versionCycle) {
        return res.status(400).json({ error: "componentId och versionCycle krävs." });
      }
      const repos = ctx.getRepos();
      const record = buildComponentVersionRecord(req.body);
      const saved = await repos.portfolio.upsertComponentVersion(record);
      res.json(saved);
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/lifecycle/bindings", async (req, res) => {
    try {
      const { appId, componentId, versionId, notes } = req.body || {};
      if (!appId || !componentId) {
        return res.status(400).json({ error: "appId och componentId krävs." });
      }
      const repos = ctx.getRepos();
      const record = buildAppVersionBindingRecord(
        String(appId),
        String(componentId),
        versionId ? String(versionId) : undefined,
        notes
      );
      const saved = await repos.portfolio.upsertReplacement(record);
      res.json(saved);
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/stewardship", async (req, res) => {
    try {
      const repos = ctx.getRepos();
      const [{ nodes, edges }, versions, bindings] = await Promise.all([
        ctx.getActiveGraphData(),
        repos.portfolio.listComponentVersions(),
        repos.portfolio.listReplacements()
      ]);
      const teamId = typeof req.query.teamId === "string" ? req.query.teamId : undefined;
      res.json(buildStewardshipAndQualitySummary(nodes, edges, teamId, { versions, bindings }));
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/stewardship/:nodeId/confirm", async (req: AuthenticatedRequest, res) => {
    try {
      const auth = authorizeHumanGovernanceDecision({
        user: req.user,
        nodeEnv: ctx.nodeEnv ?? process.env.NODE_ENV
      });
      if (!auth.allowed) {
        return res.status(auth.statusCode).json({ error: auth.error });
      }
      const db = ctx.requireDb();
      const updated = await db.withTransaction(async tx => {
        const txDb = bindTransactionAsDatabase(tx, db.dialect);
        const txGraph = createGraphRepo(txDb);
        const txGov = createGovernanceRepo(txDb);
        const adapter = {
          getGraph: () => txGraph.getGraph(),
          upsertNode: async (n: EANode) => (await txGraph.upsertNode(n)).node,
          deleteNode: async (id: string) => {
            await txGraph.deleteNode(id);
          },
          upsertEdge: async (e: EAEdge) => (await txGraph.upsertEdge(e)).edge,
          deleteEdge: async (id: string) => {
            await txGraph.deleteEdge(id);
          }
        };
        const resNode = await confirmNodeStewardshipSeal(adapter, req.params.nodeId, auth.reviewerName);
        const confirmedAt = resNode.confirmedAt || new Date().toISOString();
        await txGov.upsertQualitySeal({
          nodeId: resNode.id,
          status: "Bekräftad",
          confirmedBy: auth.reviewerName,
          confirmedByEmail: auth.reviewerEmail,
          confirmedAt,
          needsReview: false
        });
        return resNode;
      });
      res.json({ success: true, node: updated });
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/stewardship/:nodeId/flag", async (req: AuthenticatedRequest, res) => {
    try {
      const reason = req.body?.reason || "Behöver förvaltningskontroll";
      const flaggedBy = req.body?.flaggedBy || req.user?.name || "Arkitekt";
      const db = ctx.requireDb();
      const updated = await db.withTransaction(async tx => {
        const txDb = bindTransactionAsDatabase(tx, db.dialect);
        const txGraph = createGraphRepo(txDb);
        const txGov = createGovernanceRepo(txDb);
        const adapter = {
          getGraph: () => txGraph.getGraph(),
          upsertNode: async (n: EANode) => (await txGraph.upsertNode(n)).node,
          deleteNode: async (id: string) => {
            await txGraph.deleteNode(id);
          },
          upsertEdge: async (e: EAEdge) => (await txGraph.upsertEdge(e)).edge,
          deleteEdge: async (id: string) => {
            await txGraph.deleteEdge(id);
          }
        };
        const flagged = await flagNodeStewardshipReview(adapter, req.params.nodeId, reason, flaggedBy);
        await txGov.breakQualitySeal(flagged.id, flaggedBy, reason);
        return flagged;
      });
      res.json({ success: true, node: updated });
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/integrations/analysis", async (_req, res) => {
    try {
      const { nodes, edges } = await ctx.getActiveGraphData();
      res.json(analyzeIntegrationsAndExternalFlows(nodes, edges));
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/integrations/discover", async (req, res) => {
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

  router.get("/api/horizon/alerts", async (_req, res) => {
    try {
      res.json(await getHorizonAlertsSnapshotInDb(ctx.requireDb()));
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/horizon/scan", async (req, res) => {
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

  router.post("/api/horizon/alerts/:id/acknowledge", async (req: AuthenticatedRequest, res) => {
    try {
      const reviewer = req.body?.reviewerName || req.user?.name || "Arkitekt";
      const updated = await acknowledgeHorizonAlertInDb(ctx.requireDb(), req.params.id, reviewer, req.body?.note);
      res.json({ success: true, alert: updated });
    } catch (err: unknown) {
      res.status(resolveRouteErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  return router;
}
