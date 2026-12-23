import express from "express";
import cors from "cors";
import path from "path";
import crypto from "crypto";
import fs from "fs";
import type * as Y from "yjs";
import type { EANode, EAEdge, GraphStoreAdapter } from "./types/coreTypes";
import { applySealGuardOnNodeUpdate } from "./services/sealEngine";
import type { CreateFieldProposalInput, FieldProposalRecord } from "./services/proposalsEngine";
import {
  applyApprovedTransformationProposalInTx,
  resolveTransformationAlsoAffectedLookup
} from "./services/transformationProposalEffects";
import {
  createLlmProvider,
  type LlmProvider,
  type LlmProviderMode
} from "./adapters/llmProvider";
import type { OidcTokenVerifier } from "./adapters/oidcJwksVerifier";
import {
  type UserSession,
  buildStandardSecurityHeaders,
  createApiRateLimiter,
  isAllowedCorsOrigin
} from "./services/securityEngine";
import {
  DatabaseUnavailableError,
  bindTransactionAsDatabase,
  createRepositories,
  type DbRepositories,
  type SqlDatabase
} from "./db";
import { createGovernanceRepo } from "./db/repos/governanceRepo";
import { createGraphRepo } from "./db/repos/graphRepo";
import { createAuthBundle } from "./routes/authRoutes";
import { createGraphRouter } from "./routes/graphRoutes";
import { createWorkspaceRouter } from "./routes/workspaceRoutes";
import { createStewardshipAndLifecycleRouter } from "./routes/stewardshipAndLifecycleRoutes";
import { createGovernanceRouter } from "./routes/governanceRoutes";
import { createInitiativesAndRequirementsRouter } from "./routes/initiativesAndRequirementsRoutes";
import { createProcurementRouter } from "./routes/procurementRoutes";
import { createDomainIngestAndQualityRouter } from "./routes/domainIngestAndQualityRoutes";
import type { CanvasEdgeRecord, CanvasNodeRecord, DomainRouteContext } from "./routes/routeContext";

export interface CreateAppOptions {
  nodeEnv?: string;
  appEnv?: string;
  instanceId?: string;
  releaseSha?: string;
  sessionSecret?: string;
  sharedPassword?: string | null;
  allowedDomains?: string[];
  allowedOriginsEnv?: string;
  mcpApiKey?: string;
  googleClientId?: string;
  oidcIssuer?: string;
  oidcAudience?: string;
  oidcJwksUri?: string;
  oidcVerifier?: OidcTokenVerifier;
  authBrokerUrl?: string;
  authBrokerPublicKey?: string;
  authBrokerIssuer?: string;
  llmProvider?: LlmProvider;
  llmProviderMode?: LlmProviderMode;
  openAiBaseUrl?: string;
  openAiApiKey?: string;
  openAiModel?: string;
  serveStatic?: boolean;
  pushPageUpdate?: (
    boardId: string,
    pageId: string,
    nodes: CanvasNodeRecord[],
    edges: CanvasEdgeRecord[]
  ) => void | Promise<void>;
  yjsDocsMap?: Map<string, Y.Doc>;
  sqlDb?: SqlDatabase;
  migrationsDir?: string;
  requireDatabase?: boolean;
}

export interface AppBundle {
  app: express.Express;
  verifySessionToken: (token?: string | null) => Promise<UserSession | null>;
  consumeWsTicket: (ticket?: string | null) => Promise<UserSession | null>;
  getActiveGraphData: () => Promise<{ nodes: EANode[]; edges: EAEdge[] }>;
  graphStoreAdapter: GraphStoreAdapter;
  closeResources: () => Promise<void>;
}

/**
 * Skapar Express-applikation med säkerhetshuvuden, CORS och de 7 modulära domänroutrarna.
 */
