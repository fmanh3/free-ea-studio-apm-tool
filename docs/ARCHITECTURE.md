# Arkitekturdokumentation — `free-apm-tool` (v2.0)

Detta dokument beskriver modulindelning, datamodell, bimodal persistens samt flöden för mänsklig granskning (Human-in-the-Loop) och CI/CD i `free-apm-tool`.

---

## 1. Modulär Lagerarkitektur

Systemet är organiserat i fyra strikt separerade skikt så att domänlogik kan testas deterministiskt utan databas- eller HTTP-beroenden:

```mermaid
flowchart TD
  subgraph Client["Frontend (React 19 + Vite 8 Code-Splitting)"]
    App["App.tsx (SSO + Lazy Shell)"]
    Studio["EaStudioApp.tsx + vendor-canvas chunk"]
    Apm["ApmLensApp.tsx + 9 Lazy Domain Views"]
    ApiClient["apm-lens/apiClient.ts + sharedDtoTypes.ts"]
    App --> Studio
    App --> Apm
    Studio --> ApiClient
    Apm --> ApiClient
  end

  subgraph Transport["Transport & Routing Layer (backend/src)"]
    Index["index.ts (Auth, Graph CRUD, Yjs WS Upgrade)"]
    R1["routes/stewardshipAndLifecycleRoutes.ts"]
    R2["routes/zon4AndProposalsRoutes.ts"]
    R3["routes/domainIngestAndQualityRoutes.ts"]
    Mcp["mcp/mcpServer.ts + mcp/toolDefinitions.ts (52 tools)"]
    Index --> R1
    Index --> R2
    Index --> R3
    Index --> Mcp
  end

  subgraph Engines["Pure Domain Engines (backend/src/services)"]
    E1["Ontologi & Sömmar: seedLandscape, seamsEngine, capabilityRealisation, productDomainEngine"]
    E2["Förvaltning & Ingest: sealEngine, lifecycleEngine, horizonEngine, entraIngestEngine, versionDiscoveryEngine"]
    E3["Zon 4 & Beslut: initiativesEngine, requirementsEngine, procurementEngine, assessmentEngine, proposalsEngine, xlsxExporter"]
    E4["Kvalitet & Canvas: dataQualityEngine, questionRegistryEngine, matrixEngine, lensesEngine, eaWorkspaceEngine, canvasRouting"]
  end

  subgraph Persistence["Bimodal Persistence Layer"]
    NeoMapper["neo4jEdgeMapper.ts -> Neo4j AuraDB / In-Memory Graph"]
    StatePers["statePersistence.ts -> Firestore apm_domain_state / Memory Mirror"]
    BoardsPers["Firestore boards + Yjs Rooms / In-Memory Boards"]
  end

  ApiClient -->|REST & WS| Index
  R1 --> E2
  R1 --> E4
  R2 --> E3
  R3 --> E1
  R3 --> E2
  R3 --> E4
  Mcp --> E1
  Mcp --> E2
  Mcp --> E3
  Mcp --> E4
  Index --> NeoMapper
  Index --> BoardsPers
  E2 --> StatePers
  E3 --> StatePers
```

---

## 2. Kanonisk 4-Zons Datamodell (`coreTypes.ts`)

För att förhindra "spaghetti-objekt" är `EANode` i `backend/src/types/coreTypes.ts` komponerad av tydliga domängränssnitt över 11 kanoniska `EAObjectType`:

