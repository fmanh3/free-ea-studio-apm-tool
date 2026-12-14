import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import neo4j from "neo4j-driver";
import path from "path";
import crypto from "crypto";
import fs from "fs";
import { Firestore } from "@google-cloud/firestore";
import { WebSocketServer } from "ws";
import { VertexAI } from "@google-cloud/vertexai";
import * as Y from "yjs";
import { handleMcpJsonRpc, MCP_TOOLS } from "./mcp/mcpServer";
import { SpecBuilder } from "./mcp/specBuilder";
import { workflowSpecs } from "./workflows";
import { generateCanvasSvg } from "./canvasRenderer";
import { EAObjectType, EANode, EAEdge, GraphStoreAdapter } from "./types/coreTypes";
import { generateDecoupledLandscape } from "./services/seedLandscape";
import { calculatePolymorphicSeams, applyPolymorphicSeamMove, SEAM_BUDGET_S_MAX, SeamMoveAction } from "./services/seamsEngine";
import { computeCapabilityCoverage } from "./services/capabilityRealisation";
import {
  buildLifecycleHorizonReport,
  syncEndOfLifeProducts,
  upsertComponentVersion,
  bindAppToComponentVersion
} from "./services/lifecycleEngine";
import {
  analyzeIntegrationsAndExternalFlows,
  ingestDiscoveredNetworkFlow
} from "./services/integrationAnalysis";
import {
  applySealGuardOnNodeUpdate,
  buildStewardshipAndQualitySummary,
  confirmNodeStewardshipSeal,
  flagNodeStewardshipReview
} from "./services/sealEngine";
import { buildCrossMatrix, MatrixPresetId } from "./services/matrixEngine";
import {
  listInitiatives,
  getInitiativeById,
  upsertInitiative,
  upsertInitiativeImpact,
  findOtherInitiativesTouchingObject,
  detectPortfolioIntersections,
  getInitiativeCapabilityOverlap,
  previewOrFreezeRequirementBaseline,
  submitIndependentP25Review,
  getDerivedImpactBfs
} from "./services/initiativesEngine";
import {
  listRequirementLibraryVersions,
  getRequirementsForVersion,
  compareRequirementVersions,
  importNewRequirementLibraryVersion,
  createCustomRequirement,
  DeliveryForm
} from "./services/requirementsEngine";
import {
  listStructuralProposals,
  submitStructuralProposalsBatch,
  decideStructuralProposal,
  decideStructuralBatch,
  clearIgnoredProposalKey
} from "./services/proposalsEngine";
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
  runEcosystemHorizonScan,
  getHorizonAlertsSnapshot,
  acknowledgeHorizonAlert
} from "./services/horizonEngine";
import {
  buildEntraSsoOverview,
  ingestEntraApplications,
  SAMPLE_ENTRA_APP_DUMP
} from "./services/entraIngestEngine";
import {
  scanAndIngestVersions,
  SAMPLE_MANIFEST_PRESETS
} from "./services/versionDiscoveryEngine";
import {
  buildProductDomainPortfolio,
  buildCrossDomainSeamsAndOverlap,
  assignProductDomainBulk
} from "./services/productDomainEngine";
import {
  listProcurements,
  getProcurementDetail,
  createOrUpdateProcurement,
  upsertProcurementRequirement,
  transitionKravurvalState,
  resolveProcurementVersionChoice,
  recordProcurementGateDecision,
  proposeRequirementsWithChecks,
  proposeProcurementReviewsForRoleChanges,
  proposeMarketCandidate
} from "./services/procurementEngine";
import {
  buildDecisionComparisonMatrix,
  submitDecisionAssessments,
  setDecisionReferenceOption
} from "./services/assessmentEngine";
import { generateProcurementRfiXlsx } from "./services/xlsxExporter";
import {
  listObjectContractTemplates,
  getObjectContractTemplate
} from "./services/dataQualityEngine";
import {
  buildQuestionRegistryReport,
  getQuestionDetailById,
  buildDataQualityAndLeverageReport
} from "./services/questionRegistryEngine";

export { EAObjectType, EANode, EAEdge, GraphStoreAdapter };

const { setupWSConnection, docs: yjsDocs } = require("y-websocket/bin/utils");

dotenv.config();

const app = express();
const port = process.env.PORT || 8080;

app.use(cors());
app.use(express.json());

let db: any;
if (process.env.NODE_ENV === "production") {
  try {
    db = new Firestore({
      databaseId: process.env.FIRESTORE_DATABASE_ID || undefined,
      ignoreUndefinedProperties: true
    });
    console.log(`Google Cloud Firestore active (Production). Database ID: ${process.env.FIRESTORE_DATABASE_ID || "(default)"}`);
  } catch (err) {
    console.error("Failed to initialize Google Cloud Firestore:", err);
  }
} else {
  console.log("Local development active: Using In-Memory fallback database.");
}

// In-Memory fallback database for Folders and Boards (Test & Local dev)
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

// Bridge SpecBuilder mutations (applySpec / undo) to active Yjs WebSocket rooms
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
  console.log(`[YJS BRIDGE] Pushed ${nodes?.length || 0} nodes and ${edges?.length || 0} edges to active room '${roomKey}'.`);
}

SpecBuilder.setYjsSyncHandler(pushPageUpdateToYjs);

