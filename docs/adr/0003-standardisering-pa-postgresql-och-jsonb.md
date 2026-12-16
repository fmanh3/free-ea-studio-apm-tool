# ADR 0003: Standardisering på PostgreSQL och JSONB som enda databas

- **Status:** Accepterat (ersätter tidigare val av Neo4j + Firestore samt flermotor-adaptrar)
- **Datum:** 2026-12-16
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** Metamodell & graf, Förvaltning & kvalitet, Initiativ, krav & upphandling, Ritmiljö (EA Studio), Plattform
- **Samverkar med:** [ADR 0004](0004-ingen-tyst-in-memory-fallback.md), [ADR 0012](0012-moln-och-ai-portabilitet.md), [ADR 0016](0016-metamodellversionering-och-migreringar.md), [ADR 0019](0019-beteendetester-och-databastester.md)

## Sammanhang

Prototypen utvecklades med tre parallella lagringsvägar: Neo4j för arkitekturgrafen (`neo4jEdgeMapper.ts`), Google Cloud Firestore för tavlor och domäntillstånd (`statePersistence.ts` samt 35+ direkta `db.collection(...)`-anrop), samt in-memory-arrayer som reserv.

Under det inledande arkitekturarbetet utreddes att bygga abstrakta portar och adaptrar för upp till fyra databasmotorer (`memory`, `firestore`, `postgres`, `neo4j`). En nykter granskning visar att detta är en tydlig överkonstruktion:

1. **Verklig datavolym och frågemönster:** En EA/APM-portfölj för en organisation består av hundratals till tiotusentals objekt och kanter – inte hundratals miljoner. Nästan all graflogik (L3→L1 uppåthärledning, skjuvning, matriser, livscykel) arbetar över delmängder eller 1–3-stegs traverseringar, vilket standard-PostgreSQL löser på några få millisekunder med vanliga index och `WITH RECURSIVE`.
2. **Dyr komplexitet i flermotor-lösning:** Att stödja både Neo4j, Firestore och egen minnesmotor tvingar fram dubbla miljövariabler, `onSnapshot`-läscache för att skona Firestores läskvot, specialkod för saknade gemensamma transaktioner mellan graf och granskningskö, samt dubblerad testmatris där minnesadaptern riskerar att glida isär från verklig databas.
3. **Klumpdokument och låsning:** `statePersistence.ts` sparar hela domänarrayer som sex JSON-klumpar (risk för *lost updates* och 1 MiB-gränser), samtidigt som Firestore låser applikationen till GCP och Neo4j AuraDB Free pausar efter 72 timmar utan aktivitet.
4. **C-tillägg som Apache AGE skapar ny inlåsning:** Även om PostgreSQL har grafutökningen Apache AGE stöds inte `CREATE EXTENSION age` i de vanligaste hanterade molndatabaserna (bl.a. GCP Cloud SQL och AWS RDS). Ren standard-SQL + `JSONB` + `WITH RECURSIVE` ger all funktionalitet utan specialtillägg.

## Beslut

1. **PostgreSQL är systemets enda databas (`DATABASE_URL`):**
   Neo4j (`neo4j-driver`, `neo4jEdgeMapper.ts`) och GCP Firestore (`@google-cloud/firestore`, `statePersistence.ts`) avvecklas helt ur kodbasen. Det finns inga lagringsmotorväljare eller miljövariabler per subsystem; hela systemet konfigureras med en enda anslutningssträng: `DATABASE_URL`.

2. **Ren standard-PostgreSQL (relationstabeller + `JSONB` + `WITH RECURSIVE`), inga specialtillägg:**
   Kärnschemat använder uteslutande standardfunktioner i PostgreSQL (v16+), utan beroende på Apache AGE eller leverantörsspecifika tillägg, så att koden fungerar likadant i on-premise, Docker, Kubernetes, AWS RDS, Azure Database for PostgreSQL, GCP Cloud SQL, Neon och europeiska moln:
   - **Graf (`ea_nodes`, `ea_edges`):**
     - `ea_nodes` har fasta, indexerade kolumner (`id`, `type`, `name`, `description`, `revision`, `updated_at`) med `CHECK`-constraint mot de 11 kanoniska `EAObjectType`, samt `props JSONB` (med GIN-index) för zonspecifika attribut (`TIME`, `vendorDomain`, `K-R-T`, EOL m.m.).
     - `ea_edges` är en kanonisk kanttabell med främmande nycklar (`REFERENCES ea_nodes(id) ON DELETE CASCADE`), `CHECK`-constraint mot `CanonicalEdgeType`, kolumner för S/L/Ä (`creates`, `reads`, `updates`), `coupling`, `contract`, `move` samt `via_component_ids`. Hierarki (L3→L1) och 1–3-stegs grannskap (`blast radius`) körs med standard-SQL `WITH RECURSIVE`.
   - **Förvaltning & styrning (`proposals`, `ignored_dedup_keys`, `audit_events`, `lifecycle_records`, `horizon_signals`):**
     En rad per entitet och `id` med optimistisk låsning (`status = 'pending'`, `revision`) samt en tilläggsbaserad (*append-only*) `audit_events`-tabell ([ADR 0009](0009-granskningsko-sessionsattestering-och-agentsparr.md)).
   - **Zon 4 (`initiatives`, `initiative_impacts`, `scenarios`, `requirement_libraries`, `procurements`, `assessments`, `market_soundings`):**
     Relationstabeller kombinerade med `JSONB` för versionsfrysta krav- och bedömningsstrukturer samt `revision`.
   - **EA Studio (`folders`, `boards`, `page_versions`):**
     Varaktiga mappar, tavlor (`JSONB` + `revision`) och oföränderliga sidversioner.

