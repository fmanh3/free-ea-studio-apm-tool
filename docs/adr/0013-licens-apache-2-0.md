# ADR 0013: Projektet licensieras under Apache License 2.0

- **Status:** Accepterat (ersätter tidigare val av GPL-3.0, genomfört 2026-12-16 medan 100 % av upphovsrätten innehas av grundaren före externa bidrag)
- **Datum:** 2026-12-16
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** Plattform
- **Samverkar med:** [ADR 0018](0018-beroendelicenser-i-ci.md), [ADR 0020](0020-leverantorsneutral-kodbas-och-exempeldata.md)

## Sammanhang

Projektet publiceras som öppen källkod med målet att myndigheter, kommuner och företag ska kunna ta in, drifta och bidra till EA- och APM-plattformen utan juridisk friktion. Ursprungligen valdes GPL-3.0, men inför att externa utvecklare börjar bidra har ägaren beslutat att gå över till **Apache License 2.0** medan 100 % av upphovsrätten fortfarande innehas av grundaren (före den första externa Pull Requesten).

## Beslut

1. **Kodbasen licensieras under Apache License 2.0 (`Apache-2.0`):**
   Se [LICENSE](../../LICENSE) och [NOTICE](../../NOTICE) samt `"license": "Apache-2.0"` i `backend/package.json` och `frontend/package.json`.
2. **Skäl för bytet från GPL-3.0 till Apache-2.0:**
   - **Bred användning i offentlig sektor och företag:** Tillåtande licens utan copyleft-smitta gör det enkelt för organisationer att införa, integrera och anpassa plattformen internt.
   - **Uttrycklig patentlicens (§3):** Ger användare och bidragsgivare skydd mot patentkrav kring bidrag i projektet.
   - **Inbyggd bidragsklausul (§5 *Submission of Contributions*):** Externa Pull Requests licensieras automatiskt under Apache-2.0 till projektet utan behov av att administrera ett separat Contributor License Agreement (CLA).

## Konsekvenser

**Positiva**
- Mycket låg tröskel för både användning och bidrag från myndigheter, konsultbolag och enskilda arkitekter.
- Tydliga spelregler för externa PR:er direkt via Apache-2.0 §5 och [CONTRIBUTING.md](../../CONTRIBUTING.md).

**Negativa**
- Tillåter att tredje part paketerar om koden i kommersiella eller slutna varianter, förutsatt att licens- och `NOTICE`-krav uppfylls.

## Förtydligande om upphovsrätt och e-postadress i Git-historiken

- Commits mellan 2026-10-06 och 2026-12-10 är gjorda med en felkonfigurerad e-postadress.
- Koden är skriven av grundaren privat och utan koppling till TRR.
- TRR-forken är ett separat projekt.
- Upphovsrätten tillhör grundaren.

## Redan publicerade versioner och Developer Certificate of Origin (DCO)

- **Tidigare GPL-3.0-versioner består:** Versioner och commits som distribuerades före licensbytet 2026-12-16 under `GPL-3.0` fortsätter att gälla under `GPL-3.0` för den som redan mottagit dessa kopior, eftersom beviljade öppen källkods-licenser inte kan återkallas retroaktivt.
- **Apache-2.0 och DCO från 2026-12-16 framåt:** Kodbasen på `main` och efterföljande releaser licensieras under **Apache License 2.0**. Utöver Apache-2.0 §5 intygar varje bidragsgivare ursprung och licensrätt via **DCO 1.1 (`Signed-off-by: Namn <epost>`)** i commit-meddelandet (`git commit -s`) eller i Pull Request-beskrivningen, vilket verifieras automatiskt i CI.
