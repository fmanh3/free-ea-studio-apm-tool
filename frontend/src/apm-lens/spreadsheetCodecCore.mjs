const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8");

const MAX_ZIP_ENTRIES = 128;
const MAX_UNCOMPRESSED_BYTES = 25 * 1024 * 1024;
const MAX_REPEATED_CELLS = 256;

const FORBIDDEN_ROW_KEYS = new Set(["__proto__", "constructor", "prototype"]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function escapeXml(raw) {
  return String(raw ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function decodeXmlEntities(raw) {
  if (!raw || raw.indexOf("&") === -1) return raw;
  let out = "";
  let pos = 0;
  while (pos < raw.length) {
    const amp = raw.indexOf("&", pos);
    if (amp === -1) {
      out += raw.slice(pos);
      break;
    }
    out += raw.slice(pos, amp);
    const semi = raw.indexOf(";", amp + 1);
    if (semi === -1 || semi - amp > 12) {
      out += "&";
      pos = amp + 1;
      continue;
    }
    const entity = raw.slice(amp + 1, semi);
    if (entity === "lt") out += "<";
    else if (entity === "gt") out += ">";
    else if (entity === "quot") out += '"';
    else if (entity === "apos") out += "'";
    else if (entity === "amp") out += "&";
    else if (entity.startsWith("#x") || entity.startsWith("#X")) {
      const code = Number.parseInt(entity.slice(2), 16);
      out += Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : `&${entity};`;
    } else if (entity.startsWith("#")) {
      const code = Number.parseInt(entity.slice(1), 10);
      out += Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : `&${entity};`;
    } else {
      out += `&${entity};`;
    }
    pos = semi + 1;
  }
  return out;
}

function toSafeColumnLetter(index0) {
  let n = index0 + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function columnRefToIndex(cellRef) {
  let idx = 0;
  let sawLetter = false;
  for (let i = 0; i < cellRef.length; i += 1) {
    const code = cellRef.charCodeAt(i);
    if (code >= 65 && code <= 90) {
      idx = idx * 26 + (code - 64);
      sawLetter = true;
    } else if (code >= 97 && code <= 122) {
      idx = idx * 26 + (code - 96);
      sawLetter = true;
    } else {
      break;
    }
  }
  return sawLetter ? idx - 1 : -1;
}

async function compressDeflateRaw(rawBytes) {
  const cs = new CompressionStream("deflate-raw");
  const writer = cs.writable.getWriter();
  const writePromise = writer.write(rawBytes).then(() => writer.close());
  const reader = cs.readable.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.byteLength;
    }
  }
  await writePromise;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

async function decompressDeflateRaw(compressedBytes, maxBytes) {
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  const writePromise = writer.write(compressedBytes).then(() => writer.close()).catch(() => {});
  const reader = ds.readable.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel("Uncompressed size limit exceeded").catch(() => {});
          throw new Error("Kalkylbladet överskrider maximalt tillåten uppackad storlek (25 MB).");
        }
        chunks.push(value);
      }
    }
  } finally {
    await writePromise;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

/**
 * Skapar ett standardkompatibelt ZIP-arkiv i minnet (Store method 0 eller Deflate-Raw method 8).
 */
export async function createZipArchive(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = textEncoder.encode(entry.name);
    const rawBytes =
      typeof entry.content === "string" ? textEncoder.encode(entry.content) : new Uint8Array(entry.content);
    const useStore = Boolean(entry.store);
    const method = useStore ? 0 : 8;
    const payloadBytes = useStore ? rawBytes : await compressDeflateRaw(rawBytes);
    const crc = crc32(rawBytes);

    const localHeader = new Uint8Array(30);
    const ldv = new DataView(localHeader.buffer);
    ldv.setUint32(0, 0x04034b50, true);
    ldv.setUint16(4, 20, true);
    ldv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    ldv.setUint16(8, method, true);
    ldv.setUint16(10, 0, true);
    ldv.setUint16(12, 0, true);
    ldv.setUint32(14, crc, true);
    ldv.setUint32(18, payloadBytes.byteLength, true);
    ldv.setUint32(22, rawBytes.byteLength, true);
    ldv.setUint16(26, nameBytes.byteLength, true);
    ldv.setUint16(28, 0, true);

    localParts.push(localHeader, nameBytes, payloadBytes);
    const localEntryLen = localHeader.byteLength + nameBytes.byteLength + payloadBytes.byteLength;

    const centralHeader = new Uint8Array(46);
    const cdv = new DataView(centralHeader.buffer);
    cdv.setUint32(0, 0x02014b50, true);
    cdv.setUint16(4, 20, true);
    cdv.setUint16(6, 20, true);
    cdv.setUint16(8, 0x0800, true);
    cdv.setUint16(10, method, true);
    cdv.setUint16(12, 0, true);
    cdv.setUint16(14, 0, true);
    cdv.setUint32(16, crc, true);
    cdv.setUint32(20, payloadBytes.byteLength, true);
    cdv.setUint32(24, rawBytes.byteLength, true);
    cdv.setUint16(28, nameBytes.byteLength, true);
    cdv.setUint16(30, 0, true);
    cdv.setUint16(32, 0, true);
    cdv.setUint16(34, 0, true);
    cdv.setUint16(36, 0, true);
    cdv.setUint32(38, 0, true);
    cdv.setUint32(42, offset, true);

    centralParts.push(centralHeader, nameBytes);
    offset += localEntryLen;
  }

  let centralDirLen = 0;
  for (const part of centralParts) centralDirLen += part.byteLength;

  const eocd = new Uint8Array(22);
  const edv = new DataView(eocd.buffer);
  edv.setUint32(0, 0x06054b50, true);
  edv.setUint16(4, 0, true);
  edv.setUint16(6, 0, true);
  edv.setUint16(8, entries.length, true);
  edv.setUint16(10, entries.length, true);
  edv.setUint32(12, centralDirLen, true);
  edv.setUint32(16, offset, true);
  edv.setUint16(20, 0, true);

  const totalBytes = offset + centralDirLen + eocd.byteLength;
  const archive = new Uint8Array(totalBytes);
  let cursor = 0;
  for (const p of localParts) {
    archive.set(p, cursor);
    cursor += p.byteLength;
  }
  for (const p of centralParts) {
    archive.set(p, cursor);
    cursor += p.byteLength;
  }
  archive.set(eocd, cursor);
  return archive;
}

