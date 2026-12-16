# Bidra till `free-apm-tool`

Tack för att du vill bidra!

## Licens och bidragsvillkor (`Apache-2.0`)
Detta projekt är licensierat under **Apache License 2.0** ([LICENSE](LICENSE), [NOTICE](NOTICE)).
I enlighet med **Apache-2.0 §5 (*Submission of Contributions*)** innebär varje Pull Request eller annat kod-/dokumentationsbidrag som du medvetet skickar in till detta arkiv att bidraget licensieras till projektet och dess användare under villkoren i Apache License 2.0, utan behov av ett separat bidragsavtal (CLA).

## Regler vid ändringar
1. **Läs arkitekturbesluten:** Kontrollera relevanta ADR:er i [docs/adr/README.md](docs/adr/README.md) och agent-/utvecklarreglerna i [AGENTS.md](AGENTS.md).
2. **Större vägval och metamodelländringar:** Skapa eller uppdatera en ADR (`docs/adr/`) vid ändrad arkitektur. Om metamodellen ändras ska även `METAMODEL_VERSION` räknas upp och en idempotent SQL-migrering läggas till ([ADR 0016](docs/adr/0016-metamodellversionering-och-migreringar.md), [ADR 0017](docs/adr/0017-gemensam-stangd-metamodell.md)).
3. **Beteendetester:** Nya endpoints, affärsregler och databasfrågor ska täckas av beteendetester ([ADR 0019](docs/adr/0019-beteendetester-och-databastester.md)).
4. **Beroendelicenser:** Introducera inte beroenden under `GPL-3.0` eller `AGPL-3.0` ([ADR 0018](docs/adr/0018-beroendelicenser-i-ci.md)).
5. **Leverantörsneutralitet:** Använd aldrig riktiga personuppgifter eller organisationsdomäner i kod, tester eller exempeldata – använd alltid `example.org` ([ADR 0020](docs/adr/0020-leverantorsneutral-kodbas-och-exempeldata.md)).

## Verifiering lokalt före Pull Request
```bash
npm --prefix backend test
npm --prefix frontend test
terraform -chdir=terraform fmt -check
```
