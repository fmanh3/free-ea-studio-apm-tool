# ADR 0003: Portabel lagringsstrategi och dataadaptrar (`memory`, `firestore`, `postgres`, `neo4j`)

- **Status:** Accepterat (reviderar tidigare beslut "Neo4j för grafen, Firestore för tavlor")
- **Datum:** 2026-12-16
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** Metamodell & graf, Förvaltning & kvalitet, Initiativ, krav & upphandling, Ritmiljö (EA Studio), Plattform
- **Samverkar med:** [ADR 0004](0004-ingen-tyst-in-memory-fallback.md), [ADR 0012](0012-moln-och-ai-portabilitet.md), [ADR 0016](0016-metamodellversionering-och-migreringar.md)

## Sammanhang

Systemet har hittills utvecklats i prototypfas med ad hoc-lagring:

- `GraphStoreAdapter` i `backend/src/types/coreTypes.ts` hämtar och muterar noder och kanter, medan nästan all grafanalys (L3→L1 uppåthärledning, skjuvning, matriser, livscykel) körs i applikationslagret efter `getActiveGraphData()`.
- I den befintliga GCP-miljön saknas Neo4j (`NEO4J_URI` är tom), och gratisalternativet Neo4j AuraDB Free pausar efter 72 timmar utan aktivitet, vilket gör det olämpligt för drift.
- Domäntillståndet i `backend/src/services/statePersistence.ts` serialiserar hela domänarrayer som sex stora JSON-dokument under `apm_domain_state/{sliceKey}`. Det riskerar att slå i Firestores hårdgräns på 1 MiB per dokument och skapar *lost updates* när flera förfrågningar muterar olika poster samtidigt.
- Över 35 utspridda direkta anrop till Firestore (`db.collection("boards")...`, `proposals`, `folders` m.fl.) i `backend/src/index.ts`, `mcpServer.ts` och `specBuilder.ts` låser backend direkt till GCP Firestore SDK, samtidigt som domänmotorer håller lokalt muterbart tillstånd i processens RAM.

Om projektet ska kunna driftas seriöst i både billiga sandbox-/demomiljöer och i produktion hos organisationer med höga krav på portabilitet, transaktioner och datakontroll (valfritt moln eller on-premise) krävs en tydlig, enhetlig lagringsstrategi.

## Beslut

1. **Fyra lagringsadaptrar med tydliga miljöroller:**
   - `memory`: Lokal utveckling och snabba automatiska enhets-/API-tester utan externa beroenden. Förbjuden i produktion ([ADR 0004](0004-ingen-tyst-in-memory-fallback.md)).
   - `firestore`: Billig, serverlös sandbox- och demomiljö i Google Cloud (Cloud Run med scale-to-zero).
   - `postgres` (**PostgreSQL**): **Portabel standard för produktion** i valfritt moln (AWS, Azure, GCP, europeiska moln) eller on-premise / Kubernetes / Docker Compose. En enda databas att drifta, säkerhetskopiera och övervaka, med ACID-transaktioner, referensintegritet via främmande nycklar, indexerad `JSONB` för zonspecifika fält och `WITH RECURSIVE` för hierarki- och grannskapsfrågor.
   - `neo4j`: **Tillval för graflagret** när djupa graftraverseringar eller mycket stora portföljer motiverar en dedikerad grafdatabas (egen driftad Neo4j / Enterprise eller AuraDB Professional som inte pausar).

2. **Två obligatoriska miljövariabler vid start:**
   - `GRAPH_STORE=memory | firestore | postgres | neo4j`
   - `STATE_STORE=memory | firestore | postgres`

   Variablerna väljs uttryckligen vid serverstart och byts aldrig under körning. Följande standardprofiler gäller:

   | Miljöprofil | `GRAPH_STORE` | `STATE_STORE` | Syfte |
   |---|---|---|---|
   | Lokal utveckling & tester | `memory` | `memory` | Noll infrastrukturberoenden lokalt |
   | GCP Sandbox / Demo | `firestore` | `firestore` | Serverlös låg kostnad i Cloud Run |
   | Standardproduktion (portabel) | `postgres` | `postgres` | Rekommenderad standard i moln eller on-prem |
   | Enterprise storskalig graf | `neo4j` | `postgres` *(eller `firestore`)* | Tillval vid tung grafanalys |

