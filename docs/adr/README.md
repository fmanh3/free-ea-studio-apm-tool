# Arkitekturbeslut (ADR) — `free-apm-tool`

Denna katalog innehåller projektets **Architecture Decision Records (ADR)**. Varje dokument beskriver ett bärande arkitekturbeslut, dess bakgrund, valda principer, konsekvenser och alternativa vägar som övervägts.

Regler för utvecklare och AI-agenter (se [ADR 0001](0001-arkitekturbeslut-som-adr.md)):
- Läs alltid relevanta ADR:er innan du ändrar persistens, metamodell, autentisering, granskningskö eller teststrategi.
- Skapa eller revidera en ADR innan ett större arkitektur- eller beroendebeslut implementeras.
- Ändra aldrig beslutade principer i tysthet; en ny eller reviderad ADR ska ersätta tidigare text.

---

## De 7 kanoniska domänmodulerna

| # | Modul | Ansvar |
|---|---|---|
| 1 | **Metamodell & graf** | Objekttyper, relationstyper, attribut, lagring, seed och import |
| 2 | **Portfölj & livscykel** | TIME, EOL, ersättning, matriser, förmågerealisering, skjuvning och omvärldsbevakning |
| 3 | **Förvaltning & kvalitet** | Kvalitetssigill, förvaltarvy, granskningskö, strukturförslag och revisionslogg |
| 4 | **Initiativ, krav & upphandling** | Initiativ, påverkan, kravbibliotek, scenarier och upphandling (Zon 4) |
| 5 | **Ritmiljö (EA Studio)** | Tavlor, mappar, sidor, versioner, linser, A*-routing och export |
| 6 | **AI- och agentgränssnitt** | MCP-server, copilot och inbyggda modellguider |
| 7 | **Plattform** | Autentisering, konfiguration, hälsokontroller, CI/CD och infrastruktur |

---

## En enda databas över alla miljöer (PostgreSQL + JSONB)

Se [ADR 0003](0003-standardisering-pa-postgresql-och-jsonb.md), [ADR 0004](0004-ingen-tyst-in-memory-fallback.md) och [ADR 0019](0019-beteendetester-och-databastester.md).

| Miljö | Databas | Konfiguration | Användningsområde |
|---|---|---|---|
| **Lokal utveckling & självdrift** | PostgreSQL (`postgres:17-alpine`) | `DATABASE_URL` via `docker compose` | Identiskt schema, constraints och SQL som i produktion |
| **Snabba tester lokalt** | PGlite (`@electric-sql/pglite`, WASM) | Injicerad DB-anslutning i `createApp(db)` | Riktig PostgreSQL i Node utan Docker-starttid |
| **CI-pipeline (GitHub Actions)** | PostgreSQL (`postgres:17-alpine` service) | `DATABASE_URL` | Full API-, migrations- och transaktionsverifiering |
| **Demo / Sandbox** | Serverless PostgreSQL (t.ex. Neon) eller liten Cloud SQL | `DATABASE_URL` | Billig drift med scale-to-zero utan särkod |
| **Produktion** | Hanterad eller egen driftad PostgreSQL 16+ | `DATABASE_URL` | Valfritt moln (AWS, Azure, GCP, EU-moln) eller on-prem |

---

## Beslutsregister (`0001`–`0028`)

