# ADR 0007: Beslut 1B – `System` och `Verksamhetsprodukt` avvecklas

- **Status:** Accepterat
- **Datum:** 2026-12-16
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** Metamodell & graf, Portfölj & livscykel
- **Samverkar med:** [ADR 0006](0006-beslut-1a-platt-exekveringstreklover.md), [ADR 0017](0017-gemensam-stangd-metamodell.md)

## Sammanhang

Överlappande samlingsbegrepp som `System` och `Verksamhetsprodukt` skapade oklarhet i både ritverktyg, import och portföljanalys – användare och agenter blandade ihop vad som var produktområde, förmåga, applikation och produkt.

## Beslut

1. Begreppen **`System`** och **`Verksamhetsprodukt`** pensioneras permanent och får aldrig återinföras i `EAObjectType`, UI-paletter, seeddata eller MCP-verktyg.
2. Plattformen använder exakt **11 kanoniska `EAObjectType`** över fyra zoner:
   - Zon 1: `Produktomrade`, `Formaga`, `Team`, `Person`
   - Zon 2: `Applikation`, `Service`, `Komponent`, `Integration`, `Produkt`, `Leverantor`
   - Zon 3: `Information`

## Konsekvenser

**Positiva**
- Klart definierat allmängiltigt språk (*Ubiquitous Language*) mellan domänexperter, API och MCP-verktyg.
- Enkelt att automatiskt testa att pensionerade typer inte smyger sig tillbaka.

**Negativa**
- Äldre importer med `System` eller `Verksamhetsprodukt` måste mappas om till någon av de 11 kanoniska typerna.
