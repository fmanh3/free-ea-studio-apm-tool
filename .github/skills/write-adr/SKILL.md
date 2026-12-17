---
name: write-adr
version: "1.0.0"
description: Skapa nytt arkitekturbeslut (ADR) i docs/adr/ med korrekt sekvensnummer, obligatoriska avsnitt, principeravstämning och uppdaterat index (#222).
---

# Skill: Skriv Arkitekturbeslut (`write-adr`)

Använd denna skill vid nya arkitekturval, persistensändringar, metamodellutökningar eller större beroende-/plattformsbyten (`ADR 0001`).

## 1. Numrering och filnamn
1. Kontrollera högsta befintliga ADR-nummer i [docs/adr/README.md](../../docs/adr/README.md) (senast `0021`) och tilldela nästa löpnummer i formatet `docs/adr/NNNN-kort-beskrivande-namn.md` (gemener, bindestreck, inga å/ä/ö i filnamnet).

## 2. Obligatorisk mall
1. **Rubrik & Metadata:** `# ADR NNNN: <Koncis beslutstitel>`, följt av `- **Status:**`, `- **Datum:**`, `- **Beslutsfattare:**`, `- **Berör moduler:**` och `- **Samverkar med:**`.
2. **`## Sammanhang`:** Vilket problem eller spänningsfält (inkl. påverkan på flera utvecklande parter/agenter) som tvingar fram beslutet.
3. **`## Beslut`:** Tydliga, verifierbara regler som kan efterlevas i CI och kodgranskning.
4. **`## Konsekvenser`:** Uppdelad i `**Positiva**` och `**Negativa**` (inkl. eventuella migreringar eller `METAMODEL_VERSION`-krav).

## 3. Uppdatering av index & korshänvisningar
- Lägg alltid in den nya ADR:en i [docs/adr/README.md](../../docs/adr/README.md) samt vid behov i [AGENTS.md](../../AGENTS.md) eller modul-`AGENTS.md`.
- Kör `npm --prefix backend run lint:agents` efter uppdatering för att säkerställa att alla länkar är hela.