| Zon | Objekttyper (`EAObjectType`) | Nyckelattribut & Designbeslut |
| :--- | :--- | :--- |
| **Zon 1: Verksamhet & Domän** | `Produktomrade`, `Formaga`, `Team`, `Person` | `Produktomrade` stöder rekursiv `parentDomainId` och `cloudDomainTag`. `Formaga` (L1–L3) bär `criticality` och `downtimeImpactPerHourSek` med automatisk uppåthärledning av `REALISES`. |
| **Zon 2: Exekvering & Leverantör** | `Applikation`, `Service`, `Komponent`, `Integration`, `Produkt`, `Leverantor` | Platt treklöver (`Applikation` får aldrig nästlas i `Applikation`). Privata 1:1-resurser exkluderas som `Komponent` (Beslut 1A). `Leverantor` använder **`vendorDomain`** (skilt från `Information.domain`) samt `parentVendorId` och `infraOwnerId`. |
| **Zon 3: Information & Sigill** | `Information` + `EAEdge` (S/L/Ä) | `Information` äger `domain` (informationsdomän), K-R-T (`K1..K4`, `R1..R4`, `T1..T4`), GDPR/Art. 9/NIS2. `EAEdge` bär `creates`, `reads`, `updates` och `viaComponentIds` hela vägen genom `neo4jEdgeMapper.ts`. |
| **Zon 4: Initiativ & Evidens** | Domänentiteter i `initiativesEngine`, `procurementEngine`, `assessmentEngine` | Kampanj › Slag, kravbiblioteksversioner, upphandlingskravurval (`Utkast -> Fryst -> Granskat`), P23/P24/P25-vakter, isolerade kandidater (`isCandidate`) samt kravbedömningar med källklass (`Oberoende / Leverantörens / Egen`). |

---

## 3. Bimodal Persistens & Scale-to-Zero-Säkerhet

Cloud Run skalar ned instanser till noll vid inaktivitet. Systemet kombinerar molnpersistens med nolltolerans mot driftavbrott (Regel 1):

1. **Grafdata (`Neo4j` ↔ `graphNodesDb` / `graphEdgesDb`):**
   * `neo4jEdgeMapper.ts` garanterar att samtliga Cypher-läsningar och skrivningar bevarar `coupling`, `kontrakt`, `drag`, `creates`, `reads`, `updates` och `viaComponentIds` samt matchar relationer på `{id: $id}`. Om Neo4j saknas sker transparent växling till minnesgrafen.
2. **Domäntillstånd (`Firestore apm_domain_state` ↔ `memoryMirror`):**
   * `statePersistence.ts` persisterar sex domänslices (`initiatives`, `procurements`, `assessments`, `proposals`, `lifecycle`, `horizon`) till Firestore vid mutation och hydrerar dem automatiskt vid serverstart. Vid lokal utveckling eller Firestore-fel fortsätter tjänsten utan avbrott mot minnesspegeln.

---

## 4. Human-in-the-Loop & Styrningsflöde

```mermaid
sequenceDiagram
  participant Agent as AI Agent / Ingest Scanner
  participant MCP as MCP / REST API (dryRun default)
  participant Queue as proposalsEngine + IgnoreList
  participant Arch as Arkitekt / Oberoende Granskare
  participant Graph as Graph & Domain Stores

  Agent->>MCP: propose_* / ingest_* (dryRun: true)
  MCP-->>Agent: Konsekvensrapport, dubblett- & P23-jävsvarningar
  Agent->>MCP: propose_* (dryRun: false)
  MCP->>Queue: Köa förslag (filtrerar bort avslagna dedupKeys)
  Arch->>Queue: Granska & Besluta (Accept / Reject)
  alt Avslaget
    Queue->>Queue: Spara dedupKey i avslags-ignoreringslistan
  else Accepterat
    Queue->>Graph: Verkställ i Graf / Upphandling / Initiativ
    Graph->>Graph: Ev. stämpelbrott (sealEngine) eller P24 rollbytesprövning
  end
```

---

## 5. Språk- & Namngivningsstandard (Ubiquitous Language)

* **Programmatiska identifierare på konsekvent engelska (`#129`, `#135`):**
  * Alla JSON-fältnamn i REST-DTO:er, TypeScript-gränssnitt och MCP-verktygsscheman ska namnges på engelska (t.ex. `propose_market_sounding`, `vendorDomain`, `contract`, `move`, `unlinkedRows`, `deliveryForms`, `requirementSelectionState`, `requirementType`, `typeOverrideRationale`, `referenceOptionId`, `observations`, `value`, `status`, `action`, `evidence`, `sourceClass`, `savedCount`, `retainedConfirmedKeys`).
  * Tidigare svenskspråkiga JSON-nycklar exponeras endast som bakåtkompatibla alias så att äldre skript eller sparade snapshots aldrig bryts.
