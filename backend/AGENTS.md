# backend/AGENTS.md — Riktlinjer för Node/Express/PostgreSQL-backend

## Syfte
`backend/` ansvarar för PostgreSQL-persistens och SQL-migreringar (`src/db/`), rena tillståndslösa domänmotorer (`src/services/`), modulära REST-routrar (`src/routes/`), MCP JSON-RPC-servern (`src/mcp/`), yttre portabilitetsadaptrar (`src/adapters/`), Yjs WebSocket-synk över PostgreSQL `LISTEN / NOTIFY` samt sammansättning i `src/app.ts` och `src/server.ts`.

## Regler (får / får inte)
- **Persistens & felhantering:** Använd enbart standard-PostgreSQL via `src/db/repos/`. Inför inga nya globala `Map`/array-cacher i RAM för domänstate eller sessioner, inga tomma `catch {}` och ingen tyst in-memory-fallback (returnera HTTP `503` vid databasfel).
- **Modulgränser:**
  - `src/types/` får bara importera från `shared/` och `src/types/`.
  - `src/services/` får inte importera `routes/`, `mcp/`, `adapters/`, `app.ts`, `server.ts` eller `frontend/`.
  - `src/db/` får inte importera `routes/`, `mcp/`, `adapters/`, `app.ts` eller `server.ts` (och endast typimporter från `services/` i repos).
  - `src/routes/` får inte importera andra `*Routes.ts`-filer direkt (dela via `routeContext.ts`) och inte anropa `pg` direkt; lägg alltid `createApiRateLimiter()` på nya `Router()`-instanser.
  - **Domänbaserade repository-gränser (#258):** Varje domänmodul (1–7) i `src/services/` och `src/routes/` får enbart importera sitt eget domän-repository (`+ graphRepo` i Modul 1–5; `sessionRepo` och `iamRepo` strikt isolerade till Modul 7) enligt `architecture-boundaries.json` — importera aldrig paraplyfilen `src/db/index.ts` i `services/` eller `routes/`.
  - Logga aldrig okontrollerade strängar utan att sanera `\r`/`\n` och undvik polynomiella regexar med kvantifierare (`/+$/` osv.).
- **Human-in-the-Loop:** Granskningsbeslut ska alltid ta identitet från `req.user` (aldrig `req.body`) och neka `MCP_API_KEY` samt `dev_password` i produktion med `403`.
- **Tester:** Skriv HTTP-/MCP-/DB-beteendetester mot `createAppBundle()`/`startServer()` med PGlite eller `postgres:17`, aldrig textgreppande `fs.readFileSync`-tester över källkod.

## Styrande ADR:er
[ADR 0002](../docs/adr/0002-monorepo-och-modulara-paketgranser.md), [ADR 0003](../docs/adr/0003-standardisering-pa-postgresql-och-jsonb.md), [ADR 0004](../docs/adr/0004-ingen-tyst-in-memory-fallback.md), [ADR 0005](../docs/adr/0005-realtidssamarbete-med-yjs.md), [ADR 0009](../docs/adr/0009-granskningsko-sessionsattestering-och-agentsparr.md), [ADR 0011](../docs/adr/0011-mcp-som-primart-agentgranssnitt.md), [ADR 0012](../docs/adr/0012-moln-och-ai-portabilitet.md), [ADR 0016](../docs/adr/0016-metamodellversionering-och-migreringar.md), [ADR 0019](../docs/adr/0019-beteendetester-och-databastester.md), [ADR 0021](../docs/adr/0021-sessionshantering-i-postgresql.md), [ADR 0028](../docs/adr/0028-instanslokal-behorighetshantering-iam-och-root.md).

## Bygg, lint & test
```bash
npm --prefix backend run build
../frontend/node_modules/.bin/oxlint -D no-empty --deny-warnings ./backend/src ./backend/scripts
npm --prefix backend run lint:boundaries
npm --prefix backend test
npm --prefix backend run db:seed
```
