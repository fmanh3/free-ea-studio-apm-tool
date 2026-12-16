# ADR 0011: MCP-server över JSON-RPC 2.0 som primärt agentgränssnitt

- **Status:** Accepterat
- **Datum:** 2026-12-16
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** AI- och agentgränssnitt, Plattform
- **Samverkar med:** [ADR 0004](0004-ingen-tyst-in-memory-fallback.md), [ADR 0009](0009-granskningsko-sessionsattestering-och-agentsparr.md), [ADR 0017](0017-gemensam-stangd-metamodell.md)

## Sammanhang

AI-agenter som analyserar kodbaser, ritar diagram eller inventerar system behöver ett strukturerat, verktygsorienterat gränssnitt med inbyggd vägledning i stället för sköra skript mot odokumenterade REST-anrop.

## Beslut

1. Plattformen exponerar en MCP-server (Model Context Protocol) över JSON-RPC 2.0 på `POST /api/mcp` (med verktygskatalog på `GET /api/mcp`).
2. **Samma kärna, samma validering:** MCP-verktygen ska anropa samma domänmotorer och PostgreSQL-repositories som REST-API:t och validera indata mot den stängda metamodellen ([ADR 0017](0017-gemensam-stangd-metamodell.md)).
3. **Säkerhetsgränser för agenter:**
   - Muterande APM-/upphandlingsverktyg använder `dryRun: true` som standard och skickar skarpa förändringsförslag genom granskningskön.
   - MCP får aldrig fatta egna beslut i granskningskön ([ADR 0009](0009-granskningsko-sessionsattestering-och-agentsparr.md)).
   - Lagringsfel (t.ex. när tavlor eller versioner sparas) får aldrig sväljas i tysta `catch {}`-block utan måste returneras som JSON-RPC-fel ([ADR 0004](0004-ingen-tyst-in-memory-fallback.md)).

## Konsekvenser

**Positiva**
- Återanvändbart, självbeskrivande gränssnitt för flera AI-klienter ovanpå identisk affärslogik.

**Negativa**
- Höga krav på testtäckning av `mcpServer.ts` (beteendetester per verktygskategori mot riktig databas enligt [ADR 0019](0019-beteendetester-och-databastester.md)).
