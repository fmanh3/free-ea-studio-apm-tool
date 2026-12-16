# ADR 0001: Vi dokumenterar arkitekturbeslut som ADR:er

- **Status:** Accepterat
- **Datum:** 2026-12-16
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** Alla moduler

## Sammanhang

Tidigare har arkitekturbeslut enbart hänvisats till via issue-nummer i kommentarer eller spridda avsnitt i `README.md`. Det gör att utvecklare och AI-agenter tappar kontext, missförstår varför regler finns eller råkar bygga emot ägarbeslut (som när tyst in-memory-fallback byggdes ut trots motsatt viljeriktning).

## Beslut

1. Alla bärande arkitektur-, datamodell-, säkerhets- och plattformsbeslut dokumenteras som **Architecture Decision Records (ADR)** under `docs/adr/` med löpnummer `NNNN-kort-namn.md`.
2. Varje ADR anger tydligt **Status**, **Datum**, **Beslutsfattare**, **Berör moduler**, **Sammanhang**, **Beslut** och **Konsekvenser**.
3. Ett beslut som ersätts får status `Ersatt av ADR NNNN` (raderas aldrig tyst); den nya ADR:en hänvisar tydligt till vilket beslut den uppdaterar eller ersätter.
4. Utvecklare och AI-agenter som arbetar i repot ska läsa relevanta ADR:er innan strukturella ändringar görs och hålla `README.md`, `docs/ARCHITECTURE.md` och vägledningsdokument synkroniserade med beslutade ADR:er.

## Konsekvenser

**Positiva**
- Tydlig, versionshanterad sanning direkt i repot som både människor och granskningsagenter kan verifiera emot.
- Minskar risken för arkitekturdrift och motstridiga ändringar över tid.

**Negativa**
- Kräver disciplin att uppdatera eller lägga till en ADR när ett bärande vägval görs.
