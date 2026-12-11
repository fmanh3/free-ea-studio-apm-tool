export const AGENT_GUIDE = `# EA-Studio för autonoma arkitekturagenter

EA-Studio är den gemensamma rit- och modelleringsmiljön för enterprise-arkitektur. Människor modellerar i webbläsaren och agenter via dessa MCP-verktyg, på samma tavlor och i realtid.

## Grundläggande principer
- **Tavlor (Boards) & Flikar (Pages):** En board har en eller flera flikar. En flik representerar en ritduk/canvas.
- **Arkitekturobjekt:** Har en typ (kind), t.ex. \`process\`, \`application\`, \`component\`, \`capability\`.
- **Kanoniska APM-objekt:** Objekt knutna till APM-registret bär \`[APM]\`-märket och deras namn/attribut ägs av registret.
- **Relationer:** Har en typ (kind), t.ex. \`precedes\`, \`serves\`, \`realizes\`, \`dependsOn\`, \`composition\`.
- **Simbanor & Grupper:** Simbanor knyts till en roll eller aktör; grupper ger visuella inramningar; lappar är fria text-anteckningar.
- **Arkitekturstatus:** Flikar har \`architectureState\` (\`current\`, \`transition\`, \`target\`) och \`reviewStatus\` (\`draft\`, \`review\`, \`reviewed\`).

## Arbetsslinga för agenter
1. \`list_boards\` – Hitta rätt tavla och flik.
2. \`describe_page\` – Få en läsbar sammanfattning av element och kopplingar på fliken.
3. \`apply_spec\` – Bygg eller uppdatera en hel flik deklarativt från en JSON-spec.
4. \`find_apm\` – Sök bland officiella system och förmågor i APM-registret.
5. \`compare_apm\` – Jämför flikens ritade relationer med registrets sanning för att hitta dolda beroenden.
6. \`undo\` – Ångra en tidigare ändring med hjälp av \`changeId\`.

## Exempel på CanvasSpec för apply_spec:
\`\`\`json
{
  "board": "Digital Kundresa",
  "page": { "name": "1. Målbild Onboarding", "architectureState": "target", "reviewStatus": "draft" },
  "lanes": [ { "name": "Kundcenter", "roleKind": "role", "x": 40, "y": 40, "width": 1000, "height": 200 } ],
  "groups": [ { "name": "Kärnsystem", "x": 40, "y": 280, "width": 600, "height": 220 } ],
  "nodes": [
    { "key": "reg", "kind": "process", "name": "Registrera kund", "x": 80, "y": 90 },
    { "key": "crm", "kind": "application", "name": "CRM Core", "x": 80, "y": 330, "apm": "sys-4" }
  ],
  "edges": [
    { "from": "reg", "to": "crm", "kind": "serves", "routing": "orthogonal" }
  ],
  "notes": [
    { "text": "Antagande:\\n- CRM Core hanterar alla kundprofiler.", "x": 700, "y": 280, "width": 260, "height": 140 }
  ]
}
\`\`\`
`;

