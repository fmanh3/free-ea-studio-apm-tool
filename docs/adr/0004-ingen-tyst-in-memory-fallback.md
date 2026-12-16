# ADR 0004: Ingen tyst in-memory-fallback i produktion

- **Status:** Accepterat (ersätter tidigare praxis "Bimodal / Hybrid Safety", README-regel 1)
- **Datum:** 2026-12-16
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** Metamodell & graf, Förvaltning & kvalitet, Ritmiljö (EA Studio), AI- och agentgränssnitt, Plattform
- **Samverkar med:** [ADR 0003](0003-portabel-lagringsstrategi-och-data-adaptrar.md), [ADR 0005](0005-realtidssamarbete-med-yjs.md)

## Sammanhang

Systemet har haft en "bimodal" lagringsprincip. Om Neo4j eller Firestore saknas eller kastar fel växlar backend automatiskt och utan felmeddelande till datastrukturer i minnet:

- Grafoperationer i `backend/src/index.ts` (läsning och skrivning av noder och kanter, seed, import).
- Domäntillstånd i `backend/src/services/statePersistence.ts` (initiativ, upphandlingar, bedömningar, förslag, livscykel, omvärldsbevakning).
- Tavlor och mappar (Firestore `boards`), bland annat när MCP-verktyg sparar ändringar (`catch {}`).
- `/healthz` svarar `200 OK` även när Neo4j inte går att nå.

Lösningen infördes tidigt för ritverktyget, för att kollaborativ editering skulle tåla nätverksavbrott. Den byggde på ett missförstånd om hur Yjs fungerar. Yjs är en CRDT: klienten behåller sina ändringar vid avbrott och synkar när anslutningen kommer tillbaka, och `y-websocket` håller dokumenten i minnet på servern under sessionen. Kollaborativ editering behöver alltså ingen egen databas-fallback.

Därefter har mönstret spridits till APM Lens och domäntillståndet och skrivits in som princip i `README.md` och `docs/ARCHITECTURE.md`. Agenter som följer dokumentationen har därför fortsatt att bygga ut den tysta fallbacken.

**Konsekvenser av tyst fallback i produktion:**

1. **Tyst dataförlust.** Skrivningar som görs medan databasen är nere hamnar i minnet och försvinner när en Cloud Run-instans eller container skalas ned eller startas om. Användaren får ett lyckat svar.
2. **Splittrad sanning.** Med flera instanser kan en instans skriva till databasen och en annan till sitt minne. Olika användare ser då olika data.
3. **Felet syns inte.** `/healthz` svarar `200 OK`, så varken Cloud Run, Kubernetes, övervakning eller användare får veta att systemet är degraderat.
4. **Kontrollen undergrävs.** Beslut i granskningskön och bekräftade kvalitetssigill kan försvinna. Det går stick i stäv med syftet att säkerställa kontroll och kvalitet.

### Nuläge i GCP och val av varaktiga motorer (se även ADR 0003)

- **Firestore Native (`(default)`) är provisionerad** och IAM-kopplad till Cloud Run (`terraform/main.tf`).
- **Neo4j saknas i GCP-miljön** (`NEO4J_URI` är tom). Grafen i Cloud Run-demon har därför legat i minnet, och Neo4j AuraDB Free pausar efter 72 timmar utan aktivitet.
- Enligt [ADR 0003](0003-portabel-lagringsstrategi-och-data-adaptrar.md) är **PostgreSQL** (`postgres`) portabel standard för produktion medan **Firestore** (`firestore`) används för billig GCP-sandbox/demo. I båda dessa varaktiga lägen är tyst failover till minnet strikt förbjuden.

## Beslut

1. **Lagringsmotorn väljs uttryckligen vid start, per lager ([ADR 0003](0003-portabel-lagringsstrategi-och-data-adaptrar.md)):**
   - `GRAPH_STORE=memory | firestore | postgres | neo4j`
   - `STATE_STORE=memory | firestore | postgres`

   Valet görs en gång vid start och byts aldrig under körning. Saknas en av variablerna startar servern inte, i stället för att gissa utifrån om en anslutningssträng finns.

2. **Minneslagring är förbjuden i produktion:**
   Med `NODE_ENV=production` vägrar servern att starta om `GRAPH_STORE=memory` eller `STATE_STORE=memory` är satt, eller om en anslutning till den valda databasen saknas. All data i driftade miljöer (`postgres`, `firestore`, `neo4j`) är därmed varaktigt lagrad.

3. **Förbud mot tyst failover:**
   När en konfigurerad databas (PostgreSQL, Firestore eller Neo4j) kastar fel får systemet aldrig växla till minnet. Kan en skrivning inte sparas returneras ett fel (`503 Service Unavailable` med tydligt meddelande). Läsningar som inte kan göras returnerar också fel. De får aldrig ersättas med exempeldata eller gammalt innehåll i minnet.

4. **Minneslagringen är en isolerad adapter:**
   `memory`-implementationerna av `GraphRepository`, `GovernanceRepository`, `TransformationRepository` och `WorkspaceRepository` används bara för lokal utveckling och tester. All "försök databasen, annars minne"-logik i routes, tjänster och MCP-verktyg tas bort.

5. **En läscache är tillåten i `FirestoreGraphRepository`, en fallback är det inte:**
   För att skona Firestores läskvot när `GRAPH_STORE=firestore` (GCP-sandbox/demo) får grafen cachas i processen med Firestore som enda sanningskälla:
   - Skrivningar går alltid först till Firestore. Lyckas de inte returneras `503` och cachen ändras inte.
   - Cachen hålls aktuell via Firestores ändringslyssnare (`onSnapshot`), så att alla instanser ser samma data.
   - Tappar lyssnaren kontakten behandlas det som att databasen är otillgänglig: `/readyz` svarar `503`.
   *(När `GRAPH_STORE=postgres` läser systemet direkt mot indexerade SQL-tabeller utan lokal grafcache.)*

