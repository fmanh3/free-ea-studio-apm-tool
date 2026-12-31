# AGENTS.md — Riktlinjer för AI-agenter och utvecklare i `free-apm-tool`

Detta dokument (tillsammans med modulvisa `AGENTS.md` i `backend/`, `frontend/` och `shared/`) är den **enda normerande källan** för all kodutveckling och alla agentverktyg (Copilot, Cursor, Antigravity, Claude Code, Codex m.fl.) i detta arkiv. Pekarfiler (`CLAUDE.md`, `GEMINI.md`, `.github/copilot-instructions.md`) får enbart hänvisa hit, och att införa egna verktygsspecifika regelkataloger (t.ex. `.cursor/rules`, `.agents/rules`) kräver ett föregående arkitekturbeslut (ADR). Läs alltid [docs/PRINCIPLES.md](docs/PRINCIPLES.md) och [docs/adr/README.md](docs/adr/README.md) (`0001`–`0028`) innan du ändrar arkitektur, persistens, datamodell, autentisering eller tester.

---

## 0. Arbetsflöde och grindar för agenter

1. **Granskad scope (`ready`):** Agenter får **enbart** påbörja implementation av GitHub-issues som har etiketten **`ready`** (granskade av människa avseende mål, moduler och ADR-påverkan).
2. **Test först i två commits (`*/src/` & `enhancement`):** Varje PR som ändrar produktionskod under `backend/src/`, `frontend/src/`, `shared/src/` eller `fleet-control/src/` (eller har etiketten `enhancement`) ska börja med en första commit som enbart ändrar/lägger till tester och faller mot `main`, följt av implementationscommit(s) som gör sviten grön (#218, #248, #283). Undantag medges enbart via den uttryckliga etiketten `skip-test-first` (som automatiskt eskalerar PR:en till `risk:high`).
3. **DCO (`Signed-off-by`):** Varje bidrag ska intygas enligt Developer Certificate of Origin via `git commit -s` eller raden `Signed-off-by: Namn <epost>` i PR-beskrivningen (#207).
4. **Risk och mänsklig granskning:** Känsliga ändringar i `shared/`, migreringar, auth, `adapters/`, `.github/`, `terraform/`, `scripts/`, diffar `> 400` rader / `> 12` filer eller etiketten `skip-test-first` ska granskas av människa (`Risk & Human Approval Gate`). Agenter får enbart höja riskklassning, aldrig sänka `risk:high`.

---

## 1. De 7 modulerna och deras PostgreSQL-repositories

Systemet är organiserat i 7 domänmoduler. Databasåtkomst sker enbart via 6 tunna moduler ovanpå `pg` (`Pool | PoolClient`) enligt [ADR 0003](docs/adr/0003-standardisering-pa-postgresql-och-jsonb.md) och [ADR 0021](docs/adr/0021-sessionshantering-i-postgresql.md):

1. **Metamodell & graf** → `graphRepo` (`ea_nodes`, `ea_edges`)
2. **Portfölj & livscykel** → `portfolioRepo` (`lifecycle_records`, `replacements`, `horizon_signals`)
3. **Förvaltning & kvalitet** → `governanceRepo` (`proposals`, `ignored_dedup_keys`, `audit_events`, sigill)
4. **Initiativ, krav & upphandling** → `transformationRepo` (`initiatives`, `initiative_impacts`, `scenarios`, `requirement_libraries`, `procurements`, `assessments`, `market_soundings`)
5. **Ritmiljö (EA Studio)** → `workspaceRepo` (`folders`, `boards`, `page_versions`)
6. **AI- och agentgränssnitt** → MCP-server (`POST /api/mcp`) och `LlmProvider`
7. **Plattform** → `sessionRepo` (`user_sessions`), `iamRepo` (`iam_access_policy`, `iam_roles`, `iam_role_groups`, `iam_users`), autentisering, hälsokontroller och CI/CD

Domänmotorerna under `backend/src/services/` ska vara rena, tillståndslösa funktioner utan muterbara globala arrayer i RAM.

---

## 2. Bindande regler (får aldrig brytas)

1. **Endast PostgreSQL (`DATABASE_URL`), ingen tyst fallback ([ADR 0003](docs/adr/0003-standardisering-pa-postgresql-och-jsonb.md), [ADR 0004](docs/adr/0004-ingen-tyst-in-memory-fallback.md), [ADR 0021](docs/adr/0021-sessionshantering-i-postgresql.md)):**
   * Inför aldrig ny lagring i minnet (`Map`/arrayer för noder, förslag, tavlor eller sessioner) och bygg aldrig *"försök databasen, annars minne"*-logik.
   * Använd ren standard-PostgreSQL (relationstabeller + `JSONB` + `WITH RECURSIVE`), utan C-tillägg som Apache AGE.
   * Svälj aldrig fel i lagringsanrop: noll tomma `catch {}`. Databasfel ska ge `ROLLBACK` och returnera `503 Service Unavailable` (eller JSON-RPC-fel i MCP).
2. **Gemensam, stängd metamodell ([ADR 0006](docs/adr/0006-beslut-1a-platt-exekveringstreklover.md), [ADR 0007](docs/adr/0007-beslut-1b-avveckling-av-system-och-verksamhetsprodukt.md), [ADR 0008](docs/adr/0008-uppatharledning-av-realises.md), [ADR 0017](docs/adr/0017-gemensam-stangd-metamodell.md)):**
   * All kanonisk datamodell hör hemma i det gemensamma `shared/`-paketet. Duplicera inte typer mellan `backend/` och `frontend/`.
   * **Förbjudet:** `| (string & {})` på objekttyper, relationstyper eller skalor, samt de pensionerade typerna `System` och `Verksamhetsprodukt`.
   * Kanonisk stavning är **`REALISES`** (aldrig `REALIZES`), med automatisk uppåthärledning `L3 → L2 → L1` längs `CHILD_OF`.
   * Ändringar i metamodellen kräver ADR, uppräknad `METAMODEL_VERSION` och SQL-migrering ([ADR 0016](docs/adr/0016-metamodellversionering-och-migreringar.md)).
3. **Human-in-the-Loop & sessionsbunden attestering ([ADR 0009](docs/adr/0009-granskningsko-sessionsattestering-och-agentsparr.md)):**
   * AI-agenter via MCP får endast föreslå ändringar (`dryRun: true` som standard), aldrig godkänna eller avslå i granskningskön.
   * Godkännande-endpoints tar alltid granskarens identitet uteslutande från den verifierade sessionen (`req.user`), aldrig från `req.body.reviewerName`. Maskinnycklar (`MCP_API_KEY`) och delade demokonton ska nekas med `403 Forbidden`.
4. **Riktiga beteendetester ([ADR 0019](docs/adr/0019-beteendetester-och-databastester.md)):**
   * Skriv HTTP- och MCP-tester mot injicerbar `createApp(db)` med PGlite / `postgres:17`, inklusive behörighet (`401`/`403`), konflikter (`409`) och databasfel (`503`).
   * Skriv **aldrig** nya tester som använder `fs.readFileSync` för att leta efter textsträngar i källkod, Dockerfile eller konfiguration.
5. **Leverantörsneutral kod & Apache-2.0 ([ADR 0013](docs/adr/0013-licens-apache-2-0.md), [ADR 0018](docs/adr/0018-beroendelicenser-i-ci.md), [ADR 0020](docs/adr/0020-leverantorsneutral-kodbas-och-exempeldata.md)):**
   * Lägg aldrig in kund- eller företagsspecifika domäner eller verkliga personnamn i kod, `.env.example`, Terraform-defaults, tester eller seeddata – använd `example.org`.
   * Projektet använder **Apache License 2.0**; enbart beroenden med tillåtande, Apache-2.0-kompatibla licenser enligt tillåtelselistan (`allow-licenses`) i CI tillåts.

---

## 3. Verifieringskommandon före PR

```bash
npm --prefix backend run lint:agents
npm --prefix backend run lint:boundaries
npm --prefix backend run lint:codeowners
npm --prefix backend test
npm --prefix frontend test
npm --prefix fleet-control test
terraform -chdir=terraform fmt -check
terraform -chdir=terraform/fleet-control fmt -check
```
