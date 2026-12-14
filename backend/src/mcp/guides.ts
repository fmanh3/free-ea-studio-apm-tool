export const AGENT_GUIDE = `# EA-Studio för autonoma arkitekturagenter

EA-Studio är den gemensamma rit- och modelleringsmiljön för enterprise-arkitektur. Människor modellerar i webbläsaren och agenter via dessa MCP-verktyg, på samma tavlor och i realtid.

## Grundläggande principer
- **Tavlor (Boards) & Flikar (Pages):** En board har en eller flera flikar. En flik representerar en ritduk/canvas.
- **Arkitekturobjekt:** Har en typ (kind), t.ex. \`process\`, \`application\`, \`applicationService\`, \`component\`, \`capability\`, \`productArea\`.
- **Kanoniska APM-objekt:** Objekt knutna till APM-registret bär \`[APM]\`-märket och deras namn/attribut ägs av registret.
- **Relationer:** Har en typ (kind), t.ex. \`precedes\`, \`serves\`, \`realizes\`, \`dependsOn\`, \`composition\`, \`replaces\`.
- **Simbanor & Grupper:** Simbanor knyts till en roll eller aktör; grupper ger visuella inramningar; lappar är fria text-anteckningar.
- **Arkitekturstatus:** Flikar har \`architectureState\` (\`current\`, \`transition\`, \`target\`) och \`reviewStatus\` (\`draft\`, \`review\`, \`reviewed\`).

## Arbetsslinga för agenter
1. \`list_boards\` – Hitta rätt tavla och flik.
2. \`describe_page\` & \`get_canvas_preview\` – Inspektera alltid både textsammanfattning och SVG-rendering så layouten är läsbar och fri från korsande linjer.
3. \`apply_spec\` – Bygg eller uppdatera en flik deklarativt från en JSON-spec.
4. \`find_apm\` – Sök bland officiella applikationer, tjänstekontrakt, komponenter, produktområden och förmågor i APM-registret.
5. \`compare_apm\` – Jämför flikens ritade relationer med registrets sanning för att hitta dolda beroenden.
6. \`undo\` – Ångra en tidigare ändring med hjälp av \`changeId\`.

## Exempel på CanvasSpec för apply_spec:
\`\`\`json
{
  "board": "Digital Kundresa",
  "page": { "name": "1. Målbild Onboarding", "architectureState": "target", "reviewStatus": "draft" },
  "lanes": [ { "name": "Kundcenter", "roleKind": "role", "x": 40, "y": 40, "width": 1000, "height": 200 } ],
  "groups": [ { "name": "Kund & Digitala Kanaler", "x": 40, "y": 280, "width": 600, "height": 220 } ],
  "nodes": [
    { "key": "reg", "kind": "process", "name": "Registrera kund", "x": 80, "y": 90 },
    { "key": "portal", "kind": "application", "name": "Customer Web Portal", "x": 80, "y": 330, "apm": "app-0" }
  ],
  "edges": [
    { "from": "portal", "to": "reg", "kind": "serves", "routing": "orthogonal" }
  ],
  "notes": [
    { "text": "Antagande:\\n- Customer Web Portal exponerar Customer Profile REST API v2.", "x": 700, "y": 280, "width": 260, "height": 140 }
  ]
}
\`\`\`
`;