3. **Partitionering i fyra teknikoberoende domänportar (Repositories) på entitetsnivå (`id`):**
   - **`GraphRepository`** *(Modul 1 & 2; stöds av `memory`, `firestore`, `postgres`, `neo4j`)*:
     CRUD och batch-upsert av `EANode` och `EAEdge`, kaskadradering av anslutna kanter vid nodradering, valfri `traverseNeighborhood(startId, maxDepth)` samt `ping()`.
   - **`GovernanceRepository`** *(Modul 3; stöds av `memory`, `firestore`, `postgres`)*:
     Fält- och strukturförslag per `id`, atomärt beslutsfattande med optimistisk statuskontroll (`status = 'pending'`), avslags-ignoreringslista (`dedupKey`), livscykel-/ersättnings-/omvärldsposter samt oföränderlig revisionslogg (`audit_events`).
   - **`TransformationRepository`** *(Modul 4; stöds av `memory`, `firestore`, `postgres`)*:
     Initiativ, påverkan (`impacts`), scenarier, kravbiblioteksversioner, upphandlingar (`Utkast → Fryst → Granskat`), kravbedömningar och marknadssonderingar per entitet med revisionskontroll (`expectedRevision`).
   - **`WorkspaceRepository`** *(Modul 5; stöds av `memory`, `firestore`, `postgres`)*:
     Mappar (`folders`), tavlor (`boards` med `expectedRevision`) och sidversioner (`page_versions`). Ersätter samtliga direkta `db.collection(...)`-anrop i REST-routes och MCP-server.

4. **Avveckling av dokument-klumpar (`statePersistence.ts`):**
   Ingen adapter får serialisera hela domänlistor som ett enda dokument. Varje nod, kant, förslag, initiativ, upphandling, mapp och tavla lagras under sitt eget `id` (t.ex. `ea_nodes/{id}`, `ea_edges/{id}`, `governance_proposals/{id}` i Firestore respektive normaliserade tabeller i PostgreSQL).

5. **Tillståndslösa domänmotorer:**
   Tjänsterna under `backend/src/services/` utformas som rena, tillståndslösa funktioner som tar emot och returnerar domänobjekt. Muterbara modulglobala arrayer i RAM tas bort så att flera backendinstanser kan dela databas utan splittrad sanning.

6. **Transaktionsgräns vid granskningsbeslut:**
   När både `GRAPH_STORE=postgres` och `STATE_STORE=postgres` används utförs godkännande av förslag, uppdatering av graf/domän och infogning i `audit_events` i en enda SQL-transaktion (`BEGIN ... COMMIT`). När graf och tillstånd ligger i skilda databasmotorer (t.ex. `neo4j` + `postgres` eller `firestore`) används idempotent tvåstegsapplicering (`applying → accepted`) med kompenserande felhantering.

7. **Delad kontraktstestsvit:**
   Varje domänport verifieras genom en gemensam kontraktstestsvit som körs mot `memory`-adaptern vid varje testkörning och mot en riktig `postgres:16`-container i CI ([ADR 0019](0019-beteendetester-och-adapterkontrakt.md)).

## Konsekvenser

**Positiva**
- Full moln- och driftportabilitet för produktionsmiljöer via PostgreSQL utan leverantörsinlåsning.
- Bibehållen möjlighet till nästintill gratis GCP-sandbox/demo via Firestore samt valfri uppgradering av enbart graflagret till Neo4j vid behov.
- Slut på 1 MiB-risk och *lost updates* från klumpdokumenten i `statePersistence.ts`.
- Atomära gransknings- och revisionsspår i standardproduktion (`postgres` + `postgres`).

**Negativa**
- Kräver refaktorering av domänmotorer från modulglobala arrayer till rena funktioner och avveckling av direkta Firestore-anrop i `index.ts` och MCP-modulen.
- Fyra portgränssnitt och upp till tre tillståndsadatrar (`memory`, `firestore`, `postgres`) plus fyra grafadaptrar måste hållas synkroniserade via kontraktstesterna.

## Genomförande

1. **Etapp 1 (Portar + `memory` + `firestore` + städad `neo4j`):** Inför de fyra domänportarna och entitetsbaserad lagring för `memory` och `firestore` (med `onSnapshot`-läscache i `FirestoreGraphRepository` enligt ADR 0004) samt kapsla in `neo4jEdgeMapper.ts` bakom `Neo4jGraphRepository`. Detta säkrar Cloud Run-demomiljön utan ny infrastrukturkostnad.
2. **Etapp 2 (`postgres` som produktionsstandard):** Implementera `PostgresGraphRepository`, `PostgresGovernanceRepository`, `PostgresTransformationRepository` och `PostgresWorkspaceRepository` med `pg`, numrerade SQL-migreringar (`METAMODEL_VERSION`, ADR 0016), `docker-compose.yml` samt `postgres:16`-service i GitHub Actions som kör hela kontraktstestsviten.

## Alternativ som övervägts

- **Behålla Neo4j som enda grafdatabas:** Förkastat för standarddrift eftersom AuraDB Free pausar efter 72 timmar och en driftad grafdatabas ökar kostnad och driftkomplexitet innan djupa Cypher-traverseringar faktiskt används.
- **Låg-nivå nyckel-värde-/dokumentwrapper över SQL och Firestore:** Förkastat eftersom det flyttar vidare 1 MiB-klumpproblemen och förlorar SQL-transaktioner, främmande nycklar och indexerad sökning i PostgreSQL.
- **Tung ORM (t.ex. Prisma eller TypeORM):** Förkastat för att hålla beroendeträdet minimalt, licenssäkert ([ADR 0018](0018-beroendelicenser-i-ci.md)) och ha full kontroll över SQL-migreringar, `JSONB` och `WITH RECURSIVE`.
