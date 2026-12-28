import { METAMODEL_VERSION } from "../types/coreTypes";

export const AGENT_GUIDE = `# EA-Studio & APM Lens v2.0 — Guide för Autonoma Arkitekturagenter

EA-Studio och APM Lens utgör en sammanhängande plattform för enterprise-arkitektur, portföljstyrning och evidensbaserade teknikbeslut. Människor arbetar i webbgränssnittet och AI-agenter via dessa MCP-verktyg mot samma kanoniska graf och rittavlor.

## Grundläggande principer
- **Människan äger baslinjen (Human-in-the-Loop):** Muterande förslags- och ingestverktyg körs med \`dryRun: true\` som standard och lägger vid skarpt anrop (\`dryRun: false\`) strukturerade förslag i granskningskön (\`list_proposals\`), där tidigare avslagna \`dedupKey\`s respekteras automatiskt.
- **Tavlor (Boards), Flikar (Pages) & Linser:** En rittavla har en eller flera flikar (\`current\`, \`transition\`, \`target\`) och kan färgläggas med 9 datadrivna linser via \`set_lens\` eller \`get_canvas_preview\` (\`standard\`, \`time\`, \`lifecycle\`, \`tempo\`, \`seal\`, \`dataclass\`, \`deviation\`, \`domain\`, \`initiative\`).
- **Kanoniska APM-objekt:** Objekt knutna till APM-registret bär \`[APM]\`-märket och hämtar metadata ur de 11 kanoniska objektkorgarna.

## Verktygsgrupper och Arbetsslingor för Agenter

### A. Visuell Modellering & Klassningsunderlag i EA Studio / APM Lens
1. \`get_classification_guide\`, \`get_model_guide\`, \`get_proposable_fields\` – Läs organisations- och molnneutrala avgränsningsregler samt exakta stängda värdemängder (\`METAMODEL_VERSION = ${METAMODEL_VERSION}\`) innan fältförslag läggs.
2. \`propose_field_value\` (\`dryRun: true\` som standard), \`propose_object\`, \`propose_relation\` – Lägg spårbara klassnings- och berikningsförslag till granskningskön.
3. \`list_boards\`, \`get_page\`, \`describe_page\` – Kartlägg befintliga rittavlor och flikar.
4. \`find_apm\` & \`get_contract_template\` – Sök kanoniska objekt och läs MUST/SHOULD-fältkontrakt.
5. \`apply_spec\`, \`auto_layout_canvas\`, \`validate_canvas_layout\`, \`delete_items\`, \`undo\` – Uppdatera ritduken atomärt med ortogonal A*-routing och validera att noder/etiketter inte överlappar.
6. \`set_lens\`, \`compare_pages\`, \`save_version\`, \`list_versions\`, \`restore_version\`, \`diff_page\`, \`get_canvas_preview\` – Aktivera arkitekturlinser, spara snapshots, jämför 2–10 flikar sida vid sida och granska renderad SVG.

### B. Produktområden, Matriser, Ingest & Livscykel
1. \`get_product_domain_portfolio\` & \`get_cross_domain_seams\` – Analysera rekursiva produktområden, ansvarstriangel, tvärdomän-skjuvning (\`A8-04\`) och delade förmågor/informationsdomäner (\`A8-05\`).
2. \`get_entra_sso_compliance\`, \`ingest_entra_applications\`, \`scan_repo_versions\`, \`sync_component_eol\`, \`scan_ecosystem_horizon_changes\` – Matcha Entra ID/SSO (härleder oberoende belägg för \`SAAS-IAM-001\`), skanna byggmanifester/molnruntimes och kör omvärldsradar.
3. \`get_matrix\` & \`get_data_quality\` – Generera korsmatriser (inkl. S/L/Ä \`app_x_information\`) samt kvalitets- och sigillrapporter.

### C. Zon 4 Förändringsstyrning, Upphandling & Evidensprövning
1. \`list_initiatives\`, \`list_intersections\`, \`get_initiative_overlap\`, \`get_derived_impact\`, \`propose_impacts\` – Analysera initiativportföljen, hotspots och härledd BFS-påverkan i 1–3 led.
2. \`get_procurement\`, \`list_requirement_libraries\`, \`get_requirements\`, \`compare_requirement_versions\` – Granska upphandlingens kravurval, versionsnotis, P23-jävsspärr och koncern-/molnkoncentration.
3. \`propose_requirements\`, \`propose_procurement_reviews\`, \`propose_candidate\`, \`propose_market_sounding\` – Föreslå kravurval (med dubblettkontroll), P24-omprövning vid rollbyte, isolerade utredningskandidater (\`vendorDomain\`) eller sammansatta marknadssonderingar med källklassade belägg.
4. \`get_decision_assessment\` & \`submit_decision_assessment\` – Läs och lämna in kravbedömningar mot referenslinjen (respekterar bekräftelseskydd och P23-jävsspärr).

### D. Frågeregister & Datakvalitetshävstång
1. \`list_questions\`, \`get_question_readiness\`, \`get_data_quality_leverage\` – Se vilka arkitekturfrågor (A1–A8, T1–T8) som är *Besvaras / Delvis / Blockerad* enligt \`>=50 %\`-regeln och vilket enskilt fält som har högst frågehävstång.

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
  ]
}
\`\`\`
`;

