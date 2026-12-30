import {
  ARCHITECTURE_STATES,
  COMPONENT_TYPES,
  CRITICALITY_LEVELS,
  DELIVERY_MODELS,
  DEPLOY_MODELS,
  EXCEPTION_DOMAINS,
  EXCEPTION_STATUSES,
  LIFECYCLE_STATES,
  OPERATIONAL_STATES,
  PROCESS_CATEGORIES,
  SECURITY_CLASSIFICATIONS,
  TECHNICAL_CONTROLS,
  TIME_ACTIONS,
  WORK_STATES,
  isCanonicalEdgeType,
  isTechnicalEANode
} from "./apmCoreTypes";
import type {
  ArchitectureState,
  ComponentType,
  CriticalityLevel,
  DeliveryModel,
  DeployModel,
  EAEdge,
  EAEdgeType,
  EANode,
  EAObjectType,
  ExceptionDomain,
  ExceptionStatus,
  LifecycleState,
  OperationalState,
  ProcessCategory,
  SecurityClassification,
  TechnicalControl,
  TimeAction,
  WorkState
} from "./apmCoreTypes";
import type { ParsedSpreadsheetSheet, SpreadsheetSheetInput } from "./spreadsheetCodec";

export const DEFAULT_EXPORT_SELECTIONS: Record<EAObjectType, boolean> = {
  Produktomrade: true,
  Formaga: true,
  Process: true,
  Avvikelse: true,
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
  Process: "Processer",
  Avvikelse: "Avvikelser",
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
  Processer: "Process",
  Avvikelser: "Avvikelse",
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

function parseOptionalEnumCell<T extends string>(
  raw: string | undefined,
  allowed: readonly T[]
): T | undefined {
  if (!raw) return undefined;
  const trimmed = String(raw).trim();
  return (allowed as readonly string[]).includes(trimmed) ? (trimmed as T) : undefined;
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
      ...(isTechnicalEANode(node) && node.tempo !== undefined && { "Tempo (Månader)": node.tempo }),
      ...((isTechnicalEANode(node) || node.type === "Formaga" || node.type === "Produkt") &&
        node.criticality !== undefined && { Kritikalitet: node.criticality }),
      ...(isTechnicalEANode(node) && node.techDebt !== undefined && { "Teknisk Skuld": node.techDebt }),
      ...((isTechnicalEANode(node) || node.type === "Formaga" || node.type === "Produkt") &&
        node.architectureState !== undefined && { Arkitekturläge: node.architectureState }),
      ...((isTechnicalEANode(node) || node.type === "Formaga" || node.type === "Produkt") &&
        node.portfolioAction !== undefined && { "TIME-åtgärd": node.portfolioAction }),
      ...(isTechnicalEANode(node) && node.operationalState !== undefined && { Driftstatus: node.operationalState }),
      ...(isTechnicalEANode(node) && node.lifecycleState !== undefined && { Livscykelfas: node.lifecycleState }),
      ...(isTechnicalEANode(node) && node.workState !== undefined && { Förändringsstatus: node.workState }),
      ...(node.type === "Applikation" && node.deliveryModel !== undefined && { Leveransmodell: node.deliveryModel }),
      ...(node.type === "Applikation" && node.deployModel !== undefined && { Driftsättningsmodell: node.deployModel }),
      ...(node.type === "Applikation" && node.technicalControl !== undefined && { "Teknisk kontroll": node.technicalControl }),
      ...(node.type === "Komponent" && node.componentType !== undefined && { Komponenttyp: node.componentType }),
      ...(node.type === "Information" && node.security !== undefined && { Säkerhetsklass: node.security }),
      ...(node.type === "Information" &&
        node.gdpr !== undefined &&
        node.gdpr !== null && { "GDPR-känsligt": node.gdpr ? "Ja" : "Nej" }),
      ...(node.type === "Produkt" && node.slaAvailability !== undefined && { "SLA Tillgänglighet": node.slaAvailability }),
      ...((node.type === "Produkt" || node.type === "Leverantor") &&
        node.contractUrl !== undefined && { "Avtals-Referens": node.contractUrl }),
      ...(node.type === "Process" && node.code !== undefined && { Processkod: node.code }),
      ...(node.type === "Process" && node.processCategory !== undefined && { Processkategori: node.processCategory }),
      ...(node.type === "Avvikelse" && node.code !== undefined && { "Dispens-ID": node.code }),
      ...(node.type === "Avvikelse" && node.exceptionDomain !== undefined && { Avvikelsedomän: node.exceptionDomain }),
      ...(node.type === "Avvikelse" && node.severity !== undefined && { Allvarlighetsgrad: node.severity }),
      ...(node.type === "Avvikelse" && node.status !== undefined && { Dispensstatus: node.status }),
      ...(node.type === "Avvikelse" && node.expiresAt !== undefined && { Utgångsdatum: node.expiresAt })
    }));
    sheets.push({ name: PLURAL_SHEET_NAMES[type], rows: flatRows });
  });

  return sheets;
}

