# ADR 0003: Standardisering på PostgreSQL och JSONB som enda databas

- **Status:** Accepterat *(reviderad av [ADR 0025](0025-treklover-cmdb-grans-lcm-och-proveniens.md) och [ADR 0027](0027-diskret-relationsmodell-cti-och-metamodell-v4.md))*
- **Datum:** 2026-12-16 *(reviderad 2026-12-29)*
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** Metamodell & graf, Förvaltning & kvalitet, Initiativ, krav & upphandling, Ritmiljö (EA Studio), Plattform
- **Samverkar med:** [ADR 0004](0004-ingen-tyst-in-memory-fallback.md), [ADR 0012](0012-moln-och-ai-portabilitet.md), [ADR 0016](0016-metamodellversionering-och-migreringar.md), [ADR 0019](0019-beteendetester-och-databastester.md), [ADR 0027](0027-diskret-relationsmodell-cti-och-metamodell-v4.md)

## Sammanhang

Prototypen utvecklades med tre parallella lagringsvägar: Neo4j för arkitekturgrafen (`neo4jEdgeMapper.ts`), Google Cloud Firestore för tavlor och domäntillstånd (`statePersistence.ts` samt 35+ direkta `db.collection(...)`-anrop), samt in-memory-arrayer som reserv.

Under det inledande arkitekturarbetet utreddes att bygga abstrakta portar och adaptrar för upp till fyra databasmotorer (`memory`, `firestore`, `postgres`, `neo4j`). En nykter granskning visar att detta är en tydlig överkonstruktion:

1. **Verklig datavolym och frågemönster:** En EA/APM-portfölj för en organisation består av hundratals till tiotusentals objekt och kanter – inte hundratals miljoner. Nästan all graflogik (L3→L1 uppåthärledning, skjuvning, matriser, livscykel) arbetar över delmängder eller 1–3-stegs traverseringar, vilket standard-PostgreSQL löser på några få millisekunder med vanliga index och `WITH RECURSIVE`.
2. **Dyr komplexitet i flermotor-lösning:** Att stödja både Neo4j, Firestore och egen minnesmotor tvingar fram dubbla miljövariabler, `onSnapshot`-läscache för att skona Firestores läskvot, specialkod för saknade gemensamma transaktioner mellan graf och granskningskö, samt dubblerad testmatris där minnesadaptern riskerar att glida isär från verklig databas.
3. **Klumpdokument och låsning:** `statePersistence.ts` sparar hela domänarrayer som sex JSON-klumpar (risk för *lost updates* och 1 MiB-gränser), samtidigt som Firestore låser applikationen till GCP och Neo4j AuraDB Free pausar efter 72 timmar utan aktivitet.
4. **C-tillägg som Apache AGE skapar ny inlåsning:** Även om PostgreSQL har grafutökningen Apache AGE kräver den C-kod via `shared_preload_libraries`, vilket inte stöds i **Google Cloud SQL** eller **AWS RDS** (endast Azure Database for PostgreSQL Flexible Server tillåter den som tillval bland de stora molnleverantörerna). Ren standard-SQL + `JSONB` + `WITH RECURSIVE` ger all funktionalitet utan specialtillägg.

## Beslut

1. **PostgreSQL är systemets enda databas (`DATABASE_URL`):**
   Neo4j (`neo4j-driver`, `neo4jEdgeMapper.ts`) och GCP Firestore (`@google-cloud/firestore`, `statePersistence.ts`) avvecklas helt ur kodbasen. Det finns inga lagringsmotorväljare eller miljövariabler per subsystem; hela systemet konfigureras med en enda anslutningssträng: `DATABASE_URL`.

