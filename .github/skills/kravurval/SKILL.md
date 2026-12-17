---
name: kravurval
version: "1.0.0"
description: Metod och arbetsgång för AI-stödd kravfångst och kravurval i free-apm-tool (propose_requirements) med dubblettkontroll, versionsråd och P23-jävsmedvetenhet.
---

# Skill: Kravurval (`propose_requirements`)

Använd denna arbetsgång när en agent hjälper en arkitekt eller kravställare att ta fram ett kravurval för en **Upphandling / Prövning** under ett initiativ i Zon 4.

## Grundprinciper
1. **Människan äger kravbaslinjen:** Agenten muterar aldrig en upphandlings kravlista direkt, utan lämnar in granskningsbara förslag av typen `Krav` via MCP-verktyget `propose_requirements` (`dryRun: true` som standard).
2. **Samma kravurval för internt och externt (`P24`):** Formulera och välj krav så att både externa SaaS-/produktkandidater och befintliga interna applikationer/servicar kan bedömas rättvist mot urvalet.
3. **Respektera jävsspärren (`P23`):** Om jäv är deklarerat i initiativet eller på något alternativ måste agenten redovisa en neutral *jävsanalys per föreslaget krav* (så att krav inte oavsiktligt skräddarsys för eller emot ett jävsberört alternativ).

## Steg-för-steg-flöde

1. **Läs kontext & omfång:**
   - Anropa `get_procurement` (eller `list_initiatives` + `get_derived_impact`) för att se vilka påverkansrader, förmågor och informationsdomäner som ingår i upphandlingens omfång.
2. **Screena kravbiblioteket:**
   - Anropa `list_requirement_libraries` och `get_requirements` för aktuell leveransform (`SaaS`, `Egen drift`, `On-prem`). Kontrollera om upphandlingen ligger på en äldre katalogversion och redovisa om den bör *följa med* eller *stanna kvar*.
3. **Torrkör förslagsomgången (`dryRun: true`):**
   - Anropa `propose_requirements` med `dryRun: true`.
   - Granska svaret på `duplicateWarnings` (`mojligaDubbletter` inom batchen och mot befintligt kravurval) och justera eller stryk överlappande krav.
4. **Skicka granskningsbar omgång (`dryRun: false`):**
   - När du och användaren är överens, skicka batchen med `dryRun: false` och presentera sammanfattningen med tydlig gräns mellan katalogfakta och agentens rekommendation.
