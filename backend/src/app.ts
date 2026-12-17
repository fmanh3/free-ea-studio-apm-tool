import express from "express";
import cors from "cors";
import neo4j from "neo4j-driver";
import path from "path";
import crypto from "crypto";
import fs from "fs";
import { Firestore } from "@google-cloud/firestore";
import { VertexAI } from "@google-cloud/vertexai";
import * as Y from "yjs";
import { handleMcpJsonRpc, MCP_TOOLS } from "./mcp/mcpServer";
import { generateCanvasSvg } from "./canvasRenderer";
import {
  EANode,
  EAEdge,
  GraphStoreAdapter,
  validateEAEdgePayload,
  validateEANodePayload
} from "./types/coreTypes";
import { generateDecoupledLandscape } from "./services/seedLandscape";
import {
  calculatePolymorphicSeams,
  applyPolymorphicSeamMove,
  SEAM_BUDGET_S_MAX,
  SeamMoveAction
} from "./services/seamsEngine";
import { computeCapabilityCoverage } from "./services/capabilityRealisation";
import { applySealGuardOnNodeUpdate } from "./services/sealEngine";
import { evaluatePageLens, LensId } from "./services/lensesEngine";
import {
  compareBoardPages,
  buildWorkspaceCatalogIndex,
  createNextStatePage,
  expandNodeFromApmGraph,
  buildPageVersionSnapshot,
  applyPageVersionSnapshotToPage,
  diffTwoNodeEdgeSets
} from "./services/eaWorkspaceEngine";
import { configureDomainPersistence, hydrateAllDomainSlices } from "./services/statePersistence";
import {
  CreateFieldProposalInput,
  FieldProposalRecord
} from "./services/proposalsEngine";
import {
  UserSession,
  buildStandardSecurityHeaders,
  createApiRateLimiter,
  createFixedWindowRateLimiter,
  createSignedSessionToken,
  isAllowedCorsOrigin,
  isValidMcpApiKeyHeader,
  resolveSessionSecret,
  resolveSharedPassword,
  timingSafeSecretEquals,
  verifySignedSessionToken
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
import { checkDatabaseReadiness } from "./db/migrator";
import { DomainRouteContext, resolveRouteErrorStatus } from "./routes/routeContext";
import { createStewardshipAndLifecycleRouter } from "./routes/stewardshipAndLifecycleRoutes";
import { createGovernanceRouter } from "./routes/governanceRoutes";
import { createTransformationRouter } from "./routes/transformationRoutes";
import { createDomainIngestAndQualityRouter } from "./routes/domainIngestAndQualityRoutes";

export interface CreateAppOptions {
  nodeEnv?: string;
  sessionSecret?: string;
  sharedPassword?: string | null;
  allowedDomains?: string[];
  allowedOriginsEnv?: string;
  mcpApiKey?: string;
  googleClientId?: string;
  enableFirestore?: boolean;
  firestoreDatabaseId?: string;
  neo4jUri?: string;
  neo4jUser?: string;
  neo4jPassword?: string;
  seedWorkflows?: boolean;
  serveStatic?: boolean;
  yjsDocsMap?: Map<string, Y.Doc>;
  sqlDb?: SqlDatabase;
  migrationsDir?: string;
  requireDatabase?: boolean;
}

export interface AppBundle {
  app: express.Express;
  verifySessionToken: (token?: string | null) => Promise<UserSession | null>;
  getActiveGraphData: () => Promise<{ nodes: EANode[]; edges: EAEdge[] }>;
  graphStoreAdapter: GraphStoreAdapter;
  closeResources: () => Promise<void>;
}

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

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

  const standardSecurityHeaders = buildStandardSecurityHeaders();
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

  function handleRouteError(res: express.Response, err: unknown, label?: string): void {
    const status = resolveRouteErrorStatus(err);
    if (status >= 500 && label) {
      console.error(`[${label}] Error:`, err);
    }
    res.status(status).json({
      error: err instanceof Error ? err.message : String(err)
    });
  }

  if (options.enableFirestore) {
    try {
      const fsDb = new Firestore({
        databaseId: options.firestoreDatabaseId || process.env.FIRESTORE_DATABASE_ID || undefined,
        ignoreUndefinedProperties: true
      });
      configureDomainPersistence(fsDb);
      void hydrateAllDomainSlices();
    } catch (err) {
      console.error("Failed to initialize Google Cloud Firestore:", err);
    }
  }

  const yjsDocs = options.yjsDocsMap;

  function pushPageUpdateToYjs(boardId: string, pageId: string, nodes: any[], edges: any[]): void {
    const roomKey = `${boardId}-${pageId}`;
    const ydoc: Y.Doc | undefined = yjsDocs?.get(`ws/${roomKey}`) || yjsDocs?.get(roomKey);
    if (!ydoc) return;

    const ynodes = ydoc.getMap("nodes");
    const yedges = ydoc.getMap("edges");
    ydoc.transact(() => {
      Array.from(ynodes.keys()).forEach((k) => ynodes.delete(k));
      Array.from(yedges.keys()).forEach((k) => yedges.delete(k));
      (nodes || []).forEach((n: any) => {
        if (n && n.id) ynodes.set(n.id, n);
      });
      (edges || []).forEach((e: any) => {
        if (e && e.id) yedges.set(e.id, e);
      });
    }, "mcp-spec-builder");
    console.log("[YJS BRIDGE] Pushed page update to active Yjs room.");
  }

  const { password: APP_SHARED_PASSWORD, isGeneratedDevPassword } =
    options.sharedPassword === null
      ? { password: null, isGeneratedDevPassword: false }
      : resolveSharedPassword(
          options.sharedPassword !== undefined ? options.sharedPassword : process.env.APP_SHARED_PASSWORD,
          nodeEnv
        );
  if (isGeneratedDevPassword && APP_SHARED_PASSWORD) {
    console.log(
      `[AUTH] Local dev password generated for this run: ${APP_SHARED_PASSWORD} (set APP_SHARED_PASSWORD in .env to pin)`
    );
  }

  const { secret: SESSION_SECRET, isEphemeral: isEphemeralSessionSecret } = resolveSessionSecret(
    options.sessionSecret ?? process.env.SESSION_SECRET
  );
  if (nodeEnv === "production" && isEphemeralSessionSecret) {
    console.warn(
      "[AUTH] SESSION_SECRET is not set; using ephemeral cryptographic secret per instance. Configure SESSION_SECRET for multi-instance continuity."
    );
  }

  const ALLOWED_DOMAINS = (
    options.allowedDomains ??
    (process.env.ALLOWED_DOMAINS || "example.org")
      .split(",")
      .map(d => d.trim().toLowerCase())
      .filter(Boolean)
  ).map(d => d.trim().toLowerCase());
  const MCP_API_KEY = options.mcpApiKey !== undefined ? options.mcpApiKey : process.env.MCP_API_KEY || "";
  const GOOGLE_CLIENT_ID = options.googleClientId !== undefined ? options.googleClientId : process.env.GOOGLE_CLIENT_ID || "";
  const authRateLimiter = createFixedWindowRateLimiter({ windowMs: 60_000, maxAttempts: 15 });

  async function verifySessionToken(token?: string | null): Promise<UserSession | null> {
    if (!token) return null;
    const verified = verifySignedSessionToken(token, SESSION_SECRET);
    if (!verified) return null;
    const repos = getRepos();
    const active = await repos.session.verifyActiveSession(token);
    return active;
  }

  async function isAuthorizedMcp(req: express.Request): Promise<boolean> {
    const authHeader = req.headers.authorization;
    const bearerToken = authHeader && authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

    if (
      isValidMcpApiKeyHeader({
        authorizationHeader: authHeader,
        mcpApiKeyHeader: typeof req.headers["x-mcp-api-key"] === "string" ? req.headers["x-mcp-api-key"] : undefined,
        configuredMcpApiKey: MCP_API_KEY
      })
    ) {
      return true;
    }
    if (await verifySessionToken(bearerToken)) {
      return true;
    }
    return false;
  }

  app.post("/api/auth/login", async (req, res) => {
    const clientIp = req.ip || "unknown";
    const rateCheck = authRateLimiter.consume(`login:${clientIp}`);
    if (!rateCheck.allowed) {
      res.setHeader("Retry-After", String(rateCheck.retryAfterSeconds));
      return res.status(429).json({
        success: false,
        error: "För många inloggningsförsök. Vänta en stund och försök igen."
      });
    }

    if (!APP_SHARED_PASSWORD) {
      return res.status(503).json({
        success: false,
        error: "Lösenordsinloggning är inte aktiverad i denna miljö. Logga in med Google SSO."
      });
    }

    const { password } = req.body || {};
    if (typeof password === "string" && timingSafeSecretEquals(password, APP_SHARED_PASSWORD)) {
      try {
        const repos = getRepos();
        const userSession: UserSession = {
          name: "Team Medlem",
          email: "dev@example.org",
          authMethod: "dev_password"
        };
        const sessionToken = createSignedSessionToken(userSession, SESSION_SECRET);
        await repos.session.createSession(
          sessionToken,
          userSession,
          new Date(Date.now() + SESSION_TTL_MS).toISOString()
        );
        authRateLimiter.reset(`login:${clientIp}`);
        res.json({
          success: true,
          token: sessionToken,
          user: userSession
        });
      } catch (err) {
        handleRouteError(res, err, "POST /api/auth/login");
      }
    } else {
      res.status(401).json({ success: false, error: "Felaktigt lösenord." });
    }
  });

  app.post("/api/auth/google", async (req, res) => {
    const clientIp = req.ip || "unknown";
    const rateCheck = authRateLimiter.consume(`google:${clientIp}`);
    if (!rateCheck.allowed) {
      res.setHeader("Retry-After", String(rateCheck.retryAfterSeconds));
      return res.status(429).json({
        success: false,
        error: "För många autentiseringsförsök. Vänta en stund och försök igen."
      });
    }

    const { id_token } = req.body || {};
    if (!id_token || typeof id_token !== "string") {
      return res.status(400).json({ success: false, error: "id_token saknas." });
    }

    try {
      const googleRes = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(id_token)}`
      );
      if (!googleRes.ok) {
        return res.status(401).json({ success: false, error: "Ogiltig Google-autentisering." });
      }

      const payload: any = await googleRes.json();

      if (GOOGLE_CLIENT_ID && payload.aud !== GOOGLE_CLIENT_ID) {
        return res.status(401).json({ success: false, error: "Ogiltig Google-klient (audience mismatch)." });
      }
      if (payload.email_verified !== true && payload.email_verified !== "true") {
        return res.status(401).json({ success: false, error: "Google-kontots e-postadress är inte verifierad." });
      }

      const email = payload.email || "";
      const domain = email.substring(email.lastIndexOf("@") + 1).toLowerCase();

      const isDomainAllowed = ALLOWED_DOMAINS.some(d => domain === d);
      if (!isDomainAllowed) {
        return res.status(403).json({
          success: false,
          error: `Inloggning misslyckades. Endast e-postadresser som tillhör följande domäner tillåts: ${ALLOWED_DOMAINS.join(", ")}`
        });
      }

      const repos = getRepos();
      const userSession: UserSession = {
        name: payload.name || "Namnlös användare",
        email,
        authMethod: "oidc",
        picture: payload.picture
      };
      const sessionToken = createSignedSessionToken(userSession, SESSION_SECRET);
      await repos.session.createSession(
        sessionToken,
        userSession,
        new Date(Date.now() + SESSION_TTL_MS).toISOString()
      );

      authRateLimiter.reset(`google:${clientIp}`);
      console.log(`[AUTH GOOGLE] Successful SSO login. Email: ${email}, Name: ${userSession.name}`);

      res.json({
        success: true,
        token: sessionToken,
        user: userSession
      });
    } catch (err) {
      handleRouteError(res, err, "POST /api/auth/google");
    }
  });

  const authMiddleware = async (req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (
      req.path === "/healthz" ||
      req.path === "/livez" ||
      req.path === "/readyz" ||
      req.path === "/api/auth/login" ||
      req.path === "/api/auth/google" ||
      req.path === "/api/config" ||
      (req.path === "/api/mcp" && req.method === "GET") ||
      !req.path.startsWith("/api/")
    ) {
      return next();
    }

    try {
      if (req.path.startsWith("/api/mcp")) {
        if (await isAuthorizedMcp(req)) {
          return next();
        }
        console.warn("[AUTH FAIL MCP] Unauthorized MCP request.");
        return res.status(401).json({
          jsonrpc: "2.0",
          id: req.body?.id || null,
          error: { code: -32001, message: "Oauktoriserad MCP-åtkomst. Ange giltig Bearer-token eller x-mcp-api-key." }
        });
      }

      const authHeader = req.headers.authorization;
      const token = authHeader && authHeader.startsWith("Bearer ") ? authHeader.split(" ")[1] : undefined;
      const session = await verifySessionToken(token);

      if (
        !session &&
        isValidMcpApiKeyHeader({
          authorizationHeader: authHeader,
          mcpApiKeyHeader: typeof req.headers["x-mcp-api-key"] === "string" ? req.headers["x-mcp-api-key"] : undefined,
          configuredMcpApiKey: MCP_API_KEY
        })
      ) {
        return res.status(403).json({
          success: false,
          error: "Maskinnyckel (MCP_API_KEY) har endast åtkomst till /api/mcp och får inte anropa mänskliga API- eller beslutsendpoints (ADR 0009)."
        });
      }

      if (session) {
        (req as any).user = session;
        next();
      } else {
        console.warn("[AUTH FAIL] Unauthorized API request.");
        res.status(401).json({ success: false, error: "Oauktoriserad. Vänligen logga in." });
      }
    } catch (err) {
      handleRouteError(res, err, "authMiddleware");
    }
  };

  app.use(createApiRateLimiter());
  app.use(authMiddleware);

  app.post("/api/auth/logout", async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      const token = authHeader && authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
      if (!token) {
        return res.status(401).json({ success: false, error: "Autentiseringstoken saknas." });
      }
      const repos = getRepos();
      const revoked = await repos.session.revokeSession(token);
      res.json({ success: true, status: "logged_out", revoked });
    } catch (err) {
      handleRouteError(res, err, "POST /api/auth/logout");
    }
  });

  app.get("/api/config", (_req, res) => {
    res.json({
      googleClientId: GOOGLE_CLIENT_ID
    });
  });

  const neo4jUri = options.neo4jUri ?? "";
  const neo4jUser = options.neo4jUser ?? "neo4j";
  const neo4jPassword = options.neo4jPassword ?? "password";

  let driver: any;
  if (neo4jUri && !neo4jUri.includes("placeholder")) {
    try {
      driver = neo4j.driver(neo4jUri, neo4j.auth.basic(neo4jUser, neo4jPassword), {
        disableLosslessIntegers: true
      });
    } catch {
      console.log("Could not initialize Neo4j driver.");
    }
  }

  app.get("/livez", (_req, res) => {
    res.status(200).json({ status: "OK", probe: "livez" });
  });

  app.get("/readyz", async (_req, res) => {
    const report = await checkDatabaseReadiness(options.sqlDb, {
      migrationsDir: options.migrationsDir
    });
    res.status(report.ready ? 200 : 503).json(report);
  });

  app.get("/healthz", async (_req, res) => {
    res.status(200).json({
      status: "OK",
      probe: "livez",
      database: options.sqlDb ? "PostgreSQL configured (see /readyz)" : "No SQL DB configured"
    });
  });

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

  async function deleteGraphNode(id: string): Promise<void> {
    await getRepos().graph.deleteNode(id);
  }

  async function upsertGraphEdge(edge: EAEdge): Promise<EAEdge> {
    return (await getRepos().graph.upsertEdge(edge)).edge;
  }

  async function deleteGraphEdge(id: string): Promise<void> {
    await getRepos().graph.deleteEdge(id);
  }

  const graphStoreAdapter: GraphStoreAdapter = {
    getGraph: getActiveGraphData,
    upsertNode: upsertGraphNode,
    deleteNode: deleteGraphNode,
    upsertEdge: upsertGraphEdge,
    deleteEdge: deleteGraphEdge
  };

  app.get("/api/seams", async (req, res) => {
    try {
      const category = typeof req.query.category === "string" ? req.query.category : undefined;
      const { nodes, edges } = await getActiveGraphData();
      const seams = calculatePolymorphicSeams(nodes, edges, category);
      res.json({ seams, S_max: SEAM_BUDGET_S_MAX });
    } catch (err) {
      handleRouteError(res, err, "GET /api/seams");
    }
  });

  app.post("/api/seams/:seamId/action", async (req, res) => {
    const { seamId } = req.params;
    const { action } = req.body as { action: SeamMoveAction };
    if (!["Isolera", "Synkronisera", "Klyva", "Sammanfoga"].includes(action)) {
      return res.status(400).json({ error: "Ogiltigt arkitekturdrag." });
    }
    try {
      requireDb();
      const result = await applyPolymorphicSeamMove(graphStoreAdapter, seamId, action);
      res.json(result);
    } catch (err: any) {
      const status = resolveRouteErrorStatus(err, err?.message?.includes("hittades inte") ? 404 : 400);
      res.status(status).json({ error: err.message });
    }
  });

  app.get("/api/capabilities/coverage", async (_req, res) => {
    try {
      const { nodes, edges } = await getActiveGraphData();
      const coverage = computeCapabilityCoverage(nodes, edges);
      res.json({ coverage });
    } catch (err) {
      handleRouteError(res, err, "GET /api/capabilities/coverage");
    }
  });

  app.get("/api/scenarios", async (_req, res) => {
    try {
      const scenarios = await getRepos().transformation.listScenarios();
      res.json(scenarios.map(s => s.record));
    } catch (err) {
      handleRouteError(res, err, "GET /api/scenarios");
    }
  });

  app.post("/api/scenarios/:scenarioId/decide", async (req, res) => {
    try {
      const { scenarioId } = req.params;
      const { decisionId, alternativeId } = req.body || {};
      const repo = getRepos().transformation;
      const list = await repo.listScenarios();
      const entry = list.find(s => s.record.id === scenarioId);
      if (!entry) {
        return res.status(404).json({ error: "Scenario hittades inte." });
      }
      const scenario = structuredClone(entry.record);
      const decisions = Array.isArray((scenario as any).decisions) ? (scenario as any).decisions : [];
      const decision = decisions.find((d: any) => d.id === decisionId);
      if (!decision) {
        return res.status(404).json({ error: "Beslut hittades inte." });
      }

      decision.status = "Beslutat";
      decision.alternatives.forEach((alt: any) => {
        alt.isApproved = alt.id === alternativeId;
      });
      const saved = await repo.upsertScenario(scenario, { expectedRevision: entry.revision });
      res.json({
        success: true,
        message: `Beslut fattat! Det vinnande alternativet var: ${decision.alternatives.find((a: any) => a.isApproved)?.name}`,
        scenario: saved.record
      });
    } catch (err) {
      handleRouteError(res, err, "POST /api/scenarios/:scenarioId/decide");
    }
  });

  app.get("/api/graph/nodes", async (_req, res) => {
    try {
      const entries = await getRepos().graph.listNodes();
      res.json(entries.map(e => e.node));
    } catch (err) {
      handleRouteError(res, err, "GET /api/graph/nodes");
    }
  });

  app.get("/api/graph/edges", async (_req, res) => {
    try {
      const entries = await getRepos().graph.listEdges();
      res.json(entries.map(e => e.edge));
    } catch (err) {
      handleRouteError(res, err, "GET /api/graph/edges");
    }
  });

  app.post("/api/graph/nodes", async (req, res) => {
    const validation = validateEANodePayload(req.body);
    if (!validation.valid) {
      return res.status(400).json({ error: validation.errors.join(" ") });
    }
    const node = validation.value;

    try {
      const saved = await upsertGraphNode(node);
      res.json(saved);
    } catch (err) {
      handleRouteError(res, err, "POST /api/graph/nodes");
    }
  });

  app.delete("/api/graph/nodes/:id", async (req, res) => {
    try {
      await deleteGraphNode(req.params.id);
      res.json({ success: true });
    } catch (err) {
      handleRouteError(res, err, "DELETE /api/graph/nodes/:id");
    }
  });

  app.post("/api/graph/edges", async (req, res) => {
    const validation = validateEAEdgePayload(req.body);
    if (!validation.valid) {
      return res.status(400).json({ error: validation.errors.join(" ") });
    }
    const edge = validation.value;

    try {
      if (edge.type === "INTEGRATES" || edge.type === "FLOWS_TO") {
        const { nodes: gNodes } = await getActiveGraphData();
        const srcNode = gNodes.find(n => n.id === edge.sourceId);
        const tgtNode = gNodes.find(n => n.id === edge.targetId);
        if (srcNode?.isCandidate || tgtNode?.isCandidate) {
          return res.status(409).json({
            error: "Kandidatspärr (#112): Kandidatobjekt under utredning kan inte väljas i aktiva driftintegrationer förrän ett beslut har status Beslutat."
          });
        }
      }

      const saved = await upsertGraphEdge(edge);
      res.json(saved);
    } catch (err) {
      handleRouteError(res, err, "POST /api/graph/edges");
    }
  });

  app.delete("/api/graph/edges/:id", async (req, res) => {
    try {
      await deleteGraphEdge(req.params.id);
      res.json({ success: true });
    } catch (err) {
      handleRouteError(res, err, "DELETE /api/graph/edges/:id");
    }
  });

  app.post("/api/graph/seed", async (_req, res) => {
    try {
      const data = generateDecoupledLandscape();
      await getRepos().graph.replaceFullGraph(data);
      res.json({
        success: true,
        message: `PostgreSQL-databasen rensades och fylldes med ${data.nodes.length} noder och ${data.edges.length} relationer!`
      });
    } catch (err) {
      handleRouteError(res, err, "POST /api/graph/seed");
    }
  });

  app.post("/api/graph/bulk-import", async (req, res) => {
    const { nodes = [], edges = [] } = req.body || {};

    if (!Array.isArray(nodes) || !Array.isArray(edges)) {
      return res.status(400).json({ error: "Ogiltig payload. 'nodes' och 'edges' måste vara listor (arrays)." });
    }

    try {
      const repo = getRepos().graph;
      const savedNodes = await repo.upsertNodesBatch(nodes);
      const savedEdges = await repo.upsertEdgesBatch(edges);
      res.json({
        success: true,
        message: `PostgreSQL uppdaterades (merge) med ${savedNodes.length} noder och ${savedEdges.length} kopplingar.`
      });
    } catch (err) {
      handleRouteError(res, err, "POST /api/graph/bulk-import");
    }
  });

  app.get("/api/graph/blast-radius/:nodeId", async (req, res) => {
    const { nodeId } = req.params;
    try {
      const graphRepo = getRepos().graph;
      const startEntry = await graphRepo.getNodeById(nodeId);
      if (!startEntry) {
        return res.status(404).json({ error: "Start-nod hittades inte." });
      }

      const blast = await graphRepo.queryBlastRadius(nodeId, 3);
      const traversedSet = new Set(blast.traversedEdgeIds);
      const allEdges = await graphRepo.listEdges();
      const affectedEdges = allEdges
        .map(e => e.edge)
        .filter(e => traversedSet.has(e.id));

      const affectedNodes = blast.impactedNodes.map(item => ({
        ...item.node,
        distance: item.hopDistance
      }));

      let riskScore = 0;
      affectedNodes.forEach(item => {
        const crit = item.criticality || "Medium";
        const weight = crit === "Critical" ? 10 : crit === "High" ? 6 : crit === "Medium" ? 3 : 1;
        const distanceFactor = item.distance === 1 ? 1.0 : item.distance === 2 ? 0.6 : 0.3;
        riskScore += weight * distanceFactor;
      });
      riskScore = Math.round(riskScore);

      res.json({
        startNode: startEntry.node,
        affectedNodes,
        affectedEdges,
        riskScore
      });
    } catch (err) {
      handleRouteError(res, err, "GET /api/graph/blast-radius");
    }
  });

  let cachedVertexClient: { key: string; client: VertexAI } | null = null;
  function getVertexAiClient(projectId: string, region: string): VertexAI {
    const cacheKey = `${projectId}:${region}`;
    if (!cachedVertexClient || cachedVertexClient.key !== cacheKey) {
      cachedVertexClient = {
        key: cacheKey,
        client: new VertexAI({ project: projectId, location: region })
      };
    }
    return cachedVertexClient.client;
  }

  app.post("/api/copilot/chat", async (req, res) => {
    const { message, query } = req.body || {};
    const promptInput = String(message ?? query ?? "").trim();
    if (!promptInput) {
      return res.status(400).json({ error: "Meddelande eller fråga saknas." });
    }

    try {
      const projectId = process.env.GOOGLE_CLOUD_PROJECT || "joakim-hansson-lab";
      const region = process.env.GCP_REGION || "europe-west1";

      const { nodes: currentNodes, edges: currentEdges } = await getActiveGraphData();

      const nodesSummary = currentNodes.map(n => `- ${n.name} (Typ: ${n.type}, Status: ${n.state || "AsIs"}, Kritikalitet: ${n.criticality || "Medium"}, Skuld: ${n.techDebt || "Low"})`).join("\n");
      const edgesSummary = currentEdges.map(e => {
        const src = currentNodes.find(n => n.id === e.sourceId)?.name || e.sourceId;
        const tgt = currentNodes.find(n => n.id === e.targetId)?.name || e.targetId;
        return `- ${src} -[${e.type}]-> ${tgt} (Koppling: ${e.coupling || "N/A"})`;
      }).join("\n");

      const systemInstructions = `Du är AURA, en intelligent chefsarkitekt och expert-Copilot för detta Enterprise Architecture (EA)-systemlandskap.
Din uppgift är att besvara arkitekturfrågor på ett professionellt, analytiskt och djupt förankrat sätt.

Här är organisationens aktuella arkitektur-landskap (graf-databasen):
---
NODER I GRAFEN (Total: ${currentNodes.length}):
${nodesSummary.substring(0, 3000)}

KOPPLINGAR / RELATIONER (Total: ${currentEdges.length}):
${edgesSummary.substring(0, 3000)}
---

Svara på användarens frågor på svenska. Håll dina svar fokuserade, professionella och konkreta (max 5 meningar, om inte kod, Cypher-frågor eller tabeller efterfrågas). Ge alltid djupgående råd baserat på grafstrukturen, till exempel skjuvning (shearing), bimodala tempo-klyftor (tau-skillnader) och spridningsrisk (Blast Radius).`;

      const useVertex =
        (nodeEnv === "production" && options.enableFirestore) ||
        process.env.GOOGLE_APPLICATION_CREDENTIALS ||
        process.env.GOOGLE_CLOUD_PROJECT;

      if (useVertex) {
        const modelName = process.env.VERTEX_AI_MODEL || "gemini-2.5-flash";
        try {
          const vertexAI = getVertexAiClient(projectId, region);
          const generativeModel = vertexAI.getGenerativeModel({
            model: modelName,
            generationConfig: {
              maxOutputTokens: 1000,
              temperature: 0.3
            }
          });

          const promptText = `${systemInstructions}\n\nAnvändarens fråga: "${promptInput}"\nSvara nu:`;

          const response = await generativeModel.generateContent({
            contents: [
              {
                role: "user",
                parts: [{ text: promptText }]
              }
            ]
          });

          const responseText = response.response.candidates?.[0]?.content?.parts?.[0]?.text || "Kunde inte generera svar från Vertex AI.";
          return res.json({ response: responseText });
        } catch (vertexErr: any) {
          console.error("[COPILOT] Vertex AI generation failed, falling back to local simulation:", vertexErr.message);
        }
      }

      let responseText = "";
      const lower = promptInput.toLowerCase();

      if (lower.includes("skjuv") || lower.includes("shear") || lower.includes("söm")) {
        responseText = "AURA: Jag ser att du letar efter kritiska skjuvsömmar i landskapet. Baserat på grafens tidsfaktorer har vi en klyfta mellan snabba frontends (tempo 1) och tunga kärnsystem (tempo 24–60). Rekommendationen är att isolera eller klyva kopplingen via ett Out-of-Process API-kontrakt för att hålla skjuvningen under S_max = 0.35.";
      } else if (lower.includes("blast") || lower.includes("konsekvens") || lower.includes("radie")) {
        responseText = "AURA: Enligt graf-analysen har kärnsystem med många POINT-TO-POINT-integrationer högst Blast Index. Förändringar i sådana nav bör först verifieras med Blast Radius-traversering och koordineras med ansvarigt ägarteam.";
      } else if (lower.includes("gdpr") || lower.includes("personuppgift")) {
        const gdprCount = currentNodes.filter(n => Boolean(n.gdpr)).length;
        responseText = `AURA: Det finns för närvarande ${gdprCount} informationsnoder i grafen som bär personuppgifter (GDPR-klassade). Kontrollera MASTERED_BY-kopplingarna i Dataklassning för att säkerställa entydig master och skyddsklassning.`;
      } else {
        responseText = `AURA: Det aktuella systemlandskapet innehåller totalt ${currentNodes.length} arkitekturtillgångar och ${currentEdges.length} relationer. Jag rekommenderar att granska scenariot för betalningskonsolidering samt utvärdera aktiva förslag i granskningskön för att sänka den tekniska skulden.`;
      }

      res.json({ response: responseText });
    } catch (err) {
      handleRouteError(res, err, "POST /api/copilot/chat");
    }
  });

  async function createProposalRecord(input: CreateFieldProposalInput): Promise<FieldProposalRecord> {
    const repos = getRepos();
    const { nodes } = await repos.graph.getGraph();
    const targetNode = nodes.find(
      n => n.id === input.objectId || n.name.toLowerCase() === input.objectId.toLowerCase()
    );
    const currentValue = targetNode ? String((targetNode as any)[input.fieldName] ?? "Ej angivet") : "Ej angivet";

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

  app.get("/api/portfolio/obsolescence", async (_req, res) => {
    try {
      res.json(await getRepos().portfolio.listObsolescenceRecords());
    } catch (err) {
      handleRouteError(res, err, "GET /api/portfolio/obsolescence");
    }
  });

  app.post("/api/portfolio/obsolescence", async (req, res) => {
    try {
      const item = req.body;
      if (!item?.name) return res.status(400).json({ error: "Komponentnamn saknas." });
      const record = { ...item, id: item.id || `obs-${crypto.randomUUID().split("-")[0]}` };
      res.json(await getRepos().portfolio.upsertObsolescenceRecord(record));
    } catch (err) {
      handleRouteError(res, err, "POST /api/portfolio/obsolescence");
    }
  });

  app.get("/api/portfolio/replacements", async (_req, res) => {
    try {
      res.json(await getRepos().portfolio.listReplacementCandidates());
    } catch (err) {
      handleRouteError(res, err, "GET /api/portfolio/replacements");
    }
  });

  app.post("/api/portfolio/replacements", async (req, res) => {
    try {
      const item = req.body;
      if (!item?.id && !item?.name) return res.status(400).json({ error: "Ogiltig ersättningskandidat." });
      const record = { ...item, id: item.id || `rep-${crypto.randomUUID().split("-")[0]}` };
      res.json(await getRepos().portfolio.upsertReplacementCandidate(record));
    } catch (err) {
      handleRouteError(res, err, "POST /api/portfolio/replacements");
    }
  });

  app.get("/api/folders", async (_req, res) => {
    try {
      const list = await getRepos().workspace.listFolders();
      res.json(list.map(f => ({ id: f.id, name: f.name, parentId: f.parentId ?? null })));
    } catch (err) {
      handleRouteError(res, err, "GET /api/folders");
    }
  });

  app.post("/api/folders", async (req, res) => {
    const { id, name, parentId } = req.body || {};
    if (!name) return res.status(400).json({ error: "Namn saknas." });
    const folderId = id || `fold-${Date.now()}`;
    try {
      const saved = await getRepos().workspace.upsertFolder({
        id: folderId,
        name,
        parentId: parentId || undefined
      });
      res.json({ id: saved.id, name: saved.name, parentId: saved.parentId ?? null });
    } catch (err) {
      handleRouteError(res, err, "POST /api/folders");
    }
  });

  app.delete("/api/folders/:id", async (req, res) => {
    try {
      await getRepos().workspace.deleteFolder(req.params.id);
      res.json({ success: true });
    } catch (err) {
      handleRouteError(res, err, "DELETE /api/folders/:id");
    }
  });

  app.get("/api/boards", async (req, res) => {
    const { searchElement } = req.query;
    try {
      const listToProcess = await getRepos().workspace.listBoards();
      let filtered = listToProcess;
      if (searchElement) {
        const query = String(searchElement).toLowerCase();
        filtered = listToProcess.filter((b: any) =>
          b.pages?.some((p: any) =>
            p.nodes?.some((n: any) =>
              n.data?.label?.toLowerCase().includes(query)
            )
          )
        );
      }

      res.json(
        filtered.map(b => ({
          id: b.id,
          name: b.name,
          folderId: b.folderId ?? null,
          pageCount: Array.isArray(b.pages) ? b.pages.length : 0,
          revision: b.revision
        }))
      );
    } catch (err) {
      handleRouteError(res, err, "GET /api/boards");
    }
  });

  app.get("/api/boards/:id", async (req, res) => {
    try {
      const board = await getRepos().workspace.getBoardById(req.params.id);
      if (!board) return res.status(404).json({ error: "Board hittades inte." });
      res.json(board);
    } catch (err) {
      handleRouteError(res, err, "GET /api/boards/:id");
    }
  });

  app.get("/api/boards/:id/pages/:pageId/preview", async (req, res) => {
    const { id, pageId } = req.params;
    try {
      const repos = getRepos();
      const board = await repos.workspace.getBoardById(id);
      if (!board) return res.status(404).json({ error: "Board hittades inte." });

      const page =
        (board.pages as any[]).find(
          (p: any) => p.id === pageId || p.name?.toLowerCase() === pageId.toLowerCase()
        ) || (board.pages as any[])[0];
      if (!page) return res.status(404).json({ error: "Flik hittades inte." });

      const activeLensId = (typeof req.query.lensId === "string" ? req.query.lensId : page.defaultLens || "standard") as LensId;
      let lensEvaluation = undefined;
      if (activeLensId && activeLensId !== "standard") {
        const [{ nodes: gNodes, edges: gEdges }, inits, versions, bindings] = await Promise.all([
          getActiveGraphData(),
          repos.transformation.listInitiatives().then(l => l.map(i => i.record)),
          repos.portfolio.listComponentVersions(),
          repos.portfolio.listReplacements()
        ]);
        lensEvaluation = evaluatePageLens(page.nodes || [], page.edges || [], gNodes, gEdges, {
          lensId: activeLensId,
          parameterId: typeof req.query.parameterId === "string" ? req.query.parameterId : page.defaultLensParameterId,
          optionId: typeof req.query.optionId === "string" ? req.query.optionId : page.defaultLensOptionId,
          initiatives: inits,
          versions,
          bindings
        });
      }

      const svg = generateCanvasSvg(page.nodes || [], page.edges || [], page.name || "Whiteboard", {
        lensEvaluation
      });

      const format = String(req.query.format || "svg").toLowerCase();
      if (format === "json") {
        return res.json({
          boardId: board.id,
          boardName: board.name,
          pageId: page.id,
          pageName: page.name,
          nodesCount: page.nodes?.length || 0,
          edgesCount: page.edges?.length || 0,
          svg
        });
      }

      res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
      res.send(svg);
    } catch (err) {
      handleRouteError(res, err, "GET /api/boards/:id/pages/:pageId/preview");
    }
  });

  app.post("/api/boards", async (req, res) => {
    const { id, name, folderId, pages, expectedRevision } = req.body || {};
    if (!name) return res.status(400).json({ error: "Namn saknas." });
    const boardId = id || `board-${Date.now()}`;
    try {
      const saved = await getRepos().workspace.upsertBoard(
        {
          id: boardId,
          name,
          folderId: folderId || undefined,
          pages: Array.isArray(pages) ? pages : []
        },
        typeof expectedRevision === "number" ? { expectedRevision } : undefined
      );
      res.json(saved);
    } catch (err) {
      handleRouteError(res, err, "POST /api/boards");
    }
  });

  app.delete("/api/boards/:id", async (req, res) => {
    try {
      await getRepos().workspace.deleteBoard(req.params.id);
      res.json({ success: true });
    } catch (err) {
      handleRouteError(res, err, "DELETE /api/boards/:id");
    }
  });

  const domainRouteCtx: DomainRouteContext = {
    sqlDb,
    requireDb,
    getRepos,
    getActiveGraphData,
    graphStoreAdapter,
    nodeEnv,
    createProposalRecord
  };
  app.use(createStewardshipAndLifecycleRouter(domainRouteCtx));
  app.use(createGovernanceRouter(domainRouteCtx));
  app.use(createTransformationRouter(domainRouteCtx));
  app.use(createDomainIngestAndQualityRouter(domainRouteCtx));

  app.post("/api/lenses/evaluate", async (req, res) => {
    try {
      const { nodes: pageNodes = [], edges: pageEdges = [], lensId = "standard", parameterId, optionId } = req.body || {};
      const repos = getRepos();
      const [{ nodes: gNodes, edges: gEdges }, inits, versions, bindings] = await Promise.all([
        getActiveGraphData(),
        repos.transformation.listInitiatives().then(l => l.map(i => i.record)),
        repos.portfolio.listComponentVersions(),
        repos.portfolio.listReplacements()
      ]);
      const evaluation = evaluatePageLens(pageNodes, pageEdges, gNodes, gEdges, {
        lensId: lensId as LensId,
        parameterId,
        optionId,
        initiatives: inits,
        versions,
        bindings
      });
      res.json(evaluation);
    } catch (err) {
      handleRouteError(res, err, "POST /api/lenses/evaluate");
    }
  });

  app.post("/api/boards/:id/pages/:pageId/lens", async (req, res) => {
    try {
      const repos = getRepos();
      const board = await repos.workspace.getBoardById(req.params.id);
      if (!board) return res.status(404).json({ error: "Board hittades inte." });
      const pages = structuredClone(board.pages) as any[];
      const page = pages.find((p: any) => p.id === req.params.pageId) || pages[0];
      if (!page) return res.status(404).json({ error: "Flik hittades inte." });

      const { lensId = "standard", parameterId, optionId } = req.body || {};
      page.defaultLens = lensId;
      page.defaultLensParameterId = parameterId || undefined;
      page.defaultLensOptionId = optionId || undefined;

      await repos.workspace.upsertBoard(
        { id: board.id, folderId: board.folderId, name: board.name, description: board.description, pages },
        { expectedRevision: board.revision }
      );

      const [{ nodes: gNodes, edges: gEdges }, inits, versions, bindings] = await Promise.all([
        getActiveGraphData(),
        repos.transformation.listInitiatives().then(l => l.map(i => i.record)),
        repos.portfolio.listComponentVersions(),
        repos.portfolio.listReplacements()
      ]);
      const evaluation = evaluatePageLens(page.nodes || [], page.edges || [], gNodes, gEdges, {
        lensId: lensId as LensId,
        parameterId,
        optionId,
        initiatives: inits,
        versions,
        bindings
      });
      res.json(evaluation);
    } catch (err) {
      handleRouteError(res, err, "POST /api/boards/:id/pages/:pageId/lens");
    }
  });

  app.get("/api/boards/:id/compare", async (req, res) => {
    try {
      const board = await getRepos().workspace.getBoardById(req.params.id);
      if (!board) return res.status(404).json({ error: "Board hittades inte." });
      const rawPageIds = typeof req.query.pageIds === "string" ? req.query.pageIds.split(",").filter(Boolean) : undefined;
      const onlyDiff = req.query.onlyDifferences === "true" || req.query.onlyDifferences === "1";
      res.json(compareBoardPages(board, rawPageIds, onlyDiff));
    } catch (err) {
      handleRouteError(res, err, "GET /api/boards/:id/compare");
    }
  });

  app.get("/api/workspace/catalog", async (req, res) => {
    try {
      const allBoards = await getRepos().workspace.listBoards();
      const q = typeof req.query.q === "string" ? req.query.q : "";
      res.json({ entries: buildWorkspaceCatalogIndex(allBoards, q) });
    } catch (err) {
      handleRouteError(res, err, "GET /api/workspace/catalog");
    }
  });

  app.post("/api/boards/:id/pages/:pageId/next-state", async (req, res) => {
    try {
      const repos = getRepos();
      const board = await repos.workspace.getBoardById(req.params.id);
      if (!board) return res.status(404).json({ error: "Board hittades inte." });
      const cloned = structuredClone(board) as any;
      const newPage = createNextStatePage(cloned, req.params.pageId, {
        pruneRetired: Boolean(req.body?.pruneRetired),
        customName: req.body?.customName
      });
      const saved = await repos.workspace.upsertBoard(
        {
          id: cloned.id,
          folderId: cloned.folderId,
          name: cloned.name,
          description: cloned.description,
          pages: cloned.pages
        },
        { expectedRevision: board.revision }
      );
      res.json({ success: true, page: newPage, board: saved });
    } catch (err) {
      handleRouteError(res, err, "POST /api/boards/:id/pages/:pageId/next-state");
    }
  });

  app.post("/api/ea/expand-node", async (req, res) => {
    try {
      const { anchorNodeId, anchorX = 200, anchorY = 200, apmId, label, nodeType, existingApmIds = [] } = req.body || {};
      if (!anchorNodeId) return res.status(400).json({ error: "anchorNodeId krävs." });
      const { nodes: gNodes, edges: gEdges } = await getActiveGraphData();
      const expanded = expandNodeFromApmGraph(
        { anchorNodeId, anchorX, anchorY, apmId, label, nodeType, existingApmIds },
        gNodes,
        gEdges
      );
      res.json(expanded);
    } catch (err) {
      handleRouteError(res, err, "POST /api/ea/expand-node");
    }
  });

  app.get("/api/boards/:id/pages/:pageId/versions", async (req, res) => {
    try {
      const versions = await getRepos().workspace.listPageVersions(req.params.id, req.params.pageId);
      res.json({ versions });
    } catch (err) {
      handleRouteError(res, err, "GET /api/boards/:id/pages/:pageId/versions");
    }
  });

  app.post("/api/boards/:id/pages/:pageId/versions", async (req, res) => {
    try {
      const repos = getRepos();
      const board = await repos.workspace.getBoardById(req.params.id);
      if (!board) return res.status(404).json({ error: "Board hittades inte." });
      const pages = board.pages as any[];
      const page = pages.find((p: any) => p.id === req.params.pageId) || pages[0];
      if (!page) return res.status(404).json({ error: "Flik hittades inte." });

      const existingVersions = await repos.workspace.listPageVersions(board.id, page.id);
      const snap = buildPageVersionSnapshot(
        board,
        page,
        existingVersions,
        {
          label: req.body?.label,
          savedBy: req.body?.savedBy || (req as any).user?.name || "Arkitekt"
        }
      );
      const savedSnap = await repos.workspace.savePageVersionSnapshot(snap);
      res.json(savedSnap);
    } catch (err) {
      handleRouteError(res, err, "POST /api/boards/:id/pages/:pageId/versions");
    }
  });

  app.post("/api/boards/:id/pages/:pageId/versions/:versionNumber/restore", async (req, res) => {
    try {
      const repos = getRepos();
      const board = await repos.workspace.getBoardById(req.params.id);
      if (!board) return res.status(404).json({ error: "Board hittades inte." });
      const pages = structuredClone(board.pages) as any[];
      const page = pages.find((p: any) => p.id === req.params.pageId) || pages[0];
      if (!page) return res.status(404).json({ error: "Flik hittades inte." });

      const snap = await repos.workspace.getPageVersion(
        board.id,
        page.id,
        Number(req.params.versionNumber)
      );
      if (!snap) {
        return res.status(404).json({ error: `Version v${req.params.versionNumber} hittades inte.` });
      }
      applyPageVersionSnapshotToPage(page, snap);
      await repos.workspace.upsertBoard(
        { id: board.id, folderId: board.folderId, name: board.name, description: board.description, pages },
        { expectedRevision: board.revision }
      );
      pushPageUpdateToYjs(board.id, page.id, page.nodes, page.edges);
      res.json({ success: true, page, restoredVersion: snap.versionNumber });
    } catch (err) {
      handleRouteError(res, err, "POST /api/boards/:id/pages/:pageId/versions/:versionNumber/restore");
    }
  });

  app.get("/api/boards/:id/pages/:pageId/diff", async (req, res) => {
    try {
      const repos = getRepos();
      const board = await repos.workspace.getBoardById(req.params.id);
      if (!board) return res.status(404).json({ error: "Board hittades inte." });
      const pages = board.pages as any[];
      const page = pages.find((p: any) => p.id === req.params.pageId) || pages[0];
      if (!page) return res.status(404).json({ error: "Flik hittades inte." });

      let baseNodes: any[] = [];
      let baseEdges: any[] = [];
      let baseLabel = "Tom baslinje";

      if (req.query.againstVersion !== undefined) {
        const vers = await repos.workspace.listPageVersions(board.id, page.id);
        const v = vers.find(x => x.versionNumber === Number(req.query.againstVersion));
        if (!v) return res.status(404).json({ error: `Version v${req.query.againstVersion} hittades inte.` });
        baseNodes = v.nodes;
        baseEdges = v.edges;
        baseLabel = v.label;
      } else if (typeof req.query.againstPageId === "string") {
        const other = pages.find((p: any) => p.id === req.query.againstPageId);
        if (!other) return res.status(404).json({ error: "Jämförelseflik hittades inte." });
        baseNodes = other.nodes || [];
        baseEdges = other.edges || [];
        baseLabel = other.name;
      }

      const diff = diffTwoNodeEdgeSets(
        board.id,
        page.id,
        baseLabel,
        baseNodes,
        baseEdges,
        page.name,
        page.nodes || [],
        page.edges || []
      );
      res.json(diff);
    } catch (err) {
      handleRouteError(res, err, "GET /api/boards/:id/pages/:pageId/diff");
    }
  });

  app.get("/api/mcp", (_req, res) => {
    res.json({
      status: "ok",
      name: "free-ea-studio-mcp",
      protocolVersion: "2024-11-05",
      toolsCount: MCP_TOOLS.length,
      tools: MCP_TOOLS.map(t => ({ name: t.name, description: t.description }))
    });
  });

  app.post("/api/mcp", async (req, res) => {
    try {
      const response = await handleMcpJsonRpc(req.body, {
        sqlDb,
        requireDatabase: true,
        getGraph: getActiveGraphData,
        graphStoreAdapter,
        createProposal: createProposalRecord,
        onPageUpdated: pushPageUpdateToYjs
      });
      if (response?.error?.data?.statusCode === 503) {
        return res.status(503).json(response);
      }
      res.json(response);
    } catch (err: any) {
      const status = resolveRouteErrorStatus(err);
      res.status(status).json({
        jsonrpc: "2.0",
        id: req.body?.id || null,
        error: {
          code: -32000,
          message: err?.message || "Internt MCP-serverfel",
          ...(status !== 500 ? { data: { statusCode: status } } : {})
        }
      });
    }
  });

  const serveStatic = options.serveStatic ?? (nodeEnv === "production");
  if (serveStatic) {
    const localFrontendPath = path.join(__dirname, "../../frontend/dist");
    const dockerFrontendPath = path.join(__dirname, "../frontend/dist");
    const frontendPath = fs.existsSync(localFrontendPath) ? localFrontendPath : dockerFrontendPath;

    if (fs.existsSync(frontendPath)) {
      app.use(express.static(frontendPath));
      app.get("*", (req, res) => {
        if (!req.path.startsWith("/api/")) {
          res.sendFile(path.join(frontendPath, "index.html"));
        } else {
          res.status(404).json({ error: "API-endpoint hittades inte." });
        }
      });
    } else {
      app.use("/api/*", (_req, res) => {
        res.status(404).json({ error: "API-endpoint hittades inte." });
      });
    }
  }

  app.use((err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) {
      return next(err);
    }
    if (err?.type === "entity.too.large" || err?.status === 413) {
      return res.status(413).json({ error: "Payloaden överskrider tillåten maxgräns (2 MB)." });
    }
    if (err instanceof SyntaxError && "body" in err) {
      return res.status(400).json({ error: "Ogiltigt JSON-format i anropet." });
    }
    console.error("[EXPRESS UNHANDLED ERROR]:", err);
    res.status(500).json({
      error: nodeEnv === "production" ? "Internt serverfel." : err?.message || "Internt serverfel."
    });
  });

  async function closeResources(): Promise<void> {
    if (driver && typeof driver.close === "function") {
      try {
        await driver.close();
        console.log("[SHUTDOWN] Neo4j driver closed cleanly.");
      } catch (err) {
        console.warn("[SHUTDOWN] Error closing Neo4j driver:", err);
      }
    }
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
    verifySessionToken,
    getActiveGraphData,
    graphStoreAdapter,
    closeResources
  };
}

export function createApp(options: CreateAppOptions = {}): express.Express {
  return createAppBundle(options).app;
}
