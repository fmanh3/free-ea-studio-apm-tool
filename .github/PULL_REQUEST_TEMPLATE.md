## Sammanfattning
<!-- Beskriv vad denna PR ändrar och varför. Koppla gärna till GitHub Issue: Fixes #... -->

## Berörda arkitekturbeslut (ADR)
<!-- Lista relevanta ADR-nummer från docs/adr/, t.ex. ADR 0003, ADR 0009, ADR 0017 -->
- ADR:

## Checklista före granskning
- [ ] Ingen tyst in-memory-fallback och inga tomma `catch {}` i lagringskod ([ADR 0003](../docs/adr/0003-standardisering-pa-postgresql-och-jsonb.md), [ADR 0004](../docs/adr/0004-ingen-tyst-in-memory-fallback.md))
- [ ] Ev. granskningsbeslut hämtar identitet enbart från verifierad session (`req.user`) och nekar maskinnycklar/demokonton ([ADR 0009](../docs/adr/0009-granskningsko-sessionsattestering-och-agentsparr.md))
- [ ] Ev. datamodelländring ligger i delad, stängd modell utan `| (string & {})`, med uppdaterad ADR/SQL-migrering vid behov ([ADR 0016](../docs/adr/0016-metamodellversionering-och-migreringar.md), [ADR 0017](../docs/adr/0017-gemensam-stangd-metamodell.md))
- [ ] Ändringar är verifierade med beteendetester (ej nya textletande källkodstester) ([ADR 0019](../docs/adr/0019-beteendetester-och-databastester.md))
- [ ] Kod, tester och exempeldata är fria från organisationsdomäner och personuppgifter (`example.org`) ([ADR 0020](../docs/adr/0020-leverantorsneutral-kodbas-och-exempeldata.md))
- [ ] Inga beroenden under `GPL-3.0` eller `AGPL-3.0` har lagts till ([ADR 0013](../docs/adr/0013-licens-apache-2-0.md), [ADR 0018](../docs/adr/0018-beroendelicenser-i-ci.md))
- [ ] `npm --prefix backend test` och `npm --prefix frontend test` passerar lokalt