// Seed EA Studio Manual workflows once without creating duplicates on Cloud Run restarts
(async () => {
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

// Active Sessions Map + Stateless HMAC-signed tokens (supports Cloud Run multi-instance SSO)
interface UserSession {
  name: string;
  email: string;
  picture?: string;
  exp?: number;
}

const ACTIVE_SESSIONS = new Map<string, UserSession>();

const APP_SHARED_PASSWORD = process.env.APP_SHARED_PASSWORD || "labb-ea-2026";
const ALLOWED_DOMAINS = (process.env.ALLOWED_DOMAINS || "forefront.se").split(",").map(d => d.trim().toLowerCase());
const MCP_API_KEY = process.env.MCP_API_KEY || "";

// Pre-seed the team-password token session so standard logins work
const expectedPasswordToken = crypto.createHash("sha256").update(APP_SHARED_PASSWORD).digest("hex");
ACTIVE_SESSIONS.set(expectedPasswordToken, { name: "Team Medlem", email: "labb@forefront.se" });

const SESSION_SECRET = process.env.SESSION_SECRET || expectedPasswordToken;

function createSignedSessionToken(session: UserSession): string {
  const payload: UserSession = {
    name: session.name,
    email: session.email,
    picture: session.picture,
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sigB64 = crypto.createHmac("sha256", SESSION_SECRET).update(payloadB64).digest("base64url");
  return `${payloadB64}.${sigB64}`;
}

function verifySessionToken(token?: string | null): UserSession | null {
  if (!token) return null;
  if (ACTIVE_SESSIONS.has(token)) {
    return ACTIVE_SESSIONS.get(token)!;
  }
  const parts = token.split(".");
  if (parts.length === 2) {
    const [payloadB64, sigB64] = parts;
    const expectedSig = crypto.createHmac("sha256", SESSION_SECRET).update(payloadB64).digest("base64url");
    try {
      const a = Buffer.from(sigB64);
      const b = Buffer.from(expectedSig);
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        const parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as UserSession;
        if (!parsed.exp || parsed.exp > Date.now()) {
          return parsed;
        }
      }
    } catch {
      return null;
    }
  }
  return null;
}

function isAuthorizedMcp(req: express.Request): boolean {
  const authHeader = req.headers.authorization;
  const bearerToken = authHeader && authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  const apiKeyHeader = typeof req.headers["x-mcp-api-key"] === "string" ? req.headers["x-mcp-api-key"].trim() : "";

  if (MCP_API_KEY && (bearerToken === MCP_API_KEY || apiKeyHeader === MCP_API_KEY)) {
    return true;
  }
  if (verifySessionToken(bearerToken)) {
    return true;
  }
  return false;
}

// 1. Password Login Route (Fallback)
app.post("/api/auth/login", (req, res) => {
  const { password } = req.body;
  if (password === APP_SHARED_PASSWORD) {
    res.json({ 
      success: true, 
      token: expectedPasswordToken,
      user: { name: "Team Medlem", email: "labb@forefront.se" }
    });
  } else {
    res.status(401).json({ success: false, error: "Felaktigt lösenord." });
  }
});

// 2. Google OAuth SSO Login Route (Primary)
app.post("/api/auth/google", async (req, res) => {
  const { id_token } = req.body;
  if (!id_token) {
    return res.status(400).json({ success: false, error: "id_token saknas." });
  }

  try {
    // Statelessly verify the JWT token directly against Google's public endpoint
    const googleRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${id_token}`);
    if (!googleRes.ok) {
      return res.status(401).json({ success: false, error: "Ogiltig Google-autentisering." });
    }

    const payload: any = await googleRes.json();

    // Verify audience (Client ID) if configured and email_verified
    const configuredClientId = process.env.GOOGLE_CLIENT_ID;
    if (configuredClientId && payload.aud !== configuredClientId) {
      return res.status(401).json({ success: false, error: "Ogiltig Google-klient (audience mismatch)." });
    }
    if (payload.email_verified !== true && payload.email_verified !== "true") {
      return res.status(401).json({ success: false, error: "Google-kontots e-postadress är inte verifierad." });
    }

    const email = payload.email || "";
    const domain = email.substring(email.lastIndexOf("@") + 1).toLowerCase();

    // Enforce that the user belongs to forefront.se or other configured domains
    const isDomainAllowed = ALLOWED_DOMAINS.some(d => domain === d);
    if (!isDomainAllowed) {
      return res.status(403).json({ 
        success: false, 
        error: `Inloggning misslyckades. Endast e-postadresser som tillhör följande domäner tillåts: ${ALLOWED_DOMAINS.join(", ")}` 
      });
    }

    // Generate a stateless HMAC-signed session token for multi-instance Cloud Run support
    const userSession: UserSession = {
      name: payload.name || "Namnlös användare",
      email: email,
      picture: payload.picture
    };
    const sessionToken = createSignedSessionToken(userSession);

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
  // Allow healthcheck, logins, config, MCP discovery GET, and static frontend assets freely
  if (
    req.path === "/healthz" ||
    req.path === "/api/auth/login" ||
    req.path === "/api/auth/google" ||
    req.path === "/api/config" ||
    (req.path === "/api/mcp" && req.method === "GET") ||
    !req.path.startsWith("/api/")
  ) {
    return next();
  }

  // Dedicated auth check for MCP JSON-RPC POST (supports session token or MCP_API_KEY)
  if (req.path.startsWith("/api/mcp")) {
    if (isAuthorizedMcp(req)) {
      return next();
    }
    console.warn(`[AUTH FAIL MCP] Path: ${req.path}`);
    return res.status(401).json({
      jsonrpc: "2.0",
      id: req.body?.id || null,
      error: { code: -32001, message: "Oauktoriserad MCP-åtkomst. Ange giltig Bearer-token eller x-mcp-api-key." }
    });
  }

  const authHeader = req.headers.authorization;
  const token = authHeader && authHeader.split(" ")[1];
  const session = verifySessionToken(token);

  if (session) {
    (req as any).user = session;
    next();
  } else {
    console.warn(`[AUTH FAIL] Path: ${req.path}, Token: ${token ? token.substring(0, 10) + "..." : "none"}`);
    res.status(401).json({ success: false, error: "Oauktoriserad. Vänligen logga in." });
  }
};

app.use(authMiddleware);

// Public Config Endpoint (exposes Google Client ID to frontend dynamically)
app.get("/api/config", (req, res) => {
  res.json({ 
    googleClientId: process.env.GOOGLE_CLIENT_ID || "" 
  });
});

// Initialize Neo4j Driver (Primary Graph Database) — skip placeholder or unconfigured URIs
const neo4jUri = process.env.NEO4J_URI || "";
const neo4jUser = process.env.NEO4J_USER || "neo4j";
const neo4jPassword = process.env.NEO4J_PASSWORD || "password";

let driver: any;
if (neo4jUri && !neo4jUri.includes("placeholder")) {
  try {
    driver = neo4j.driver(neo4jUri, neo4j.auth.basic(neo4jUser, neo4jPassword));
  } catch (err) {
    console.log("Could not initialize Neo4j driver, running in hybrid/mock fallback mode.");
  }
} else {
  console.log("Neo4j URI unconfigured or placeholder; running graph endpoints in bimodal in-memory mode.");
}

// Healthcheck Route (stays 200 OK in bimodal fallback mode)
app.get("/healthz", async (req, res) => {
  if (driver) {
    const session = driver.session();
    try {
      await session.run("RETURN 1");
      return res.status(200).json({ status: "OK", database: "Connected to Graph DB" });
    } catch (error: any) {
      console.warn("[/healthz] Neo4j ping failed, reporting degraded bimodal fallback:", error.message);
      return res.status(200).json({ status: "OK", database: "Mock Fallback (Neo4j unreachable)", degraded: true });
    } finally {
      await session.close();
    }
  }
  res.status(200).json({ status: "OK", database: "Mock Fallback (Offline)" });
});

// Mock Scenarios (Omställningar)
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

// Endpoint: Hämta alla polymorfa sömmar ur skarp graf och beräkna skjuvning (S = K * Delta) (Issue #96)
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

// Endpoint: Genomför ett av de fyra arkitekturdragen på skarp graf (Isolera, Synkronisera, Klyva, Sammanfoga)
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
    console.error(`[POST /api/seams/${seamId}/action] Error:`, err);
    res.status(err.message?.includes("hittades inte") ? 404 : 400).json({ error: err.message });
  }
});

// Endpoint: Förmågetäckning med automatisk uppåthärledning L3 -> L2 -> L1 (Issue #99)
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

// Endpoint: Hämta transitionsscenarier och förslag
app.get("/api/scenarios", async (req, res) => {
  res.json(mockScenarios);
});

// Endpoint: Fatta beslut (Välj vinnande alternativ)
app.post("/api/scenarios/:scenarioId/decide", async (req, res) => {
  const { scenarioId } = req.params;
  const { decisionId, alternativeId, deciderName } = req.body;
  
  const scenario = mockScenarios.find(s => s.id === scenarioId);
  if (!scenario) {
    return res.status(404).json({ error: "Scenario hittades inte." });
  }

  const decision = scenario.decisions.find(d => d.id === decisionId);
  if (!decision) {
    return res.status(404).json({ error: "Beslut hittades inte." });
  }

  // Update mock state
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

// ==================== NEO4J GRAPH DB ENDPOINTS ====================

const initialSeededData = generateDecoupledLandscape();
let graphNodesDb: EANode[] = [...initialSeededData.nodes];
let graphEdgesDb: EAEdge[] = [...initialSeededData.edges];

// Shared bimodal graph helpers (Neo4j with automatic in-memory fallback)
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
        RETURN {
          id: r.id,
          sourceId: s.id,
          targetId: t.id,
          type: type(r),
          coupling: r.coupling,
          kontrakt: r.kontrakt,
          drag: r.drag,
          creates: r.creates,
          reads: r.reads,
          updates: r.updates,
          viaComponentIds: r.viaComponentIds
        } AS edge
      `);
      return {
        nodes: nodesRes.records.map((row: any) => row.get("node")),
        edges: edgesRes.records.map((row: any) => row.get("edge"))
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
      const cleanType = edge.type.replace(/[^a-zA-Z0-9_]/g, "");
      await session.run(`
        MATCH (s {id: $sourceId})
        MATCH (t {id: $targetId})
        MERGE (s)-[r:${cleanType} {id: $id}]->(t)
        SET r.coupling = $coupling
        SET r.kontrakt = $kontrakt
        SET r.drag = $drag
        SET r.creates = $creates
        SET r.reads = $reads
        SET r.updates = $updates
        SET r.viaComponentIds = $viaComponentIds
        RETURN r
      `, {
        sourceId: edge.sourceId,
        targetId: edge.targetId,
        id: edge.id,
        coupling: edge.coupling ?? null,
        kontrakt: edge.kontrakt ?? null,
        drag: edge.drag ?? null,
        creates: edge.creates ?? null,
        reads: edge.reads ?? null,
        updates: edge.updates ?? null,
        viaComponentIds: edge.viaComponentIds ?? null
      });
      return edge;
    } catch (neoErr) {
      console.warn("[upsertGraphEdge] Neo4j failed. Dynamic failover to in-memory fallback.", neoErr);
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

// 1. Get Nodes
app.get("/api/graph/nodes", async (req, res) => {
  console.log(`[GET /api/graph/nodes] Request received. Neo4j active: ${!!driver}`);
  try {
    if (driver) {
      const session = driver.session();
      try {
        const result = await session.run(`
          MATCH (n)
          RETURN n {.*, id: n.id, type: labels(n)[0]} AS node
        `);
        const list = result.records.map((row: any) => row.get("node"));
        console.log(`[GET /api/graph/nodes] Neo4j returned ${list.length} nodes.`);
        return res.json(list);
      } catch (neoErr) {
        console.warn("[GET /api/graph/nodes] Neo4j connection failed. Dynamic failover to in-memory fallback.", neoErr);
      } finally {
        await session.close();
      }
    }
    console.log(`[GET /api/graph/nodes] Fallback returned ${graphNodesDb.length} nodes.`);
    res.json(graphNodesDb);
  } catch (err: any) {
    console.error("[GET /api/graph/nodes] Error:", err);
    res.status(500).json({ error: err.message });
  }
});

// 2. Get Edges
app.get("/api/graph/edges", async (req, res) => {
  console.log(`[GET /api/graph/edges] Request received. Neo4j active: ${!!driver}`);
  try {
    if (driver) {
      const session = driver.session();
      try {
        const result = await session.run(`
          MATCH (s)-[r]->(t)
          RETURN {
            id: r.id, 
            sourceId: s.id, 
            targetId: t.id, 
            type: type(r), 
            coupling: r.coupling, 
            kontrakt: r.kontrakt, 
            drag: r.drag
          } AS edge
        `);
        const list = result.records.map((row: any) => row.get("edge"));
        console.log(`[GET /api/graph/edges] Neo4j returned ${list.length} edges.`);
        return res.json(list);
      } catch (neoErr) {
        console.warn("[GET /api/graph/edges] Neo4j connection failed. Dynamic failover to in-memory fallback.", neoErr);
      } finally {
        await session.close();
      }
    }
    console.log(`[GET /api/graph/edges] Fallback returned ${graphEdgesDb.length} edges.`);
    res.json(graphEdgesDb);
  } catch (err: any) {
    console.error("[GET /api/graph/edges] Error:", err);
    res.status(500).json({ error: err.message });
  }
});

// 3. Save Node
app.post("/api/graph/nodes", async (req, res) => {
  const node = req.body;
  if (!node.id || !node.type || !node.name) {
    return res.status(400).json({ error: "id, type och name saknas." });
  }
  console.log(`[POST /api/graph/nodes] Node: ${node.name} (${node.type}). Neo4j active: ${!!driver}`);

  try {
    const saved = await upsertGraphNode(node);
    res.json(saved);
  } catch (err: any) {
    console.error("[POST /api/graph/nodes] Error:", err);
    res.status(500).json({ error: err.message });
  }
});

// 4. Delete Node (Detach Delete)
app.delete("/api/graph/nodes/:id", async (req, res) => {
  const { id } = req.params;
  console.log(`[DELETE /api/graph/nodes/${id}] Neo4j active: ${!!driver}`);

  try {
    if (driver) {
      const session = driver.session();
      try {
        await session.run(`
          MATCH (n {id: $id})
          DETACH DELETE n
        `, { id });
        console.log(`[DELETE /api/graph/nodes] Detach deleted node in Neo4j: ${id}`);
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

// 5. Save Edge
app.post("/api/graph/edges", async (req, res) => {
  const edge = req.body;
  if (!edge.id || !edge.sourceId || !edge.targetId || !edge.type) {
    return res.status(400).json({ error: "id, sourceId, targetId och type saknas." });
  }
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
  console.log(`[POST /api/graph/edges] Edge: ${edge.sourceId} -[${edge.type}]-> ${edge.targetId}. Neo4j active: ${!!driver}`);

  try {
    if (driver) {
      const session = driver.session();
      try {
        const cleanType = edge.type.replace(/[^a-zA-Z0-9_]/g, "");
        await session.run(`
          MATCH (s {id: $sourceId})
          MATCH (t {id: $targetId})
          MERGE (s)-[r:${cleanType}]->(t)
          SET r.id = $id
          SET r.coupling = $coupling
          SET r.kontrakt = $kontrakt
          SET r.drag = $drag
          RETURN r
        `, {
          sourceId: edge.sourceId,
          targetId: edge.targetId,
          id: edge.id,
          coupling: edge.coupling || null,
          kontrakt: edge.kontrakt || null,
          drag: edge.drag || null
        });
        console.log(`[POST /api/graph/edges] Merged edge in Neo4j: ${edge.id}`);
        return res.json(edge);
      } catch (neoErr) {
        console.warn("[POST /api/graph/edges] Neo4j failed. Dynamic failover to in-memory fallback.", neoErr);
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

// 6. Delete Edge
app.delete("/api/graph/edges/:id", async (req, res) => {
  const { id } = req.params;
  console.log(`[DELETE /api/graph/edges/${id}] Neo4j active: ${!!driver}`);

  try {
    if (driver) {
      const session = driver.session();
      try {
        await session.run(`
          MATCH ()-[r {id: $id}]->()
          DELETE r
        `, { id });
        console.log(`[DELETE /api/graph/edges] Deleted edge in Neo4j: ${id}`);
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

// 7. Seed Database (Clear and Seed Neo4j or Fallback)
app.post("/api/graph/seed", async (req, res) => {
  console.log(`[POST /api/graph/seed] Seeding database. Neo4j active: ${!!driver}`);
  try {
    const data = generateDecoupledLandscape();
    if (driver) {
      const session = driver.session();
      try {
        await session.run("MATCH (n) DETACH DELETE n");
        console.log("[SEED] Neo4j database cleared.");

        for (const n of data.nodes) {
          const { id, type, ...properties } = n;
          const cleanType = type.replace(/[^a-zA-Z0-9_]/g, "");
          await session.run(`
            MERGE (node:${cleanType} {id: $id})
            SET node = $properties
            SET node.id = $id
          `, { id, properties });
        }
        console.log(`[SEED] Neo4j seeded with ${data.nodes.length} nodes.`);

        for (const e of data.edges) {
          const cleanType = e.type.replace(/[^a-zA-Z0-9_]/g, "");
          await session.run(`
            MATCH (s {id: $sourceId})
            MATCH (t {id: $targetId})
            MERGE (s)-[r:${cleanType}]->(t)
            SET r.id = $id
            SET r.coupling = $coupling
            SET r.kontrakt = $kontrakt
            SET r.drag = $drag
          `, {
            sourceId: e.sourceId,
            targetId: e.targetId,
            id: e.id,
            coupling: e.coupling || null,
            kontrakt: e.kontrakt || null,
            drag: e.drag || null
          });
        }
        console.log(`[SEED] Neo4j seeded with ${data.edges.length} edges.`);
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

// 7.5. Bulk Import (Additiv / Merge - Fas 7)
app.post("/api/graph/bulk-import", async (req, res) => {
  console.log(`[POST /api/graph/bulk-import] Bulk import request received. Neo4j active: ${!!driver}`);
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
            const cleanType = e.type.replace(/[^a-zA-Z0-9_]/g, "");
            await tx.run(`
              MATCH (s {id: $sourceId})
              MATCH (t {id: $targetId})
              MERGE (s)-[r:${cleanType}]->(t)
              SET r += $properties
              SET r.id = $id
              SET r.sourceId = $sourceId
              SET r.targetId = $targetId
            `, {
              sourceId: e.sourceId,
              targetId: e.targetId,
              id: e.id,
              properties: {
                coupling: e.coupling || null,
                kontrakt: e.kontrakt || null,
                drag: e.drag || null
              }
            });
            importedEdges++;
          }
        });
        
        console.log(`[BULK-IMPORT] Neo4j successfully merged ${importedNodes} nodes and ${importedEdges} edges.`);
        return res.json({ success: true, message: `Neo4j uppdaterades (merge) med ${importedNodes} noder och ${importedEdges} kopplingar.` });
      } catch (neoErr) {
        console.warn("[POST /api/graph/bulk-import] Neo4j failed. Dynamic failover to in-memory fallback.", neoErr);
      } finally {
        await session.close();
      }
    }

    // In-memory fallback (additive update)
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

    console.log(`[BULK-IMPORT] Fallback merged ${importedNodes} nodes and ${importedEdges} edges.`);
    res.json({ success: true, message: `Mock fallbacks uppdaterades (merge) med ${importedNodes} noder och ${importedEdges} kopplingar.` });
  } catch (err: any) {
    console.error("[POST /api/graph/bulk-import] Error:", err);
    res.status(500).json({ error: err.message });
  }
});

// 8. Blast Radius / Impact Analysis (Fas 4 advanced traversals)
app.get("/api/graph/blast-radius/:nodeId", async (req, res) => {
  const { nodeId } = req.params;
  console.log(`[GET /api/graph/blast-radius/${nodeId}] Request received. Neo4j active: ${!!driver}`);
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

        // Cypher to find connected nodes and edges up to 3 hops with domain node IDs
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
                   kontrakt: rel.kontrakt
                 }] AS relationships,
                 length(path) AS distance
        `, { nodeId });

        const affectedNodesMap = new Map<string, any>();
        const affectedEdgesMap = new Map<string, any>();

        pathResult.records.forEach((row: any) => {
          const node = row.get("node");
          const dist = row.get("distance");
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

        console.log(`[GET /api/graph/blast-radius] Neo4j returned ${affectedNodes.length} affected nodes. Risk: ${riskScore}`);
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

    // In-Memory fallback implementation (maintains bimodal safety)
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

    console.log(`[GET /api/graph/blast-radius] Fallback calculated ${affectedNodes.length} affected nodes. Risk: ${riskScore}`);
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

// 9. AI Copilot Chat (Fas 4 Generative AI SDK)
app.post("/api/copilot/chat", async (req, res) => {
  const { message, query } = req.body || {};
  const promptInput = String(message ?? query ?? "").trim();
  if (!promptInput) {
    return res.status(400).json({ error: "Meddelande eller fråga saknas." });
  }
  console.log(`[POST /api/copilot/chat] Request received. Prompt: "${promptInput}"`);

  try {
    const projectId = process.env.GOOGLE_CLOUD_PROJECT || "joakim-hansson-lab";
    const region = process.env.GCP_REGION || "europe-west1";

    // Collect context from active graph database (Neo4j or mock fallback!)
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

    const useVertex = process.env.NODE_ENV === "production" || process.env.GOOGLE_APPLICATION_CREDENTIALS || process.env.GOOGLE_CLOUD_PROJECT;

    if (useVertex) {
      console.log(`[COPILOT] Connecting to Vertex AI on project: ${projectId}, region: ${region} via ADC...`);
      try {
        const vertexAI = new VertexAI({ project: projectId, location: region });
        const generativeModel = vertexAI.getGenerativeModel({
          model: "gemini-1.5-flash",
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
        console.log(`[COPILOT] Vertex AI returned response of length ${responseText.length}`);
        return res.json({ response: responseText });
      } catch (vertexErr: any) {
        console.error("[COPILOT] Vertex AI generation failed, falling back to local simulation:", vertexErr.message);
      }
    }

    // In-Memory fallback AI response generator
    console.log("[COPILOT] Using local fallback architect analyzer...");
    let responseText = "";
    const lower = promptInput.toLowerCase();

    if (lower.includes("skjuv") || lower.includes("shear") || lower.includes("söm")) {
      responseText = "AURA: Jag ser att du letar efter kritiska skjuvsömmar i landskapet. Baserat på grafens tidsfaktorer har vi en klyfta mellan snabba frontends (tempo 1) och tunga kärnsystem (tempo 24–60). Rekommendationen är att isolera eller klyva kopplingen via ett Out-of-Process API-kontrakt för att hålla skjuvningen under S_max = 0.35.";
    } else if (lower.includes("blast") || lower.includes("konsekvens") || lower.includes("radie")) {
      responseText = "AURA: Enligt graf-analysen har kärnsystem med många POINT-TO-POINT-integrationer högst Blast Index. Förändringar i sådana nav bör först verifieras med Blast Radius-traversering och koordineras med ansvarigt ägarteam.";
    } else if (lower.includes("gdpr") || lower.includes("personuppgift")) {
      const gdprCount = currentNodes.filter(n => (n as any).gdpr).length;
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

// ==================== APM PROPOSALS & PORTFOLIO LIFECYCLE ENDPOINTS (Issues #44, #23) ====================

interface ProposalRecord {
  id: string;
  title: string;
  agentSource: string;
  targetId: string;
  targetEntity: string;
  targetType: string;
  field: string;
  currentValue: string;
  proposedValue: string;
  source?: string;
  confidence: number;
  rationale: string;
  status: "pending" | "accepted" | "rejected";
  timestamp: string;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewComment?: string;
}

let proposalsDb: ProposalRecord[] = [
  {
    id: "prop-1",
    title: "Uppdatera SLO-mål för Customer Web Portal",
    agentSource: "Codebase Scanner Agent",
    targetId: "app-0",
    targetEntity: "Customer Web Portal",
    targetType: "Applikation",
    field: "targetAvailabilitySlo",
    currentValue: "99.95%",
    proposedValue: "99.99%",
    source: "Terraform / Cloud Run SLA config",
    confidence: 94,
    rationale: "Observerad multi-region failover och redundant Cloud Run-konfiguration stödjer 99.99% tillgänglighet.",
    status: "pending",
    timestamp: new Date(Date.now() - 2 * 3600 * 1000).toISOString()
  },
  {
    id: "prop-2",
    title: "Justera teknisk skuld för Payment Broker Gateway",
    agentSource: "Repo & Runtime Analyzer",
    targetId: "app-2",
    targetEntity: "Payment Broker Gateway",
    targetType: "Applikation",
    field: "techDebt",
    currentValue: "Medium",
    proposedValue: "High",
    source: "Dependency Audit / SBOM",
    confidence: 89,
    rationale: "Synkron koppling mot Mainframe Billing Engine ökar förändringskostnaden tills glidlagret är infört.",
    status: "pending",
    timestamp: new Date(Date.now() - 5 * 3600 * 1000).toISOString()
  },
  {
    id: "prop-3",
    title: "Rekommendera TIME-åtgärd Eliminate för Mainframe Billing Engine",
    agentSource: "AURA Portfolio Agent",
    targetId: "app-4",
    targetEntity: "Mainframe Billing Engine",
    targetType: "Applikation",
    field: "action",
    currentValue: "Migrate",
    proposedValue: "Eliminate",
    source: "Scenario ADR & TCO-kalkyl",
    confidence: 91,
    rationale: "Hög underhållskostnad och 60-månaders releasecykel motiverar avveckling efter CloudPay Target Ledger-migrering.",
    status: "accepted",
    timestamp: new Date(Date.now() - 24 * 3600 * 1000).toISOString(),
    reviewedBy: "Chefsarkitekt",
    reviewedAt: new Date(Date.now() - 12 * 3600 * 1000).toISOString()
  }
];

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

async function createProposalRecord(input: {
  objectId: string;
  fieldName: string;
  proposedValue: string;
  source?: string;
  rationale?: string;
  confidence?: number;
  agentSource?: string;
  title?: string;
}): Promise<ProposalRecord> {
  const { nodes } = await getActiveGraphData();
  const targetNode = nodes.find(n => n.id === input.objectId || n.name.toLowerCase() === input.objectId.toLowerCase());
  const currentValue = targetNode ? String((targetNode as any)[input.fieldName] ?? "Ej angivet") : "Ej angivet";

  const record: ProposalRecord = {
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

app.get("/api/proposals", async (req, res) => {
  try {
    if (db) {
      try {
        let snapshot = await db.collection("proposals").get();
        if (snapshot.empty) {
          for (const p of proposalsDb) {
            await db.collection("proposals").doc(p.id).set(p);
          }
          snapshot = await db.collection("proposals").get();
        }
        const list = snapshot.docs.map((doc: any) => ({ id: doc.id, ...doc.data() }));
        return res.json(list);
      } catch (fsErr) {
        console.warn("[GET /api/proposals] Firestore failover to proposalsDb:", fsErr);
      }
    }
    res.json(proposalsDb);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/proposals", async (req, res) => {
  try {
    const { objectId, fieldName, proposedValue, source, rationale, confidence, agentSource, title } = req.body || {};
    if (!objectId || !fieldName || proposedValue === undefined) {
      return res.status(400).json({ error: "objectId, fieldName och proposedValue krävs." });
    }
    const created = await createProposalRecord({
      objectId: String(objectId),
      fieldName: String(fieldName),
      proposedValue: String(proposedValue),
      source,
      rationale,
      confidence,
      agentSource,
      title
    });
    res.json(created);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/proposals/:id/decide", async (req, res) => {
  const { id } = req.params;
  const { decision, comment, reviewerName } = req.body || {};
  if (decision !== "accepted" && decision !== "rejected") {
    return res.status(400).json({ error: "decision måste vara 'accepted' eller 'rejected'." });
  }

  try {
    let proposal: ProposalRecord | undefined = proposalsDb.find(p => p.id === id);
    if (db) {
      try {
        const doc = await db.collection("proposals").doc(id).get();
        if (doc.exists) proposal = { id: doc.id, ...doc.data() } as ProposalRecord;
      } catch (fsErr) {
        console.warn("[POST /api/proposals/:id/decide] Firestore read failover:", fsErr);
      }
    }

    if (!proposal) {
      return res.status(404).json({ error: "Förslag hittades inte." });
    }

    const reviewer = reviewerName || (req as any).user?.name || "Arkitekt";
    const updated: ProposalRecord = {
      ...proposal,
      status: decision,
      reviewedBy: reviewer,
      reviewedAt: new Date().toISOString(),
      reviewComment: comment
    };

    if (decision === "accepted") {
      const { nodes } = await getActiveGraphData();
      const targetNode = nodes.find(n => n.id === proposal!.targetId);
      if (targetNode) {
        let nextVal: any = proposal.proposedValue;
        if (proposal.field === "tempo") {
          const num = Number(proposal.proposedValue);
          if (!Number.isNaN(num)) nextVal = num;
        } else if (proposal.field === "gdpr") {
          nextVal = proposal.proposedValue === "true";
        }
        await upsertGraphNode({ ...targetNode, [proposal.field]: nextVal });
      }
    }

    if (db) {
      try {
        await db.collection("proposals").doc(id).set(updated, { merge: true });
      } catch (fsErr) {
        console.warn("[POST /api/proposals/:id/decide] Firestore write failover:", fsErr);
      }
    }
    const idx = proposalsDb.findIndex(p => p.id === id);
    if (idx !== -1) proposalsDb[idx] = updated;
    else proposalsDb.unshift(updated);

    res.json({ success: true, proposal: updated });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/portfolio/obsolescence", async (req, res) => {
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

app.get("/api/portfolio/replacements", async (req, res) => {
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

// ==================== WORKSPACE CATALOG ENDPOINTS ====================

// 1. Folders Endpoints
app.get("/api/folders", async (req, res) => {
  console.log(`[GET /api/folders] Request received. User: ${(req as any).user?.name}. Firestore active: ${!!db}`);
  try {
    if (db) {
      try {
        const snapshot = await db.collection("folders").get();
        const list = snapshot.docs.map((doc: any) => ({ id: doc.id, ...doc.data() }));
        console.log(`[GET /api/folders] Firestore returned ${list.length} folders.`);
        return res.json(list);
      } catch (firestoreErr) {
        console.warn("[GET /api/folders] Firestore operation failed. Dynamic failover to in-memory fallback.", firestoreErr);
      }
    }
    console.log(`[GET /api/folders] Fallback returned ${foldersDb.length} folders.`);
    res.json(foldersDb);
  } catch (err: any) {
    console.error("[GET /api/folders] Error:", err);
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/folders", async (req, res) => {
  const { id, name, parentId } = req.body;
  console.log("[POST /api/folders] Request body:", req.body);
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
        console.log(`[POST /api/folders] Saved to Firestore. Doc ID: ${folderId}`);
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
    
    console.log("[POST /api/folders] Saved to In-Memory fallback.");
    res.json({ id: folderId, ...payload });
  } catch (err: any) {
    console.error("[POST /api/folders] Error:", err);
    res.status(500).json({ error: err.message });
  }
});

app.delete("/api/folders/:id", async (req, res) => {
  const { id } = req.params;
  console.log(`[DELETE /api/folders/${id}] Request received.`);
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

// 2. Boards Endpoints (with Smart Graph Element search & Auto-Seeding)
app.get("/api/boards", async (req, res) => {
  const { searchElement } = req.query;
  try {
    let listToProcess: any[] = [];
    let usedFirestore = false;
    
    if (db) {
      try {
        let snapshot = await db.collection("boards").get();
        
        // Auto-Seeding: If Firestore is completely empty, seed the default catalog persistent!
        if (snapshot.empty) {
          console.log("[SEEDING] Firestore is empty. Seeding default EA catalog persistent...");
          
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
      filtered = listToProcess.filter((b: any) => {
        return b.pages?.some((p: any) => 
          p.nodes?.some((n: any) => 
            n.data?.label?.toLowerCase().includes(query)
          )
        );
      });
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
        console.warn(`[GET /api/boards/${id}] Firestore operation failed. Dynamic failover to in-memory fallback.`, firestoreErr);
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
        console.warn(`[GET /api/boards/${id}/preview] Firestore operation failed. Dynamic failover to in-memory fallback.`, firestoreErr);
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
        console.warn(`[DELETE /api/boards/${id}] Firestore operation failed. Dynamic failover to in-memory fallback.`, firestoreErr);
      }
    }
    boardsDb = boardsDb.filter(b => b.id !== id);
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== SPÅR C: MATRISMOTOR, LIVSCYKEL, KVALITETSSIGILL & INTEGRATIONSANALYS (#89–#93) ====================

app.get("/api/matrix", async (req, res) => {
  try {
    const { nodes, edges } = await getActiveGraphData();
    const preset = (typeof req.query.preset === "string" ? req.query.preset : "app_x_capability") as MatrixPresetId;
    const rowType = typeof req.query.rowType === "string" ? req.query.rowType : undefined;
    const colType = typeof req.query.colType === "string" ? req.query.colType : undefined;
    const transpose = req.query.transpose === "true" || req.query.transpose === "1";
    const gapsFirst = req.query.gapsFirst !== "false" && req.query.gapsFirst !== "0";
    const domainId = typeof req.query.domainId === "string" ? req.query.domainId : undefined;
    const matrix = buildCrossMatrix(nodes, edges, { preset, rowType, colType, transpose, gapsFirst, domainId });
    res.json(matrix);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/lifecycle/horizon", async (_req, res) => {
  try {
    const { nodes, edges } = await getActiveGraphData();
    const report = buildLifecycleHorizonReport(nodes, edges);
    res.json(report);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/lifecycle/sync", async (req, res) => {
  try {
    const { nodes } = await getActiveGraphData();
    const slug = typeof req.body?.slug === "string" ? req.body.slug : undefined;
    const result = await syncEndOfLifeProducts(nodes, slug);
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/lifecycle/versions", async (req, res) => {
  try {
    const { componentId, versionCycle } = req.body || {};
    if (!componentId || !versionCycle) {
      return res.status(400).json({ error: "componentId och versionCycle krävs." });
    }
    const created = upsertComponentVersion(req.body);
    res.json(created);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/lifecycle/bindings", async (req, res) => {
  try {
    const { appId, componentId, versionId, notes } = req.body || {};
    if (!appId || !componentId) {
      return res.status(400).json({ error: "appId och componentId krävs." });
    }
    const binding = bindAppToComponentVersion(String(appId), String(componentId), versionId ? String(versionId) : undefined, notes);
    res.json(binding);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/stewardship", async (req, res) => {
  try {
    const { nodes, edges } = await getActiveGraphData();
    const teamId = typeof req.query.teamId === "string" ? req.query.teamId : undefined;
    const summary = buildStewardshipAndQualitySummary(nodes, edges, teamId);
    res.json(summary);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/stewardship/:nodeId/confirm", async (req, res) => {
  try {
    const reviewer = req.body?.reviewerName || (req as any).user?.name || "Förvaltningsansvarig";
    const updated = await confirmNodeStewardshipSeal(graphStoreAdapter, req.params.nodeId, reviewer);
    res.json({ success: true, node: updated });
  } catch (err: any) {
    res.status(err.message?.includes("hittades inte") ? 404 : 500).json({ error: err.message });
  }
});

app.post("/api/stewardship/:nodeId/flag", async (req, res) => {
  try {
    const reason = req.body?.reason || "Behöver förvaltningskontroll";
    const flaggedBy = req.body?.flaggedBy || (req as any).user?.name || "Arkitekt";
    const updated = await flagNodeStewardshipReview(graphStoreAdapter, req.params.nodeId, reason, flaggedBy);
    res.json({ success: true, node: updated });
  } catch (err: any) {
    res.status(err.message?.includes("hittades inte") ? 404 : 500).json({ error: err.message });
  }
});

app.get("/api/integrations/analysis", async (_req, res) => {
  try {
    const { nodes, edges } = await getActiveGraphData();
    const analysis = analyzeIntegrationsAndExternalFlows(nodes, edges);
    res.json(analysis);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/integrations/discover", async (req, res) => {
  try {
    const { sourceName, targetName } = req.body || {};
    if (!sourceName || !targetName) {
      return res.status(400).json({ error: "sourceName och targetName krävs." });
    }
    const result = await ingestDiscoveredNetworkFlow(graphStoreAdapter, req.body);
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== SPÅR B: ZON 4 INITIATIV, HOTSPOTS, KRAVBIBLIOTEK, FRYST KRAVBILD/P25 & STRUKTURFÖRSLAG (#83–#88) ====================

app.get("/api/initiatives", (_req, res) => {
  try {
    res.json(listInitiatives());
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/initiatives/:id", (req, res) => {
  try {
    const optId = typeof req.query.optionId === "string" ? req.query.optionId : undefined;
    res.json(getInitiativeById(req.params.id, optId));
  } catch (err: any) {
    res.status(err.message?.includes("hittades inte") ? 404 : 500).json({ error: err.message });
  }
});

app.post("/api/initiatives", (req, res) => {
  try {
    if (!req.body?.name) return res.status(400).json({ error: "name krävs." });
    const saved = upsertInitiative(req.body);
    res.json(saved);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/initiatives/:id/impacts", (req, res) => {
  try {
    const { objectId, objectName, objectType, changeType } = req.body || {};
    if (!objectId || !objectName || !changeType) {
      return res.status(400).json({ error: "objectId, objectName och changeType krävs." });
    }
    const row = upsertInitiativeImpact({
      ...req.body,
      initiativeId: req.params.id,
      objectType: objectType || "Applikation"
    });
    res.json(row);
  } catch (err: any) {
    res.status(err.message?.includes("hittades inte") ? 404 : 500).json({ error: err.message });
  }
});

app.get("/api/initiatives/:id/derived-impact", async (req, res) => {
  try {
    const { nodes, edges } = await getActiveGraphData();
    const maxHops = req.query.maxHops ? Number(req.query.maxHops) : 2;
    const optionId = typeof req.query.optionId === "string" ? req.query.optionId : undefined;
    const result = getDerivedImpactBfs(req.params.id, nodes, edges, { maxHops, optionId });
    res.json(result);
  } catch (err: any) {
    res.status(err.message?.includes("hittades inte") ? 404 : 500).json({ error: err.message });
  }
});

app.get("/api/intersections", async (_req, res) => {
  try {
    const { nodes, edges } = await getActiveGraphData();
    res.json({ intersections: detectPortfolioIntersections(nodes, edges) });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/initiatives-overlap", async (_req, res) => {
  try {
    const { nodes, edges } = await getActiveGraphData();
    res.json({ overlap: getInitiativeCapabilityOverlap(nodes, edges) });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/requirement-libraries", (_req, res) => {
  try {
    res.json(listRequirementLibraryVersions());
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/requirement-libraries/requirements", (req, res) => {
  try {
    const versionNumber = req.query.versionNumber ? Number(req.query.versionNumber) : undefined;
    const area = typeof req.query.area === "string" ? req.query.area : undefined;
    const leveransform = typeof req.query.leveransform === "string" ? (req.query.leveransform as DeliveryForm) : undefined;
    const initiativeId = typeof req.query.initiativeId === "string" ? req.query.initiativeId : undefined;
    res.json(getRequirementsForVersion({ versionNumber, area, leveransform, initiativeId }));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/requirement-libraries/compare", (req, res) => {
  try {
    const fromVer = Number(req.query.from || 1);
    const toVer = Number(req.query.to || 2);
    res.json(compareRequirementVersions(fromVer, toVer));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post("/api/requirement-libraries/import", (req, res) => {
  try {
    if (!Array.isArray(req.body?.requirements)) {
      return res.status(400).json({ error: "requirements[] krävs." });
    }
    res.json(importNewRequirementLibraryVersion(req.body));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/requirement-libraries/custom", (req, res) => {
  try {
    const { title, requirementText, area, mustOrShould, leveransformer, initiativeId, createdBy } = req.body || {};
    if (!title || !requirementText) {
      return res.status(400).json({ error: "title och requirementText krävs." });
    }
    const created = createCustomRequirement({
      title,
      requirementText,
      area: area || "Verksamhetsspecifikt",
      mustOrShould: mustOrShould === "Bör" ? "Bör" : "Skall",
      leveransformer: Array.isArray(leveransformer) && leveransformer.length > 0 ? leveransformer : ["SaaS", "Egen drift", "On-prem"],
      initiativeId,
      createdBy: createdBy || (req as any).user?.name || "Arkitekt"
    });
    res.json(created);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/initiatives/:id/baseline", async (req, res) => {
  try {
    const { nodes, edges } = await getActiveGraphData();
    const result = previewOrFreezeRequirementBaseline(req.params.id, nodes, edges, {
      deliveryForm: req.body?.deliveryForm,
      freeze: Boolean(req.body?.freeze),
      frozenBy: req.body?.frozenBy || (req as any).user?.name || "Arkitekt"
    });
    res.json(result);
  } catch (err: any) {
    res.status(err.message?.includes("hittades inte") ? 404 : 500).json({ error: err.message });
  }
});

app.post("/api/initiatives/:id/p25-review", (req, res) => {
  try {
    const { reviewerPersonId, reviewerName, decision, comment } = req.body || {};
    if (!reviewerPersonId || !decision) {
      return res.status(400).json({ error: "reviewerPersonId och decision krävs." });
    }
    const result = submitIndependentP25Review({
      initiativeId: req.params.id,
      reviewerPersonId,
      reviewerName: reviewerName || reviewerPersonId,
      decision,
      comment
    });
    if (!result.ok) {
      return res.status(409).json({ error: result.conflictError });
    }
    res.json({ success: true, p25Review: result.p25Review });
  } catch (err: any) {
    res.status(err.message?.includes("hittades inte") ? 404 : 500).json({ error: err.message });
  }
});

app.get("/api/structural-proposals", (req, res) => {
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const batchId = typeof req.query.batchId === "string" ? req.query.batchId : undefined;
  res.json(listStructuralProposals(status, batchId));
});

app.post("/api/structural-proposals", (req, res) => {
  try {
    if (!Array.isArray(req.body?.items)) {
      return res.status(400).json({ error: "items[] krävs." });
    }
    const result = submitStructuralProposalsBatch({
      ...req.body,
      alsoAffectedLookup: findOtherInitiativesTouchingObject
    });
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/structural-proposals/:id/decide", async (req, res) => {
  try {
    const { decision, comment, reviewerName } = req.body || {};
    if (decision !== "accepted" && decision !== "rejected") {
      return res.status(400).json({ error: "decision måste vara 'accepted' eller 'rejected'." });
    }
    const updated = await decideStructuralProposal(
      req.params.id,
      decision,
      reviewerName || (req as any).user?.name || "Arkitekt",
      comment,
      graphStoreAdapter,
      impact => upsertInitiativeImpact(impact)
    );
    res.json({ success: true, proposal: updated });
  } catch (err: any) {
    res.status(err.message?.includes("hittades inte") ? 404 : 500).json({ error: err.message });
  }
});

app.post("/api/structural-proposals/batch/:batchId/decide", async (req, res) => {
  try {
    const { decision, comment, reviewerName } = req.body || {};
    if (decision !== "accepted" && decision !== "rejected") {
      return res.status(400).json({ error: "decision måste vara 'accepted' eller 'rejected'." });
    }
    const updated = await decideStructuralBatch(
      req.params.batchId,
      decision,
      reviewerName || (req as any).user?.name || "Arkitekt",
      comment,
      graphStoreAdapter,
      impact => upsertInitiativeImpact(impact)
    );
    res.json({ success: true, count: updated.length, proposals: updated });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.delete("/api/structural-proposals/ignored/:dedupKey", (req, res) => {
  const removed = clearIgnoredProposalKey(decodeURIComponent(req.params.dedupKey));
  res.json({ success: true, removed });
});

// ==================== SPÅR A: EA STUDIO LINSER, FLIKJÄMFÖRELSE, MODELLKATALOG, EXPANSION & VERSIONER (#78–#82) ====================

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

app.get("/api/boards/:id/pages/:pageId/versions", async (req, res) => {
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

// ==================== PRIO 2 (#70): AI-HORIZON SCANNING & ECOSYSTEM INTELLIGENCE ALERTS ====================

app.get("/api/horizon/alerts", async (_req, res) => {
  try {
    const report = await getHorizonAlertsSnapshot(graphStoreAdapter);
    res.json(report);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/horizon/scan", async (req, res) => {
  try {
    const report = await runEcosystemHorizonScan(graphStoreAdapter, {
      categories: req.body?.categories,
      minSeverity: req.body?.minSeverity,
      applyGovernanceEffects: req.body?.applyGovernanceEffects !== false,
      customSignals: req.body?.customSignals
    });
    res.json(report);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/horizon/alerts/:id/acknowledge", (req, res) => {
  const reviewer = req.body?.reviewerName || (req as any).user?.name || "Arkitekt";
  const updated = acknowledgeHorizonAlert(req.params.id, reviewer, req.body?.note);
  res.json({ success: true, alert: updated });
});

// ==================== ETAPP 1 (SPÅR D #119, #120): ENTRA ID/SSO & MANIFEST-/MOLNVERSIONSINGEST ====================

app.get("/api/ingest/entra-overview", async (_req, res) => {
  try {
    const { nodes } = await getActiveGraphData();
    res.json(buildEntraSsoOverview(nodes));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/ingest/entra-apps", async (req, res) => {
  try {
    const entries = Array.isArray(req.body?.entries) ? req.body.entries : SAMPLE_ENTRA_APP_DUMP;
    const dryRun = req.body?.dryRun !== undefined ? Boolean(req.body.dryRun) : true;
    const result = await ingestEntraApplications(graphStoreAdapter, entries, {
      dryRun,
      agentSource: req.body?.agentSource || "Entra ID Ingest API"
    });
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/ingest/version-presets", (_req, res) => {
  res.json({ presets: SAMPLE_MANIFEST_PRESETS });
});

app.post("/api/ingest/version-scan", async (req, res) => {
  try {
    const { targetObjectId, artifacts, cloudRuntime } = req.body || {};
    if (!targetObjectId) {
      return res.status(400).json({ error: "targetObjectId krävs för versionsskanning." });
    }
    const dryRun = req.body?.dryRun !== undefined ? Boolean(req.body.dryRun) : true;
    const report = await scanAndIngestVersions(graphStoreAdapter, {
      targetObjectId,
      artifacts,
      cloudRuntime,
      dryRun
    });
    res.json(report);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== ETAPP 2 (SPÅR C #117, #118): PRODUKTOMRÅDESVY & TVÄRDOMÄN-SÖMMAR ====================

app.get("/api/product-domains", async (req, res) => {
  try {
    const { nodes, edges } = await getActiveGraphData();
    const domainId = typeof req.query.domainId === "string" ? req.query.domainId : undefined;
    const includeDescendants = req.query.includeDescendants !== "false";
    res.json(buildProductDomainPortfolio(nodes, edges, { domainId, includeDescendants }));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/product-domains/cross-seams", async (req, res) => {
  try {
    const { nodes, edges } = await getActiveGraphData();
    const domainId = typeof req.query.domainId === "string" ? req.query.domainId : undefined;
    res.json(buildCrossDomainSeamsAndOverlap(nodes, edges, domainId));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/product-domains/assign", async (req, res) => {
  try {
    const assignments = Array.isArray(req.body?.assignments) ? req.body.assignments : [];
    const result = await assignProductDomainBulk(graphStoreAdapter, assignments);
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== ETAPP 3 (SPÅR A DEL 1 #111, #112): UPPHANDLING, P23/P24, KANDIDATER & KONCERNRISK ====================

app.get("/api/procurements", async (req, res) => {
  try {
    const { nodes } = await getActiveGraphData();
    const initiativeId = typeof req.query.initiativeId === "string" ? req.query.initiativeId : undefined;
    res.json({ procurements: listProcurements(initiativeId, nodes) });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/procurements", (req, res) => {
  try {
    const { id, initiativeId, title, type, description, actor } = req.body || {};
    if (!initiativeId || !title) {
      return res.status(400).json({ error: "initiativeId och title krävs." });
    }
    const saved = createOrUpdateProcurement({ id, initiativeId, title, type, description, actor });
    res.json(saved);
  } catch (err: any) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

app.get("/api/procurements/:id", async (req, res) => {
  try {
    const { nodes } = await getActiveGraphData();
    res.json(getProcurementDetail(req.params.id, nodes));
  } catch (err: any) {
    res.status(404).json({ error: err.message });
  }
});

app.post("/api/procurements/:id/requirements", (req, res) => {
  try {
    const item = upsertProcurementRequirement(req.params.id, req.body || {});
    res.json(item);
  } catch (err: any) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

app.post("/api/procurements/:id/state", (req, res) => {
  try {
    const { action, actorPersonId = "person-0", actorName = "Anna Lindqvist", comment } = req.body || {};
    const updated = transitionKravurvalState(req.params.id, action, actorPersonId, actorName, comment);
    res.json(updated);
  } catch (err: any) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

app.post("/api/procurements/:id/version-choice", (req, res) => {
  try {
    const { choice, rationale, actor = "Arkitekt" } = req.body || {};
    const updated = resolveProcurementVersionChoice(req.params.id, choice, rationale, actor);
    res.json(updated);
  } catch (err: any) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

app.post("/api/procurements/:id/gates/:gateKind/decide", async (req, res) => {
  try {
    const gateKind = req.params.gateKind === "GoNoGo" ? "GoNoGo" : "Val";
    const { selectedOptionId, actor = "Beslutsfattare" } = req.body || {};
    const out = await recordProcurementGateDecision(graphStoreAdapter, req.params.id, gateKind, selectedOptionId, actor);
    res.json(out);
  } catch (err: any) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

app.post("/api/initiatives/:id/requirements/proposals", (req, res) => {
  try {
    const result = proposeRequirementsWithChecks({
      initiativeId: req.params.id,
      procurementId: req.body?.procurementId,
      dryRun: req.body?.dryRun !== undefined ? Boolean(req.body.dryRun) : true,
      agentSource: req.body?.agentSource,
      items: Array.isArray(req.body?.items) ? req.body.items : []
    });
    res.json(result);
  } catch (err: any) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

app.post("/api/initiatives/:id/review-proposals", (req, res) => {
  try {
    const result = proposeProcurementReviewsForRoleChanges(req.params.id, {
      procurementId: req.body?.procurementId,
      dryRun: req.body?.dryRun !== undefined ? Boolean(req.body.dryRun) : true
    });
    res.json(result);
  } catch (err: any) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

app.post("/api/procurements/:id/candidate-proposals", (req, res) => {
  try {
    const result = proposeMarketCandidate({
      ...(req.body || {}),
      procurementId: req.params.id,
      dryRun: req.body?.dryRun !== undefined ? Boolean(req.body.dryRun) : true
    });
    res.json(result);
  } catch (err: any) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// ==================== ETAPP 4 (SPÅR A DEL 2 #113, #114): BELÄGG, JÄMFÖRELSEMATRIS & RFI-XLSX ====================

app.get("/api/decisions/:id/assessments", async (req, res) => {
  try {
    const { nodes } = await getActiveGraphData();
    const procurementId = typeof req.query.procurementId === "string" ? req.query.procurementId : undefined;
    res.json(buildDecisionComparisonMatrix(req.params.id, nodes, procurementId));
  } catch (err: any) {
    res.status(err.statusCode || 404).json({ error: err.message });
  }
});

app.post("/api/decisions/:id/assessments", (req, res) => {
  try {
    const { optionId, rows = [], actor, dryRun, procurementId } = req.body || {};
    if (!optionId) {
      return res.status(400).json({ error: "optionId krävs för kravbedömning." });
    }
    const out = submitDecisionAssessments({
      decisionOrProcId: req.params.id,
      procurementId,
      optionId,
      actor,
      dryRun: Boolean(dryRun),
      rows
    });
    res.json(out);
  } catch (err: any) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

app.post("/api/decisions/:id/reference-option", (req, res) => {
  try {
    const { optionId } = req.body || {};
    if (!optionId) return res.status(400).json({ error: "optionId krävs." });
    const updated = setDecisionReferenceOption(req.params.id, optionId);
    res.json(updated);
  } catch (err: any) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

app.get("/api/procurements/:id/requirements-matrix.xlsx", (req, res) => {
  try {
    const { fileName, buffer } = generateProcurementRfiXlsx(req.params.id);
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    res.send(buffer);
  } catch (err: any) {
    res.status(404).json({ error: err.message });
  }
});

// ==================== ETAPP 5 (SPÅR B #108, #115, #116): FRÅGEREGISTER, DATAKVALITET & FRÅGEHÄVSTÅNG ====================

app.get("/api/questions", async (req, res) => {
  try {
    const { nodes, edges } = await getActiveGraphData();
    const personas =
      typeof req.query.persona === "string" && req.query.persona.trim()
        ? req.query.persona.split(",").map(s => s.trim())
        : undefined;
    const themeId = typeof req.query.themeId === "string" ? req.query.themeId : undefined;
    res.json(buildQuestionRegistryReport(nodes, edges, { personas, themeId }));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/questions/:id", async (req, res) => {
  try {
    const { nodes, edges } = await getActiveGraphData();
    const detail = getQuestionDetailById(req.params.id, nodes, edges);
    if (!detail) {
      return res.status(404).json({ error: `Fråge-ID '${req.params.id}' finns inte i katalogen.` });
    }
    res.json(detail);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/data-quality", async (_req, res) => {
  try {
    const { nodes, edges } = await getActiveGraphData();
    res.json(buildDataQualityAndLeverageReport(nodes, edges));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/data-quality/templates", (_req, res) => {
  res.json({ templates: listObjectContractTemplates() });
});

app.get("/api/data-quality/templates/:objectType", (req, res) => {
  const tpl = getObjectContractTemplate(req.params.objectType);
  if (!tpl) {
    return res.status(404).json({ error: `Ingen kontraktsmall för '${req.params.objectType}'.` });
  }
  res.json(tpl);
});

// ==================== MCP (MODEL CONTEXT PROTOCOL) ENDPOINTS (Issue #9) ====================
app.get("/api/mcp", (req, res) => {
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

// Serving built production static assets
if (process.env.NODE_ENV === "production") {
  const localFrontendPath = path.join(__dirname, "../../frontend/dist");
  const dockerFrontendPath = path.join(__dirname, "../frontend/dist");
  const frontendPath = fs.existsSync(localFrontendPath) ? localFrontendPath : dockerFrontendPath;

  app.use(express.static(frontendPath));
  app.get("*", (req, res) => {
    // Exclude /api paths from static routing fallback
    if (!req.path.startsWith("/api/")) {
      res.sendFile(path.join(frontendPath, "index.html"));
    } else {
      res.status(404).json({ error: "API-endpoint hittades inte." });
    }
  });
}

// 1. Start the HTTP Server instance
const server = app.listen(port, () => {
  console.log(`Server listening on port ${port}`);
});

// 2. Setup the WebSocketServer for Yjs Realtime Collaboration
const wss = new WebSocketServer({ noServer: true });

wss.on("connection", (ws, req) => {
  // Sync state and presence/awareness automatically over Yjs WebSockets
  setupWSConnection(ws, req, { gc: true });
});

// 3. Handle HTTP Connection Upgrade to WebSockets (with session token verification)
server.on("upgrade", (request, socket, head) => {
  const url = new URL(request.url || "", `http://${request.headers.host || "localhost"}`);
  const pathname = url.pathname;

  if (pathname.startsWith("/ws/")) {
    const authHeader = request.headers.authorization;
    const bearerToken = authHeader && authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    const queryToken = url.searchParams.get("token") || "";
    const session = verifySessionToken(queryToken || bearerToken);

    if (!session) {
      console.warn(`[WS AUTH FAIL] Rejected upgrade on ${pathname}`);
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit("connection", ws, request);
    });
  } else {
    socket.destroy();
  }
});