export const MODEL_GUIDE = `# Arkitekturmetamodell & Maskinella Klassningsregler för Agenter

## Klassning och Zoner i Metamodellen (Beslut 1A & 1B)

VIKTIGT: Objekttyperna \`System\` och \`Verksamhetsprodukt\` är permanent **avvecklade** för att garantera entydig maskinsortering:
- I stället för \`Verksamhetsprodukt\` bär **Förmåga (L1–L3)** direkt affärskritikalitet och avbrottskonsekvens, medan **Produktområde (Domän)** hanterar organisatorisk och molntaggad portföljindelning.
- I stället för \`System\` används en platt, maskinverifierbar treklöver i Zon 2: **Applikation**, **Service** och **Komponent** (inga nästlade \`Applikation -> Applikation\`-träd).

### Zon 1: Verksamhet, Organisation & Förmåga (Strategy & Business)
1. **Team (\`Team\` / \`team\`):**
   - Agil leverans- eller plattformsenhet enligt Team Topologies (\`Stream-aligned\`, \`Platform\`, \`Enabling\`, \`Complicated-subsystem\`).
   - Kontaktvägar och externa system-ID:n (Entra ID-grupp, Jira, TargetProcess).
2. **Person (\`Person\` / \`person\`):**
   - Används strikt för styrroller (Informationsägare, CISO, Domänägare, Produktägare).
3. **Produktområde / Domän (\`Produktomrade\` / \`productArea\`):**
   - Organisatorisk och teknisk portföljgruppering. Bär \`cloudDomainTag\` (t.ex. \`domain:payments-billing\`), \`costCenter\` och domänägare.
4. **Förmåga (\`Formaga\` / \`capability\`):**
   - Enhetlig L1–L3-hierarki (\`CHILD_OF\`). Bär mognad (nuvarande 1–5, mål 1–5), strategisk typ (\`Differentiating\`, \`Core_Operational\`, \`Commodity\`), **kritikalitet** samt **avbrottskonsekvens i SEK/h** (\`downtimeImpactPerHourSek\`).
   - **Uppåthärledning:** När en \`Applikation\` eller \`Service\` har \`REALISES\` mot en L3-förmåga ärvs realiseringen automatiskt uppåt till L2 och L1 vid läsning – skapa aldrig dubbla \`REALISES\`-kanter till föräldraförmågor!

### Zon 2: Applikationsportfölj & Integration (APM Core – Platt Treklöver)
1. **Applikation (\`Applikation\` / \`application\`):**
   - En självständigt driftsättningsbar och körbar exekveringsenhet (container/workload, mobilapp, COTS-instans eller SaaS-tenant) med egen livscykel (TIME: \`Tolerate\`, \`Invest\`, \`Migrate\`, \`Eliminate\`), eget deploy-tempo (\u03C4 i månader), SLO och utpekat ägarteam.
   - Får **aldrig** nästlas i \`Applikation -> Applikation\`. Gruppering sker via \`BELONGS_TO_DOMAIN\` mot \`Produktomrade\`.
2. **Service / Glidlager (\`Service\` / \`applicationService\`):**
   - Ett över nätverk eller meddelandebuss exponerat, namngivet kontrakt/gränssnitt (\`REST_API\`, \`gRPC\`, \`GraphQL\`, \`SOAP\`, \`EventTopic\`, \`BatchQueue\`, \`MCP_Tool\`) som har externa konsumenter utöver den exponerande applikationen.
   - Bär \`contractRef\`, \`targetAvailabilitySlo\` och eget kontrakts-/versionstempo (\u03C4), så det fungerar som **glidlager** i skjuvningsanalysen ($S = K \\cdot \\Delta\\tau$).
3. **Komponent (\`Komponent\` / \`component\`):**
   - Antingen **(a)** en **delad infrastruktur-/plattformstjänst** som nyttjas av **$\\ge 2$ applikationer** (t.ex. delat PostgreSQL-kluster, Kafka-kluster, API Gateway) ELLER **(b)** en **livscykelstyrd mjukvarubyggsten/runtime** (t.ex. Node.js, .NET, Spring Boot, DB2, internt Auth-SDK) som spåras för EOL/CVE via \`Komponentversion\` och \`endoflife.date\`.
   - **Exkluderingsregel (1:1-resurs):** En privat databas, S3-bucket eller intern kö som **endast tillhör 1 enda applikation** (1:1 i nätverkspolicy/Terraform) ska **ALDRIG** skapas som en egen \`Komponent\`-nod – den tillhör applikationens inre kapsling! (Endast dess motorversion, t.ex. \`PostgreSQL 16\`, länkas via \`RUNS_ON_VERSION\`).
4. **Integration (\`Integration\` / \`integration\`):**
   - Konkret informations- och anropsflöde mellan parter med kopplingsgrad $K$, protokoll, initieringsmönster, mellanliggande komponenter (\`viaComponentIds\`) och transporterade informationsobjekt (\`TRANSPORTS\`).
5. **Produkt & Leverantör (\`Produkt\`, \`Leverantor\`):**
   - Kommersiella licenser/avtal och externa motparter (\`Myndighet\`, \`Leverantor\`, \`Kund\`, \`Partner\`, \`Koncernintern\`).

## Deterministiska Regler för Maskinell Inläsning (Entra ID, Nätverkspolicys, CI/CD, SBOM)
1. **Entra ID App Registrations & Grupper:**
   - \`App Registration\` med egen produktions-redirect/workload -> kandidat till \`Applikation\`.
   - \`App Roles / OAuth2 Scopes\` som exponeras mot andra appar -> kandidat till \`Service\` (\`EXPOSES_SERVICE\`) och beviljade klienter -> \`CONSUMES_SERVICE\`.
   - \`Entra Security Group\` med team-/ägarprefix -> mappas mot \`Team.externalIds.entraGroup\` eller \`Produktomrade.cloudDomainTag\`.
2. **Kubernetes NetworkPolicies / Firewall / Service Mesh:**
   - Tillåten trafik App A -> App B över API/port -> föreslå \`CONSUMES_SERVICE\` (om kontrakt finns) eller \`INTEGRATES\` / \`Integration\`.
   - Trafik App A -> Databas X där **endast App A** har access -> behandla X som intern kapsling i App A (skapa **ej** \`Komponent\`-nod).
   - Trafik där **App A och App B ($\\ge 2$ appar)** når samma kluster/broker X -> klassificera X som delad \`Komponent\` med \`DEPENDS_ON\` (eller \`viaComponentIds\` om X är meddelandebroker/gateway).
3. **CI/CD & Git-repon:**
   - Deploy-pipeline som producerar självständigt driftsatt image/funktion -> \`Applikation\` (beräkna \u03C4 ur deployfrekvens).
   - Paket-pipeline som publicerar internt bibliotek (npm/NuGet/Maven) konsumerat av $\\ge 2$ repon -> \`Komponent\` (\`SharedLibrary\`).
4. **SBOM / Container-scanning (CycloneDX / SPDX):**
   - Styrda runtimes och ramverk -> matcha mot \`Komponent\` + \`Komponentversion\` (\`RUNS_ON_VERSION\`). Skapa aldrig tusentals transitiva småpaket som arkitekturobjekt.

### Zon 3: Data & Informationsarkitektur
- **Informationsobjekt (\`Information\` / \`information\`):** Bär K-R-T (\`K1..K4\`, \`R1..R4\`, \`T1..T4\`), GDPR, Artikel 9 och NIS2. Koppling mot applikation kvalificeras med **S/L/Ä** (\`creates\`, \`reads\`, \`updates\`). Master (System of Record) härleds ur \`creates = true\` (flera skapare flaggas som masterkonflikt).

### Zon 4: Initiativ, Kravbild & Beslut
- **Initiativ (\`Initiativ\`):** Förändringsportfölj (*Kampanj › Slag*) med beslutsalternativ, villkorad påverkan, skärningspunkter (hotspots), fryst kravbild ur tre källor (*Härledd / Bibliotek / Manuell*) och oberoende P25-jävsprövning.

## Tillåtna Kärnrelationer i Grafen
- \`CHILD_OF\`: Hierarkisk nedbrytning inom samma typ (\`Formaga\` L3 -> L2 -> L1, \`Produktomrade\`, \`Information\`)
- \`BELONGS_TO_DOMAIN\`: \`Applikation\`, \`Team\` eller \`Formaga\` tillhör \`Produktomrade\`
- \`REALISES\`: \`Applikation\`, \`Service\` eller \`Komponent\` realiserar \`Formaga\` direkt
- \`EXPOSES_SERVICE\` / \`CONSUMES_SERVICE\`: \`Applikation\` exponerar eller konsumerar \`Service\` (glidlager)
- \`INTEGRATES\`: Direkt koppling mellan exekverande enheter (bär \`coupling\` $K$ och \`kontrakt\`)
- \`DEPENDS_ON\`: Beroende mot delad \`Komponent\` (ingår i polymorf skjuvningsanalys och Blast Radius)
- \`RUNS_ON_VERSION\`: \`Applikation\` eller delad \`Komponent\` kör specifik \`Komponentversion\`
- \`MASTER_OF\`, \`READS\`, \`WRITES\`: Informationsåtkomst med S/L/Ä-flaggor (\`creates\`, \`reads\`, \`updates\`)
- \`TRANSPORTS\`, \`PERSISTS\`: \`Integration\` transporterar / \`Komponent\` lagrar \`Information\`
- \`USES_PRODUCT\`, \`SUPPLIED_BY\`: Kommersiell licens- och leverantörskedja
- \`OWNED_BY\`, \`DEVELOPED_BY\`, \`OPERATED_BY\`, \`SECURED_BY\`, \`INTEGRATED_BY\`, \`SUPPORTED_BY\`: Multi-team ansvar
`;
