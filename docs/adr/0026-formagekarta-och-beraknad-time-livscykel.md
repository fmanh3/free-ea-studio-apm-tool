# ADR 0026: Förmågekarta, täckningsanalys & förändringsdriven TIME-livscykel (`METAMODEL_VERSION = 3`)

- **Status:** Accepterat
- **Datum:** 2026-12-28
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** Metamodell & graf (Modul 1), Portfölj & livscykel (Modul 2), Förvaltning & kvalitet (Modul 3)
- **Samverkar med:** [ADR 0006](0006-beslut-1a-platt-exekveringstreklover.md), [ADR 0008](0008-uppatharledning-av-realises.md), [ADR 0016](0016-metamodellversionering-och-migreringar.md), [ADR 0017](0017-gemensam-stangd-metamodell.md), [ADR 0025](0025-treklover-cmdb-grans-lcm-och-proveniens.md)

## Sammanhang

APM Lens saknade tidigare en dedikerad förmågebaserad arbetsyta (fråga `A4-01`) där arkitekter och verksamhetsägare kan modellera förmågor (`Formaga` L1–L3 via `CHILD_OF`) oberoende av organisatoriska produktområden, se var realiserande teknik saknas eller håller på att fasas ut, samt låta faktiska förändringsbehov styra livscykelbesluten (`portfolioAction` / `TIME` och `architectureState`).

Samtidigt behöver arkitekter kunna göra medvetna undantag från systemets beräknade livscykelrekommendation (t.ex. under en fryst budget eller pågående upphandling) utan att manuell avvikelse tyst blandas samman med automatiskt beräknade beslut.

## Beslut

1. **Förändringsdriven beräkning av `portfolioAction` (`TIME`) och `architectureState`:**
   - Rekommenderad `portfolioAction` (`Tolerate | Invest | Migrate | Eliminate`) och `architectureState` (`AsIs | Transition | Target`) beräknas deterministiskt och tillståndslöst från portföljens förändringsbehov i strikt prioritetsordning:
     - **P1 (Zon 4 `InitiativeImpactRow` & `decommissionTargetYear`):** Utpekad avveckling → `Eliminate` / `Transition`; införande/övertagande → `Invest` / `Target`; förändring → `Migrate` (vid hög skuld) annars `Invest` + `Transition`.
     - **P2 (Ersättningskandidater & EOL/`Hold`):** Öppen ersättningskandidat eller passerad/nära EOL / `Hold` på styrande komponent → `Eliminate` eller `Migrate` + `Transition`.
     - **P3 (Skjuvsömmar, teknisk skuld & förmågetyp):** Kritisk skjuvsöm (`S > 0.35`) eller hög/kritisk `techDebt` med hög kritikalitet → `Migrate` / `Transition`; låg skuld + hög/kritisk kritikalitet eller `Differentiating`-förmåga med mognadsgap → `Invest` / `AsIs` (eller `Target` om ej driftsatt); annars `Tolerate` / `AsIs`.
   - Varje beräkning levererar spårbara motiveringar (`calculationReasons: string[]`).

2. **Explicit överstyrningsmarkering & spårbarhet (`LifecycleAndClassificationFields`):**
   - Den delade metamodellen i `shared/src/metamodel.ts` utökas med fem valfria fält: `actionManualOverride?: boolean`, `stateManualOverride?: boolean`, `lifecycleOverrideReason?: string`, `lifecycleOverrideBy?: string` och `lifecycleOverrideAt?: string`.
   - När `actionManualOverride` eller `stateManualOverride` är `true` bevaras det manuellt sparade värdet som `effectiveAction`/`effectiveState`, markeras visuellt som manuell överstyrning med motivering i UI och API, och kan återställas med ett klick till systemberäknat värde.

3. **Tregradig täckningsstatus & proportionell `TIME`-stapel (`L3 → L2 → L1`):**
   - `covered` (*Täckt / Hållbar*): minst 1 realiserande livscykelobjekt (`Applikation`, `Service`, `Komponent` eller valfri `Produkt`) har effektiv `portfolioAction` i `Invest` eller `Tolerate`.
   - `phase_out_risk` (*Utfasningsrisk / Framtida lucka*): minst 1 realiserande objekt finns idag, men samtliga har effektiv `portfolioAction` i `Eliminate` eller `Migrate` utan hållbar `Target`-efterträdare.
   - `uncovered` (*Saknar täckning / Vit fläck*): `0` realiserande objekt (varken direkt eller ärvt längs `CHILD_OF`).
   - Valfria `Team`-kopplingar (`OWNED_BY`, `SUPPORTED_BY`, `SUPPORTS`) visas som organisatoriskt ansvar men påverkar inte `TIME`-stapelns andelar ([ADR 0008](0008-uppatharledning-av-realises.md)).

4. **Metamodellversion & SQL-migrering (`0006`):**
   - `METAMODEL_VERSION` räknas upp till `3` i `@shared` och `backend/src/db/migrations/0006_metamodel_v3_capability_lifecycle.sql` rensar eventuella feltypade override-nycklar och sätter `system_metadata.metamodel_version = '3'` idempotent ([ADR 0016](0016-metamodellversionering-och-migreringar.md)).

## Konsekvenser

**Positiva**
- Verksamhetsförmågor får tydlig livscykelkoppling från faktiska initiativ, EOL-horisont och skjuvning.
- Manuella avsteg från rekommenderad `TIME`/arkitekturstatus blir transparenta, motiverade och lätta att återställa.
- Delade DTO-kontrakt i `@shared` och sekventiell SQL-migrering håller DB, API och UI i synk.

**Negativa**
- Motorer för förmågetäckning måste kontinuerligt respektera både beräknade värden och manuella överstyrningsflaggor.
