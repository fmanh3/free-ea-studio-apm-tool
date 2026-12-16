export interface SpreadsheetSheetInput {
  name: string;
  rows: Array<Record<string, unknown>>;
}

export interface ParsedSpreadsheetSheet {
  name: string;
  rows: Array<Record<string, string>>;
}

export interface ZipArchiveEntry {
  name: string;
  content: string | Uint8Array;
  store?: boolean;
}

export function createZipArchive(entries: ZipArchiveEntry[]): Promise<Uint8Array>;
export function buildOdsArchive(sheets: SpreadsheetSheetInput[]): Promise<Uint8Array>;
export function buildXlsxArchive(sheets: SpreadsheetSheetInput[]): Promise<Uint8Array>;
export function parseSpreadsheetArchive(bytes: Uint8Array): Promise<ParsedSpreadsheetSheet[]>;
