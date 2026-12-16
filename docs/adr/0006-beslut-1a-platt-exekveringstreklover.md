# ADR 0006: Beslut 1A – platt exekveringstreklöver (`Applikation`, `Service`, `Komponent`)

- **Status:** Accepterat
- **Datum:** 2026-12-16
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** Metamodell & graf, Portfölj & livscykel
- **Samverkar med:** [ADR 0007](0007-beslut-1b-avveckling-av-system-och-verksamhetsprodukt.md), [ADR 0017](0017-gemensam-stangd-metamodell.md)

## Sammanhang

Traditionella EA-modeller lider ofta av rekursivt nästlade applikationshierarkier där ingen vet vad som är system, delsystem, modul eller infrastrukturkomponent. Det förstör både TIME-bedömningar, livscykelspårning och skjuvningsberäkningar (*Shearing Layers*).

## Beslut

Zon 2 (*Exekvering & Leverantör*) organiseras som en **platt exekveringstreklöver** utan nästlad applikationshierarki:

1. **`Applikation` får aldrig nästlas i `Applikation`:** Varje logisk verksamhetsnära applikation ligger platt och bär affärskritikalitet, TIME, SLO och förändringstakt ($\tau$).
2. **`Service` är det kontraktsbundna glidlagret:** En `Service` exponerar ett API/kontrakt (`EXPOSES_SERVICE` / `CONSUMES_SERVICE`) med låg skjuvning mot konsumenter.
3. **`Komponent` är enbart delad plattform ($\ge 2$ konsumenter):** Privata 1:1-resurser (t.ex. en privat applikationsdatabas eller intern worker som bara hör till en enda applikation) får inte modelleras som fristående `Komponent` utan förs som attribut på applikationen. Först när $\ge 2$ applikationer/tjänster delar komponenten blir den en `Komponent` med egen teknisk livscykel (EOL).

## Konsekvenser

**Positiva**
- Entydiga, maskinverifierbara regler i `dataQualityEngine` och `seamsEngine` för skjuvning och teknisk skuld.
- Förhindrar uppblåsta, svårunderhållna komponentträd.

**Negativa**
- Kräver datakvalitetskontroller som flaggar enskilda `Komponent`-noder med färre än 2 konsumenter samt förbjuder `Applikation`-i-`Applikation`-kanter.