export function createAppBundle(options: CreateAppOptions = {}): AppBundle {
  const nodeEnv = options.nodeEnv ?? process.env.NODE_ENV;
  if (options.requireDatabase && !options.sqlDb) {
    throw new Error(
      "Databasanslutning (sqlDb / DATABASE_URL) krävs när requireDatabase är aktiverat (ADR 0004)."
    );
  }

  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  const standardSecurityHeaders = buildStandardSecurityHeaders({ nodeEnv });
  app.use((_req, res, next) => {
    for (const [headerName, headerValue] of Object.entries(standardSecurityHeaders)) {
      res.setHeader(headerName, headerValue);
    }
    next();
  });

  app.use(
    cors((req, callback) => {
      const origin = req.header("Origin");
      const allowed = isAllowedCorsOrigin({
        origin,
        requestHost: req.header("Host"),
        allowedOriginsEnv: options.allowedOriginsEnv ?? process.env.ALLOWED_ORIGINS,
        nodeEnv
      });
      callback(null, { origin: allowed });
    })
  );
  app.use(express.json({ limit: "2mb" }));

  const sqlDb = options.sqlDb;

  function requireDb(): SqlDatabase {
    if (!sqlDb) {
      throw new DatabaseUnavailableError(
        "PostgreSQL-databasanslutning saknas eller är inte konfigurerad (ADR 0004)."
      );
    }
    return sqlDb;
  }

  function getRepos(): DbRepositories {
    return createRepositories(requireDb());
  }

  const yjsDocs = options.yjsDocsMap;

  function pushPageUpdateToYjs(
    boardId: string,
    pageId: string,
    nodes: CanvasNodeRecord[],
    edges: CanvasEdgeRecord[]
  ): void {
    if (options.pushPageUpdate) {
      void Promise.resolve(options.pushPageUpdate(boardId, pageId, nodes, edges)).catch(err => {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`[YJS BRIDGE] Error pushing page update: ${msg}`);
      });
    }

    const roomKey = `${boardId}-${pageId}`;
    const ydoc: Y.Doc | undefined = yjsDocs?.get(`ws/${roomKey}`) || yjsDocs?.get(roomKey);
    if (!ydoc) return;

    const ynodes = ydoc.getMap("nodes");
    const yedges = ydoc.getMap("edges");
    ydoc.transact(() => {
      Array.from(ynodes.keys()).forEach(k => ynodes.delete(k));
      Array.from(yedges.keys()).forEach(k => yedges.delete(k));
      (nodes || []).forEach(n => {
        if (n && n.id) ynodes.set(n.id, n);
      });
      (edges || []).forEach(e => {
        if (e && e.id) yedges.set(e.id, e);
      });
    }, "mcp-spec-builder");
    if (!options.pushPageUpdate) {
      console.log("[YJS BRIDGE] Pushed page update to active Yjs room.");
    }
  }

  async function getActiveGraphData(): Promise<{ nodes: EANode[]; edges: EAEdge[] }> {
    return getRepos().graph.getGraph();
  }

  async function upsertGraphNode(rawNode: EANode): Promise<EANode> {
    const db = requireDb();
    return db.withTransaction(async tx => {
      const txDb = bindTransactionAsDatabase(tx, db.dialect);
      const txGraph = createGraphRepo(txDb);
      const txGov = createGovernanceRepo(txDb);
      const existing = await txGraph.getNodeById(rawNode.id);
      const node = applySealGuardOnNodeUpdate(existing?.node, rawNode);
      const saved = await txGraph.upsertNode(node);

      if (saved.node.confirmedAt || saved.node.needsReview) {
        await txGov.upsertQualitySeal({
          nodeId: saved.node.id,
          status: saved.node.needsReview
            ? "Behöver kontroll"
            : saved.node.confirmedAt
            ? "Bekräftad"
            : "Ej bekräftad",
          confirmedBy: saved.node.confirmedBy,
          confirmedAt: saved.node.confirmedAt,
          needsReview: Boolean(saved.node.needsReview),
          needsReviewReason: saved.node.needsReviewReason,
          flaggedBy: saved.node.flaggedBy,
          flaggedAt: saved.node.flaggedAt
        });
      }
      return saved.node;
    });
  }

  const graphStoreAdapter: GraphStoreAdapter = {
    getGraph: getActiveGraphData,
    upsertNode: upsertGraphNode,
    deleteNode: async (id: string) => {
      await getRepos().graph.deleteNode(id);
    },
    upsertEdge: async (edge: EAEdge) => (await getRepos().graph.upsertEdge(edge)).edge,
    deleteEdge: async (id: string) => {
      await getRepos().graph.deleteEdge(id);
    }
  };

  async function createProposalRecord(input: CreateFieldProposalInput): Promise<FieldProposalRecord> {
    const repos = getRepos();
    const { nodes } = await repos.graph.getGraph();
    const targetNode = nodes.find(
      n => n.id === input.objectId || n.name.toLowerCase() === input.objectId.toLowerCase()
    );
    const nodeProps = targetNode as Record<string, unknown> | undefined;
    const currentValue = nodeProps ? String(nodeProps[input.fieldName] ?? "Ej angivet") : "Ej angivet";

    const record: FieldProposalRecord = {
      id: `prop-${crypto.randomUUID().split("-")[0]}`,
      title: input.title || `Föreslå ${input.fieldName} på ${targetNode?.name || input.objectId}`,
      agentSource: input.agentSource || "Systemägare / Crowdsource",
      targetId: targetNode?.id || input.objectId,
      targetEntity: targetNode?.name || input.objectId,
      targetType: targetNode?.type || "Applikation",
      field: input.fieldName,
      currentValue,
      proposedValue: input.proposedValue,
      source: input.source || "Manuell berikning",
      confidence: input.confidence ?? 85,
      rationale: input.rationale || `Uppdateringsförslag för fältet '${input.fieldName}'.`,
      status: "pending",
      timestamp: new Date().toISOString()
    };

    const stored = await repos.governance.upsertFieldProposal(record);
    if (stored.category !== "field") {
      throw new Error("Oväntad förslagstyp vid skapande av fältförslag.");
    }
    return stored.record;
  }

  const llmProvider =
    options.llmProvider ??
    createLlmProvider({
      mode: options.llmProviderMode,
      nodeEnv,
      openAiBaseUrl: options.openAiBaseUrl,
      openAiApiKey: options.openAiApiKey,
      openAiModel: options.openAiModel
    });

  const authBundle = createAuthBundle({
    nodeEnv,
    appEnv: options.appEnv,
    instanceId: options.instanceId,
    releaseSha: options.releaseSha,
    sessionSecret: options.sessionSecret,
    sharedPassword: options.sharedPassword,
    allowedDomains: options.allowedDomains,
    mcpApiKey: options.mcpApiKey,
    googleClientId: options.googleClientId,
    oidcIssuer: options.oidcIssuer,
    oidcAudience: options.oidcAudience,
    oidcJwksUri: options.oidcJwksUri,
    oidcVerifier: options.oidcVerifier,
    authBrokerUrl: options.authBrokerUrl,
    authBrokerPublicKey: options.authBrokerPublicKey,
    authBrokerIssuer: options.authBrokerIssuer,
    llmProviderMode: llmProvider.mode,
    sqlDb,
    migrationsDir: options.migrationsDir,
    requireDb
  });

  app.use(createApiRateLimiter());
  app.use(authBundle.publicRouter);
  app.use(authBundle.authMiddleware);
  app.use(authBundle.protectedRouter);

  const domainRouteCtx: DomainRouteContext = {
    sqlDb,
    requireDb,
    getActiveGraphData,
    graphStoreAdapter,
    upsertGraphNode,
    nodeEnv,
    createProposalRecord,
    resolveAlsoAffectedLookup: resolveTransformationAlsoAffectedLookup,
    applyDomainProposalInTx: applyApprovedTransformationProposalInTx,
    pushPageUpdateToYjs,
    llmProvider
  };

  app.use(createGraphRouter(domainRouteCtx));
  app.use(createWorkspaceRouter(domainRouteCtx));
  app.use(createStewardshipAndLifecycleRouter(domainRouteCtx));
  app.use(createGovernanceRouter(domainRouteCtx));
  app.use(createInitiativesAndRequirementsRouter(domainRouteCtx));
  app.use(createProcurementRouter(domainRouteCtx));
  app.use(createDomainIngestAndQualityRouter(domainRouteCtx));

  const serveStatic = options.serveStatic ?? (nodeEnv === "production");
  if (serveStatic) {
    const localFrontendPath = path.join(__dirname, "../../frontend/dist");
    const dockerFrontendPath = path.join(__dirname, "../frontend/dist");
    const frontendPath = fs.existsSync(localFrontendPath) ? localFrontendPath : dockerFrontendPath;

    if (fs.existsSync(frontendPath)) {
      app.use(express.static(frontendPath));
      app.get("/{*splat}", (req, res) => {
        if (!req.path.startsWith("/api/")) {
          res.sendFile(path.join(frontendPath, "index.html"));
        } else {
          res.status(404).json({ error: "API-endpoint hittades inte." });
        }
      });
    } else {
      app.use("/api", (_req, res) => {
        res.status(404).json({ error: "API-endpoint hittades inte." });
      });
    }
  }

  app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) {
      return next(err);
    }
    const errObj = err as { type?: unknown; status?: unknown; message?: string } | undefined;
    if (errObj?.type === "entity.too.large" || errObj?.status === 413) {
      return res.status(413).json({ error: "Payloaden överskrider tillåten maxgräns (2 MB)." });
    }
    if (err instanceof SyntaxError && "body" in err) {
      return res.status(400).json({ error: "Ogiltigt JSON-format i anropet." });
    }
    console.error("[EXPRESS UNHANDLED ERROR]:", err);
    res.status(500).json({
      error: nodeEnv === "production" ? "Internt serverfel." : errObj?.message || "Internt serverfel."
    });
  });

  async function closeResources(): Promise<void> {
    if (options.sqlDb) {
      try {
        await options.sqlDb.close();
        console.log("[SHUTDOWN] PostgreSQL connection closed cleanly.");
      } catch (err) {
        console.warn("[SHUTDOWN] Error closing PostgreSQL connection:", err);
      }
    }
  }

  return {
    app,
    verifySessionToken: authBundle.verifySessionToken,
    consumeWsTicket: authBundle.consumeWsTicket,
    getActiveGraphData,
    graphStoreAdapter,
    closeResources
  };
}

export function createApp(options: CreateAppOptions = {}): express.Express {
  return createAppBundle(options).app;
}
