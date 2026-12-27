---
name: classify-ea-objects
version: "1.0.0"
description: Organisations- och molnneutral klassningsguide för AI-agenter som analyserar dokumentation, kodkataloger eller CMDB-dumpar och föreslår objekt i exekveringstreklövern (Applikation, Service, Komponent) samt Produkt, Leverantor och Information via MCP.
---

# Skill: Klassificera EA- och portföljobjekt (`classify-ea-objects`)

Använd denna skill när du trålar arkitekturdokumentation, kodkataloger, Entra-dumpar eller CMDB-export och ska föreslå hur observationer klassificeras i den uppstramade **Metamodell v2** utan att gissa, hitta på defaults eller blanda in organisationsspecifika begrepp.

## 1. Grundprincip: Molnneutralitet, Bevis & Fynd

1. **100 % organisations- och molnneutral:** Modellen gäller lika väl för OpenStack-VM:ar, Kubernetes-kluster, on-prem/mainframe, suveräna moln och publika moln eller SaaS. Använd `example.org` i alla exempel och antag aldrig en specifik kunds miljö.
2. **Använd MCP-kontrakten först:** Hämta gällande fält och stängda skalor via `get_classification_guide` och `get_proposable_fields` innan du lägger förslag med `propose_field_value` (`dryRun: true` som standard), `propose_object` eller `propose_relation`.
3. **Fynd-principen (tvinga aldrig in tvetydig data):** Om ett källobjekt inte passar rent i treklövern, tillhör **CMDB** (t.ex. en enskild värdserver `vm-prod-db-04.example.org`), eller om underlaget är motsägelsefullt ska du **rapportera ett `Fynd`** till människan med `evidenceLevel` (`Observed` | `Declared` | `Inferred`), `confidence` (`0–100`) och exakt källreferens i stället för att skapa ett gissat grafobjekt.

## 2. Avgränsningsregler för Exekveringstreklövern & Omgivande Typer

### A. `Applikation` (Affärs-/verksamhetsnära programvarulösning)
- **Vad som avgör:** Egen funktionell gräns, eget ansvar/ägarskap och egen livscykel (`architectureState`, `portfolioAction`, `operationalState`, `lifecycleState`, `workState`). UI krävs **inte** (`API`, `Worker`, `Batch`, `Function`, `ContainerApp` m.fl. är giltiga `applicationType`).
- **Sammanhållningsregel:** `API + worker` i samma kodbas/funktionella ansvar = **1** `Applikation`. Separat frontend- och backend-driftsättning som tillsammans utgör en och samma lösning = **1** `Applikation`.
- **Ägarskap & drift är attribut — inte typ:** Egenbyggd (`CustomBuilt`), inköpt (`PurchasedOnPrem`), PaaS (`PaaSBased`) eller `SaaS` samt `deployModel` (`VM` på OpenStack, `ContainerApp`, `OnPremServer`, `SaaS`) avgör `deliveryModel`/`deployModel` — inte huruvida objektet är en `Applikation`.
- **Aldrig en `Applikation`:** Testdata, extern juridisk organisation, hårdvara/VM-nod (`CMDB`-CI, speglas enbart via `externalKey` om motiverat), enskilt internt API-kontrakt eller repo-intern hjälpklass.

### B. `Service` (Exponerat tjänstekontrakt / Glidlager)
- **Vad som avgör:** Ett exponerat, konsumerbart tjänstekontrakt eller gränssnitt mellan aktörer/applikationer (`serviceKind`: `BusinessService` | `ApplicationService` | `TechnicalService` | `SharedPlatformService`), med `serviceType` (`REST_API`, `gRPC`, `GraphQL`, `EventTopic`, `SOAP`, `BatchQueue`, `MCP_Tool`), `serviceTier` (`Tier1`–`Tier4`), `sloClass` (`Gold` | `Silver` | `Bronze` | `Undefined`) och `owningApplicationId`.
- **Viktig gräns:** En `Service` är **kontraktet/glidlagret**, inte synonymt med kodbasen eller applikationen som realiserar den.

### C. `Komponent` (Återanvändbar logisk styrningsbyggsten)
- **Vad som avgör:** Logisk, återanvändbar programvaru-, plattforms- eller produktbyggsten (`componentType`: `Language`, `Runtime`, `FrameworkLibrary`, `Tool`, `PlatformService`, `ProductModule`, `Other`) värd att styra för livscykel/EOL, standardisering eller beroenderisk. Inget godtyckligt krav på antal konsumenter.
- **Skilj på relationerna:**
  - `COMPOSED_OF` (*Består av*): Intern logisk uppbyggnad som en `Applikation` eller `Service` innehåller (t.ex. språkruntime, ramverksbibliotek eller produktmodul).
  - `DEPENDS_ON` (*Använder*): Externt delat plattforms- eller verktygsberoende som applikationen använder.
- **Aldrig en `Komponent`:** Konkreta CI-/kluster-/VM-instanser (hör till CMDB), eller hundratals transitiva lockfile-hjälppaket utan portfölj-/EOL-relevans.

### D. `Produkt` vs `Leverantor` (Kommersiell förpackning vs Avtalspart)
- **`Produkt`:** Kommersiell programvarulicens eller SaaS-erbjudande som applikationen realiserar/köper in (`COMMERCIALIZED_AS` + `commercialProductId`, kardinalitet `0..1`).
- **Hosting-förbud:** Infrastruktur- och molnplattformar (t.ex. OpenStack-moln, Kubernetes-kluster eller publik PaaS) som bara *driftar* en egenbyggd applikation får **aldrig** kopplas som applikationens kommersiella `Produkt` (`COMMERCIALIZED_AS` / `USES_PRODUCT`).
- **`Leverantor`:** Juridisk avtalspart/tillverkare med normaliserad webbdomän i `vendorDomain` (t.ex. `vendor.example.org`) och ev. `parentVendorId` / `infraOwnerId`.

## 3. Härledd Säkerhet, `technicalControl` & CMDB-gräns

1. **Härledd säkerhetsklassning (`deriveTechnicalObjectSecurity`):** Föreslå **aldrig** `security`, `confidentiality`, `integrity`, `availability`, `gdpr` eller `article9Sensitive` direkt på `Applikation`, `Service`, `Komponent` eller `Integration`. Dessa härleds strikt som högsta nivå (*high-water mark*) från kopplade `Information`-objekt (`null` om koppling saknas — aldrig uppfunnen `"Public"`).
2. **Respektera `technicalControl`:** När `technicalControl = "None"` (t.ex. extern SaaS) eller `"ConfigurationOrIntegration"` har beställaren inte insyn eller ändringskontroll över leverantörens inre kodbas. Föreslå därför **aldrig** intern `COMPOSED_OF`-komponentnedbrytning, `techDebt`, `developedByTeamId` eller `operatedByTeamId` — dokumentera vid behov ett **Fynd** eller en granskad tom relationslista.
3. **CMDB-gräns:** Föreslå aldrig avvecklade/CMDB-fält (`gitRepoUrl`, `primaryLanguage`, `runtimeFramework`, `runtimeEnvironment`, `containerImage`, `hostingLocation`, `sbomArtifactUrl`, `ciPipelineUrl`, `subpath`, `defaultBranch`, `deploymentFrequency`, `hostingEnvironment`, `purl`) eller v1-fält (`state`, `action`, `operationalStatus`).
4. **Proveniens:** Ange alltid `sourceOfTruth`, `sourceRef`, `evidenceLevel` (`Observed` | `Declared` | `Inferred`) och realistisk `confidence` (`0–100`) i förslag och fynd.
