# frontend/AGENTS.md — Riktlinjer för React 19 + Vite 8-gränssnittet

## Syfte
`frontend/` tillhandahåller klientgränssnittet för **EA Studio** (`src/ea-studio/`, kollaborativ ritduk med Yjs), **APM Lens** (`src/apm-lens/`, 4-zons portfölj-, gransknings- och upphandlingsvyer) samt centraliserade webbstandard-codecs (`src/apm-lens/spreadsheetCodec.ts` och `src/ea-studio/svgExporter.ts`).

## Regler (får / får inte)
- **Delad datamodell & DTO:er:** Använd typer och validerare från `@shared` (`../shared`). Duplicera inte metamodell-enums i `frontend/src/` och lägg aldrig till `| (string & {})`.
- **Modulgränser:** Importera aldrig från `backend/`. Alla REST-anrop går via `getApiUrl` och `getAuthHeaders` i `src/apm-lens/apiClient.ts` (skapa inga lokala kopior).
- **Tillstånd & Yjs:** I EA Studio ska noder/kanter saneras före Yjs-skrivning, rum isoleras per `${boardId}-${pageId}`, lokala transaktioner filtreras (`event.transaction.local`) och databasfel vid sparning visas tydligt för användaren (ingen tyst överslagning).
- **Domänkontexter & modulstorlek:** Delad arbetsytetillstånd hålls per domän (`src/apm-lens/ApmGraphContext.tsx`, `src/ea-studio/EaStudioContext.tsx`) i stället för att skicka setters mellan komponenter; samtliga `.ts`- och `.tsx`-filer under `frontend/src/` ska hålla sig till max 800 rader (`scripts/check-component-size.cjs`).
- **Neutralitet & säkerhet:** Inga organisationsdomäner eller verkliga personnamn i UI-strängar eller testdata (`example.org`); autentiserade `.xlsx`/`.ods`-nedladdningar sker via Blob + `apiClient.ts` utan sårbara tredjeparts-Excel-paket.

## Styrande ADR:er
[ADR 0001](../docs/adr/0001-arkitekturbeslut-som-adr.md), [ADR 0002](../docs/adr/0002-monorepo-och-modulara-paketgranser.md), [ADR 0005](../docs/adr/0005-realtidssamarbete-med-yjs.md), [ADR 0014](../docs/adr/0014-pr-kvalitetsgrind-och-devsecops-kedja.md), [ADR 0017](../docs/adr/0017-gemensam-stangd-metamodell.md), [ADR 0019](../docs/adr/0019-beteendetester-och-databastester.md), [ADR 0020](../docs/adr/0020-leverantorsneutral-kodbas-och-exempeldata.md).

## Bygg, lint & test
```bash
npm --prefix frontend test
npm --prefix frontend run build
```
(`npm --prefix frontend test` kör `oxlint -D no-empty`, `tsc -b`, typkontroll av `../shared` samt `node --test tests/*.test.mjs`.)