2. **Ren standard-PostgreSQL (relationstabeller + `JSONB` + `WITH RECURSIVE`), inga specialtillägg:**
   Kärnschemat använder uteslutande standardfunktioner i PostgreSQL (v16+), utan beroende på Apache AGE eller leverantörsspecifika tillägg, så att koden fungerar likadant i on-premise, Docker, Kubernetes, AWS RDS, Azure Database for PostgreSQL, GCP Cloud SQL, Neon och europeiska moln:
   - **Graf & Entiteter (`ea_nodes`/`ea_edges` -> gradvis CTI-normalisering enligt [ADR 0027](0027-diskret-relationsmodell-cti-och-metamodell-v4.md)):**
     - I baslinje 0001–0007 används `ea_nodes` (`CHECK` mot de kanoniska `EAObjectType`, utökat till 13 typer inkl. `Process` och `Avvikelse` i v4) och `ea_edges` (`CHECK` mot 44 `CanonicalEdgeType`), vilka under Epic M1–M3 stegvis avvecklas till förmån för Class Table Inheritance (`ea_objects` + 13 diskreta entitetstabeller + diskreta relationstabeller + läsvyer `v_ea_objects`/`v_ea_edges`) så att `JSONB` endast behålls för EA Studios visuella flikgeometri samt oföränderliga händelse-/förslagsdiffar i `audit_events` och `proposals`. Hierarki och 1–3-stegs grannskap (`blast radius`) körs alltid med standard-SQL `WITH RECURSIVE`.
   - **Portfölj & livscykel (`lifecycle_records`, `replacements`, `horizon_signals`):**
     En rad per komponent-/systempost och signal så att Modul 2 äger sina egna data utan sammanblandning med granskningskön.
   - **Förvaltning & styrning (`proposals`, `ignored_dedup_keys`, `audit_events` + kvalitetssigill):**
     En rad per entitet och `id` med optimistisk låsning (`status = 'pending'`, `revision`) samt en tilläggsbaserad (*append-only*) `audit_events`-tabell ([ADR 0009](0009-granskningsko-sessionsattestering-och-agentsparr.md), [ADR 0010](0010-kvalitetssigill-och-automatisk-brytare.md)).
   - **Zon 4 (`initiatives`, `initiative_impacts`, `scenarios`, `requirement_libraries`, `procurements`, `assessments`, `market_soundings`):**
     Relationstabeller kombinerade med `JSONB` för versionsfrysta krav- och bedömningsstrukturer samt `revision`.
   - **EA Studio (`folders`, `boards`, `page_versions`):**
     Varaktiga mappar, tavlor (`JSONB` + `revision`) och oföränderliga sidversioner.
   - **Plattform & sessioner (`user_sessions`, `schema_migrations`, `system_metadata`):**
     Server-side verifierade sessioner i stället för RAM ([ADR 0021](0021-sessionshantering-i-postgresql.md)) samt separat spårning av SQL-migreringar och metamodellversion ([ADR 0016](0016-metamodellversionering-och-migreringar.md)).

3. **Sex tunna PostgreSQL-repositories ovanpå `pg` (`Pool | PoolClient`) – ett per domänmodul:**
   Databasåtkomsten organiseras längs modulgränserna i sex tunna moduler med ren parametriserad SQL via `pg` – utan tung ORM och utan abstrakta multi-databasadaptrar:
   - `graphRepo` *(Modul 1: `ea_nodes`, `ea_edges`)*
   - `portfolioRepo` *(Modul 2: `lifecycle_records`, `replacements`, `horizon_signals`)*
   - `governanceRepo` *(Modul 3: `proposals`, `ignored_dedup_keys`, `audit_events`, sigill)*
   - `transformationRepo` *(Modul 4: `initiatives`, `initiative_impacts`, `scenarios`, `requirement_libraries`, `procurements`, `assessments`, `market_soundings`)*
   - `workspaceRepo` *(Modul 5: `folders`, `boards`, `page_versions`)*
   - `sessionRepo` *(Modul 7: `user_sessions`, [ADR 0021](0021-sessionshantering-i-postgresql.md))*

   Domänmotorerna under `backend/src/services/` hålls som rena, tillståndslösa funktioner utan muterbara modulglobala arrayer i RAM.