async function readZipEntries(rawBytes) {
  const bytes = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // Locate End of Central Directory (scan backwards max 65KB comment area)
  const minPos = Math.max(0, bytes.byteLength - 65557);
  let eocdPos = -1;
  for (let i = bytes.byteLength - 22; i >= minPos; i -= 1) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      eocdPos = i;
      break;
    }
  }
  if (eocdPos === -1) {
    throw new Error("Ogiltigt ZIP/kalkylbladsformat (saknar EOCD-signatur).");
  }

  const totalEntries = dv.getUint16(eocdPos + 10, true);
  if (totalEntries > MAX_ZIP_ENTRIES) {
    throw new Error(`För många filer i kalkylbladsarkivet (${totalEntries} > ${MAX_ZIP_ENTRIES}).`);
  }

  const centralDirOffset = dv.getUint32(eocdPos + 16, true);
  const files = new Map();
  let cdCursor = centralDirOffset;
  let cumulativeUncompressed = 0;

  for (let idx = 0; idx < totalEntries; idx += 1) {
    if (cdCursor + 46 > bytes.byteLength || dv.getUint32(cdCursor, true) !== 0x02014b50) {
      throw new Error("Korrupt Central Directory-post i kalkylbladsarkivet.");
    }
    const method = dv.getUint16(cdCursor + 10, true);
    const compressedSize = dv.getUint32(cdCursor + 20, true);
    const expectedUncompressed = dv.getUint32(cdCursor + 24, true);
    const nameLen = dv.getUint16(cdCursor + 28, true);
    const extraLen = dv.getUint16(cdCursor + 30, true);
    const commentLen = dv.getUint16(cdCursor + 32, true);
    const localOffset = dv.getUint32(cdCursor + 42, true);

    const entryName = textDecoder.decode(bytes.subarray(cdCursor + 46, cdCursor + 46 + nameLen));
    cdCursor += 46 + nameLen + extraLen + commentLen;

    if (entryName.endsWith("/") || entryName.includes("..")) continue;
    if (expectedUncompressed > MAX_UNCOMPRESSED_BYTES) {
      throw new Error("Fil i kalkylblad överskrider maximalt tillåten storlek (25 MB).");
    }

    if (localOffset + 30 > bytes.byteLength || dv.getUint32(localOffset, true) !== 0x04034b50) {
      throw new Error(`Ogiltig lokal filheader för '${entryName}'.`);
    }
    const lfNameLen = dv.getUint16(localOffset + 26, true);
    const lfExtraLen = dv.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + lfNameLen + lfExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > bytes.byteLength) {
      throw new Error(`Komprimerad data trunkerad för '${entryName}'.`);
    }

    const slice = bytes.subarray(dataStart, dataEnd);
    let contentBytes;
    if (method === 0) {
      contentBytes = slice;
    } else if (method === 8) {
      const remainingBudget = MAX_UNCOMPRESSED_BYTES - cumulativeUncompressed;
      contentBytes = await decompressDeflateRaw(slice, remainingBudget);
    } else {
      throw new Error(`Komprimeringsmetod ${method} stöds inte för '${entryName}'.`);
    }

    cumulativeUncompressed += contentBytes.byteLength;
    if (cumulativeUncompressed > MAX_UNCOMPRESSED_BYTES) {
      throw new Error("Total uppackad storlek överskrider 25 MB.");
    }
    files.set(entryName, contentBytes);
  }

  return files;
}

