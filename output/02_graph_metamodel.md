# Enterprise Architecture Graph Metamodel Specification (Beslut 1A & 1B)

Detta dokument specificerar den kanoniska grafmetamodellen (Noder, Relationer, Kriterier) för **APM Lens** och **EA Studio**.
Enligt **Beslut 1A (#94)** och **Beslut 1B (#98)** är de tidigare objekttyperna `System` och `Verksamhetsprodukt` permanent avvecklade till förmån för entydiga, maskinsorterbara korgar:
- **Zon 1:** `Formaga` (L1–L3 med direkt kritikalitet, avbrottskonsekvens och uppåthärledning) samt `Produktomrade` (Domän med molntagg och kostnadsställe).
- **Zon 2:** Platt treklöver `Applikation`, `Service` (kontrakt/glidlager) och `Komponent` (endast delade $\ge 2$ konsumenter eller livscykelstyrda ramverk/runtimes) med polymorf skjuvning ($S = K \cdot |\log_{10}\tau_a - \log_{10}\tau_b|$).

---

## 1. Grundprinciper i Grafmetamodellen
1. **Riktningssemantik:** Alla relationer är typade och riktade för deterministisk traversering (Blast Radius, härledd påverkan i 1–3 led, skärningspunkter).
2. **Ingen nästlad Applikationshierarki:** `Applikation -> Applikation` är förbjudet. Organisatorisk/teknisk gruppering sker mot `Produktomrade` (`BELONGS_TO_DOMAIN`).
3. **Exkluderingsregel för 1:1-resurser:** En privat databas eller intern kö som endast tillhör en enda applikation är del av applikationens inre kapsling och modelleras aldrig som en fristående `Komponent`-nod.
4. **Uppåthärledning på Förmåga:** `REALISES` mot en L3-förmåga ärvs automatiskt uppåt längs `CHILD_OF` (L3 $\to$ L2 $\to$ L1) vid läsning utan dubbla kanter.

---

## 2. Objekttyper (Labels)

### 2.1 Produktomrade (Domain)
Organisatorisk och teknisk portföljdomän för spårbarhet mot molntaggar och ekonomistyrning.
- `id`, `name`, `description`
- `cloudDomainTag` (ex: `domain:payments-billing`), `costCenter`, `parentDomainId`, `domainOwnerPersonId`, `externalIds`

### 2.2 Formaga (Capability L1–L3)
Vad verksamheten kan och behöver göra, oberoende av teknisk implementation.
- `id`, `name`, `level` (1, 2, 3), `parentId`
- `strategicType` (`Differentiating`, `Core_Operational`, `Commodity`)
- `maturityNow` (1–5), `maturityTarget` (1–5)
- `criticality` (`Low`, `Medium`, `High`, `Critical`)
- `downtimeImpactPerHourSek` (avbrottskonsekvens i SEK/h), `impactNote`

### 2.3 Applikation (Deployable Application)
Självständigt driftsatt exekveringsenhet (container, API-workload, mobilapp, COTS-instans eller SaaS-tenant) med egen livscykel och eget ägarteam.
- `id`, `name`, `description`, `domainId`
- `tempo` ($\tau$ i månader), `criticality`, `techDebt`
- `state` (`AsIs`, `Transition`, `Target`), `action` (`Tolerate`, `Invest`, `Migrate`, `Eliminate`)
- `deliveryModel`, `hostingLocation`, `targetAvailabilitySlo`, `annualTcoSek`, `gitRepoUrl`, `primaryLanguage`, `runtimeFramework`

### 2.4 Service (Contractual Interface / Glidlager)
Exponerat, namngivet gränssnitt/kontrakt med externa konsumenter. Fungerar som arkitektoniskt glidlager i skjuvningsanalysen.
- `id`, `name`, `serviceType` (`REST_API`, `gRPC`, `GraphQL`, `SOAP`, `EventTopic`, `BatchQueue`, `MCP_Tool`)
- `contractRef`, `targetAvailabilitySlo`, `tempo` ($\tau$ i månader), `exposedByAppId`

### 2.5 Komponent (Shared Platform Service or Governed Framework/Runtime)
Delad plattformstjänst ($\ge 2$ konsumenter) eller livscykelstyrd byggsten kopplad till `Komponentversion` och `endoflife.date`.
- `id`, `name`, `componentType`, `version`, `eolProductSlug`, `endOfLifeDate`, `trackLifecycle`
- `tempo` ($\tau$ i månader), `techRadarStatus` (`Adopt`, `Trial`, `Assess`, `Hold`), `sharedConsumerCount`

### 2.6 Integration
Konkret anrops- och dataflöde med protokoll, kopplingsgrad $K$, initieringsmönster och ordnade mellanled (`viaComponentIds`).

### 2.7 Information (Informationsobjekt)
Kanonisk informationsmängd med K-R-T (`K1..K4`, `R1..R4`, `T1..T4`), GDPR/Art. 9, NIS2 och S/L/Ä-kvalificerad åtkomst (Master härleds ur `creates = true`).

### 2.8 Produkt, Leverantor, Team & Person
- **Produkt & Leverantor:** Licensavtal, SLA och motpartstyp (`Myndighet`, `Leverantor`, `Kund`, `Partner`, `Koncernintern`).
- **Team & Person:** Team Topologies med multi-team ansvar (`OWNED_BY`, `DEVELOPED_BY`, `OPERATED_BY`, `SECURED_BY`, `INTEGRATED_BY`, `SUPPORTED_BY`) samt styrroller.

---

## 3. Kärnrelationer (Edges)

| Källa | Relation | Mål | Beskrivning |
| :--- | :--- | :--- | :--- |
| `Formaga` | `CHILD_OF` | `Formaga` | Förmågehierarki (L3 $\to$ L2 $\to$ L1) |
| `Applikation` / `Team` / `Formaga` | `BELONGS_TO_DOMAIN` | `Produktomrade` | Domäntillhörighet |
| `Applikation` / `Service` / `Komponent` | `REALISES` | `Formaga` | Direkt förmågerealisering (ärvs uppåt) |
| `Applikation` | `EXPOSES_SERVICE` | `Service` | Applikation exponerar tjänstekontrakt |
| `Applikation` | `CONSUMES_SERVICE` | `Service` | Applikation konsumerar tjänstekontrakt (glidlager) |
| `Applikation` | `INTEGRATES` | `Applikation` | Direktintegration med kopplingsgrad $K$ |
| `Applikation` / `Service` | `DEPENDS_ON` | `Komponent` | Beroende till delad plattformskomponent / ramverk |
| `Applikation` / `Komponent` | `RUNS_ON_VERSION` | `Komponentversion` | Exakt livscykelspårad runtime-/databasversion |
| `Applikation` | `MASTER_OF` / `READS` / `WRITES` | `Information` | Informationsåtkomst med S/L/Ä (`creates`, `reads`, `updates`) |
| `Integration` | `TRANSPORTS` | `Information` | Data som flödar över integrationen |
| `Komponent` | `PERSISTS` | `Information` | Fysisk lagring i delad databas |
| `Applikation` | `USES_PRODUCT` | `Produkt` | Kommersiell licensnyttjande |
| `Produkt` | `SUPPLIED_BY` | `Leverantor` | Leverantörsavtal |
| `Zon 2-objekt` | `OWNED_BY` / `OPERATED_BY` m.fl. | `Team` | Polymorft multi-team ansvar |
