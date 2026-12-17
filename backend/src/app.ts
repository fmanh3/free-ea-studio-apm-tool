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
import { SpecBuilder } from "./mcp/specBuilder";
import { workflowSpecs } from "./workflows";
import { generateCanvasSvg } from "./canvasRenderer";
import {
  EANode,
  EAEdge,
  GraphStoreAdapter,
  validateEAEdgePayload,
  validateEANodePayload
} from "./types/coreTypes";
import { generateDecoupledLandscape } from "./services/seedLandscape";
import { calculatePolymorphicSeams, applyPolymorphicSeamMove, SEAM_BUDGET_S_MAX, SeamMoveAction } from "./services/seamsEngine";
import { computeCapabilityCoverage } from "./services/capabilityRealisation";
import { applySealGuardOnNodeUpdate } from "./services/sealEngine";
import { evaluatePageLens, LensId } from "./services/lensesEngine";
import {
  compareBoardPages,
  buildWorkspaceCatalogIndex,
  createNextStatePage,
  expandNodeFromApmGraph,
  listPageVersions,
  savePageVersion,
  restorePageVersion,
  diffTwoNodeEdgeSets
} from "./services/eaWorkspaceEngine";
import {
  CYPHER_EDGE_RETURN_PROJECTION,
  buildNeo4jMergeEdgeCypher,
  normalizeNeo4jEdgeRecord,
  serializeEdgeForNeo4j
} from "./services/neo4jEdgeMapper";
import { configureDomainPersistence, hydrateAllDomainSlices } from "./services/statePersistence";
import {
  CreateFieldProposalInput,
  createDefaultFieldProposals,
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
import type { SqlDatabase } from "./db/database";
import { checkDatabaseReadiness } from "./db/migrator";
import { DomainRouteContext } from "./routes/routeContext";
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
  verifySessionToken: (token?: string | null) => UserSession | null;
  getActiveGraphData: () => Promise<{ nodes: EANode[]; edges: EAEdge[] }>;
  graphStoreAdapter: GraphStoreAdapter;
  closeResources: () => Promise<void>;
}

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

  let db: any;
  if (options.enableFirestore) {
    try {
      db = new Firestore({
        databaseId: options.firestoreDatabaseId || process.env.FIRESTORE_DATABASE_ID || undefined,
        ignoreUndefinedProperties: true
      });
      configureDomainPersistence(db);
      void hydrateAllDomainSlices().then(({ hydratedKeys }) => {
        if (hydratedKeys.length > 0) {
          console.log(`[statePersistence] Hydrated domain slices from Firestore: ${hydratedKeys.join(", ")}`);
        }
      });
      console.log(`Google Cloud Firestore active (Production). Database ID: ${options.firestoreDatabaseId || process.env.FIRESTORE_DATABASE_ID || "(default)"}`);
    } catch (err) {
      console.error("Failed to initialize Google Cloud Firestore:", err);
    }
  }

  let foldersDb = [
    { id: "fold-1", name: "Domän: Kund & Marknad", parentId: null },
    { id: "fold-2", name: "Domän: Ekonomi & Finans", parentId: null },
    { id: "fold-ea-manual", name: "Domän: EA Metamodeller & Processer", parentId: null }
  ];

  let boardsDb: any[] = [
    {
      id: "board-1",
      name: "Kundcenter Onboarding-flow",
      folderId: "fold-1",
      pages: [
        {
          id: "page-1",
          name: "Strategi & Förmågor",
          nodes: [
            {
              id: "node-1",
              type: "actorNode",
              position: { x: 340, y: 75 },
              data: { label: "Kundcenter-medarbetare", description: "Hanterar kundregistrering via telefon och kontor." }
            },
            {
              id: "node-2",
              type: "processNode",
              position: { x: 340, y: 195 },
              data: { label: "Skapa onboarding-ärende", description: "Medarbetare registrerar nytt onboarding-ärende i CRM." }
            },
            {
              id: "node-3",
              type: "apmRefNode",
              position: { x: 335, y: 345 },
              data: { label: "CRM Core", tempo: 12, criticality: "Medium" }
            }
          ],
          edges: [
            { id: "e1-2", source: "node-1", target: "node-2", animated: true },
            { id: "e2-3", source: "node-2", target: "node-3" }
          ]
        },
        {
          id: "page-2",
          name: "System & Dataflöden",
          nodes: [],
          edges: []
        }
      ]
    }
  ];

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

  if (options.seedWorkflows) {
    SpecBuilder.setYjsSyncHandler(pushPageUpdateToYjs);
    void (async () => {
      try {
        if (db) {
          try {
            await db.collection("folders").doc("fold-ea-manual").set(
              { name: "Domän: EA Metamodeller & Processer", parentId: null },
              { merge: true }
            );
          } catch (fsErr) {
            console.warn("[SEEDING] Could not ensure fold-ea-manual folder in Firestore:", fsErr);
          }
        }

        for (const spec of workflowSpecs) {
          await SpecBuilder.applySpec(spec, boardsDb, db || undefined);
        }
        const workflowBoard = boardsDb.find(b => b.id === "board-ea-workflows");
        if (workflowBoard && workflowBoard.pages) {
          const b1 = boardsDb.find(b => b.id === "board-1");
          if (b1) {
            b1.name = "6. Upphandlingsflöde & Make-vs-Buy (Hypotes till Beslut)";
            b1.pages = JSON.parse(JSON.stringify(workflowBoard.pages));
          }
        }
        console.log(`Seeded ${workflowSpecs.length} workflow pages successfully (Firestore write: ${Boolean(db)}).`);
      } catch (err) {
        console.error("Failed to seed workflow specs:", err);
      }
    })();
  }

  const ACTIVE_SESSIONS = new Map<string, UserSession>();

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
  if (nodeEnv === "production" && isEphemeralSessionSecret && options.enableFirestore) {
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

  function verifySessionToken(token?: string | null): UserSession | null {
    return verifySignedSessionToken(token, SESSION_SECRET, ACTIVE_SESSIONS);
  }

  function isAuthorizedMcp(req: express.Request): boolean {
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
    if (verifySessionToken(bearerToken)) {
      return true;
    }
    return false;
  }

  app.post("/api/auth/login", (req, res) => {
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
      authRateLimiter.reset(`login:${clientIp}`);
      const userSession: UserSession = { name: "Team Medlem", email: "dev@example.org", authMethod: "dev_password" };
      const sessionToken = createSignedSessionToken(userSession, SESSION_SECRET);
      ACTIVE_SESSIONS.set(sessionToken, userSession);
      res.json({
        success: true,
        token: sessionToken,
        user: userSession
      });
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

      authRateLimiter.reset(`google:${clientIp}`);

      const userSession: UserSession = {
        name: payload.name || "Namnlös användare",
        email: email,
        authMethod: "oidc",
        picture: payload.picture
      };
      const sessionToken = createSignedSessionToken(userSession, SESSION_SECRET);

      ACTIVE_SESSIONS.set(sessionToken, userSession);
      console.log(`[AUTH GOOGLE] Successful SSO login. Email: ${email}, Name: ${userSession.name}`);

      res.json({
        success: true,
        token: sessionToken,
        user: userSession
      });
    } catch (err: any) {
      console.error("Google verify error:", err);
      res.status(500).json({ success: false, error: "Internt fel vid verifiering mot Google." });
    }
  });

  const authMiddleware = (req: express.Request, res: express.Response, next: express.NextFunction) => {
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

    if (req.path.startsWith("/api/mcp")) {
      if (isAuthorizedMcp(req)) {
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
    const session = verifySessionToken(token);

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
  };

  app.use(createApiRateLimiter());
  app.use(authMiddleware);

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
      console.log("Could not initialize Neo4j driver, running in hybrid/mock fallback mode.");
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
    if (driver) {
      const session = driver.session();
      try {
        await session.run("RETURN 1");
        return res.status(200).json({ status: "OK", probe: "livez", database: "Connected to Graph DB" });
      } catch (error: any) {
        console.warn("[/healthz] Neo4j ping failed, reporting degraded bimodal fallback:", error.message);
        return res.status(200).json({ status: "OK", probe: "livez", database: "Mock Fallback (Neo4j unreachable)", degraded: true });
      } finally {
        await session.close();
      }
    }
    res.status(200).json({ status: "OK", probe: "livez", database: options.sqlDb ? "PostgreSQL configured (see /readyz)" : "No SQL DB configured" });
  });

  let mockScenarios = [
    {
      id: "sc-1",
      name: "Avveckling av Mainframe Billing Engine (COBOL Core)",
      background: "Vår 35 år gamla stordatorbaserade reskontra (Mainframe Billing Engine) bär kritisk data och skapar hög plattforms- och kontrakts-skjuvning. Vi måste avveckla och migrera den till CloudPay Target Ledger innan 2027.",
      status: "Under utredning",
      affectedSystems: ["Mainframe Billing Engine", "SAP Invoice Scheduler", "Payment Broker Gateway"],
      decisions: [
        {
          id: "dec-1",
          title: "Val av ny reskontraplattform",
          question: "Hur bör vi ersätta den gamla stordatorreskontran för att reducera teknisk skuld och uppfylla GDPR?",
          status: "Under utredning",
          criteria: [
            { key: "crit-1", name: "Reducering av Tekniskt Skuld" },
            { key: "crit-2", name: "Lågt Skjuvningsbetyg (Shearing)" },
            { key: "crit-3", name: "GDPR & Data-isolering" },
            { key: "crit-4", name: "Migreringshastighet (Tempo)" }
          ],
          alternatives: [
            {
              id: "alt-1",
              name: "Alt A: Totalmoln-klyvning (Event-driven Azure Hub)",
              description: "Vi bygger en modern, egenutvecklad händelsestyrd reskontrahub i Azure Container Apps. Ger full kontroll.",
              isRecommended: true,
              isApproved: false,
              bedomningar: [
                { criterionKey: "crit-1", score: 5, motivering: "Raderar ut all COBOL-skuld helt och hållet." },
                { criterionKey: "crit-2", score: 5, motivering: "Sänker skjuvningen till 0.05 genom att anpassa sig efter webbens tempo." },
                { criterionKey: "crit-3", score: 5, motivering: "Full kontroll över dataflöden, lätt att genomföra GDPR-radering." },
                { criterionKey: "crit-4", score: 2, motivering: "Mycket komplex utveckling, tar minst 18 månader att bygga." }
              ]
            },
            {
              id: "alt-2",
              name: "Alt B: Tolerera & Wrapa (REST API Adapter)",
              description: "Vi behåller COBOL-kärnan men bygger en REST-adapter ovanpå för att möta webbens behov.",
              isRecommended: false,
              isApproved: false,
              bedomningar: [
                { criterionKey: "crit-1", score: 2, motivering: "Stordatorns tekniska skuld kvarstår orörd." },
                { criterionKey: "crit-2", score: 3, motivering: "Adaptern tolererar klyftan, men minskar inte den underliggande risken." },
                { criterionKey: "crit-3", score: 2, motivering: "Svårt att garantera radering i gamla on-premise tabeller." },
                { criterionKey: "crit-4", score: 5, motivering: "Blixtsnabb lösning som kan driftsättas på 3 månader." }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "sc-2",
      name: "Konsolidering av Kundprofil-Data (CRM-harmonisering)",
      background: "Kunddata är splittrad mellan Mina Sidor-portalen, CRM-systemet och lokala register, vilket leder till synkroniseringsfördröjningar och regulatoriska compliance-risker.",
      status: "Under utredning",
      affectedSystems: ["Mina Sidor Portal", "CRM Core"],
      decisions: [
        {
          id: "dec-2",
          title: "Etablering av Master-Data Hub",
          question: "Var ska organisationens officiella kundprofil-mästare ligga för att säkra regelefterlevnad?",
          status: "Under utredning",
          criteria: [
            { key: "crit-1", name: "Efterlevnad (GDPR radering)" },
            { key: "crit-2", name: "SLA & Synkhastighet" },
            { key: "crit-3", name: "Systemkomplexitet (Antal flöden)" }
          ],
          alternatives: [
            {
              id: "alt-2-1",
              name: "Alt A: Centraliserad MDM Hub (Master Data)",
              description: "Vi bygger en central, auktoritativ Master-Data Management-hub i vårt moln för alla kundprofiler.",
              isRecommended: true,
              isApproved: false,
              bedomningar: [
                { criterionKey: "crit-1", score: 5, motivering: "Auktoritativ källa, ger 100% spårbarhet och enkel radering." },
                { criterionKey: "crit-2", score: 4, motivering: "Hög prestanda via läscachning i molnet." },
                { criterionKey: "crit-3", score: 4, motivering: "Kräver omdirigering av alla existerande point-to-point flöden." }
              ]
            },
            {
              id: "alt-2-2",
              name: "Alt B: Event-Driven Kafka Synk (Distribuerad)",
              description: "Vi låter alla system behålla sina databaser men synkar förändringar asynkront via Kafka.",
              isRecommended: false,
              isApproved: false,
              bedomningar: [
                { criterionKey: "crit-1", score: 3, motivering: "PII lagras fortfarande på several ställen, svårt att garantera fullständig audit." },
                { criterionKey: "crit-2", score: 5, motivering: "Realtidssynk under sekunden via event streams." },
                { criterionKey: "crit-3", score: 2, motivering: "Ökar driftskomplexiteten markant med distribuerat tillstånd." }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "sc-3",
      name: "Resilienssäkring av Utbetalningsflödet",
      background: "Utbetalningsmotorn bär alla kritiska finansiella transaktioner men saknar katastrofsäkring (Disaster Recovery). Om det går ner stannar hela verksamheten.",
      status: "Under utredning",
      affectedSystems: ["Utbetalningsmotor Core"],
      decisions: [
        {
          id: "dec-3",
          title: "Val av High-Availability Arkitektur",
          question: "Hur uppnår vi 99.99% resiliens för vårt mest kritiska transaktionsflöde?",
          status: "Under utredning",
          criteria: [
            { key: "crit-1", name: "Resiliens & Drifttid (RTO/RPO)" },
            { key: "crit-2", name: "Årlig Driftskostnad" },
            { key: "crit-3", name: "Påverkan på Integrationer" }
          ],
          alternatives: [
            {
              id: "alt-3-1",
              name: "Alt A: Multi-Region Active-Active i AWS",
              description: "Fullt redundant, distribuerat transaktionsflöde som körs aktivt i två oberoende datacenter.",
              isRecommended: true,
              isApproved: false,
              bedomningar: [
                { criterionKey: "crit-1", score: 5, motivering: "Noll sekunders nedtid (RTO=0) vid regionkrasch." },
                { criterionKey: "crit-2", score: 1, motivering: "Mycket dyr driftskostnad (dubbla infrastrukturlicenser)." },
                { criterionKey: "crit-3", score: 4, motivering: "Kräver global databassynk, vilket ökar källkodskomplexiteten." }
              ]
            },
            {
              id: "alt-3-2",
              name: "Alt B: Active-Passive (Varm reserv i Azure)",
              description: "En aktiv instans i drift med en kontinuerligt synkad reserv redo att startas vid krasch.",
              isRecommended: false,
              isApproved: false,
              bedomningar: [
                { criterionKey: "crit-1", score: 3, motivering: "15 minuters återställningstid (RTO=15m) med viss risk för transaktionsglapp." },
                { criterionKey: "crit-2", score: 4, motivering: "Mycket kostnadseffektivt då reserven körs på sparlåga." },
                { criterionKey: "crit-3", score: 5, motivering: "Minimal påverkan, enkla DNS-pekare swapping vid failover." }
              ]
            }
          ]
        }
      ]
    }
  ];

  const initialSeededData = generateDecoupledLandscape();
  let graphNodesDb: EANode[] = [...initialSeededData.nodes];
  let graphEdgesDb: EAEdge[] = [...initialSeededData.edges];

  async function getActiveGraphData(): Promise<{ nodes: EANode[]; edges: EAEdge[] }> {
    if (driver) {
      const session = driver.session();
      try {
        const nodesRes = await session.run(`
          MATCH (n)
          RETURN n {.*, id: n.id, type: labels(n)[0]} AS node
        `);
        const edgesRes = await session.run(`
          MATCH (s)-[r]->(t)
          RETURN ${CYPHER_EDGE_RETURN_PROJECTION} AS edge
        `);
        return {
          nodes: nodesRes.records.map((row: any) => row.get("node")),
          edges: edgesRes.records.map((row: any) => normalizeNeo4jEdgeRecord(row.get("edge")))
        };
      } catch (neoErr) {
        console.warn("[getActiveGraphData] Neo4j read failed. Dynamic failover to in-memory fallback.", neoErr);
      } finally {
        await session.close();
      }
    }
    return { nodes: graphNodesDb, edges: graphEdgesDb };
  }

  async function upsertGraphNode(rawNode: EANode): Promise<EANode> {
    const existingMem = graphNodesDb.find(n => n.id === rawNode.id);
    const node = applySealGuardOnNodeUpdate(existingMem, rawNode);
    if (driver) {
      const session = driver.session();
      try {
        const { id, type, ...properties } = node;
        const cleanType = type.replace(/[^a-zA-Z0-9_]/g, "");
        await session.run(`
          MERGE (n:${cleanType} {id: $id})
          SET n = $properties
          SET n.id = $id
          RETURN n
        `, { id, properties });
        return node;
      } catch (neoErr) {
        console.warn("[upsertGraphNode] Neo4j write failed. Dynamic failover to in-memory fallback.", neoErr);
      } finally {
        await session.close();
      }
    }
    const idx = graphNodesDb.findIndex(n => n.id === node.id);
    if (idx !== -1) {
      graphNodesDb[idx] = { ...graphNodesDb[idx], ...node };
    } else {
      graphNodesDb.push(node);
    }
    return graphNodesDb.find(n => n.id === node.id) || node;
  }

  async function deleteGraphNode(id: string): Promise<void> {
    if (driver) {
      const session = driver.session();
      try {
        await session.run(`
          MATCH (n {id: $id})
          DETACH DELETE n
        `, { id });
        return;
      } catch (neoErr) {
        console.warn("[deleteGraphNode] Neo4j failed. Dynamic failover to in-memory fallback.", neoErr);
      } finally {
        await session.close();
      }
    }
    graphNodesDb = graphNodesDb.filter(n => n.id !== id);
    graphEdgesDb = graphEdgesDb.filter(e => e.sourceId !== id && e.targetId !== id);
  }

  async function upsertGraphEdge(edge: EAEdge): Promise<EAEdge> {
    if (driver) {
      const session = driver.session();
      try {
        const serialized = serializeEdgeForNeo4j(edge);
        await session.run(buildNeo4jMergeEdgeCypher(serialized.cleanType), {
          sourceId: serialized.sourceId,
          targetId: serialized.targetId,
          id: serialized.id,
          props: serialized.props
        });
        return edge;
      } catch {
        console.warn("[upsertGraphEdge] Neo4j failed. Dynamic failover to in-memory fallback.");
      } finally {
        await session.close();
      }
    }
    const idx = graphEdgesDb.findIndex(e => e.id === edge.id);
    if (idx !== -1) {
      graphEdgesDb[idx] = { ...graphEdgesDb[idx], ...edge };
    } else {
      graphEdgesDb.push(edge);
    }
    return edge;
  }

  async function deleteGraphEdge(id: string): Promise<void> {
    if (driver) {
      const session = driver.session();
      try {
        await session.run(`
          MATCH ()-[r {id: $id}]->()
          DELETE r
        `, { id });
        return;
      } catch (neoErr) {
        console.warn("[deleteGraphEdge] Neo4j failed. Dynamic failover to in-memory fallback.", neoErr);
      } finally {
        await session.close();
      }
    }
    graphEdgesDb = graphEdgesDb.filter(e => e.id !== id);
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
    } catch (err: any) {
      console.error("[GET /api/seams] Error:", err);
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/seams/:seamId/action", async (req, res) => {
    const { seamId } = req.params;
    const { action } = req.body as { action: SeamMoveAction };
    if (!["Isolera", "Synkronisera", "Klyva", "Sammanfoga"].includes(action)) {
      return res.status(400).json({ error: "Ogiltigt arkitekturdrag." });
    }
    try {
      const result = await applyPolymorphicSeamMove(graphStoreAdapter, seamId, action);
      res.json(result);
    } catch (err: any) {
      console.error("[POST /api/seams/:seamId/action] Seam move failed.");
      res.status(err.message?.includes("hittades inte") ? 404 : 400).json({ error: err.message });
    }
  });

  app.get("/api/capabilities/coverage", async (_req, res) => {
    try {
      const { nodes, edges } = await getActiveGraphData();
      const coverage = computeCapabilityCoverage(nodes, edges);
      res.json({ coverage });
    } catch (err: any) {
      console.error("[GET /api/capabilities/coverage] Error:", err);
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/scenarios", (_req, res) => {
    res.json(mockScenarios);
  });

  app.post("/api/scenarios/:scenarioId/decide", (req, res) => {
    const { scenarioId } = req.params;
    const { decisionId, alternativeId } = req.body;

    const scenario = mockScenarios.find(s => s.id === scenarioId);
    if (!scenario) {
      return res.status(404).json({ error: "Scenario hittades inte." });
    }

    const decision = scenario.decisions.find(d => d.id === decisionId);
    if (!decision) {
      return res.status(404).json({ error: "Beslut hittades inte." });
    }

    decision.status = "Beslutat";
    decision.alternatives.forEach(alt => {
      alt.isApproved = alt.id === alternativeId;
    });

    res.json({
      success: true,
      message: `Beslut fattat! Det vinnande alternativet var: ${decision.alternatives.find(a => a.isApproved)?.name}`,
      scenario
    });
  });

  app.get("/api/graph/nodes", async (_req, res) => {
    try {
      if (driver) {
        const session = driver.session();
        try {
          const result = await session.run(`
            MATCH (n)
            RETURN n {.*, id: n.id, type: labels(n)[0]} AS node
          `);
          const list = result.records.map((row: any) => row.get("node"));
          return res.json(list);
        } catch (neoErr) {
          console.warn("[GET /api/graph/nodes] Neo4j connection failed. Dynamic failover to in-memory fallback.", neoErr);
        } finally {
          await session.close();
        }
      }
      res.json(graphNodesDb);
    } catch (err: any) {
      console.error("[GET /api/graph/nodes] Error:", err);
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/graph/edges", async (_req, res) => {
    try {
      if (driver) {
        const session = driver.session();
        try {
          const result = await session.run(`
            MATCH (s)-[r]->(t)
            RETURN ${CYPHER_EDGE_RETURN_PROJECTION} AS edge
          `);
          const list = result.records.map((row: any) => normalizeNeo4jEdgeRecord(row.get("edge")));
          return res.json(list);
        } catch (neoErr) {
          console.warn("[GET /api/graph/edges] Neo4j connection failed. Dynamic failover to in-memory fallback.", neoErr);
        } finally {
          await session.close();
        }
      }
      res.json(graphEdgesDb);
    } catch (err: any) {
      console.error("[GET /api/graph/edges] Error:", err);
      res.status(500).json({ error: err.message });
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
    } catch (err: any) {
      console.error("[POST /api/graph/nodes] Error:", err);
      res.status(500).json({ error: err.message });
    }
  });

  app.delete("/api/graph/nodes/:id", async (req, res) => {
    const { id } = req.params;
    try {
      if (driver) {
        const session = driver.session();
        try {
          await session.run(`
            MATCH (n {id: $id})
            DETACH DELETE n
          `, { id });
          return res.json({ success: true });
        } catch (neoErr) {
          console.warn("[DELETE /api/graph/nodes] Neo4j failed. Dynamic failover to in-memory fallback.", neoErr);
        } finally {
          await session.close();
        }
      }

      graphNodesDb = graphNodesDb.filter(n => n.id !== id);
      graphEdgesDb = graphEdgesDb.filter(e => e.sourceId !== id && e.targetId !== id);
      res.json({ success: true });
    } catch (err: any) {
      console.error("[DELETE /api/graph/nodes] Error:", err);
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/graph/edges", async (req, res) => {
    const validation = validateEAEdgePayload(req.body);
    if (!validation.valid) {
      return res.status(400).json({ error: validation.errors.join(" ") });
    }
    const edge = validation.value;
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

    try {
      if (driver) {
        const session = driver.session();
        try {
          const serialized = serializeEdgeForNeo4j(edge);
          await session.run(buildNeo4jMergeEdgeCypher(serialized.cleanType), {
            sourceId: serialized.sourceId,
            targetId: serialized.targetId,
            id: serialized.id,
            props: serialized.props
          });
          return res.json(edge);
        } catch {
          console.warn("[POST /api/graph/edges] Neo4j failed. Dynamic failover to in-memory fallback.");
        } finally {
          await session.close();
        }
      }

      const idx = graphEdgesDb.findIndex(e => e.id === edge.id);
      if (idx !== -1) {
        graphEdgesDb[idx] = edge;
      } else {
        graphEdgesDb.push(edge);
      }
      res.json(edge);
    } catch (err: any) {
      console.error("[POST /api/graph/edges] Error:", err);
      res.status(500).json({ error: err.message });
    }
  });

  app.delete("/api/graph/edges/:id", async (req, res) => {
    const { id } = req.params;
    try {
      if (driver) {
        const session = driver.session();
        try {
          await session.run(`
            MATCH ()-[r {id: $id}]->()
            DELETE r
          `, { id });
          return res.json({ success: true });
        } catch (neoErr) {
          console.warn("[DELETE /api/graph/edges] Neo4j failed. Dynamic failover to in-memory fallback.", neoErr);
        } finally {
          await session.close();
        }
      }

      graphEdgesDb = graphEdgesDb.filter(e => e.id !== id);
      res.json({ success: true });
    } catch (err: any) {
      console.error("[DELETE /api/graph/edges] Error:", err);
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/graph/seed", async (_req, res) => {
    try {
      const data = generateDecoupledLandscape();
      if (driver) {
        const session = driver.session();
        try {
          await session.executeWrite(async (tx: any) => {
            await tx.run("MATCH (n) DETACH DELETE n");
            for (const n of data.nodes) {
              const { id, type, ...properties } = n;
              const cleanType = type.replace(/[^a-zA-Z0-9_]/g, "");
              await tx.run(
                `
                MERGE (node:${cleanType} {id: $id})
                SET node = $properties
                SET node.id = $id
              `,
                { id, properties }
              );
            }

            for (const e of data.edges) {
              const serialized = serializeEdgeForNeo4j(e);
              await tx.run(buildNeo4jMergeEdgeCypher(serialized.cleanType), {
                sourceId: serialized.sourceId,
                targetId: serialized.targetId,
                id: serialized.id,
                props: serialized.props
              });
            }
          });
          return res.json({ success: true, message: `Neo4j databasen rensades och fylldes med ${data.nodes.length} noder och ${data.edges.length} relationer!` });
        } catch (neoErr) {
          console.warn("[POST /api/graph/seed] Neo4j failed. Dynamic failover to in-memory fallback.", neoErr);
        } finally {
          await session.close();
        }
      }

      graphNodesDb = [...data.nodes];
      graphEdgesDb = [...data.edges];
      res.json({ success: true, message: `Mock fallbacks rensades och fylldes med ${data.nodes.length} noder och ${data.edges.length} relationer!` });
    } catch (err: any) {
      console.error("[POST /api/graph/seed] Error:", err);
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/graph/bulk-import", async (req, res) => {
    const { nodes = [], edges = [] } = req.body;

    if (!Array.isArray(nodes) || !Array.isArray(edges)) {
      return res.status(400).json({ error: "Ogiltig payload. 'nodes' och 'edges' måste vara listor (arrays)." });
    }

    try {
      if (driver) {
        const session = driver.session();
        try {
          let importedNodes = 0;
          let importedEdges = 0;

          await session.executeWrite(async (tx: any) => {
            for (const n of nodes) {
              const { id, type, ...properties } = n;
              const cleanType = type.replace(/[^a-zA-Z0-9_]/g, "");
              await tx.run(`
                MERGE (node:${cleanType} {id: $id})
                SET node += $properties
                SET node.id = $id
              `, { id, properties });
              importedNodes++;
            }

            for (const e of edges) {
              const serialized = serializeEdgeForNeo4j(e);
              await tx.run(
                `
                MATCH (s {id: $sourceId})
                MATCH (t {id: $targetId})
                MERGE (s)-[r:${serialized.cleanType} {id: $id}]->(t)
                SET r += $properties
                SET r.sourceId = $sourceId
                SET r.targetId = $targetId
              `,
                {
                  sourceId: serialized.sourceId,
                  targetId: serialized.targetId,
                  id: serialized.id,
                  properties: serialized.props
                }
              );
              importedEdges++;
            }
          });

          return res.json({ success: true, message: `Neo4j uppdaterades (merge) med ${importedNodes} noder och ${importedEdges} kopplingar.` });
        } catch {
          console.warn("[POST /api/graph/bulk-import] Neo4j failed. Dynamic failover to in-memory fallback.");
        } finally {
          await session.close();
        }
      }

      let importedNodes = 0;
      nodes.forEach((n: any) => {
        const idx = graphNodesDb.findIndex((existing) => existing.id === n.id);
        if (idx !== -1) {
          graphNodesDb[idx] = { ...graphNodesDb[idx], ...n };
        } else {
          graphNodesDb.push(n);
        }
        importedNodes++;
      });

      let importedEdges = 0;
      edges.forEach((e: any) => {
        const idx = graphEdgesDb.findIndex((existing) => existing.id === e.id);
        if (idx !== -1) {
          graphEdgesDb[idx] = { ...graphEdgesDb[idx], ...e };
        } else {
          graphEdgesDb.push(e);
        }
        importedEdges++;
      });

      res.json({ success: true, message: `Mock fallbacks uppdaterades (merge) med ${importedNodes} noder och ${importedEdges} kopplingar.` });
    } catch (err: any) {
      console.error("[POST /api/graph/bulk-import] Error:", err);
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/graph/blast-radius/:nodeId", async (req, res) => {
    const { nodeId } = req.params;
    try {
      if (driver) {
        const session = driver.session();
        try {
          const startResult = await session.run(`
            MATCH (n {id: $nodeId})
            RETURN n {.*, id: n.id, type: labels(n)[0]} AS node
          `, { nodeId });

          if (startResult.records.length === 0) {
            return res.status(404).json({ error: "Start-nod hittades inte." });
          }
          const startNode = startResult.records[0].get("node");

          const pathResult = await session.run(`
            MATCH (start {id: $nodeId})
            MATCH path = (start)-[r*1..3]-(affected)
            RETURN affected {.*, id: affected.id, type: labels(affected)[0]} AS node,
                   [rel IN relationships(path) | {
                     id: coalesce(rel.id, elementId(rel)),
                     sourceId: startNode(rel).id,
                     targetId: endNode(rel).id,
                     type: type(rel),
                     coupling: rel.coupling,
                     contract: coalesce(rel.contract, rel.kontrakt),
                     kontrakt: coalesce(rel.kontrakt, rel.contract)
                   }] AS relationships,
                   length(path) AS distance
          `, { nodeId });

          const affectedNodesMap = new Map<string, any>();
          const affectedEdgesMap = new Map<string, any>();

          pathResult.records.forEach((row: any) => {
            const node = row.get("node");
            const rawDist = row.get("distance");
            const dist = typeof rawDist === "number" ? rawDist : Number(rawDist?.low ?? rawDist ?? 1);
            const rels = row.get("relationships");

            if (!affectedNodesMap.has(node.id)) {
              affectedNodesMap.set(node.id, { ...node, distance: dist });
            }

            rels.forEach((rel: any) => {
              affectedEdgesMap.set(rel.id, rel);
            });
          });

          const affectedNodes = Array.from(affectedNodesMap.values());
          const affectedEdges = Array.from(affectedEdgesMap.values());

          let riskScore = 0;
          affectedNodes.forEach((item: any) => {
            const crit = item.criticality || "Medium";
            const weight = crit === "Critical" ? 10 : crit === "High" ? 6 : crit === "Medium" ? 3 : 1;
            const distanceFactor = item.distance === 1 ? 1.0 : item.distance === 2 ? 0.6 : 0.3;
            riskScore += weight * distanceFactor;
          });
          riskScore = Math.round(riskScore);

          return res.json({
            startNode,
            affectedNodes,
            affectedEdges,
            riskScore
          });
        } catch (neoErr) {
          console.warn("[GET /api/graph/blast-radius] Neo4j connection failed. Dynamic failover to in-memory BFS fallback.", neoErr);
        } finally {
          await session.close();
        }
      }

      const startNode = graphNodesDb.find(n => n.id === nodeId);
      if (!startNode) {
        return res.status(404).json({ error: "Start-nod hittades inte i fallback-databasen." });
      }

      const affectedNodesMap = new Map<string, { node: EANode; distance: number; relationType: string }>();
      const affectedEdgesSet = new Set<EAEdge>();

      const queue: [string, number][] = [[nodeId, 0]];
      const visited = new Set<string>([nodeId]);

      while (queue.length > 0) {
        const [currId, dist] = queue.shift()!;
        if (dist >= 3) continue;

        const connectedEdges = graphEdgesDb.filter(e => e.sourceId === currId || e.targetId === currId);

        for (const edge of connectedEdges) {
          if (edge.sourceId === currId) {
            const neighborId = edge.targetId;
            if (!visited.has(neighborId)) {
              const neighborNode = graphNodesDb.find(n => n.id === neighborId);
              if (neighborNode) {
                visited.add(neighborId);
                affectedNodesMap.set(neighborId, { node: neighborNode, distance: dist + 1, relationType: edge.type });
                affectedEdgesSet.add(edge);
                queue.push([neighborId, dist + 1]);
              }
            } else {
              affectedEdgesSet.add(edge);
            }
          } else if (edge.targetId === currId) {
            const neighborId = edge.sourceId;
            if (!visited.has(neighborId)) {
              const neighborNode = graphNodesDb.find(n => n.id === neighborId);
              if (neighborNode) {
                visited.add(neighborId);
                affectedNodesMap.set(neighborId, { node: neighborNode, distance: dist + 1, relationType: edge.type });
                affectedEdgesSet.add(edge);
                queue.push([neighborId, dist + 1]);
              }
            } else {
              affectedEdgesSet.add(edge);
            }
          }
        }
      }

      const affectedNodes = Array.from(affectedNodesMap.values()).map(item => ({
        ...item.node,
        distance: item.distance,
        impactRelation: item.relationType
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
        startNode,
        affectedNodes,
        affectedEdges: Array.from(affectedEdgesSet),
        riskScore
      });
    } catch (err: any) {
      console.error("[GET /api/graph/blast-radius] Error:", err);
      res.status(500).json({ error: err.message });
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
    } catch (err: any) {
      console.error("[POST /api/copilot/chat] Error:", err);
      res.status(500).json({ error: err.message });
    }
  });

  const proposalsDb: FieldProposalRecord[] = createDefaultFieldProposals();

  let obsolescenceDb = [
    {
      id: "obs-1",
      name: "IBM DB2 z/OS 12.0",
      category: "Databas",
      version: "12.0",
      eolDate: "2025-09-30",
      status: "EOL_PASSED",
      affectedSystems: [{ id: "app-4", name: "Mainframe Billing Engine" }, { id: "app-3", name: "SAP Invoice Scheduler" }],
      suggestedUpgrade: "Migrera data till PostgreSQL Aurora 16 / CloudPay Target Ledger"
    },
    {
      id: "obs-2",
      name: "Apache Kafka 3.6",
      category: "MessageBroker",
      version: "3.6.0",
      eolDate: "2026-10-15",
      status: "EOL_APPROACHING",
      affectedSystems: [{ id: "app-2", name: "Payment Broker Gateway" }, { id: "app-5", name: "Logistics API Router" }],
      suggestedUpgrade: "Uppgradera Kafka Event Broker till 3.9 LTS"
    },
    {
      id: "obs-3",
      name: "Corporate Auth OIDC SDK 2.1",
      category: "Ramverk",
      version: "2.1.0",
      eolDate: "2027-04-30",
      status: "EOL_APPROACHING",
      affectedSystems: [{ id: "app-0", name: "Customer Web Portal" }, { id: "app-6", name: "Okta OIDC Identity Hub" }],
      suggestedUpgrade: "Planera uppgradering till OIDC SDK v3 (Node.js 22)"
    },
    {
      id: "obs-4",
      name: "PostgreSQL Aurora 16.2",
      category: "Databas",
      version: "16.2",
      eolDate: "2028-11-09",
      status: "SUPPORTED",
      affectedSystems: [{ id: "app-0", name: "Customer Web Portal" }, { id: "app-7", name: "CloudPay Target Ledger" }],
      suggestedUpgrade: "Löpande patchuppdatering"
    }
  ];

  let replacementsDb = [
    {
      id: "rep-1",
      targetId: "app-4",
      name: "Mainframe Billing Engine",
      domain: "Koncernekonomi & Reskontra",
      currentCost: 3400,
      techDebtYears: 12,
      criticality: "Critical",
      replacementSystemId: "app-7",
      replacementSystemName: "CloudPay Target Ledger",
      targetCost: 790,
      status: "Beslutad",
      rationale: "Hög TCO och lång releasecykel (60 mån). Konsolidering till CloudPay Target Ledger beräknas spara 2 610 kSEK/år."
    },
    {
      id: "rep-2",
      targetId: "app-3",
      name: "SAP Invoice Scheduler",
      domain: "Betalning & Fakturering",
      currentCost: 2100,
      techDebtYears: 7,
      criticality: "Critical",
      replacementSystemId: "app-7",
      replacementSystemName: "CloudPay Target Ledger",
      targetCost: 790,
      status: "Analyseras",
      rationale: "Synkrona SOAP/RFC-skjuvsömmar mot Customer Web Portal elimineras via händelsestyrd fakturamodul."
    },
    {
      id: "rep-3",
      targetId: "app-2",
      name: "Payment Broker Gateway",
      domain: "Betalning & Fakturering",
      currentCost: 1420,
      techDebtYears: 4,
      criticality: "Critical",
      replacementSystemId: "app-7",
      replacementSystemName: "CloudPay Target Ledger",
      targetCost: 950,
      status: "Analyseras",
      rationale: "Frikoppling från stordatorkön sänker skjuvningen under S_max = 0.35."
    }
  ];

  async function createProposalRecord(input: CreateFieldProposalInput): Promise<FieldProposalRecord> {
    const { nodes } = await getActiveGraphData();
    const targetNode = nodes.find(n => n.id === input.objectId || n.name.toLowerCase() === input.objectId.toLowerCase());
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

    if (db) {
      try {
        await db.collection("proposals").doc(record.id).set(record);
      } catch (fsErr) {
        console.warn("[createProposalRecord] Firestore failed, using in-memory proposalsDb:", fsErr);
      }
    }
    proposalsDb.unshift(record);
    return record;
  }

  app.get("/api/portfolio/obsolescence", async (_req, res) => {
    try {
      if (db) {
        try {
          let snapshot = await db.collection("obsolescence").get();
          if (snapshot.empty) {
            for (const item of obsolescenceDb) {
              await db.collection("obsolescence").doc(item.id).set(item);
            }
            snapshot = await db.collection("obsolescence").get();
          }
          return res.json(snapshot.docs.map((doc: any) => ({ id: doc.id, ...doc.data() })));
        } catch (fsErr) {
          console.warn("[GET /api/portfolio/obsolescence] Firestore failover:", fsErr);
        }
      }
      res.json(obsolescenceDb);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/portfolio/obsolescence", async (req, res) => {
    const item = req.body;
    if (!item?.name) return res.status(400).json({ error: "Komponentnamn saknas." });
    const record = { ...item, id: item.id || `obs-${crypto.randomUUID().split("-")[0]}` };
    if (db) {
      try {
        await db.collection("obsolescence").doc(record.id).set(record, { merge: true });
      } catch (fsErr) {
        console.warn("[POST /api/portfolio/obsolescence] Firestore failover:", fsErr);
      }
    }
    const idx = obsolescenceDb.findIndex(o => o.id === record.id);
    if (idx !== -1) obsolescenceDb[idx] = record;
    else obsolescenceDb.push(record);
    res.json(record);
  });

  app.get("/api/portfolio/replacements", async (_req, res) => {
    try {
      if (db) {
        try {
          let snapshot = await db.collection("replacements").get();
          if (snapshot.empty) {
            for (const item of replacementsDb) {
              await db.collection("replacements").doc(item.id).set(item);
            }
            snapshot = await db.collection("replacements").get();
          }
          return res.json(snapshot.docs.map((doc: any) => ({ id: doc.id, ...doc.data() })));
        } catch (fsErr) {
          console.warn("[GET /api/portfolio/replacements] Firestore failover:", fsErr);
        }
      }
      res.json(replacementsDb);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/portfolio/replacements", async (req, res) => {
    const item = req.body;
    if (!item?.id && !item?.name) return res.status(400).json({ error: "Ogiltig ersättningskandidat." });
    const record = { ...item, id: item.id || `rep-${crypto.randomUUID().split("-")[0]}` };
    if (db) {
      try {
        await db.collection("replacements").doc(record.id).set(record, { merge: true });
      } catch (fsErr) {
        console.warn("[POST /api/portfolio/replacements] Firestore failover:", fsErr);
      }
    }
    const idx = replacementsDb.findIndex(r => r.id === record.id);
    if (idx !== -1) replacementsDb[idx] = { ...replacementsDb[idx], ...record };
    else replacementsDb.push(record);
    res.json(record);
  });

  app.get("/api/folders", async (_req, res) => {
    try {
      if (db) {
        try {
          const snapshot = await db.collection("folders").get();
          const list = snapshot.docs.map((doc: any) => ({ id: doc.id, ...doc.data() }));
          return res.json(list);
        } catch (firestoreErr) {
          console.warn("[GET /api/folders] Firestore operation failed. Dynamic failover to in-memory fallback.", firestoreErr);
        }
      }
      res.json(foldersDb);
    } catch (err: any) {
      console.error("[GET /api/folders] Error:", err);
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/folders", async (req, res) => {
    const { id, name, parentId } = req.body;
    if (!name) return res.status(400).json({ error: "Namn saknas." });

    const folderId = id || `fold-${Date.now()}`;
    const payload = {
      name,
      parentId: parentId || null
    };

    try {
      if (db) {
        try {
          await db.collection("folders").doc(folderId).set(payload, { merge: true });
          return res.json({ id: folderId, ...payload });
        } catch (firestoreErr) {
          console.warn("[POST /api/folders] Firestore operation failed. Dynamic failover to in-memory fallback.", firestoreErr);
        }
      }

      const idx = foldersDb.findIndex(f => f.id === folderId);
      if (idx !== -1) {
        foldersDb[idx] = { ...foldersDb[idx], ...payload };
      } else {
        foldersDb.push({ id: folderId, ...payload });
      }

      res.json({ id: folderId, ...payload });
    } catch (err: any) {
      console.error("[POST /api/folders] Error:", err);
      res.status(500).json({ error: err.message });
    }
  });

  app.delete("/api/folders/:id", async (req, res) => {
    const { id } = req.params;
    try {
      if (db) {
        try {
          await db.collection("folders").doc(id).delete();
          return res.json({ success: true });
        } catch (firestoreErr) {
          console.warn("[DELETE /api/folders] Firestore operation failed. Dynamic failover to in-memory fallback.", firestoreErr);
        }
      }
      foldersDb = foldersDb.filter(f => f.id !== id);
      res.json({ success: true });
    } catch (err: any) {
      console.error("[DELETE /api/folders] Error:", err);
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/boards", async (req, res) => {
    const { searchElement } = req.query;
    try {
      let listToProcess: any[] = [];
      let usedFirestore = false;

      if (db) {
        try {
          let snapshot = await db.collection("boards").get();

          if (snapshot.empty) {
            await db.collection("folders").doc("fold-1").set({ name: "Domän: Kund & Marknad", parentId: null });
            await db.collection("folders").doc("fold-2").set({ name: "Domän: Ekonomi & Finans", parentId: null });

            const defaultBoard = {
              name: "Kundcenter Onboarding-flow",
              folderId: "fold-1",
              pages: [
                {
                  id: "page-1",
                  name: "Strategi & Förmågor",
                  nodes: [
                    { id: "node-1", type: "actorNode", position: { x: 340, y: 75 }, data: { label: "Kundcenter-medarbetare", description: "Hanterar kundregistrering via telefon och kontor." } },
                    { id: "node-2", type: "processNode", position: { x: 340, y: 195 }, data: { label: "Skapa onboarding-ärende", description: "Medarbetare registrerar nytt onboarding-ärende i CRM." } },
                    { id: "node-3", type: "apmRefNode", position: { x: 335, y: 345 }, data: { label: "CRM Core", tempo: 12, criticality: "Medium" } }
                  ],
                  edges: [
                    { id: "e1-2", source: "node-1", target: "node-2", animated: true },
                    { id: "e2-3", source: "node-2", target: "node-3" }
                  ]
                },
                {
                  id: "page-2",
                  name: "System & Dataflöden",
                  nodes: [],
                  edges: []
                }
              ]
            };
            await db.collection("boards").doc("board-1").set(defaultBoard);
            snapshot = await db.collection("boards").get();
          }

          listToProcess = snapshot.docs.map((doc: any) => ({ id: doc.id, ...doc.data() }));
          usedFirestore = true;
        } catch (firestoreErr) {
          console.warn("[GET /api/boards] Firestore operation failed. Dynamic failover to in-memory fallback.", firestoreErr);
        }
      }

      if (!usedFirestore) {
        listToProcess = boardsDb;
      }

      let filtered = listToProcess;
      if (searchElement) {
        const query = (searchElement as string).toLowerCase();
        filtered = listToProcess.filter((b: any) =>
          b.pages?.some((p: any) =>
            p.nodes?.some((n: any) =>
              n.data?.label?.toLowerCase().includes(query)
            )
          )
        );
      }

      const result = filtered.map((b: any) => ({
        id: b.id,
        name: b.name,
        folderId: b.folderId,
        pageCount: b.pages ? b.pages.length : 0
      }));

      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/boards/:id", async (req, res) => {
    const { id } = req.params;
    try {
      if (db) {
        try {
          const doc = await db.collection("boards").doc(id).get();
          if (!doc.exists) return res.status(404).json({ error: "Board hittades inte." });
          return res.json({ id: doc.id, ...doc.data() });
        } catch (firestoreErr) {
          console.warn("[GET /api/boards/:id] Firestore operation failed. Dynamic failover to in-memory fallback.", firestoreErr);
        }
      }

      const board = boardsDb.find(b => b.id === id);
      if (!board) return res.status(404).json({ error: "Board hittades inte." });
      res.json(board);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/boards/:id/pages/:pageId/preview", async (req, res) => {
    const { id, pageId } = req.params;
    try {
      let board: any = null;
      if (db) {
        try {
          const doc = await db.collection("boards").doc(id).get();
          if (doc.exists) board = { id: doc.id, ...doc.data() };
        } catch (firestoreErr) {
          console.warn("[GET /api/boards/:id/preview] Firestore operation failed. Dynamic failover to in-memory fallback.", firestoreErr);
        }
      }
      if (!board) board = boardsDb.find(b => b.id === id || b.name.toLowerCase() === id.toLowerCase());
      if (!board) return res.status(404).json({ error: "Board hittades inte." });

      const page = (board.pages || []).find(
        (p: any) => p.id === pageId || p.name.toLowerCase() === pageId.toLowerCase()
      ) || board.pages?.[0];

      if (!page) return res.status(404).json({ error: "Flik hittades inte." });

      const activeLensId = (typeof req.query.lensId === "string" ? req.query.lensId : page.defaultLens || "standard") as LensId;
      let lensEvaluation = undefined;
      if (activeLensId && activeLensId !== "standard") {
        const { nodes: gNodes, edges: gEdges } = await getActiveGraphData();
        lensEvaluation = evaluatePageLens(page.nodes || [], page.edges || [], gNodes, gEdges, {
          lensId: activeLensId,
          parameterId: typeof req.query.parameterId === "string" ? req.query.parameterId : page.defaultLensParameterId,
          optionId: typeof req.query.optionId === "string" ? req.query.optionId : page.defaultLensOptionId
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
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/boards", async (req, res) => {
    const { id, name, folderId, pages } = req.body;
    if (!name) return res.status(400).json({ error: "Namn saknas." });

    const boardId = id || `board-${Date.now()}`;
    const savePayload = {
      name,
      folderId: folderId || null,
      pages: pages || []
    };

    try {
      if (db) {
        try {
          await db.collection("boards").doc(boardId).set(JSON.parse(JSON.stringify(savePayload)), { merge: true });
          return res.json({ id: boardId, ...savePayload });
        } catch (firestoreErr) {
          console.warn(`[POST /api/boards] Firestore operation failed. Dynamic failover to in-memory fallback.`, firestoreErr);
        }
      }

      const idx = boardsDb.findIndex(b => b.id === boardId);
      if (idx !== -1) {
        boardsDb[idx] = { id: boardId, ...savePayload };
      } else {
        boardsDb.push({ id: boardId, ...savePayload });
      }

      res.json({ id: boardId, ...savePayload });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.delete("/api/boards/:id", async (req, res) => {
    const { id } = req.params;
    try {
      if (db) {
        try {
          await db.collection("boards").doc(id).delete();
          return res.json({ success: true });
        } catch (firestoreErr) {
          console.warn("[DELETE /api/boards/:id] Firestore operation failed. Dynamic failover to in-memory fallback.", firestoreErr);
        }
      }
      boardsDb = boardsDb.filter(b => b.id !== id);
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  const domainRouteCtx: DomainRouteContext = {
    getActiveGraphData,
    graphStoreAdapter,
    nodeEnv,
    firestoreDb: db,
    fieldProposalsStore: proposalsDb,
    createProposalRecord
  };
  app.use(createStewardshipAndLifecycleRouter(domainRouteCtx));
  app.use(createGovernanceRouter(domainRouteCtx));
  app.use(createTransformationRouter(domainRouteCtx));
  app.use(createDomainIngestAndQualityRouter(domainRouteCtx));

  async function loadBoardHelper(boardId: string): Promise<any | null> {
    if (db) {
      try {
        const doc = await db.collection("boards").doc(boardId).get();
        if (doc.exists) return { id: doc.id, ...doc.data() };
      } catch {}
    }
    return boardsDb.find(b => b.id === boardId || b.name.toLowerCase() === boardId.toLowerCase()) || null;
  }

  async function persistBoardHelper(board: any): Promise<void> {
    const idx = boardsDb.findIndex(b => b.id === board.id);
    if (idx !== -1) boardsDb[idx] = board;
    else boardsDb.push(board);
    if (db) {
      try {
        await db.collection("boards").doc(board.id).set(JSON.parse(JSON.stringify(board)), { merge: true });
      } catch (e) {
        console.warn("[persistBoardHelper] Firestore sync warning:", e);
      }
    }
  }

  app.post("/api/lenses/evaluate", async (req, res) => {
    try {
      const { nodes: pageNodes = [], edges: pageEdges = [], lensId = "standard", parameterId, optionId } = req.body || {};
      const { nodes: gNodes, edges: gEdges } = await getActiveGraphData();
      const evaluation = evaluatePageLens(pageNodes, pageEdges, gNodes, gEdges, {
        lensId: lensId as LensId,
        parameterId,
        optionId
      });
      res.json(evaluation);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/boards/:id/pages/:pageId/lens", async (req, res) => {
    try {
      const board = await loadBoardHelper(req.params.id);
      if (!board) return res.status(404).json({ error: "Board hittades inte." });
      const page = (board.pages || []).find((p: any) => p.id === req.params.pageId) || board.pages?.[0];
      if (!page) return res.status(404).json({ error: "Flik hittades inte." });

      const { lensId = "standard", parameterId, optionId } = req.body || {};
      page.defaultLens = lensId;
      page.defaultLensParameterId = parameterId || undefined;
      page.defaultLensOptionId = optionId || undefined;
      await persistBoardHelper(board);

      const { nodes: gNodes, edges: gEdges } = await getActiveGraphData();
      const evaluation = evaluatePageLens(page.nodes || [], page.edges || [], gNodes, gEdges, {
        lensId: lensId as LensId,
        parameterId,
        optionId
      });
      res.json(evaluation);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/boards/:id/compare", async (req, res) => {
    try {
      const board = await loadBoardHelper(req.params.id);
      if (!board) return res.status(404).json({ error: "Board hittades inte." });
      const rawPageIds = typeof req.query.pageIds === "string" ? req.query.pageIds.split(",").filter(Boolean) : undefined;
      const onlyDiff = req.query.onlyDifferences === "true" || req.query.onlyDifferences === "1";
      res.json(compareBoardPages(board, rawPageIds, onlyDiff));
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/workspace/catalog", async (req, res) => {
    try {
      let allBoards = boardsDb;
      if (db) {
        try {
          const snap = await db.collection("boards").get();
          if (!snap.empty) {
            allBoards = snap.docs.map((d: any) => ({ id: d.id, ...d.data() }));
          }
        } catch {}
      }
      const q = typeof req.query.q === "string" ? req.query.q : "";
      res.json({ entries: buildWorkspaceCatalogIndex(allBoards, q) });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/boards/:id/pages/:pageId/next-state", async (req, res) => {
    try {
      const board = await loadBoardHelper(req.params.id);
      if (!board) return res.status(404).json({ error: "Board hittades inte." });
      const newPage = createNextStatePage(board, req.params.pageId, {
        pruneRetired: Boolean(req.body?.pruneRetired),
        customName: req.body?.customName
      });
      await persistBoardHelper(board);
      res.json({ success: true, page: newPage, board });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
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
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/boards/:id/pages/:pageId/versions", (req, res) => {
    const versions = listPageVersions(req.params.id, req.params.pageId);
    res.json({ versions });
  });

  app.post("/api/boards/:id/pages/:pageId/versions", async (req, res) => {
    try {
      const board = await loadBoardHelper(req.params.id);
      if (!board) return res.status(404).json({ error: "Board hittades inte." });
      const page = (board.pages || []).find((p: any) => p.id === req.params.pageId) || board.pages?.[0];
      if (!page) return res.status(404).json({ error: "Flik hittades inte." });
      const snap = savePageVersion(board, page, {
        label: req.body?.label,
        savedBy: req.body?.savedBy || (req as any).user?.name || "Arkitekt"
      });
      res.json(snap);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/boards/:id/pages/:pageId/versions/:versionNumber/restore", async (req, res) => {
    try {
      const board = await loadBoardHelper(req.params.id);
      if (!board) return res.status(404).json({ error: "Board hittades inte." });
      const page = (board.pages || []).find((p: any) => p.id === req.params.pageId) || board.pages?.[0];
      if (!page) return res.status(404).json({ error: "Flik hittades inte." });
      const snap = restorePageVersion(board, page, Number(req.params.versionNumber));
      await persistBoardHelper(board);
      pushPageUpdateToYjs(board.id, page.id, page.nodes, page.edges);
      res.json({ success: true, page, restoredVersion: snap.versionNumber });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/boards/:id/pages/:pageId/diff", async (req, res) => {
    try {
      const board = await loadBoardHelper(req.params.id);
      if (!board) return res.status(404).json({ error: "Board hittades inte." });
      const page = (board.pages || []).find((p: any) => p.id === req.params.pageId) || board.pages?.[0];
      if (!page) return res.status(404).json({ error: "Flik hittades inte." });

      let baseNodes: any[] = [];
      let baseEdges: any[] = [];
      let baseLabel = "Tom baslinje";

      if (req.query.againstVersion !== undefined) {
        const vers = listPageVersions(board.id, page.id);
        const v = vers.find(x => x.versionNumber === Number(req.query.againstVersion));
        if (!v) return res.status(404).json({ error: `Version v${req.query.againstVersion} hittades inte.` });
        baseNodes = v.nodes;
        baseEdges = v.edges;
        baseLabel = v.label;
      } else if (typeof req.query.againstPageId === "string") {
        const other = (board.pages || []).find((p: any) => p.id === req.query.againstPageId);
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
    } catch (err: any) {
      res.status(500).json({ error: err.message });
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
        boardsDb,
        db,
        getGraph: getActiveGraphData,
        graphStoreAdapter,
        createProposal: createProposalRecord,
        onPageUpdated: pushPageUpdateToYjs
      });
      res.json(response);
    } catch (err: any) {
      res.status(500).json({
        jsonrpc: "2.0",
        id: req.body?.id || null,
        error: { code: -32000, message: err.message || "Internt MCP-serverfel" }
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
