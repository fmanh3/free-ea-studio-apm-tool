export const AGENT_GUIDE = `# EA-Studio & APM Lens v2.0 — Guide för Autonoma Arkitekturagenter

EA-Studio och APM Lens utgör en sammanhängande plattform för enterprise-arkitektur, portföljstyrning och evidensbaserade teknikbeslut. Människor arbetar i webbgränssnittet och AI-agenter via dessa 52 MCP-verktyg mot samma kanoniska graf och rittavlor.

## Grundläggande principer
- **Människan äger baslinjen (Human-in-the-Loop):** Muterande förslags- och ingestverktyg körs med \`dryRun: true\` som standard och lägger vid skarpt anrop (\`dryRun: false\`) strukturerade förslag i granskningskön (\`list_proposals\`), där tidigare avslagna \`dedupKey\`s respekteras automatiskt.
- **Tavlor (Boards), Flikar (Pages) & Linser:** En rittavla har en eller flera flikar (\`current\`, \`transition\`, \`target\`) och kan färgläggas med 9 datadrivna linser via \`set_lens\` eller \`get_canvas_preview\` (\`standard\`, \`time\`, \`lifecycle\`, \`tempo\`, \`seal\`, \`dataclass\`, \`deviation\`, \`domain\`, \`initiative\`).
- **Kanoniska APM-objekt:** Objekt knutna till APM-registret bär \`[APM]\`-märket och hämtar metadata ur de 11 kanoniska objektkorgarna.

## Verktygsgrupper och Arbetsslingor för Agenter

### A. Visuell Modellering i EA Studio
1. \`list_boards\`, \`get_page\`, \`describe_page\` – Kartlägg befintliga rittavlor och flikar.
2. \`find_apm\` & \`get_contract_template\` – Sök kanoniska objekt och läs MUST/SHOULD-fältkontrakt.
3. \`apply_spec\`, \`auto_layout_canvas\`, \`validate_canvas_layout\`, \`delete_items\`, \`undo\` – Uppdatera ritduken atomärt med ortogonal A*-routing och validera att noder/etiketter inte överlappar.
4. \`set_lens\`, \`compare_pages\`, \`save_version\`, \`list_versions\`, \`restore_version\`, \`diff_page\`, \`get_canvas_preview\` – Aktivera arkitekturlinser, spara snapshots, jämför 2–10 flikar sida vid sida och granska renderad SVG.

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

## Klassning och Zoner i Metamodellen (Beslut 1A & 1B)

VIKTIGT: Objekttyperna \`System\` och \`Verksamhetsprodukt\` är permanent **avvecklade** för att garantera entydig maskinsortering:
- I stället för \`Verksamhetsprodukt\` bär **Förmåga (L1–L3)** direkt affärskritikalitet och avbrottskonsekvens, medan **Produktområde (Domän)** hanterar rekursiv organisatorisk och molntaggad portföljindelning (\`parentDomainId\`, \`cloudDomainTag\`).
- I stället för \`System\` används en platt, maskinverifierbar treklöver i Zon 2: **Applikation**, **Service** och **Komponent** (inga nästlade \`Applikation -> Applikation\`-träd).

### Zon 1: Verksamhet, Organisation & Förmåga
1. **Team (\`Team\` / \`team\`):** Agil leverans- eller plattformsenhet enligt Team Topologies (\`Stream-aligned\`, \`Platform\`, \`Enabling\`, \`Complicated-subsystem\`).
2. **Person (\`Person\` / \`person\`):** Styr- och granskningsroller (Informationsägare, Domänägare, Oberoende P23/P25-granskare). Platshållarnamn (\`TBD\`, \`Vakant\`) avvisas som skenägarskap.
3. **Produktområde / Domän (\`Produktomrade\` / \`productArea\`):** Bär \`parentDomainId\`, \`cloudDomainTag\`, \`costCenter\` och \`domainOwnerPersonId\`. Delade plattformsobjekt markeras med \`intentionallyCrossDomain: true\`.
4. **Förmåga (\`Formaga\` / \`capability\`):** Enhetlig L1–L3-hierarki (\`CHILD_OF\`) med automatisk uppåthärledning av \`REALISES\` samt direkt \`downtimeImpactPerHourSek\`.

### Zon 2: Applikationsportfölj, Integration & Leverantörskedja
1. **Applikation (\`Applikation\` / \`application\`):** Självständigt driftsättningsbar exekveringsenhet med deploy-tempo (\u03C4), TIME-beslut, \`domainId\` samt Entra ID-styrning (\`entraAppIds\`, \`accessOwnerTeamId\`, \`ssoStatus\`).
2. **Service / Glidlager (\`Service\` / \`applicationService\`):** Exponerat nätverks-/meddelandekontrakt (\`REST_API\`, \`gRPC\`, \`EventTopic\`, \`MCP_Tool\`) som fungerar som glidlager i skjuvningsanalysen ($S = K \\cdot \\Delta\\tau$).
3. **Komponent (\`Komponent\` / \`component\`):** Delad plattformstjänst ($\\ge 2$ konsumenter) eller livscykelspårad runtime/byggsten mot \`endoflife.date\`. **1:1-exkludering:** Privat databas/kö som enbart tillhör 1 applikation skapas aldrig som egen \`Komponent\`.
4. **Integration (\`Integration\` / \`integration\`):** Konkret anrops-/dataflöde med kopplingsgrad $K$ och mellanled \`viaComponentIds\`.
5. **Produkt & Leverantör (\`Produkt\`, \`Leverantor\`):** Bär \`vendorDomain\` (normaliserad webbdomän, t.ex. \`stripe.com\` — strikt skild från \`Information.domain\`!), \`legalName\`, koncernkedja \`parentVendorId\`, molnberoende \`infraOwnerId\` samt \`isCandidate\` för isolerade utredningskandidater.

### Zon 3: Data, S/L/Ä & Kvalitetssigill
- **Informationsobjekt (\`Information\` / \`information\`):** Äger informationsdomän \`domain\`, K-R-T (\`K1..K4\`, \`R1..R4\`, \`T1..T4\`), GDPR, Artikel 9 och NIS2. Informationskanter bär **S/L/Ä** (\`creates\`, \`reads\`, \`updates\`) där \`creates: true\` definierar System of Record.

### Zon 4: Initiativ, Upphandling & Evidensprövning
- **Initiativ & Upphandling:** Hanterar *Kampanj › Slag*, kravurval (\`Skall / Bör / Redogör\` med A14-motivering vid avsteg från katalogtyp), P23 självbedömningsspärr vid jäv, P24 automatisk omprövning vid rollbyte, P25 oberoende arkitekturgranskning samt kravbedömningar med källklass (\`Oberoende\`, \`Leverantörens\`, \`Egen\`).
`;
