# ADR 0004: Ingen tyst in-memory-fallback i produktion

- **Status:** Accepterat (ersätter tidigare praxis "Bimodal / Hybrid Safety", README-regel 1)
- **Datum:** 2026-12-16
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** Metamodell & graf, Förvaltning & kvalitet, Ritmiljö (EA Studio), AI- och agentgränssnitt, Plattform
- **Samverkar med:** [ADR 0003](0003-standardisering-pa-postgresql-och-jsonb.md), [ADR 0005](0005-realtidssamarbete-med-yjs.md), [ADR 0019](0019-beteendetester-och-databastester.md), [ADR 0021](0021-sessionshantering-i-postgresql.md)

## Sammanhang

Systemet har haft en "bimodal" lagringsprincip. Om databasanslutning saknas eller kastar fel växlar backend automatiskt och utan felmeddelande till datastrukturer i minnet:

- Grafoperationer i `backend/src/index.ts` (läsning och skrivning av noder och kanter, seed, import).
- Domäntillstånd i `backend/src/services/statePersistence.ts` (initiativ, upphandlingar, bedömningar, förslag, livscykel, omvärldsbevakning).
- Tavlor och mappar, bland annat när MCP-verktyg sparar ändringar (`catch {}`).
- `/healthz` svarar `200 OK` även när databasen inte går att nå.

Lösningen infördes tidigt för ritverktyget, för att kollaborativ editering skulle tåla nätverksavbrott. Den byggde på ett missförstånd om hur Yjs fungerar. Yjs är en CRDT: klienten behåller sina ändringar vid avbrott och synkar när anslutningen kommer tillbaka, och `y-websocket` håller dokumenten i minnet på servern under sessionen. Kollaborativ editering behöver alltså ingen egen databas-fallback.

Därefter har mönstret spridits till APM Lens och domäntillståndet och skrivits in som princip i `README.md` och `docs/ARCHITECTURE.md`. Agenter som följer dokumentationen har därför fortsatt att bygga ut den tysta fallbacken.

**Konsekvenser av tyst fallback i produktion:**

1. **Tyst dataförlust.** Skrivningar som görs medan databasen är nere hamnar i minnet och försvinner när en container skalas ned eller startas om. Användaren får ett lyckat svar.
2. **Splittrad sanning.** Med flera instanser kan en instans skriva till databasen och en annan till sitt minne. Olika användare ser då olika data.
3. **Felet syns inte.** `/healthz` svarar `200 OK`, så varken Cloud Run, Kubernetes, övervakning eller användare får veta att systemet är degraderat.
4. **Kontrollen undergrävs.** Beslut i granskningskön och bekräftade kvalitetssigill kan försvinna. Det går stick i stäv med syftet att säkerställa kontroll och kvalitet.

## Beslut

1. **En databas (`DATABASE_URL`), ingen reservlagring i applikationsminnet:**
   I enlighet med [ADR 0003](0003-standardisering-pa-postgresql-och-jsonb.md) och [ADR 0021](0021-sessionshantering-i-postgresql.md) lagras all varaktig data och aktiva användarsessioner i PostgreSQL. Samtliga in-memory-reservtabeller (`ACTIVE_SESSIONS`, `graphNodesDb`, `proposalsDb`, `boardsDb`, `statePersistence.ts`) och all logik av typen *"försök databasen, annars minne"* tas bort ur koden.

2. **Tydligt startkrav utan gissning:**
   Applikationen kräver en konfigurerad `DATABASE_URL` vid start (eller en injicerad testdatabas som PGlite i automatiska tester enligt [ADR 0019](0019-beteendetester-och-databastester.md)) och vägrar starta om anslutningen saknas eller migreringarna inte kan verifieras.

3. **Synliga fel (`503 Service Unavailable`) och `ROLLBACK`:**
   När PostgreSQL inte kan nås eller en fråga misslyckas får systemet aldrig falla tillbaka på minnesdata eller mock-data. Pågående transaktion rullas tillbaka och API:t returnerar `503 Service Unavailable` (eller JSON-RPC-fel i MCP) med ett tydligt felmeddelande.

4. **Inga svalda fel:**
   Tomma `catch {}` och `catch` som bara loggar en varning och fortsätter är förbjudna i lagringsanrop. Fel ska hanteras deterministiskt eller föras vidare till anroparen.

