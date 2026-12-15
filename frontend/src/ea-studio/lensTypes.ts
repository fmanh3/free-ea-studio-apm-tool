export type LensId =
  | "standard"
  | "time"
  | "lifecycle"
  | "tempo"
  | "seal"
  | "dataclass"
  | "deviation"
  | "domain"
  | "initiative";

export interface LensBucket {
  key: string;
  label: string;
  bg: string;
  border: string;
  text: string;
  count: number;
}

export interface NodeLensStyle {
  nodeId: string;
  bucketKey: string;
  bucketLabel: string;
  bg: string;
  border: string;
  text: string;
  isDerived: boolean;
  detail?: string;
}

export interface LensEvaluationResult {
  lensId: LensId;
  lensName: string;
  scaleType: "ordered" | "categorical" | "none";
  parameterId?: string;
  optionId?: string;
  isDerivedLens: boolean;
  buckets: LensBucket[];
  nodeStyles: Record<string, NodeLensStyle>;
  availableInitiatives: Array<{
    id: string;
    name: string;
    options: Array<{ id: string; name: string }>;
  }>;
}

export const LENS_OPTIONS: Array<{ id: LensId; label: string }> = [
  { id: "standard", label: "🎨 Standard (ArchiMate)" },
  { id: "time", label: "⏱️ TIME-portföljlins" },
  { id: "lifecycle", label: "⚠️ Teknisk livscykellins (EOL • Härledd)" },
  { id: "tempo", label: "⚡ Skjuvnings- & Tempolins (τ)" },
  { id: "seal", label: "🛡️ Kvalitetssigill-lins" },
  { id: "dataclass", label: "🔐 Dataklassningslins (K-R-T • Härledd)" },
  { id: "deviation", label: "🔍 Avvikelselins (Canvas vs APM)" },
  { id: "domain", label: "🏢 Produktområdeslins (Domängränser)" },
  { id: "initiative", label: "🎯 Initiativlins (Parametriserad)" }
];
