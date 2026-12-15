# free-apm-tool (v2.0)

> **Free Enterprise Architecture (EA) & Application Portfolio Management (APM) Platform**
> En samlad plattform för kollaborativ arkitekturmodellering (**EA Studio**), evidensbaserad portfölj- och förändringsstyrning (**APM Lens**) samt autonom AI-samverkan via **Model Context Protocol (MCP)**. Drivs av en modulär Node.js/Express-backend, React 19 + Vite 8 med code-splitting, GCP Cloud Run, Firestore, Neo4j och Yjs WebSockets.

🌐 **Live Production Deployment:** [https://free-apm-app-w7fsmra4yq-ew.a.run.app](https://free-apm-app-w7fsmra4yq-ew.a.run.app)
📐 **Teknisk Arkitekturdokumentation:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

---

## 🏛️ Systemets Huvudmoduler

### 1. EA Studio (Kollaborativ Whiteboard, A*-Routing & Datadrivna Linser)
* **Realtidssamarbete:** Byggt på Yjs WebSockets med strikt flikisolering (`${boardId}-${pageId}`), sessionsverifiering och cirkulärreferens-säker serialisering.
* **Ortogonal A*-Routing & Etikettplacering:** Kollisionsmedveten A*-vägsökning runt hinder på ritduken samt överlappsfri placering av relationsetiketter i både interaktiv vy och SVG-export.
* **9 Datadrivna Arkitekturlinser:** Färglägger ritdukens element dynamiskt utifrån live-grafdata inklusive inbäddad teckenförklaring vid SVG-export:
  * `standard`, `time`, `lifecycle`, `tempo`, `seal`, `dataclass`, `deviation`, **`domain`** (kategorisk Produktområdeslins) samt parametriserad **`initiative`** (inkl. beslutsalternativ).
* **Flikjämförelse, Snapshots & Grafexpansion:** Jämför 2–10 flikar sida vid sida (*Nuläge / Omställning / Målbild / Alternativ A–B*), spara och diffa oföränderliga versionsögonblicksbilder samt expandera en nod 1 hopp direkt ur APM-grafen.

### 2. APM Lens (4-Zons Metamodell, Skjuvningsanalys & Förändringsstyrning)
Metamodellen är uppdelad i **11 kanoniska objekttyper** över fyra zoner (pensionerade samlingsbegrepp som `System` och `Verksamhetsprodukt` är ersatta av maskinverifierbara primitiv enligt Beslut 1A & 1B):

* **Zon 1 – Verksamhet, Organisation & Produktområden (`Produktomrade`, `Formaga`, `Team`, `Person`):**
  * Rekursiv produktområdeshierarki (`parentDomainId`) med upprullning av applikationer/servicar/förmågor, ansvarstriangel, tvärdomän-skjuvning (`A8-04`), Conway-överlapp (`A8-05`) och hygienkö som skiljer äkta områdeslösa objekt från medvetet delade plattformskomponenter (`intentionallyCrossDomain`, `A8-08`).
  * Förmågehierarki L1–L3 med automatisk uppåthärledning av `REALISES` och direkt avbrottskonsekvens i SEK/h.
* **Zon 2 – Platt exekveringstreklöver & Leverantörskedja (`Applikation`, `Service`, `Komponent`, `Integration`, `Produkt`, `Leverantor`):**
  * Polymorf Shearing Layers-motor ($S = K \cdot |\log_{10}(\tau_a) - \log_{10}(\tau_b)|$) där `Service` utgör kontraktsbundet glidlager och `Komponent` spårar delad plattform ($\ge 2$ konsumenter) samt teknisk livscykel.
  * 24-månaders (8 kvartals) livscykelhorisont mot `endoflife.date`, proaktiv AI-omvärldsradar (Horizon Scanning) samt koncern- och molnkoncentrationsanalys (`parentVendorId`, `infraOwnerId`, `vendorDomain`).
  * **Maskinell Ingest:** Microsoft Entra ID / SSO-matchning (`entraAppIds`, `accessOwnerTeamId`, härlett oberoende belägg för `SAAS-IAM-001`) samt manifest- och molnruntime-skanner (`package.json`, `.csproj`, `pom.xml`, `pyproject.toml`, `Dockerfile`, Cloud Run/K8s JSON).
* **Zon 3 – Data, Kvalitetssigill & Frågehävstång (`Information`):**
  * K-R-T-klassning (`K1..K4`, `R1..R4`, `T1..T4`), GDPR/Art. 9/NIS2 samt **S/L/Ä-matris** (`creates`, `reads`, `updates`) med dubbelmasterdetektering och full Neo4j-persistens.
  * **180-dagars Kvalitetssigill** med automatisk sigillbrytare vid topologi-, kritikalitets- eller EOL-ändring.
  * **Beräknat Frågeregister (`>=50 %`-regeln) & Frågehävstång:** Frågestatus (*Besvaras / Delvis / Blockerad*) beräknas live ur fälttäckning (exkl. platshållarägare och obefordrade kandidater) och rangordnar vilken enskild fältinsats som låser upp flest arkitekturfrågor.
* **Zon 4 – Initiativ, Upphandling & Evidensprövning:**
  * Förändringsportfölj (*Kampanj › Slag*), skärningspunkter (hotspots), 1–3 leds BFS-påverkan och fryst kravbild.
  * Upphandlingsarbetsyta med kravurval (`Utkast -> Fryst -> Granskat`), A14-motiveringstvång, **P23 självbedömningsspärr** (HTTP `409` vid jäv), **P24 automatisk omprövning vid rollbyte**, **P25 oberoende arkitekturgranskning**, isolerade utredningskandidater (`isCandidate`) med envägsbefordran, evidensmatris med referenslinje (`↑/↓/=`) samt 4-flikig OpenXML `.xlsx` RFI-export.

### 3. AI Governance & MCP Server (52 Verktyg)
Exponerad via JSON-RPC 2.0 på `POST /api/mcp` (samt kataloginspektion via `GET /api/mcp`). Alla muterande agentverktyg stödjer `dryRun: true` och går genom tvåstegsgranskning (Human-in-the-Loop) med avslags-ignoreringslista:

| Kategori | Exempel på MCP-verktyg (totalt 52 st) |
| :--- | :--- |
| **Metamodell & EA Studio (17 st)** | `get_agent_guide`, `get_model_guide`, `get_vocabulary`, `list_boards`, `get_page`, `describe_page`, `apply_spec`, `find_apm`, `compare_apm`, `undo`, `propose_field_value`, `validate_canvas_layout`, `auto_layout_canvas`, `get_canvas_preview`, `set_lens`, `compare_pages`, `list_versions`, `save_version`, `restore_version`, `diff_page`, `delete_items` |
| **Portföljmatriser, Livscykel & Radar (4 st)** | `get_matrix`, `get_data_quality`, `sync_component_eol`, `scan_ecosystem_horizon_changes` |
| **Maskinell Ingest & Produktområden (5 st)** | `get_entra_sso_compliance`, `ingest_entra_applications`, `scan_repo_versions`, `get_product_domain_portfolio`, `get_cross_domain_seams` |
| **Zon 4 Initiativ, Upphandling & Evidens (17 st)** | `list_initiatives`, `list_intersections`, `get_initiative_overlap`, `get_derived_impact`, `list_requirement_libraries`, `get_requirements`, `compare_requirement_versions`, `list_proposals`, `propose_relation`, `propose_object`, `propose_impacts`, `get_procurement`, `propose_requirements`, `propose_procurement_reviews`, `propose_candidate`, `propose_market_sounding` *(alias: `propose_sondering`)*, `get_decision_assessment`, `submit_decision_assessment` |
| **Frågeregister & Kontraktsmallar (4 st)** | `list_questions`, `get_question_readiness`, `get_data_quality_leverage`, `get_contract_template` |

---

## 🤖 Developer & AI Agent Guardrails

Vid all vidareutveckling gäller följande arkitekturregler:

1. **Bimodal / Hybrid Safety:**
   * Samtliga grafoperationer (Neo4j via `neo4jEdgeMapper.ts`), whiteboards (Firestore `boards`) och domäntillstånd (Firestore `apm_domain_state` via `statePersistence.ts`) **måste** fungera helt offline med automatisk, kraschfri failover till In-Memory om molndatabaser saknas eller kastar fel.
2. **Entydig Datamodell & Kantpersistens:**
   * Använd endast de 11 kanoniska `EAObjectType` i `backend/src/types/coreTypes.ts` (återinför aldrig `System` eller `Verksamhetsprodukt`).
   * Håll `Information.domain` (informationsdomän) strikt separerad från `Leverantor.vendorDomain` (normaliserad webbdomän, med `resolveVendorDomain`-fallback för äldre payloads).
   * Alla Neo4j-kantfrågor ska gå via `neo4jEdgeMapper.ts` så att S/L/Ä (`creates`, `reads`, `updates`) och `viaComponentIds` bevaras.
3. **Modulära Routers & Centraliserad API-klient:**
   * Nya REST-endpoints läggs i domänroutrar under `backend/src/routes/`, inte direkt i `backend/src/index.ts`.
   * I frontend importeras `getApiUrl` och `getAuthHeaders` alltid från `frontend/src/apm-lens/apiClient.ts` (inga lokala kopior).
4. **Yjs State Synchronization & Flikisolering:**
   * Använd alltid `sanitizeNodeForYjs` / `sanitizeEdgeForYjs` före skrivning till Yjs, undvik `.has()` på `Y.Map`, isolera rum per `${activeBoardId}-${activePageId}` och filtrera lokala transaktioner (`if (event.transaction.local) return;`).

---

## 🛠️ Lokal Utveckling, Tester & CI/CD

### Snabbstart
```bash
# 1. Installera beroenden
npm --prefix backend install
npm --prefix frontend install

# 2. Kör automatiserad testsvit + lint + typkontroll
npm --prefix backend test
npm --prefix frontend test

# 3. Bygg produktionspaket (code-splittad frontend + kompilerad backend)
npm --prefix frontend run build
npm --prefix backend run build

# 4. Starta lokalt på http://localhost:8080 (In-Memory fallback aktiveras automatiskt utan .env)
cd backend && NODE_ENV=production npm start
```

### Automatiserad Testsvit & GitHub Actions-pipeline (`.github/workflows/deploy.yml`)
* **Backend (`npm --prefix backend test`):** Kompilerar med `tsc` och exekverar 8 domäntestsviter (20+ tester med Node 20 `node --test`) över ontologi, skjuvningssömmar, livscykel/sigill, produktområden, Entra/manifest-ingest, Zon 4 upphandling/P23/P24/XLSX, frågeregister/hävstång, Neo4j-kantmappning, bimodal persistens samt MCP/A*-routing.
* **Frontend (`npm --prefix frontend test`):** Kör `oxlint`, `tsc -b` samt strukturella arkitekturtester (`node --test tests/*.test.mjs`).
* **CI/CD:** Varje Pull Request och push till `main` måste passera jobbet `verify-and-test` innan `deploy-production` bygger Docker-imagen, applicerar Terraform (skyddad av `concurrency: gcp-production-deploy`) och rullar ut till Google Cloud Run.

---

## ⚖️ Licens
Licensierad under **GNU General Public License v3.0 (GPL-3.0)**. Se [LICENSE](LICENSE).