| ADR | Titel | Status | Berör främst |
|---|---|---|---|
| [0001](0001-arkitekturbeslut-som-adr.md) | Vi dokumenterar arkitekturbeslut som ADR:er | Accepterat | Alla moduler |
| [0002](0002-monorepo-och-modulara-paketgranser.md) | Monorepo med `shared/`, `backend/` och `frontend/` samt modulära gränser | Accepterat | Alla moduler |
| [0003](0003-standardisering-pa-postgresql-och-jsonb.md) | Standardisering på PostgreSQL som enda databas och målbild för diskreta tabeller | Accepterat *(reviderad)* | Modul 1, 2, 3, 4, 5, 7 |
| [0004](0004-ingen-tyst-in-memory-fallback.md) | Ingen tyst in-memory-fallback i produktion | Accepterat | Modul 1, 3, 5, 6, 7 |
| [0005](0005-realtidssamarbete-med-yjs.md) | Realtidssamarbete med Yjs CRDT, rum per sida & multi-instans | Accepterat *(skärpt)* | Modul 5, 7 |
| [0006](0006-beslut-1a-platt-exekveringstreklover.md) | Beslut 1A: platt exekveringstreklöver (`Applikation`, `Service`, `Komponent`) | Accepterat *(reviderad)* | Modul 1, 2 |
| [0007](0007-beslut-1b-avveckling-av-system-och-verksamhetsprodukt.md) | Beslut 1B: `System` och `Verksamhetsprodukt` avvecklas | Accepterat | Modul 1, 2 |
| [0008](0008-uppatharledning-av-realises.md) | `REALISES` mot lövförmåga med automatisk uppåthärledning L3→L1 | Accepterat *(reviderad)* | Modul 1, 2, 5 |
| [0009](0009-granskningsko-sessionsattestering-och-agentsparr.md) | Granskningskö: sessionsattestering och teknisk agentspärr | Accepterat *(skärpt)* | Modul 3, 6, 7 |
| [0010](0010-kvalitetssigill-och-automatisk-brytare.md) | 180-dagars kvalitetssigill med automatisk sigillbrytare | Accepterat | Modul 2, 3 |
| [0011](0011-mcp-som-primart-agentgranssnitt.md) | MCP-server över JSON-RPC 2.0 som primärt agentgränssnitt | Accepterat | Modul 6, 7 |
| [0012](0012-moln-och-ai-portabilitet.md) | Moln- och AI-portabilitet: standardiserad OIDC och valfri `LlmProvider` | Accepterat *(delbeslut)* | Modul 6, 7 |
| [0013](0013-licens-apache-2-0.md) | Projektet licensieras under Apache License 2.0 *(ersätter GPL-3.0)* | Accepterat *(uppdaterat)* | Plattform |
| [0014](0014-pr-kvalitetsgrind-och-devsecops-kedja.md) | PR-kvalitetsgrind och härdad DevSecOps-kedja i CI/CD | Accepterat | Plattform |
| [0015](0015-personuppgiftsbehandlingsregister-utanfor-apm.md) | Art. 30-register (personuppgiftsbehandling) ligger utanför APM | Accepterat | Modul 1, 3 |
| [0016](0016-metamodellversionering-och-migreringar.md) | Ändringar i metamodellen kräver ADR, SQL-migrering och `METAMODEL_VERSION` | Accepterat | Modul 1, 7 |
| [0017](0017-gemensam-stangd-metamodell.md) | Gemensam stängd metamodell i `shared/` utan öppna strängar | Accepterat | Modul 1, 5, 6 |
| [0018](0018-beroendelicenser-i-ci.md) | Beroendelicenser: varför `AGPL-3.0` och `GPL-3.0` nekas under Apache-2.0 | Accepterat *(uppdaterat)* | Plattform |
| [0019](0019-beteendetester-och-databastester.md) | Tester verifierar beteende mot riktig PostgreSQL, inte källkodstext | Accepterat | Alla moduler |
| [0020](0020-leverantorsneutral-kodbas-och-exempeldata.md) | Leverantörsneutral kodbas och exempeldata (`example.org`) | Accepterat | Modul 1, 7 |
| [0021](0021-sessionshantering-i-postgresql.md) | Sessionshantering i PostgreSQL i stället för RAM (`user_sessions`) | Accepterat | Modul 3, 7 |
| [0022](0022-csp-och-kortlivade-mcp-tokens.md) | Strikt Content-Security-Policy och kortlivade MCP-tokens i produktion | Accepterat | Modul 6, 7 |
| [0023](0023-multi-instans-och-separata-miljoer.md) | Multi-instansarkitektur (Single-Tenant per instans) och separata driftsmiljöer | Accepterat | Modul 5, 7 |
| [0024](0024-fleet-control-plane-ttl-och-sso-broker.md) | Fleet Control Plane, Throwaway-miljöer med TTL och Asymmetrisk Ed25519 SSO-Broker | Accepterat | Modul 7 |
| [0025](0025-treklover-cmdb-grans-lcm-och-proveniens.md) | Uppstramad treklöver, CMDB-gräns, 5 LCM-axlar & proveniens (`METAMODEL_VERSION = 2`) | Accepterat | Modul 1, 2, 3, 6 |
| [0026](0026-formagekarta-och-beraknad-time-livscykel.md) | Förmågekarta, täckningsanalys & förändringsdriven `TIME`-livscykel (`METAMODEL_VERSION = 3`) | Accepterat | Modul 1, 2, 3 |
| [0027](0027-diskret-relationsmodell-cti-och-metamodell-v4.md) | Diskret relationsmodell (CTI), `Process`, `Avvikelse` & diskriminerad union (`METAMODEL_VERSION = 4`) | Accepterat | Alla moduler |
| [0028](0028-instanslokal-behorighetshantering-iam-och-root.md) | Instanslokal behörighetshantering (IAM/RBAC), Root-konton & Miljöåtkomst | Accepterat | Modul 7 |
