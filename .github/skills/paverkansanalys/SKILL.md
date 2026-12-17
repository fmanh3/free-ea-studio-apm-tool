---
name: paverkansanalys
version: "1.0.0"
description: Metodisk påverkansanalys i 4 steg för initiativ, beslutsalternativ och Make-vs-Buy i APM Lens och EA Studio via MCP.
---

# Påverkansanalys i 4 steg (APM Lens & EA Studio)

Använd denna metodik när du hjälper en arkitekt eller initiativägare att analysera konsekvenserna av ett nytt initiativ, ett teknikskifte eller en Make-vs-Buy-utredning.

## Grundregler
1. **Gissa aldrig bortom grafen:** Redovisa alltid `graphStrength` och `blindSpots` från `get_derived_impact` så människan ser var underlaget är bekräftat respektive har luckor.
2. **Respektera avslag (Ignoreringslistan):** Om ett förslag hoppas över i `skippedIgnored` har en arkitekt tidigare avslagit det – försök aldrig tvinga in det igen utan uttrycklig begäran.
3. **Respektera Beslut 1A & 1B:** Använd endast de kanoniska objekttyperna (`Applikation`, `Service`, `Komponent`, `Formaga`, `Produktomrade`, `Information`, `Integration`, `Produkt`, `Leverantor`, `Team`, `Person`). Skapa aldrig 1:1-privata databaser som egna `Komponent`-noder.

## Arbetsslinga i 4 steg

### Steg 1: Kartlägg initiativets avgränsning & överlapp
1. Anropa `list_initiatives` för att se initiativets hierarki (*Kampanj › Slag*), registrerade beslutsalternativ och befintliga påverkansrader (`Gäller / Villkorad / Bortvald`).
2. Anropa `get_initiative_overlap` för att kontrollera befintliga applikationer/produkter som redan realiserar målförmågorna samt andra initiativ i samma förmågeområde inför Make-vs-Buy.

### Steg 2: Traversera härledd påverkan i 1–3 led per alternativ
1. Anropa `get_derived_impact` med `initiativeId`, `maxHops` (1–3) och eventuellt `optionId` (för att jämföra Alternativ A mot Alternativ B).
2. Granska `derivedCandidates`:
   - **1 hopp:** Direkta konsumenter, exponerade `Service`-glidlager, `MASTER_OF`-informationsmängder och delade `Komponent`-beroenden.
   - **2–3 hopp:** Indirekta kedjeeffekter via meddelandebrokers (`INTEGRATION_VIA`) och nedströms konsumenter.
3. Notera objekt som uttryckligen ska markeras som `Ej påverkad` för att visa att de är granskade och avgränsade.

### Steg 3: Kontrollera portföljkrockar (Skärningspunkter / Hotspots)
1. Anropa `list_intersections` för att upptäcka:
   - **Konflikt:** T.ex. ett initiativ avvecklar (`Avvecklas`) en applikation medan ett annat ändrar (`Förändras`) den under överlappande kvartal.
   - **Samordning / Okänd tid / Gemensamt beroende / Synergi.**

### Steg 4: Lägg batchade strukturförslag & härled fryst kravbild
1. Använd `propose_impacts` (gärna först med `dryRun: true` för att granska `"Även i"`-krockvarningar!) med ett sammanhållande `batchTitle` så arkitekten kan granska och godkänna hela omgången i Granskningskön.
2. Om saknade relationer eller objekt upptäckts i källmaterialet, lägg in dem i samma batch via `propose_relation` / `propose_object`.
3. Inför RFI / Make-vs-Buy: sammanställ krav ur `list_requirement_libraries` / `get_requirements` filtrerat på leveransform (`SaaS`, `Egen drift`, `On-prem`) tillsammans med grafens härledda avvecklings- och förmågekrav.
