import zlib from "zlib";
import { getProcurementDetail, ProcurementRecord } from "./procurementEngine";
import type { InitiativeRecord } from "./initiativesEngine";
import type { RequirementLibraryVersion } from "./requirementsEngine";

function escapeXml(raw: string): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function colLetter(index0: number): string {
  let n = index0 + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function buildWorksheetXml(rows: string[][]): string {
  const rowXml = rows
    .map((cells, rIdx) => {
      const styleAttr = rIdx === 0 ? ` s="1"` : "";
      const cellsXml = cells
        .map((val, cIdx) => {
          const ref = `${colLetter(cIdx)}${rIdx + 1}`;
          return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t>${escapeXml(val)}</t></is></c>`;
        })
        .join("");
      return `<row r="${rIdx + 1}">${cellsXml}</row>`;
    })
    .join("");

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>${rowXml}</sheetData>
</worksheet>`;
}

// Minimal CRC32 table for standard ZIP archive creation
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createZipBuffer(files: Array<{ name: string; content: string }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, "utf8");
    const rawBuf = Buffer.from(file.content, "utf8");
    const compressed = zlib.deflateRawSync(rawBuf);
    const crc = crc32(rawBuf);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // Local file header signature
    localHeader.writeUInt16LE(20, 4); // Version needed
    localHeader.writeUInt16LE(0, 6); // Flags
    localHeader.writeUInt16LE(8, 8); // Deflate compression
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(rawBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    const localEntry = Buffer.concat([localHeader, nameBuf, compressed]);
    localParts.push(localEntry);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // Central directory signature
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(rawBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(Buffer.concat([centralHeader, nameBuf]));
    offset += localEntry.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // End of central directory signature
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

export function generateProcurementRfiXlsx(
  procurementOrId: string | ReturnType<typeof getProcurementDetail>,
  procurements?: readonly ProcurementRecord[],
  initiatives?: readonly InitiativeRecord[],
  versions?: readonly RequirementLibraryVersion[]
): {
  fileName: string;
  buffer: Buffer;
} {
  const proc =
    typeof procurementOrId === "string"
      ? getProcurementDetail(procurementOrId, [], procurements, initiatives, versions)
      : procurementOrId;
  const isDraft = proc.kravurvalState === "Utkast";

  // Flik 0: Instruktion
  const instructionRows: string[][] = [
    ["RFI- & UPPHANDLINGSUNDERLAG (KRAVMATRIS)", isDraft ? "UTKAST — EJ FRYST KRAVURVAL" : `STATUS: ${proc.kravurvalState.toUpperCase()}`],
    ["Upphandling / Prövning", proc.title],
    ["Initiativ", proc.initiativeName],
    ["Kravbiblioteksversion", `v${proc.libraryVersionNumber}`],
    ["Exporterad datum", new Date().toISOString().slice(0, 10)],
    ["", ""],
    ["SVARSANVISNING TILL LEVERANTÖR / PRÖVNINGSTEAM", ""],
    ["1.", "Besvara varje rad i kolumnen 'Uppfyllnad' med ett av alternativen: Uppfyllt, Delvis, Ej uppfyllt."],
    ["2.", "Ange konkret belägg, dokumentationslänk eller arkitekturreferens i kolumnen 'Leverantörssvar / Belägg'."],
    [
      "3.",
      isDraft
        ? "OBS: DETTA DOKUMENT ÄR ETT UTKAST (Kravurvalet är ännu ej fryst) och får endast användas för intern förhandsgranskning."
        : "Kravurvalet är fryst och spårbart i APM Lens."
    ]
  ];

  const buildReqRows = (sheetFilter: string, startNumber: number): string[][] => {
    const header = [
      "Löpnummer",
      "Krav-ID",
      "Område",
      "Kravtitel",
      "Kravtext",
      "Kravtyp (Skall/Bör/Redogör)",
      "Drivkraft / Acceptanskriterium",
      "Uppfyllnad (Uppfyllt/Delvis/Ej uppfyllt)",
      "Leverantörssvar / Belägg & URL"
    ];
    const matching = proc.requirements.filter(r => r.sheet === sheetFilter);
    const dataRows = matching.map((r, idx) => [
      String(startNumber + idx),
      r.key || r.id,
      r.area,
      r.title,
      r.requirementText,
      r.typChanged && r.typMotivering ? `${r.typ} (Motivering: ${r.typMotivering})` : r.typ,
      r.isDriver ? `🎯 Drivkraft: ${r.acceptanceCriterion || "Ja"}` : "",
      "",
      ""
    ]);
    return [header, ...dataRows];
  };

  const sheet1Xml = buildWorksheetXml(instructionRows);
  const sheet2Xml = buildWorksheetXml(buildReqRows("1 Baskrav", 1001));
  const sheet3Xml = buildWorksheetXml(buildReqRows("2 Funktionella krav", 2001));
  const sheet4Xml = buildWorksheetXml(buildReqRows("3 Leverans- & SaaS-krav", 3001));

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet4.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Instruktion" sheetId="1" r:id="rId1"/>
    <sheet name="1 Baskrav" sheetId="2" r:id="rId2"/>
    <sheet name="2 Funktionella krav" sheetId="3" r:id="rId3"/>
    <sheet name="3 SaaS-krav" sheetId="4" r:id="rId4"/>
  </sheets>
</workbook>`;

  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/>
  <Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet4.xml"/>
  <Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><name val="Calibri"/></font>
  </fonts>
  <fills count="2">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
  </fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="2">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
  </cellXfs>
</styleSheet>`;

  const buffer = createZipBuffer([
    { name: "[Content_Types].xml", content: contentTypes },
    { name: "_rels/.rels", content: rootRels },
    { name: "xl/workbook.xml", content: workbookXml },
    { name: "xl/_rels/workbook.xml.rels", content: workbookRels },
    { name: "xl/styles.xml", content: stylesXml },
    { name: "xl/worksheets/sheet1.xml", content: sheet1Xml },
    { name: "xl/worksheets/sheet2.xml", content: sheet2Xml },
    { name: "xl/worksheets/sheet3.xml", content: sheet3Xml },
    { name: "xl/worksheets/sheet4.xml", content: sheet4Xml }
  ]);

  const prefix = isDraft ? "UTKAST-kravmatris" : "kravmatris";
  return {
    fileName: `${prefix}-${proc.id}.xlsx`,
    buffer
  };
}
