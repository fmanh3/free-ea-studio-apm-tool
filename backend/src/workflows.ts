import { CanvasSpec } from "./mcp/specBuilder";

export const workflowSpecs: CanvasSpec[] = [
  // FLIK 1: Informationsmodell (Metamodell) - Speglar exakt vår free_apm_app datamodell
  {
    boardId: "board-ea-workflows",
    board: "EA Studio & APM Lens - Arbetsflöden och Metamodell",
    folderId: "fold-ea-manual",
    page: {
      id: "wf-page-1",
      name: "1. Informationsmodell (metamodell)",
      description: "Fullständig metamodell som visar APM-Lens som master till vänster och EA Studio som ritmiljö till höger, med exakta kardinaliteter och kriterier.",
      architectureState: "target",
      reviewStatus: "draft"
    },
    groups: [
      // APM-Lens: Fyra strukturerade horisontella zoner
      { name: "1. Verksamhet, Organisation & Förmåga (Strategy & Business)", x: 40, y: 40, width: 1740, height: 190, tint: "blue" },
      { name: "2. Applikationsportfölj & Integration (APM Core)", x: 40, y: 250, width: 1740, height: 300, tint: "blue" },
      { name: "3. Data & Informationsarkitektur (Information Layer)", x: 40, y: 570, width: 1740, height: 180, tint: "blue" },
      { name: "4. Livscykel, Omställning & Beslut (TIME Governance)", x: 40, y: 770, width: 1740, height: 180, tint: "blue" },
      // EA-Studio: Ritmiljö
      { name: "EA-Studio: Ritmiljö & Canvas-hierarki", x: 1810, y: 40, width: 550, height: 910, tint: "purple" }
    ],
    nodes: [
      // ==================== ZON 1: VERKSAMHET & ORGANISATION (y: 95) ====================
      { key: "person", kind: "person", name: "Person / Roll", x: 80, y: 95, width: 200, height: 80, description: "CISO, Informationsägare, Systemägare, PO" },
      { key: "team", kind: "team", name: "Team (Topologi)", x: 440, y: 95, width: 200, height: 80, description: "Stream-aligned, platform, enabling eller com-sub med kontakt och multi-roller" },
      { key: "vp", kind: "capability", name: "Verksamhetsprodukt", x: 800, y: 95, width: 220, height: 80, description: "Slutkundsprodukt med kundsegment, livscykel och intäktspåverkan/h" },
      { key: "cap", kind: "capability", name: "Förmåga (L1-L3)", x: 1180, y: 95, width: 200, height: 80, description: "Affärs- eller plattformsförmåga med mognad (nu/mål) och strategisk typ" },
      { key: "process", kind: "process", name: "Process", x: 1540, y: 95, width: 200, height: 80, description: "Operativt arbetsflöde som realiserar förmågor" },

      // ==================== ZON 2: APPLIKATIONSPORTFÖLJ & INTEGRATION (y: 330-335) ====================
      { key: "product", kind: "resource", name: "Produkt / Licens", x: 80, y: 285, width: 200, height: 70, description: "Kommersiell SW/SaaS med EOL, supportmodell och geopolitisk risk" },
      { key: "vendor", kind: "actor", name: "Leverantör", x: 80, y: 395, width: 200, height: 70, description: "SaaS/moln-partner, leverantörskedjerisk och certifieringar" },
      { key: "sys", kind: "technology", name: "System (TIME & SLO)", x: 440, y: 335, width: 200, height: 80, description: "Logisk förvaltningsenhet, ontologi, hosting och SLO-krav" },
      { key: "app", kind: "application", name: "Applikation", x: 800, y: 330, width: 220, height: 85, description: "Körbar artefakt med repo, stack, deploy-tempo (\u03C4) och teknisk skuld", color: "true" },
      { key: "integration", kind: "integration", name: "Integration (API / Kö)", x: 1180, y: 330, width: 200, height: 85, description: "Kopplingsgrad K, protokoll, mönster, nätverksexponering och data" },
      { key: "comp", kind: "component", name: "Komponent", x: 1540, y: 335, width: 200, height: 80, description: "Databas, middleware, modul, teknikradar och SBOM" },

      // ==================== ZON 3: DATA & INFORMATION (y: 615) ====================
      { key: "info", kind: "information", name: "Informationsobjekt", x: 800, y: 615, width: 300, height: 80, description: "Dataentitet (Kund, Order) med K-R-T (C-I-A), GDPR Art 9, NIS2, Lagringstid & SoR" },

      // ==================== ZON 4: OMSTÄLLNING & BESLUT (y: 815) ====================
      { key: "scenario", kind: "process", name: "Scenario (Make/Buy / TIME)", x: 440, y: 815, width: 220, height: 80, description: "Hypotestestning, utvärdering av alternativ (bygga vs SaaS) och TCO" },
      { key: "decision", kind: "decision", name: "Beslut (ADR / Mål)", x: 800, y: 815, width: 220, height: 80, description: "Arkitekturbeslut med vald option, konsekvensanalys och datum" },

      // ==================== EA-STUDIO: RITMILJÖ (x: 1810–2360) ====================
      { key: "ea_workspace", kind: "technology", name: "Workspace", x: 1840, y: 95, width: 190, height: 75, description: "Övergripande arkitekturmiljö" },
      { key: "ea_folder", kind: "technology", name: "Mapp (Domän)", x: 2130, y: 95, width: 190, height: 75, description: "Nästlad domänhierarki" },
      { key: "ea_board", kind: "technology", name: "Rittavla (Board)", x: 2130, y: 260, width: 190, height: 75, description: "Whiteboard för projekt/workshop" },
      { key: "ea_page", kind: "technology", name: "Flik (Canvas)", x: 2130, y: 425, width: 190, height: 75, description: "Current, Transition, Target" },
      { key: "ea_apmref", kind: "apmRef", name: "APM-referens", x: 1840, y: 335, width: 200, height: 80, description: "Levande spegling av masterobjekt", apm: "sys-2" },
      { key: "ea_node", kind: "actor", name: "Förekomst (Nod)", x: 2130, y: 590, width: 190, height: 75, description: "Ritat element på canvasen" },
      { key: "ea_edge", kind: "process", name: "Relation (Edge)", x: 2130, y: 755, width: 190, height: 75, description: "Semantisk pil med riktning och koppling" }
    ],
    edges: [
      // 1. Organisation & Styrning (Horisontellt Zon 1)
      { from: "person", to: "team", kind: "assignedTo", label: "medlem i (M:N)", routing: "straight", anchors: ["right", "left"] },
      { from: "team", to: "vp", kind: "serves", label: "levererar (1:N)", routing: "straight", anchors: ["right", "left"] },
      { from: "vp", to: "cap", kind: "composition", label: "kräver förmåga (M:N)", routing: "straight", anchors: ["right", "left"] },
      { from: "cap", to: "process", kind: "realizes", label: "realiseras via (1:N)", routing: "straight", anchors: ["right", "left"] },

      // 2. Vertikal koppling Zon 1 -> Zon 2 & Förmågerealisering
      { from: "team", to: "sys", kind: "serves", label: "förvaltar/driftar (1:N)", routing: "straight", anchors: ["bottom", "top"] },
      { from: "sys", to: "cap", kind: "realizes", label: "realiserar förmåga (M:N)", routing: "straight", anchors: ["top", "bottom"] },
      { from: "app", to: "cap", kind: "realizes", label: "stödjer förmåga (M:N)", routing: "straight", anchors: ["top", "bottom"] },

      // 3. Portfölj & Applikation (Horisontellt Zon 2)
      { from: "product", to: "vendor", kind: "serves", label: "levereras av (N:1)", routing: "straight", anchors: ["bottom", "top"] },
      { from: "product", to: "sys", kind: "supports", label: "licens för (M:N)", routing: "straight", anchors: ["right", "left"] },
      { from: "sys", to: "app", kind: "composition", label: "består av (1:N)", routing: "straight", anchors: ["right", "left"] },
      { from: "app", to: "integration", kind: "composition", label: "exponerar (1:N)", routing: "straight", anchors: ["right", "left"] },
      { from: "integration", to: "comp", kind: "composition", label: "använder (1:N)", routing: "straight", anchors: ["right", "left"] },

      // 4. Data & Informationsarkitektur (Vertikalt & Horisontellt Zon 2 -> Zon 3)
      { from: "app", to: "info", kind: "creates", label: "master SoR (1:N)", routing: "straight", anchors: ["bottom", "top"] },
      { from: "integration", to: "info", kind: "serves", label: "transporterar (M:N)", routing: "straight", anchors: ["bottom", "top"] },
      { from: "info", to: "comp", kind: "serves", label: "persisteras i (M:N)", routing: "orthogonal", anchors: ["right", "bottom"] },

      // 5. Livscykel & Beslut (Vertikalt & Horisontellt Zon 2 -> Zon 4)
      { from: "sys", to: "scenario", kind: "serves", label: "omfattas av TIME (1:N)", routing: "straight", anchors: ["bottom", "top"] },
      { from: "scenario", to: "decision", kind: "composition", label: "ankras i beslut (1:N)", routing: "straight", anchors: ["right", "left"] },

      // 6. Bryggan mellan APM-Lens och EA-Studio
      { from: "comp", to: "ea_apmref", kind: "serves", label: "speglas till studio", routing: "straight", anchors: ["right", "left"] },
      { from: "ea_apmref", to: "ea_node", kind: "realizes", label: "knyts till canvas-nod", routing: "orthogonal", anchors: ["bottom", "left"] },

      // 7. EA-Studio Intern hierarki
      { from: "ea_workspace", to: "ea_folder", kind: "composition", label: "innehåller", routing: "straight", anchors: ["right", "left"] },
      { from: "ea_folder", to: "ea_board", kind: "composition", label: "innehåller", routing: "straight", anchors: ["bottom", "top"] },
      { from: "ea_board", to: "ea_page", kind: "composition", label: "innehåller", routing: "straight", anchors: ["bottom", "top"] },
      { from: "ea_page", to: "ea_node", kind: "composition", label: "innehåller", routing: "straight", anchors: ["bottom", "top"] },
      { from: "ea_node", to: "ea_edge", kind: "composition", label: "kopplas via", routing: "straight", anchors: ["bottom", "top"] }
    ],
    notes: [
      {
        x: 80,
        y: 980,
        width: 500,
        height: 170,
        text: "METAMODELL: APM-LENS SOM MASTER\n\n• APM-Lens äger sanningen och master-data för alla arkitekturobjekt.\n• Team: Har direkt förvaltnings- och ägaransvar för portföljobjekt (system, appar, integrationer, licenser).\n• System är logisk förvaltnings- och TIME-vy.\n• Applikation är den körbara enheten (\u03C4 = 1..60, teknisk skuld).",
        color: "blue"
      },
      {
        x: 640,
        y: 980,
        width: 500,
        height: 170,
        text: "DATA & INFORMATIONSMODELL (ZON 3)\n\n• Varje Informationsobjekt (ex Kund, Faktura) har exakt 1 utsedd Master (System of Record).\n• Skyddsklassificering är inbäddad: K-R-T (C-I-A skyddsklass), GDPR Art. 9 känslighet, NIS2-kritikalitet och lagringstid (retention).\n• Transporteras via Integrationer och persisteras i Komponenter (databaser).",
        color: "yellow"
      },
      {
        x: 1200,
        y: 980,
        width: 540,
        height: 170,
        text: "EA-STUDIO: RITMILJÖ & BRYGGA\n\n• Workspace \u2192 Mapp \u2192 Board \u2192 Flik (Canvas) \u2192 Nod \u2192 Relation.\n• APM-referens: En levande spegling av masterobjekt från APM-Lens.\n• Agenter kan läsa grafen och föreslå arkitekturändringar via MCP.",
        color: "pink"
      }
    ]
  },

  // FLIK 2: Initiativ & Förändringsspårning
  {
    boardId: "board-ea-workflows",
    board: "EA Studio & APM Lens - Arbetsflöden och Metamodell",
    folderId: "fold-ea-manual",
    page: {
      id: "wf-page-2",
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
    boardId: "board-ea-workflows",
    board: "EA Studio & APM Lens - Arbetsflöden och Metamodell",
    folderId: "fold-ea-manual",
    page: {
      id: "wf-page-3",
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
    boardId: "board-ea-workflows",
    board: "EA Studio & APM Lens - Arbetsflöden och Metamodell",
    folderId: "fold-ea-manual",
    page: {
      id: "wf-page-4",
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
