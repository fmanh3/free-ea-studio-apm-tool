# ADR 0025: Uppstramad treklöver, CMDB-gräns, 5 LCM-axlar & proveniens (`METAMODEL_VERSION = 2`)

- **Status:** Accepterat
- **Datum:** 2026-12-27
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** Metamodell & graf (Modul 1), Portfölj & livscykel (Modul 2), Förvaltning & kvalitet (Modul 3), AI- och agentgränssnitt (Modul 6)
- **Samverkar med:** [ADR 0003](0003-standardisering-pa-postgresql-och-jsonb.md), [ADR 0006](0006-beslut-1a-platt-exekveringstreklover.md), [ADR 0012](0012-moln-och-ai-portabilitet.md), [ADR 0016](0016-metamodellversionering-och-migreringar.md), [ADR 0017](0017-gemensam-stangd-metamodell.md), [ADR 0020](0020-leverantorsneutral-kodbas-och-exempeldata.md)

## Sammanhang

Tidigare version av den stängda metamodellen (`METAMODEL_VERSION = 1`) bar flera attribut på `Applikation` och `Komponent` som beskriver kodrepon, byggpipeliner, paketadresser och konkreta driftinstanser (`primaryLanguage`, `runtimeFramework`, `runtimeEnvironment`, `containerImage`, `gitRepoUrl`, `subpath`, `defaultBranch`, `ciPipelineUrl`, `deploymentFrequency`, `hostingLocation`, `sbomArtifactUrl`, `hostingEnvironment`, `purl`, felplacerat `Team.deliveryModel` samt otypade `operationalStatus`). Sådana inventariedetaljer hör hemma i ett kommande **CMDB**-verktyg i sviten, inte i ett Enterprise Architecture- och APM-verktyg.

Dessutom använde modellen generiska fältnamn (`state`, `action`) i stället för tydliga livscykelaxlar, blandade direkt inmatningsbar `security` på tekniska objekt med härledd informationsklassning, samt fyllde i tysta standardvärden vid nyskapande.

## Beslut

1. **Skarp gräns mot CMDB + enhetlig proveniensbrygga (`ProvenanceFields`):**
   - De 16 CMDB-/inventarie- och legacyfälten tas bort från `Applikation`, `Komponent` och `Team`, och avvisas av `validateEANodePayload`.
   - Samtliga objekt i metamodellen utökas med gemensamma `ProvenanceFields` (`externalKey`, `sourceOfTruth`, `sourceRef`, `lastVerifiedAt`, `evidenceLevel`, `confidence` i intervallet `0..100`) som länk mot CMDB och upptäcktskällor (t.ex. `https://cmdb.example.org/...`).
2. **Fem ortogonala, typade LCM-axlar & molnneutrala skalor på Treklövern (`Applikation`, `Service`, `Komponent`):**
   - `architectureState` (`AsIs | Transition | Target`), `portfolioAction` (`Tolerate | Invest | Migrate | Eliminate`), `operationalState` (`Active | Inactive | Closed`), `lifecycleState` (`Planned | Live | Sunset | Retired`) och `workState` (`NoChange | Planned | InProgress | Blocked`) + `decisionRef`, `environmentScope` (`dev | test | stage | prod`) och valfri `commercialProductId` (`COMMERCIALIZED_AS` mot `Produkt`, strikt åtskilt från OpenStack-/moln- eller on-prem-hosting).
   - `Applikation` får stängda, moln- och leverantörsneutrala skalor (`applicationType`, `applicationRole`, `deliveryModel`, `deployModel`, `technicalControl`, `technicalVisibility`, `semanticClassificationStatus`, `classificationComment`) utan AWS-/Azure-/GCP-låsning.
   - `Service` får `serviceKind`, `serviceTier`, `sloClass` och `owningApplicationId`.
   - `Komponent` får stängd `componentType` och relationen `COMPOSED_OF` läggs till i `CANONICAL_EDGE_TYPES`.
   - Befintliga styrkor (`tempo`, `annualTcoSek`, `entraAppIds`, `ssoStatus`, `credentialExpiryDate` och uppdelade teamroller) behålls intakta.
3. **Strikt härledd säkerhetsklassning:**
   - `security` (`Public | Internal | Confidential | Restricted`) begränsas till `InformationFields` och nekas på tekniska objekt (`Applikation`, `Service`, `Komponent`, `Integration`). Deras säkerhetsklassning härleds alltid som högsta nivå (*high-water-mark*) från kopplade `Information`-objekt (`null` om koppling saknas).
4. **PostgreSQL-migrering (`0005`), relationsgranskning & `METAMODEL_VERSION = 2`:**
   - SQL-migrering `0005_metamodel_v2_trefoil_lcm_and_provenance.sql` flyttar `state -> architectureState`, `action -> portfolioAction`, `operationalStatus -> operationalState`, normaliserar äldre `deliveryModel`/`componentType`, rensar bort CMDB-fält och teknisk `security`, uppdaterar `ea_edges_type_check` med `COMPOSED_OF`, skapar tabellen `technical_relation_reviews` (inkluderad i `portableSnapshot.ts`) samt räknar upp `system_metadata.metamodel_version` till `'2'` ([ADR 0016](0016-metamodellversionering-och-migreringar.md)).

## Konsekvenser

**Positiva**
- Ren separation mellan EA/APM-styrning och framtida CMDB-instansdata med spårbar proveniens per fält och objekt.
- Inga falska gissningar: saknade LCM-värden förblir `undefined` ("Inte bedömt än") och säkerhetsklassning speglar enbart faktisk `Information`.
- Lossless idempotent migrering i PostgreSQL och full snapshot-portabilitet via `portableSnapshot.ts`.

**Negativa**
- Befintliga motorer, vyer och tester måste uppdateras från `state`/`action` till `architectureState`/`portfolioAction` och ta bort CMDB-fälten.
