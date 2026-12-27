import {
  CRITICALITY_LEVELS,
  SECURITY_CLASSIFICATIONS,
  isCanonicalEdgeType
} from "./apmCoreTypes";
import type {
  CriticalityLevel,
  EAEdge,
  EAEdgeType,
  EANode,
  EAObjectType,
  SecurityClassification
} from "./apmQuestionsCatalog";
import type { ParsedSpreadsheetSheet, SpreadsheetSheetInput } from "./spreadsheetCodec";

export const DEFAULT_EXPORT_SELECTIONS: Record<EAObjectType, boolean> = {
  Produktomrade: true,
  Formaga: true,
  Applikation: true,
  Service: true,
  Komponent: true,
  Integration: true,
  Produkt: true,
  Information: true,
  Team: true,
  Leverantor: true,
  Person: true
};

const PLURAL_SHEET_NAMES: Record<EAObjectType, string> = {
  Produktomrade: "Produktområden",
  Formaga: "Förmågor",
  Applikation: "Applikationer",
  Service: "Services",
  Komponent: "Komponenter",
  Integration: "Integrationer",
  Produkt: "Produkter",
  Information: "Information",
  Team: "Teams",
  Leverantor: "Leverantörer",
  Person: "Personer"
};

const SHEET_TO_TYPE_MAP: Record<string, EAObjectType> = {
  Produktområden: "Produktomrade",
  Domäner: "Produktomrade",
  Förmågor: "Formaga",
  Applikationer: "Applikation",
  Services: "Service",
  Komponenter: "Komponent",
  Integrationer: "Integration",
  Produkter: "Produkt",
  Information: "Information",
  Teams: "Team",
  Leverantörer: "Leverantor",
  Personer: "Person"
};

const RELATION_SHEET_NAMES = new Set(["Relationer", "Kopplingar", "Relations", "Edges"]);

function parseBooleanCell(val: unknown): boolean {
  if (typeof val === "boolean") return val;
  if (typeof val === "string") {
    const lower = val.toLowerCase().trim();
    return lower === "ja" || lower === "yes" || lower === "true" || lower === "1";
  }
  return val === 1;
}

/**
 * Bygger kalkylbladsflikar för valda objekttyper inför ODS-export.
 */
export function buildOdsExportSheets(
  nodes: EANode[],
  exportSelections: Record<EAObjectType, boolean>
): SpreadsheetSheetInput[] {
  const sheets: SpreadsheetSheetInput[] = [];

  (Object.entries(exportSelections) as Array<[EAObjectType, boolean]>).forEach(([type, isSelected]) => {
    if (!isSelected) return;
    const filtered = nodes.filter(n => n.type === type);
    const flatRows = filtered.map(node => ({
      ID: node.id,
      Namn: node.name,
      Beskrivning: node.description,
      ...(node.tempo !== undefined && { "Tempo (Månader)": node.tempo }),
      ...(node.criticality !== undefined && { Kritikalitet: node.criticality }),
      ...(node.techDebt !== undefined && { "Teknisk Skuld": node.techDebt }),
      ...(node.type === "Information" && node.security !== undefined && { Säkerhetsklass: node.security }),
      ...(node.gdpr !== undefined && { "GDPR-känsligt": node.gdpr ? "Ja" : "Nej" }),
      ...(node.slaAvailability !== undefined && { "SLA Tillgänglighet": node.slaAvailability }),
      ...(node.contractUrl !== undefined && { "Avtals-Referens": node.contractUrl })
    }));
    sheets.push({ name: PLURAL_SHEET_NAMES[type], rows: flatRows });
  });

  return sheets;
}

/**
 * Mappar tolkade ODS/XLSX-kalkylblad till kanoniska noder och relationer.
 */
