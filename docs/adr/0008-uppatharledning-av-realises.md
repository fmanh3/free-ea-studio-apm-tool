# ADR 0008: `REALISES` mot lövförmåga med uppåthärledning L3→L1

- **Status:** Accepterat *(reviderad)*
- **Datum:** 2026-12-16 *(reviderad 2026-12-28)*
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** Metamodell & graf, Portfölj & livscykel, Ritmiljö (EA Studio)
- **Samverkar med:** [ADR 0017](0017-gemensam-stangd-metamodell.md), [ADR 0026](0026-formagekarta-och-beraknad-time-livscykel.md)

## Sammanhang

I en flernivåhierarki av förmågor (`Formaga` L1 → L2 → L3 via `CHILD_OF`) leder manuell koppling på varje nivå till dubbla kanter och inkonsistenta portföljbilder. Samtidigt visade kodanalysen att `eaWorkspaceEngine.ts` använde stavningen `"REALIZES"` medan `CanonicalEdgeType` och `capabilityRealisation.ts` använder `"REALISES"`.

## Beslut

1. **Kanonisk stavning är `REALISES`** (brittisk stavning) i hela metamodellen, backend, frontend och MCP. Förekomsten av `"REALIZES"` är ett fel som rättas och stoppas av den stängda unionen i [ADR 0017](0017-gemensam-stangd-metamodell.md).
2. **Kopplingsbara objekt mot lövförmåga (`REALISES` vs organisatoriskt teamansvar):**
   - `REALISES` mot den mest detaljerade lövförmågan (typiskt L3) omfattar de livscykelhanterade byggstenarna **`Applikation`**, **`Service`** och **`Komponent`** samt valfri **`Produkt`** (när en kommersiell SaaS-/COTS-produkt kopplas med `REALISES` deltar den både i täckningsanalysen och förmågans `TIME`-stapel).
   - Valfria **`Team`**-kopplingar mot `Formaga` (`OWNED_BY`, `SUPPORTED_BY`, `SUPPORTS` samt `ownerTeamId`/`supportedByTeamId`) redovisas som organisatoriskt ansvar utan att räknas in i den tekniska `TIME`-fördelningen.
3. **Automatisk uppåthärledning:** Både TypeScript-härledningen (`capabilityRealisation.ts`, `capabilityMapEngine.ts`) och den rekursiva PostgreSQL-frågan i `graphRepo.ts` (`WITH RECURSIVE`) härleder `REALISES` för `('Applikation', 'Service', 'Komponent', 'Produkt')` konsekvent uppåt längs `CHILD_OF` (L3 → L2 → L1) utan duplicerade kanter i databasen. Motsvarande vyer i ritverktyg och portföljmatris använder samma delade härledningslogik.

## Konsekvenser

**Positiva**
- Ren graf utan duplicerade `REALISES`-kanter på överordnade förmågor.
- Konsekvent täcknings- och sårbarhetsanalys på alla förmågenivåer.

**Negativa**
- Alla motorer och linser som räknar förmågetäckning måste gå via den delade härledningslogiken och samma stavning (`REALISES`).
