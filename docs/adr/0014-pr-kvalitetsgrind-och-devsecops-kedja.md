# ADR 0014: PR-kvalitetsgrind och härdad DevSecOps-kedja i CI/CD

- **Status:** Accepterat (uppdaterad 2026-12-16)
- **Datum:** 2026-12-16
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** Plattform
- **Samverkar med:** [ADR 0018](0018-beroendelicenser-i-ci.md), [ADR 0019](0019-beteendetester-och-databastester.md)

## Sammanhang

Ett publikt arkiv med automatisk utrullning till driftmiljö kräver att både funktionalitet, statisk kodkvalitet, containerhygien och försörjningskedjesäkerhet verifieras automatiskt innan kod når `main` eller produktion.

## Beslut

1. **Tvingande grindar på varje Pull Request (`deploy.yml` & `codeql.yml`):**
   - `verify-and-test`: deterministisk `npm ci`, `oxlint --deny-warnings`, strikt TypeScript-kompilering, backend-/frontendtester (med `postgres:17`-service för API- och databastester enligt [ADR 0019](0019-beteendetester-och-databastester.md)) samt `terraform fmt -check` och `terraform validate`.
   - `security-gate` och `CodeQL`: statisk säkerhetsanalys (`javascript-typescript` och `actions`), beroendegranskning ([ADR 0018](0018-beroendelicenser-i-ci.md)), `npm audit --omit=dev --audit-level=high`, Gitleaks hemlighetsskanning, Hadolint (`Dockerfile`), Trivy IaC (`terraform/`) och Zizmor (workflow-härdning).
2. **Försörjningskedjesäkerhet:**
   Samtliga GitHub Actions är låsta till fullständiga 40-teckens commit-SHA, körs med minsta möjliga `permissions` och övervakas via Dependabot.
3. **Immutabel utrullning efter verifierad container:**
   `deploy-production` körs enbart på `main` när både `verify-and-test` och `security-gate` passerat, bygger containern lokalt och skannar den med Trivy (`CRITICAL,HIGH`) **före** push till Artifact Registry, samt rullar ut immutabel `:${{ github.sha }}`-tagg under serialiserad `concurrency`.

## Konsekvenser

**Positiva**
- Hög säkerhets- och kvalitetsnivå direkt i CI utan manuell handpåläggning.
- Förhindrar att sårbara beroenden, läckta nycklar eller trasiga byggen når drift.

**Negativa**
- Kräver underhåll av Dependabot-uppdateringar och snabb åtgärd om Trivy/CodeQL flaggar ett fynd.
