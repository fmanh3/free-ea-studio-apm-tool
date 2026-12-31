# Arkitekturdokumentation — `free-apm-tool` (v2.0)

Detta dokument beskriver modulindelning, datamodell, datalagring i PostgreSQL och felhantering samt flöden för mänsklig granskning (Human-in-the-Loop) och CI/CD i `free-apm-tool`. Se även [arkitekturbesluten (ADR)](adr/README.md).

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
    App["app.ts + server.ts (Composition & WS Upgrade)"]
    RAuth["routes/authRoutes.ts (Modul 7: Auth & Probes)"]
    RGraph["routes/graphRoutes.ts (Modul 1 & 2: Graf & Portfölj)"]
    RWork["routes/workspaceRoutes.ts (Modul 5 & 6: EA Studio & MCP)"]
    R1["routes/stewardshipAndLifecycleRoutes.ts (Modul 2 & 3)"]
    R2["routes/governanceRoutes.ts (Modul 3: Granskningskö)"]
    R3["routes/initiativesAndRequirementsRoutes.ts (Modul 4A: Initiativ & Krav)"]
    R3B["routes/procurementRoutes.ts (Modul 4B: Upphandling & Evidens)"]
    R4["routes/domainIngestAndQualityRoutes.ts (Modul 1–3: Domän & Kvalitet)"]
    Mcp["mcp/mcpServer.ts + mcp/handlers/* (52 tools)"]
    App --> RAuth
    App --> RGraph
    App --> RWork
    App --> R1
    App --> R2
    App --> R3
    App --> R3B
    App --> R4
    RWork --> Mcp
  end

  subgraph Engines["Pure Domain Engines (backend/src/services)"]
    E1["Ontologi & Sömmar: seedLandscape, seamsEngine, capabilityRealisation, productDomainEngine"]
    E2["Förvaltning & Ingest: sealEngine, lifecycleEngine, horizonEngine, entraIngestEngine, versionDiscoveryEngine"]
    E3["Zon 4 & Beslut: initiativesEngine, requirementsEngine, procurementEngine, assessmentEngine, proposalsEngine, xlsxExporter"]
    E4["Kvalitet & Canvas: dataQualityEngine, questionRegistryEngine, matrixEngine, lensesEngine, eaWorkspaceEngine, canvasRouting"]
  end

  subgraph Persistence["PostgreSQL Persistence Layer (ADR 0003 / 0004 / 0021)"]
    GraphRepo["graphRepo (ea_nodes JSONB + ea_edges)"]
    PortRepo["portfolioRepo (lifecycle, replacements, horizon)"]
    GovRepo["governanceRepo (proposals, audit_events, seals)"]
    TransRepo["transformationRepo (initiatives, procurements, assessments)"]
    WorkRepo["workspaceRepo (folders, boards, page_versions)"]
    SessRepo["sessionRepo (user_sessions)"]
    PgDb[("PostgreSQL 16+ (ACID + JSONB + WITH RECURSIVE)")]
    GraphRepo --> PgDb
    PortRepo --> PgDb
    GovRepo --> PgDb
    TransRepo --> PgDb
    WorkRepo --> PgDb
    SessRepo --> PgDb
  end

  ApiClient -->|REST & WS| App
  R1 --> E2
  R1 --> E4
  R2 --> E3
  R4 --> E1
  R4 --> E2
  R4 --> E4
  Mcp --> E1
  Mcp --> E2
  Mcp --> E3
  Mcp --> E4
  RGraph --> GraphRepo
  RWork --> WorkRepo
  RAuth --> SessRepo
  Mcp --> WorkRepo
  E2 --> PortRepo
  E2 --> GovRepo
  E3 --> GovRepo
  E3 --> TransRepo