* **Gränssnittstexter & Kanoniska Domänvärden på svenska:**
  * Användargränssnittet, rapporttexter och etablerade svenska domänvärden (t.ex. `Uppfyllt / Delvis / Ej uppfyllt`, `Skall / Bör / Redogör`, `Oberoende / Leverantörens / Egen`, samt de 11 kanoniska objekttypetiketterna i `EAObjectType`) hålls på svenska.

---

## 6. Kvalitetssäkring, Säkerhet & CI/CD-grindar

* **Säkerhet & Runtime-härdning (`backend/src/services/securityEngine.ts` + `index.ts`):**
  * `SESSION_SECRET` är strikt frikopplad från lösenord (kryptografisk nyckel via GitHub Secrets/Cloud Run), lösenord och `MCP_API_KEY` valideras med `crypto.timingSafeEqual` över SHA-256, och `/api/auth/*` skyddas av IP-baserad rate-limiting.
  * Express körs utan `x-powered-by`, med säkerhetsheaders (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`), origin-kontrollerad CORS, `2mb` JSON-gräns, fältvitlistning mot mass-assignment samt kontrollerad `SIGTERM`-stängning av HTTP, Yjs WebSockets (`1001`) och Neo4j (`disableLosslessIntegers: true`).
* **Container & IaC Best Practices (`Dockerfile`, `terraform/main.tf`):**
  * Multi-stage Docker-bygget använder deterministiska `npm ci` / `npm ci --omit=dev`, körs som icke-privilegierad användare (`USER node`) och exponerar en inbyggd `HEALTHCHECK` mot `/healthz`.
  * Cloud Run konfigureras i Terraform med immutabla `${{ github.sha }}`-avbildstaggar, `startup_probe` & `liveness_probe` mot `/healthz`, `maxScale`-kostnadsskydd och `sensitive = true`-variabler utan klartexthemligheter i versionshanterad kod.
* **Enhetstester & Täckning (`backend/src/__tests__/*.test.ts`):** Varje domän- och säkerhetsmotor verifieras isolerat med Node 20:s inbyggda testrunner (`npm --prefix backend test` samt `--experimental-test-coverage` i CI).
* **Statisk analys, nollberoende kalkylblad & buntkontroll (`frontend`):** `oxlint`, strikt TypeScript (`"strict": true`, `tsc -b`), `<WorkspaceErrorBoundary>` runt lazy-vyer, autentiserad Blob-nedladdning för `.xlsx`, nollberoende webbstandard-codec (`spreadsheetCodecCore.mjs` för `.ods`/`.xlsx` utan sårbara externa Excel-paket) samt modulär code-splitting i `vite.config.ts`.
* **DevSecOps & CI/CD-grindar (`.github/workflows/deploy.yml`, `codeql.yml`, `dependabot.yml`):**
  1. `verify-and-test`: `npm ci` (med npm-cache), `oxlint --deny-warnings` över `backend/src`, Node 20-täckningsrapport i `$GITHUB_STEP_SUMMARY`, frontendtest/bygge samt `terraform fmt -check` & `terraform validate`.
  2. `security-gate` & `CodeQL`: GitHub CodeQL (`javascript-typescript` + `actions`, `security-extended`), `dependency-review-action`, `npm audit --omit=dev --audit-level=high`, Gitleaks MIT hemlighetsscanning, `hadolint`, Aqua Trivy `config` (IaC) & `image` (`CRITICAL,HIGH`), `zizmor` workflow-audit, 40-teckens commit-SHA-pinning på samtliga Actions samt automatiska Dependabot-uppdateringar.
  3. `deploy-production`: körs enbart när både `verify-and-test` och `security-gate` är gröna på `main`, skannar byggd container med Trivy **före** push till Artifact Registry och rullar ut immutabel `:${{ github.sha }}` via Terraform under `concurrency: { group: gcp-production-deploy, cancel-in-progress: false }`.
