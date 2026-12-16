# ADR 0019: Tester verifierar beteende mot riktig PostgreSQL, inte källkodstext

- **Status:** Accepterat
- **Datum:** 2026-12-16
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** Alla moduler
- **Samverkar med:** [ADR 0003](0003-standardisering-pa-postgresql-och-jsonb.md), [ADR 0004](0004-ingen-tyst-in-memory-fallback.md), [ADR 0014](0014-pr-kvalitetsgrind-och-devsecops-kedja.md)

## Sammanhang

Befintliga domäntester täcker viktiga verksamhetsregler i motorerna (`sealEngine`, `capabilityRealisation`, `procurementEngine` m.fl.), men testsviten har tre strukturella svagheter:

1. **0 % API-täckning:** `backend/src/index.ts` startar HTTP-servern direkt vid import, vilket gör att varken `index.ts` eller `backend/src/routes/*` testas via riktiga HTTP-anrop.
2. **Låg täckning i kritiska nav:** `proposalsEngine`, `mcpServer` och `eaWorkspaceEngine` har låg körningstäckning.
3. **Källkodsläsande ("falska") tester:** Flera tester använder `fs.readFileSync` för att söka efter textsträngar i `index.ts`, `Dockerfile`, `terraform/main.tf`, `.github/workflows/deploy.yml`, `README.md` och `ARCHITECTURE.md`. Sådana tester kan bli gröna genom att ändra en kommentar eller text utan att verifiera verkligt körningsbeteende, och dubblerar jobb som redan sköts bättre av Gitleaks, Hadolint, Trivy, Zizmor och CodeQL.

## Beslut

1. **Injicerbar `createApp(db)` utan bieffekter vid import:**
   HTTP- och WebSocket-applikationen exporteras som en fabrik (`createApp`) skild från serverstart (`server.ts`), så att testsviter kan starta isolerade HTTP-instanser mot en testdatabas utan att öppna produktionsportar eller binda processignaler globalt.

2. **Riktig PostgreSQL i tester – inga handskrivna in-memory-mockar:**
   - **Snabba lokala tester:** Körs mot **PGlite** (`@electric-sql/pglite`, riktig PostgreSQL kompilerad till WASM i Node under `Apache-2.0`), som kör exakt samma SQL-migreringar, `FOREIGN KEY`-skydd, `CHECK`-constraints och `JSONB`-frågor på bråkdelen av en sekund utan Docker.
   - **CI-pipeline (`deploy.yml`):** Kör SQL-migreringar och API-/integrationstester mot en riktig `postgres:17-alpine` service-container.
   - Handskrivna `InMemoryRepository`-mockar som kan glida isär från produktionsdatabasen skapas inte.

3. **Riktiga beteendetester för HTTP-API och MCP:**
   Varje router och kritisk endpoint ska verifieras via riktiga HTTP-/JSON-RPC-anrop som testar:
   - autentisering och behörighet (`401 Unauthorized`, `403 Forbidden` mot agenter/delade konton på `/decide`),
   - sessionsbunden identitet och skydd mot spoofing av `reviewerName`,
   - validering, ACID-transaktioner och affärsregler (`400 Bad Request`, `409 Conflict` t.ex. P23-jäv eller redan beslutat förslag),
   - felhantering vid otillgänglig eller fallerande databas (`503 Service Unavailable` utan tyst fallback).

4. **Utfasning av textletande tester:**
   Tester som läser källkod eller Markdown med `fs.readFileSync` för att leta efter nyckelord ska fasas ut och ersättas av beteendetester. Säkerhets- och konfigurationshygien i `Dockerfile`, Terraform och workflows kontrolleras av pipeline-verktygen ([ADR 0014](0014-pr-kvalitetsgrind-och-devsecops-kedja.md)).

## Konsekvenser

**Positiva**
- Testerna ger verklig garanti för SQL-frågor, constraints, transaktioner, behörighet, granskningskö och felkoder i körning.
- Noll dubbelarbete mellan testkod och produktionskod eftersom inga egna in-memory-lagringsmockar behöver underhållas.

**Negativa**
- Kräver initial insats för att separera `createApp(db)` från `listen()`, sätta upp PGlite lokalt och `postgres:17` som service i GitHub Actions.
