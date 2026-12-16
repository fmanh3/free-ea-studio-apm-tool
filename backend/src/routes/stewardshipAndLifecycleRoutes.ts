import { Router, Request } from "express";
import { DomainRouteContext } from "./routeContext";
import { buildCrossMatrix, MatrixPresetId } from "../services/matrixEngine";
import {
  bindAppToComponentVersion,
  buildLifecycleHorizonReport,
  syncEndOfLifeProducts,
  upsertComponentVersion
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
  acknowledgeHorizonAlert,
  getHorizonAlertsSnapshot,
  runEcosystemHorizonScan
} from "../services/horizonEngine";

import { authorizeHumanGovernanceDecision, createApiRateLimiter, UserSession } from "../services/securityEngine";

interface AuthenticatedRequest extends Request {
  user?: UserSession;
}

export function createStewardshipAndLifecycleRouter(ctx: DomainRouteContext): Router {
  const router = Router();
  router.use(createApiRateLimiter());

  router.get("/api/matrix", async (req, res) => {
    try {
      const { nodes, edges } = await ctx.getActiveGraphData();
      const preset = (typeof req.query.preset === "string" ? req.query.preset : "app_x_capability") as MatrixPresetId;
      const rowType = typeof req.query.rowType === "string" ? req.query.rowType : undefined;
      const colType = typeof req.query.colType === "string" ? req.query.colType : undefined;
      const transpose = req.query.transpose === "true" || req.query.transpose === "1";
      const gapsFirst = req.query.gapsFirst !== "false" && req.query.gapsFirst !== "0";
      const domainId = typeof req.query.domainId === "string" ? req.query.domainId : undefined;
      const matrix = buildCrossMatrix(nodes, edges, { preset, rowType, colType, transpose, gapsFirst, domainId });
      res.json(matrix);
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/lifecycle/horizon", async (_req, res) => {
    try {
      const { nodes, edges } = await ctx.getActiveGraphData();
      res.json(buildLifecycleHorizonReport(nodes, edges));
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/lifecycle/sync", async (req, res) => {
    try {
      const { nodes } = await ctx.getActiveGraphData();
      const slug = typeof req.body?.slug === "string" ? req.body.slug : undefined;
      res.json(await syncEndOfLifeProducts(nodes, slug));
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/lifecycle/versions", async (req, res) => {
    try {
      const { componentId, versionCycle } = req.body || {};
      if (!componentId || !versionCycle) {
        return res.status(400).json({ error: "componentId och versionCycle krävs." });
      }
      res.json(upsertComponentVersion(req.body));
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/lifecycle/bindings", async (req, res) => {
    try {
      const { appId, componentId, versionId, notes } = req.body || {};
      if (!appId || !componentId) {
        return res.status(400).json({ error: "appId och componentId krävs." });
      }
      const binding = bindAppToComponentVersion(
        String(appId),
        String(componentId),
        versionId ? String(versionId) : undefined,
        notes
      );
      res.json(binding);
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/stewardship", async (req, res) => {
    try {
      const { nodes, edges } = await ctx.getActiveGraphData();
      const teamId = typeof req.query.teamId === "string" ? req.query.teamId : undefined;
      res.json(buildStewardshipAndQualitySummary(nodes, edges, teamId));
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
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
      const updated = await confirmNodeStewardshipSeal(ctx.graphStoreAdapter, req.params.nodeId, auth.reviewerName);
      res.json({ success: true, node: updated });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(msg.includes("hittades inte") ? 404 : 500).json({ error: msg });
    }
  });

  router.post("/api/stewardship/:nodeId/flag", async (req: AuthenticatedRequest, res) => {
    try {
      const reason = req.body?.reason || "Behöver förvaltningskontroll";
      const flaggedBy = req.body?.flaggedBy || req.user?.name || "Arkitekt";
      const updated = await flagNodeStewardshipReview(ctx.graphStoreAdapter, req.params.nodeId, reason, flaggedBy);
      res.json({ success: true, node: updated });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(msg.includes("hittades inte") ? 404 : 500).json({ error: msg });
    }
  });

  router.get("/api/integrations/analysis", async (_req, res) => {
    try {
      const { nodes, edges } = await ctx.getActiveGraphData();
      res.json(analyzeIntegrationsAndExternalFlows(nodes, edges));
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/integrations/discover", async (req, res) => {
    try {
      const { sourceName, targetName } = req.body || {};
      if (!sourceName || !targetName) {
        return res.status(400).json({ error: "sourceName och targetName krävs." });
      }
      res.json(await ingestDiscoveredNetworkFlow(ctx.graphStoreAdapter, req.body));
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/api/horizon/alerts", async (_req, res) => {
    try {
      res.json(await getHorizonAlertsSnapshot(ctx.graphStoreAdapter));
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/horizon/scan", async (req, res) => {
    try {
      const report = await runEcosystemHorizonScan(ctx.graphStoreAdapter, {
        categories: req.body?.categories,
        minSeverity: req.body?.minSeverity,
        applyGovernanceEffects: req.body?.applyGovernanceEffects !== false,
        customSignals: req.body?.customSignals
      });
      res.json(report);
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/api/horizon/alerts/:id/acknowledge", (req: AuthenticatedRequest, res) => {
    const reviewer = req.body?.reviewerName || req.user?.name || "Arkitekt";
    const updated = acknowledgeHorizonAlert(req.params.id, reviewer, req.body?.note);
    res.json({ success: true, alert: updated });
  });

  return router;
}
