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
      databaseId: process.env.FIRESTORE_DATABASE_ID || undefined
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

// Mock Systems State for Backend Logic (representing an anonymous baseline)
let mockSystems = [
  { id: "sys-1", name: "Kundportal", tempo: 1, tempoBehov: 1, criticality: "High", security: "Internal" },
  { id: "sys-2", name: "Betalningsmotor", tempo: 24, tempoBehov: 2, criticality: "Critical", security: "Restricted" },
  { id: "sys-3", name: "Gamla Reskontran", tempo: 60, tempoBehov: 60, criticality: "High", security: "Confidential" },
  { id: "sys-4", name: "CRM Core", tempo: 12, tempoBehov: 12, criticality: "Medium", security: "Internal" },
  { id: "sys-5", name: "Identity Service", tempo: 12, tempoBehov: 12, criticality: "Critical", security: "Restricted" },
  { id: "sys-6", name: "CloudPay v2 (Mål)", tempo: 2, tempoBehov: 2, criticality: "Critical", security: "Restricted" }
];

// Mock Seams representing coupling and tempo gap between systems
let mockSeams = [
  {
    id: "seam-1",
    sourceId: "sys-1", // Kundportal (tempo 1)
    targetId: "sys-2", // Betalningsmotor (tempo 24)
    coupling: 0.65, // high change coupling
    drag: "Ingen",
    kontrakt: "Saknas"
  },
  {
    id: "seam-2",
    sourceId: "sys-2", // Betalningsmotor (tempo 24)
    targetId: "sys-3", // Gamla Reskontran (tempo 60)
    coupling: 0.40,
    drag: "Ingen",
    kontrakt: "Saknas"
  },
  {
    id: "seam-3",
    sourceId: "sys-5", // Identity Service (tempo 12)
    targetId: "sys-1", // Kundportal (tempo 1)
    coupling: 0.20,
    drag: "Ingen",
    kontrakt: "OAuth2"
  }
];