function sanitizeSheetName(rawName, fallback) {
  const cleaned = String(rawName || fallback)
    .replace(/[\\/?*[\]:]/g, " ")
    .trim();
  return (cleaned || fallback).slice(0, 31);
}

function collectSheetHeadersAndRows(rows) {
  const headers = [];
  const headerSet = new Set();
  for (const row of rows || []) {
    if (!row || typeof row !== "object") continue;
    for (const key of Object.keys(row)) {
      if (FORBIDDEN_ROW_KEYS.has(key)) continue;
      if (!headerSet.has(key)) {
        headerSet.add(key);
        headers.push(key);
      }
    }
  }
  return headers;
}

function stringifyCellValue(val) {
  if (val === null || val === undefined) return "";
  if (typeof val === "boolean") return val ? "TRUE" : "FALSE";
  return String(val);
}

/**
 * Bygger ett giltigt OpenDocument Spreadsheet (.ods)-arkiv med webbstandard-Deflate.
 */
export async function buildOdsArchive(sheets) {
  const mimetype = "application/vnd.oasis.opendocument.spreadsheet";
  const safeSheets = Array.isArray(sheets) && sheets.length > 0 ? sheets : [{ name: "Blad1", rows: [] }];

  const tablesXml = safeSheets
    .map((sheet, idx) => {
      const sheetName = escapeXml(sanitizeSheetName(sheet.name, `Blad${idx + 1}`));
      const rows = Array.isArray(sheet.rows) ? sheet.rows : [];
      const headers = collectSheetHeadersAndRows(rows);
      if (headers.length === 0) {
        return `<table:table table:name="${sheetName}"><table:table-row><table:table-cell/></table:table-row></table:table>`;
      }

      const headerRowXml =
        `<table:table-row>` +
        headers
          .map(
            h =>
              `<table:table-cell office:value-type="string"><text:p>${escapeXml(h)}</text:p></table:table-cell>`
          )
          .join("") +
        `</table:table-row>`;

      const bodyRowsXml = rows
        .map(row => {
          const cellsXml = headers
            .map(h => {
              const text = stringifyCellValue(row ? row[h] : "");
              if (!text) return `<table:table-cell/>`;
              return `<table:table-cell office:value-type="string"><text:p>${escapeXml(text)}</text:p></table:table-cell>`;
            })
            .join("");
          return `<table:table-row>${cellsXml}</table:table-row>`;
        })
        .join("");

      return `<table:table table:name="${sheetName}">${headerRowXml}${bodyRowsXml}</table:table>`;
    })
    .join("");

  const contentXml = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" office:version="1.2">
  <office:body>
    <office:spreadsheet>${tablesXml}</office:spreadsheet>
  </office:body>
</office:document-content>`;

  const manifestXml = `<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2">
  <manifest:file-entry manifest:full-path="/" manifest:version="1.2" manifest:media-type="${mimetype}"/>
  <manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>
</manifest:manifest>`;

  return createZipArchive([
    { name: "mimetype", content: mimetype, store: true },
    { name: "META-INF/manifest.xml", content: manifestXml },
    { name: "content.xml", content: contentXml }
  ]);
}

/**
 * Bygger ett standardkompatibelt Office Open XML (.xlsx)-arkiv med flera flikar.
 */
export async function buildXlsxArchive(sheets) {
  const safeSheets = Array.isArray(sheets) && sheets.length > 0 ? sheets : [{ name: "Blad1", rows: [] }];

  const sheetEntries = safeSheets.map((sheet, idx) => {
    const name = sanitizeSheetName(sheet.name, `Blad${idx + 1}`);
    const rows = Array.isArray(sheet.rows) ? sheet.rows : [];
    const headers = collectSheetHeadersAndRows(rows);
    const matrix = headers.length === 0 ? [] : [headers, ...rows.map(r => headers.map(h => stringifyCellValue(r ? r[h] : "")))];

    const rowXml = matrix
      .map((cells, rIdx) => {
        const styleAttr = rIdx === 0 ? ' s="1"' : "";
        const cellsXml = cells
          .map((val, cIdx) => {
            const ref = `${toSafeColumnLetter(cIdx)}${rIdx + 1}`;
            return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t>${escapeXml(val)}</t></is></c>`;
          })
          .join("");
        return `<row r="${rIdx + 1}">${cellsXml}</row>`;
      })
      .join("");

    const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>${rowXml}</sheetData>
