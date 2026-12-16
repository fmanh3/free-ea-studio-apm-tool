# ADR 0018: Beroendelicenser i CI (`AGPL-3.0` och `GPL-3.0` nekas)

- **Status:** Accepterat (uppdaterad 2026-12-16 efter licensbyte till Apache-2.0)
- **Datum:** 2026-12-16
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** Plattform
- **Samverkar med:** [ADR 0013](0013-licens-apache-2-0.md), [ADR 0014](0014-pr-kvalitetsgrind-och-devsecops-kedja.md)

## Sammanhang

Projektets egen källkod är licensierad under **Apache License 2.0** ([LICENSE](../../LICENSE), [ADR 0013](0013-licens-apache-2-0.md)). Vår säkerhetsgrind i `.github/workflows/deploy.yml` (`dependency-review-action`) nekar nya tredjepartsberoenden med licenserna `AGPL-3.0` och `GPL-3.0`.

## Beslut

Vi behåller `deny-licenses: AGPL-3.0, GPL-3.0` i `.github/workflows/deploy.yml` eftersom regeln är direkt nödvändig för vår egen projektlicens:

1. **Licenskompatibilitet med `Apache-2.0`:**
   Starka copyleft-licenser (`GPL-3.0` och `AGPL-3.0`) är oförenliga med att distribuera och licensiera projektet som helhet under `Apache-2.0`. Alla npm- och runtime-beroenden ska därför ha tillåtande licenser (`MIT`, `Apache-2.0`, `BSD-2/3-Clause`, `ISC` eller motsvarande).
2. **`AGPL-3.0` och nätverkscopyleft:**
   `AGPL-3.0` utlöser dessutom nätverkscopyleft (§13) när plattformen tillhandahålls som driftad webbtjänst.
3. **Externa bidrag (Apache-2.0 §5):**
   Externa kodbidrag via Pull Requests licensieras automatiskt under Apache-2.0 §5 i enlighet med [CONTRIBUTING.md](../../CONTRIBUTING.md).

## Konsekvenser

**Positiva**
- 100 % konsekvent licenskedja mellan egen projektlicens (`Apache-2.0`) och tillåtna tredjepartsberoenden.
- Enkel SBOM-granskning för organisationer som inför plattformen.

**Negativa**
- Eventuella `GPL-3.0`- eller `AGPL-3.0`-licensierade paket stoppas automatiskt i PR:er tills ett kompatibelt alternativ valts.