export const MODEL_GUIDE = `# Arkitekturmetamodell & Maskinella Klassningsregler (v2.0)

## Klassning och Zoner i Metamodellen (Beslut 1A & 1B, ADR 0025)

VIKTIGT: Objekttyperna \`System\` och \`Verksamhetsprodukt\` är permanent **avvecklade** för att garantera entydig maskinsortering:
- I stället för \`Verksamhetsprodukt\` bär **Förmåga (L1–L3)** direkt affärskritikalitet och avbrottskonsekvens, medan **Produktområde (Domän)** hanterar rekursiv organisatorisk och molntaggad portföljindelning (\`parentDomainId\`, \`cloudDomainTag\`).
- I stället för \`System\` används en platt, maskinverifierbar treklöver i Zon 2: **Applikation**, **Service** och **Komponent** (inga nästlade \`Applikation -> Applikation\`-träd).

### Zon 1: Verksamhet, Organisation & Förmåga
1. **Team (\`Team\` / \`team\`):** Agil leverans- eller plattformsenhet enligt Team Topologies (\`Stream-aligned\`, \`Platform\`, \`Enabling\`, \`Complicated-subsystem\`).
2. **Person (\`Person\` / \`person\`):** Styr- och granskningsroller (Informationsägare, Domänägare, Oberoende P23/P25-granskare). Platshållarnamn (\`TBD\`, \`Vakant\`) avvisas som skenägarskap.
3. **Produktområde / Domän (\`Produktomrade\` / \`productArea\`):** Bär \`parentDomainId\`, \`cloudDomainTag\`, \`costCenter\` och \`domainOwnerPersonId\`. Delade plattformsobjekt markeras med \`intentionallyCrossDomain: true\`.
4. **Förmåga (\`Formaga\` / \`capability\`):** Enhetlig L1–L3-hierarki (\`CHILD_OF\`) med automatisk uppåthärledning av \`REALISES\` samt direkt \`downtimeImpactPerHourSek\`.

### Zon 2: Applikationsportfölj, Integration & Leverantörskedja (Metamodell v2)
1. **Applikation (\`Applikation\` / \`application\`):** Självständigt avgränsad programvarulösning med deploy-tempo (\u03C4), de 5 LCM-axlarna (\`architectureState\`, \`portfolioAction\`, \`operationalState\`, \`lifecycleState\`, \`workState\`), molnneutrala skalor (\`deliveryModel\`, \`deployModel\`, \`technicalControl\`, \`technicalVisibility\`), \`domainId\` samt Entra ID-styrning (\`entraAppIds\`, \`accessOwnerTeamId\`, \`ssoStatus\`). Rena CMDB-/kodrepodetaljer (t.ex. \`gitRepoUrl\`, \`primaryLanguage\`, \`containerImage\`) lagras ej i APM Lens.
2. **Service / Glidlager (\`Service\` / \`applicationService\`):** Exponerat nätverks-/meddelandekontrakt (\`REST_API\`, \`gRPC\`, \`EventTopic\`, \`MCP_Tool\`, \`serviceKind\`, \`serviceTier\`, \`sloClass\`, \`owningApplicationId\`) som fungerar som glidlager i skjuvningsanalysen ($S = K \\cdot \\Delta\\tau$).
3. **Komponent (\`Komponent\` / \`component\`):** Återanvändbar logisk styrningsbyggsten (\`Language\`, \`Runtime\`, \`FrameworkLibrary\`, \`Tool\`, \`PlatformService\`, \`ProductModule\`, \`Other\`) som kopplas via **\`COMPOSED_OF\`** (*Består av*) eller **\`DEPENDS_ON\`** (*Använder*) och spåras mot \`endoflife.date\`. Inget godtyckligt krav på antal användare. Konkreta VM-/klusterinstanser hör hemma i CMDB.
4. **Integration (\`Integration\` / \`integration\`):** Konkret anrops-/dataflöde med kopplingsgrad $K$ och mellanled \`viaComponentIds\`.
5. **Produkt & Leverantör (\`Produkt\`, \`Leverantor\`):** Kommersiell programvaruförpackning kopplas via **\`COMMERCIALIZED_AS\`** / \`commercialProductId\` (\`0..1\`) — aldrig moln- eller OpenStack-hosting. \`Leverantor\` bär \`vendorDomain\` (normaliserad webbdomän, t.ex. \`vendor.example.org\` — strikt skild från \`Information.domain\`!), \`legalName\`, \`parentVendorId\`, \`infraOwnerId\` samt \`isCandidate\`.

### Zon 3: Data, Härledd Säkerhetsklass, S/L/Ä & Kvalitetssigill
- **Informationsobjekt (\`Information\` / \`information\`):** Äger informationsdomän \`domain\`, K-R-T (\`K1..K4\`, \`R1..R4\`, \`T1..T4\`), \`security\`, GDPR, Artikel 9 och NIS2. Informationskanter bär **S/L/Ä** (\`creates\`, \`reads\`, \`updates\`) där \`creates: true\` definierar System of Record.
- **Härledd säkerhetsklassning (\`deriveTechnicalObjectSecurity\`):** Tekniska objekt (\`Applikation\`, \`Service\`, \`Komponent\`, \`Integration\`) saknar direkt skrivbar \`security\` och ärver i stället högsta nivå (*high-water mark*) från kopplade \`Information\`-objekt (\`null\` om ingen klassad information är kopplad — aldrig uppfunnen \`Public\`).

### Zon 4: Initiativ, Upphandling & Evidensprövning
- **Initiativ & Upphandling:** Hanterar *Kampanj › Slag*, kravurval (\`Skall / Bör / Redogör\` med A14-motivering vid avsteg från katalogtyp), P23 självbedömningsspärr vid jäv, P24 automatisk omprövning vid rollbyte, P25 oberoende arkitekturgranskning samt kravbedömningar med källklass (\`Oberoende\`, \`Leverantörens\`, \`Egen\`).
`;

