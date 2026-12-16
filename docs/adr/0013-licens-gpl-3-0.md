# ADR 0013: Projektet licensieras under GNU GPL-3.0

- **Status:** Accepterat
- **Datum:** 2026-12-16
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** Plattform
- **Samverkar med:** [ADR 0018](0018-beroendelicenser-i-ci.md), [ADR 0020](0020-leverantorsneutral-kodbas-och-exempeldata.md)

## Sammanhang

Projektet publiceras som öppen källkod med målet att organisationer fritt ska kunna använda, granska, bidra till och vidareutveckla EA- och APM-plattformen utan att förbättringar låses in i slutna gafflar (*forks*).

## Beslut

1. Kodbasen i detta arkiv licensieras under **GNU General Public License v3.0 (GPL-3.0)** i enlighet med [LICENSE](../../LICENSE).
2. Regler för tredjepartsberoenden i byggkedjan hanteras separat i [ADR 0018](0018-beroendelicenser-i-ci.md) så att egen licens inte förväxlas med beroendepolicy.

## Konsekvenser

**Positiva**
- Säkerställer att vidareutveckling av distribuerade varianter kommer gemenskapen till del under samma villkor.

**Negativa**
- Organisationer som vill bygga proprietära tillägg och distribuera binärt utan öppen källkod kan inte göra det under GPL-3.0 utan separat överenskommelse med upphovsrättsinnehavarna.
