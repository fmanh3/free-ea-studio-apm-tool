# ADR 0018: Beroendelicenser i CI (`AGPL-3.0` och `GPL-3.0` nekas)

- **Status:** Accepterat
- **Datum:** 2026-12-16
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** Plattform
- **Samverkar med:** [ADR 0013](0013-licens-gpl-3-0.md), [ADR 0014](0014-pr-kvalitetsgrind-och-devsecops-kedja.md)

## Sammanhang

Projektets egen källkod är licensierad under **GNU GPL-3.0** ([LICENSE](../../LICENSE), [ADR 0013](0013-licens-gpl-3-0.md)). Samtidigt nekar vår säkerhetsgrind i `.github/workflows/deploy.yml` (`dependency-review-action`) nya tredjepartsberoenden med licenserna `AGPL-3.0` och `GPL-3.0`.

Utifrån en oberoende granskning uppstod frågan varför beroendekontrollen stoppar `GPL-3.0` när projektet självt använder `GPL-3.0`. Utan ett dokumenterat beslut ser regeln ut som en motsägelse.

## Beslut

Vi behåller `deny-licenses: AGPL-3.0, GPL-3.0` i `.github/workflows/deploy.yml` av två skilda och medvetna skäl:

1. **`AGPL-3.0` nekas alltid:**
   AGPL-3.0 innehåller nätverkscopyleft (§13), vilket skapar särskilda skyldigheter och compliance-risker när applikationen tillhandahålls över nätverk som webbtjänst (t.ex. Cloud Run eller en intern plattformstjänst).

2. **`GPL-3.0` nekas i tredjepartsberoenden:**
   - **Rena, tillåtande beroendekedjor för mottagare:** Genom att hålla alla npm- och containerberoenden till tillåtande licenser (`MIT`, `Apache-2.0`, `BSD-2/3-Clause`, `ISC`) blir tredjeparts-SBOM:en okomplicerad att godkänna i säkerhets- och juristgranskningar hos användande organisationer.
   - **Bevarad omlicensieringsfrihet för projektägaren:** Ett eget GPL-3.0-projekt kan av upphovsrättsinnehavarna senare dubbel- eller omlicensieras (t.ex. till `Apache-2.0` eller `MIT` för större spridning), **men endast** så länge projektet inte är länkat mot hård copyleft (`GPL-3.0`) från tredje part som man inte äger rättigheterna till.

Skulle ett oersättligt `GPL-3.0`-beroende i framtiden bedömas som nödvändigt krävs ett nytt ADR-beslut som uttryckligen väger den tekniska vinsten mot förlusten av framtida omlicensieringsfrihet.

## Konsekvenser

**Positiva**
- Tydlig juridisk policy som förklarar CI-grinden för både granskare och externa bidragsgivare.
- Projektägaren behåller full frihet över framtida licensmodell samtidigt som beroendekedjan förblir maximalt portabel.

**Negativa**
- Eventuella `GPL-3.0`-licensierade npm-paket blockeras automatiskt i PR:er tills ett tillåtande alternativ valts eller ett nytt ADR-beslut fattats.

## Alternativ som övervägts

- **Endast neka `AGPL-3.0` (tillåta `GPL-3.0`-beroenden):** Förkastat för närvarande eftersom det i onödan binder upp projektet mot tredjepartscopyleft när utmärkta `MIT`/`Apache-2.0`-alternativ finns för vår teknikstack.