5. **Hälsokontrollen delas upp:**
   - `/livez`: processen lever. Används som liveness-probe. Kontrollerar inte databasen, så att orkestratorn (Cloud Run / Kubernetes) inte startar om instanser i en loop vid tillfälligt databasavbrott.
   - `/readyz`: PostgreSQL svarar (`SELECT 1`), samtliga SQL-migreringar i `schema_migrations` är applicerade **och** `system_metadata.metamodel_version` matchar kodens `METAMODEL_VERSION` (två skilda kontroller, [ADR 0016](0016-metamodellversionering-och-migreringar.md)). Svarar `503` annars. Används som startup-probe, readiness-probe och för driftlarm.
   - `/healthz` behålls tills vidare som alias för `/livez`.

6. **Kollaborativ editering (EA Studio):**
   Yjs hanterar nätverksavbrott i klient och sessionscache ([ADR 0005](0005-realtidssamarbete-med-yjs.md)). Varaktig lagring av tavlor sker i PostgreSQL (`workspaceRepo`). Kan en tavla inte sparas ska användaren se ett tydligt felmeddelande i gränssnittet.

7. **Hårdkodad exempeldata används inte i produktion:**
   `mockScenarios` och övrig hårdkodad mock-data i `index.ts` flyttas till ett uttryckligt seed-skript/kommando (`npm run db:seed`) och serveras aldrig som tyst nödlösning i produktion.

## Konsekvenser

**Positiva**
- All produktionsdata är varaktigt lagrad i en enda ACID-säker databas utan tyst dataförlust eller splittrad sanning.
- Driftfel blir omedelbart synliga i `/readyz`, loggar, driftlarm och UI.
- Betydligt renare kodbas: ~40 fallback-grenar i `index.ts`, `statePersistence.ts` och `memory`-speglingar försvinner helt.
- Ärligare tester som verifierar verklig PostgreSQL och `503` vid databasbortfall.

**Negativa**
- Applikationen blir otillgänglig när PostgreSQL ligger nere, i stället för att verka fungera. Det är avsikten: synligt avbrott är bättre än tyst dataförlust.
- Lokal utveckling kräver en körande PostgreSQL-instans via `DATABASE_URL` (smidigt via `docker compose up -d postgres`).
- Befintliga tester som verifierar tyst fallback (t.ex. i `persistenceAndDataModel.test.ts`) skrivs om till att verifiera felpropagering och `503`.

## Genomförande

1. Uppdatera `README.md`, `docs/ARCHITECTURE.md` och `backend/.env.example` enligt ADR 0003 och detta beslut.
2. **Akut skydd i Cloud Run-demo:** lås `max_instances = "1"` i `terraform/main.tf` tills PostgreSQL-migreringen, `user_sessions` och Yjs-synk driftsatts i Cloud Run.
3. Inför uppdelningen `/livez` och `/readyz` (med separat kontroll av `schema_migrations` och `system_metadata.metamodel_version`) och uppdatera `startup_probe`/`liveness_probe` i `terraform/main.tf`.
4. Flytta lagring och sessioner (`ACTIVE_SESSIONS`) route för route till de sex PostgreSQL-repositories från ADR 0003/0021 och ta bort all fallback-logik samt `statePersistence.ts`.
5. Ta bort samtliga tomma `catch {}` i REST- och MCP-lagring, och visa felnotis i EA Studio vid misslyckat sparande.
6. Flytta `mockScenarios` och seed-data till explicit seed-kommando.

**Klart när:**
- Sökning efter tyst minnes-failover och tomma `catch {}` i `backend/src` ger noll träffar.
- Servern vägrar starta utan giltig databasanslutning (`DATABASE_URL` eller injicerad testpool).
- Automatiserat HTTP-test verifierar att databasfel returnerar `503` utan minnesfallback.
- `/readyz` svarar `503` när PostgreSQL inte går att nå.

## Alternativ som övervägts

- **Behålla tyst fallback men visa en varning i UI:** Förkastat: datan förloras ändå vid omstart eller nedskalning och instanser driver isär.
- **Skrivkö i minnet som spelas upp när databasen kommer tillbaka:** Förkastat: kön försvinner vid omstart och skapar konflikter mellan instanser.
- **Fallback endast vid läsning:** Förkastat: visar inaktuell eller påhittad data som om den vore aktuell sanning.
