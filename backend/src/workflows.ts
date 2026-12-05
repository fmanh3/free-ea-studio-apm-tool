import { CanvasSpec } from "./mcp/specBuilder";

export const workflowSpecs: CanvasSpec[] = [
  // FLIK 1: Entitets- & Metamodell (ER-diagram med kardinalitet)
  {
    board: "EA Studio & APM Lens - Arbetsflöden och Metamodell",
    folderId: "fold-ea-manual",
    page: {
      name: "1. Metamodell & Entitetsrelationer",
      description: "Entitetsdiagram över APM-Lens och EA Studio som visar hur alla objekt förhåller sig till varandra med kardinaliteter.",
      architectureState: "target",
      reviewStatus: "reviewed"
    },
    groups: [
      { name: "1. Organisation & Styrning", x: 40, y: 40, width: 1200, height: 180, tint: "yellow" },
      { name: "2. Strategi & Verksamhet", x: 40, y: 260, width: 1200, height: 180, tint: "purple" },
      { name: "3. Digitalt Stöd (Applikation & Integration)", x: 40, y: 480, width: 1200, height: 220, tint: "blue" },
      { name: "4. Information & Skyddsvärde", x: 40, y: 740, width: 1200, height: 180, tint: "green" }
    ],
    nodes: [
      // Lager 1: Organisation & Styrning
      { key: "person", kind: "person", name: "Person", x: 80, y: 90, width: 220, height: 80, description: "Namngiven individ (t.ex. CISO, Informationsägare)" },
      { key: "team", kind: "team", name: "Team", x: 440, y: 90, width: 220, height: 80, description: "Agilt team / förvaltningsgrupp med systemansvar" },
      { key: "vendor", kind: "vendor", name: "Leverantör", x: 800, y: 90, width: 220, height: 80, description: "Extern organisation eller SaaS-partner" },

      // Lager 2: Strategi & Verksamhet
      { key: "capability", kind: "capability", name: "Förmåga (Capability)", x: 80, y: 310, width: 220, height: 80, description: "Vad verksamheten kan och behöver göra" },
      { key: "vp", kind: "capability", name: "Verksamhetsprodukt", x: 440, y: 310, width: 220, height: 80, description: "Affärslösning som levererar värde och styr portfölj" },
      { key: "process", kind: "process", name: "Process", x: 800, y: 310, width: 220, height: 80, description: "Operativt flöde som läser/skapar information" },

      // Lager 3: Digitalt Stöd (Applikation & Integration)
      { key: "system", kind: "technology", name: "System (Logisk vy)", x: 80, y: 540, width: 220, height: 80, description: "Logisk förvaltningsenhet för TIME & livscykel" },
      { key: "app", kind: "application", name: "Applikation", x: 440, y: 540, width: 220, height: 80, description: "Körbar kod/container med tempo (\u03C4 = 1..60)" },
      { key: "integration", kind: "integration", name: "Integration (API / Kö)", x: 800, y: 540, width: 220, height: 80, description: "Förstaklassens integrationsnod med eget tempo och kontrakt" },
      { key: "product", kind: "resource", name: "Produkt / Licens", x: 1040, y: 540, width: 180, height: 80, description: "Kommersiell programvara med SLA och avtal" },

      // Lager 4: Information & Skyddsvärde
      { key: "information", kind: "information", name: "Informationsobjekt", x: 440, y: 790, width: 260, height: 80, description: "Dataentitet (ex Kund, Faktura) med utsedd Master (SoR)" },
      { key: "dataclass", kind: "information", name: "Dataklassning (C-I-A / GDPR)", x: 800, y: 790, width: 240, height: 80, description: "Skyddsvärde: Konfidentialitet, Riktighet, Tillgänglighet" }
    ],
    edges: [
      // Organisation till Team och System
      { from: "person", to: "team", kind: "assignedTo", label: "1..* : 1..* (Medlem i)", routing: "straight" },
      { from: "team", to: "system", kind: "serves", label: "1 : 1..* (Äger system)", routing: "straight" },
      { from: "team", to: "app", kind: "serves", label: "1 : 1..* (Utvecklar app)", routing: "straight" },
      { from: "system", to: "app", kind: "composition", label: "1 : 1..* (Består av)", routing: "straight" },

      // Leverantör och Produkt
      { from: "vendor", to: "product", kind: "serves", label: "1 : 1..* (Levererar)", routing: "straight" },
      { from: "product", to: "app", kind: "supports", label: "1 : 1..* (Nyttjas av)", routing: "straight" },

      // Verksamhet & Strategi till Applikation
      { from: "capability", to: "vp", kind: "realizes", label: "1 : 1..* (Möjliggör)", routing: "straight" },
      { from: "vp", to: "app", kind: "realizes", label: "1 : 1..* (Realisering)", routing: "straight" },
      { from: "process", to: "app", kind: "supports", label: "M : N (Stöds av)", routing: "straight" },

      // Applikation, Integration och Sömmar
      { from: "app", to: "integration", kind: "composition", label: "1 : 1..* (Exponerar API/Kö)", routing: "straight" },
      { from: "integration", to: "app", kind: "dataFlow", label: "1..* : 1..* (Konsumeras av)", routing: "straight" },

      // Data, Ägarskap och Klassning
      { from: "app", to: "information", kind: "creates", label: "1 : 1..* (Master SoR / Skriver)", routing: "straight" },
      { from: "person", to: "information", kind: "assignedTo", label: "1 : 1..* (Informationsägare)", routing: "orthogonal" },
      { from: "process", to: "information", kind: "accesses", label: "M : N (Läser / Förbrukar)", routing: "straight" },
      { from: "information", to: "dataclass", kind: "association", label: "1..* : 1 (Skyddsvärde C-I-A)", routing: "straight" }
    ],
    notes: [
      { 
        x: 1300, 
        y: 60, 
        width: 360, 
        height: 240, 
        text: "Kardinaliteter & Ägarskap:\n\n• Person \u2192 Team: Flera personer ingår i ett team (M:N).\n• Team \u2192 System/App: Ett team äger och förvaltar 1 till många system och appar.\n• System \u2192 App: Ett logiskt system grupperar 1 till många körbara applikationer.\n• Person \u2192 Info: Varje Informationsobjekt har 1 namngiven informationsägare.", 
        color: "yellow" 
      },
      { 
        x: 1300, 
        y: 350, 
        width: 360, 
        height: 240, 
        text: "Integrationssömmar & Tempo:\n\n• Applikationer kopplas inte godtyckligt punkt-till-punkt!\n• En applikation exponerar en Integration (API eller Händelsebuss) med ett specifikt kontrakt och tempo (\u03C4).\n• Konsumerande appar ansluter till integrationen med buffertar vid tempogap.", 
        color: "blue" 
      },
      { 
        x: 1300, 
        y: 640, 
        width: 360, 
        height: 240, 
        text: "Master Data & Skyddsvärde:\n\n• Informationsobjekt (ex Kund, Faktura, Avtal) är själva affärsentiteten.\n• Exakt 1 Applikation är utsedd Master (System of Record).\n• Dataklassning (C-I-A & GDPR) är skyddsvärdesattribut på objektet som styr kryptering och lagringskrav.", 
        color: "green" 
      }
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
