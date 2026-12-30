# ADR 0027: Diskret relationsmodell (Class Table Inheritance), `Process`, `Avvikelse` & Metamodell v4 (`METAMODEL_VERSION = 4`)

- **Status:** Accepterat
- **Datum:** 2026-12-29
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** Metamodell & graf, Portfölj & livscykel, Förvaltning & kvalitet, Initiativ, krav & upphandling, Ritmiljö (EA Studio), AI- och agentgränssnitt, Plattform
- **Samverkar med:** [ADR 0003](0003-standardisering-pa-postgresql-och-jsonb.md), [ADR 0005](0005-realtidssamarbete-med-yjs.md), [ADR 0008](0008-uppatharledning-av-realises.md), [ADR 0016](0016-metamodellversionering-och-migreringar.md), [ADR 0017](0017-gemensam-stangd-metamodell.md), [ADR 0025](0025-treklover-cmdb-grans-lcm-och-proveniens.md), [ADR 0026](0026-formagekarta-och-beraknad-time-livscykel.md)

## Sammanhang

Tidigare versioner av `free-apm-tool` (`METAMODEL_VERSION = 1..3`) lagrade samtliga 11 kanoniska objekttyper i en gemensam `ea_nodes (props JSONB)`-tabell kombinerad med `ea_edges`, samt lagrade Zon 4-entiteter och ritytans flikar i breda `payload JSONB`-/array-kolumner. I `shared/` sammanslogs dessutom alla attribut i ett platt `EANode`-superinterface.

En grundlig datamodellsgranskning visade att denna struktur skapar tre onödiga svagheter i en **medvetet stängd, kanonisk metamodell** ([ADR 0017](0017-gemensam-stangd-metamodell.md)):
1. **OTLT/JSONB-drift och avsaknad av FK-integritet:** En enda tabell med `props JSONB` hindrar PostgreSQL från att upprätthålla datatyper, `NOT NULL` och riktiga `FOREIGN KEY`-constraints mellan specifika entiteter (`applications.domain_id -> product_domains(id)`, `products.vendor_id -> vendors(id)` m.fl.).
2. **Ontologisk sammanblandning i `EANode`:** Styrningsobjekt (`Person`, `Team`, `Information`, `Formaga`) exponerade tekniska exekveringsfält (`operationalState`, `lifecycleState`, `techDebt`) i typsystemet, och `Produkt` delade interface med `Leverantor`.
3. **Saknade konceptuella styrningstyper & epistemisk lucka:** Katalogen saknade lättviktig `Process` (affärsprocess/värdeflöde — ej BPMN), spårbar `Avvikelse` (arkitektur-/säkerhetsdispens) samt persisterade `quality_exceptions` för objekt som medvetet utretts och konstaterats sakna verksamhetsinformation utan att fabricera `Public`.

## Beslut

1. **Uppräkning till `METAMODEL_VERSION = 4` & 13 kanoniska objekttyper (`EA_OBJECT_TYPES`):**
   - De 11 befintliga typerna utökas med **`Process`** och **`Avvikelse`**. Öppna strängar (`| (string & {})`) och de pensionerade typerna `System` och `Verksamhetsprodukt` förblir strikt förbjudna.
   - `CANONICAL_EDGE_TYPES` utökas till 44 typer med **`SUPPORTS_CAPABILITY`**, **`USES_INFORMATION`**, **`SUPPORTED_BY_TECH`**, **`APPLIES_TO`** och **`SERVICE_VENDOR`**. Kanonisk stavning för förmågerealisation förblir **`REALISES`**.

2. **Strikt diskriminerad `EANode`-union i `shared/src/entities.ts`:**
   - `EANode` görs om till en 13-vägs diskriminerad union på `type`.
   - Endast exekveringsobjekten (`Applikation`, `Service`, `Komponent`, `Integration`) ärver `LifecycleAndClassificationFields` (`tempo`, `techDebt`, `operationalState`, `lifecycleState`, `workState`, `environmentScope` m.fl.). `Formaga` och `Produkt` behåller enbart beräknad/överstyrd `portfolioAction`/`architectureState` och override-metadata ([ADR 0026](0026-formagekarta-och-beraknad-time-livscykel.md)).
   - `ProduktNode` (`serviceVendorIds`) och `LeverantorNode` (`vendorDomain`, `orgNumber`, `legalName`, `parentVendorId`) separeras helt både i TypeScript-typerna och i körningsvalideringen `validateEANodePayload`.

