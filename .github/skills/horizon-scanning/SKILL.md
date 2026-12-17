---
name: horizon-scanning
version: "1.0.0"
description: Periodisk AI-omvärldsbevakning (Horizon Scanning) för leverantörs-, licens-, M&A-, sårbarhets- och EOL-risker i APM Lens. Använd denna skill när en agent ska scanna ekosystemet och flagga påverkade applikationer och förmågor.
---

# AI-Horizon Scanning & Ekosystemrisker (`#70`)

Denna skill beskriver arbetsgången för periodisk eller händelsestyrd omvärldsbevakning mot portföljens `Leverantor`, `Produkt`, `Komponent` (`Komponentversion`) och `Applikation`.

## 1. Syfte & Principer
1. **Ingen tyst överskrivning av masterdata:** Omvärldssignaler skriver aldrig direkt över `TIME`-beslut på `Applikation`. Istället bryts kvalitetssigillet (`Behöver kontroll`) på berörd leverantör/komponent och ett granskningsbart förslag köas i `Granskningskön` (Human-in-the-Loop).
2. **Respektera avslags-ignoreringslistan:** Avvisade förslag sparas permanent via `dedupKey` så att samma falsklarm aldrig skapar nytt brus vid nästa periodiska körning.
3. **Affärskonsekvens före tekniklarm:** Varje träff ska traverseras upp till exponerade `Formaga` (L1–L3) och redovisa aggregerad avbrottsexponering i **SEK/timme**.

## 2. Rekommenderad MCP-sekvens
1. **Synkronisera tekniska livscykeldatum:**
   - Anropa `sync_component_eol` för att uppdatera `Komponentversion`-cykler mot `endoflife.date`.
2. **Kör ekosystemscanning & korrelering:**
   - Anropa `scan_ecosystem_horizon_changes` (med valfria `customSignals` inhämtade från CERT-SE, CISA KEV, leverantörsbulletiner eller affärspress kring M&A/insolvens).
3. **Inspektera portföljens krockar & datakvalitet:**
   - Anropa `get_data_quality` (för att se `timeToReview` där `Invest/Tolerate`-appar står på utgången teknik) och `list_intersections` (för att se om ett pågående initiativ redan adresserar objektet).
4. **Rapportera strukturerat på svenska:**
   - Gruppera träffar efter allvarlighetsgrad (`Critical`, `High`, `Medium`), ange berörda applikationer, exponerade förmågor (SEK/h) och vilka granskningsomgångar som köats.
