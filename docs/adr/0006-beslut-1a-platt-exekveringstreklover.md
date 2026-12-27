# ADR 0006: Beslut 1A – platt exekveringstreklöver (`Applikation`, `Service`, `Komponent`)

- **Status:** Accepterat *(reviderad genom [ADR 0025](0025-treklover-cmdb-grans-lcm-och-proveniens.md))*
- **Datum:** 2026-12-16 *(reviderad 2026-12-27)*
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** Metamodell & graf, Portfölj & livscykel
- **Samverkar med:** [ADR 0007](0007-beslut-1b-avveckling-av-system-och-verksamhetsprodukt.md), [ADR 0017](0017-gemensam-stangd-metamodell.md), [ADR 0025](0025-treklover-cmdb-grans-lcm-och-proveniens.md)

## Sammanhang

Traditionella EA-modeller lider ofta av rekursivt nästlade applikationshierarkier där ingen vet vad som är system, delsystem, modul eller infrastrukturkomponent. Det förstör både TIME-bedömningar, livscykelspårning och skjuvningsberäkningar (*Shearing Layers*).

Samtidigt visade det tidigare kravet på minst två konsumenter (`>= 2`) för att registrera en `Komponent` att viktiga styrobjekt — såsom en styrd körmiljö, ett språkval eller en produktmodul med EOL- eller licenspåverkan på en enskild kritisk applikation — hamnade utanför styrningen eller föll tillbaka på manuella fritextfält i applikationen. Konkreta driftinstanser, paketlåsfiler och kodrepon hör däremot hemma i ett kommande **CMDB**, inte i APM Lens.

## Beslut

Zon 2 (*Exekvering & Leverantör*) organiseras som en **platt exekveringstreklöver** utan nästlad applikationshierarki:

1. **`Applikation` får aldrig nästlas i `Applikation`:** Varje logisk verksamhetsnära applikation ligger platt och bär affärskritikalitet, 5 ortogonala LCM-axlar (`architectureState`, `portfolioAction`, `operationalState`, `lifecycleState`, `workState`), SLO och förändringstakt ($\tau$).
2. **`Service` är det kontraktsbundna glidlagret:** En `Service` exponerar ett API/kontrakt (`EXPOSES_SERVICE` / `CONSUMES_SERVICE`) med låg skjuvning mot konsumenter, klassat med `serviceKind`, `serviceTier`, `sloClass` och `owningApplicationId`.
3. **`Komponent` är en logisk återanvändbar styrningsbyggsten:** `Komponent` modellerar logiska byggstenar inom en stängd typskala (`Language | Runtime | FrameworkLibrary | Tool | PlatformService | ProductModule | Other`) med egen livscykel och teknikradar, **utan krav på `>= 2` konsumenter** vid registrering. Relationen från `Applikation` skiljer mellan **`COMPOSED_OF`** (*Består av*, intern uppbyggnad) och **`DEPENDS_ON`** (*Använder*, delat plattformsberoende). En applikation utan komponenter (t.ex. SaaS) kan markeras som medvetet granskad i `technical_relation_reviews`. Konkreta driftinstanser, kluster, VM-noder och paketlåsfiler hör till CMDB och speglas enbart via `ProvenanceFields`.

## Konsekvenser

**Positiva**
- Entydiga, maskinverifierbara regler i `dataQualityEngine` och `seamsEngine` för skjuvning, EOL och teknisk skuld.
- Möjliggör styrning av strategiska byggstenar och produktmoduler redan från första konsumenten utan att blanda in CMDB-inventariedetaljer.
- Förhindrar uppblåsta applikationshierarkier samtidigt som SaaS-applikationer kan signeras som granskade utan tomhetsbrus.

**Negativa**
- Kräver tydlig skillnad i användargränssnitt och datakvalitet mellan `COMPOSED_OF` (*Består av*) och `DEPENDS_ON` (*Använder*) samt löpande granskning via SHA-256-relationsfingeravtryck.
