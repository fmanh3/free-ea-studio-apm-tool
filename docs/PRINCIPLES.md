# Principer och riktning för `free-apm-tool`

## Vision
`free-apm-tool` ska vara en öppen, leverantörsneutral och självdriftsbar plattform för kollaborativ Enterprise Architecture (EA Studio), evidensbaserad applikationsportföljstyrning (APM Lens) och spårbar AI-samverkan via MCP. Flera parter och olika agentverktyg ska kunna bidra parallellt utan att arkitektur, datamodell eller driftsäkerhet glider isär.

## Sex bärande principer
1. **En källa till sanning — aldrig tyst fallback ([ADR 0003](adr/0003-standardisering-pa-postgresql-och-jsonb.md), [ADR 0004](adr/0004-ingen-tyst-in-memory-fallback.md)):**
   All varaktig data och sessionshantering hör hemma i standard-PostgreSQL (`DATABASE_URL`). Fel ska synas som transaktions-rollback och HTTP `503`, aldrig döljas bakom minnesreserver eller tomma `catch {}`.
2. **Stängd, gemensam metamodell ([ADR 0016](adr/0016-metamodellversionering-och-migreringar.md), [ADR 0017](adr/0017-gemensam-stangd-metamodell.md)):**
   De 11 kanoniska objekttyperna och tillåtna relationerna ägs gemensamt i `shared/`. Vi säger nej till fria strängar (`| (string & {})`) och pensionerade samlingsbegrepp (`System`, `Verksamhetsprodukt`, `REALIZES`).
3. **Människan äger beslutet — AI föreslår ([ADR 0009](adr/0009-granskningsko-sessionsattestering-och-agentsparr.md), [ADR 0011](adr/0011-mcp-forst-agentgranssnitt.md)):**
   Agenter föreslår ändringar via `dryRun` och granskningskö; beslut attesteras alltid av en verifierad mänsklig session (`req.user`).
4. **Tydliga modulgränser före stora filer ([ADR 0002](adr/0002-monorepo-och-modulara-paketgranser.md)):**
   Domänmotorer ska vara rena och tillståndslösa; routes, repositories, MCP-verktyg och UI-vyer hålls korta med ett tydligt ansvar så att agenter kan ändra en modul utan att skada en annan.
5. **Beteende och kontrakt före antaganden ([ADR 0019](adr/0019-beteendetester-och-databastester.md)):**
   Kvalitet bevisas med verkliga HTTP-, MCP- och databastester mot PGlite/`postgres:17`, inte med strängsökning i källkod.
6. **Öppenhet och portabilitet ([ADR 0012](adr/0012-moln-och-ai-portabilitet.md), [ADR 0013](adr/0013-licens-apache-2-0.md), [ADR 0020](adr/0020-leverantorsneutral-kodbas-och-exempeldata.md)):**
   Apache-2.0, standardiserad OIDC (JWKS), utbytbar `LlmProvider` och organisationsneutral kod (`example.org`) gäller överallt.

## Avstämning av nya issues och PR:er
Varje nytt förslag ska stärka minst en av principerna ovan utan att bryta de övriga. Förändringar som vidgar beroenden, metamodell eller produktionsgränser utan motsvarande ADR och beteendetest ska avslås eller omarbetas innan implementation (`ready`).
