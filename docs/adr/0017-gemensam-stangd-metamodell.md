# ADR 0017: Gemensam stängd metamodell i `shared/`

- **Status:** Accepterat (ägarbeslut 2026-12-14, konkretiserat 2026-12-16)
- **Datum:** 2026-12-16
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** Metamodell & graf, Ritmiljö (EA Studio), AI- och agentgränssnitt
- **Samverkar med:** [ADR 0002](0002-monorepo-och-modulara-paketgranser.md), [ADR 0008](0008-uppatharledning-av-realises.md), [ADR 0016](0016-metamodellversionering-och-migreringar.md)

## Sammanhang

Metamodellen har varit duplicerad mellan `backend/src/types/coreTypes.ts`, `frontend/src/apm-lens/apmCoreTypes.ts` och `frontend/src/ea-studio/sharedDtoTypes.ts` (upp till ~29 överlappande typnamn). Dessutom innehöll backend öppna typtillåtelser som `EAObjectType | (string & {})` och `CanonicalEdgeType | (string & {})`.

Detta har redan orsakat verklig drift och buggar i koden:
- `eaWorkspaceEngine.ts` använder `"REALIZES"` medan `CanonicalEdgeType` och L3→L1-härledningen använder `"REALISES"`, vilket gör att kanter missas.
- Ytterligare odeklarerade relationstyper (`USES_COMPONENT`, `PACKAGES`, `RELATES_TO`) samt tre typer i `seedLandscape.ts` (`OPERATED_BY`, `USES_PRODUCT`, `PERSISTS`) finns utanför den kanoniska listan.
- Frontend och backend riskerar att tolka DTO:er och valideringsregler olika.

## Beslut

1. **En enda källa i `shared/`:**
   All kanonisk metamodell – `EAObjectType` (11 objekttyper), `CanonicalEdgeType`, delgränssnitt för `EANode`/`EAEdge`, DTO-kontrakt mellan API och frontend samt `METAMODEL_VERSION` – definieras **en gång** i monorepots gemensamma paket (`shared/`). Både `backend/` och `frontend/` importerar därifrån, och duplicerade kopior tas bort.

2. **Stängda unioner – inga `| (string & {})`:**
   Öppna typflyktvägar som `| (string & {})` på objekttyper, relationstyper och värdeskalor förbjuds i kodbasen. TypeScript-kompilatorn ska omedelbart stoppa stavfel som `REALIZES` eller odeklarerade relationstyper.

3. **Körningsvalidering i systemgränserna:**
   Inkommande data i REST-API:er, MCP-verktyg, import/seed och Neo4j/Firestore-mappning valideras vid körning (t.ex. med strikta Zod-scheman eller motsvarande typvakter genererade från samma kanoniska listor). Neo4j-etiketter och relationstyper får aldrig interpoleras från godtyckliga strängar utan att först passera den stängda whitelist-kontrollen.

4. **Driftstädning av befintliga avvikelser:**
   `REALIZES` rättas till `REALISES`, och samtliga övriga odokumenterade relationstyper (`OPERATED_BY`, `USES_PRODUCT`, `PERSISTS`, `USES_COMPONENT`, `PACKAGES`, `RELATES_TO`) ska antingen mappas till befintliga kanoniska typer eller uttryckligen beslutas in i `CanonicalEdgeType` genom uppdatering av metamodellen enligt [ADR 0016](0016-metamodellversionering-och-migreringar.md).

## Konsekvenser

**Positiva**
- Klasser av buggar som `REALIZES` vs `REALISES` fångas automatiskt vid bygge i stället för att tyst ge felaktig portföljanalys.
- API-kontraktet mellan backend och frontend kan inte längre driva isär i tysthet.

**Negativa**
- Befintliga felstavningar och odeklarerade edge-typer i seed- och motorfiler måste städas upp i samma steg som unionerna stängs.
