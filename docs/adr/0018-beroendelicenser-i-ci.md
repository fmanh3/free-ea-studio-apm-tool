# ADR 0018: Beroendelicenser i CI (tillåtelselista för tillåtande licenser)

- **Status:** Accepterat (uppdaterad 2026-12-17: byte från nekalista till uttrycklig tillåtelselista)
- **Datum:** 2026-12-16
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** Plattform
- **Samverkar med:** [ADR 0013](0013-licens-apache-2-0.md), [ADR 0014](0014-pr-kvalitetsgrind-och-devsecops-kedja.md)

## Sammanhang

Projektets egen källkod är licensierad under **Apache License 2.0** ([LICENSE](../../LICENSE), [ADR 0013](0013-licens-apache-2-0.md)). En ren nekalista (`deny-licenses: AGPL-3.0, GPL-3.0`) fångar bara exakt de angivna SPDX-strängarna och riskerar att släppa igenom exempelvis `GPL-3.0-only`, `GPL-2.0-only` eller `AGPL-3.0-only`. Vår säkerhetsgrind i `.github/workflows/deploy.yml` (`dependency-review-action`) ska därför bygga på en explicit tillåtelselista (`allow-licenses`).

## Beslut

Vi konfigurerar `allow-licenses` i `.github/workflows/deploy.yml` så att enbart tillåtande och Apache-2.0-kompatibla licenser (`MIT`, `Apache-2.0`, `BSD-2-Clause`, `BSD-3-Clause`, `ISC`, `0BSD`, `BlueOak-1.0.0`, `Unlicense`, `CC0-1.0`, `CC-BY-4.0`, `Python-2.0`, `MPL-2.0`) godkänns automatiskt:

1. **Bara tillåtande licenser (skydd för `Apache-2.0`):**
   Copyleft- och källkodsskyddande licenser som är oförenliga med `Apache-2.0` (inklusive `GPL-2.0-only`, `GPL-3.0-only`, `AGPL-3.0-only`, `LGPL-*`, `SSPL-*`, `BUSL-*` och okända/ospecificerade licenser) stoppas automatiskt i PR:er.
2. **Nätverkscopyleft:**
   Licenser som `AGPL-3.0*` eller `SSPL-*` utlöser dessutom nätverkscopyleft när plattformen tillhandahålls som driftad webbtjänst.
3. **Externa bidrag (Apache-2.0 §5):**
   Externa kodbidrag via Pull Requests licensieras automatiskt under Apache-2.0 §5 i enlighet med [CONTRIBUTING.md](../../CONTRIBUTING.md).

## Konsekvenser

**Positiva**
- 100 % konsekvent licenskedja mellan egen projektlicens (`Apache-2.0`) och tillåtna tredjepartsberoenden utan kryphål för `-only`-varianter.
- Enkel SBOM-granskning för organisationer som inför plattformen.

**Negativa**
- Eventuella nya beroenden under en tidigare oprövad tillåtande licens stoppas tills tillåtelselistan uppdateras och godkänns via PR.
