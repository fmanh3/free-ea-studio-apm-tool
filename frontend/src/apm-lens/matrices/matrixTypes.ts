export type MatrixPresetId =
  | "app_x_capability"
  | "app_x_information"
  | "app_x_component"
  | "team_x_app"
  | "app_x_vendor"
  | "process_x_capability"
  | "process_x_information"
  | "process_x_app";

export type MatrixBadgeTone = "emerald" | "sky" | "amber" | "rose" | "purple" | "slate";

export interface MatrixCell {
  rowId: string;
  colId: string;
  value: string;
  badgeTone: MatrixBadgeTone;
  detail?: string;
  isInherited?: boolean;
  isConflict?: boolean;
}

export interface MatrixAxisItem {
  id: string;
  name: string;
  type: string;
  subtitle?: string;
  hasGap: boolean;
  anomalyWarning?: string;
}

export interface MatrixAnomaly {
  severity: "critical" | "warning";
  title: string;
  description: string;
  targetId: string;
}

export interface CrossMatrixResult {
  preset: MatrixPresetId | "custom";
  title: string;
  rowType: string;
  colType: string;
  transposed: boolean;
  gapsFirst: boolean;
  rows: MatrixAxisItem[];
  cols: MatrixAxisItem[];
  cells: MatrixCell[];
  unlinkedRows?: MatrixAxisItem[];
  unlinkedCols?: MatrixAxisItem[];
  raderUtanKoppling: MatrixAxisItem[];
  kolumnerUtanKoppling: MatrixAxisItem[];
  anomalies: MatrixAnomaly[];
}

export const PRESET_OPTIONS: Array<{
  id: MatrixPresetId;
  shortLabel: string;
  description: string;
}> = [
  {
    id: "app_x_capability",
    shortLabel: "Applikation × Förmåga",
    description: "Direkt & uppåthärledd realisering (L3 → L2 → L1) samt förmågeluckor"
  },
  {
    id: "app_x_information",
    shortLabel: "Applikation × Information",
    description: "S/L/Ä-åtkomst (Skapar/Läser/Ändrar) & automatisk Master/SoR-konfliktdetektering"
  },
  {
    id: "app_x_component",
    shortLabel: "Applikation × Komponent",
    description: "EOL-värmekarta, styrande komponentversioner & TIME-avvikelser"
  },
  {
    id: "team_x_app",
    shortLabel: "Team × Applikation",
    description: "Multi-team ansvarsroller (Ägare, Utv, Drift, Säk, Integ, Support)"
  },
  {
    id: "app_x_vendor",
    shortLabel: "Applikation × Leverantör",
    description: "Produktlicenser, motparter & externa integrationsflöden"
  },
  {
    id: "process_x_capability",
    shortLabel: "Process × Förmåga",
    description: "Värdeflöden (ej BPMN) som stödjer förmågor inkl. uppåthärledning (SUPPORTS_CAPABILITY)"
  },
  {
    id: "process_x_information",
    shortLabel: "Process × Information",
    description: "Vilken information & GDPR-klassning varje affärsprocess använder (USES_INFORMATION)"
  },
  {
    id: "process_x_app",
    shortLabel: "Process × Applikation",
    description: "Tekniskt stöd för affärsprocesser direkt eller via tjänster (SUPPORTED_BY_TECH)"
  }
];

export const VALID_PRESETS = new Set<string>(PRESET_OPTIONS.map(p => p.id));

export const TYPE_LABELS_SV: Record<string, string> = {
  Applikation: "Applikation",
  Formaga: "Förmåga",
  Process: "Process",
  Information: "Information",
  Komponent: "Komponent",
  Team: "Team",
  Leverantor: "Leverantör / Motpart",
  Produktomrade: "Produktområde"
};

export function readInitialQueryState(): {
  preset: MatrixPresetId;
  transpose: boolean;
  gapsFirst: boolean;
  domainId: string;
} {
  if (typeof window === "undefined") {
    return {
      preset: "app_x_capability",
      transpose: false,
      gapsFirst: true,
      domainId: "ALL"
    };
  }
  const params = new URLSearchParams(window.location.search);
  const rawPreset = params.get("matrixPreset") || "";
  const preset: MatrixPresetId = VALID_PRESETS.has(rawPreset)
    ? (rawPreset as MatrixPresetId)
    : "app_x_capability";
  const transpose = params.get("matrixTranspose") === "true";
  const rawGaps = params.get("matrixGapsFirst");
  const gapsFirst = rawGaps !== null ? rawGaps !== "false" : true;
  const domainId = params.get("matrixDomain") || "ALL";

  return { preset, transpose, gapsFirst, domainId };
}

export function getBadgeClasses(tone: MatrixBadgeTone, isConflict?: boolean, isInherited?: boolean): string {
  if (isConflict || tone === "rose") {
    return "bg-rose-950/90 text-rose-200 border-rose-500/70";
  }
  if (tone === "purple") {
    return "bg-purple-950/90 text-purple-200 border-purple-500/70";
  }
  if (tone === "emerald") {
    return "bg-emerald-950/80 text-emerald-300 border-emerald-500/60";
  }
  if (tone === "amber") {
    return "bg-amber-950/80 text-amber-300 border-amber-500/60";
  }
  if (tone === "sky") {
    return isInherited
      ? "bg-sky-950/60 text-sky-300 border-sky-500/40 border-dashed"
      : "bg-sky-950/80 text-sky-300 border-sky-500/60";
  }
  return "bg-slate-900 text-slate-300 border-slate-700";
}
