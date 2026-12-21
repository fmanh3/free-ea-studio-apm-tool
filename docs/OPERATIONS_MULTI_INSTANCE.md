# Drifthandbok — Multi-instans & Separata Miljöer (ADR 0023)

Denna handbok beskriver hur separata driftsmiljöer (`dev`, `prod`) och isolerade kundinstanser ([ADR 0023](adr/0023-multi-instans-och-separata-miljoer.md)) etableras, uppdateras och migreras utan ombygge av applikationskod.

---

## 1. Arkitekturöversikt: "Build Once, Promote by Immutable SHA"

1. **`dev` (`free-apm-app`, `APP_ENV=development`, `INSTANCE_ID=dev`):**
   - Varje merge till `main` kör `.github/workflows/deploy.yml`, skannar och pushar exakt en immutabel containeravbild (`europe-west1-docker.pkg.dev/joakim-hansson-lab/cloud-run-source-deploy/free-apm-app:<sha>`) och rullar ut den till `dev` under GCS-state-prefixet `free-apm-tool`.
2. **`prod` & Kundinstanser (`free-apm-<instance_id>`, `APP_ENV=production`):**
   - Rullar **aldrig** ut direkt på `push` till `main`, utan via **promotion** av en redan skannad 40-teckens SHA efter manuellt godkännande i GitHub Environments (`production`).
   - Varje instans har egen Cloud Run-tjänst, eget Service Account (`free-apm-<id>-sa`), egen PostgreSQL-databas (`DATABASE_URL`), eget GCS Terraform-state-prefix (`free-apm-tool/<id>`), egen `SESSION_SECRET` samt egen `ALLOWED_DOMAINS`.

---

## 2. Checklista: Starta en ny miljö eller kundinstans (< 10 minuter)

1. **Provisionera PostgreSQL 16–18:** Skapa en ny databas/projekt (t.ex. `free-apm-lens-neo-prod` i EU eller Cloud SQL-instans). Spara både poolad `DATABASE_URL` och direkt `DATABASE_URL_UNPOOLED` (används vid SQL-migrering och backup).
2. **Skapa GitHub Environment (t.ex. `production` eller `kund-nord`):**
   - Lägg in **Required reviewers** (mänsklig godkännandespärr).
   - Lägg in miljöhemligheter:
     - `DATABASE_URL` (poolad anslutningssträng för Cloud Run-runtime)
     - `DATABASE_URL_UNPOOLED` (direkt anslutningssträng för `runPendingMigrations` & `db:backup`)
     - `SESSION_SECRET` (unik 32+ bytes kryptografisk nyckel genererad med `openssl rand -hex 32`)
     - `ALLOWED_DOMAINS` (t.ex. `example.org` — kommaseparerad)
     - `GOOGLE_CLIENT_ID` (OIDC Client ID)
     - `BACKUP_GCS_URI` *(valfritt men starkt rekommenderat)*: t.ex. `gs://joakim-hansson-lab-tfstate/free-apm-backups/prod`
   - Lämna `APP_SHARED_PASSWORD` tom i `production` så inloggning enbart sker via OIDC/Google SSO (`ADR 0009`).
3. **Kör första promotionen:** Välj senaste gröna SHA som redan rullat ut i `dev` och trigga `Promote Instance`-workflowen (eller kör `node ./scripts/promote-instance.cjs` lokalt med laddade miljövariabler). Verktyget skapar migreringar, provisionerar Cloud Run via [terraform/main.tf](../terraform/main.tf) och verifierar `/readyz` + `/api/config`.

---

## 3. Säker promotion mellan instanser

Använd `scripts/promote-instance.cjs` (aldrig `terraform apply` direkt mot `prod` utan backup/migrering):

```bash
npm --prefix backend run build
node ./scripts/promote-instance.cjs \
  --instance-id prod \
  --app-env production \
  --image-sha <40-teckens-commit-sha> \
  --backup-gcs-uri gs://joakim-hansson-lab-tfstate/free-apm-backups/prod \
  --min-instances 0 \
  --max-instances 2
```

Exekveringsordning i `promote-instance.cjs`:
1. Verifierar 40-teckens hex-SHA och giltigt `instance_id` (`<= 18` tecken).
2. Om databasen redan har applicerade migreringar: exporterar portabel `.json.gz`-snapshot (exklusive `user_sessions`/`ws_tickets`, med SHA-256-kontrollsumma) och laddar upp den till `BACKUP_GCS_URI`.
3. Kör väntande SQL-migreringar mot `DATABASE_URL_UNPOOLED` före trafikskifte.
4. Initierar Terraform med isolerat state-prefix (`free-apm-tool/<instance_id>`) och rullar ut immutabel Cloud Run-revision.
5. Pollar `/readyz` och `/api/config` tills `ready === true` och körande `releaseSha` + `instanceId` + `appEnv` matchar.

---

## 4. Återställning & Databasflytt (t.ex. från Neon Free till GCP Cloud SQL)

Tack vare [ADR 0003](adr/0003-standardisering-pa-postgresql-och-jsonb.md) och [portableSnapshot.ts](../backend/src/db/portableSnapshot.ts) sker byte av PostgreSQL-leverantör i fyra enkla steg:

1. Ta en färsk portabel backup mot källdatabasen:
   ```bash
   DATABASE_URL_UNPOOLED="postgres://..." INSTANCE_ID="prod" \
     npm --prefix backend run db:backup -- --out /tmp/prod-migration.json.gz
   ```
2. Återställ den i den nya måldatabasen (migrerar automatiskt före återläsning):
   ```bash
   DATABASE_URL_UNPOOLED="postgres://..." APP_ENV="production" \
     npm --prefix backend run db:restore -- --in /tmp/prod-migration.json.gz
   ```
   *(Om måldatabasen redan har rader som avsiktligt ska ersättas krävs flaggorna `--replace --confirm-production-replace`.)*
3. Uppdatera `DATABASE_URL` och `DATABASE_URL_UNPOOLED` i GitHub Environment / Secret Manager.
4. Kör en promotion av aktuell SHA — `/readyz` verifierar automatiskt att `schema_migrations` och `METAMODEL_VERSION` stämmer.

---

## 5. Mall för GitHub Actions Workflow (`.github/workflows/promote-instance.yml`)

Lägg in filen nedan manuellt under `.github/workflows/promote-instance.yml` (säkrad enligt Zizmor med 40-teckens SHA-pinnade actions, `permissions: {}` och alla `inputs.*` bundna via `env:`):

```yaml
name: Promote Immutable Instance Release

on:
  workflow_dispatch:
    inputs:
      image_sha:
        description: 'Immutable 40-char commit SHA already built and scanned on main'
        required: true
        type: string
      instance_id:
        description: 'Target instance ID (e.g. prod, kund-nord)'
        required: true
        default: 'prod'
        type: string
      app_env:
        description: 'Logical environment (development | staging | production)'
        required: true
        default: 'production'
        type: choice
        options:
          - production
          - staging
          - development
      github_environment:
        description: 'GitHub Environment name holding secrets & Required Reviewers'
        required: true
        default: 'production'
        type: string
      min_instances:
        description: 'Cloud Run minScale (0 = scale-to-zero, 1 = always warm)'
        required: true
        default: '0'
        type: string
      max_instances:
        description: 'Cloud Run maxScale'
        required: true
        default: '2'
        type: string

permissions: {}

jobs:
  promote:
    name: Promote SHA to Isolated Instance
    runs-on: ubuntu-latest
    environment: ${{ inputs.github_environment }}
    concurrency:
      group: gcp-promote-${{ inputs.instance_id }}
      cancel-in-progress: false
    permissions:
      contents: read
      id-token: write

    steps:
      - name: Checkout Code at Target SHA
        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          ref: ${{ inputs.image_sha }}
          persist-credentials: false

      - name: Set up Node.js 20
        uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: '20'
          cache: 'npm'
          cache-dependency-path: backend/package-lock.json

      - name: Build Backend Database & Snapshot Modules
        run: |
          npm --prefix backend ci --no-audit
          npm --prefix backend run build

      - name: Google Auth
        uses: google-github-actions/auth@7c6bc770dae815cd3e89ee6cdf493a5fab2cc093 # v3
        with:
          workload_identity_provider: 'projects/625737625145/locations/global/workloadIdentityPools/github-pool/providers/github-provider'
          service_account: 'github-actions-deployer@joakim-hansson-lab.iam.gserviceaccount.com'

      - name: Set up Cloud SDK
        uses: google-github-actions/setup-gcloud@aa5489c8933f4cc7a4f7d45035b3b1440c9c10db # v3.0.1

      - name: Verify Immutable Image Already Exists in Artifact Registry
        env:
          IMAGE_SHA: ${{ inputs.image_sha }}
        run: |
          gcloud artifacts docker images describe \
            "europe-west1-docker.pkg.dev/joakim-hansson-lab/cloud-run-source-deploy/free-apm-app:${IMAGE_SHA}" \
            --format="value(image_summary.digest)"

      - name: Set up Terraform
        uses: hashicorp/setup-terraform@dfe3c3f87815947d99a8997f908cb6525fc44e9e # v4.0.1
        with:
          terraform_version: 1.6.0

      - name: Execute Pre-Deploy Backup, SQL Migrations, Terraform & Readiness Check
        env:
          INSTANCE_ID: ${{ inputs.instance_id }}
          APP_ENV: ${{ inputs.app_env }}
          IMAGE_SHA: ${{ inputs.image_sha }}
          MIN_INSTANCES: ${{ inputs.min_instances }}
          MAX_INSTANCES: ${{ inputs.max_instances }}
          BACKUP_GCS_URI: ${{ secrets.BACKUP_GCS_URI }}
          DATABASE_URL: ${{ secrets.DATABASE_URL }}
          DATABASE_URL_UNPOOLED: ${{ secrets.DATABASE_URL_UNPOOLED }}
          TF_VAR_database_url: ${{ secrets.DATABASE_URL }}
          TF_VAR_session_secret: ${{ secrets.SESSION_SECRET }}
          TF_VAR_app_shared_password: ${{ secrets.APP_SHARED_PASSWORD }}
          TF_VAR_google_client_id: ${{ secrets.GOOGLE_CLIENT_ID }}
          TF_VAR_allowed_domains: ${{ secrets.ALLOWED_DOMAINS }}
        run: node ./scripts/promote-instance.cjs
```