3. **Skärpta domänfält för `Formaga`, `Information`, `Process` och `Avvikelse`:**
   - **`Formaga`:** Behålls som en gemensam entitet med ortogonalt kartperspektiv `perspective: "Business" | "Platform"` (`VF` vs `ITP`), stabil domänkod `code`, `capabilityCategory` (`Core | Supporting | Management`), obegränsat träd-djup (`level >= 1`), `maturityNote` samt `isDraft`.
   - **`Information`:** Stöder hierarkin `parentInformationId` samt ärliga trevärdesflaggor (`boolean | null`, där `null` = *ej bedömt*) för GDPR, Art. 9, NIS2 och tekniska skyddskrav.
   - **`Process`:** Konceptuell process (`Core | Supporting | Management`, `parentProcessId`, `domainId`, `ownerPersonId`) — uttryckligen ingen BPMN-exekveringsmotor.
   - **`Avvikelse`:** Arkitektur- eller säkerhetsdispens (`exceptionDomain`, `severity`, `status: Open | InProgress | Resolved | AcceptedRisk`, `expiresAt`, `ownerTeamId`, `approvedByPersonId`, `decisionId`, `remediationPlan`, `affectedObjectIds`).

4. **Målbild i PostgreSQL — Class Table Inheritance (CTI) & strikt `JSONB`-gräns:**
   - Systemets målarkitektur ersätter `ea_nodes`/`ea_edges` med ett tunt supertyp-identitetsregister `ea_objects (id, object_type, UNIQUE (id, object_type))` plus **13 diskreta entitetstabeller** i engelsk `snake_case`, normaliserade relationstabeller och skrivskyddade läsvyer (`v_ea_objects`, `v_ea_edges`) för `WITH RECURSIVE` — så att noll dubbel-lagring uppstår och även polymorfa tabeller (`quality_seals`, `quality_exceptions`, `initiative_impacts`, `decision_option_objects`) får äkta `FOREIGN KEY`-constraints.
   - Motsvarande normalisering gäller EA Studio (`board_pages`, `board_page_elements` med FK mot `ea_objects`, kaskad på `yjs_room_updates`) och Zon 4 (`decisions`, `decision_options`, `initiative_steps`, typat `Masterskap` med `information_id`, `document_links`, `assessment_evidences`).
   - **Strikt `JSONB`-policy:** Noll `props JSONB` eller `payload JSONB` på domän-, EA Studio-metadata eller Zon 4-entiteter. `JSONB` behålls enbart för EA Studios visuella canvas-geometri per flik och oföränderliga diff-/revisionssnapshots (`audit_events`, `proposals`).

## Genomförande (Stegvis i Epic M1, M2, S och M3)

1. **Del M1.1 (denna PR):** `ADR 0027`, reviderad `ADR 0003`, `shared/src/entities.ts` (diskriminerad `EANode`-union), `METAMODEL_VERSION = 4`, uppdaterad validering/fältkatalog samt `0007_metamodel_v4_types_and_constraints.sql` som synkar `ea_nodes`/`ea_edges`-`CHECK`-constraints och `metamodel_version = '4'` enligt [ADR 0016](0016-metamodellversionering-och-migreringar.md).
2. **Del M1.2–M1.3:** Full CTI-tabellmigrering i PostgreSQL via `0008_discrete_entity_schema_v4.sql` (`ea_objects` + 13 entitetstabeller + relationstabeller + `quality_exceptions` + vyer `v_ea_objects`/`v_ea_edges`), `portableSnapshot` v2 och UI-exponering för `Process`, `Avvikelse` och `quality_exceptions`.
3. **Epic M2, Epic S & Epic M3:** Rekursiv förmågekarta (`VF`/`ITP`, `1..N`), `Okänd`-livscykelrisk, normaliserade `board_pages`/`board_page_elements` + Yjs-kaskad i EA Studio (`0009_normalized_ea_studio_schema.sql` & `shared/src/studioTypes.ts`) samt normaliserad Zon 4-modell (`0010_normalized_zone4_schema.sql`) före IAM/RBAC (`ADR 0028`).

## Konsekvenser

**Positiva**
- Styrningsobjekt kan aldrig längre bära tekniska exekveringsfält vare sig i TypeScript eller via API-payloads.
- Ren separation mellan `Produkt` och `Leverantor` eliminerar fältkrockar permanent och möjliggör spårbara driftpartners (`serviceVendorIds`).
- `Formaga` (`VF`/`ITP`, obegränsat djup) och `Information` (hierarki + `boolean | null`) skapar en stadig grund för efterföljande CTI- och Zon 4-migreringar utan big-bang-omskrivning.

**Negativa**
- Kräver explicit typavsmalning (`node.type === "..."` eller `isTechnicalEANode(node)`) i motorer och formulär i stället för platt fältåtkomst på `EANode`.
- Delas medvetet upp över flera `risk:high`-granskade steg för att hålla diffar och verifiering hanterbara.
