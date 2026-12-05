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
import { handleMcpJsonRpc, MCP_TOOLS } from "./mcp/mcpServer";
import { SpecBuilder } from "./mcp/specBuilder";
import { workflowSpecs } from "./workflows";

const { setupWSConnection } = require("y-websocket/bin/utils");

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

// Seed EA Studio Manual workflows
(async () => {
  for (const spec of workflowSpecs) {
    try {
      await SpecBuilder.applySpec(spec, boardsDb, db);
    } catch (err) {
      console.error("Failed to seed workflow spec:", spec.page.name, err);
    }
  }
  console.log(`Seeded ${workflowSpecs.length} workflow pages successfully.`);
})();

// Active Sessions Map (keeps track of who is logged in and their profile details)
interface UserSession {
  name: string;
  email: string;
  picture?: string;
}

const ACTIVE_SESSIONS = new Map<string, UserSession>();

const APP_SHARED_PASSWORD = process.env.APP_SHARED_PASSWORD || "labb-ea-2026";
const ALLOWED_DOMAINS = (process.env.ALLOWED_DOMAINS || "forefront.se").split(",").map(d => d.trim().toLowerCase());

// Pre-seed the team-password token session so standard logins work
const expectedPasswordToken = crypto.createHash("sha256").update(APP_SHARED_PASSWORD).digest("hex");
ACTIVE_SESSIONS.set(expectedPasswordToken, { name: "Team Medlem", email: "labb@forefront.se" });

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

    // Generate a secure session token for this specific user
    const sessionToken = crypto.randomUUID();
    const userSession: UserSession = {
      name: payload.name || "Namnlös användare",
      email: email,
      picture: payload.picture
    };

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
  // Allow healthcheck, logins, config, mcp and static frontend assets freely
  if (
    req.path === "/healthz" ||
    req.path === "/api/auth/login" ||
    req.path === "/api/auth/google" ||
    req.path === "/api/config" ||
    req.path.startsWith("/api/mcp") ||
    !req.path.startsWith("/api/")
  ) {
    return next();
  }
  
  const authHeader = req.headers.authorization;
  const token = authHeader && authHeader.split(" ")[1];
  
  if (token && ACTIVE_SESSIONS.has(token)) {
    // Inject user details into request context
    (req as any).user = ACTIVE_SESSIONS.get(token);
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

// Initialize Neo4j Driver (Primary Graph Database)
const neo4jUri = process.env.NEO4J_URI || "bolt://localhost:7687";
const neo4jUser = process.env.NEO4J_USER || "neo4j";
const neo4jPassword = process.env.NEO4J_PASSWORD || "password";

let driver: any;
try {
  driver = neo4j.driver(neo4jUri, neo4j.auth.basic(neo4jUser, neo4jPassword));
} catch (err) {
  console.log("Could not initialize Neo4j driver, running in hybrid/mock fallback mode.");
}

// Healthcheck Route
app.get("/healthz", async (req, res) => {
  try {
    if (driver) {
      const session = driver.session();
      await session.run("RETURN 1");
      await session.close();
      res.status(200).json({ status: "OK", database: "Connected to Graph DB" });
    } else {
      res.status(200).json({ status: "OK", database: "Mock Fallback (Offline)" });
    }
  } catch (error: any) {
    res.status(500).json({ status: "Error", message: error.message });
  }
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
    // Split the target node (e.g. split Betalningsmotor)
    // Remove old seam, insert split nodes
    if (tgt.name === "Betalningsmotor") {
      // Create new split noder in our systems
      const splitNode1 = { id: "sys-2a", name: "Betalningsdialog (Snabb)", tempo: 1, tempoBehov: 1, criticality: "High", security: "Internal" };
      const splitNode2 = { id: "sys-2b", name: "Betalningskärna (Långsam)", tempo: 60, tempoBehov: 60, criticality: "Critical", security: "Restricted" };
      
      mockSystems = mockSystems.filter(s => s.id !== "sys-2");
      mockSystems.push(splitNode1, splitNode2);
      
      // Replace old seam with two new seams
      mockSeams = mockSeams.filter(s => s.id !== "seam-1" && s.id !== "seam-2");
      
      // Seam A: Kundportal (1) -> Betalningsdialog (1) [Delta = 0, no shear]
      mockSeams.push({
        id: "seam-1a",
        sourceId: "sys-1",
        targetId: "sys-2a",
        coupling: 0.50,
        drag: "Klyvd",
        kontrakt: "Direct UI Integration"
      });
      // Seam B: Betalningsdialog (1) -> Betalningskärna (60) [Isolated internal seam]
      mockSeams.push({
        id: "seam-1b",
        sourceId: "sys-2a",
        targetId: "sys-2b",
        coupling: 0.10, // isolated out-of-box
        drag: "Klyvd",
        kontrakt: "Out-of-Process API Contract"
      });
    }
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

interface EANode {
  id: string;
  type: string;
  name: string;
  description: string;
  tempo?: number;
  criticality?: string;
  techDebt?: string;
  state?: string;
  action?: string;
  security?: string;
  ownerTeamId?: string;
  vendorId?: string;
  gdpr?: boolean;
  slaAvailability?: string;
  contractUrl?: string;
  email?: string;
  roleTitle?: string;
  protocol?: string;
  integrationType?: string;
}

interface EAEdge {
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

  // Teams
  const teams = ["Team Customer Portal", "Team Billing Hub", "Team Logistics Core", "Team Finance Ledger", "Team HR Master", "Team Security", "Team BI Analytics"];
  teams.forEach((t, i) => {
    seedNodes.push({ id: `team-${i}`, type: "Team", name: t, description: `Ansvarigt team för ${t.toLowerCase()} domänen.` });
  });

  // Vendors
  const vendors = ["SAP AG", "Microsoft Corp", "Salesforce Inc", "Okta Inc", "Logistics Partners AB", "AWS Europe"];
  vendors.forEach((v, i) => {
    seedNodes.push({ id: `vendor-${i}`, type: "Leverantor", name: v, description: `Strategisk IT-leverantör för ${v}.`, contractUrl: "https://contracts.internal.org/ref" });
  });

  // Business Products
  const businessProducts = [
    { name: "Kundresekonsolidering", crit: "High" },
    { name: "Automatisk Fakturering", crit: "Critical" },
    { name: "Lagertransparens", crit: "High" },
    { name: "Finansiell Bokslutskonsolidering", crit: "Critical" },
    { name: "Medarbetarresa & Löner", crit: "Medium" },
    { name: "Säker Identitetsverifiering", crit: "Critical" },
    { name: "Affärsanalys & Prediktion", crit: "Low" }
  ];
  businessProducts.forEach((bp, i) => {
    seedNodes.push({
      id: `vp-${i}`,
      type: "Verksamhetsprodukt",
      name: bp.name,
      description: `Verksamhetsprodukt som stödjer ${bp.name.toLowerCase()} förmågan.`,
      criticality: bp.crit
    });
  });

  // Products
  const commercialProducts = [
    { name: "Salesforce Customer Cloud", vendor: "vendor-2", sla: "99.9%" },
    { name: "SAP ERP License Pack", vendor: "vendor-0", sla: "99.95%" },
    { name: "Azure Container Suite", vendor: "vendor-1", sla: "99.99%" },
    { name: "Okta Identity API Standard", vendor: "vendor-3", sla: "99.99%" },
    { name: "Microsoft 365 Enterprise", vendor: "vendor-1", sla: "99.5%" }
  ];
  commercialProducts.forEach((cp, i) => {
    seedNodes.push({
      id: `prod-${i}`,
      type: "Produkt",
      name: cp.name,
      description: `Kommersiell produktlicens för ${cp.name}.`,
      vendorId: cp.vendor,
      slaAvailability: cp.sla,
      contractUrl: "https://procurement.internal.org/ref"
    });
    seedEdges.push({ id: `edge-prod-sup-${i}`, sourceId: `prod-${i}`, targetId: cp.vendor, type: "SUPPLIED_BY" });
  });

  // Systems
  const systems = ["Mina Sidor Portal", "Kundreskontra System", "Utbetalningsmotor Core", "Lönehantering ERP", "Säkerhetsboxen", "Rapportering BI"];
  systems.forEach((sys, i) => {
    seedNodes.push({
      id: `sys-${i}`,
      type: "System",
      name: sys,
      description: `Logiskt förvaltat system som grupperar ${sys.toLowerCase()} applikationer.`,
      state: "AsIs",
      ownerTeamId: `team-${i % teams.length}`
    });
    seedEdges.push({ id: `edge-sys-team-${i}`, sourceId: `sys-${i}`, targetId: `team-${i % teams.length}`, type: "OWNED_BY" });
  });

  // Applications
  const applikationer = [
    { name: "Customer Web Portal", tempo: 1, sys: "sys-0", vp: "vp-0", debt: "Low", crit: "High" },
    { name: "Mobile Client Frontend", tempo: 1, sys: "sys-0", vp: "vp-0", debt: "Low", crit: "High" },
    { name: "Payment Broker Gateway", tempo: 6, sys: "sys-2", vp: "vp-1", debt: "Medium", crit: "Critical" },
    { name: "SAP Invoice Scheduler", tempo: 24, sys: "sys-1", vp: "vp-1", debt: "High", crit: "Critical" },
    { name: "Mainframe Billing Engine", tempo: 60, sys: "sys-2", vp: "vp-3", debt: "Critical", crit: "Critical" },
    { name: "Logistics API Router", tempo: 12, sys: "sys-2", vp: "vp-2", debt: "Low", crit: "High" },
    { name: "Okta OAuth Adapter", tempo: 6, sys: "sys-4", vp: "vp-5", debt: "Low", crit: "Critical" },
    { name: "PowerBI ETL Worker", tempo: 12, sys: "sys-5", vp: "vp-6", debt: "Medium", crit: "Low" }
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
      action: app.debt === "Critical" ? "Eliminate" : "Invest"
    });
    seedEdges.push({ id: `edge-app-sys-${i}`, sourceId: appId, targetId: app.sys, type: "BELONGS_TO" });
    seedEdges.push({ id: `edge-app-vp-${i}`, sourceId: appId, targetId: app.vp, type: "REALISES" });
  });

  // Services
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

  // Information
  const informationNodes = [
    { name: "Customer Profiles", appMaster: "app-0", gdpr: true, sec: "Confidential" },
    { name: "Transaction Vault", appMaster: "app-4", gdpr: true, sec: "Restricted" },
    { name: "Employee Ledger", appMaster: "app-2", gdpr: true, sec: "Confidential" },
    { name: "System Access Audits", appMaster: "app-6", gdpr: false, sec: "Internal" }
  ];
  informationNodes.forEach((info, i) => {
    const infoId = `info-${i}`;
    seedNodes.push({
      id: infoId,
      type: "Information",
      name: info.name,
      description: `Logiskt informationslandskap för ${info.name.toLowerCase()}.`,
      gdpr: info.gdpr,
      security: info.sec
    });
    seedEdges.push({ id: `edge-info-app-${i}`, sourceId: infoId, targetId: info.appMaster, type: "MASTERED_BY" });
  });

  // People (Key Stakeholders / Owners)
  const people = [
    { name: "Anna Lindqvist", role: "Chief Information Security Officer (CISO)", email: "anna.lindqvist@forefront.se", team: "team-5" },
    { name: "Erik Bergström", role: "Lead Enterprise Architect", email: "erik.bergstrom@forefront.se", team: "team-0" },
    { name: "Karin Holmberg", role: "Informationsägare Kund", email: "karin.holmberg@forefront.se", team: "team-0" },
    { name: "Mikael Ek", role: "Product Owner Core Ledger", email: "mikael.ek@forefront.se", team: "team-3" }
  ];
  people.forEach((p, i) => {
    const pId = `person-${i}`;
    seedNodes.push({
      id: pId,
      type: "Person",
      name: p.name,
      description: `${p.role} inom organisationen.`,
      roleTitle: p.role,
      email: p.email
    });
    seedEdges.push({ id: `edge-pers-team-${i}`, sourceId: pId, targetId: p.team, type: "MEMBER_OF" });
  });

  // Integration Nodes (First-class architectural integrations: APIs, Brokers, Pipelines)
  const integrationNodes = [
    { name: "Payment Gateway REST API v2", type: "REST API", protocol: "HTTPS/JSON", app: "app-2", sec: "Restricted", tempo: 6 },
    { name: "Billing Events Kafka Topic", type: "Event Stream", protocol: "Kafka/Avro", app: "app-4", sec: "Confidential", tempo: 24 },
    { name: "Customer Sync Webhook", type: "Webhook", protocol: "HTTPS", app: "app-0", sec: "Internal", tempo: 1 }
  ];
  integrationNodes.forEach((integ, i) => {
    const integId = `integ-${i}`;
    seedNodes.push({
      id: integId,
      type: "Integration",
      name: integ.name,
      description: `Integrationsgränssnitt (${integ.type}) med protokoll ${integ.protocol}.`,
      protocol: integ.protocol,
      integrationType: integ.type,
      security: integ.sec,
      tempo: integ.tempo
    });
    seedEdges.push({ id: `edge-integ-app-exp-${i}`, sourceId: integId, targetId: integ.app, type: "EXPOSED_BY" });
  });

  // Extra Integrates edges to showcase seams and shearing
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
        
        console.log(`[POST /api/graph/nodes] Merged node in Neo4j: ${node.id}`);
        return res.json(node);
      } finally {
        await session.close();
      }
    }

    const idx = graphNodesDb.findIndex(n => n.id === node.id);
    if (idx !== -1) {
      graphNodesDb[idx] = node;
    } else {
      graphNodesDb.push(node);
    }
    res.json(node);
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

        // Använd transaktioner för att snabba upp bulk-importen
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

        // Cypher to find connected nodes and edges up to 3 hops
        const pathResult = await session.run(`
          MATCH (start {id: $nodeId})
          MATCH path = (start)-[r*1..3]-(affected)
          RETURN affected {.*, id: affected.id, type: labels(affected)[0]} AS node, 
                 r AS relationships,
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
            const edgeId = rel.properties.id || `edge-${rel.elementId}`;
            affectedEdgesMap.set(edgeId, {
              id: edgeId,
              sourceId: rel.startNodeElementId || rel.start,
              targetId: rel.endNodeElementId || rel.end,
              type: rel.type,
              coupling: rel.properties.coupling,
              kontrakt: rel.properties.kontrakt
            });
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
  const { message, query } = req.body;
  console.log(`[POST /api/copilot/chat] Request received. Message: "${message}"`);
  
  try {
    const projectId = process.env.GOOGLE_CLOUD_PROJECT || "joakim-hansson-lab";
    const region = process.env.GCP_REGION || "europe-west1";

    // Collect context from graph database (Neo4j or mock fallback!)
    const currentNodes = graphNodesDb;
    const currentEdges = graphEdgesDb;
    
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

    // To allow local development fallback, if GOOGLE_APPLICATION_CREDENTIALS or GOOGLE_CLOUD_PROJECT or NODE_ENV === production is true, we try to run via Vertex AI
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

        const promptText = `${systemInstructions}\n\nAnvändarens fråga: "${message}"\nSvara nu:`;
        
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

    // In-Memory fallback AI response generator (extremely realistic, custom Swedish architect analyzer)
    console.log("[COPILOT] Using local fallback architect analyzer...");
    let responseText = "";
    const lower = message.toLowerCase();

    if (lower.includes("skjuv") || lower.includes("shear") || lower.includes("söm")) {
      responseText = "AURA: Jag ser att du letar efter kritiska skjuvsömmar i landskapet. Baserat på grafens tidsfaktorer har vi en klyfta mellan Mina Sidor Portal (tempo 1) och Kundreskontra System (tempo 60). Detta skapar en spridningsrisk. Rekommendationen är att klyva eller frikoppla dessa via ett Out-of-Process API-kontrakt för att undvika spridningsrisk och minska den tekniska skulden.";
    } else if (lower.includes("blast") || lower.includes("konsekvens") || lower.includes("radie")) {
      responseText = "AURA: Enligt mina graf-analyser har 'Mainframe Billing Engine' det absolut högsta Blast Indexet i hela organisationen på grund av dess många POINT-TO-POINT-integrationer. Om vi förändrar eller avvecklar denna, slår effekten direkt downstream mot 'Payment Broker Gateway' och 'Automatisk Fakturering'. Förändringen bör därför koordineras med Team Billing Hub.";
    } else if (lower.includes("gdpr") || lower.includes("personuppgift")) {
      const gdprCount = currentNodes.filter(n => (n as any).gdpr).length;
      responseText = `AURA: Det finns för närvarande ${gdprCount} informationsnoder i grafen som bär personuppgifter (GDPR-klassade). De mest kritiska är 'Customer Profiles' och 'Transaction Vault'. Säkerhetsavdelningen har satt restriktioner för Okta-integrationer, och rekommendationen är att Okta OAuth Adapter granskas innan 2027.`;
    } else {
      responseText = `AURA: Det är ett komplext systemlandskap med totalt ${currentNodes.length} arkitekturtillgångar och ${currentEdges.length} relationer. Jag rekommenderar att titta på vår pågående "Betalningskonsolidering"-utredning där vi utvärderar att ersätta Betalningsmotorn med en molnbaserad mikrotjänst (CloudPay v2). Det beslutet skulle sänka den genomsnittliga tekniska skulden med 20% och stabilisera integrationerna väsentligt.`;
    }

    res.json({ response: responseText });
  } catch (err: any) {
    console.error("[POST /api/copilot/chat] Error:", err);
    res.status(500).json({ error: err.message });
  }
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
    const response = await handleMcpJsonRpc(req.body, { boardsDb, db });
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

// 3. Handle HTTP Connection Upgrade to WebSockets
server.on("upgrade", (request, socket, head) => {
  const pathname = new URL(request.url || "", `http://${request.headers.host}`).pathname;
  
  if (pathname.startsWith("/ws/")) {
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit("connection", ws, request);
    });
  } else {
    socket.destroy();
  }
});