export const MODEL_GUIDE = `# Arkitekturmetamodell för agenter

## Klassning och Zoner i Metamodellen

Allt digitalt och verksamhetsmässigt stöd klassas enligt 4 strukturerade zoner:

### Zon 1: Verksamhet, Organisation & Förmåga (Strategy & Business)
1. **Team (team / teamNode):**
   - Agil leverans- eller plattformsenhet.
   - Bär Team Topologies (\`stream-aligned\`, \`platform\`, \`enabling\`, \`complicated-subsystem\`).
   - Kontaktvägar (Slack/Teams, e-post, on-call rotation) och externa system-ID:n (Jira/GitHub/ServiceNow).
2. **Person (person / personNode):**
   - Används strikt för roller (Informationsägare, CISO, Säkerhetsansvarig, Systemägare). Avgränsad mot HR/KM.
3. **Verksamhetsprodukt (businessProduct / vpNode):**
   - Slutkundsprodukt eller tjänsteerbjudande med kundsegment (B2B, B2C, Intern), livscykel och intäktspåverkan per timme vid driftstopp.
4. **Förmåga (capability / capabilityNode):**
   - Vad verksamheten kan och behöver göra (enhetlig L1-L3 hierarki). Mognadsmätning (nuvarande 1-5, målbild 1-5) och strategisk typ (\`core\`, \`supporting\`, \`generic\`).

### Zon 2: Applikationsportfölj & Integration (APM Core)
1. **System (system / sysNode):**
   - Logisk förvaltnings- och portföljenhet. Bär TIME-klassning (\`Tolerate\`, \`Invest\`, \`Migrate\`, \`Eliminate\`), SLO/driftskrav (t.ex. \`99.95%\`), ontologi/domäntillhörighet och primär driftmodell.
2. **Applikation (application / appNode):**
   - Den körbara enheten (container, API, webbapp). Bär repo-URL, runtime/språk, framework, deploy-tempo (\u03C4 = 1..60 dagar) och teknisk skuld (1-5).
3. **Integration (integration / integrationNode):**
   - Datatransport och anrop mellan noder. Bär mönster (\`REST\`, \`Event/Kafka\`, \`Batch/ETL\`, \`gRPC\`), protokoll, koppling K (\`loose\` vs \`tight\`), nätverksexponering (\`internal\`, \`dmz\`, \`public\`) och transported information.
4. **Komponent (component / componentNode):**
   - Återanvändbar byggsten, databas, kö eller middleware. Bär teknikradar-status (\`adopt\`, \`trial\`, \`assess\`, \`hold\`), version/EOL och SBOM/licens.
5. **Produkt & Leverantör (product, vendor / productNode, vendorNode):**
   - Kommersiell programvara och SaaS-licenser. Bär leverantörskedjerisk, geopolitisk risk / hemland, certifieringar (ISO 27001, SOC2) och avtalsreferenser.

### Zon 3: Data & Informationsarkitektur (Information Layer)
1. **Informationsobjekt (information / infoNode):**
   - Stark, självständig master-entitet (t.ex. Kund, Avtal, Transaktion).
   - Inbäddad skyddsklassning: K-R-T (Konfidentialitet, Riktighet, Tillgänglighet 1-3).
   - Regulatorisk märkning: GDPR Art. 9 (känsliga personuppgifter), NIS2-kritikalitet, lagringstid (retention).
   - Varje informationsobjekt har exakt en utsedd Master/System of Record (\`MASTER_OF\` / SoR).

### Zon 4: Livscykel, Omställning & Beslut (TIME Governance)
1. **Scenario & Beslut (scenario, decision):**
   - Hypotestestning och initiativ för arkitekturövergångar.
   - Integrerad Make-vs-Buy utredning i bedömningsmatris (Alternativ A: Bygg mikrotjänst vs Alternativ B: Köp SaaS).
   - Formella arkitekturbeslut (ADR) som ankrar målbilder och propagerar förändringar till mastergrafen.

## Tillåtna Relationstyper
- \`CHILD_OF\` / \`PARENT_OF\`: Hierarkisk nedbrytning (Förmåga L1 -> L2 -> L3, Verksamhetsprodukt)
- \`REQUIRES\`: Verksamhetsprodukt kräver förmåga
- \`REALISES\` / \`realizes\`: System eller Applikation realiserar en förmåga eller process
- \`BELONGS_TO\` / \`composition\`: Strukturell tillhörighet (Applikation hör till System)
- \`TRANSPORTS\`: Integration transporterar Informationsobjekt
- \`MASTER_OF\`: Applikation är System of Record (SoR) för ett Informationsobjekt
- \`READS\` / \`WRITES\`: Applikations dataåtkomst till Informationsobjekt
- \`PERSISTS\`: Informationsobjekt lagras i en Komponent (databas/datastore)
- \`BACKS_UP\`: Komponent eller System har backup-relation
- \`USES_PRODUCT\`: System eller Applikation licensieras/nyttjar kommersiell Produkt
- \`OWNED_BY\` / \`serves\`: Primärt teamansvar för portföljobjekt
- \`OPERATED_BY\`, \`DEVELOPED_BY\`, \`SECURED_BY\`, \`INTEGRATED_BY\`, \`SUPPORTED_BY\`: Multi-team ansvarsroller över Zon 2
- \`DEPENDS_ON\` / \`dependsOn\`: Kritiskt arkitekturberoende för Blast Radius-analys
- \`precedes\`: Process- eller förändringsordning
- \`dataFlow\`: Informations- eller anropsflöde
`;
