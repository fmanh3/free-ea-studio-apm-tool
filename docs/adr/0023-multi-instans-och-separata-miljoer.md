# ADR 0023: Multi-instansarkitektur (Single-Tenant per instans) och separata driftsmiljöer

- **Status:** Accepterat
- **Datum:** 2026-12-21
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** Ritmiljö & skal (Modul 5), Plattform, säkerhet & CI/CD (Modul 7)
- **Samverkar med:** [ADR 0003](0003-standardisering-pa-postgresql-och-jsonb.md), [ADR 0004](0004-ingen-tyst-in-memory-fallback.md), [ADR 0005](0005-realtidssamarbete-med-yjs.md), [ADR 0012](0012-moln-och-ai-portabilitet.md), [ADR 0014](0014-pr-kvalitetsgrind-och-devsecops-kedja.md), [ADR 0016](0016-metamodellversionering-och-migreringar.md), [ADR 0020](0020-leverantorsneutral-kodbas-och-exempeldata.md), [ADR 0021](0021-sessionshantering-i-postgresql.md), [ADR 0022](0022-csp-och-kortlivade-mcp-tokens.md)

## Sammanhang

Systemet har hittills rullats ut kontinuerligt vid varje merge på `main` till en enda varaktig molnmiljö. Inför skarpare användning, utvärdering av driftsprocess och möjlig framtida expansion till flera kund- eller organisationsenheter uppstår två sammanhängande arkitekturfrågor:

1. **Hur skiljer vi löpande utveckling (`dev`) från kontrollerad produktionsdrift (`prod`)?**
2. **Hur skalar vi till flera organisationer/kunder — via delad multi-tenancy (`tenant_id` i en gemensam databas) eller via multipla isolerade single-tenant-instanser?**

Delad multi-tenancy i samma databas skulle tvinga in `tenant_id` och säkerhetsfilter i varje rekursiv graf-CTE (`WITH RECURSIVE`), `JSONB`-payload, Yjs-WebSocket-rum, MCP-verktyg och AI-copilot-kontext. Ett enda utelämnat filter skulle innebära risk för dataläckage mellan kunder och kraftigt ökad test- och granskningsbörda.

## Beslut

### 1. Multipla isolerade instanser (Single-Tenant per instans) framför delad multi-tenancy
Varje miljö (`dev`, `prod`) och varje kundorganisation körs som en **helt isolerad single-tenant-instans** bestående av:
- Egen container-tjänst (t.ex. Cloud Run-tjänst med dedikerat Service Account)
- Egen PostgreSQL-databas (`DATABASE_URL`) med isolerad schema-, revisions- och backup-livscykel
- Egna hemligheter (`SESSION_SECRET`, `OIDC_AUDIENCE` / `ALLOWED_DOMAINS`, eventuell LLM-konfiguration)
- Egen isolerad IaC-state (separat GCS-state-prefix per instans)

| Kriterium | Multipla instanser (Valt beslut) | Delad `tenant_id`-multi-tenancy (Avvisat) |
|---|---|---|
| **Data- & säkerhetsisolering** | Fysisk per databas, process, nyckel och IAM | Logisk per SQL-predikat/RLS i varje fråga |
| **Kärnarkitektur (`WITH RECURSIVE`, Yjs, MCP)** | Noll extra tenant-komplexitet; identisk kod | Kräver tenant-isolering i 52 MCP-tools, Yjs och alla CTE:er |
| **Region, moln & efterlevnad** | Varje kund kan välja eget EU-land, eget GCP-projekt eller on-prem ([ADR 0012](0012-moln-och-ai-portabilitet.md)) | Låser alla kunder till samma databasinstans och region |
| **Kostnad vid låg/variabel trafik** | Serverless scale-to-zero i både Cloud Run och PostgreSQL gör tomma/lugna instanser nästintill gratis | Kräver alltid-på-kapacitet för toppbelastning över hela flottan |

