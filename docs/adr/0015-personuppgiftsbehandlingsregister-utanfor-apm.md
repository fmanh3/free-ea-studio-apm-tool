# ADR 0015: Art. 30-register (personuppgiftsbehandling) ligger utanför APM

- **Status:** Accepterat
- **Datum:** 2026-12-16
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** Metamodell & graf, Förvaltning & kvalitet
- **Samverkar med:** [ADR 0020](0020-leverantorsneutral-kodbas-och-exempeldata.md)

## Sammanhang

Det finns en risk att ett EA-/APM-verktyg växer okontrollerat in i rollen som fullständigt GDPR Artikel 30-register över personuppgiftsbehandlingar, lagliga grunder, gallringstider och personuppgiftsbiträdesavtal.

## Beslut

1. **Personuppgiftsbehandlingsregistret är ett eget verktyg** för dataskyddsombud och jurister och replikeras inte i `free-apm-tool`.
2. **APM-plattformens avgränsade ansvar i Zon 3 (`Information` + `EAEdge`):**
   Systemet spårar enbart den arkitekturella dataklassningen (`K1..K4`, `R1..R4`, `T1..T4`), booleska efterlevnadsflaggor (`gdpr`, `art9`, `nis2`) samt vilken applikation/komponent som skapar, läser eller uppdaterar informationsobjektet (S/L/Ä via `creates`, `reads`, `updates`, `viaComponentIds`) i syfte att synliggöra dubbelmaster-risker, exponering och skyddsbehov i landskapet.

## Konsekvenser

**Positiva**
- Håller EA-metamodellen fokuserad och undviker att känslig ärende- och juridisk behandlingstext dupliceras i arkitekturgrafen.

**Negativa**
- Organisationer som behöver ett komplett Art. 30-register kopplar ihop eller korsrefererar sitt dedikerade dataskyddsverktyg utanför APM.
