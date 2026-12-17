---
name: write-issue
version: "1.0.0"
description: Skriv och kvalitetssäkra GitHub-issues för free-apm-tool enligt principer, 7-modulsarkitektur, acceptanskriterier och ready-grinden (#220, #222).
---

# Skill: Skriv GitHub-issue (`write-issue`)

Använd denna skill när ett nytt arbetspaket eller bugg ska formuleras som ett GitHub-issue redo för mänsklig godkännandegranskning (`ready`).

## 1. Obligatoriska fält
1. **Varför & Mål:** Kort problembeskrivning avstämd mot [docs/PRINCIPLES.md](../../docs/PRINCIPLES.md).
2. **Berörda moduler:** Peka ut exakt vilka av de 7 domänmodulerna (`graphRepo`, `portfolioRepo`, `governanceRepo`, `transformationRepo`, `workspaceRepo`, `mcp`, `plattform`) samt paket (`shared/`, `backend/`, `frontend/`, `terraform/`, `.github/`) som berörs.
3. **Klart när (Testbara acceptanskriterier):** Minst 2 mätbara kriterier som går att verifiera med beteendetester (`ADR 0019`), utan diffusa formuleringar.
4. **ADR- & Metamodellpåverkan:** Ange om `shared/`-typer (`METAMODEL_VERSION`), SQL-migrering eller befintlig ADR berörs, och om `risk:high` triggas.
5. **Prioritet & Epic:** Märk med `prio:0` / `prio:1` / `prio:2` (och ev. `enhancement` eller `bug`), samt länka överordnad Epic.

## 2. Blockerande kontroller (får aldrig passera)
- Inga kund-/företagsspecifika domäner eller personuppgifter (`ADR 0020` – använd `example.org`).
- Ingen begäran om tyst in-memory-fallback (`ADR 0004`), pensionerade typer (`System`, `Verksamhetsprodukt`, `REALIZES`) eller `fs.readFileSync`-texttester (`ADR 0019`).
- Etiketten `ready` sätts **endast** av människa efter granskning – aldrig av agent i samma steg som skapandet.
