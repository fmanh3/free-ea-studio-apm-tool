import zlib from "node:zlib";

const MAX_ZIP_ENTRIES = 256;
const MAX_UNCOMPRESSED_BYTES = 32 * 1024 * 1024;
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export interface ParsedXlsxWorkbook {
  sheetOrder: string[];
  sheets: Record<string, Record<number, Record<string, string>>>;
}

export function columnLetterToIndex(col: string): number {
  const clean = col.trim().toUpperCase();
  let idx = 0;
  let sawLetter = false;
  for (let i = 0; i < clean.length; i += 1) {
    const code = clean.charCodeAt(i);
    if (code >= 65 && code <= 90) {
      idx = idx * 26 + (code - 64);
      sawLetter = true;
    } else {
      break;
    }
  }
  return sawLetter ? idx - 1 : -1;
}

export function indexToColumnLetter(idx0: number): string {
  let n = idx0 + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function decodeXmlEntities(raw: string): string {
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

function parseXmlAttributes(attrText: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe = /([A-Za-z0-9:_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match: RegExpExecArray | null;
  while ((match = attrRe.exec(attrText)) !== null) {
    attrs[match[1]] = decodeXmlEntities(match[2] ?? match[3] ?? "");
  }
  return attrs;
}

function extractTextElements(xmlFragment: string): string {
  let out = "";
  const tRe = /<t(?:\s+[^>]*)?>([\s\S]*?)<\/t>/g;
  let match: RegExpExecArray | null;
  while ((match = tRe.exec(xmlFragment)) !== null) {
    out += decodeXmlEntities(match[1]);
  }
  return out;
}

function readZipEntries(buffer: Buffer): Map<string, Buffer> {
  const entries = new Map<string, Buffer>();
  const minEocd = Math.max(0, buffer.length - 65557);
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= minEocd; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error("Ogiltig ZIP/XLSX-fil: End of Central Directory saknas.");
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  if (totalEntries > MAX_ZIP_ENTRIES) {
    throw new Error(`XLSX innehåller för många ZIP-poster (${totalEntries} > ${MAX_ZIP_ENTRIES}).`);
  }

  let cdOffset = buffer.readUInt32LE(eocdOffset + 16);
  let totalUncompressed = 0;

  for (let i = 0; i < totalEntries; i += 1) {
    if (cdOffset + 46 > buffer.length || buffer.readUInt32LE(cdOffset) !== 0x02014b50) {
      throw new Error("Ogiltigt Central Directory i XLSX-fil.");
    }
    const method = buffer.readUInt16LE(cdOffset + 10);
    const compressedSize = buffer.readUInt32LE(cdOffset + 20);
    const uncompressedSize = buffer.readUInt32LE(cdOffset + 24);
    const nameLen = buffer.readUInt16LE(cdOffset + 28);
    const extraLen = buffer.readUInt16LE(cdOffset + 30);
    const commentLen = buffer.readUInt16LE(cdOffset + 32);
    const localHeaderOffset = buffer.readUInt32LE(cdOffset + 42);

    const fileName = buffer.toString("utf8", cdOffset + 46, cdOffset + 46 + nameLen);
    cdOffset += 46 + nameLen + extraLen + commentLen;

    if (fileName.endsWith("/")) continue;
    if (totalUncompressed + uncompressedSize > MAX_UNCOMPRESSED_BYTES) {
      throw new Error("XLSX-filen överskrider tillåten uppackad storlek.");
    }
    totalUncompressed += uncompressedSize;

    if (localHeaderOffset + 30 > buffer.length || buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new Error(`Ogiltig lokal ZIP-header för '${fileName}'.`);
    }
    const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const compressed = buffer.subarray(dataStart, dataStart + compressedSize);

    let raw: Buffer;
    if (method === 0) {
      raw = Buffer.from(compressed);
    } else if (method === 8) {
      raw = zlib.inflateRawSync(compressed, { maxOutputLength: MAX_UNCOMPRESSED_BYTES });
    } else {
      throw new Error(`Komprimeringsmetod ${method} stöds inte för '${fileName}'.`);
    }
    entries.set(fileName, raw);
  }

  return entries;
}

function parseSharedStrings(xmlText: string): string[] {
  const result: string[] = [];
  const siRe = /<si(?:\s+[^>]*)?>([\s\S]*?)<\/si>/g;
  let match: RegExpExecArray | null;
  while ((match = siRe.exec(xmlText)) !== null) {
    result.push(extractTextElements(match[1]));
  }
  return result;
}

function parseWorksheetGrid(
  xmlText: string,
  sharedStrings: readonly string[]
): Record<number, Record<string, string>> {
  const rows: Record<number, Record<string, string>> = {};
  const rowRe = /<row\s+([^>]*)>([\s\S]*?)<\/row>/g;
  let rowMatch: RegExpExecArray | null;

  while ((rowMatch = rowRe.exec(xmlText)) !== null) {
    const rowAttrs = parseXmlAttributes(rowMatch[1]);
    const rowNum = Number.parseInt(rowAttrs.r || "", 10);
    if (!Number.isInteger(rowNum) || rowNum <= 0) continue;

    const rowBody = rowMatch[2];
    const cellRe = /<c\s+([^/>]+)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cellMatch: RegExpExecArray | null;
    const rowRecord: Record<string, string> = {};

    while ((cellMatch = cellRe.exec(rowBody)) !== null) {
      const cellAttrs = parseXmlAttributes(cellMatch[1]);
      const ref = cellAttrs.r || "";
      const col = ref.replace(/\d+/g, "").toUpperCase();
      if (!col || FORBIDDEN_KEYS.has(col)) continue;

      const cellBody = cellMatch[2] ?? "";
      const cellType = cellAttrs.t || "";
      let value = "";

      if (cellType === "inlineStr") {
        const isMatch = /<is(?:\s+[^>]*)?>([\s\S]*?)<\/is>/.exec(cellBody);
        value = isMatch ? extractTextElements(isMatch[1]) : extractTextElements(cellBody);
      } else {
        const vMatch = /<v(?:\s+[^>]*)?>([\s\S]*?)<\/v>/.exec(cellBody);
        const rawV = vMatch ? decodeXmlEntities(vMatch[1]) : "";
        if (cellType === "s") {
          const idx = Number.parseInt(rawV, 10);
          value = Number.isInteger(idx) && idx >= 0 && idx < sharedStrings.length ? sharedStrings[idx] : "";
        } else if (cellType === "b") {
          value = rawV === "1" ? "TRUE" : rawV === "0" ? "FALSE" : rawV;
        } else {
          value = rawV;
        }
      }

      if (value !== "") {
        rowRecord[col] = value;
      }
    }

    if (Object.keys(rowRecord).length > 0) {
      rows[rowNum] = rowRecord;
    }
  }

  return rows;
}

export function parseXlsxWorkbook(input: Buffer | Uint8Array): ParsedXlsxWorkbook {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input);
  const zipEntries = readZipEntries(buf);

  const wbBuf = zipEntries.get("xl/workbook.xml");
  const relsBuf = zipEntries.get("xl/_rels/workbook.xml.rels");
  if (!wbBuf || !relsBuf) {
    throw new Error("Ogiltig XLSX-fil: xl/workbook.xml eller rels saknas.");
  }

  const sstBuf = zipEntries.get("xl/sharedStrings.xml");
  const sharedStrings = sstBuf ? parseSharedStrings(sstBuf.toString("utf8")) : [];

  const relsXml = relsBuf.toString("utf8");
  const relTargetById = new Map<string, string>();
  const relRe = /<Relationship\s+([^>]+)\/?>/g;
  let relMatch: RegExpExecArray | null;
  while ((relMatch = relRe.exec(relsXml)) !== null) {
    const attrs = parseXmlAttributes(relMatch[1]);
    if (attrs.Id && attrs.Target) {
      const target = attrs.Target.startsWith("/") ? attrs.Target.slice(1) : `xl/${attrs.Target}`;
      relTargetById.set(attrs.Id, target);
    }
  }

  const wbXml = wbBuf.toString("utf8");
  const sheetOrder: string[] = [];
  const sheets: Record<string, Record<number, Record<string, string>>> = {};
  const sheetRe = /<sheet\s+([^>]+)\/?>/g;
  let sheetMatch: RegExpExecArray | null;
  while ((sheetMatch = sheetRe.exec(wbXml)) !== null) {
    const attrs = parseXmlAttributes(sheetMatch[1]);
    const name = attrs.name;
    const rid = attrs["r:id"] || attrs.id;
    if (!name || !rid || FORBIDDEN_KEYS.has(name)) continue;
    const targetPath = relTargetById.get(rid);
    if (!targetPath) continue;
    const sheetBuf = zipEntries.get(targetPath);
    if (!sheetBuf) continue;
    sheetOrder.push(name);
    sheets[name] = parseWorksheetGrid(sheetBuf.toString("utf8"), sharedStrings);
  }

  return { sheetOrder, sheets };
}