</worksheet>`;

    return { name, path: `xl/worksheets/sheet${idx + 1}.xml`, relTarget: `worksheets/sheet${idx + 1}.xml`, xml };
  });

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${sheetEntries
    .map(
      s =>
        `<Override PartName="/${s.path}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join("")}
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    ${sheetEntries
      .map((s, idx) => `<sheet name="${escapeXml(s.name)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`)
      .join("")}
  </sheets>
</workbook>`;

  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${sheetEntries
    .map(
      (s, idx) =>
        `<Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="${s.relTarget}"/>`
    )
    .join("")}
  <Relationship Id="rId${sheetEntries.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
  <fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>
</styleSheet>`;

  return createZipArchive([
    { name: "[Content_Types].xml", content: contentTypes },
    { name: "_rels/.rels", content: rootRels },
    { name: "xl/workbook.xml", content: workbookXml },
    { name: "xl/_rels/workbook.xml.rels", content: workbookRels },
    { name: "xl/styles.xml", content: stylesXml },
    ...sheetEntries.map(s => ({ name: s.path, content: s.xml }))
  ]);
}

// ---------- Deterministisk indexOf-baserad XML-parser (ingen ReDoS-risk) ----------

function isXmlNameBoundary(ch) {
  return ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === ">" || ch === "/";
}

/**
 * Hittar alla elementblock med given tagg och returnerar { attrs, innerXml }.
 * Fungerar linjärt O(N) utan regex-backtracking.
 */
function findTagBlocks(xml, tagName) {
  const results = [];
  const openToken = `<${tagName}`;
  const closeToken = `</${tagName}>`;
  let cursor = 0;

  while (cursor < xml.length) {
    const start = xml.indexOf(openToken, cursor);
    if (start === -1) break;

    const afterName = xml.charAt(start + openToken.length);
    if (!isXmlNameBoundary(afterName)) {
      cursor = start + openToken.length;
      continue;
    }

    const gt = xml.indexOf(">", start + openToken.length);
    if (gt === -1) break;

    const isSelfClosing = gt > start && xml.charAt(gt - 1) === "/";
    const attrs = xml.slice(start + openToken.length, isSelfClosing ? gt - 1 : gt);

    if (isSelfClosing) {
      results.push({ attrs, innerXml: "" });
      cursor = gt + 1;
      continue;
    }

    const closeIdx = xml.indexOf(closeToken, gt + 1);
    if (closeIdx === -1) break;
    results.push({ attrs, innerXml: xml.slice(gt + 1, closeIdx) });
    cursor = closeIdx + closeToken.length;
  }

  return results;
}