*(Skulle behovet någonsin bli hundratals små, identiska konton i samma databas krävs en ny explicit ADR före införande av multi-tenancy.)*

### 2. Strikt separation mellan `NODE_ENV` och `APP_ENV` / `INSTANCE_ID` / `APP_RELEASE_SHA`
- **Alla** molninstanser (`dev`, `staging`, `prod`, kundinstanser) ska köra med `NODE_ENV=production` så att Express-säkerhetshuvuden, strikt CSP ([ADR 0022](0022-csp-och-kortlivade-mcp-tokens.md)), statisk SPA-servering och produkthärdning alltid är aktiva.
- Den logiska miljön och instansidentiteten styrs i stället av tre separata variabler:
  - `APP_ENV`: `local | development | staging | production` (faller säkert tillbaka på `development` när `NODE_ENV=production` utan explicit `APP_ENV`, och `local` i lokal utveckling).
  - `INSTANCE_ID`: normaliserat gemensamt instansnamn (`[a-z0-9-]`, max 48 tecken, t.ex. `dev`, `prod`, `kund-nord`).
  - `APP_RELEASE_SHA`: immutabel Git-commit-SHA för körande containeravbild.
- `GET /api/config` och `GET /readyz` ska alltid returnera `{ appEnv, instanceId, releaseSha }` (utan känsliga detaljer), och `frontend/src/App.tsx` ska visa en tydlig miljö- och instansbricka (`DEV · <instanceId>`, `PROD · <instanceId>`, etc.) på både inloggningsskärm och arbetsyta för att eliminera miljöförväxling.

### 3. "Build Once, Promote by Immutable SHA/Digest"
- Mergar till `main` bygger, scannar (`Trivy`, `CodeQL`, `verify-and-test`) och rullar automatiskt ut en immutabel containeravbild (`:<sha>`) till **`dev`** (`APP_ENV=development`).
- Promotion till **`prod`** eller kundinstanser (`APP_ENV=production`) bygger **aldrig** ny kod, utan återanvänder exakt samma redan verifierade SHA-avbild efter uttryckligt mänskligt godkännande i GitHub Environments (se [OPERATIONS_MULTI_INSTANCE.md](../OPERATIONS_MULTI_INSTANCE.md) och `scripts/promote-instance.cjs`).

### 4. Dataskydd, `db:seed`-spärr och smärtfri databasflytt
- `seedDatabase` och `npm --prefix backend run db:seed` ska **ovillkorligt avvisa** körning när `APP_ENV=production`, såvida inte `ALLOW_PRODUCTION_SEED=true` uttryckligen anges.
- En produktionsinstans kan inledas kostnadsfritt på serverless EU-PostgreSQL för att verifiera utrullningskedjan och därefter flyttas till bolagets hanterade PostgreSQL (t.ex. Cloud SQL i samma VPC) enbart via portabel backup/återläsning (`db:backup` / `db:restore` eller `pg_dump` / `pg_restore`) och uppdaterad `DATABASE_URL` ([ADR 0003](0003-standardisering-pa-postgresql-och-jsonb.md)).

## Konsekvenser

**Positiva**
- Tydlig gräns mellan experimentell utveckling (`dev`) och skarp data (`prod`) i både CI, infrastruktur, API och UI.
- Noll risk för tenant-läckage i graf-, Yjs-, MCP- eller LLM-flöden; kundexpansion sker genom att instantiera samma parametriserade Terraform-stack och samma immutabla containeravbild.
- Leverantörsbyten av PostgreSQL kräver inga ändringar i applikationskod.

**Negativa**
- Utrullning till en hel flotta av kundinstanser sker per instans i CI/CD i stället för med en enda global databas-deployment, vilket ställer krav på parametriserad IaC och automatiserad promotions-/migreringspipeline.
- Varje instans behöver sin egen `DATABASE_URL`, `SESSION_SECRET` och eventuella backup-rutiner i operatörsmiljön.
