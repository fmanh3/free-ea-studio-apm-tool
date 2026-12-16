# ADR 0008: `REALISES` mot lövförmåga med uppåthärledning L3→L1

- **Status:** Accepterat
- **Datum:** 2026-12-16
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** Metamodell & graf, Portfölj & livscykel, Ritmiljö (EA Studio)
- **Samverkar med:** [ADR 0017](0017-gemensam-stangd-metamodell.md)

## Sammanhang

I en flernivåhierarki av förmågor (`Formaga` L1 → L2 → L3 via `CHILD_OF`) leder manuell koppling på varje nivå till dubbla kanter och inkonsistenta portföljbilder. Samtidigt visade kodanalysen att `eaWorkspaceEngine.ts` använde stavningen `"REALIZES"` medan `CanonicalEdgeType` och `capabilityRealisation.ts` använder `"REALISES"`.

## Beslut

1. **Kanonisk stavning är `REALISES`** (brittisk stavning) i hela metamodellen, backend, frontend och MCP. Förekomsten av `"REALIZES"` är ett fel som rättas och stoppas av den stängda unionen i [ADR 0017](0017-gemensam-stangd-metamodell.md).
2. **`Applikation` och `Service` kopplas med `REALISES` mot den mest detaljerade lövförmågan** (typiskt L3).
3. **Automatisk uppåthärledning:** `capabilityRealisation.ts` (och motsvarande vyer i ritverktyg och portföljmatris) härleder realiseringen automatiskt uppåt längs `CHILD_OF` (L3 → L2 → L1) utan dubbla kanter i databasen.

## Konsekvenser

**Positiva**
- Ren graf utan duplicerade `REALISES`-kanter på överordnade förmågor.
- Konsekvent täcknings- och sårbarhetsanalys på alla förmågenivåer.

**Negativa**
- Alla motorer och linser som räknar förmågetäckning måste gå via den delade härledningslogiken och samma stavning (`REALISES`).