function getXmlAttribute(attrsStr, attrName) {
  if (!attrsStr) return "";
  let pos = 0;
  while (pos < attrsStr.length) {
    const idx = attrsStr.indexOf(attrName, pos);
    if (idx === -1) return "";
    const prev = idx === 0 ? " " : attrsStr.charAt(idx - 1);
    const next = attrsStr.charAt(idx + attrName.length);
    if (prev !== " " && prev !== "\t" && prev !== "\n" && prev !== "\r") {
      pos = idx + attrName.length;
      continue;
    }
    if (next !== "=" && next !== " " && next !== "\t") {
      pos = idx + attrName.length;
      continue;
    }
    const eqIdx = attrsStr.indexOf("=", idx + attrName.length);
    if (eqIdx === -1) return "";
    let valStart = eqIdx + 1;
    while (valStart < attrsStr.length && (attrsStr[valStart] === " " || attrsStr[valStart] === "\t")) {
      valStart += 1;
    }
    const quote = attrsStr.charAt(valStart);
    if (quote !== '"' && quote !== "'") {
      pos = idx + attrName.length;
      continue;
    }
    const valEnd = attrsStr.indexOf(quote, valStart + 1);
    if (valEnd === -1) return "";
    return decodeXmlEntities(attrsStr.slice(valStart + 1, valEnd));
  }
  return "";
}

function stripXmlTags(xml) {
  let out = "";
  let inTag = false;
  for (let i = 0; i < xml.length; i += 1) {
    const ch = xml[i];
    if (ch === "<") {
      inTag = true;
    } else if (ch === ">") {
      inTag = false;
    } else if (!inTag) {
      out += ch;
    }
  }
  return decodeXmlEntities(out);
}

function matrixToObjectRows(matrix) {
  if (!matrix || matrix.length < 2) return [];
  const rawHeaders = matrix[0].map(h => String(h || "").trim());
  const out = [];

  for (let r = 1; r < matrix.length; r += 1) {
    const cells = matrix[r];
    if (!cells || cells.every(c => !String(c || "").trim())) continue;
    const obj = {};
    let hasValue = false;

    for (let c = 0; c < rawHeaders.length; c += 1) {
      const header = rawHeaders[c];
      if (!header || FORBIDDEN_ROW_KEYS.has(header)) continue;
      const val = cells[c] !== undefined ? String(cells[c]) : "";
      if (val !== "") hasValue = true;
      Object.defineProperty(obj, header, {
        value: val,
        writable: true,
        enumerable: true,
        configurable: true
      });
    }

    if (hasValue) out.push(obj);
  }
  return out;
}

function parseOdsContentXml(xml) {
  const sheets = [];
  const tables = findTagBlocks(xml, "table:table");

  for (let tIdx = 0; tIdx < tables.length; tIdx += 1) {
    const table = tables[tIdx];
    const sheetName = getXmlAttribute(table.attrs, "table:name") || `Blad${tIdx + 1}`;
    const rowBlocks = findTagBlocks(table.innerXml, "table:table-row");
    const matrix = [];

    for (const rowBlock of rowBlocks) {
      const rowRepeatRaw = Number.parseInt(getXmlAttribute(rowBlock.attrs, "table:number-rows-repeated") || "1", 10);
      const rowCells = [];
      const cellBlocks = findTagBlocks(rowBlock.innerXml, "table:table-cell");

      for (const cellBlock of cellBlocks) {
        const paragraphs = findTagBlocks(cellBlock.innerXml, "text:p").map(p => stripXmlTags(p.innerXml));
        const val = paragraphs.length > 0 ? paragraphs.join("\n") : "";
        const repRaw = Number.parseInt(getXmlAttribute(cellBlock.attrs, "table:number-columns-repeated") || "1", 10);
        const rep = Number.isFinite(repRaw) && repRaw > 0 ? Math.min(repRaw, MAX_REPEATED_CELLS) : 1;

        // LibreOffice lägger ofta tusentals tomma repeterade celler i slutet av varje rad
        if (val === "" && rep > 32) {
          continue;
        }
        for (let k = 0; k < rep; k += 1) {
          rowCells.push(val);
        }
      }

      if (rowCells.some(c => c !== "")) {
        const safeRowRep = Number.isFinite(rowRepeatRaw) && rowRepeatRaw > 0 ? Math.min(rowRepeatRaw, 32) : 1;
        for (let r = 0; r < safeRowRep; r += 1) {
          matrix.push(rowCells);
        }
      }
    }

    sheets.push({
      name: sheetName,
      rows: matrixToObjectRows(matrix)
    });
  }

  return sheets;
}

