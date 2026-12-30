import {
  ARCHITECTURE_STATES,
  CAPABILITY_CATEGORIES,
  CAPABILITY_PERSPECTIVES,
  CRITICALITY_LEVELS,
  TIME_ACTIONS,
  type ArchitectureState,
  type CapabilityCategory,
  type CapabilityPerspective,
  type CriticalityLevel,
  type EANode,
  type TimeAction
} from "../apmCoreTypes";
import type {
  CalculatedObjectLifecycleDto,
  CapabilityCoverageStatusDto,
  CapabilityMapNodeDto,
  CapabilityMapReportDto,
  CapabilityRealiserDetailDto,
  CapabilityTeamLinkDto,
  CapabilityTimeDistributionDto,
  CapabilityUnmappedFindingDto,
  TechnicalLifecycleRiskLevelDto
} from "../sharedDtoTypes";

export { ARCHITECTURE_STATES, CAPABILITY_CATEGORIES, CAPABILITY_PERSPECTIVES, CRITICALITY_LEVELS, TIME_ACTIONS };
export type {
  ArchitectureState,
  CalculatedObjectLifecycleDto,
  CapabilityCategory,
  CapabilityCoverageStatusDto,
  CapabilityMapNodeDto,
  CapabilityMapReportDto,
  CapabilityPerspective,
  CapabilityRealiserDetailDto,
  CapabilityTeamLinkDto,
  CapabilityTimeDistributionDto,
  CapabilityUnmappedFindingDto,
  CriticalityLevel,
  EANode,
  TechnicalLifecycleRiskLevelDto,
  TimeAction
};

export interface CapabilityCoverageMeta {
  label: string;
  shortDesc: string;
  badgeClass: string;
  borderClass: string;
}

export const COVERAGE_STATUS_META: Record<CapabilityCoverageStatusDto, CapabilityCoverageMeta> = {
  covered: {
    label: "Täckt",
    shortDesc: "Minst 1 hållbart realiserande objekt (Invest eller Tolerate)",
    badgeClass: "bg-emerald-950/60 text-emerald-300 border-emerald-700/60",
    borderClass: "border-emerald-800/50"
  },
  phase_out_risk: {
    label: "Utfasningsrisk",
    shortDesc: "Endast objekt i Migrate/Eliminate utan Target-efterträdare",
    badgeClass: "bg-amber-950/60 text-amber-300 border-amber-700/60",
    borderClass: "border-amber-700/50"
  },
  uncovered: {
    label: "Saknar täckning",
    shortDesc: "0 realiserande objekt (vit fläck)",
    badgeClass: "bg-rose-950/60 text-rose-300 border-rose-700/60",
    borderClass: "border-rose-700/50"
  }
};

export const STRATEGIC_TYPE_OPTIONS = [
  { value: "Differentiating", label: "Differentierande (Konkurrensfördel)" },
  { value: "Core_Operational", label: "Operativ kärna" },
  { value: "Commodity", label: "Standardvara (Commodity)" }
] as const;

export const CAPABILITY_PERSPECTIVE_OPTIONS: ReadonlyArray<{
  value: CapabilityPerspective;
  shortLabel: string;
  label: string;
}> = [
  { value: "Business", shortLabel: "VF", label: "Verksamhetsförmåga (VF)" },
  { value: "Platform", shortLabel: "ITP", label: "IT-plattformsförmåga (ITP)" }
];

export const CAPABILITY_CATEGORY_OPTIONS: ReadonlyArray<{
  value: CapabilityCategory;
  label: string;
}> = [
  { value: "Core", label: "Kärnförmåga (Core)" },
  { value: "Supporting", label: "Stödfunktion (Supporting)" },
  { value: "Management", label: "Styrning (Management)" }
];

export interface TimeSegmentMeta {
  key: TimeAction;
  label: string;
  barClass: string;
  badgeClass: string;
}

export const TIME_SEGMENT_META: readonly TimeSegmentMeta[] = [
  {
    key: "Invest",
    label: "Invest",
    barClass: "bg-emerald-500",
    badgeClass: "bg-emerald-950/60 text-emerald-300 border-emerald-700/50"
  },
  {
    key: "Tolerate",
    label: "Tolerate",
    barClass: "bg-sky-500",
    badgeClass: "bg-sky-950/60 text-sky-300 border-sky-700/50"
  },
  {
    key: "Migrate",
    label: "Migrate",
    barClass: "bg-amber-500",
    badgeClass: "bg-amber-950/60 text-amber-300 border-amber-700/50"
  },
  {
    key: "Eliminate",
    label: "Eliminate",
    barClass: "bg-rose-500",
    badgeClass: "bg-rose-950/60 text-rose-300 border-rose-700/50"
  }
];

export interface CapabilityEditorDraft {
  name: string;
  description: string;
  code: string;
  perspective: CapabilityPerspective;
  capabilityCategory: CapabilityCategory | "";
  isDraft: boolean;
  parentId: string;
  domainId: string;
  strategicType: string;
  criticality: CriticalityLevel;
  downtimeImpactPerHourSek: string;
  impactNote: string;
  maturityNow: string;
  maturityTarget: string;
  maturityNote: string;
  businessOwnerPersonId: string;
  ownerTeamId: string;
}

export function getLifecycleRiskBadgeClasses(risk: TechnicalLifecycleRiskLevelDto): string {
  if (risk === "Utgången (EOL)") return "bg-rose-950/90 text-rose-300 border-rose-500/70";
  if (risk === "Inom 6 mån") return "bg-amber-950/90 text-amber-300 border-amber-500/70";
  if (risk === "Okänd") return "bg-amber-950/70 text-amber-200 border-amber-500/50 border-dashed";
  if (risk === "Inom 12 mån") return "bg-sky-950/80 text-sky-300 border-sky-500/60";
  if (risk === "Inom 24 mån") return "bg-purple-950/70 text-purple-300 border-purple-500/50";
  if (risk === "Aktivt stöd") return "bg-emerald-950/80 text-emerald-300 border-emerald-500/60";
  return "bg-slate-900 text-slate-400 border-slate-700";
}

export function collectSubtreeCapabilityIds(root: CapabilityMapNodeDto): Set<string> {
  const ids = new Set<string>([root.id]);
  const queue: CapabilityMapNodeDto[] = [root];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    for (const child of curr.children) {
      if (!ids.has(child.id)) {
        ids.add(child.id);
        queue.push(child);
      }
    }
  }
  return ids;
}

export function computeCapabilitySubtreeHeight(root: CapabilityMapNodeDto): number {
  if (!root.children || root.children.length === 0) return 1;
  let maxChild = 0;
  for (const child of root.children) {
    maxChild = Math.max(maxChild, computeCapabilitySubtreeHeight(child));
  }
  return 1 + maxChild;
}

export function getEligibleParentCapabilities(
  allFlat: readonly CapabilityMapNodeDto[],
  editingNode: CapabilityMapNodeDto | null
): CapabilityMapNodeDto[] {
  const excludedIds = editingNode ? collectSubtreeCapabilityIds(editingNode) : new Set<string>();
  return allFlat.filter(candidate => !excludedIds.has(candidate.id));
}