```

---

## 2. Kanonisk 4-Zons Datamodell (`coreTypes.ts`)

För att förhindra "spaghetti-objekt" är `EANode` i `backend/src/types/coreTypes.ts` komponerad av tydliga domängränssnitt över 11 kanoniska `EAObjectType`:

| Zon | Objekttyper (`EAObjectType`) | Nyckelattribut & Designbeslut |
| :--- | :--- | :--- |
| **Zon 1: Verksamhet & Domän** | `Produktomrade`, `Formaga`, `Team`, `Person` | `Produktomrade` stöder rekursiv `parentDomainId` och `cloudDomainTag`. `Formaga` (L1–L3) bär `criticality` och `downtimeImpactPerHourSek` med automatisk uppåthärledning `L3→L1` av `REALISES` (`Applikation`, `Service`, `Komponent` + valfri `Produkt`) samt valfritt teamansvar ([ADR 0008](adr/0008-uppatharledning-av-realises.md), [ADR 0026](adr/0026-formagekarta-och-beraknad-time-livscykel.md)). |
| **Zon 2: Exekvering & Leverantör** | `Applikation`, `Service`, `Komponent`, `Integration`, `Produkt`, `Leverantor` | Platt treklöver (`Applikation` får aldrig nästlas i `Applikation`) med 5 ortogonala LCM-axlar, förändringsdriven `TIME`/`architectureState`-beräkning med explicit överstyrningsmetadata, molnneutrala skalor, skarp CMDB-gräns och gemensamma `ProvenanceFields`. Logisk `Komponent` kopplas via `COMPOSED_OF` eller `DEPENDS_ON` och stöder medveten granskning i `technical_relation_reviews` ([ADR 0006](adr/0006-beslut-1a-platt-exekveringstreklover.md), [ADR 0025](adr/0025-treklover-cmdb-grans-lcm-och-proveniens.md), [ADR 0026](adr/0026-formagekarta-och-beraknad-time-livscykel.md)). `Leverantor` använder **`vendorDomain`** (skilt från `Information.domain`) samt `parentVendorId` och `infraOwnerId`. |
| **Zon 3: Information & Sigill** | `Information` + `EAEdge` (S/L/Ä) | `Information` äger `domain` (informationsdomän), K-R-T (`K1..K4`, `R1..R4`, `T1..T4`), GDPR/Art. 9/NIS2. `EAEdge` bär `creates`, `reads`, `updates` och `viaComponentIds` i `ea_edges`. |
| **Zon 4: Initiativ & Evidens** | Domänentiteter i `initiativesEngine`, `procurementEngine`, `assessmentEngine` | Kampanj › Slag, kravbiblioteksversioner, upphandlingskravurval (`Utkast -> Fryst -> Granskat`), P23/P24/P25-vakter, isolerade kandidater (`isCandidate`) samt kravbedömningar med källklass (`Oberoende / Leverantörens / Egen`). |

---

## 3. Datalagring i PostgreSQL, transaktioner och felhantering

Beslut: [ADR 0003](adr/0003-standardisering-pa-postgresql-och-jsonb.md) och [ADR 0004](adr/0004-ingen-tyst-in-memory-fallback.md). Systemet använder **en enda databas: standard-PostgreSQL** (`DATABASE_URL`).

### 3.1 En databas över alla miljöer (inga specialtillägg)

Kärnschemat bygger enbart på standard-PostgreSQL (relationstabeller, `JSONB` med GIN-index och `WITH RECURSIVE` – inget beroende på C-tillägg som Apache AGE), så koden fungerar likadant i alla moln och on-premise:

| Miljö | Databas | Konfiguration | Användning |
| :--- | :--- | :--- | :--- |
| **Lokal utveckling & självdrift** | PostgreSQL (`postgres:17-alpine`) | `DATABASE_URL` (`docker compose`) | Identiskt schema och constraints som produktion |
| **Snabba tester lokalt** | PGlite (`@electric-sql/pglite`, WASM) | Injicerad DB-instans i `createApp(db)` | Kör riktiga SQL-migreringar utan Docker |
| **CI-pipeline** | PostgreSQL (`postgres:17-alpine` service) | `DATABASE_URL` | API-, migrations- och transaktionstester |
| **Demo / Sandbox** | Serverless PostgreSQL (t.ex. Neon) | `DATABASE_URL` | Scale-to-zero utan särkod |
| **Produktion** | Hanterad eller egen PostgreSQL 16+ | `DATABASE_URL` | AWS RDS, Azure, GCP Cloud SQL, EU-moln eller on-prem |

### 3.2 Schemaupplägg och de sex repository-modulerna (ett per modul)

All persistens hanteras via sex tunna moduler ovanpå `pg` (`Pool | PoolClient`) så att domänmotorerna förblir rena, tillståndslösa funktioner:

1. **`graphRepo` *(Modul 1 – `ea_nodes`, `ea_edges`, `technical_relation_reviews`)*:**
   * `ea_nodes` bär fasta kolumner (`id`, `type`, `name`, `description`, `revision`, `updated_at`) med `CHECK`-constraint mot de 11 kanoniska `EAObjectType` samt `props JSONB` för zonspecifika attribut, proveniens och överstyrningsmetadata (`METAMODEL_VERSION = 3`).
   * `ea_edges` lagrar `source_id`, `target_id` (`ON DELETE CASCADE`), `type` (`CHECK` mot de 39 kanoniska `CanonicalEdgeType` inkl. `COMPOSED_OF`), `coupling`, `contract`, `move`, S/L/Ä (`creates`, `reads`, `updates`) och `via_component_ids`. L3→L1-hierarki och 1–3-stegs grannskap körs med `WITH RECURSIVE`.
   * `technical_relation_reviews` lagrar SHA-256-fingeravtryck och granskningsnotering för tekniska objekt vars relationer granskats (t.ex. medvetet tom komponentlista på SaaS).
2. **`portfolioRepo` *(Modul 2 – `lifecycle_records`, `replacements`, `horizon_signals`)*:**
   * Lagrar teknisk livscykel, ersättningsplaner och omvärldsbevakning åtskilt från granskningskön.
3. **`governanceRepo` *(Modul 3 – `proposals`, `ignored_dedup_keys`, `audit_events`, sigill)*:**
   * En rad per entitet med optimistisk låsning (`status = 'pending'`) och en tilläggsbaserad (*append-only*) `audit_events`-tabell.
4. **`transformationRepo` *(Modul 4 – `initiatives`, `initiative_impacts`, `scenarios`, `requirement_libraries`, `procurements`, `assessments`, `market_soundings`)*:**
   * Relationer + `JSONB` för versionsfrysta krav- och bedömningsstrukturer med `revision`.
5. **`workspaceRepo` *(Modul 5 – `folders`, `boards`, `page_versions`, `yjs_room_updates`)*:**
   * Varaktiga mappar, tavlor (`JSONB` + `revision`) och oföränderliga sidversioner. Yjs hanterar realtidssynkronisering under aktiv session via instansisolerad `yjsWsRoomManager` och `yjsSyncBridge` över PostgreSQL `LISTEN / NOTIFY` samt `yjs_room_updates` ([ADR 0005](adr/0005-realtidssamarbete-med-yjs.md)).
6. **`sessionRepo` & `iamRepo` *(Modul 7 – `user_sessions`, `ws_tickets`, `broker_ticket_nonces`, `iam_access_policy`, `iam_roles`, `iam_role_groups`, `iam_users`)*:**
   * Lagrar aktiva sessioner (`token_hash`, `user_email`, `user_name`, `auth_method`, `expires_at`, `revoked_at`), engångsnonces för WebSocket och SSO-broker ([ADR 0021](adr/0021-sessionshantering-i-postgresql.md), [ADR 0024](adr/0024-fleet-control-plane-ttl-och-sso-broker.md)) samt instanslokala roller, rollgrupper, användare och åtkomstpolicy i PostgreSQL ([ADR 0028](adr/0028-instanslokal-behorighetshantering-iam-och-root.md)).

> *Databasarkitektur:* Dessa SQL-moduler (`graphRepo`, `portfolioRepo`, `governanceRepo`, `transformationRepo`, `workspaceRepo`, `sessionRepo`, `iamRepo`) utgör systemets enda persistenta lagringsmotor över PostgreSQL (`DATABASE_URL`); engångsmigreringen från den tidigare Firestore-prototypen är slutförd och dess engångsskript pensionerade.

### 3.3 ACID-transaktioner och synlig felhantering (`503`)

* **Gemensamma transaktioner:** Godkännande i granskningskön, ändring i `ea_nodes`/`ea_edges`, eventuell sigillbrytare och skrivning i `audit_events` sker i en enda `BEGIN ... COMMIT`-transaktion.
* **Synliga fel utan fallback:** Saknas `DATABASE_URL` vid start vägrar servern att starta. Kan en fråga eller transaktion inte genomföras rullas den tillbaka och API:t svarar `503 Service Unavailable` (eller JSON-RPC-fel i MCP). Tomma `catch {}` och tysta minnesreserver är förbjudna.

### 3.4 Hälsokontroller och scale-to-zero

* **`/livez` (liveness-probe):** Kontrollerar att Node-processen svarar utan databasberoende (undviker omstartsloop vid tillfälligt databasavbrott).
* **`/readyz` (startup-/readiness-probe & larm):** Kör `SELECT 1` mot PostgreSQL och gör **två skilda versionskontroller**: (1) att alla SQL-migreringsfiler finns applicerade i `schema_migrations`, och (2) att `system_metadata.metamodel_version` matchar kodens `METAMODEL_VERSION` ([ADR 0016](adr/0016-metamodellversionering-och-migreringar.md)). Svarar `503` vid avvikelse.
* **`/healthz`:** Behålls tills vidare som alias för `/livez`.
* **Scale-to-zero:** Eftersom all varaktig data, domänstate, Yjs-rumssynk (`LISTEN / NOTIFY` aktiverad enbart vid aktiva WebSocket-anslutningar) och aktiva sessioner lagras i PostgreSQL tål både API:t och Neon-databasen full nedskalning till noll, liksom horisontell skalning över flera instanser.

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
  * `SESSION_SECRET` är strikt frikopplad från lösenord (kryptografisk nyckel via GitHub Secrets/Cloud Run), lösenord valideras med `crypto.timingSafeEqual`, `/api/auth/*` och misslyckade `/api/mcp`-försök skyddas av IP-baserad rate-limiting (`429`), statisk `MCP_API_KEY` accepteras inte på `/api/mcp` i publik produktion till förmån för kortlivade, återkallningsbara `scope: "mcp"`-tokens via `POST /api/auth/mcp-token` ([ADR 0022](adr/0022-csp-och-kortlivade-mcp-tokens.md)) och federerade inloggningar verifieras kryptografiskt via standardiserad OIDC JWKS (`adapters/oidcJwksVerifier.ts`) medan AI Copilot abstraheras bakom `adapters/llmProvider.ts` (`vertex | openai-compatible | disabled`, [ADR 0012](adr/0012-moln-och-ai-portabilitet.md)).
  * Express körs utan `x-powered-by`, med strikta säkerhetsheaders inklusive `Content-Security-Policy` utan `'unsafe-inline'`/`'unsafe-eval'` i `script-src` (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, [ADR 0022](adr/0022-csp-och-kortlivade-mcp-tokens.md)), origin-kontrollerad CORS, `2mb` JSON-gräns, fältvitlistning mot mass-assignment samt kontrollerad `SIGTERM`-stängning av HTTP, Yjs WebSockets (`1001`) och PostgreSQL-poolen.
* **Multi-instans, miljöidentitet & SSO-broker ([ADR 0023](adr/0023-multi-instans-och-separata-miljoer.md), [ADR 0024](adr/0024-fleet-control-plane-ttl-och-sso-broker.md) & [Drifthandbok](OPERATIONS_MULTI_INSTANCE.md)):** Systemet skalar till separata miljöer (`dev`, `prod`), kortlivade testmiljöer (`ephem-*`) och kundorganisationer (`cust-*`) som isolerade single-tenant-instanser (egen container-tjänst, egen PostgreSQL-databas, egen `SESSION_SECRET`). Alla molninstanser kör `NODE_ENV=production` för full härdning, `APP_ENV`, `INSTANCE_ID` och `APP_RELEASE_SHA` exponeras via `/api/config`, `/readyz` samt UI:ts miljöbricka, `db:seed` spärras i `APP_ENV=production`, och flottinstanser stöder asymmetrisk Ed25519 SSO-biljettväxling (`adapters/brokerTicketVerifier.ts`) via `/api/auth/broker-exchange`.
* **Container & IaC Best Practices (`Dockerfile`, `terraform/main.tf`):**
  * Multi-stage Docker-bygget använder deterministiska `npm ci` / `npm ci --omit=dev`, körs som icke-privilegierad användare (`USER node`) och exponerar en inbyggd `HEALTHCHECK` mot `/livez`.
  * Cloud Run konfigureras i Terraform med immutabla `${{ github.sha }}`-avbildstaggar, `startup_probe` mot `/readyz`, `liveness_probe` mot `/livez`, `maxScale`-kostnadsskydd och `sensitive = true`-variabler utan klartexthemligheter i versionshanterad kod.
* **Enhetstester & Täckning (`backend/src/__tests__/*.test.ts`):** Varje domän- och säkerhetsmotor verifieras isolerat med Node 20:s inbyggda testrunner (`npm --prefix backend test` samt `--experimental-test-coverage` i CI).
* **Statisk analys, nollberoende kalkylblad & buntkontroll (`frontend`):** `oxlint`, strikt TypeScript (`"strict": true`, `tsc -b`), `<WorkspaceErrorBoundary>` runt lazy-vyer, autentiserad Blob-nedladdning för `.xlsx`, nollberoende webbstandard-codec (`spreadsheetCodecCore.mjs` för `.ods`/`.xlsx` utan sårbara externa Excel-paket) samt modulär code-splitting i `vite.config.ts`.
* **DevSecOps & CI/CD-grindar (`.github/workflows/deploy.yml`, `codeql.yml`, `dependabot.yml`):**
  1. `verify-and-test`: `npm ci` (med npm-cache), `oxlint --deny-warnings` över `backend/src`, Node 20-täckningsrapport i `$GITHUB_STEP_SUMMARY`, frontendtest/bygge samt `terraform fmt -check` & `terraform validate`.
  2. `security-gate` & `CodeQL`: GitHub CodeQL (`javascript-typescript` + `actions`, `security-extended`), `dependency-review-action` ([ADR 0018](adr/0018-beroendelicenser-i-ci.md)), `npm audit --omit=dev --audit-level=high`, Gitleaks MIT hemlighetsscanning, `hadolint`, Aqua Trivy `config` (IaC) & `image` (`CRITICAL,HIGH`), `zizmor` workflow-audit, 40-teckens commit-SHA-pinning på samtliga Actions samt automatiska Dependabot-uppdateringar.
  3. `deploy-production`: körs enbart när både `verify-and-test` och `security-gate` är gröna på `main`, skannar byggd container med Trivy **före** push till Artifact Registry och rullar ut immutabel `:${{ github.sha }}` via Terraform under `concurrency: { group: gcp-production-deploy, cancel-in-progress: false }`.
