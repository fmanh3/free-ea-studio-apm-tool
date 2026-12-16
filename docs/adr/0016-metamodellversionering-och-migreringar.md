# ADR 0016: Metamodellversionering och migreringar (`METAMODEL_VERSION`)

- **Status:** Accepterat
- **Datum:** 2026-12-16
- **Beslutsfattare:** Systemets ägare
- **Berör moduler:** Metamodell & graf, Plattform
- **Samverkar med:** [ADR 0003](0003-standardisering-pa-postgresql-och-jsonb.md), [ADR 0017](0017-gemensam-stangd-metamodell.md)

## Sammanhang

Tidigare har nya objekttyper, fältnamn eller relationstyper lagts till direkt i kodbasen utan gemensamt schema, constraints eller databas-migreringar. I drift med varaktig lagring i PostgreSQL leder ohanterade schemaändringar till inkonsistent data, trasiga vyer och tysta bortfall av relationer.

## Beslut

1. **Trelagsprocess för varje metamodelländring:**
   Varje tillägg, borttagning eller namnändring av objekttyper, kanoniska relationstyper eller bärande domänattribut kräver:
   - en dokumenterad ADR (eller uppdatering av befintlig),
   - en uppräkning av konstanten `METAMODEL_VERSION` i det delade `shared/`-paketet ([ADR 0017](0017-gemensam-stangd-metamodell.md)), och
   - en idempotent, versionsstyrd SQL-migrering i PostgreSQL.

2. **En enda schemakontroll i PostgreSQL:**
   Numrerade SQL-migreringsfiler (`migrations/0001_...sql`) körs och spåras i tabellen `schema_migrations` (inklusive aktiv `metamodel_version`), med `CHECK`-constraints för tillåtna `EAObjectType` och `CanonicalEdgeType`, främmande nycklar med `ON DELETE CASCADE` samt index på nyckelkolumner och `JSONB` (GIN).

3. **Start- och `/readyz`-verifiering:**
   Backend kontrollerar vid uppstart (och exponerar via `/readyz`) att databasens migrerade schema matchar applikationens förväntade `METAMODEL_VERSION`.

## Konsekvenser

**Positiva**
- Förhindrar att kod och lagrad produktionsdata glider isär efter driftsättning.
- Ger förutsägbar uppgradering mellan releaser i open source-distributioner.

**Negativa**
- Ändringar i metamodellen kräver ett litet extra steg (migreringsfil + versionuppräkning) i stället för att bara lägga till ett fält ad hoc.
