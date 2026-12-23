# ADR 0024: Fleet Control Plane, Throwaway-miljöer med TTL och Asymmetrisk Ed25519 SSO-Broker

- **Status:** Accepterat
- **Datum:** 2026-12-23
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** Plattform, säkerhet & CI/CD (Modul 7)
- **Samverkar med:** [ADR 0003](0003-standardisering-pa-postgresql-och-jsonb.md), [ADR 0009](0009-granskningsko-sessionsattestering-och-agentsparr.md), [ADR 0012](0012-moln-och-ai-portabilitet.md), [ADR 0014](0014-pr-kvalitetsgrind-och-devsecops-kedja.md), [ADR 0020](0020-leverantorsneutral-kodbas-och-exempeldata.md), [ADR 0021](0021-sessionshantering-i-postgresql.md), [ADR 0022](0022-csp-och-kortlivade-mcp-tokens.md), [ADR 0023](0023-multi-instans-och-separata-miljoer.md)

## Sammanhang

[ADR 0023](0023-multi-instans-och-separata-miljoer.md) fastslog att plattformen skalar till separata miljöer och kundorganisationer genom isolerade single-tenant-instanser snarare än delad multi-tenancy i samma databas. Den manuella GitHub Environments-kedjan (`dev → prod`) är väl anpassad för långlivade kanoniska miljöer, men stöter på fem skalningshinder när vi vill kunna skapa, driva och avveckla kortlivade *throwaway*-testmiljöer (`ephem-*`) och tiotals till hundratals likformiga kundinstanser (`cust-*`):

1. GCP begränsar antalet IAM Service Accounts till **100 per projekt**, medan Cloud Run klarar **1 000 tjänster per region** med `minScale = 0`.
2. Google OAuth tillåter varken wildcards (`*.run.app`) i JavaScript-ursprung eller API-registrering, vilket tvingar fram manuell konsolregistrering för varje ny instans-URL.
3. Separata GitHub Environments + `terraform init`/`apply` per kund blir tungrott för tillfälliga demos, PR-miljöer och snabb kundprovisionering.
4. Tillfälliga miljöer riskerar att bli liggande utan tvingande TTL och automatisk städning, medan kundinstanser kräver garanterad och verifierad `.json.gz`-arkivering före nedrivning.

## Beslut

### 1. Kanonisk kedja (`dev`, `prod`, `control`) skyddas alltid
- Befintlig pipeline för `dev` och `prod` fortsätter drivas oförändrad via GitHub Actions och Terraform.
- Instans-ID:n `dev`, `prod` och `control` är reserverade i Fleet Control Plane och får aldrig modifieras, pausas eller avvecklas av flottautomation.

### 2. Strikta livscykelklasser: `ephem-*` vs `cust-*`
- **`ephem-<slug>` (Throwaway / Test, `APP_ENV=staging`):**
  - Kräver obligatorisk livslängd (**TTL**, standard 8 timmar, max 7 dygn).
  - Tillåter både central SSO-broker och valfritt genererat testlösenord samt seedad exempeldata.
  - När TTL löpt ut städades instansen automatiskt ned av en schemalagd *TTL Reaper* (Cloud Run-tjänst, Secret Manager-hemligheter och databas raderas rent utan att skräpa ned långtidsarkivet i GCS).
- **`cust-<slug>` (Kundinstans, `APP_ENV=production`):**
  - Rullar aldrig ut direkt vid kodmerge utan uppgraderas via utgåvekanaler (`canary`, `stable`) eller låst immutabel SHA med automatisk rollback om `/readyz` fallerar.
  - Autentisering sker utan delat lösenord och med instansens egen `ALLOWED_DOMAINS`.
  - Avveckling exporterar och SHA-256-verifierar **alltid** en portabel `.json.gz`-snapshot till GCS *innan* Cloud Run, Secret Manager och databas raderas, samt lämnar ett oföränderligt avvecklingskvitto med stöd för återöppning (*re-hydrate*).

### 3. Asymmetrisk Ed25519 SSO-Broker utan nyckeldelning mellan instanser
- Kontrollplanet (`free-apm-control`) registrerar sin **enda** URL i OIDC/Google Console en gång och innehar privat Ed25519-nyckel (`AUTH_BROKER_PRIVATE_KEY`).
- Flottinstanser får enbart den publika nyckeln (`AUTH_BROKER_PUBLIC_KEY`) samt brokerns adress (`AUTH_BROKER_URL`).
- Vid SSO-inloggning utfärdar kontrollplanet en kortlivad Ed25519-JWS (`alg: "EdDSA"`, max 60–90 s livslängd, bunden till `aud = instanceId` och unik `jti`).
- Målets backend verifierar signaturen via [brokerTicketVerifier.ts](../../backend/src/adapters/brokerTicketVerifier.ts), kontrollerar `ALLOWED_DOMAINS`, förbrukar `jti` **atomärt en enda gång** i PostgreSQL-tabellen `broker_ticket_nonces` (migration `0004_broker_ticket_nonces.sql`, exkluderad från portabla domänsnapshots) och skapar därefter en vanlig lokal session i `user_sessions`.

### 4. Delat minimalt Runtime-konto och portabla infrastrukturadaptrar
- Alla flotta-provisionerade `ephem-*`- och `cust-*`-instanser delar ett låst runtime-konto (`free-apm-instance-runtime-sa`) med enbart `roles/aiplatform.user` och hemlighetsläsning bunden per instans — vilket eliminerar 100-SA-gränsen i GCP.
- Kontrollplanets åtkomst skyddas av OIDC i kombination med en explicit administratörslista (`CONTROL_ADMIN_EMAILS`).
- Databasallokering abstraheras bakom en port med två utbytbara drivrutiner: isolerat projekt per instans i serverless PostgreSQL (för hård isolering på kostnadsfri nivå upp till 100 projekt) respektive isolerad roll och logisk databas på ett delat PostgreSQL-värdkluster för högre skala eller egen Cloud SQL.

## Konsekvenser

**Positiva**
- Nya `ephem-*`- och `cust-*`-instanser kan skapas och nås med full Google SSO på ~15 sekunder utan manuella ändringar i GCP Console eller GitHub Secrets.
- Känd noll-risk för dataläckage vid omkomprometterad instans eftersom varje instans endast håller sin publika Ed25519-verifieringsnyckel och sin egen databasanslutning.
- Exakt samma applikationskärna (`free-apm-app`) och stängda metamodell (`shared/`) används över `dev`, `prod`, `ephem-*` och `cust-*`.

**Negativa**
- Kontrollplanet utgör ytterligare en tjänst (`free-apm-control`) och databas att hålla hälsokontrollerad och säkerhetsgranskad i CI/CD.
- Central SSO-inloggning förutsätter att kontrollplanets publikt exponerade `/auth/broker/start` och `/auth/broker/complete` är nåbara (påverkar ej befintliga `dev` och `prod`).
