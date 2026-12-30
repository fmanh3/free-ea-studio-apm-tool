export type TechnicalLifecycleRiskLevel =
  | "Utgången (EOL)"
  | "Inom 6 mån"
  | "Okänd"
  | "Inom 12 mån"
  | "Inom 24 mån"
  | "Aktivt stöd"
  | "Ej spårad";

export type LifecycleTargetObjectType = "Applikation" | "Service";

export interface ComponentVersionRecord {
  id: string;
  componentId: string;
  componentName: string;
  eolProductSlug: string;
  versionCycle: string;
  fullVersion: string;
  releaseDate?: string;
  eolDate?: string;
  extendedSupportDate?: string;
  lts?: boolean;
  source: "endoflife.date" | "manual";
  lastSyncedAt: string;
}

export interface AppComponentVersionBinding {
  id: string;
  appId?: string;
  objectId?: string;
  objectType?: LifecycleTargetObjectType;
  componentId: string;
  versionId?: string;
  notes?: string;
}

export interface AppLifecycleComponentDetail {
  componentId: string;
  componentName: string;
  versionId?: string;
  versionLabel: string;
  eolDate?: string;
  daysToEol?: number;
  riskLevel: TechnicalLifecycleRiskLevel;
}

export interface AppLifecycleEvaluation {
  objectId?: string;
  objectName?: string;
  objectType?: LifecycleTargetObjectType;
  appId: string;
  appName: string;
  timeAction: string;
  criticality: string;
  riskLevel: TechnicalLifecycleRiskLevel;
  riskRank: number;
  governingComponent?: string;
  governingVersion?: string;
  governingEolDate?: string;
  timeMismatchWarning: boolean;
  details: AppLifecycleComponentDetail[];
}

export interface ExpiringVersionEntry {
  versionId: string;
  componentName: string;
  fullVersion: string;
  eolDate: string;
  affectedApps: Array<{ id: string; name: string; action: string; type?: LifecycleTargetObjectType }>;
}

export interface LifecycleQuarterBucket {
  key: string;
  startDate: string;
  endDate: string;
  expiringVersions: ExpiringVersionEntry[];
}

export interface UnknownVersionGap {
  objectId?: string;
  objectName?: string;
  objectType?: LifecycleTargetObjectType;
  appId: string;
  appName: string;
  componentId: string;
  componentName: string;
}

export interface LifecycleHorizonReport {
  generatedAt: string;
  appEvaluations: AppLifecycleEvaluation[];
  alreadyExpired: ExpiringVersionEntry[];
  quarters: LifecycleQuarterBucket[];
  unknownVersionGaps: UnknownVersionGap[];
  timeToReview: AppLifecycleEvaluation[];
  versions: ComponentVersionRecord[];
  bindings: AppComponentVersionBinding[];
}

export interface SyncStatusFeedback {
  updatedCount: number;
  mode: "live_api" | "offline_catalog";
  syncedSlugs: string[];
}

export interface KnownComponentOption {
  id: string;
  name: string;
  slug: string;
}

export function resolveLifecycleObject(item: {
  objectId?: string;
  appId?: string;
  objectName?: string;
  appName?: string;
  objectType?: LifecycleTargetObjectType;
}): { id: string; name: string; type: LifecycleTargetObjectType } {
  return {
    id: item.objectId || item.appId || "",
    name: item.objectName || item.appName || item.objectId || item.appId || "Okänt objekt",
    type: item.objectType === "Service" ? "Service" : "Applikation"
  };
}

export function getTimeBadgeClasses(action: string): string {
  if (action === "Invest") return "bg-emerald-950/90 text-emerald-300 border-emerald-500/60";
  if (action === "Tolerate") return "bg-sky-950/90 text-sky-300 border-sky-500/60";
  if (action === "Migrate") return "bg-purple-950/90 text-purple-300 border-purple-500/60";
  if (action === "Eliminate") return "bg-rose-950/90 text-rose-300 border-rose-500/60";
  return "bg-slate-900 text-slate-300 border-slate-700";
}

export function getRiskBadgeClasses(risk: TechnicalLifecycleRiskLevel): string {
  if (risk === "Utgången (EOL)") return "bg-rose-950/90 text-rose-300 border-rose-500/70";
  if (risk === "Inom 6 mån") return "bg-amber-950/90 text-amber-300 border-amber-500/70";
  if (risk === "Okänd") return "bg-amber-950/70 text-amber-200 border-amber-500/60 border-dashed";
  if (risk === "Inom 12 mån") return "bg-sky-950/80 text-sky-300 border-sky-500/60";
  if (risk === "Inom 24 mån") return "bg-purple-950/70 text-purple-300 border-purple-500/50";
  if (risk === "Aktivt stöd") return "bg-emerald-950/80 text-emerald-300 border-emerald-500/60";
  return "bg-slate-900 text-slate-400 border-slate-700";
}

export function classifyVersionEolLabel(eolDate?: string): TechnicalLifecycleRiskLevel {
  if (!eolDate) return "Okänd";
  const parsed = new Date(eolDate);
  if (Number.isNaN(parsed.getTime())) return "Okänd";
  const diffDays = Math.round((parsed.getTime() - Date.now()) / (1000 * 3600 * 24));
  if (diffDays < 0) return "Utgången (EOL)";
  if (diffDays <= 183) return "Inom 6 mån";
  if (diffDays <= 365) return "Inom 12 mån";
  if (diffDays <= 730) return "Inom 24 mån";
  return "Aktivt stöd";
}
