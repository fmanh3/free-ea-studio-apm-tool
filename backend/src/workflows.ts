import { CanvasSpec } from "./mcp/specBuilder";

export const workflowSpecs: CanvasSpec[] = [
  // FLIK 1: Objektmodeller & Informationsutbyte (Metamodeller & Bro)
  {
    board: "EA Studio & APM Lens - Arbetsflöden och Metamodell",
    folderId: "fold-ea-manual",
    page: {
      name: "1. Objektmodeller & Informationsutbyte",
      description: "Objektmodeller för APM-Lens (Registret) och EA Studio (Ritytan) och hur de utbyter information.",
      architectureState: "target",
      reviewStatus: "draft"
    },
    lanes: [
      { name: "APM-Lens (Registret & Sanningen)", roleKind: "role", x: 40, y: 40, width: 800, height: 800, description: "Den strukturerade kanoniska databasen." },
      { name: "Bro / Informationsutbyte", roleKind: "process", x: 880, y: 40, width: 300, height: 800, description: "Utbyte och jämförelse mellan plattformarna." },
      { name: "EA Studio (Ritytan & Idén)", roleKind: "role", x: 1220, y: 40, width: 900, height: 800, description: "Arkitekturens fria rit- och skissverktyg." }
    ],
    groups: [
      { name: "Organisation & Styrning", x: 80, y: 120, width: 720, height: 160, tint: "yellow" },
      { name: "Förmåge- och Produktlager", x: 80, y: 300, width: 720, height: 160, tint: "purple" },
      { name: "Applikations- & Integrationslager", x: 80, y: 480, width: 720, height: 160, tint: "blue" },
      { name: "Information & Dataklassning", x: 80, y: 660, width: 720, height: 160, tint: "green" },
      { name: "EA Studio: Organisatoriska Roller", x: 1260, y: 120, width: 820, height: 160, tint: "yellow" },
      { name: "EA Studio: Applikationer & Integrationer", x: 1260, y: 300, width: 820, height: 260, tint: "pink" }
    ],
    nodes: [
      // APM-Lens: Organisation
      { key: "apm-team", kind: "actor", name: "Team Customer Portal", x: 120, y: 160, description: "Agilt förvaltningsteam" },
      { key: "apm-person", kind: "role", name: "Anna Lindqvist (CISO)", x: 360, y: 160, description: "Säkerhetsansvarig person" },
      { key: "apm-vendor", kind: "actor", name: "Microsoft Corp (Leverantör)", x: 580, y: 160, description: "SaaS- & Molnpartner" },

      // APM-Lens: Verksamhet & Förmåga
      { key: "apm-vp", kind: "capability", name: "Kundresekonsolidering", x: 120, y: 340, description: "Verksamhetsprodukt" },
      { key: "apm-cap", kind: "capability", name: "Förmåga: Kundservice", x: 380, y: 340, description: "Vad verksamheten gör" },

      // APM-Lens: Applikation & Integration
      { key: "apm-sys", kind: "technology", name: "Kundportal System", x: 120, y: 520, description: "Logisk förvaltningsvy", color: "true" },
      { key: "apm-app", kind: "application", name: "Kundportal Frontend", x: 360, y: 520, description: "Container, Tempo 1m", color: "true" },
      { key: "apm-integ", kind: "interface", name: "Payment Gateway REST API v2", x: 580, y: 520, description: "Integrationsnod, Tempo 6m" },

      // APM-Lens: Informationsobjekt
      { key: "apm-info", kind: "information", name: "Informationsobjekt: Kundprofil", x: 120, y: 700, description: "Data Master: Kundportal" },
      { key: "apm-data", kind: "information", name: "Dataklassning: C3 / GDPR", x: 380, y: 700, description: "Skyddsvärde & regelefterlevnad" },
      
      // Bro / Informationsutbyte
      { key: "bro-sync", kind: "process", name: "Jämför APM (Compare)", x: 920, y: 360, description: "Söker dolda integrationer" },
      { key: "bro-matrix", kind: "process", name: "Spårbarhetsmatris", x: 920, y: 520, description: "Genererar CRUD-tabeller" },

      // EA Studio (Ritytan)
      { key: "ea-team", kind: "team", name: "Team Customer Portal", x: 1300, y: 160, description: "Ägare på ritytan" },
      { key: "ea-person", kind: "person", name: "Karin Holmberg (Ägare)", x: 1540, y: 160, description: "Informationsägare" },
      { key: "ea-vendor", kind: "vendor", name: "Microsoft Corp", x: 1780, y: 160, description: "Leverantör" },
      { key: "ea-app", kind: "application", name: "Kundportal Applikation", x: 1300, y: 340 },
      { key: "ea-integ", kind: "integration", name: "REST API Integration", x: 1540, y: 340, description: "Integrationssöm med kontrakt" },
      { key: "ea-info", kind: "information", name: "Informationsobjekt: Kund", x: 1780, y: 340, description: "Hanterad entitet" },
      { key: "ea-apmref", kind: "apmRef", name: "APM-Referens: Betalningsmotor", apm: "sys-2", x: 1420, y: 460, description: "Länkad från APM!" }
    ],
    edges: [
      { from: "apm-team", to: "apm-sys", kind: "serves", label: "Ansvarar för", routing: "orthogonal" },
      { from: "apm-person", to: "apm-info", kind: "serves", label: "Informationsägare", routing: "orthogonal" },
      { from: "apm-app", to: "apm-integ", kind: "composition", label: "Exponerar", routing: "orthogonal" },
      { from: "apm-info", to: "apm-data", kind: "association", label: "Klassad med", routing: "orthogonal" },
      { from: "apm-app", to: "apm-sys", kind: "composition", routing: "orthogonal" },
      
      { from: "ea-app", to: "ea-integ", kind: "dataFlow", label: "Skickar data", routing: "straight" },
      { from: "ea-integ", to: "ea-apmref", kind: "dependsOn", label: "Anropar API", routing: "straight" },
      { from: "ea-person", to: "ea-info", kind: "serves", label: "Styr access", routing: "straight" },
      { from: "ea-integ", to: "bro-sync", kind: "dataFlow", label: "Validera kontrakt", routing: "straight" }
    ],
    notes: [
      { x: 120, y: 840, width: 260, height: 180, text: "Organisation & Ägarskap\n\nConways lag: System reflekterar organisationens team. I APM-Lens ägs applikationer av Team, medan Informationsobjekt ägs av namngivna Personer.", color: "yellow" },
      { x: 420, y: 840, width: 260, height: 180, text: "Integration som Entitet\n\nIntegrationer är inte bara pilar! De har egna protokoll (REST, Kafka), säkerhetsprofiler och tempo (&tau;). De utgör skjuvsömmar mellan olika system.", color: "blue" },
      { x: 1300, y: 640, width: 260, height: 180, text: "Informationsobjekt vs Klassning\n\nInformationsobjektet (ex Kundprofil) är affärsentiteten. Dataklassning (C3, GDPR) är attribut som styr säkerhet och lagringskrav.", color: "green" },
      { x: 1600, y: 640, width: 260, height: 180, text: "APM Referens vs Fritt Objekt\n\nNär du drar in ett system, team eller integration från APM-söket blir det en 'APM-Referens' (lila kant). Det synkar live från sanningen i registret!", color: "pink" }
    ]
  },

  // FLIK 2: Initiativ & Förändringsspårning
  {
    board: "EA Studio & APM Lens - Arbetsflöden och Metamodell",
    folderId: "fold-ea-manual",
    page: {
      name: "2. Initiativ & Förändringsspårning",
      description: "Arbetsflöde för hur man skapar initiativ (Omställning) och utvärderar scenarios (ADR).",
      architectureState: "transition",
      reviewStatus: "draft"
    },
    lanes: [
      { name: "Behov & TIME-analys", roleKind: "process", x: 40, y: 40, width: 500, height: 700 },
      { name: "Alternativutredning (Scenarios)", roleKind: "process", x: 580, y: 40, width: 700, height: 700 },
      { name: "Beslut & Arkitekturövergång", roleKind: "process", x: 1320, y: 40, width: 500, height: 700 }
    ],
    nodes: [
      { key: "drv", kind: "driver", name: "Modernisering av Reskontra", x: 80, y: 120 },
      { key: "sys-old", kind: "apmRef", name: "Gamla Reskontran", apm: "sys-3", x: 80, y: 260 },
      { key: "time", kind: "decision", name: "TIME-Analys: Eliminate", x: 300, y: 260 },
      
      { key: "scene", kind: "process", name: "Omställning: Ny Reskontra", x: 620, y: 120 },
      { key: "alt1", kind: "application", name: "Alternativ A: Moln-SaaS", x: 620, y: 260, color: "true" },
      { key: "alt2", kind: "application", name: "Alternativ B: Egen mikrotjänst", x: 840, y: 260, color: "true" },
      { key: "matrix", kind: "businessObject", name: "Bedömningsmatris", x: 730, y: 420 },
      
      { key: "adr", kind: "decision", name: "Beslut (ADR): Val av Alt B", x: 1360, y: 260 },
      { key: "sys-new", kind: "application", name: "Target: Ny Reskontra MS", x: 1360, y: 420, color: "true" }
    ],
    edges: [
      { from: "drv", to: "sys-old", kind: "association", routing: "orthogonal" },
      { from: "sys-old", to: "time", kind: "precedes", routing: "straight" },
      { from: "time", to: "scene", kind: "precedes", routing: "orthogonal" },
      { from: "scene", to: "alt1", kind: "composition", routing: "straight" },
      { from: "scene", to: "alt2", kind: "composition", routing: "straight" },
      { from: "alt1", to: "matrix", kind: "serves", routing: "straight" },
      { from: "alt2", to: "matrix", kind: "serves", routing: "straight" },
      { from: "matrix", to: "adr", kind: "precedes", routing: "straight" },
      { from: "adr", to: "sys-new", kind: "realizes", routing: "straight" }
    ],
    notes: [
      { x: 80, y: 400, width: 240, height: 160, text: "TIME-Analys i APM-Lens\n\nTolerate, Invest, Migrate, Eliminate. Gamla Reskontran är satt till Eliminate pga kritisk teknisk skuld.", color: "pink" },
      { x: 1040, y: 260, width: 220, height: 160, text: "Parallella Spår\n\nI EA Studio kan vi utreda flera grenar i trädet samtidigt (Alt A, Alt B) och poängsätta dem i matrisen (Kostnad, GDPR).", color: "blue" },
      { x: 1580, y: 260, width: 220, height: 160, text: "Fastställd Arkitektur\n\nNär beslutet tas sätts flikens status till 'reviewed' (Låst). Detta propagerar Target-noder in till APM-Lens Target Architecture!", color: "green" }
    ]
  },

  // FLIK 3: Informationsarkitektens Flöde
  {
    board: "EA Studio & APM Lens - Arbetsflöden och Metamodell",
    folderId: "fold-ea-manual",
    page: {
      name: "3. Informationsarkitektens flöde (Datakarta)",
      description: "Process för inhämtning, strukturering och ägarskap av informationsmängder.",
      architectureState: "current",
      reviewStatus: "draft"
    },
    lanes: [
      { name: "Informationsarkitekt", roleKind: "role", x: 40, y: 40, width: 1800, height: 200 },
      { name: "Domänansvarig", roleKind: "role", x: 40, y: 260, width: 1800, height: 200 },
      { name: "Informationsägare", roleKind: "role", x: 40, y: 480, width: 1800, height: 200 },
      { name: "System & EA Platform Automatik", roleKind: "service", x: 40, y: 700, width: 1800, height: 200, tint: "blue" }
    ],
    nodes: [
      // Info Arkitekt
      { key: "ia-1", kind: "process", name: "Identifiera behov", x: 80, y: 80 },
      { key: "ia-2", kind: "process", name: "Etablera Begreppsmodell", x: 420, y: 80 },
      { key: "ia-3", kind: "information", name: "Informationsentitet", x: 800, y: 80, color: "true" },
      
      // Domänansvarig
      { key: "do-1", kind: "process", name: "Definiera Bounded Context", x: 420, y: 300 },
      { key: "do-2", kind: "decision", name: "Validera affärstermer", x: 800, y: 300 },

      // Info Ägare
      { key: "io-1", kind: "process", name: "Utse Master-källa (SoR)", x: 800, y: 520 },
      { key: "io-2", kind: "decision", name: "Skyddsvärdesanalys (C-I-A)", x: 1120, y: 520 },

      // System Automatik
      { key: "sys-1", kind: "process", name: "Grafanalys (API / Dataflöden)", x: 1120, y: 740 },
      { key: "sys-2", kind: "businessObject", name: "Auto CRUD-Matris", x: 1440, y: 740 },
      { key: "sys-3", kind: "decision", name: "Varna för regulatoriska brott", x: 1680, y: 740 }
    ],
    edges: [
      { from: "ia-1", to: "ia-2", kind: "precedes" },
      { from: "ia-2", to: "do-1", kind: "supports" },
      { from: "do-1", to: "do-2", kind: "precedes" },
      { from: "do-2", to: "ia-3", kind: "realizes" },
      { from: "ia-3", to: "io-1", kind: "precedes" },
      { from: "io-1", to: "io-2", kind: "precedes" },
      { from: "io-2", to: "sys-1", kind: "dataFlow", routing: "orthogonal" },
      { from: "sys-1", to: "sys-2", kind: "precedes" },
      { from: "sys-1", to: "sys-3", kind: "precedes" }
    ],
    notes: [
      { x: 1040, y: 80, width: 260, height: 160, text: "Data Mastership (SoR)\n\nVarje informationsentitet MÅSTE ha en utsedd Master-källa. System som replikerar information får endast länkstämpeln 'Read'.", color: "pink" },
      { x: 1380, y: 480, width: 260, height: 160, text: "Härledd Säkerhetsklass\n\nOm System A (hemligt, C3) skickar data till System B (öppet, C1) fångar systemets auto-grafanalys upp detta och flaggar en GDPR-risk (Skyddsvärdesläckage).", color: "yellow" }
    ]
  },

  // FLIK 4: Människa & AI-Agent samarbete
  {
    board: "EA Studio & APM Lens - Arbetsflöden och Metamodell",
    folderId: "fold-ea-manual",
    page: {
      name: "4. Människa & AI-Agent Samarbete",
      description: "Hur företagets arkitekter samarbetar med AI-Copilot i realtid över MCP-protokollet.",
      architectureState: "target",
      reviewStatus: "draft"
    },
    lanes: [
      { name: "Mänsklig Lead Architect", roleKind: "actor", x: 40, y: 40, width: 1700, height: 260 },
      { name: "AI-Arkitektagent (MCP / Gemini)", roleKind: "role", x: 40, y: 320, width: 1700, height: 260, tint: "purple" },
      { name: "EA Studio Plattforms-Motor (Yjs / SignalR)", roleKind: "service", x: 40, y: 600, width: 1700, height: 260, tint: "blue" }
    ],
    nodes: [
      // Human
      { key: "h-1", kind: "action", name: "Formulerar arkitekturprompt", x: 80, y: 120 },
      { key: "h-2", kind: "action", name: "Granskar rityta live & justerar", x: 1100, y: 120 },
      { key: "h-3", kind: "decision", name: "Fastställer flik (Reviewed)", x: 1460, y: 120 },

      // AI Agent
      { key: "ai-1", kind: "process", name: "Hämtar Metamodell & Kontext", x: 400, y: 360 },
      { key: "ai-2", kind: "process", name: "Slår upp APM-sanning (find_apm)", x: 640, y: 360 },
      { key: "ai-3", kind: "process", name: "Skapar specifik CanvasSpec", x: 880, y: 360 },
      { key: "ai-4", kind: "process", name: "Kör compare_apm för att validera", x: 1100, y: 360 },

      // Platform
      { key: "sys-mcp", kind: "interface", name: "API: /api/mcp", x: 880, y: 660 },
      { key: "sys-yjs", kind: "technology", name: "Yjs CRDT & Websocket", x: 1100, y: 660, color: "true" },
      { key: "sys-graph", kind: "dataStore", name: "Neo4j / Firestore Sync", x: 1460, y: 660 }
    ],
    edges: [
      { from: "h-1", to: "ai-1", kind: "precedes", routing: "orthogonal" },
      { from: "ai-1", to: "ai-2", kind: "precedes" },
      { from: "ai-2", to: "ai-3", kind: "precedes" },
      { from: "ai-3", to: "sys-mcp", kind: "serves", label: "apply_spec(json)" },
      { from: "sys-mcp", to: "sys-yjs", kind: "dataFlow" },
      { from: "sys-yjs", to: "h-2", kind: "serves", label: "Live Uppdatering" },
      { from: "sys-yjs", to: "ai-4", kind: "dataFlow" },
      { from: "ai-4", to: "h-2", kind: "supports", label: "Påverkan flaggad" },
      { from: "h-2", to: "h-3", kind: "precedes" },
      { from: "h-3", to: "sys-graph", kind: "dataFlow", label: "Persisterar till Master" }
    ],
    notes: [
      { x: 380, y: 80, width: 240, height: 160, text: "Model Context Protocol (MCP)\n\nAgenten kommunicerar via ett standardiserat MCP-gränssnitt som låter den läsa av och rita på tavlan direkt, genom JSON-RPC anrop.", color: "pink" },
      { x: 1300, y: 360, width: 240, height: 160, text: "Ångra (Undo)\n\nOm agentens utkast blir fel, kan agenten eller människan omedelbart anropa `undo` för att rulla tillbaka den specifika ändringen tack vare plattformens change-ID ledger.", color: "green" },
      { x: 740, y: 120, width: 240, height: 160, text: "Realtids-Cursors\n\nTack vare CRDT och Yjs ser människan AI-agentens verk blixtsnabbt byggas upp på skärmen, utan att behöva uppdatera webbläsaren. Magiskt samarbete!", color: "blue" }
    ]
  }
];