/**
 * Mappar tolkade ODS/XLSX-kalkylblad till kanoniska noder och relationer utan tysta standardvärden (#314).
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

        const rawTempo = row["Tempo (Månader)"] ?? row.tempo;
        const parsedTempo =
          rawTempo !== undefined && rawTempo !== "" ? Number(rawTempo) : undefined;
        const tempoValue =
          parsedTempo !== undefined && !Number.isNaN(parsedTempo) ? parsedTempo : undefined;

        const criticalityValue = parseOptionalEnumCell<CriticalityLevel>(
          row.Kritikalitet ?? row.criticality,
          CRITICALITY_LEVELS
        );
        const techDebtValue = parseOptionalEnumCell<CriticalityLevel>(
          row["Teknisk Skuld"] ?? row.techDebt,
          CRITICALITY_LEVELS
        );
        const architectureStateValue = parseOptionalEnumCell<ArchitectureState>(
          row.Arkitekturläge ?? row.architectureState,
          ARCHITECTURE_STATES
        );
        const portfolioActionValue = parseOptionalEnumCell<TimeAction>(
          row["TIME-åtgärd"] ?? row.portfolioAction,
          TIME_ACTIONS
        );
        const operationalStateValue = parseOptionalEnumCell<OperationalState>(
          row.Driftstatus ?? row.operationalState,
          OPERATIONAL_STATES
        );
        const lifecycleStateValue = parseOptionalEnumCell<LifecycleState>(
          row.Livscykelfas ?? row.lifecycleState,
          LIFECYCLE_STATES
        );
        const workStateValue = parseOptionalEnumCell<WorkState>(
          row.Förändringsstatus ?? row.workState,
          WORK_STATES
        );
        const deliveryModelValue =
          type === "Applikation"
            ? parseOptionalEnumCell<DeliveryModel>(
                row.Leveransmodell ?? row.deliveryModel,
                DELIVERY_MODELS
              )
            : undefined;
        const deployModelValue =
          type === "Applikation"
            ? parseOptionalEnumCell<DeployModel>(
                row.Driftsättningsmodell ?? row.deployModel,
                DEPLOY_MODELS
              )
            : undefined;
        const technicalControlValue =
          type === "Applikation"
            ? parseOptionalEnumCell<TechnicalControl>(
                row["Teknisk kontroll"] ?? row.technicalControl,
                TECHNICAL_CONTROLS
              )
            : undefined;
        const componentTypeValue =
          type === "Komponent"
            ? parseOptionalEnumCell<ComponentType>(
                row.Komponenttyp ?? row.componentType,
                COMPONENT_TYPES
              )
            : undefined;
        const securityValue =
          type === "Information"
            ? parseOptionalEnumCell<SecurityClassification>(
                row.Säkerhetsklass ?? row.security,
                SECURITY_CLASSIFICATIONS
              )
            : undefined;
        const processCategoryValue =
          type === "Process"
            ? parseOptionalEnumCell<ProcessCategory>(
                row.Processkategori ?? row.processCategory,
                PROCESS_CATEGORIES
              )
            : undefined;
        const exceptionDomainValue =
          type === "Avvikelse"
            ? parseOptionalEnumCell<ExceptionDomain>(
                row.Avvikelsedomän ?? row.exceptionDomain,
                EXCEPTION_DOMAINS
              )
            : undefined;
        const exceptionStatusValue =
          type === "Avvikelse"
            ? parseOptionalEnumCell<ExceptionStatus>(
                row.Dispensstatus ?? row.status,
                EXCEPTION_STATUSES
              )
            : undefined;
        const exceptionSeverityValue =
          type === "Avvikelse"
            ? parseOptionalEnumCell<CriticalityLevel>(
                row.Allvarlighetsgrad ?? row.severity,
                CRITICALITY_LEVELS
              )
            : undefined;

        const isTechType =
          type === "Applikation" || type === "Service" || type === "Komponent" || type === "Integration";
        const supportsTime = isTechType || type === "Formaga" || type === "Produkt";

        importedNodes.push({
          id: row.ID || row.id || `node-imported-${Date.now()}-${rIdx}`,
          type,
          name,
          description: row.Beskrivning || row.description || row.Description || "",
          ...(isTechType && tempoValue !== undefined ? { tempo: tempoValue } : {}),
          ...(supportsTime && criticalityValue !== undefined ? { criticality: criticalityValue } : {}),
          ...(isTechType && techDebtValue !== undefined ? { techDebt: techDebtValue } : {}),
          ...(supportsTime && architectureStateValue !== undefined ? { architectureState: architectureStateValue } : {}),
          ...(supportsTime && portfolioActionValue !== undefined ? { portfolioAction: portfolioActionValue } : {}),
          ...(isTechType && operationalStateValue !== undefined ? { operationalState: operationalStateValue } : {}),
          ...(isTechType && lifecycleStateValue !== undefined ? { lifecycleState: lifecycleStateValue } : {}),
          ...(isTechType && workStateValue !== undefined ? { workState: workStateValue } : {}),
          ...(deliveryModelValue !== undefined ? { deliveryModel: deliveryModelValue } : {}),
          ...(deployModelValue !== undefined ? { deployModel: deployModelValue } : {}),
          ...(technicalControlValue !== undefined ? { technicalControl: technicalControlValue } : {}),
          ...(componentTypeValue !== undefined ? { componentType: componentTypeValue } : {}),
          ...(securityValue !== undefined ? { security: securityValue } : {}),
          ...(type === "Information" && row["GDPR-känsligt"] ? { gdpr: parseBooleanCell(row["GDPR-känsligt"]) } : {}),
          ...(type === "Produkt" && row["SLA Tillgänglighet"]
            ? { slaAvailability: String(row["SLA Tillgänglighet"]) }
            : {}),
          ...((type === "Produkt" || type === "Leverantor") && row["Avtals-Referens"]
            ? { contractUrl: String(row["Avtals-Referens"]) }
            : {}),
          ...(type === "Process" && (row.Processkod || row.code)
            ? { code: String(row.Processkod || row.code) }
            : {}),
          ...(processCategoryValue !== undefined ? { processCategory: processCategoryValue } : {}),
          ...(type === "Avvikelse" && (row["Dispens-ID"] || row.code)
            ? { code: String(row["Dispens-ID"] || row.code) }
            : {}),
          ...(exceptionDomainValue !== undefined ? { exceptionDomain: exceptionDomainValue } : {}),
          ...(exceptionStatusValue !== undefined ? { status: exceptionStatusValue } : {}),
          ...(exceptionSeverityValue !== undefined ? { severity: exceptionSeverityValue } : {}),
          ...(type === "Avvikelse" && (row.Utgångsdatum || row.expiresAt)
            ? { expiresAt: String(row.Utgångsdatum || row.expiresAt) }
            : {})
        } as EANode);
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