6. **Hälsokontrollen delas upp:**
   - `/livez`: processen lever. Används som liveness-probe. Kontrollerar inte databaser, så att Cloud Run eller Kubernetes inte startar om instanser i en loop när databasen har ett tillfälligt avbrott.
   - `/readyz`: de **konfigurerade** lagringsmotorerna (`GRAPH_STORE` och `STATE_STORE`) svarar på hälsoping (och eventuell `onSnapshot`-lyssnare lever). Svarar `503` annars. Används som startup-probe, readiness-probe och för driftlarm.
   - `/healthz` behålls tills vidare som alias för `/livez`.

7. **Fel får inte sväljas:**
   Tomma `catch {}` och `catch` som bara loggar en varning och fortsätter är förbjudna i lagringsanrop. Felet ska hanteras deterministiskt (t.ex. retry på idempotent läsning) eller föras vidare till anroparen som HTTP-/`JSON-RPC`-fel.

8. **Kollaborativ editering (EA Studio):**
   Yjs hanterar nätverksavbrott i klient och sessionscache ([ADR 0005](0005-realtidssamarbete-med-yjs.md)). Varaktig lagring av tavlor sker via `WorkspaceRepository` i Firestore eller PostgreSQL. Kan en tavla inte sparas ska användaren se ett tydligt felmeddelande i gränssnittet.

9. **Hårdkodad exempeldata används inte i produktion:**
   `mockScenarios` och övrig hårdkodad mock-data i `index.ts` flyttas till seed-data som bara laddas med `memory`-adaptern eller via ett uttryckligt administrativt seed-kommando.

## Konsekvenser

**Positiva**
- All produktionsdata är varaktigt lagrad utan tyst dataförlust eller splittrad sanning mellan instanser.
- Driftfel blir omedelbart synliga i `/readyz`, loggar, driftlarm och användargränssnitt.
- Betydligt enklare transportlager: en adapter per port väljs vid start i stället för fallback-grenar på ~40 ställen i `index.ts`.
- Ärligare tester som verifierar att lagringsfel ger `503` i stället för falsk trygghet i minnet.

**Negativa**
- Applikationen blir otillgänglig när den konfigurerade databasen ligger nere, i stället för att ge intryck av att fungera. Det är avsikten: synligt avbrott är bättre än tyst dataförlust.
- Lokal utveckling kräver att `GRAPH_STORE=memory` och `STATE_STORE=memory` sätts i `backend/.env` (medföljer i `.env.example`).
- Befintliga tester som verifierar tyst fallback (t.ex. i `persistenceAndDataModel.test.ts`) behöver skrivas om till att verifiera att fel propageras och returnerar `503`.

## Genomförande

1. Uppdatera `README.md` (regel 1) och `docs/ARCHITECTURE.md` (§3) enligt detta beslut och ADR 0003.
2. **Akut skydd i nuvarande Cloud Run-demo:** sätt `max_instances = "1"` i `terraform/main.tf` tills `GraphRepository` kör varaktig lagring, så att användare inte träffar olika instansminnen.
3. Inför `GRAPH_STORE`, `STATE_STORE` och startvalideringen för `NODE_ENV=production`.
4. Dela upp hälsokontrollen i `/livez` och `/readyz` och uppdatera `startup_probe`/`liveness_probe` i `terraform/main.tf`.
5. Inför de fyra domänportarna ([ADR 0003](0003-portabel-lagringsstrategi-och-data-adaptrar.md)) med `memory`- och `firestore`-adaptrar (inkl. `onSnapshot`-cache för grafen) och ta bort fallback-logik route för route.
6. Avveckla `statePersistence.ts` klumpdokument och ta bort samtliga tomma `catch {}` i REST- och MCP-lagring, samt visa felnotis i EA Studio vid misslyckat sparande.
7. Flytta `mockScenarios` till explicit seed och rulla därefter ut `postgres`-adaptrarna som portabel produktionsstandard ([ADR 0003](0003-portabel-lagringsstrategi-och-data-adaptrar.md)).

**Klart när:**
- Sökning efter tyst minnes-failover och tomma `catch {}` i lagringskod ger noll träffar i `backend/src`.
- Produktion och Cloud Run-demo startar med varaktig lagring (`postgres` eller `firestore`, aldrig `memory`) och `memory` blockeras vid `NODE_ENV=production`.
- Automatiserat HTTP-test verifierar att lagringsfel returnerar `503` utan att skriva i minnet eller ändra eventuell läscache.
- `/readyz` svarar `503` när vald graf- eller tillståndsdatabas (eller `onSnapshot`-lyssnaren) är nere.

## Alternativ som övervägts

- **Behålla tyst fallback men visa en varning i UI:** Förkastat: datan förloras ändå vid omstart eller nedskalning och instanser driver isär.
- **Skrivkö i minnet som spelas upp när databasen kommer tillbaka:** Förkastat: kön försvinner vid scale-to-zero och ger konflikter mellan instanser; eventuell asynkron kö måste i så fall vara varaktig (t.ex. via utbox-tabell i Postgres eller extern meddelandebuss).
- **Fallback endast vid läsning:** Förkastat: visar inaktuell eller påhittad data som om den vore aktuell sanning.
