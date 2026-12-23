# Bidra till `free-apm-tool`

Tack för att du vill bidra!

## Licens, DCO och bidragsvillkor (`Apache-2.0`)
Detta projekt är licensierat under **Apache License 2.0** ([LICENSE](LICENSE), [NOTICE](NOTICE)). Redan distribuerade versioner före licensbytet 2026-12-16 fortsätter att gälla under `GPL-3.0` för den som innehar dessa kopior ([ADR 0013](docs/adr/0013-licens-apache-2-0.md)).

I enlighet med **Apache-2.0 §5 (*Submission of Contributions*)** och **Developer Certificate of Origin (DCO 1.1)** intygar varje bidragsgivare sin rätt att skicka in koden genom att signera commits (`git commit -s`) eller ange `Signed-off-by: Ditt Namn <din@epost.se>` i PR-beskrivningen. CI blockerar PR:er som saknar giltig `Signed-off-by`-signatur.

## Kom igång med utvecklarmiljön

### Förutsättningar
- **Node.js `20.x` LTS** och npm
- **PostgreSQL 17**: Docker + Docker Compose (`postgres:17-alpine`) eller egen installation med samma värden som `docker-compose.yml`
- **Terraform `>= 1.5`** (valfritt lokalt för `terraform fmt -check` / `validate`)
- **GitHub CLI (`gh`)** för issues, PR och GitHub Project `#1`

### Steg för steg lokalt
```bash
# 1. Installera låsta beroenden per paket
npm --prefix backend ci
npm --prefix frontend ci

# 2. Bygg shared/ och backend (shared/ byggs automatiskt via backend-referens, eller kör npm --prefix shared run build)
npm --prefix backend run build

# 3. Starta lokal PostgreSQL 17 (Docker eller egen installation) och konfigurera backend/.env
docker compose up -d postgres          # eller egen PostgreSQL 17 (användare/lösenord/databas: apm/apm/free_apm)
cp backend/.env.example backend/.env   # Windows: copy backend\.env.example backend\.env
# Anpassa vid behov DATABASE_URL=postgres://apm:apm@localhost:5432/free_apm

# 4. Kör idempotent baslinje-seed och automatiserade tester
npm --prefix backend run db:seed
npm --prefix backend test
npm --prefix frontend test

# 5. Starta appen lokalt
npm --prefix backend start             # API på http://localhost:8080 (läser NODE_ENV m.m. från backend/.env)
npm --prefix frontend run dev          # i en andra terminal: appen på http://localhost:5173
```
Lokalt körs appen via Vite på http://localhost:5173. Backend serverar den byggda frontenden på :8080 bara när `NODE_ENV=production` (som i Docker-imagen). Logga in med `APP_SHARED_PASSWORD` från `backend/.env`.

*Tips:* `npm --prefix backend test` kör automatiskt mot PGlite lokalt (samt mot riktig PostgreSQL när `DATABASE_URL` är satt). Använd alltid explicit `git add <fil...>` i stället för `git add .` så att lokala exportfiler under `output/` eller `.env*` aldrig följer med i commits.

### GitHub-behörighet (`gh`) & Kanban-tavla (Project `#1`)
För att uppdatera statuskolumner (`Todo` → `In progress` → `Done`) på **GitHub Project `#1`** måste din `gh`-session ha OAuth-behörigheten **`project`** (detta är namnet på GitHubs scope, inte projektnamnet):
```bash
gh auth refresh -h github.com -s project
```
> **Obs:** Om miljövariabeln `GH_TOKEN` eller `GITHUB_TOKEN` är satt i ditt skal åsidosätter den nyckelringens `gh`-inloggning.

* **Etiketter och flöde:** Issues ordnas under `epic` och prioriteras med `prio:0` (blockerar nu), `prio:1` (innan fler parter släpps in) och `prio:2` (förbättring).
* **`ready`-grind:** En människa sätter etiketten **`ready`** när issue-beskrivning, berörda moduler och ADR-påverkan är godkända. **Agenter får enbart påbörja issues som bär etiketten `ready`**, och markerar då ärendet med `in progress` / Project `#1 → In progress` tills motsvarande PR är mergad (`Done`).
* **Test först i två commits (`*/src/` & `enhancement`):** Alla PR:er som ändrar produktionskod under `backend/src/`, `frontend/src/` eller `shared/src/` (eller har etiketten `enhancement`) verifieras i CI ([scripts/check-test-first-commits.cjs](scripts/check-test-first-commits.cjs), `#218`, `#248`) för att säkerställa att minst två commits finns och att den första committen enbart innehåller tester som är röda mot `main` innan implementationen läggs i efterföljande commit(s). För rena refaktoreringar utan beteendeändring finns den uttryckliga undantagsetiketten **`skip-test-first`**, som automatiskt eskalerar PR:en till **`risk:high`**.
* **Sökvägs- & storleksbaserad PR-riskklassning + mänsklig spärr (`Risk & Human Approval Gate`):** Workflowet `.github/workflows/pr-risk-classification.yml` och skriptet [scripts/check-pr-risk-and-approval.cjs](scripts/check-pr-risk-and-approval.cjs) sätter automatiskt `risk:high` (raise-only) om PR:en berör känsliga sökvägar (`shared/`, `backend/src/db/migrations/`, `backend/src/routes/authRoutes.ts`, `backend/src/server.ts`, `backend/src/adapters/`, `.github/`, `terraform/`, `scripts/`, `Dockerfile`, `architecture-boundaries.json`, `any-baseline.json`), ändrar `> 400` rader (exkl. `package-lock.json`) eller `> 12` filer, **eller** bär undantagsetiketten **`skip-test-first`**. För `risk:high` krävs minst ett `APPROVED`-godkännande på aktuell `head.sha` från en mänsklig granskare i [.github/CODEOWNERS](.github/CODEOWNERS) som inte är författaren (agenter kör som `fmanh3-agent` utan `workflow`/`admin`-rättigheter, medan människan granskar som `@fmanh3` i webbläsaren). Lågrisk-PR:er (`risk:low`) får grön status direkt.
* **`CODEOWNERS` per domänmodul (`#214`, `#259`):** [.github/CODEOWNERS](.github/CODEOWNERS) är organiserad efter de 7 domänmodulerna i `AGENTS.md` (i stället för tekniska lager) och verifieras av [scripts/check-codeowners.cjs](scripts/check-codeowners.cjs) (`npm --prefix backend run lint:codeowners`). Så snart fler än en mänsklig ägare anges aktiveras kravet på minst två mänskliga ägare per domänmodul automatiskt.
* **Versionerade utvecklingsskills, lås-/regeltester & modell-eval:** [.github/skills/README.md](.github/skills/README.md) dokumenterar projektets arbetsflödes- och domänskills. Varje ändring kräver uppdaterad hash i `.github/skills/skills-lock.json` (`npm --prefix backend run lint:skills` / `node scripts/verify-dev-skills.cjs --write-lock`), obligatoriska instruktionsmarkörer i `SKILL.md` och gröna deterministiska regeltester i `.github/skills/rule-fixtures.json`. Riktig on-demand modell-eval som matar faktisk `SKILL.md`-text till `LlmProvider` körs vid behov med `npm --prefix backend run eval:skills` mot `.github/skills/llm-eval-prompts.json` (ej i varje PR).
* **Nyckeltal för agentflödet (`audit-finding`):** Skriptet `scripts/collect-agent-flow-metrics.cjs` och det schemalagda workflowet `.github/workflows/agent-flow-metrics.yml` samlar veckovis in ledtid, re-work/CI-utfall, `risk:high`-andel, `any`-ratchet och buggar efter merge märkta med etiketten `audit-finding`.

