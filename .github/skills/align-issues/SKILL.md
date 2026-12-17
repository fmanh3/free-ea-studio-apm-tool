---
name: align-issues
version: "1.0.0"
description: Stäm av planerade eller befintliga issues mot AGENTS.md, docs/PRINCIPLES.md, stängd metamodell och gällande ADR:er innan ready-godkännande (#222).
---

# Skill: Stäm av issues mot arkitektur & principer (`align-issues`)

Använd denna skill för att granska om ett eller flera issues glider isär från projektets styrande arkitektur innan etiketten `ready` sätts.

## 1. Avstämningsmatris
1. **Principer ([docs/PRINCIPLES.md](../../docs/PRINCIPLES.md)):** Bryter föreslagen lösning mot princip 1–7 (t.ex. tyst fallback i RAM, MCP-agent får godkänna i granskningskö, eller lokal/molnlåst tjänst)?
2. **Stängd metamodell (`ADR 0016`, `ADR 0017`):**
   - Nämner issuet `System`, `Verksamhetsprodukt` eller `REALIZES` -> **Avvisa / rätta** till `Applikation`/`Service`/`Komponent` och `REALISES`.
   - Kräver issuet ny objekttyp/relationstyp/enum -> flagga att **ADR + uppräknad `METAMODEL_VERSION` + SQL-migrering** krävs.
3. **Modulgränser (`architecture-boundaries.json`, `ADR 0002`):** Korsar ändringen förbjudna lagergränser (t.ex. `services/` som anropar `routes/` eller `frontend/` som importerar `backend/`)?
4. **Säkerhet & Neutralitet (`ADR 0009`, `ADR 0020`):** Respekteras sessionsbunden attestering (`req.user`), `MCP_API_KEY`-spärr och leverantörsneutralitet (`example.org`)?

## 2. Utdataformat
- Klassificera varje granskat issue som `Godkänd för ready`, `Behöver förtydligande` eller `Arkitekturkonflikt`.
- Lista konkreta blockerare och vilka ADR:er samt `AGENTS.md`-regler som påverkas.