4. **Äkta ACID-transaktioner över hela systemet:**
   Godkännande i granskningskön, uppdatering av `ea_nodes`/`ea_edges`, eventuell automatisk sigillbrytare ([ADR 0010](0010-kvalitetssigill-och-automatisk-brytare.md)) och loggning i `audit_events` sker i en enda `BEGIN ... COMMIT`-transaktion.

5. **Enhetlig strategi för lokal utveckling, tester och billig demo:**
   - **Lokal utveckling & självdrift:** `docker compose up -d postgres` (`postgres:17-alpine`) med `DATABASE_URL`.
   - **Automatiska tester:** PGlite (`@electric-sql/pglite`, riktig PostgreSQL kompilerad till WASM i Node, `Apache-2.0`) för snabba tester lokalt utan Docker, samt en riktig `postgres:17-alpine` service-container i GitHub Actions ([ADR 0019](0019-beteendetester-och-databastester.md)). Exakt samma SQL-migreringar och constraints körs överallt – inga handskrivna in-memory-mockar behövs.
   - **Billig demo/sandbox (t.ex. Cloud Run):** Ansluter med `DATABASE_URL` mot serverless PostgreSQL med scale-to-zero (t.ex. Neon) eller en liten hanterad Postgres-instans.

6. **Kontrollerad migrering av befintlig demodata från Firestore:**
   Innan Firestore avvecklas i den pågående demomiljön ska befintliga tavlor, mappar och domänposter föras över utan dataförlust via ett engångsverktyg (`scripts/migrate-firestore-to-postgres.ts`):
   1. Exportera samtliga Firestore-kollektioner (`boards`, `folders`, `proposals`, `obsolescence`, `replacements`, `apm_domain_state`) till en tidsstämplad JSON-backup.
   2. Normalisera och importera all data i en transaktion mot PostgreSQL-tabellerna.
   3. Kör efterkontroll av radantal, referensintegritet och stickprov på tavlor och förslag innan trafiken pekas om.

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
2. **Akut skydd i Cloud Run-demo:** `max_instances = "1"` i `terraform/main.tf` (genomfört inför databasmigrering och Yjs-synk).
3. Skapa `migrations/0001_initial_schema.sql` (+ `schema_migrations` och `system_metadata`) och de sex tunna modulerna (`graphRepo`, `portfolioRepo`, `governanceRepo`, `transformationRepo`, `workspaceRepo`, `sessionRepo`) med injicerbar `Pool | PoolClient`.
4. Refaktorera domänmotorerna till tillståndslösa funktioner och ersätt alla in-memory-tabeller (`ACTIVE_SESSIONS`, `proposalsDb`, `boardsDb`, `statePersistence.ts`, `neo4jEdgeMapper.ts`) och direkta `db.collection(...)`-anrop med SQL-repositories.
5. Kör engångsmigreringen av befintlig Firestore-demodata (`scripts/migrate-firestore-to-postgres.ts`: export → import → kontroll) innan Firestore-läsning stängs av.
6. Städa ut `neo4j-driver` och `@google-cloud/firestore` ur `backend/package.json` samt lägg till `postgres:17-alpine` i `docker-compose.yml` och GitHub Actions CI.

## Alternativ som övervägts

- **Flermotor-adaptrar (`memory | firestore | postgres | neo4j`):** Förkastat som överkonstruktion: gav tusentals rader extra adapter- och cachekod, saknade ACID-transaktioner vid delad lagring och skapade en stor testmatris utan verkligt affärsvärde.
- **Apache AGE på PostgreSQL:** Förkastat som kärnkrav eftersom de vanligaste hanterade molndatabaserna (bl.a. GCP Cloud SQL och AWS RDS) inte stöder tillägget; `JSONB` + `WITH RECURSIVE` täcker behoven i ren standard-SQL.
- **Tung ORM (Prisma/TypeORM):** Förkastat för att behålla minimalt beroendeträd, snabb kompilering, tydlig kontroll över `JSONB`/`WITH RECURSIVE` och licensrenhet ([ADR 0018](0018-beroendelicenser-i-ci.md)).
