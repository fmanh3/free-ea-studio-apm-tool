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
      // Vänster stor container: APM-Lens Master
      { name: "APM-Lens – master för arkitekturobjekt", x: 40, y: 40, width: 1580, height: 1200, tint: "blue" },
      // Höger container: EA-Studio Ritmiljö
      { name: "EA-Studio – ritmiljö", x: 1700, y: 40, width: 880, height: 1200, tint: "purple" }
    ],
    nodes: [
      // ==================== APM-LENS: MASTER FÖR ARKITEKTUROBJEKT ====================
      // 1. Organisation & Styrning (y: 100)
      { key: "person", kind: "person", name: "Person", x: 80, y: 100, width: 220, height: 75, description: "Individuell rollinnehavare (CISO, Informationsägare, PO)" },
      { key: "team", kind: "team", name: "Team", x: 480, y: 100, width: 220, height: 75, description: "Agilt team / förvaltningsgrupp med systemansvar" },
      { key: "product", kind: "resource", name: "Produkt (kommersiell)", x: 880, y: 100, width: 220, height: 75, description: "Inköpt programvara/licenspaket med SLA och avtals-URL" },
      { key: "vendor", kind: "vendor", name: "Organisation (Leverantör)", x: 1260, y: 100, width: 220, height: 75, description: "SaaS-leverantör, licenspartner eller driftleverantör" },

      // 2. Verksamhet & Förmågor (y: 340) - Notera: x:480 lämnas öppet som ren vertikal korridor för Team -> App!
      { key: "vp", kind: "capability", name: "Produktområde (VP)", x: 80, y: 340, width: 220, height: 75, description: "Verksamhetsprodukt / domän som styr affärsvärde" },
      { key: "cap", kind: "capability", name: "Förmåga (Capability)", x: 880, y: 340, width: 220, height: 75, description: "Vad verksamheten kan och behöver göra" },
      { key: "process", kind: "process", name: "Process", x: 1260, y: 340, width: 220, height: 75, description: "Operativt processflöde som använder och skapar data" },

      // 3. Applikation & Integration (Kärnan, y: 580)
      { key: "sys", kind: "technology", name: "System (Logisk vy)", x: 80, y: 580, width: 220, height: 75, description: "Historisk förvaltningsenhet för TIME-klassning" },
      { key: "app", kind: "application", name: "Applikation", x: 480, y: 575, width: 260, height: 85, description: "Körbar driftsatt container/API (\u03C4 = 1..60, teknisk skuld)", color: "true" },
      { key: "integration", kind: "integration", name: "Integration (API / Kö)", x: 880, y: 575, width: 240, height: 85, description: "Förstaklassens integrationsnod med eget tempo och protokoll" },
      { key: "comp", kind: "component", name: "Komponent", x: 1260, y: 580, width: 220, height: 75, description: "Återanvändbar byggsten, ramverk, runtime (SBOM)" },

      // 4. Information & Dataklassning (y: 820)
      { key: "info", kind: "information", name: "Informationsobjekt", x: 480, y: 820, width: 260, height: 80, description: "Dataentitet (Kund, Faktura). Exakt 1 utsedd Master (SoR)" },
      { key: "dataclass", kind: "information", name: "Informationshantering (S/L/A)", x: 880, y: 820, width: 250, height: 80, description: "Skyddsvärde: Konfidentialitet, Riktighet, Tillgänglighet, GDPR" },

      // 5. Omställning & Beslut (y: 1040)
      { key: "scenario", kind: "process", name: "Omställning (Scenario)", x: 80, y: 1040, width: 240, height: 80, description: "Migrationsinitiativ och livscykelövergång (TIME)" },
      { key: "decision", kind: "decision", name: "Beslut (ADR / Alternativ)", x: 480, y: 1040, width: 250, height: 80, description: "Arkitekturbeslut som ankrar scenarier och väger alternativ" },

      // ==================== EA-STUDIO: RITMILJÖ ====================
      { key: "ea_workspace", kind: "technology", name: "Workspace", x: 1740, y: 100, width: 200, height: 75, description: "Övergripande arkitekturmiljö" },
      { key: "ea_folder", kind: "technology", name: "Mapp (Domän)", x: 2080, y: 100, width: 200, height: 75, description: "Nästlad domänhierarki" },
      { key: "ea_board", kind: "technology", name: "Rittavla (Board)", x: 2080, y: 340, width: 200, height: 75, description: "Whiteboard för projekt/workshop" },
      { key: "ea_page", kind: "technology", name: "Flik (canvas)", x: 2080, y: 580, width: 200, height: 75, description: "Arkitekturlager: Current, Transition, Target" },
      { key: "ea_apmref", kind: "apmRef", name: "APM-referens", x: 1740, y: 575, width: 230, height: 85, description: "Levande spegling av masterobjekt från APM-Lens", apm: "sys-2" },
      { key: "ea_node", kind: "actor", name: "Förekomst (Nod)", x: 1740, y: 820, width: 220, height: 80, description: "Ritat element på canvasen (fri skiss el. referens)" },
      { key: "ea_edge", kind: "process", name: "Relation (Edge)", x: 2080, y: 820, width: 200, height: 80, description: "Semantisk pil med riktning och koppling" }
    ],
    edges: [
      // Organisation till Team, App och System
      { from: "person", to: "team", kind: "assignedTo", label: "medlem i (M:N)", routing: "straight", anchors: ["right", "left:0.5"] },
      { from: "team", to: "app", kind: "serves", label: "äger, åtkomstägare (1:N)", routing: "straight", anchors: ["bottom", "top:0.5"] },
      { from: "team", to: "vp", kind: "composition", label: "omfattar (1:N)", routing: "orthogonal", anchors: ["left:0.25", "top:0.5"] },
      { from: "team", to: "product", kind: "supports", label: "bygger på (M:N)", routing: "straight", anchors: ["right", "left:0.5"] },
      { from: "team", to: "sys", kind: "serves", label: "äger system (1:N)", routing: "orthogonal", anchors: ["left:0.75", "top:0.5"] },

      // Produkt och Leverantör
      { from: "product", to: "vendor", kind: "serves", label: "levereras av (N:1)", routing: "straight", anchors: ["right", "left:0.5"] },
      { from: "product", to: "app", kind: "supports", label: "nyttjas av (1:N)", routing: "orthogonal", anchors: ["bottom:0.5", "top:0.75"] },

      // Verksamhet & Förmåga
      { from: "vp", to: "cap", kind: "composition", label: "omfattar (1:N)", routing: "straight", anchors: ["right", "left:0.5"] },
      { from: "cap", to: "process", kind: "realizes", label: "realiseras genom (1:N)", routing: "straight", anchors: ["right", "left:0.5"] },
      { from: "app", to: "cap", kind: "supports", label: "stöds av (N:M)", routing: "orthogonal", anchors: ["top:0.75", "bottom:0.5"] },

      // System & Applikation
      { from: "sys", to: "app", kind: "composition", label: "består av (1:N)", routing: "straight", anchors: ["right", "left:0.5"] },

      // Applikation, Komponent och Integration
      { from: "app", to: "comp", kind: "composition", label: "består av / använder (1:N)", routing: "orthogonal", anchors: ["right:0.25", "left:0.25"] },
      { from: "app", to: "integration", kind: "composition", label: "exponerar", routing: "straight", anchors: ["right:0.75", "left:0.5"] },
      { from: "integration", to: "app", kind: "dataFlow", label: "stödjer datautbyte", routing: "straight", anchors: ["left:0.25", "right:0.5"] },

      // Information & Dataklassning
      { from: "app", to: "info", kind: "creates", label: "källa (Master SoR)", routing: "straight", anchors: ["bottom", "top:0.5"] },
      { from: "integration", to: "info", kind: "dataFlow", label: "källa eller mål via", routing: "orthogonal", anchors: ["bottom:0.5", "right:0.25"] },
      { from: "person", to: "info", kind: "assignedTo", label: "informationsägare (1:N)", routing: "orthogonal", anchors: ["bottom:0.5", "left:0.5"] },
      { from: "process", to: "info", kind: "accesses", label: "läser / skapar (M:N)", routing: "orthogonal", anchors: ["bottom:0.5", "right:0.5"] },
      { from: "info", to: "dataclass", kind: "association", label: "bär klassning (C-I-A / GDPR)", routing: "straight", anchors: ["right:0.75", "left:0.5"] },

      // Omställning & Beslut
      { from: "process", to: "scenario", kind: "serves", label: "använder omställning", routing: "orthogonal", anchors: ["bottom:0.75", "top:0.5"] },
      { from: "scenario", to: "decision", kind: "composition", label: "ankras i beslut (ADR)", routing: "straight", anchors: ["right", "left:0.5"] },
      { from: "decision", to: "dataclass", kind: "association", label: "avser skyddsnivå", routing: "orthogonal", anchors: ["right", "bottom:0.5"] },

      // ==================== BRYGGAN MELLAN APM-LENS OCH EA-STUDIO ====================
      { from: "app", to: "ea_apmref", kind: "serves", label: "speglar (live)", routing: "straight", anchors: ["right:0.25", "left:0.5"] },
      { from: "ea_apmref", to: "ea_node", kind: "realizes", label: "knyts till (kanoniskt)", routing: "straight", anchors: ["bottom", "top:0.5"] },

      // EA-Studio Intern hierarki
      { from: "ea_workspace", to: "ea_folder", kind: "composition", label: "består av", routing: "straight", anchors: ["right", "left:0.5"] },
      { from: "ea_folder", to: "ea_board", kind: "composition", label: "består av", routing: "straight", anchors: ["bottom", "top:0.5"] },
      { from: "ea_board", to: "ea_page", kind: "composition", label: "består av", routing: "straight", anchors: ["bottom", "top:0.5"] },
      { from: "ea_page", to: "ea_node", kind: "composition", label: "innehåller", routing: "orthogonal", anchors: ["left:0.5", "right:0.5"] },
      { from: "ea_node", to: "ea_edge", kind: "composition", label: "förbinder två", routing: "straight", anchors: ["right", "left:0.5"] }
    ],
    notes: [
      {
        x: 40,
        y: 1140,
        width: 390,
        height: 300,
        text: "LÄSANVISNING: METAMODELLEN\n\n• APM-Lens äger sanningen och master-data för alla arkitekturobjekt.\n• Begreppsnivå enligt grundprincipen: logisk nivå bara för gemensam information.\n• Klassning (K/R/T, personuppgifter) är attribut på Informationsobjekt.\n• Ändra gärna direkt här – agenter läser av ändringarna.\n• Uppdaterad 2026-12 mot APM-Lens datamodell (integration, organisation, ägarskap, förmågestöd).",
        color: "yellow"
      },
      {
        x: 460,
        y: 1140,
        width: 390,
        height: 300,
        text: "INFORMATION & MASTER DATA\n\n• Informationsobjekt (ex Kundprofil, Faktura) är den verkliga entiteten.\n• Information ingår i Information (0..1 överordnat, * underobjekt).\n• Självrelationer kan inte ritas här, därför denna lapp.\n• Exakt 1 Applikation MÅSTE vara utsedd Master (System of Record).\n• Exakt 1 namngiven Person är formell Informationsägare.\n• Koppla till det mest specifika underobjektet.",
        color: "yellow"
      },
      {
        x: 880,
        y: 1140,
        width: 390,
        height: 300,
        text: "KRITERIER – APPLIKATION\n\nEn logisk, avgränsad programvarulösning som ger en funktion till användare, verksamheten eller andra applikationer:\n• Egen funktionell gräns, ansvarig, livscykel och användar-/konsumentgrupp avgör gränsfall.\n• UI krävs inte: API, worker och integrationslösning kan vara applikation.\n• Frontend/MFE med egen kod- och releasegräns är kandidat; en sida/vy är det inte.\n• TIME-analys styr portföljens livscykel (Tolerate, Invest, Migrate, Eliminate).",
        color: "blue"
      },
      {
        x: 1300,
        y: 1140,
        width: 390,
        height: 300,
        text: "KRITERIER – INTEGRATION & SERVICE\n\nEn exponerad tjänst som konsumeras av andra; gränsobjekt mellan applikation och verksamhet/teknik:\n• Integrationer bär eget tempo (\u03C4), protokoll (REST, Kafka, SFTP), och SLA/kontrakt.\n• Kontraktsregel: en applikation som exponerar ett anropbart kontrakt (REST-API, HTTP-trigger) har en service.\n• En händelsekonsument (Kafka, ServiceBus) har det inte.\n• Integrationer fungerar som skjuvsömmar mellan system med olika utvecklingstempo.",
        color: "blue"
      },
      {
        x: 1720,
        y: 1140,
        width: 390,
        height: 300,
        text: "KRITERIER – KOMPONENT & SYSTEM\n\n• Komponent: Återanvändbar logisk byggsten, inte en driftinstans. Typ: Language, Runtime, Framework/Library, Tool, ProductModule. Komponent blir först när det är ett styrningsobjekt.\n• System & Oklassbara objekt: System är en logisk förvaltningsvy som grupperar applikationer. Går ett objekt inte att klassa i någon av de tre är det ett FYND.\n• Alla applikationer och system MÅSTE ägas av exakt 1 Team!",
        color: "green"
      },
      {
        x: 2140,
        y: 1140,
        width: 420,
        height: 300,
        text: "EA-STUDIO: RITMILJÖ & BRYGGA\n\n• Workspace \u2192 Mapp \u2192 Board \u2192 Flik (Canvas) \u2192 Förekomst \u2192 Relation.\n• APM-referens: En historisk eller levande artefakt under avveckling/utveckling som speglar ett masterobjekt från APM-Lens.\n• Klassning som applikation betyder inte att ägarskap, drift eller livscykel är verifierat.\n• 'Jämför APM' jämför dukens ritade pilar mot registrets sanning för att avslöja dolda beroenden.",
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
