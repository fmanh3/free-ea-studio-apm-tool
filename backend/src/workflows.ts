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
      { key: "team", kind: "team", name: "Team (Topologi)", x: 440, y: 95, width: 200, height: 80, description: "Stream-aligned/Platform med multi-team ansvar över alla portföljobjekt i Zon 2" },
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

      // 2. Vertikal koppling Zon 1 -> Zon 2 (Polymorft Teamansvar över HELA Zon 2)
      { from: "team", to: "sys", kind: "serves", label: "förvaltar/driftar (1:N)", routing: "straight", anchors: ["bottom", "top"] },
      { from: "team", to: "app", kind: "serves", label: "utvecklar/driftar (M:N)", routing: "orthogonal", anchors: ["bottom", "top"] },
      { from: "team", to: "integration", kind: "serves", label: "integrationsansvar (M:N)", routing: "orthogonal", anchors: ["bottom", "top"] },
      { from: "team", to: "comp", kind: "serves", label: "komponentdrift (M:N)", routing: "orthogonal", anchors: ["bottom", "top"] },
      { from: "team", to: "product", kind: "serves", label: "produkt-/licensansvar (M:N)", routing: "orthogonal", anchors: ["left", "top"] },

      // Förmågerealisering från Zon 2 till Zon 1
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
        text: "METAMODELL: APM-LENS SOM MASTER\n\n• APM-Lens äger sanningen och master-data för alla arkitekturobjekt.\n• Team (Multi-team ansvar): Äger och förvaltar ALLA portföljobjekt i Zon 2 polymorft (System, Applikation, Integration, Komponent, Produkt/Licens) via rollerna DEVELOPED_BY, OPERATED_BY, SECURED_BY, INTEGRATED_BY och SUPPORTED_BY.\n• System är logisk förvaltnings- och TIME-vy.\n• Applikation är den körbara enheten (\u03C4 = 1..60, teknisk skuld).",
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

  // FLIK 2: Initiativ, Upphandling & Make-vs-Buy (Realiserad från skiss 6. upphandling)
  {
    boardId: "board-ea-workflows",
    board: "EA Studio & APM Lens - Arbetsflöden och Metamodell",
    folderId: "fold-ea-manual",
    page: {
      id: "wf-page-2",
      name: "2. Initiativ, Upphandling & Make-vs-Buy",
      description: "Fullständigt processflöde för initiativ, hypotestestning, marknadssondering, RFI och Make-vs-Buy beslut.",
      architectureState: "transition",
      reviewStatus: "draft"
    },
    lanes: [
      { name: "Initiativägare (verksamhet)", roleKind: "role", x: 40, y: 40, width: 2420, height: 160 },
      { name: "Arkitekt", roleKind: "role", x: 40, y: 220, width: 2420, height: 160 },
      { name: "Agent (Copilot / MCP)", roleKind: "role", x: 40, y: 400, width: 2420, height: 160, tint: "purple" },
      { name: "Upphandlare", roleKind: "role", x: 40, y: 580, width: 2420, height: 140 },
      { name: "Leverantörer", roleKind: "role", x: 40, y: 740, width: 2420, height: 140 }
    ],
    groups: [
      { name: "Artefakter, Masterdata & Registrering (APM Lens / EA Studio)", x: 40, y: 900, width: 2420, height: 170, tint: "blue" }
    ],
    nodes: [
      // Lane 1: Initiativägare
      { key: "init_behov", kind: "action", name: "Behov av förändring / Hypotes", x: 80, y: 80, width: 170, height: 70, description: "Verksamhetsbehov eller arkitekturdriven hypotes" },
      { key: "init_reg", kind: "process", name: "Registrerar initiativet", x: 280, y: 80, width: 170, height: 70, description: "Registreras i portföljverktyg (TargetProcess / Jira)" },
      { key: "init_coord", kind: "process", name: "Samordnar med berörda", x: 890, y: 80, width: 170, height: 70, description: "Stämmer av med andra domänägare vid krock" },
      { key: "init_decide", kind: "decision", name: "Beslutar inriktning (Make/Buy)", x: 2070, y: 80, width: 180, height: 70, description: "Väljer vinnande alternativ baserat på matris" },
      { key: "init_done", kind: "action", name: "Tilldelad lösning tar över", x: 2270, y: 80, width: 170, height: 70, description: "Lösningen realiseras och tas i operativ drift" },

      // Lane 2: Arkitekt
      { key: "arch_mod", kind: "process", name: "Modellerar påverkan", x: 480, y: 260, width: 170, height: 70, description: "Ritar nästa läge på canvasen i EA Studio" },
      { key: "arch_conflict", kind: "decision", name: "Krock med annat initiativ?", x: 890, y: 260, width: 170, height: 70, description: "Identifierar överlapp och tidsmässiga konflikter" },
      { key: "arch_lib", kind: "process", name: "Väljer krav ur bibliotek", x: 1300, y: 260, width: 170, height: 70, description: "Väljer relevanta förmågekrav ur standardbibliotek" },
      { key: "arch_shortlist", kind: "decision", name: "Godkänner kortlista", x: 1500, y: 260, width: 180, height: 70, description: "Arkitekt validerar kandidater innan RFI skickas" },
      { key: "arch_eval", kind: "process", name: "Grovutvärderar (Make vs Buy)", x: 2070, y: 260, width: 180, height: 70, description: "Utvärderar TCO, GDPR, teknisk skuld och tempo" },

      // Lane 3: Agent (Copilot)
      { key: "ai_points", kind: "process", name: "Tar fram skärningspunkter", x: 680, y: 440, width: 180, height: 70, description: "Analyserar blast radius och beroenden mot APM-grafen" },
      { key: "ai_req", kind: "process", name: "Härleder kravbild & förmågor", x: 1090, y: 440, width: 180, height: 70, description: "Bygger kravprofil ur förmågor, process och systemkrav" },
      { key: "ai_scan", kind: "process", name: "Sonderar marknad & internt", x: 1500, y: 440, width: 180, height: 70, description: "Scannar marknaden (SaaS) samt interna återanvändbara moduler" },
      { key: "ai_rfi_pkg", kind: "process", name: "Sätter ihop RFI-paket", x: 1710, y: 440, width: 170, height: 70, description: "Genererar RFI-underlag baserat på fryst kravbild" },
      { key: "ai_read", kind: "process", name: "Läser in svaren", x: 1890, y: 440, width: 160, height: 70, description: "Automatisk parsing och strukturering av leverantörssvar" },

      // Lane 4: Upphandlare
      { key: "proc_send", kind: "process", name: "Skickar RFI", x: 1710, y: 615, width: 160, height: 70, description: "Upphandlare distribuerar RFI till valda leverantörer" },
      { key: "proc_formal", kind: "process", name: "Genomför formell upphandling", x: 2270, y: 615, width: 170, height: 70, description: "Avtalsförhandling, SLA-krav och leverantörskontrakt" },

      // Lane 5: Leverantörer
      { key: "sup_resp", kind: "process", name: "Besvarar RFI", x: 1890, y: 775, width: 160, height: 70, description: "Leverantörer lämnar priser, SLA och compliance-data" },

      // Bottom Row: Artefakter & Masterdata
      { key: "art_tp", kind: "businessObject", name: "TargetProcess Initiativ (portfölj)", x: 280, y: 940, width: 180, height: 75, description: "Master för initiativets existens och budget" },
      { key: "art_ea", kind: "businessObject", name: "EA-Studio Nästa läge", x: 480, y: 940, width: 170, height: 75, description: "Arbetsyta med planerade förändringar och markeringar" },
      { key: "art_apm", kind: "dataStore", name: "APM-Lens Initiativ & Påverkan", x: 680, y: 940, width: 180, height: 75, description: "Masterdata för system, beroenden och blast radius" },
      { key: "art_req", kind: "information", name: "Kravbild (fryst baslinje)", x: 1090, y: 940, width: 180, height: 75, description: "Gemensam baslinje som alla kandidater mäts emot" },
      { key: "art_lib", kind: "information", name: "Kravbibliotek & Förmågor", x: 1300, y: 940, width: 170, height: 75, description: "Företagsgemensamma kravmallar och förmågor L1-L3" },
      { key: "art_rfi", kind: "businessObject", name: "RFI-logg & Leverantörsspår", x: 1710, y: 940, width: 170, height: 75, description: "Spårbarhet för utskickade frågor och svar" },
      { key: "art_matrix", kind: "businessObject", name: "Jämförelsematris (Bygg vs Köp)", x: 2070, y: 940, width: 180, height: 75, description: "Poängsättning av Option A (Bygg) vs Option B (Köp SaaS)" },
      { key: "art_decision", kind: "decision", name: "Beslut (ADR i Zon 4)", x: 2270, y: 940, width: 170, height: 75, description: "Arkitekturbeslut som propagerar till Target Architecture" }
    ],
    edges: [
      { from: "init_behov", to: "init_reg", kind: "precedes", routing: "straight" },
      { from: "init_reg", to: "art_tp", kind: "dataFlow", routing: "orthogonal" },
      { from: "init_reg", to: "arch_mod", kind: "precedes", routing: "orthogonal" },
      { from: "arch_mod", to: "art_ea", kind: "dataFlow", routing: "orthogonal" },
      { from: "arch_mod", to: "ai_points", kind: "precedes", routing: "orthogonal" },
      { from: "ai_points", to: "art_apm", kind: "dataFlow", routing: "orthogonal" },
      { from: "ai_points", to: "init_coord", kind: "precedes", routing: "orthogonal" },
      { from: "init_coord", to: "arch_conflict", kind: "precedes", routing: "orthogonal" },
      { from: "arch_conflict", to: "ai_req", kind: "precedes", routing: "orthogonal", label: "Nej (vidare)" },
      { from: "ai_req", to: "art_req", kind: "dataFlow", routing: "orthogonal" },
      { from: "ai_req", to: "arch_lib", kind: "precedes", routing: "orthogonal" },
      { from: "arch_lib", to: "art_lib", kind: "dataFlow", routing: "orthogonal" },
      { from: "arch_lib", to: "ai_scan", kind: "precedes", routing: "orthogonal" },
      { from: "ai_scan", to: "arch_shortlist", kind: "precedes", routing: "orthogonal" },
      { from: "arch_shortlist", to: "ai_rfi_pkg", kind: "precedes", routing: "orthogonal", label: "Godkänd" },
      { from: "ai_rfi_pkg", to: "proc_send", kind: "precedes", routing: "orthogonal" },
      { from: "proc_send", to: "art_rfi", kind: "dataFlow", routing: "orthogonal" },
      { from: "proc_send", to: "sup_resp", kind: "precedes", routing: "orthogonal" },
      { from: "sup_resp", to: "ai_read", kind: "precedes", routing: "orthogonal" },
      { from: "ai_read", to: "arch_eval", kind: "precedes", routing: "orthogonal" },
      { from: "arch_eval", to: "art_matrix", kind: "dataFlow", routing: "orthogonal" },
      { from: "arch_eval", to: "init_decide", kind: "precedes", routing: "orthogonal" },
      { from: "init_decide", to: "art_decision", kind: "dataFlow", routing: "orthogonal" },
      { from: "init_decide", to: "proc_formal", kind: "precedes", routing: "orthogonal", label: "Köp SaaS" },
      { from: "proc_formal", to: "init_done", kind: "precedes", routing: "orthogonal" }
    ],
    notes: [
      {
        x: 80,
        y: 1110,
        width: 480,
        height: 180,
        text: "PRINCIPER (FRÅN SKISS 6. UPPHANDLING)\n\n• Agenten föreslår, människan beslutar. Inget går till marknaden utan godkänd kortlista.\n• APM-Lens skickar ingenting. Upphandlaren skickar RFI:n, appen loggar.\n• Kravbild och kravurval fryses, så alla kandidater bedöms mot samma baslinje.\n• RFI:n ger en marknadsbild. Leverantören väljs i den formella upphandlingen.",
        color: "blue"
      },
      {
        x: 600,
        y: 1110,
        width: 480,
        height: 180,
        text: "FÖRBÄTTRAD MAKE-VS-BUY PLACERING\n\n• Beslutet 'Köpa på marknaden vs Bygga själv' flyttas in i bedömningsmatrisen.\n• Istället för att gissa i förväg sonderas marknaden och interna byggblock parallellt.\n• Jämförelsematrisen ställer Option A (Bygg mikrotjänst) mot Option B (Köp SaaS) baserat på faktisk TCO, GDPR och Time-to-Market.",
        color: "green"
      },
      {
        x: 1120,
        y: 1110,
        width: 480,
        height: 180,
        text: "HYPOTESTESTNING & MÅLARKITEKTUR\n\n• Flödet fungerar både för formella ärenden och fria 'Vad händer om?'-hypoteser.\n• När beslutet tas genereras ett formellt ADR i Zon 4.\n• När fliken godkänns (status: 'reviewed') propageras den vinnande lösningen till Target Architecture i APM Lens!",
        color: "yellow"
      }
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
