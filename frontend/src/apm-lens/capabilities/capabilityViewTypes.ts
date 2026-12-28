import {
  ARCHITECTURE_STATES,
  CRITICALITY_LEVELS,
  TIME_ACTIONS,
  type ArchitectureState,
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
  CapabilityTimeDistributionDto
} from "../sharedDtoTypes";

export { ARCHITECTURE_STATES, CRITICALITY_LEVELS, TIME_ACTIONS };
export type {
  ArchitectureState,
  CalculatedObjectLifecycleDto,
  CapabilityCoverageStatusDto,
  CapabilityMapNodeDto,
  CapabilityMapReportDto,
  CapabilityRealiserDetailDto,
  CapabilityTeamLinkDto,
  CapabilityTimeDistributionDto,
  CriticalityLevel,
  EANode,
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
  parentId: string;
  domainId: string;
  strategicType: string;
  criticality: CriticalityLevel;
  downtimeImpactPerHourSek: string;
  maturityNow: string;
  maturityTarget: string;
  businessOwnerPersonId: string;
  ownerTeamId: string;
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
  const subtreeHeight = editingNode ? computeCapabilitySubtreeHeight(editingNode) : 1;

  return allFlat.filter(candidate => {
    if (excludedIds.has(candidate.id)) return false;
    return candidate.level + subtreeHeight <= 3;
  });
}