### Hantering av Dependabot och beroendeuppgraderingar
- `.github/dependabot.yml` grupperar `minor`- och `patch`-uppdateringar per ekosystem (`npm` `/backend`, `npm` `/frontend`, `docker`, `terraform`, `github-actions`) med 7 dagars `cooldown`. Repo-/modulägare granskar och mergar gröna `minor-and-patch`-grupper veckovis.
- **`major`-uppdateringar mergas aldrig direkt ur Dependabot:** varje brytande major-uppgradering (t.ex. Express 5, TypeScript 7, y-websocket 3 eller plattformsbyte från Node 20 LTS) ska hanteras via ett eget `prio:2`-issue med konsekvensanalys (och ADR vid plattforms-/protokollskifte).

* **Personliga agentregler:** Regler som bara rör din egen arbetsstation (t.ex. OneDrive-synkade kataloger eller platta branchnamn utan `/`) läggs i dina globala instruktionsfiler (`~/.claude/CLAUDE.md`, `~/.gemini/AGENTS.md`) — inte i repots delade `AGENTS.md`.

## Regler vid ändringar
1. **Läs principer och arkitekturbeslut:** Kontrollera [docs/PRINCIPLES.md](docs/PRINCIPLES.md), relevanta ADR:er i [docs/adr/README.md](docs/adr/README.md) samt root- och modul-`AGENTS.md` (`AGENTS.md`, `backend/AGENTS.md`, `frontend/AGENTS.md`, `shared/AGENTS.md`).
2. **Större vägval och metamodelländringar:** Skapa eller uppdatera en ADR (`docs/adr/`) vid ändrad arkitektur. Om metamodellen ändras ska även `METAMODEL_VERSION` räknas upp och en idempotent SQL-migrering läggas till ([ADR 0016](docs/adr/0016-metamodellversionering-och-migreringar.md), [ADR 0017](docs/adr/0017-gemensam-stangd-metamodell.md)).
3. **Beteendetester:** Nya endpoints, affärsregler och databasfrågor ska täckas av beteendetester ([ADR 0019](docs/adr/0019-beteendetester-och-databastester.md)).
4. **Beroendelicenser:** Endast beroenden med tillåtande, Apache-2.0-kompatibla licenser enligt tillåtelselistan (`allow-licenses`) i CI får användas ([ADR 0018](docs/adr/0018-beroendelicenser-i-ci.md)).
5. **Leverantörsneutralitet:** Använd aldrig riktiga personuppgifter eller organisationsdomäner i kod, tester eller exempeldata – använd alltid `example.org` ([ADR 0020](docs/adr/0020-leverantorsneutral-kodbas-och-exempeldata.md)).

## Skydd av `main` och Merge Queue
- `main` skyddas av ett aktivt GitHub-ruleset (**Skydda main**): ingen direkt push, ingen force-push och ingen radering av grenen är tillåten (inga undantag för administratörer). Alla ändringar måste gå via Pull Request med gröna statuscheckar för **Build, Lint, Validate & Automated Test Suite**, **DevSecOps Security Gate (SCA, Secrets, IaC, Container & Workflow Audit)** och **Risk & Human Approval Gate**.
- **Merge Queue:** Ej aktiverad i nuläget eftersom PR-takten ännu är låg, varje PR redan kör hela `postgres:17`-sviten och produktionsutrullningen skyddas av sekventiell `gcp-production-deploy`-concurrency. Omprövas när flera parter arbetar parallellt och mergar flera PR:er per timme.

## Verifiering lokalt före Pull Request
```bash
npm --prefix backend test
npm --prefix frontend test
terraform -chdir=terraform fmt -check
```
