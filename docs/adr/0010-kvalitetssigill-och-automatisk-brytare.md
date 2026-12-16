# ADR 0010: Kvalitetssigill med 180-dagars giltighet och automatisk brytare

- **Status:** Accepterat
- **Datum:** 2026-12-16
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** Portfölj & livscykel, Förvaltning & kvalitet
- **Samverkar med:** [ADR 0009](0009-granskningsko-sessionsattestering-och-agentsparr.md)

## Sammanhang

Ett arkitekturbeslut eller en applikationsklassning tappar snabbt trovärdighet om portföljen förändras under fötterna på den utan att någon märker att tidigare granskning blivit inaktuell.

## Beslut

1. Ett verifierat objekt (t.ex. `Applikation`, `Information` eller `Service`) kan tilldelas ett **Kvalitetssigill** (`sealEngine.ts`) med 180 dagars giltighetstid och spårbar attestant från verifierad session ([ADR 0009](0009-granskningsko-sessionsattestering-och-agentsparr.md)).
2. **Automatisk sigillbrytare:** Om en ändring sker i objektets topologi (nya/borttagna kanter), kritikalitet, koppling till passerad teknisk EOL eller anslutna grannars risknivå bryts sigillet automatiskt med angiven orsak så att ansvarig förvaltare ser objektet i förvaltarvyn.

## Konsekvenser

**Positiva**
- Ger levande förtroende för portföljdatan i stället för statiska årsgenomgångar.

**Negativa**
- Kräver konsekvent persistens av både sigillstatus och sigillbrott i PostgreSQL inom samma transaktion som den ändring som utlöser brottet ([ADR 0003](0003-standardisering-pa-postgresql-och-jsonb.md), [ADR 0004](0004-ingen-tyst-in-memory-fallback.md)).
