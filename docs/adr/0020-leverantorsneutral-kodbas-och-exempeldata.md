# ADR 0020: Leverantörsneutral kodbas och exempeldata (`example.org`)

- **Status:** Accepterat
- **Datum:** 2026-12-16
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** Metamodell & graf, Plattform
- **Samverkar med:** [ADR 0009](0009-granskningsko-sessionsattestering-och-agentsparr.md), [ADR 0013](0013-licens-apache-2-0.md)

## Sammanhang

Detta är ett publikt open source-projekt. Vid granskning av kodbasen kvarstår organisationsspecifika spår från prototyputvecklingen:
- Standardvärdet för `ALLOWED_DOMAINS` i `backend/src/index.ts`, `backend/.env.example` och `terraform/main.tf` var en specifik konsultdomän.
- Fallback-användare och UI-strängar i `index.ts` och `EaStudioApp.tsx` använde `<användare>@<organisationsdomän>`.
- Exempeldata (`seedLandscape.ts` och frontend-kopian `apmCoreTypes.ts`) innehöll namngivna personposter med organisationsspecifika e-postadresser.

Att exponera en specifik organisations domän eller namn som ser ut som verkliga personer i ett publikt arkiv strider mot open source-hygien och innebär onödig risk kring personuppgifter.

## Beslut

1. **Inga organisationsspecifika domäner i källkod eller standardvärden:**
   All källkod, `.env.example`, Terraform-standardvärden och automatiska tester ska vara leverantörs- och organisationsneutrala. Default för tillåten e-postdomän i kod och konfiguration ska vara reserverad exempeldomän enligt RFC 2606 (`example.org`) eller tom sträng i produktionskrav så att administratören måste konfigurera miljövariabeln `ALLOWED_DOMAINS` aktivt.

2. **Syntetiska roller och `example.org` i seeddata:**
   All exempel- och seeddata ska använda uppenbart syntetiska rollpersoner (t.ex. `Architect Example`, `CISO Role`) med adresser under `example.org` och neutrala GitHub-handtag.

3. **Miljökonfiguration injiceras per driftmiljö:**
   Den organisation som driftar en egen instans (t.ex. i Cloud Run, Kubernetes eller on-premise) anger sin egen `ALLOWED_DOMAINS`, OIDC-klient och eventuella interna domännamn uteslutande via miljövariabler och hemligheter vid driftsättning.

## Konsekvenser

**Positiva**
- Kodbasen är ren för öppen källkod och direkt återanvändbar för valfri organisation utan att bära spår av en enskild konsultfirma eller kund.
- Eliminerar risken att verkliga eller förväxlingsbara personuppgifter exponeras i publik Git-historik.

**Negativa**
- Driftmiljöer (inkl. Cloud Run) måste uttryckligen sätta `ALLOWED_DOMAINS` via Terraform-variabel eller miljökonfiguration efter att standardvärdet i koden ändrats till `example.org`.