3. **Fyra enkla PostgreSQL-repositories ovanpå `pg` (`Pool | PoolClient`):**
   Databasåtkomsten organiseras längs domängränserna i fyra tunna moduler (`graphRepo`, `governanceRepo`, `transformationRepo`, `workspaceRepo`) med ren parametriserad SQL via `pg` – utan tung ORM och utan abstrakta multi-databasadaptrar. Domänmotorerna under `backend/src/services/` hålls som rena, tillståndslösa funktioner utan muterbara modulglobala arrayer i RAM.

4. **Äkta ACID-transaktioner över hela systemet:**
   Godkännande i granskningskön, uppdatering av `ea_nodes`/`ea_edges`, eventuell automatisk sigillbrytare ([ADR 0010](0010-kvalitetssigill-och-automatisk-brytare.md)) och loggning i `audit_events` sker i en enda `BEGIN ... COMMIT`-transaktion.

5. **Enhetlig strategi för lokal utveckling, tester och billig demo:**
   - **Lokal utveckling & självdrift:** `docker compose up -d postgres` (`postgres:17-alpine`) med `DATABASE_URL`.
   - **Automatiska tester:** PGlite (`@electric-sql/pglite`, riktig PostgreSQL kompilerad till WASM i Node, `Apache-2.0`) för snabba tester lokalt utan Docker, samt en riktig `postgres:17-alpine` service-container i GitHub Actions ([ADR 0019](0019-beteendetester-och-databastester.md)). Exakt samma SQL-migreringar och constraints körs överallt – inga handskrivna in-memory-mockar behövs.
   - **Billig demo/sandbox (t.ex. Cloud Run):** Ansluter med `DATABASE_URL` mot serverless PostgreSQL med scale-to-zero (t.ex. Neon) eller en liten hanterad Postgres-instans.

## Konsekvenser

**Positiva**
- Dramatiskt enklare arkitektur och mindre kod: inga adaptermatriser, inga synk- eller cacheproblem, en enda miljövariabel (`DATABASE_URL`).
- Borttagning av `neo4j-driver` och `@google-cloud/firestore` minskar containerstorlek, beroendeyta och Dependabot-brus.
- Full ACID-konsistens och referensintegritet (`FOREIGN KEY`, `CHECK`, `NOT NULL`) i själva databasen.
- Samma PostgreSQL-motor i enhetstester, CI och produktion eliminerar skillnader mellan test och drift.

**Negativa**
- Lokal utveckling kräver att `postgres` körs via Docker Compose (eller PGlite i testläge) i stället för att backend har inbyggda mock-arrayer.
- Billig gratisdrift på GCP Cloud Run kräver antingen extern serverless Postgres (t.ex. Neon Free Tier med `DATABASE_URL`) eller en liten Cloud SQL-instans i Terraform.

## Genomförande

1. Uppdatera dokumentation och `backend/.env.example` till `DATABASE_URL`.
2. **Akut skydd i Cloud Run-demo:** sätt `max_instances = "1"` i `terraform/main.tf` tills PostgreSQL-migreringen driftsatts i Cloud Run.
3. Skapa `migrations/0001_initial_schema.sql` (+ `schema_migrations`) och de fyra tunna modulerna (`graphRepo`, `governanceRepo`, `transformationRepo`, `workspaceRepo`) med injicerbar `Pool | PoolClient`.
4. Refaktorera domänmotorerna till tillståndslösa funktioner och ersätt alla in-memory-tabeller, `statePersistence.ts`, `neo4jEdgeMapper.ts` och direkta `db.collection(...)`-anrop med SQL-repositories.
5. Städa ut `neo4j-driver` och `@google-cloud/firestore` ur `backend/package.json` samt lägg till `postgres:17-alpine` i `docker-compose.yml` och GitHub Actions CI.

## Alternativ som övervägts

- **Flermotor-adaptrar (`memory | firestore | postgres | neo4j`):** Förkastat som överkonstruktion: gav tusentals rader extra adapter- och cachekod, saknade ACID-transaktioner vid delad lagring och skapade en stor testmatris utan verkligt affärsvärde.
- **Apache AGE på PostgreSQL:** Förkastat som kärnkrav eftersom de vanligaste hanterade molndatabaserna (bl.a. GCP Cloud SQL och AWS RDS) inte stöder tillägget; `JSONB` + `WITH RECURSIVE` täcker behoven i ren standard-SQL.
- **Tung ORM (Prisma/TypeORM):** Förkastat för att behålla minimalt beroendeträd, snabb kompilering, tydlig kontroll över `JSONB`/`WITH RECURSIVE` och licensrenhet ([ADR 0018](0018-beroendelicenser-i-ci.md)).