export function mapParsedSheetsToGraphPayload(parsedSheets: ParsedSpreadsheetSheet[]): {
  importedNodes: EANode[];
  importedEdges: EAEdge[];
} {
  const importedNodes: EANode[] = [];
  const importedEdges: EAEdge[] = [];

  parsedSheets.forEach(({ name: sheetName, rows: rawRows }) => {
    const trimmedName = sheetName.trim();
    const type = SHEET_TO_TYPE_MAP[sheetName] || SHEET_TO_TYPE_MAP[trimmedName];
    if (type) {
      rawRows.forEach((row: Record<string, string>, rIdx: number) => {
        const name = row.Namn || row.name || row.Name || "";
        if (!name) return;

        let tempoValue =
          row["Tempo (Månader)"] !== undefined && row["Tempo (Månader)"] !== ""
            ? Number(row["Tempo (Månader)"])
            : undefined;
        if (
          (type === "Applikation" || type === "Service" || type === "Komponent") &&
          (tempoValue === undefined || Number.isNaN(tempoValue))
        ) {
          tempoValue = type === "Komponent" ? 24 : 12;
        }

        const rawCrit = row.Kritikalitet ? String(row.Kritikalitet).trim() : undefined;
        let criticalityValue: CriticalityLevel | undefined =
          rawCrit && (CRITICALITY_LEVELS as readonly string[]).includes(rawCrit)
            ? (rawCrit as CriticalityLevel)
            : undefined;
        if ((type === "Applikation" || type === "Formaga") && !criticalityValue) {
          criticalityValue = "Medium";
        }

        const rawTechDebt = row["Teknisk Skuld"] ? String(row["Teknisk Skuld"]).trim() : undefined;
        const techDebtValue: CriticalityLevel | undefined =
          rawTechDebt && (CRITICALITY_LEVELS as readonly string[]).includes(rawTechDebt)
            ? (rawTechDebt as CriticalityLevel)
            : type === "Applikation"
              ? "Low"
              : undefined;

        const rawSecurity = row.Säkerhetsklass ? String(row.Säkerhetsklass).trim() : undefined;
        const securityValue: SecurityClassification | undefined =
          rawSecurity && (SECURITY_CLASSIFICATIONS as readonly string[]).includes(rawSecurity)
            ? (rawSecurity as SecurityClassification)
            : undefined;

        importedNodes.push({
          id: row.ID || row.id || `node-imported-${Date.now()}-${rIdx}`,
          type,
          name,
          description: row.Beskrivning || row.description || row.Description || "",
          tempo: tempoValue,
          criticality: criticalityValue,
          techDebt: techDebtValue,
          ...(type === "Information" && securityValue !== undefined && { security: securityValue }),
          gdpr: row["GDPR-känsligt"] ? parseBooleanCell(row["GDPR-känsligt"]) : undefined,
          slaAvailability: row["SLA Tillgänglighet"] ? String(row["SLA Tillgänglighet"]) : undefined,
          contractUrl: row["Avtals-Referens"] ? String(row["Avtals-Referens"]) : undefined
        });
      });
      return;
    }

    if (RELATION_SHEET_NAMES.has(trimmedName)) {
      rawRows.forEach((row: Record<string, string>, rIdx: number) => {
        const sourceId = row["Källa (Source ID)"] || row.sourceId || row.SourceId || row.Source || "";
        const targetId = row["Mål (Target ID)"] || row.targetId || row.TargetId || row.Target || "";
        const rawEdgeType = String(row["Typ (Type)"] || row.type || row.Type || "INTEGRATES").trim();
        const edgeType: EAEdgeType = isCanonicalEdgeType(rawEdgeType) ? rawEdgeType : "INTEGRATES";
        if (!sourceId || !targetId) return;

        importedEdges.push({
          id: row.ID || row.id || `edge-imported-${Date.now()}-${rIdx}`,
          sourceId,
          targetId,
          type: edgeType,
          coupling:
            row["Koppling (Coupling)"] !== undefined && row["Koppling (Coupling)"] !== ""
              ? Number(row["Koppling (Coupling)"])
              : 0.5,
          kontrakt: row["Kontrakt (Contract)"] || row.contract || row.Contract || "",
          drag: row.Drag || row.drag || undefined
        });
      });
    }
  });

  return { importedNodes, importedEdges };
}
