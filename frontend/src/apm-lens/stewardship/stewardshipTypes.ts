import type { StewardshipDispensationDto } from "../sharedDtoTypes";

export type QualitySealStatus = "Bekräftad" | "Behöver kontroll" | "Ej bekräftad";

export interface NodeQualitySeal {
  nodeId: string;
  nodeName: string;
  nodeType: string;
  ownerTeamId?: string;
  ownerTeamName?: string;
  status: QualitySealStatus;
  reason: string;
  confirmedAt?: string;
  confirmedBy?: string;
  daysSinceConfirmed?: number;
  lifecycleRisk?: string;
}

export interface TeamFreshnessCard {
  teamId: string;
  teamName: string;
  total: number;
  confirmed: number;
  needsReview: number;
  unconfirmed: number;
  freshnessPct: number;
}

export interface StewardshipSummaryData {
  totalTracked: number;
  confirmedCount: number;
  needsReviewCount: number;
  unconfirmedCount: number;
  orphanObjects: Array<{ id: string; name: string; type: string }>;
  byTeam: TeamFreshnessCard[];
  worklist: NodeQualitySeal[];
  dispensations?: StewardshipDispensationDto[];
  expiringOrExpiredDispensationsCount?: number;
}

export interface EnrichedIntegrationFlow {
  id: string;
  name: string;
  sourceId: string;
  sourceName: string;
  sourceType: string;
  targetId: string;
  targetName: string;
  targetType: string;
  protocol: string;
  pattern: string;
  initiation: string;
  implementedIn: string;
  clientScriptWarning: boolean;
  viaComponents: Array<{ order: number; id: string; name: string; componentType: string }>;
  transportedInformation: Array<{
    id: string;
    name: string;
    gdpr: boolean;
    article9Sensitive: boolean;
    confidentiality: string;
  }>;
  isExternalCounterpart: boolean;
  counterpartOrgType?: string;
  sendsPersonalDataExternal: boolean;
  sendsArticle9External: boolean;
  dpaMissingWarning: boolean;
  coupling: number;
}

export interface IntegrationAnalysisData {
  flows: EnrichedIntegrationFlow[];
  externalPersonalDataFlows: EnrichedIntegrationFlow[];
  clientScriptFlows: EnrichedIntegrationFlow[];
  externalByOrgType: Record<string, EnrichedIntegrationFlow[]>;
}

export interface DiscoveryResponseResult {
  ingested: boolean;
  skippedBy1To1Rule: boolean;
  message?: string;
  integration?: { id: string; name: string };
  matchedSourceId?: string;
  matchedTargetId?: string;
  matchedViaComponentIds?: string[];
}

export interface StewardshipLeverageItem {
  objectType: string;
  fieldName: string;
  coveragePct: number;
  unlockedQuestionsCount: number;
}

export interface HorizonAlertTarget {
  id: string;
  name: string;
  type: string;
}

export interface HorizonAlertApplication {
  id: string;
  name: string;
}

export interface HorizonAlert {
  id: string;
  status: string;
  severity: string;
  category: string;
  publishedAt: string;
  sourceName: string;
  acknowledgedBy?: string;
  title: string;
  summary: string;
  matchedTargets?: HorizonAlertTarget[];
  affectedApplications?: HorizonAlertApplication[];
  totalDowntimeExposureSekPerHour: number;
}

export interface HorizonReport {
  alerts?: HorizonAlert[];
}

export interface HorizonScanRequestBody {
  applyGovernanceEffects: boolean;
  customSignals?: Array<{
    title: string;
    category: string;
    severity: string;
    sourceName: string;
    targetKeywords: string[];
    summary: string;
    recommendedAction: string;
  }>;
}

export interface SaasIam001Evidence {
  varde?: string;
  kallklass?: string;
  ursprung?: string;
}

export interface EntraOverviewRow {
  objectId: string;
  objectName: string;
  objectType: string;
  entraAppIds: string[];
  accessOwnerTeamName?: string;
  ssoStatus: string;
  saasIam001Evidence?: SaasIam001Evidence;
  credentialExpiryDate?: string;
  credentialExpiringSoon?: boolean;
  daysToCredentialExpiry?: number;
}

export interface EntraOverviewData {
  sampleDump?: unknown[];
  verifiedCount?: number;
  registeredNoSsoCount?: number;
  unlinkedCount?: number;
  expiringCredentialsCount?: number;
  rows?: EntraOverviewRow[];
}

export interface EntraIngestMatchedItem {
  appId: string;
  displayName: string;
  matchedObjectName: string;
  matchMethod: string;
  saasIam001Evidence?: SaasIam001Evidence;
}

export interface EntraIngestResult {
  dryRun: boolean;
  matchedCount: number;
  unmatchedProposalsCount: number;
  matched?: EntraIngestMatchedItem[];
}

export function getCurrentUserName(fallback: string): string {
  try {
    const raw = localStorage.getItem("labb_user");
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.name) return String(parsed.name);
    }
  } catch (err) {
    console.warn("[MyStewardshipView] Kunde inte läsa sparad användarprofil från localStorage:", err);
  }
  return fallback;
}

export function getSealBadgeClasses(status: QualitySealStatus): string {
  if (status === "Bekräftad") {
    return "bg-emerald-950/90 text-emerald-300 border-emerald-500/70";
  }
  if (status === "Behöver kontroll") {
    return "bg-rose-950/90 text-rose-300 border-rose-500/70";
  }
  return "bg-amber-950/80 text-amber-300 border-amber-500/60";
}

export function formatOrgTypeLabel(rawKey: string): string {
  if (rawKey === "Leverantor") return "Leverantör";
  if (rawKey === "Myndighet") return "Myndighet";
  if (rawKey === "Partner") return "Partner";
  return rawKey;
}