// Mock Scenarios (Omställningar)
let mockScenarios = [
  {
    id: "sc-1",
    name: "Avveckling av Gamla Reskontran (Mainframe Core)",
    background: "Vår 35 år gamla stordatorbaserade reskontra (COBOL) bär kritisk data men har enorm teknisk skuld. Vi måste hitta ett alternativ för att avveckla och migrera den innan 2027.",
    status: "Under utredning",
    affectedSystems: ["Kundreskontra System", "Utbetalningsmotor Core"],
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

// Endpoint: Hämta alla sömmar och beräkna skjuvning (S = K * Delta)
app.get("/api/seams", (req, res) => {
  const result = mockSeams.map(seam => {
    const src = mockSystems.find(s => s.id === seam.sourceId);
    const tgt = mockSystems.find(s => s.id === seam.targetId);
    
    if (!src || !tgt) return { ...seam, delta: 0, shear: 0, srcName: "Okänt", tgtName: "Okänt" };
    
    // Calculate Delta = |log10(tau_a) - log10(tau_b)|
    const delta = Math.abs(Math.log10(src.tempo) - Math.log10(tgt.tempo));
    const shear = seam.coupling * delta;
    
    return {
      ...seam,
      srcName: src.name,
      srcTempo: src.tempo,
      tgtName: tgt.name,
      tgtTempo: tgt.tempo,
      delta: Number(delta.toFixed(2)),
      shear: Number(shear.toFixed(2))
    };
  });
  
  res.json({ seams: result, S_max: 0.35 });
});

// Endpoint: Genomför ett av de fyra dragen på en söm (Isolera, Synkronisera, Klyv, Sammanfoga)
app.post("/api/seams/:seamId/action", (req, res) => {
  const { seamId } = req.params;
  const { action } = req.body; // "Isolera" | "Synkronisera" | "Klyva" | "Sammanfoga"
  
  const seamIdx = mockSeams.findIndex(s => s.id === seamId);
  if (seamIdx === -1) {
    return res.status(404).json({ error: "Sömmen hittades inte." });
  }
  
  const seam = mockSeams[seamIdx];
  const src = mockSystems.find(s => s.id === seam.sourceId);
  const tgt = mockSystems.find(s => s.id === seam.targetId);
  
  if (!src || !tgt) {
    return res.status(400).json({ error: "Kopplade system saknas." });
  }

  if (action === "Isolera") {
    // Lower coupling to 0.15
    seam.coupling = 0.15;
    seam.drag = "Isolera";
    seam.kontrakt = "Anti-Corruption API / Event Queue";
  } else if (action === "Synkronisera") {
    // Synchronize tempo by bringing slower node closer
    tgt.tempo = 3; // Accelerated to 3 months (embedded delivery/legal)
    seam.drag = "Synkronisera";
    seam.kontrakt = "Embedded Team Agreement";
  } else if (action === "Klyva") {
    // Split the target node into fast & core segments
    const fastId = `${tgt.id}-fast`;
    const coreId = `${tgt.id}-core`;
    const isBetalning = tgt.name === "Betalningsmotor";
    const splitNode1 = {
      id: fastId,
      name: isBetalning ? "Betalningsdialog (Snabb)" : `${tgt.name} (Snabb)`,
      tempo: 1,
      tempoBehov: 1,
      criticality: "High",
      security: tgt.security || "Internal"
    };
    const splitNode2 = {
      id: coreId,
      name: isBetalning ? "Betalningskärna (Långsam)" : `${tgt.name} (Kärna)`,
      tempo: Math.max(tgt.tempo, 24),
      tempoBehov: tgt.tempoBehov || tgt.tempo,
      criticality: tgt.criticality || "Critical",
      security: tgt.security || "Restricted"
    };

    mockSystems = mockSystems.filter(s => s.id !== tgt.id);
    mockSystems.push(splitNode1, splitNode2);

    mockSeams = mockSeams.filter(s => s.id !== seamId);
    mockSeams.push({
      id: `${seamId}-a`,
      sourceId: src.id,
      targetId: fastId,
      coupling: 0.50,
      drag: "Klyvd",
      kontrakt: "Direct UI Integration"
    });
    mockSeams.push({
      id: `${seamId}-b`,
      sourceId: fastId,
      targetId: coreId,
      coupling: 0.10,
      drag: "Klyvd",
      kontrakt: "Out-of-Process API Contract"
    });
  } else if (action === "Sammanfoga") {
    // Merges old converged seam
    mockSeams = mockSeams.filter(s => s.id !== seamId);
  }
  
  res.json({ success: true, message: `Åtgärd ${action} slutförd.` });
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

export type EAObjectType = 
  | "Verksamhetsprodukt" 
  | "Applikation" 
  | "Produkt" 
  | "System" 
  | "Service" 
  | "Information" 
  | "Team" 
  | "Leverantor" 
  | "Person" 
  | "Integration"
  | "Komponent"
  | "Formaga";

export interface EANode {
  id: string;
  type: string;
  name: string;
  description: string;

  // Grund- och livscykel
  tempo?: number;             // För Applikation / System / Integration (\tau i månader)
  criticality?: string;      // För Verksamhetsprodukt / Applikation / System (Low, Medium, High, Critical)
  techDebt?: string;         // För Applikation / System (Low, Medium, High, Critical)
  state?: string;            // AsIs, Transition, Target
  action?: string;           // TIME: Tolerate, Invest, Migrate, Eliminate
  security?: string;         // Public, Internal, Confidential, Restricted

  // Multi-team ansvarsroller (Issue #65)
  ownerTeamId?: string;       // Primärt huvudansvarigt team (Issue #59 / #65)
  developedByTeamId?: string; // Utvecklingsansvarigt team
  operatedByTeamId?: string;  // Drifts- och plattformsansvarigt team (SRE/Ops)
  securedByTeamId?: string;   // Säkerhetsansvarigt team (SecOps)
  integratedByTeamId?: string;// Integrationsansvarigt team (ICC / API Platform)
  supportedByTeamId?: string; // Service Desk / incidentmottagare

  // Team (Issue #61)
  teamType?: "Stream-aligned" | "Platform" | "Enabling" | "Complicated-subsystem";
  slackChannel?: string;
  wikiUrl?: string;
  costCenter?: string;
  department?: string;
  deliveryModel?: string;     // Inhouse, Konsult, Hybrid, Offshore (eller SaaS, PaaS_Cloud, OnPremise etc för System)
  leadPersonId?: string;
  productOwnerId?: string;
  externalIds?: Record<string, string>;

  // Person (Issue #62)
  email?: string;
  roleTitle?: string;
  employmentType?: "Anställd" | "Konsult" | "Partner";
  entraId?: string;
  githubUsername?: string;

  // Information (Issue #63)
  gdpr?: boolean;
  dataOwnerPersonId?: string;
  domain?: string;
  formatType?: "Structured" | "SemiStructured" | "Unstructured";
  confidentiality?: "K1" | "K2" | "K3" | "K4";
  integrity?: "R1" | "R2" | "R3" | "R4";
  availability?: "T1" | "T2" | "T3" | "T4";
  article9Sensitive?: boolean;
  hasFreeTextFields?: boolean;
  retentionRequirement?: string;
  purgingCapability?: "Automated" | "Manual" | "NotSupported";
  dataResidency?: "EU_EEA" | "ThirdCountry";
  nis2Scope?: boolean;
  rpoHours?: number;
  rtoHours?: number;
  encryptionAtRest?: boolean;
  encryptionInTransit?: boolean;
  auditLoggingRequired?: boolean;

  // System (Issue #64)
  aliases?: string[];
  systemOwnerPersonId?: string;
  systemManagerPersonId?: string;
  hostingLocation?: string;
  targetAvailabilitySlo?: string;
  targetLatencyP99Ms?: number;
  serviceWindow?: string;
  operationalStatus?: string;
  decommissionTargetYear?: string;
  annualTcoSek?: number;
  documentationUrl?: string;

  // Applikation (Issue #66)
  gitRepoUrl?: string;
  subpath?: string;
  defaultBranch?: string;
  ciPipelineUrl?: string;
  primaryLanguage?: string;
  runtimeFramework?: string;
  runtimeEnvironment?: string;
  containerImage?: string;
  deploymentFrequency?: string;
  techDebtDescription?: string;
  sbomArtifactUrl?: string;

  // Integration (Issue #67)
  protocol?: string;
  integrationType?: string;
  integrationPattern?: string;
  dataFormat?: string;
  version?: string;
  hasBreakingChanges?: boolean;
  couplingFactor?: number;
  networkExposure?: string;
  authMethod?: string;
  avgThroughputRps?: number;
  peakThroughputRps?: number;

  // Komponent (Issue #68)
  componentType?: string;
  vendorOrSource?: string;
  endOfLifeDate?: string;
  techRadarStatus?: string;
  licenseType?: string;
  hasKnownVulnerabilities?: boolean;
  cveSeverityMax?: string;
  purl?: string;
  hostingEnvironment?: string;

  // Produkt & Leverantör (Issue #69)
  vendorId?: string;
  slaAvailability?: string;
  contractUrl?: string;
  externalContractRef?: string;
  productCategory?: string;
  licenseModel?: string;
  supportTier?: string;
  orgNumber?: string;
  countryOfOrigin?: string;
  supplierRiskLevel?: string;
  dpaSigned?: boolean;
  nis2Audited?: boolean;

  // Förmåga (Issue #71)
  level?: number;             // 1, 2, 3
  parentId?: string;
  domainCategory?: string;
  strategicType?: string;
  maturityNow?: number;
  maturityTarget?: number;
  businessOwnerPersonId?: string;

  // Verksamhetsprodukt (Issue #72)
  customerSegment?: string;
  lifecycleStage?: string;
  revenueImpactPerHourSek?: number;
  productManagerPersonId?: string;
}

export interface EAEdge {
  id: string;
  sourceId: string;
  targetId: string;
  type: string;
  coupling?: number;
  kontrakt?: string;
  drag?: string;
}

const generateDecoupledLandscape = () => {
  const seedNodes: EANode[] = [];
  const seedEdges: EAEdge[] = [];

  // 1. Teams (Issue #61, #65)
  const teams = [
    { id: "team-0", name: "Team Customer Portal", type: "Stream-aligned" as const, slack: "#team-portal", cc: "CC-1010", dept: "Digital Kundupplevelse" },
    { id: "team-1", name: "Team Billing Hub", type: "Stream-aligned" as const, slack: "#team-billing", cc: "CC-1020", dept: "Finans & Betalning" },
    { id: "team-2", name: "Team Logistics Core", type: "Stream-aligned" as const, slack: "#team-logistics", cc: "CC-1030", dept: "Supply Chain" },
    { id: "team-3", name: "Team Finance Ledger", type: "Complicated-subsystem" as const, slack: "#team-ledger", cc: "CC-1040", dept: "Koncernekonomi" },
    { id: "team-4", name: "Team HR Master", type: "Stream-aligned" as const, slack: "#team-hr", cc: "CC-1050", dept: "People & Culture" },
    { id: "team-5", name: "Team Security & SecOps", type: "Enabling" as const, slack: "#team-secops", cc: "CC-1060", dept: "CISO Office" },
    { id: "team-6", name: "Team Cloud Platform", type: "Platform" as const, slack: "#team-cloud-platform", cc: "CC-1070", dept: "Infrastruktur & Drift" }
  ];
  teams.forEach(t => {
    seedNodes.push({
      id: t.id,
      type: "Team",
      name: t.name,
      description: `Agilt team (${t.type}) för ${t.name.toLowerCase()} domänen.`,
      teamType: t.type,
      slackChannel: t.slack,
      wikiUrl: `https://wiki.internal.org/teams/${t.id}`,
      costCenter: t.cc,
      department: t.dept,
      deliveryModel: "Inhouse",
      leadPersonId: "person-1",
      externalIds: { jiraTeam: `JIRA-${t.id.toUpperCase()}`, targetProcess: `TP-${t.id}` }
    });
  });

  // 2. Vendors (Issue #69)
  const vendors = [
    { id: "vendor-0", name: "SAP Svenska AB", country: "Tyskland", org: "556000-0001", risk: "Low" },
    { id: "vendor-1", name: "Microsoft Corporation", country: "USA", org: "US-91-1144442", risk: "Low" },
    { id: "vendor-2", name: "Salesforce Inc", country: "USA", org: "US-94-3320693", risk: "Medium" },
    { id: "vendor-3", name: "Okta Inc", country: "USA", org: "US-26-4179438", risk: "Low" },
    { id: "vendor-4", name: "Logistics Partners Nordic AB", country: "Sverige", org: "556789-1234", risk: "Medium" },
    { id: "vendor-5", name: "Amazon Web Services EMEA", country: "Irland", org: "IE-9672880W", risk: "Low" }
  ];
  vendors.forEach(v => {
    seedNodes.push({
      id: v.id,
      type: "Leverantor",
      name: v.name,
      description: `Strategisk IT- och molnleverantör: ${v.name}.`,
      contractUrl: `https://procurement.internal.org/vendors/${v.id}`,
      externalContractRef: `DEAL-${v.id.toUpperCase()}`,
      countryOfOrigin: v.country,
      orgNumber: v.org,
      supplierRiskLevel: v.risk,
      dpaSigned: true,
      nis2Audited: true
    });
  });

  // 3. Förmågor (Issue #71)
  const formagor = [
    // L1
    { id: "cap-0", name: "Kundrelationer & Försäljning", level: 1, type: "Core_Operational" },
    { id: "cap-1", name: "Fakturering & Transaktion", level: 1, type: "Core_Operational" },
    { id: "cap-2", name: "Supply Chain & Logistik", level: 1, type: "Core_Operational" },
    { id: "cap-3", name: "Finansiell Redovisning", level: 1, type: "Core_Operational" },
    { id: "cap-4", name: "Digital Plattform & Identitet", level: 1, type: "Core_Operational" },
    // L2
    { id: "cap-10", name: "Kreditbedömning & Scoring", level: 2, parent: "cap-0", type: "Differentiating", now: 3, tgt: 5 },
    { id: "cap-11", name: "Realtidsbetalningar", level: 2, parent: "cap-1", type: "Differentiating", now: 4, tgt: 5 },
    { id: "cap-12", name: "Automatiserad Fakturering", level: 2, parent: "cap-1", type: "Core_Operational", now: 2, tgt: 4 },
    { id: "cap-13", name: "Identitets- & Åtkomsthantering", level: 2, parent: "cap-4", type: "Core_Operational", now: 4, tgt: 5 }
  ];
  formagor.forEach(f => {
    seedNodes.push({
      id: f.id,
      type: "Formaga",
      name: f.name,
      description: `Arkitektonisk förmåga (Nivå ${f.level}) inom verksamheten.`,
      level: f.level,
      parentId: f.parent,
      strategicType: f.type,
      maturityNow: f.now || 3,
      maturityTarget: f.tgt || 5,
      businessOwnerPersonId: "person-2"
    });
    if (f.parent) {
      seedEdges.push({ id: `edge-${f.id}-child-${f.parent}`, sourceId: f.id, targetId: f.parent, type: "CHILD_OF" });
    }
  });

  // 4. Verksamhetsprodukter (Issue #72)
  const businessProducts = [
    { id: "vp-0", name: "Självbetjäning Kund", crit: "High", seg: "B2C_Consumers", stage: "Mature", revH: 250000, cap: "cap-10" },
    { id: "vp-1", name: "Automatisk Fakturering & Betalning", crit: "Critical", seg: "B2B_Corporate", stage: "Growth", revH: 500000, cap: "cap-11" },
    { id: "vp-2", name: "Lagertransparens & Order", crit: "High", seg: "B2B_Corporate", stage: "Growth", revH: 150000, cap: "cap-2" },
    { id: "vp-3", name: "Finansiell Bokslutskonsolidering", crit: "Critical", seg: "Internal_Employees", stage: "Mature", revH: 300000, cap: "cap-3" },
    { id: "vp-4", name: "Medarbetarresa & Löner", crit: "Medium", seg: "Internal_Employees", stage: "Mature", revH: 80000, cap: "cap-3" },
    { id: "vp-5", name: "Säker Identitetsverifiering", crit: "Critical", seg: "Public_Citizens", stage: "Mature", revH: 400000, cap: "cap-13" },
    { id: "vp-6", name: "Affärsanalys & Prediktion", crit: "Low", seg: "Internal_Employees", stage: "Discovery", revH: 30000, cap: "cap-0" }
  ];
  businessProducts.forEach(bp => {
    seedNodes.push({
      id: bp.id,
      type: "Verksamhetsprodukt",
      name: bp.name,
      description: `Kunderbjudande och värdeström för ${bp.name.toLowerCase()}.`,
      criticality: bp.crit,
      customerSegment: bp.seg,
      lifecycleStage: bp.stage,
      revenueImpactPerHourSek: bp.revH,
      productManagerPersonId: "person-3",
      ownerTeamId: "team-0"
    });
    if (bp.cap) {
      seedEdges.push({ id: `edge-${bp.id}-req-${bp.cap}`, sourceId: bp.id, targetId: bp.cap, type: "REQUIRES" });
    }
  });

  // 5. Komponenter (Issue #68)
  const components = [
    { id: "comp-0", name: "PostgreSQL Aurora Kluster", type: "Database_RDBMS", ver: "16.2", radar: "Adopt", host: "AWS RDS eu-north-1", team: "team-6" },
    { id: "comp-1", name: "Kafka Event Broker", type: "MessageBroker", ver: "3.6.0", radar: "Adopt", host: "Confluent Cloud AWS", team: "team-6" },
    { id: "comp-2", name: "Corporate Auth SDK", type: "SharedLibrary", ver: "2.1.0", radar: "Adopt", host: "GitHub Package Registry", team: "team-5" },
    { id: "comp-3", name: "IBM DB2 Z/OS Mainframe Engine", type: "Database_RDBMS", ver: "12.0", radar: "Hold", host: "OnPrem Hall A", team: "team-3" }
  ];
  components.forEach(c => {
    seedNodes.push({
      id: c.id,
      type: "Komponent",
      name: c.name,
      description: `Återanvändbar infrastruktur/mjukvarukomponent: ${c.name}.`,
      componentType: c.type,
      version: c.ver,
      techRadarStatus: c.radar,
      hostingEnvironment: c.host,
      vendorOrSource: c.name.includes("Corporate") ? "InHouse_Internal" : "OpenSource",
      licenseType: c.name.includes("IBM") ? "Commercial" : "Apache-2.0",
      purl: `pkg:system/${c.id}@${c.ver}`,
      ownerTeamId: c.team,
      operatedByTeamId: "team-6"
    });
    seedEdges.push({ id: `edge-${c.id}-team`, sourceId: c.id, targetId: c.team, type: "OPERATED_BY" });
  });

  // 6. Products (Issue #69)
  const commercialProducts = [
    { id: "prod-0", name: "Salesforce Customer Cloud", vendor: "vendor-2", sla: "99.9%", cat: "SaaS_Application", lic: "Named_User_Seats", cost: 1200000 },
    { id: "prod-1", name: "SAP ERP License Pack", vendor: "vendor-0", sla: "99.95%", cat: "COTS_Software", lic: "Enterprise_Flat", cost: 3500000 },
    { id: "prod-2", name: "Azure Container Suite", vendor: "vendor-1", sla: "99.99%", cat: "Platform_PaaS", lic: "Consumption_Usage", cost: 800000 },
    { id: "prod-3", name: "Okta Identity API Standard", vendor: "vendor-3", sla: "99.99%", cat: "SaaS_Application", lic: "Named_User_Seats", cost: 450000 },
    { id: "prod-4", name: "Microsoft 365 Enterprise", vendor: "vendor-1", sla: "99.5%", cat: "SaaS_Application", lic: "Named_User_Seats", cost: 1800000 }
  ];
  commercialProducts.forEach(cp => {
    seedNodes.push({
      id: cp.id,
      type: "Produkt",
      name: cp.name,
      description: `Kommersiell produktlicens för ${cp.name}.`,
      vendorId: cp.vendor,
      slaAvailability: cp.sla,
      productCategory: cp.cat,
      licenseModel: cp.lic,
      contractUrl: "https://procurement.internal.org/ref",
      externalContractRef: `DEAL-${cp.id.toUpperCase()}`,
      ownerTeamId: "team-1"
    });
    seedEdges.push({ id: `edge-${cp.id}-sup`, sourceId: cp.id, targetId: cp.vendor, type: "SUPPLIED_BY" });
    seedEdges.push({ id: `edge-${cp.id}-team`, sourceId: cp.id, targetId: "team-1", type: "OWNED_BY" });
  });

  // 7. Systems (Issue #64, #65)
  const systems = [
    { id: "sys-0", name: "Mina Sidor Portal", model: "PaaS_Cloud", loc: "AWS eu-north-1", team: "team-0", prod: "prod-2", slo: "99.9%" },
    { id: "sys-1", name: "Kundreskontra System", model: "Hybrid", loc: "AWS + OnPrem", team: "team-1", prod: "prod-1", slo: "99.95%" },
    { id: "sys-2", name: "Utbetalningsmotor Core", model: "PaaS_Cloud", loc: "AWS eu-north-1", team: "team-1", prod: "prod-2", slo: "99.99%" },
    { id: "sys-3", name: "Lönehantering ERP", model: "SaaS", loc: "SAP Cloud Tyskland", team: "team-4", prod: "prod-1", slo: "99.9%" },
    { id: "sys-4", name: "Säkerhetsboxen", model: "PaaS_Cloud", loc: "AWS eu-north-1", team: "team-5", prod: "prod-3", slo: "99.99%" },
    { id: "sys-5", name: "Rapportering BI", model: "SaaS", loc: "Azure Nordirland", team: "team-6", prod: "prod-1", slo: "99.5%" }
  ];
  systems.forEach(sys => {
    seedNodes.push({
      id: sys.id,
      type: "System",
      name: sys.name,
      description: `Logiskt förvaltat system som grupperar ${sys.name.toLowerCase()} applikationer.`,
      state: "AsIs",
      deliveryModel: sys.model,
      hostingLocation: sys.loc,
      targetAvailabilitySlo: sys.slo,
      targetLatencyP99Ms: 400,
      serviceWindow: "24/7",
      operationalStatus: "Active",
      systemOwnerPersonId: "person-1",
      systemManagerPersonId: "person-3",
      ownerTeamId: sys.team,
      operatedByTeamId: "team-6",
      securedByTeamId: "team-5"
    });
    seedEdges.push({ id: `edge-${sys.id}-team`, sourceId: sys.id, targetId: sys.team, type: "OWNED_BY" });
    seedEdges.push({ id: `edge-${sys.id}-ops`, sourceId: sys.id, targetId: "team-6", type: "OPERATED_BY" });
    seedEdges.push({ id: `edge-${sys.id}-sec`, sourceId: sys.id, targetId: "team-5", type: "SECURED_BY" });
    if (sys.prod) {
      seedEdges.push({ id: `edge-${sys.id}-prod`, sourceId: sys.id, targetId: sys.prod, type: "USES_PRODUCT" });
    }
  });

  // 8. Applications (Issue #66)
  const applikationer = [
    { name: "Customer Web Portal", tempo: 1, sys: "sys-0", vp: "vp-0", debt: "Low", crit: "High", team: "team-0", lang: "TypeScript", fw: "React/Next.js", comp: "comp-0" },
    { name: "Mobile Client Frontend", tempo: 1, sys: "sys-0", vp: "vp-0", debt: "Low", crit: "High", team: "team-0", lang: "Kotlin/Swift", fw: "React Native", comp: "comp-0" },
    { name: "Payment Broker Gateway", tempo: 6, sys: "sys-2", vp: "vp-1", debt: "Medium", crit: "Critical", team: "team-1", lang: "Java 21", fw: "Spring Boot 3", comp: "comp-1" },
    { name: "SAP Invoice Scheduler", tempo: 24, sys: "sys-1", vp: "vp-1", debt: "High", crit: "Critical", team: "team-3", lang: "ABAP", fw: "SAP NetWeaver", comp: "comp-1" },
    { name: "Mainframe Billing Engine", tempo: 60, sys: "sys-2", vp: "vp-3", debt: "Critical", crit: "Critical", team: "team-1", lang: "COBOL", fw: "CICS/ZOS", comp: "comp-3" },
    { name: "Logistics API Router", tempo: 12, sys: "sys-2", vp: "vp-2", debt: "Low", crit: "High", team: "team-2", lang: "Go", fw: "Gin", comp: "comp-1" },
    { name: "Okta OAuth Adapter", tempo: 6, sys: "sys-4", vp: "vp-5", debt: "Low", crit: "Critical", team: "team-5", lang: "TypeScript", fw: "Node.js Express", comp: "comp-2" },
    { name: "PowerBI ETL Worker", tempo: 12, sys: "sys-5", vp: "vp-6", debt: "Medium", crit: "Low", team: "team-6", lang: "Python", fw: "Pandas/FastAPI", comp: "comp-0" }
  ];
  applikationer.forEach((app, i) => {
    const appId = `app-${i}`;
    seedNodes.push({
      id: appId,
      type: "Applikation",
      name: app.name,
      description: `Körbar driftsatt container/tjänst för ${app.name.toLowerCase()}.`,
      tempo: app.tempo,
      criticality: app.crit,
      techDebt: app.debt,
      state: "AsIs",
      action: app.debt === "Critical" ? "Eliminate" : "Invest",
      primaryLanguage: app.lang,
      runtimeFramework: app.fw,
      runtimeEnvironment: app.lang === "COBOL" ? "Mainframe Z/OS" : "Kubernetes (EKS)",
      gitRepoUrl: `https://github.com/corp-org/${app.name.toLowerCase().replace(/ /g, "-")}`,
      defaultBranch: "main",
      deploymentFrequency: app.tempo === 1 ? "Weekly" : app.tempo <= 6 ? "Sprint" : "Annual",
      ownerTeamId: app.team,
      operatedByTeamId: "team-6",
      developedByTeamId: app.team
    });
    seedEdges.push({ id: `edge-${appId}-sys`, sourceId: appId, targetId: app.sys, type: "BELONGS_TO" });
    seedEdges.push({ id: `edge-${appId}-vp`, sourceId: appId, targetId: app.vp, type: "REALISES" });
    seedEdges.push({ id: `edge-${appId}-team`, sourceId: appId, targetId: app.team, type: "OWNED_BY" });
    seedEdges.push({ id: `edge-${appId}-ops`, sourceId: appId, targetId: "team-6", type: "OPERATED_BY" });
    if (app.comp) {
      seedEdges.push({ id: `edge-${appId}-comp`, sourceId: appId, targetId: app.comp, type: "DEPENDS_ON" });
    }
  });

  // 9. Services
  const services = [
    { name: "REST customerProfileAPI", app: "app-0" },
    { name: "gRPC processPaymentSync", app: "app-2" },
    { name: "SOAP dispatchInvoice", app: "app-3" },
    { name: "COBOL batchBillingQueue", app: "app-4" }
  ];
  services.forEach((s, i) => {
    const sId = `srv-${i}`;
    seedNodes.push({ id: sId, type: "Service", name: s.name, description: `Exponerad teknisk tjänst: ${s.name}.` });
    seedEdges.push({ id: `edge-srv-app-${i}`, sourceId: sId, targetId: s.app, type: "BELONGS_TO" });
  });

  // 10. Information (Issue #63)
  const informationNodes = [
    { id: "info-0", name: "Customer Profiles", appMaster: "app-0", gdpr: true, art9: false, sec: "Confidential", k: "K3" as const, r: "R3" as const, t: "T3" as const, comp: "comp-0" },
    { id: "info-1", name: "Transaction Vault", appMaster: "app-4", gdpr: true, art9: true, sec: "Restricted", k: "K4" as const, r: "R4" as const, t: "T4" as const, comp: "comp-3" },
    { id: "info-2", name: "Employee Ledger", appMaster: "app-2", gdpr: true, art9: false, sec: "Confidential", k: "K3" as const, r: "R3" as const, t: "T2" as const, comp: "comp-0" },
    { id: "info-3", name: "System Access Audits", appMaster: "app-6", gdpr: false, art9: false, sec: "Internal", k: "K2" as const, r: "R4" as const, t: "T2" as const, comp: "comp-1" }
  ];
  informationNodes.forEach(info => {
    seedNodes.push({
      id: info.id,
      type: "Information",
      name: info.name,
      description: `Auktoritär informationsdomän för ${info.name.toLowerCase()}.`,
      gdpr: info.gdpr,
      article9Sensitive: info.art9,
      security: info.sec,
      confidentiality: info.k,
      integrity: info.r,
      availability: info.t,
      dataResidency: "EU_EEA",
      nis2Scope: true,
      dataOwnerPersonId: "person-2",
      formatType: "Structured",
      retentionRequirement: "7 år (Bokföringslagen)",
      purgingCapability: "Automated",
      encryptionAtRest: true,
      encryptionInTransit: true,
      auditLoggingRequired: true
    });
    seedEdges.push({ id: `edge-${info.id}-master`, sourceId: info.appMaster, targetId: info.id, type: "MASTER_OF" });
    if (info.comp) {
      seedEdges.push({ id: `edge-${info.comp}-persist-${info.id}`, sourceId: info.comp, targetId: info.id, type: "PERSISTS" });
    }
  });

  // 11. People (Issue #62)
  const people = [
    { id: "person-0", name: "Anna Lindqvist", role: "Chief Information Security Officer (CISO)", email: "anna.lindqvist@forefront.se", team: "team-5", gh: "annal-sec" },
    { id: "person-1", name: "Erik Bergström", role: "Lead Enterprise Architect", email: "erik.bergstrom@forefront.se", team: "team-0", gh: "erikb-ea" },
    { id: "person-2", name: "Karin Holmberg", role: "Informationsägare Kund", email: "karin.holmberg@forefront.se", team: "team-0", gh: "karinh-data" },
    { id: "person-3", name: "Mikael Ek", role: "Product Owner Core Ledger", email: "mikael.ek@forefront.se", team: "team-3", gh: "mikaele-po" }
  ];
  people.forEach(p => {
    seedNodes.push({
      id: p.id,
      type: "Person",
      name: p.name,
      description: `${p.role} inom organisationen.`,
      roleTitle: p.role,
      email: p.email,
      employmentType: "Anställd",
      githubUsername: p.gh,
      entraId: `usr-entra-${p.id}`
    });
    seedEdges.push({ id: `edge-${p.id}-team`, sourceId: p.id, targetId: p.team, type: "MEMBER_OF" });
  });

  // 12. Integration Nodes (Issue #67)
  const integrationNodes = [
    { id: "integ-0", name: "Payment Gateway REST API v2", pattern: "Sync_REST_API", protocol: "HTTPS/JSON", app: "app-2", sec: "Restricted", tempo: 6, team: "team-1", k: 0.65, info: "info-1" },
    { id: "integ-1", name: "Billing Events Kafka Topic", pattern: "Async_EventStream", protocol: "Kafka/Avro", app: "app-4", sec: "Confidential", tempo: 24, team: "team-1", k: 0.20, info: "info-1" },
    { id: "integ-2", name: "Customer Sync Webhook", pattern: "Webhook", protocol: "HTTPS", app: "app-0", sec: "Internal", tempo: 1, team: "team-0", k: 0.15, info: "info-0" }
  ];
  integrationNodes.forEach(integ => {
    seedNodes.push({
      id: integ.id,
      type: "Integration",
      name: integ.name,
      description: `Integrationsgränssnitt (${integ.pattern}) med protokoll ${integ.protocol}.`,
      protocol: integ.protocol,
      integrationPattern: integ.pattern,
      integrationType: integ.pattern,
      security: integ.sec,
      tempo: integ.tempo,
      couplingFactor: integ.k,
      networkExposure: "Internal_Private",
      authMethod: "OAuth2_mTLS",
      ownerTeamId: integ.team,
      integratedByTeamId: "team-1"
    });
    seedEdges.push({ id: `edge-${integ.app}-exp-${integ.id}`, sourceId: integ.app, targetId: integ.id, type: "EXPOSED_BY" });
    seedEdges.push({ id: `edge-${integ.id}-team`, sourceId: integ.id, targetId: integ.team, type: "OWNED_BY" });
    if (integ.info) {
      seedEdges.push({ id: `edge-${integ.id}-transp-${integ.info}`, sourceId: integ.id, targetId: integ.info, type: "TRANSPORTS" });
    }
  });

  // 13. Extra Integrates edges for Shearing Seams
  const integrations = [
    { src: "app-0", tgt: "app-2", coupling: 0.65, contract: "REST Call - Direct Coupling (Mina Sidor -> Betalningar)" },
    { src: "app-2", tgt: "app-4", coupling: 0.45, contract: "Direct TCP Socket Connection (Betalningar -> Mainframe)" },
    { src: "app-6", tgt: "app-0", coupling: 0.20, contract: "OAuth2 Token Validation Interface" }
  ];
  integrations.forEach((integ, i) => {
    seedEdges.push({
      id: `edge-integ-${i}`,
      sourceId: integ.src,
      targetId: integ.tgt,
      type: "INTEGRATES",
      coupling: integ.coupling,
      kontrakt: integ.contract
    });
  });

  return { nodes: seedNodes, edges: seedEdges };
};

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
          drag: r.drag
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

async function upsertGraphNode(node: EANode): Promise<EANode> {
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
    title: "Uppdatera SLO-mål för Kundportal",
    agentSource: "Codebase Scanner Agent",
    targetId: "sys-1",
    targetEntity: "Kundportal",
    targetType: "Applikation",
    field: "slaAvailability",
    currentValue: "99.9%",
    proposedValue: "99.95%",
    source: "Terraform / Cloud Run SLA config",
    confidence: 94,
    rationale: "Observerad multi-region failover och redundant Cloud Run-konfiguration stödjer 99.95% tillgänglighet.",
    status: "pending",
    timestamp: new Date(Date.now() - 2 * 3600 * 1000).toISOString()
  },
  {
    id: "prop-2",
    title: "Justera teknisk skuld för Betalningsmotor",
    agentSource: "Repo & Runtime Analyzer",
    targetId: "sys-2",
    targetEntity: "Betalningsmotor",
    targetType: "Applikation",
    field: "techDebt",
    currentValue: "Medium",
    proposedValue: "High",
    source: "Dependency Audit / SBOM",
    confidence: 89,
    rationale: "Flera beroenden närmar sig EOL och synkron koppling mot Gamla Reskontran ökar förändringskostnaden.",
    status: "pending",
    timestamp: new Date(Date.now() - 5 * 3600 * 1000).toISOString()
  },
  {
    id: "prop-3",
    title: "Rekommendera TIME-åtgärd Migrate för Gamla Reskontran",
    agentSource: "AURA Portfolio Agent",
    targetId: "sys-3",
    targetEntity: "Gamla Reskontran",
    targetType: "Applikation",
    field: "action",
    currentValue: "Tolerate",
    proposedValue: "Eliminate",
    source: "Scenario ADR & TCO-kalkyl",
    confidence: 91,
    rationale: "Hög underhållskostnad och 60-månaders releasecykel motiverar avveckling efter CloudPay v2-migrering.",
    status: "accepted",
    timestamp: new Date(Date.now() - 24 * 3600 * 1000).toISOString(),
    reviewedBy: "Chefsarkitekt",
    reviewedAt: new Date(Date.now() - 12 * 3600 * 1000).toISOString()
  }
];

let obsolescenceDb = [
  {
    id: "obs-1",
    name: "Node.js 16 LTS",
    category: "Runtime",
    version: "16.20.2",
    eolDate: "2023-09-11",
    status: "EOL_PASSED",
    affectedSystems: [{ id: "sys-1", name: "Kundportal" }],
    suggestedUpgrade: "Uppgradera till Node.js 22 LTS"
  },
  {
    id: "obs-2",
    name: "PostgreSQL 13",
    category: "Databas",
    version: "13.14",
    eolDate: "2025-11-13",
    status: "EOL_PASSED",
    affectedSystems: [{ id: "sys-2", name: "Betalningsmotor" }, { id: "sys-4", name: "CRM Core" }],
    suggestedUpgrade: "Migrera till PostgreSQL 16 / Cloud SQL"
  },
  {
    id: "obs-3",
    name: "COBOL Batch Runtime",
    category: "Runtime",
    version: "v4.2",
    eolDate: "2026-12-31",
    status: "EOL_APPROACHING",
    affectedSystems: [{ id: "sys-3", name: "Gamla Reskontran" }],
    suggestedUpgrade: "Avveckla via CloudPay v2 / Event-driven reskontra"
  },
  {
    id: "obs-4",
    name: "React 19",
    category: "Ramverk",
    version: "19.3.1",
    eolDate: "2028-12-31",
    status: "SUPPORTED",
    affectedSystems: [{ id: "sys-1", name: "Kundportal" }],
    suggestedUpgrade: "Löpande patchuppdatering"
  }
];

let replacementsDb = [
  {
    id: "rep-1",
    targetId: "sys-3",
    name: "Gamla Reskontran",
    domain: "Ekonomi & Bokföring",
    currentCost: 1850,
    techDebtYears: 12,
    criticality: "High",
    replacementSystemId: "sys-6",
    replacementSystemName: "CloudPay v2",
    targetCost: 620,
    status: "Beslutad",
    rationale: "Hög TCO och lång releasecykel (60 mån). Konsolidering till CloudPay v2 beräknas spara 1 230 kSEK/år."
  },
  {
    id: "rep-2",
    targetId: "sys-2",
    name: "Betalningsmotor",
    domain: "Ekonomi & Bokföring",
    currentCost: 1420,
    techDebtYears: 7,
    criticality: "Critical",
    replacementSystemId: "sys-6",
    replacementSystemName: "CloudPay v2",
    targetCost: 790,
    status: "Analyseras",
    rationale: "Synkrona skjuvsömmar mot Kundportal kan elimineras genom uppdelning och event-driven betalningshubb."
  },
  {
    id: "rep-3",
    targetId: "sys-4",
    name: "CRM Core",
    domain: "Kund & Marknad",
    currentCost: 980,
    techDebtYears: 4,
    criticality: "Medium",
    replacementSystemId: "sys-1",
    replacementSystemName: "Kundportal",
    targetCost: 650,
    status: "Analyseras",
    rationale: "Dubbellagring av kundprofiler medför integrationskostnad."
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
    targetType: targetNode?.type || "System",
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

    const svg = generateCanvasSvg(page.nodes || [], page.edges || [], page.name || "Whiteboard");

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
        await db.collection("boards").doc(boardId).set(savePayload, { merge: true });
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
