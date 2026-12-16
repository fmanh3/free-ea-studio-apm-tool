# ADR 0019: Tester verifierar beteende och adapterkontrakt, inte källkodstext

- **Status:** Accepterat
- **Datum:** 2026-12-16
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** Alla moduler
- **Samverkar med:** [ADR 0003](0003-portabel-lagringsstrategi-och-data-adaptrar.md), [ADR 0004](0004-ingen-tyst-in-memory-fallback.md), [ADR 0014](0014-pr-kvalitetsgrind-och-devsecops-kedja.md)

## Sammanhang

Befintliga domäntester täcker viktiga verksamhetsregler i motorerna (`sealEngine`, `capabilityRealisation`, `procurementEngine` m.fl.), men testsviten har tre strukturella svagheter:

1. **0 % API-täckning:** `backend/src/index.ts` startar HTTP-servern direkt vid import, vilket gör att varken `index.ts` eller `backend/src/routes/*` testas via riktiga HTTP-anrop.
2. **Låg täckning i kritiska nav:** `proposalsEngine`, `mcpServer` och `eaWorkspaceEngine` har låg körningstäckning.
3. **Källkodsläsande ("falska") tester:** Flera tester använder `fs.readFileSync` för att söka efter textsträngar i `index.ts`, `Dockerfile`, `terraform/main.tf`, `.github/workflows/deploy.yml`, `README.md` och `ARCHITECTURE.md`. Sådana tester kan bli gröna genom att ändra en kommentar eller text utan att verifiera verkligt körningsbeteende, och dubblerar jobb som redan sköts bättre av Gitleaks, Hadolint, Trivy, Zizmor och CodeQL.

## Beslut

1. **Injicerbar `createApp(ports)` utan bieffekter vid import:**
   HTTP- och WebSocket-applikationen exporteras som en fabrik (`createApp`) skild från serverstart (`server.ts`), så att testsviter kan starta isolerade HTTP-instanser med kontrollerade portar/adaptrar.

2. **Riktiga beteendetester för HTTP-API och MCP:**
   Varje router och kritisk endpoint ska verifieras via riktiga HTTP-/JSON-RPC-anrop som testar:
   - autentisering och behörighet (`401 Unauthorized`, `403 Forbidden` mot agenter/delade konton på `/decide`),
   - sessionsbunden identitet och skydd mot spoofing av `reviewerName`,
   - validering och affärsregler (`400 Bad Request`, `409 Conflict` t.ex. P23-jäv eller redan beslutat förslag),
   - felhantering vid otillgänglig databas (`503 Service Unavailable` utan minnes-fallback).

3. **Adapterkontraktstester i stället för mockad "lycklig" fallback:**
   Alla adaptrar för `GraphRepository`, `GovernanceRepository`, `TransformationRepository` och `WorkspaceRepository` måste passera en gemensam kontraktstestsvit (körs mot `memory` lokalt och mot `postgres:16` i CI).

4. **Utfasning av textletande tester:**
   Tester som läser källkod eller Markdown med `fs.readFileSync` för att leta efter nyckelord ska fasas ut och ersättas av beteendetester. Säkerhets- och konfigurationshygien i `Dockerfile`, Terraform och workflows kontrolleras av pipeline-verktygen ([ADR 0014](0014-pr-kvalitetsgrind-och-devsecops-kedja.md)).

## Konsekvenser

**Positiva**
- Testerna ger faktisk garanti för att behörighet, granskningskö, MCP-verktyg och felkoder fungerar i körning.
- Adapterbyten och refaktoreringar blir säkra eftersom kontraktstesterna skyddar likvärdigt beteende över `memory`, `firestore`, `postgres` och `neo4j`.

**Negativa**
- Kräver initial insats för att separera `createApp` från `listen()` och skriva HTTP- samt Postgres-integrationstester.