export const CLASSIFICATION_GUIDE = `# Organisations- och molnneutral klassningsguide (Metamodell v2)

Denna guide styr AI-agenter som klassificerar dokumentation, kodkataloger eller CMDB-export till APM Lens via MCP.

## 1. Treklöverns avgränsning (utan kund- eller molnlåsning)
- **Applikation:** Logisk, avgränsad programvarulösning som ger funktion till användare, verksamhet eller andra applikationer. Egen funktionell gräns, ansvarig och livscykel avgör; UI krävs inte (\`API\`/\`Worker\`/\`Batch\` är giltiga \`applicationType\`). \`API + worker\` i samma kodbas/funktionella ansvar = **1** \`Applikation\`; separat frontend/backend-driftsättning för samma lösning = fortfarande **1** \`Applikation\`. Ägande, \`deliveryModel\` (\`SaaS\`/\`CustomBuilt\`/\`PurchasedOnPrem\`/\`PaaSBased\`) och \`deployModel\` (t.ex. \`VM\` i OpenStack, \`ContainerApp\`, \`OnPremServer\`, \`SaaS\`) är attribut — inte typindelning. Aldrig en applikation: testdata, extern organisation, hårdvara/VM-CI, enbart API-kontrakt eller repo-intern hjälpklass.
- **Service:** Exponerat, konsumerbart tjänstekontrakt / glidlager (\`BusinessService\`, \`ApplicationService\`, \`TechnicalService\`, \`SharedPlatformService\`) med \`serviceType\`, \`serviceTier\`, \`sloClass\` och \`owningApplicationId\`. Skilj på kontraktet (\`Service\`) och koden som realiserar det (\`Applikation\`).
- **Komponent:** Återanvändbar logisk styrningsbyggsten (\`Language\`, \`Runtime\`, \`FrameworkLibrary\`, \`Tool\`, \`PlatformService\`, \`ProductModule\`, \`Other\`) för EOL-/standardiseringsstyrning — ej driftinstans eller transitivt hjälpbibliotek. Skilj på **\`COMPOSED_OF\`** (*Består av*, intern uppbyggnad) och **\`DEPENDS_ON\`** (*Använder*, delat plattformsberoende).
- **Produkt vs Leverantor:** Kommersiell licens-/programvaruförpackning kopplas via **\`COMMERCIALIZED_AS\`** (\`commercialProductId\`, \`0..1\`). OpenStack-, Kubernetes- eller annan moln-/infrahosting är *aldrig* applikationens kommersiella produkt. \`Leverantor\` bär juridisk identitet och normaliserad \`vendorDomain\` (ex. \`vendor.example.org\`).

## 2. Härledd säkerhet, technicalControl, CMDB-gräns & Fynd
- **Härledd säkerhetsklassning:** Föreslå *aldrig* \`security\` eller \`confidentiality\` direkt på \`Applikation\`, \`Service\`, \`Komponent\` eller \`Integration\`. Säkerhetsklass härleds strikt via \`deriveTechnicalObjectSecurity\` från kopplade \`Information\`-objekt (\`null\` när koppling saknas).
- **Respektera \`technicalControl\`:** Vid \`technicalControl: "None"\` (t.ex. extern SaaS) får agenten inte hitta på \`techDebt\`, \`developedByTeamId\`, \`operatedByTeamId\` eller intern \`COMPOSED_OF\`-komponentnedbrytning.
- **CMDB-gräns:** Lämna VM-noder, byggpipelines, \`gitRepoUrl\`, \`containerImage\` och språkspecifika inventariefält till CMDB-verktyget (koppla ev. via \`externalKey\`).
- **Fynd-principen:** Om underlaget är tvetydigt eller inte passar rent i treklövern ska agenten rapportera ett strukturerat **Fynd** till människan (med \`evidenceLevel\`, \`confidence\` och källcitat) i stället för att tvinga in eller gissa objekt och defaults.

Använd alltid \`get_proposable_fields\` för att läsa exakta stängda \`options\` före \`propose_field_value\` (\`dryRun: true\` som standard).
`;
