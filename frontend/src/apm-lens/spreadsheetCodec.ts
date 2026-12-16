import {
  buildOdsArchive,
  buildXlsxArchive,
  parseSpreadsheetArchive,
  type ParsedSpreadsheetSheet,
  type SpreadsheetSheetInput
} from "./spreadsheetCodecCore.mjs";

export { buildOdsArchive, buildXlsxArchive, parseSpreadsheetArchive };
export type { ParsedSpreadsheetSheet, SpreadsheetSheetInput };

export async function downloadOdsWorkbook(
  fileName: string,
  sheets: SpreadsheetSheetInput[]
): Promise<void> {
  const archiveBytes = await buildOdsArchive(sheets);
  const copy = new Uint8Array(archiveBytes.byteLength);
  copy.set(archiveBytes);
  const blob = new Blob([copy.buffer], {
    type: "application/vnd.oasis.opendocument.spreadsheet"
  });
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
