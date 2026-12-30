# shared/AGENTS.md — Riktlinjer för den delade metamodellen

## Syfte
`shared/` innehåller systemets enda kanoniska, stängda metamodell (`METAMODEL_VERSION`, 13 `EAObjectType` med diskriminerad `EANode`-union i `src/entities.ts`, 44 `CanonicalEdgeType`, K-R-T-/kritikalitetsskalor och körtidsvaliderare `validateEANodePayload`/`validateEAEdgePayload`) som delas av både `backend/` och `frontend/`.

## Regler (får / får inte)
- **Får:** Lägga till rena TypeScript-typer, konstanter och nollberoende valideringsfunktioner för EA-metamodellen.
- **Får inte:** Använda öppna strängar som `| (string & {})` på kanoniska enum-/unionstyper, återinföra `System`, `Verksamhetsprodukt` eller `REALIZES` (kanonisk stavning är `REALISES`), eller importera något från `backend/`, `frontend/`, `express`, `pg` eller `react`.
- **Metamodelländringar:** Varje ändring av objekttyper, relationstyper eller skalor kräver uppdaterad ADR, uppräknad `METAMODEL_VERSION` i `shared/src/` samt motsvarande idempotent SQL-migrering och `CHECK`-constraint i `backend/src/db/migrations/`.

## Styrande ADR:er
[ADR 0002](../docs/adr/0002-monorepo-och-modulara-paketgranser.md), [ADR 0006](../docs/adr/0006-beslut-1a-platt-exekveringstreklover.md), [ADR 0007](../docs/adr/0007-beslut-1b-avveckling-av-system-och-verksamhetsprodukt.md), [ADR 0008](../docs/adr/0008-uppatharledning-av-realises.md), [ADR 0016](../docs/adr/0016-metamodellversionering-och-migreringar.md), [ADR 0017](../docs/adr/0017-gemensam-stangd-metamodell.md), [ADR 0025](../docs/adr/0025-treklover-cmdb-grans-lcm-och-proveniens.md), [ADR 0026](../docs/adr/0026-formagekarta-och-beraknad-time-livscykel.md), [ADR 0027](../docs/adr/0027-diskret-relationsmodell-cti-och-metamodell-v4.md).

## Bygg & verifiering
```bash
npm --prefix shared run build
npm --prefix backend test
npm --prefix frontend test
```
