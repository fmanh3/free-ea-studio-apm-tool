import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildOdsArchive,
  buildXlsxArchive,
  createZipArchive,
  parseSpreadsheetArchive
} from "../src/apm-lens/spreadsheetCodecCore.mjs";

describe("Zero-Dependency Web-Standard Spreadsheet Codec (#145)", () => {
  it("round-trips multi-sheet .ods archives with Swedish characters, XML entities, and formula-like strings safely", async () => {
    const odsBytes = await buildOdsArchive([
      {
        name: "Applikationer",
        rows: [
          {
            ID: "app-1",
            Namn: "Kassa & Faktura <Core>",
            Beskrivning: 'Stöd för åäö ÅÄÖ & "=SUM(1,2)"',
            "Tempo (Månader)": 12,
            "GDPR-känsligt": "Ja"
          },
          {
            ID: "app-2",
            Namn: "Skatteverket Adapter",
            Beskrivning: "Kvitto 'v2'",
            "Tempo (Månader)": 6,
            "GDPR-känsligt": "Nej"
          }
        ]
      },
      {
        name: "Relationer",
        rows: [
          {
            ID: "edge-1",
            "Källa (Source ID)": "app-1",
            "Mål (Target ID)": "app-2",
            "Typ (Type)": "INTEGRATES",
            "Koppling (Coupling)": 0.85,
            "Kontrakt (Contract)": "OutOfProcess"
          }
        ]
      }
    ]);

    assert.equal(odsBytes[0], 0x50); // 'P'
    assert.equal(odsBytes[1], 0x4b); // 'K'

    const parsed = await parseSpreadsheetArchive(odsBytes);
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].name, "Applikationer");
    assert.equal(parsed[0].rows.length, 2);
    assert.equal(parsed[0].rows[0].Namn, "Kassa & Faktura <Core>");
    assert.equal(parsed[0].rows[0].Beskrivning, 'Stöd för åäö ÅÄÖ & "=SUM(1,2)"');
    assert.equal(parsed[0].rows[1].Beskrivning, "Kvitto 'v2'");
    assert.equal(parsed[1].name, "Relationer");
    assert.equal(parsed[1].rows[0]["Källa (Source ID)"], "app-1");
  });

  it("round-trips multi-sheet .xlsx archives accurately", async () => {
    const xlsxBytes = await buildXlsxArchive([
      {
        name: "Förmågor",
        rows: [
          { ID: "cap-1", Namn: "Kundonboarding & KYC", Kritikalitet: "Critical" }
        ]
      },
      {
        name: "Komponenter",
        rows: [
          { ID: "comp-1", Namn: "PostgreSQL 16", Beskrivning: "Databas <Primär>" }
        ]
      }
    ]);

    const parsed = await parseSpreadsheetArchive(xlsxBytes);
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].name, "Förmågor");
    assert.equal(parsed[0].rows[0].Namn, "Kundonboarding & KYC");
    assert.equal(parsed[1].rows[0].Beskrivning, "Databas <Primär>");
  });

  it("parses .xlsx files containing sharedStrings.xml and sparse cell references (C2 skipping B2)", async () => {
    const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
</Types>`;
    const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="Applikationer" sheetId="1" r:id="rId1"/></sheets>
</workbook>`;
    const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>`;
    const sharedStringsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="4" uniqueCount="4">
  <si><t>ID</t></si>
  <si><t>Beskrivning</t></si>
  <si><t>Namn</t></si>
  <si><t>Delat värde &amp; text</t></si>
</sst>`;
    const sheet1Xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1">
      <c r="A1" t="s"><v>0</v></c>
      <c r="B1" t="s"><v>1</v></c>
      <c r="C1" t="s"><v>2</v></c>
    </row>
    <row r="2">
      <c r="A2" t="inlineStr"><is><t>app-99</t></is></c>
      <c r="C2" t="s"><v>3</v></c>
    </row>
  </sheetData>
</worksheet>`;

    const archive = await createZipArchive([
      { name: "[Content_Types].xml", content: contentTypes },
      { name: "xl/workbook.xml", content: workbookXml },
      { name: "xl/_rels/workbook.xml.rels", content: workbookRels },
      { name: "xl/sharedStrings.xml", content: sharedStringsXml },
      { name: "xl/worksheets/sheet1.xml", content: sheet1Xml }
    ]);

    const parsed = await parseSpreadsheetArchive(archive);
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].rows[0].ID, "app-99");
    assert.equal(parsed[0].rows[0].Beskrivning, "");
    assert.equal(parsed[0].rows[0].Namn, "Delat värde & text");
  });

  it("ignores forbidden prototype-pollution headers (__proto__, constructor, prototype)", async () => {
    const contentXml = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0">
  <office:body><office:spreadsheet>
    <table:table table:name="Applikationer">
      <table:table-row>
        <table:table-cell><text:p>Namn</text:p></table:table-cell>
        <table:table-cell><text:p>__proto__</text:p></table:table-cell>
        <table:table-cell><text:p>constructor</text:p></table:table-cell>
        <table:table-cell><text:p>prototype</text:p></table:table-cell>
      </table:table-row>
      <table:table-row>
        <table:table-cell><text:p>Säker App</text:p></table:table-cell>
        <table:table-cell><text:p>polluted</text:p></table:table-cell>
        <table:table-cell><text:p>evil</text:p></table:table-cell>
        <table:table-cell><text:p>bad</text:p></table:table-cell>
      </table:table-row>
    </table:table>
  </office:spreadsheet></office:body>
</office:document-content>`;

    const ods = await createZipArchive([
      { name: "mimetype", content: "application/vnd.oasis.opendocument.spreadsheet", store: true },
      { name: "content.xml", content: contentXml }
    ]);

    const parsed = await parseSpreadsheetArchive(ods);
    assert.equal(parsed[0].rows[0].Namn, "Säker App");
    assert.equal(Object.prototype.hasOwnProperty.call(parsed[0].rows[0], "__proto__"), false);
    assert.equal(Object.prototype.hasOwnProperty.call(parsed[0].rows[0], "constructor"), false);
    assert.equal(Object.prototype.hasOwnProperty.call(parsed[0].rows[0], "prototype"), false);
    assert.equal(({}).polluted, undefined);
  });
});