function normalizeXlsxTarget(target) {
  const cleaned = target.replace(/^\/+/, "");
  if (cleaned.startsWith("xl/")) return cleaned;
  if (cleaned.startsWith("../")) return cleaned.replace(/^\.\.\//, "");
  return `xl/${cleaned}`;
}

function parseSharedStrings(xml) {
  if (!xml) return [];
  const items = findTagBlocks(xml, "si");
  return items.map(si => {
    const tBlocks = findTagBlocks(si.innerXml, "t");
    if (tBlocks.length > 0) {
      return tBlocks.map(t => stripXmlTags(t.innerXml)).join("");
    }
    return stripXmlTags(si.innerXml);
  });
}

function parseXlsxWorksheet(xml, sharedStrings) {
  const rowBlocks = findTagBlocks(xml, "row");
  const matrix = [];

  for (const rowBlock of rowBlocks) {
    const rowCells = [];
    const cellBlocks = findTagBlocks(rowBlock.innerXml, "c");

    for (let cOrder = 0; cOrder < cellBlocks.length; cOrder += 1) {
      const cell = cellBlocks[cOrder];
      const ref = getXmlAttribute(cell.attrs, "r");
      const colIdx = ref ? columnRefToIndex(ref) : cOrder;
      const safeColIdx = colIdx >= 0 ? colIdx : cOrder;
      const cellType = getXmlAttribute(cell.attrs, "t");

      let value = "";
      if (cellType === "inlineStr") {
        const tBlocks = findTagBlocks(cell.innerXml, "t");
        value = tBlocks.length > 0 ? tBlocks.map(t => stripXmlTags(t.innerXml)).join("") : stripXmlTags(cell.innerXml);
      } else {
        const vBlocks = findTagBlocks(cell.innerXml, "v");
        const rawV = vBlocks.length > 0 ? stripXmlTags(vBlocks[0].innerXml) : "";
        if (cellType === "s") {
          const ssIdx = Number.parseInt(rawV, 10);
          value = Number.isFinite(ssIdx) && sharedStrings[ssIdx] !== undefined ? sharedStrings[ssIdx] : "";
        } else if (cellType === "b") {
          value = rawV === "1" || rawV.toLowerCase() === "true" ? "TRUE" : "FALSE";
        } else {
          value = rawV;
        }
      }

      while (rowCells.length <= safeColIdx) {
        rowCells.push("");
      }
      rowCells[safeColIdx] = value;
    }

    if (rowCells.some(c => c !== "")) {
      matrix.push(rowCells);
    }
  }

  return matrixToObjectRows(matrix);
}

/**
 * Läser och tolkar både .ods och .xlsx säkert utan sårbara tredjepartsbibliotek.
 */
export async function parseSpreadsheetArchive(bytes) {
  const files = await readZipEntries(bytes);

  const odsContentBytes = files.get("content.xml");
  if (odsContentBytes) {
    const contentXml = textDecoder.decode(odsContentBytes);
    return parseOdsContentXml(contentXml);
  }

  const workbookBytes = files.get("xl/workbook.xml");
  if (workbookBytes) {
    const workbookXml = textDecoder.decode(workbookBytes);
    const relsBytes = files.get("xl/_rels/workbook.xml.rels");
    const relsMap = new Map();
    if (relsBytes) {
      const relsXml = textDecoder.decode(relsBytes);
      for (const rel of findTagBlocks(relsXml, "Relationship")) {
        const id = getXmlAttribute(rel.attrs, "Id");
        const target = getXmlAttribute(rel.attrs, "Target");
        if (id && target) {
          relsMap.set(id, normalizeXlsxTarget(target));
        }
      }
    }

    const sharedStringsBytes = files.get("xl/sharedStrings.xml");
    const sharedStrings = sharedStringsBytes ? parseSharedStrings(textDecoder.decode(sharedStringsBytes)) : [];

    const sheetTags = findTagBlocks(workbookXml, "sheet");
    const sheets = [];
    for (let i = 0; i < sheetTags.length; i += 1) {
      const tag = sheetTags[i];
      const name = getXmlAttribute(tag.attrs, "name") || `Blad${i + 1}`;
      const relId = getXmlAttribute(tag.attrs, "r:id");
      const sheetPath = (relId && relsMap.get(relId)) || `xl/worksheets/sheet${i + 1}.xml`;
      const sheetBytes = files.get(sheetPath);
      if (!sheetBytes) continue;
      sheets.push({
        name,
        rows: parseXlsxWorksheet(textDecoder.decode(sheetBytes), sharedStrings)
      });
    }
    return sheets;
  }

  throw new Error("Filformatet känns inte igen som giltig .ods eller .xlsx.");
}
