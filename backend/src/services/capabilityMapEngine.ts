import crypto from "crypto";
import {
  ARCHITECTURE_STATES,
  TIME_ACTIONS,
  isLifecycleEANode,
  isTeamOwnedEANode,
  isTechnicalEANode,
  validateEANodePayload,
  type ArchitectureState,
  type CalculatedObjectLifecycleDto,
  type CapabilityCategory,
  type CapabilityCoverageStatusDto,
  type CapabilityMapNodeDto,
  type CapabilityMapReportDto,
  type CapabilityPerspective,
  type CapabilityRealiserDetailDto,
  type CapabilityTeamLinkDto,
  type CapabilityTimeDistributionDto,
  type CapabilityUnmappedFindingDto,
  type EAEdge,
  type EANode,
  type EANodeByType,
  type TechnicalLifecycleRiskLevelDto,
  type TimeAction
} from "../types/coreTypes";
import { HttpDomainError, bindTransactionAsDatabase, type SqlDatabase, type SqlExecutor } from "../db/database";
import { createGraphRepo, type UnmappedCapabilityFindingRecord } from "../db/repos/graphRepo";
import { createPortfolioRepo, type PortfolioReplacementCandidateRecord } from "../db/repos/portfolioRepo";
import {
  buildCapabilityHierarchyMaps,
  computeDynamicCapabilityLevels,
  isCapabilityRealisingObjectType,
  type CapabilityRealisingObjectType
} from "./capabilityRealisation";
import { deriveImpactLage, listInitiativesRecordsInDb, type InitiativeRecord } from "./initiativesEngine";
import {
  classifyEolDateRisk,
  evaluateAllAppsLifecycle,
  type AppComponentVersionBinding,
  type AppLifecycleEvaluation,
  type ComponentVersionRecord
} from "./lifecycleEngine";
import { applySealGuardOnNodeUpdate } from "./sealEngine";
import { SEAM_BUDGET_S_MAX, calculatePolymorphicSeams } from "./seamsEngine";

const OPEN_REPLACEMENT_EXCLUDED = new Set(["Avfärdad", "Avbruten", "Genomförd", "Avvecklad"]);
const TIME_ACTION_SET: ReadonlySet<string> = new Set(TIME_ACTIONS);
const ARCH_STATE_SET: ReadonlySet<string> = new Set(ARCHITECTURE_STATES);
const TEAM_CAPABILITY_RELATIONS = new Set(["OWNED_BY", "SUPPORTED_BY", "SUPPORTS"]);
const COMPONENT_DEP_EDGES = new Set(["DEPENDS_ON", "COMPOSED_OF", "RUNS_ON_VERSION"]);

export interface CapabilityLifecycleCalculationInput {
  node: EANode;
  allNodes: readonly EANode[];
  allEdges: readonly EAEdge[];
  initiatives: readonly InitiativeRecord[];
  replacementCandidates: readonly PortfolioReplacementCandidateRecord[];
  appLifecycleById?: ReadonlyMap<string, AppLifecycleEvaluation>;
  maxShearByNodeId?: ReadonlyMap<string, number>;
  compById?: ReadonlyMap<string, EANodeByType<"Komponent">>;
  capById?: ReadonlyMap<string, EANodeByType<"Formaga">>;
  refDate?: Date;
}

export interface CapabilityMapFilterParams {
  domainId?: string;
  level?: number;
  perspective?: CapabilityPerspective;
  capabilityCategory?: CapabilityCategory;
  isDraft?: boolean;
  coverageStatus?: CapabilityCoverageStatusDto;
  strategicType?: string;
  q?: string;
  onlyOverridden?: boolean;
}

export interface CapabilityMutationInput {
  id?: string;
  name?: string;
  description?: string;
  code?: string | null;
  perspective?: CapabilityPerspective;
  capabilityCategory?: CapabilityCategory | null;
  level?: number;
  parentId?: string | null;
  domainId?: string | null;
  strategicType?: string;
  criticality?: EANodeByType<"Formaga">["criticality"];
  downtimeImpactPerHourSek?: number;
  impactNote?: string;
  maturityNow?: number;
  maturityTarget?: number;
  maturityNote?: string | null;
  isDraft?: boolean | null;
  businessOwnerPersonId?: string | null;
  ownerTeamId?: string | null;
  supportedByTeamId?: string | null;
}

export interface UnmappedFindingMutationInput {
  id?: string;
  unmappedSourceName: string;
  note?: string | null;
}

export interface CapabilityLinkInput {
  objectId: string;
  relationType: "REALISES" | "OWNED_BY" | "SUPPORTED_BY" | "SUPPORTS";
}

export interface ObjectLifecycleOverrideInput {
  portfolioAction?: TimeAction | null;
  architectureState?: ArchitectureState | null;
  overrideReason?: string;
  resetToCalculated?: boolean;
}

function buildMaxShearMap(nodes: readonly EANode[], edges: readonly EAEdge[]): Map<string, number> {
  const maxShear = new Map<string, number>();
  for (const seam of calculatePolymorphicSeams([...nodes], [...edges])) {
    const prevSrc = maxShear.get(seam.sourceId) ?? 0;
    if (seam.shear > prevSrc) maxShear.set(seam.sourceId, seam.shear);
    const prevTgt = maxShear.get(seam.targetId) ?? 0;
    if (seam.shear > prevTgt) maxShear.set(seam.targetId, seam.shear);
  }
  return maxShear;
}

function resolveP1ChangeDecision(
  node: EANode,
  initiatives: readonly InitiativeRecord[]
): { action: TimeAction; state: ArchitectureState; reason: string } | null {
  const reasonsDecom: string[] = [];
  const reasonsChange: string[] = [];
  const reasonsIntroduce: string[] = [];

  if (
    node.type === "Applikation" &&
    typeof node.decommissionTargetYear === "string" &&
    node.decommissionTargetYear.trim().length > 0
  ) {
    reasonsDecom.push(`P1 (Avvecklingsår): Målsatt avveckling ${node.decommissionTargetYear.trim()}.`);
  }

  for (const init of initiatives) {
    if (init.status === "Genomförd" || init.status === "Avbruten") continue;
    for (const impact of init.impacts) {
      if (deriveImpactLage(impact, init.selectedOptionId) === "Bortvald") continue;
      if (impact.replacesObjectId === node.id) {
        reasonsDecom.push(`P1 (Zon 4): Ersätts av ${impact.objectName} i initiativ '${init.name}'.`);
      }
      if (
        (impact.hasMastershipChange || impact.changeCategories?.includes("Masterskap")) &&
        impact.informationId === node.id
      ) {
        reasonsChange.push(
          `P1 (Zon 4 Masterskap): Planerat masterskapsbyte kring '${impact.objectName}' (${impact.changeType}) i initiativ '${init.name}'.`
        );
      }
      if (impact.objectId !== node.id || impact.changeType === "Ej påverkad") continue;
      if (impact.changeType === "Avvecklas") {
        reasonsDecom.push(`P1 (Zon 4): Utpekad för avveckling i initiativ '${init.name}'.`);
      } else if (impact.changeType === "Förändras") {
        const masterNote =
          impact.hasMastershipChange && impact.informationId
            ? ` inkl. masterskapsbyte (${impact.informationId})`
            : "";
        reasonsChange.push(`P1 (Zon 4): Förändras i initiativ '${init.name}'${masterNote}.`);
      } else if (impact.changeType === "Införs" || impact.changeType === "Tar över") {
        reasonsIntroduce.push(`P1 (Zon 4): ${impact.changeType} via initiativ '${init.name}'.`);
      }
    }
  }

  if (reasonsDecom.length > 0) {
    return { action: "Eliminate", state: "Transition", reason: reasonsDecom[0] };
  }
  if (reasonsChange.length > 0) {
    const highDebt = isTechnicalEANode(node) && (node.techDebt === "High" || node.techDebt === "Critical");
    return {
      action: highDebt ? "Migrate" : "Invest",
      state: "Transition",
      reason: highDebt
        ? `${reasonsChange[0]} Hög teknisk skuld motiverar migrering.`
        : reasonsChange[0]
    };
  }
  if (reasonsIntroduce.length > 0) {
    return { action: "Invest", state: "Target", reason: reasonsIntroduce[0] };
  }
  return null;
}

function resolveP2RiskDecision(
  node: EANode,
  allEdges: readonly EAEdge[],
  replacementCandidates: readonly PortfolioReplacementCandidateRecord[],
  appLifecycleById: ReadonlyMap<string, AppLifecycleEvaluation>,
  compById: ReadonlyMap<string, EANodeByType<"Komponent">>,
  refDate: Date
): { action: TimeAction; state: ArchitectureState; reason: string } | null {
  const openRep = replacementCandidates.find(
    c =>
      (c.targetId === node.id || (!c.targetId && c.id === node.id)) &&
      !OPEN_REPLACEMENT_EXCLUDED.has(String(c.status || ""))
  );
  if (openRep) {
    const hasSuccessor = Boolean(openRep.replacementSystemId || openRep.replacementSystemName);
    return {
      action: hasSuccessor ? "Eliminate" : "Migrate",
      state: "Transition",
      reason: hasSuccessor
        ? `P2 (Ersättningskandidat): Ersätts mot ${openRep.replacementSystemName || openRep.replacementSystemId} (${openRep.status || "Analyseras"}).`
        : `P2 (Ersättningskandidat): Öppen ersättningsanalys (${openRep.status || "Analyseras"}).`
    };
  }

  const holdComps: EANode[] = [];
  if (node.type === "Komponent") {
    if (node.techRadarStatus === "Hold") holdComps.push(node);
    const eol = classifyEolDateRisk(node.endOfLifeDate, refDate);
    if (eol.riskLevel === "Utgången (EOL)" || node.techRadarStatus === "Hold") {
      return {
        action: "Eliminate",
        state: "Transition",
        reason: `P2 (Komponentrisk): ${node.techRadarStatus === "Hold" ? "Teknikradar Hold" : "Passerad EOL"} (${node.endOfLifeDate || "okänt datum"}).`
      };
    }
    if (eol.riskLevel === "Inom 6 mån") {
      return {
        action: "Migrate",
        state: "Transition",
        reason: `P2 (Komponentrisk): Support löper ut inom 6 månader (${node.endOfLifeDate}).`
      };
    }
  } else {
    for (const edge of allEdges) {
      if (COMPONENT_DEP_EDGES.has(edge.type) && edge.sourceId === node.id) {
        const comp = compById.get(edge.targetId);
        if (comp?.techRadarStatus === "Hold") holdComps.push(comp);
      }
    }
  }

  const directEval = appLifecycleById.get(node.id);
  const appEval =
    node.type === "Applikation"
      ? directEval
      : node.type === "Service"
      ? directEval && directEval.details.length > 0
        ? directEval
        : node.owningApplicationId || node.exposedByAppId
        ? appLifecycleById.get(node.owningApplicationId || node.exposedByAppId!) ?? directEval
        : directEval
      : undefined;
  const criticalDebt = isTechnicalEANode(node) && node.techDebt === "Critical";

  if (holdComps.length > 0) {
    return {
      action: criticalDebt ? "Eliminate" : "Migrate",
      state: "Transition",
      reason: `P2 (Hold-komponent): Beroende till komponent '${holdComps[0].name}' med Teknikradar Hold.`
    };
  }

  if (appEval && (appEval.riskLevel === "Utgången (EOL)" || appEval.riskLevel === "Inom 6 mån")) {
    const passed = appEval.riskLevel === "Utgången (EOL)";
    return {
      action: passed && criticalDebt ? "Eliminate" : "Migrate",
      state: "Transition",
      reason: `P2 (EOL-risk): ${appEval.riskLevel} via ${appEval.governingComponent || "komponent"} (${appEval.governingVersion || "okänd version"}).`
    };
  }

  if (appEval && appEval.riskLevel === "Okänd") {
    return {
      action: "Migrate",
      state: "Transition",
      reason: `P2 (Okänd versionsrisk): Körd version saknas för livscykelspårad komponent '${appEval.governingComponent || "komponent"}' — verifiera version.`
    };
  }

  return null;
}

function computeP3StructuralDecision(
  node: EANode,
  allEdges: readonly EAEdge[],
  maxShearByNodeId: ReadonlyMap<string, number>,
  capById: ReadonlyMap<string, EANodeByType<"Formaga">>
): { action: TimeAction; state: ArchitectureState; reason: string } {
  const maxShear = maxShearByNodeId.get(node.id) ?? 0;
  const techDebt = isTechnicalEANode(node) ? node.techDebt : undefined;
  const criticality =
    isTechnicalEANode(node) || node.type === "Formaga" || node.type === "Produkt" ? node.criticality : undefined;
  const highDebt = techDebt === "High" || techDebt === "Critical";
  const highCrit = criticality === "High" || criticality === "Critical";

  if (maxShear > SEAM_BUDGET_S_MAX) {
    return {
      action: "Migrate",
      state: "Transition",
      reason: `P3 (Skjuvsöm): Kritisk skjuvning S=${maxShear.toFixed(2)} > ${SEAM_BUDGET_S_MAX}.`
    };
  }
  if (highDebt && highCrit) {
    return {
      action: "Migrate",
      state: "Transition",
      reason: `P3 (Skuld × Kritikalitet): ${techDebt} teknisk skuld på ${criticality}-kritiskt objekt.`
    };
  }
  if (highDebt) {
    const retiring = criticality === "Low" && isTechnicalEANode(node) && node.lifecycleState === "Sunset";
    return {
      action: retiring ? "Eliminate" : "Migrate",
      state: "Transition",
      reason: `P3 (Teknisk skuld): ${techDebt} teknisk skuld kräver modernisering.`
    };
  }

  const targetState: ArchitectureState =
    (isTechnicalEANode(node) && (node.operationalState === "Inactive" || node.lifecycleState === "Planned")) ||
    (node.type === "Produkt" && node.isCandidate === true)
      ? "Target"
      : "AsIs";

  let differentiatingGapCap: EANodeByType<"Formaga"> | undefined;
  for (const edge of allEdges) {
    if (edge.type !== "REALISES" || edge.sourceId !== node.id) continue;
    const cap = capById.get(edge.targetId);
    if (
      cap?.strategicType === "Differentiating" &&
      typeof cap.maturityTarget === "number" &&
      typeof cap.maturityNow === "number" &&
      cap.maturityTarget > cap.maturityNow
    ) {
      differentiatingGapCap = cap;
      break;
    }
  }

  const lowOrUnsetDebt = techDebt === "Low" || !techDebt;
  if ((lowOrUnsetDebt && highCrit) || differentiatingGapCap) {
    return {
      action: "Invest",
      state: targetState,
      reason: differentiatingGapCap
        ? `P3 (Mognadsgap): Realiserar differentierande förmåga '${differentiatingGapCap.name}' (${differentiatingGapCap.maturityNow} -> ${differentiatingGapCap.maturityTarget}).`
        : `P3 (Kärnobjekt): ${criticality} kritikalitet med låg teknisk skuld.`
    };
  }

  return {
    action: "Tolerate",
    state: targetState,
    reason: "P3 (Stabil bas): Inga akuta förändringsbehov, EOL-risker eller skjuvsömmar."
  };
}

/**
 * Beräknar deterministiskt rekommenderad TIME-åtgärd (portfolioAction) och
 * arkitekturläge (architectureState) enligt P1 -> P2 -> P3 samt överstyrningsstatus.
 */
export function calculateObjectLifecycleFromChangeNeeds(
  input: CapabilityLifecycleCalculationInput
): CalculatedObjectLifecycleDto {
  const refDate = input.refDate ?? new Date();
  const compById =
    input.compById ??
    new Map(
      input.allNodes.filter((n): n is EANodeByType<"Komponent"> => n.type === "Komponent").map(c => [c.id, c])
    );
  const capById =
    input.capById ??
    new Map(input.allNodes.filter((n): n is EANodeByType<"Formaga"> => n.type === "Formaga").map(c => [c.id, c]));
  const maxShearByNodeId = input.maxShearByNodeId ?? buildMaxShearMap(input.allNodes, input.allEdges);
  const appLifecycleById =
    input.appLifecycleById ??
    new Map(evaluateAllAppsLifecycle([...input.allNodes], [...input.allEdges], refDate).map(e => [e.appId, e]));

  const p1 = resolveP1ChangeDecision(input.node, input.initiatives);
  const p2 = p1
    ? null
    : resolveP2RiskDecision(
        input.node,
        input.allEdges,
        input.replacementCandidates,
        appLifecycleById,
        compById,
        refDate
      );
  const resolved = p1 ?? p2 ?? computeP3StructuralDecision(input.node, input.allEdges, maxShearByNodeId, capById);

  const objectType: CapabilityRealisingObjectType = isCapabilityRealisingObjectType(input.node.type)
    ? input.node.type
    : "Applikation";

  const lifecycleNode = isLifecycleEANode(input.node) ? input.node : null;
  const storedAction = lifecycleNode?.portfolioAction ?? null;
  const storedState = lifecycleNode?.architectureState ?? null;
  const isActionOverridden = Boolean(lifecycleNode?.actionManualOverride && storedAction);
  const isStateOverridden = Boolean(lifecycleNode?.stateManualOverride && storedState);
  const effectiveAction: TimeAction = isActionOverridden && storedAction ? storedAction : resolved.action;
  const effectiveState: ArchitectureState = isStateOverridden && storedState ? storedState : resolved.state;

  let technicalLifecycleRisk: TechnicalLifecycleRiskLevelDto | null = null;
  if (input.node.type === "Komponent") {
    technicalLifecycleRisk =
      input.node.trackLifecycle === false
        ? "Ej spårad"
        : input.node.endOfLifeDate
        ? classifyEolDateRisk(input.node.endOfLifeDate, refDate).riskLevel
        : null;
  } else if (input.node.type === "Applikation") {
    technicalLifecycleRisk = appLifecycleById.get(input.node.id)?.riskLevel ?? null;
  } else if (input.node.type === "Service") {
    const directSvcEval = appLifecycleById.get(input.node.id);
    if (directSvcEval && directSvcEval.details.length > 0) {
      technicalLifecycleRisk = directSvcEval.riskLevel;
    } else {
      const parentAppId = input.node.owningApplicationId || input.node.exposedByAppId;
      technicalLifecycleRisk = parentAppId ? appLifecycleById.get(parentAppId)?.riskLevel ?? null : null;
    }
  }

  return {
    objectId: input.node.id,
    objectName: input.node.name,
    objectType,
    calculatedAction: resolved.action,
    calculatedState: resolved.state,
    calculationReasons: [resolved.reason],
    storedAction,
    storedState,
    effectiveAction,
    effectiveState,
    isActionOverridden,
    isStateOverridden,
    isOverridden: isActionOverridden || isStateOverridden,
    overrideReason: lifecycleNode?.lifecycleOverrideReason ?? null,
    overrideBy: lifecycleNode?.lifecycleOverrideBy ?? null,
    overrideAt: lifecycleNode?.lifecycleOverrideAt ?? null,
    technicalLifecycleRisk
  };
}

function buildTimeDistribution(
  items: ReadonlyArray<Pick<CalculatedObjectLifecycleDto, "effectiveAction" | "isOverridden">>
): CapabilityTimeDistributionDto {
  let investCount = 0;
  let tolerateCount = 0;
  let migrateCount = 0;
  let eliminateCount = 0;
  let overriddenCount = 0;

  for (const item of items) {
    if (item.effectiveAction === "Invest") investCount += 1;
    else if (item.effectiveAction === "Tolerate") tolerateCount += 1;
    else if (item.effectiveAction === "Migrate") migrateCount += 1;
    else if (item.effectiveAction === "Eliminate") eliminateCount += 1;
    if (item.isOverridden) overriddenCount += 1;
  }

  const totalCount = items.length;
  const pct = (count: number): number => (totalCount === 0 ? 0 : Math.round((count / totalCount) * 100));

  return {
    totalCount,
    investCount,
    tolerateCount,
    migrateCount,
    eliminateCount,
    investPct: pct(investCount),
    toleratePct: pct(tolerateCount),
    migratePct: pct(migrateCount),
    eliminatePct: pct(eliminateCount),
    overriddenCount
  };
}

function determineCoverageStatus(realisers: readonly CapabilityRealiserDetailDto[]): CapabilityCoverageStatusDto {
  if (realisers.length === 0) return "uncovered";
  const hasSustainable = realisers.some(
    r => r.effectiveAction === "Invest" || r.effectiveAction === "Tolerate"
  );
  return hasSustainable ? "covered" : "phase_out_risk";
}

function collectDescendantsBfs(capId: string, childrenByParent: ReadonlyMap<string, Set<string>>): string[] {
  const visited = new Set<string>([capId]);
  const queue = [capId];
  const descendants: string[] = [];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    for (const childId of childrenByParent.get(curr) ?? []) {
      if (!visited.has(childId)) {
        visited.add(childId);
        descendants.push(childId);
        queue.push(childId);
      }
    }
  }
  return descendants;
}

function matchesCapabilityFilter(node: CapabilityMapNodeDto, filters?: CapabilityMapFilterParams): boolean {
  if (!filters) return true;
  if (filters.domainId && node.domainId !== filters.domainId) return false;
  if (filters.level && node.level !== filters.level) return false;
  if (filters.perspective && node.perspective !== filters.perspective) return false;
  if (filters.capabilityCategory && node.capabilityCategory !== filters.capabilityCategory) return false;
  if (filters.isDraft !== undefined && node.isDraft !== filters.isDraft) return false;
  if (filters.coverageStatus && node.coverageStatus !== filters.coverageStatus) return false;
  if (filters.strategicType && node.strategicType !== filters.strategicType) return false;
  if (filters.onlyOverridden && node.timeDistribution.overriddenCount === 0) return false;
  if (filters.q && filters.q.trim().length > 0) {
    const qLower = filters.q.trim().toLowerCase();
    const hay = `${node.name} ${node.code || ""} ${node.description} ${node.domainName || ""} ${node.realisers.map(r => r.objectName).join(" ")} ${node.unmappedFindings.map(f => f.unmappedSourceName).join(" ")}`.toLowerCase();
    if (!hay.includes(qLower)) return false;
  }
  return true;
}

export interface BuildCapabilityMapOptions {
  nodes: readonly EANode[];
  edges: readonly EAEdge[];
  initiatives?: readonly InitiativeRecord[];
  replacementCandidates?: readonly PortfolioReplacementCandidateRecord[];
  versions?: readonly ComponentVersionRecord[];
  bindings?: readonly AppComponentVersionBinding[];
  unmappedFindings?: readonly UnmappedCapabilityFindingRecord[];
  filters?: CapabilityMapFilterParams;
  refDate?: Date;
}

export function buildCapabilityPortfolioMap(options: BuildCapabilityMapOptions): CapabilityMapReportDto {
  const { nodes, edges, filters } = options;
  const refDate = options.refDate ?? new Date();
  const initiatives = options.initiatives ?? [];
  const replacementCandidates = options.replacementCandidates ?? [];
  const rawUnmappedFindings = options.unmappedFindings ?? [];

  const nodeById = new Map(nodes.map(n => [n.id, n]));
  const capabilities = nodes.filter((n): n is EANodeByType<"Formaga"> => n.type === "Formaga");
  const capById = new Map(capabilities.map(c => [c.id, c]));
  const compById = new Map(nodes.filter((n): n is EANodeByType<"Komponent"> => n.type === "Komponent").map(c => [c.id, c]));
  const maxShearByNodeId = buildMaxShearMap(nodes, edges);
  const appLifecycles = evaluateAllAppsLifecycle(
    [...nodes],
    [...edges],
    refDate,
    options.versions,
    options.bindings
  );
  const appLifecycleById = new Map(appLifecycles.map(e => [e.appId, e]));

  const calcCache = new Map<string, CalculatedObjectLifecycleDto>();
  const getLifecycle = (obj: EANode): CalculatedObjectLifecycleDto => {
    const cached = calcCache.get(obj.id);
    if (cached) return cached;
    const computed = calculateObjectLifecycleFromChangeNeeds({
      node: obj,
      allNodes: nodes,
      allEdges: edges,
      initiatives,
      replacementCandidates,
      appLifecycleById,
      maxShearByNodeId,
      compById,
      capById,
      refDate
    });
    calcCache.set(obj.id, computed);
    return computed;
  };

  // Direct realisers & teams per capability
  const directRealiserEdgesByCap = new Map<string, Array<{ edge: EAEdge; obj: EANode }>>();
  const directTeamsByCap = new Map<string, CapabilityTeamLinkDto[]>();
  const seenTeamKeysByCap = new Map<string, Set<string>>();

  const addTeamLink = (
    capId: string,
    team: EANodeByType<"Team">,
    relationType: CapabilityTeamLinkDto["relationType"],
    edgeId: string | null
  ): void => {
    const key = `${team.id}:${relationType}`;
    const seen = seenTeamKeysByCap.get(capId) ?? new Set<string>();
    if (seen.has(key)) return;
    seen.add(key);
    seenTeamKeysByCap.set(capId, seen);
    const list = directTeamsByCap.get(capId) ?? [];
    list.push({
      teamId: team.id,
      teamName: team.name,
      teamType: team.teamType ?? null,
      relationType,
      edgeId,
      isInherited: false,
      inheritedFromCapabilityId: null,
      inheritedFromCapabilityName: null
    });
    directTeamsByCap.set(capId, list);
  };

  for (const cap of capabilities) {
    if (cap.ownerTeamId) {
      const team = nodeById.get(cap.ownerTeamId);
      if (team?.type === "Team") addTeamLink(cap.id, team, "OWNED_BY", null);
    }
    if (cap.supportedByTeamId) {
      const team = nodeById.get(cap.supportedByTeamId);
      if (team?.type === "Team") addTeamLink(cap.id, team, "SUPPORTED_BY", null);
    }
  }

  for (const edge of edges) {
    if (edge.type === "REALISES") {
      const src = nodeById.get(edge.sourceId);
      const tgt = nodeById.get(edge.targetId);
      if (!src || !tgt || tgt.type !== "Formaga") continue;
      if (!isCapabilityRealisingObjectType(src.type)) continue;
      if (src.type === "Produkt" && src.isCandidate === true) continue;
      const list = directRealiserEdgesByCap.get(tgt.id) ?? [];
      list.push({ edge, obj: src });
      directRealiserEdgesByCap.set(tgt.id, list);
    } else if (TEAM_CAPABILITY_RELATIONS.has(edge.type)) {
      const src = nodeById.get(edge.sourceId);
      const tgt = nodeById.get(edge.targetId);
      if (!src || !tgt) continue;
      if (src.type === "Formaga" && tgt.type === "Team") {
        addTeamLink(src.id, tgt, edge.type as CapabilityTeamLinkDto["relationType"], edge.id);
      } else if (src.type === "Team" && tgt.type === "Formaga") {
        addTeamLink(tgt.id, src, edge.type as CapabilityTeamLinkDto["relationType"], edge.id);
      }
    }
  }

  const { childrenByParent } = buildCapabilityHierarchyMaps(capabilities, edges);
  const dynamicLevelById = computeDynamicCapabilityLevels(capabilities, edges);
  const directUnmappedByCap = new Map<string, UnmappedCapabilityFindingRecord[]>();
  for (const finding of rawUnmappedFindings) {
    const list = directUnmappedByCap.get(finding.capabilityId) ?? [];
    list.push(finding);
    directUnmappedByCap.set(finding.capabilityId, list);
  }

  const toRealiserDetail = (
    obj: EANode,
    edgeId: string | null,
    isInherited: boolean,
    fromCap: EANode | null
  ): CapabilityRealiserDetailDto => {
    const lifecycle = getLifecycle(obj);
    const ownerTeamId = isTeamOwnedEANode(obj) ? obj.ownerTeamId : undefined;
    const ownerTeam = ownerTeamId ? nodeById.get(ownerTeamId) : undefined;
    const criticality = isTechnicalEANode(obj) || obj.type === "Produkt" ? obj.criticality ?? null : null;
    const techDebt = isTechnicalEANode(obj) ? obj.techDebt ?? null : null;
    const annualTcoSek = obj.type === "Applikation" && typeof obj.annualTcoSek === "number" ? obj.annualTcoSek : null;
    return {
      ...lifecycle,
      edgeId,
      isInherited,
      inheritedFromCapabilityId: fromCap?.id ?? null,
      inheritedFromCapabilityName: fromCap?.name ?? null,
      criticality,
      techDebt,
      annualTcoSek,
      ownerTeamId: ownerTeamId ?? null,
      ownerTeamName: ownerTeam?.name ?? null
    };
  };

  const mapNodeById = new Map<string, CapabilityMapNodeDto>();
  for (const cap of capabilities) {
    const directEntries = directRealiserEdgesByCap.get(cap.id) ?? [];
    const seenRealiserIds = new Set<string>();
    const realisers: CapabilityRealiserDetailDto[] = [];
    let directRealiserCount = 0;
    let inheritedRealiserCount = 0;

    for (const entry of directEntries) {
      if (seenRealiserIds.has(entry.obj.id)) continue;
      seenRealiserIds.add(entry.obj.id);
      directRealiserCount += 1;
      realisers.push(toRealiserDetail(entry.obj, entry.edge.id, false, null));
    }

    const teams: CapabilityTeamLinkDto[] = [...(directTeamsByCap.get(cap.id) ?? [])];
    const seenInheritedTeams = new Set(teams.map(t => `${t.teamId}:${t.relationType}`));
    const unmappedFindings: CapabilityUnmappedFindingDto[] = (directUnmappedByCap.get(cap.id) ?? []).map(f => ({
      id: f.id,
      capabilityId: f.capabilityId,
      unmappedSourceName: f.unmappedSourceName,
      note: f.note,
      isInherited: false,
      inheritedFromCapabilityId: null,
      inheritedFromCapabilityName: null,
      updatedAt: f.updatedAt
    }));
    const seenUnmappedIds = new Set(unmappedFindings.map(f => f.id));

    for (const descId of collectDescendantsBfs(cap.id, childrenByParent)) {
      const descCap = capById.get(descId) ?? null;
      for (const entry of directRealiserEdgesByCap.get(descId) ?? []) {
        if (seenRealiserIds.has(entry.obj.id)) continue;
        seenRealiserIds.add(entry.obj.id);
        inheritedRealiserCount += 1;
        realisers.push(toRealiserDetail(entry.obj, entry.edge.id, true, descCap));
      }
      for (const teamLink of directTeamsByCap.get(descId) ?? []) {
        const key = `${teamLink.teamId}:${teamLink.relationType}`;
        if (seenInheritedTeams.has(key)) continue;
        seenInheritedTeams.add(key);
        teams.push({
          ...teamLink,
          isInherited: true,
          inheritedFromCapabilityId: descCap?.id ?? null,
          inheritedFromCapabilityName: descCap?.name ?? null
        });
      }
      for (const finding of directUnmappedByCap.get(descId) ?? []) {
        if (seenUnmappedIds.has(finding.id)) continue;
        seenUnmappedIds.add(finding.id);
        unmappedFindings.push({
          id: finding.id,
          capabilityId: finding.capabilityId,
          unmappedSourceName: finding.unmappedSourceName,
          note: finding.note,
          isInherited: true,
          inheritedFromCapabilityId: descCap?.id ?? null,
          inheritedFromCapabilityName: descCap?.name ?? null,
          updatedAt: finding.updatedAt
        });
      }
    }

    const domainNode = cap.domainId ? nodeById.get(cap.domainId) : undefined;
    const ownerPerson = cap.businessOwnerPersonId ? nodeById.get(cap.businessOwnerPersonId) : undefined;
    const maturityNow = typeof cap.maturityNow === "number" ? cap.maturityNow : null;
    const maturityTarget = typeof cap.maturityTarget === "number" ? cap.maturityTarget : null;
    const maturityGap =
      maturityNow !== null && maturityTarget !== null ? Math.max(0, maturityTarget - maturityNow) : 0;
    const realisingAppCount = realisers.filter(r => r.objectType === "Applikation").length;
    const level = dynamicLevelById.get(cap.id) ?? cap.level ?? 1;

    mapNodeById.set(cap.id, {
      id: cap.id,
      name: cap.name,
      description: cap.description || "",
      code: cap.code ?? null,
      perspective: cap.perspective ?? "Business",
      capabilityCategory: cap.capabilityCategory ?? null,
      level,
      parentId: cap.parentId ?? null,
      domainId: cap.domainId ?? null,
      domainName: domainNode?.name ?? null,
      strategicType: cap.strategicType ?? null,
      criticality: cap.criticality ?? null,
      maturityNow,
      maturityTarget,
      maturityGap,
      maturityNote: cap.maturityNote ?? null,
      isDraft: Boolean(cap.isDraft),
      downtimeImpactPerHourSek:
        typeof cap.downtimeImpactPerHourSek === "number" ? cap.downtimeImpactPerHourSek : null,
      impactNote: cap.impactNote ?? null,
      businessOwnerPersonId: cap.businessOwnerPersonId ?? null,
      businessOwnerName: ownerPerson?.name ?? null,
      coverageStatus: determineCoverageStatus(realisers),
      directRealiserCount,
      inheritedRealiserCount,
      totalRealiserCount: realisers.length,
      realisingAppCount,
      consolidationCandidate: realisingAppCount >= 2,
      timeDistribution: buildTimeDistribution(realisers),
      realisers,
      unmappedFindings,
      unmappedFindingsCount: unmappedFindings.length,
      teams,
      children: []
    });
  }

  // Assemble full hierarchy
  const hasFilters = Boolean(
    filters &&
      (filters.domainId ||
        filters.level ||
        filters.perspective ||
        filters.capabilityCategory ||
        filters.isDraft !== undefined ||
        filters.coverageStatus ||
        filters.strategicType ||
        filters.onlyOverridden ||
        (filters.q && filters.q.trim().length > 0))
  );
  const matchingIds = new Set<string>();
  for (const dto of mapNodeById.values()) {
    if (matchesCapabilityFilter(dto, filters)) matchingIds.add(dto.id);
  }

  const visibleIds = new Set<string>();
  if (!hasFilters) {
    for (const id of mapNodeById.keys()) visibleIds.add(id);
  } else {
    for (const id of matchingIds) {
      let currId: string | null = id;
      const guard = new Set<string>();
      while (currId && mapNodeById.has(currId) && !guard.has(currId)) {
        guard.add(currId);
        visibleIds.add(currId);
        currId = mapNodeById.get(currId)!.parentId;
      }
    }
  }

  const roots: CapabilityMapNodeDto[] = [];
  const sortedNodes = Array.from(mapNodeById.values()).sort(
    (a, b) => a.level - b.level || a.name.localeCompare(b.name, "sv")
  );
  for (const dto of sortedNodes) {
    if (!visibleIds.has(dto.id)) continue;
    const parentDto = dto.parentId && visibleIds.has(dto.parentId) ? mapNodeById.get(dto.parentId) : undefined;
    if (parentDto) parentDto.children.push(dto);
    else roots.push(dto);
  }

  const flatCapabilities = sortedNodes.filter(dto => matchingIds.has(dto.id));
  const uniqueVisibleRealisers = new Map<string, CalculatedObjectLifecycleDto>();
  const uniqueUnmappedIds = new Set<string>();
  for (const capDto of flatCapabilities) {
    for (const r of capDto.realisers) {
      if (!uniqueVisibleRealisers.has(r.objectId)) uniqueVisibleRealisers.set(r.objectId, r);
    }
    for (const f of capDto.unmappedFindings) {
      uniqueUnmappedIds.add(f.id);
    }
  }
  const uniqueList = Array.from(uniqueVisibleRealisers.values());

  return {
    generatedAt: refDate.toISOString(),
    totalCapabilities: flatCapabilities.length,
    businessCapabilitiesCount: flatCapabilities.filter(c => c.perspective === "Business").length,
    platformCapabilitiesCount: flatCapabilities.filter(c => c.perspective === "Platform").length,
    draftCount: flatCapabilities.filter(c => c.isDraft).length,
    unmappedFindingsCount: uniqueUnmappedIds.size,
    coveredCount: flatCapabilities.filter(c => c.coverageStatus === "covered").length,
    phaseOutRiskCount: flatCapabilities.filter(c => c.coverageStatus === "phase_out_risk").length,
    uncoveredCount: flatCapabilities.filter(c => c.coverageStatus === "uncovered").length,
    overriddenObjectsCount: uniqueList.filter(r => r.isOverridden).length,
    consolidationCandidatesCount: flatCapabilities.filter(c => c.consolidationCandidate).length,
    overallTimeDistribution: buildTimeDistribution(uniqueList),
    roots,
    flatCapabilities
  };
}

export async function getCapabilityPortfolioMapInDb(
  sqlDb: SqlDatabase,
  filters?: CapabilityMapFilterParams
): Promise<CapabilityMapReportDto> {
  const graphRepo = createGraphRepo(sqlDb);
  const portfolioRepo = createPortfolioRepo(sqlDb);
  const [{ nodes, edges }, initiatives, replacementCandidates, versions, bindings, unmappedFindings] =
    await Promise.all([
      graphRepo.getGraph(),
      listInitiativesRecordsInDb(sqlDb),
      portfolioRepo.listReplacementCandidates(),
      portfolioRepo.listComponentVersions(),
      portfolioRepo.listObjectComponentVersions(),
      graphRepo.listUnmappedCapabilityFindings()
    ]);

  return buildCapabilityPortfolioMap({
    nodes,
    edges,
    initiatives,
    replacementCandidates,
    versions,
    bindings,
    unmappedFindings,
    filters
  });
}

function computeNodeDepthFromRoot(
  parentId: string | undefined,
  capById: ReadonlyMap<string, EANodeByType<"Formaga">>
): number {
  let depth = 1;
  let currId = parentId;
  const visited = new Set<string>();
  while (currId) {
    if (visited.has(currId)) {
      throw new HttpDomainError(400, "Cykel upptäckt i förmågehierarkin.");
    }
    visited.add(currId);
    const parent = capById.get(currId);
    if (!parent) {
      throw new HttpDomainError(400, `Föräldraförmåga '${currId}' hittades inte.`);
    }
    depth += 1;
    currId = parent.parentId;
  }
  return depth;
}

function assertUniqueCapabilityCode(
  code: string | undefined,
  currentId: string | undefined,
  capById: ReadonlyMap<string, EANodeByType<"Formaga">>
): void {
  const trimmed = typeof code === "string" ? code.trim() : "";
  if (!trimmed) return;
  for (const cap of capById.values()) {
    if (cap.id !== currentId && (cap.code || "").trim() === trimmed) {
      throw new HttpDomainError(409, `Förmågekod '${trimmed}' används redan av '${cap.name}'.`);
    }
  }
}

async function syncCapabilityHierarchyAndDomainEdges(
  tx: SqlExecutor,
  cap: EANodeByType<"Formaga">,
  existingEdges: readonly EAEdge[],
  txGraph: ReturnType<typeof createGraphRepo>
): Promise<void> {
  for (const edge of existingEdges) {
    if (edge.type === "CHILD_OF" && edge.sourceId === cap.id && edge.targetId !== cap.parentId) {
      await txGraph.deleteEdge(edge.id);
    }
    if (edge.type === "BELONGS_TO_DOMAIN" && edge.sourceId === cap.id && edge.targetId !== cap.domainId) {
      await txGraph.deleteEdge(edge.id);
    }
  }
  if (cap.parentId) {
    const hasChildEdge = existingEdges.some(
      e => e.type === "CHILD_OF" && e.sourceId === cap.id && e.targetId === cap.parentId
    );
    if (!hasChildEdge) {
      await txGraph.upsertEdge({
        id: `edge-${cap.id}-child-${cap.parentId}`,
        sourceId: cap.id,
        targetId: cap.parentId,
        type: "CHILD_OF"
      });
    }
  }
  if (cap.domainId) {
    const hasDomEdge = existingEdges.some(
      e => e.type === "BELONGS_TO_DOMAIN" && e.sourceId === cap.id && e.targetId === cap.domainId
    );
    if (!hasDomEdge) {
      await txGraph.upsertEdge({
        id: `edge-${cap.id}-dom-${cap.domainId}`,
        sourceId: cap.id,
        targetId: cap.domainId,
        type: "BELONGS_TO_DOMAIN"
      });
    }
  }
  // Suppress unused variable if tx is kept for symmetry
  void tx;
}

function buildCapabilityNodePayload(
  base: EANodeByType<"Formaga">,
  input: CapabilityMutationInput,
  level: number,
  resolvedPerspective?: CapabilityPerspective
): EANodeByType<"Formaga"> {
  const nextParentId = input.parentId === null ? undefined : input.parentId ?? base.parentId;
  const nextDomainId = input.domainId === null ? undefined : input.domainId ?? base.domainId;
  const nextOwnerId = input.businessOwnerPersonId === null ? undefined : input.businessOwnerPersonId ?? base.businessOwnerPersonId;
  const nextOwnerTeam = input.ownerTeamId === null ? undefined : input.ownerTeamId ?? base.ownerTeamId;
  const nextSupportTeam =
    input.supportedByTeamId === null ? undefined : input.supportedByTeamId ?? base.supportedByTeamId;
  const nextCode =
    input.code === null
      ? undefined
      : input.code !== undefined
      ? input.code.trim() || undefined
      : base.code;
  const nextCategory =
    input.capabilityCategory === null
      ? undefined
      : input.capabilityCategory ?? base.capabilityCategory;
  const nextMaturityNote =
    input.maturityNote === null
      ? undefined
      : input.maturityNote !== undefined
      ? input.maturityNote.trim() || undefined
      : base.maturityNote;
  const nextIsDraft =
    input.isDraft === null ? undefined : input.isDraft !== undefined ? input.isDraft : base.isDraft;

  const raw: EANodeByType<"Formaga"> = {
    ...base,
    name: input.name !== undefined ? String(input.name).trim() : base.name,
    description: input.description !== undefined ? String(input.description) : base.description,
    perspective: resolvedPerspective ?? input.perspective ?? base.perspective ?? "Business",
    level,
    ...(input.strategicType !== undefined ? { strategicType: input.strategicType } : {}),
    ...(input.criticality !== undefined ? { criticality: input.criticality } : {}),
    ...(input.downtimeImpactPerHourSek !== undefined
      ? { downtimeImpactPerHourSek: input.downtimeImpactPerHourSek }
      : {}),
    ...(input.impactNote !== undefined ? { impactNote: input.impactNote } : {}),
    ...(input.maturityNow !== undefined ? { maturityNow: input.maturityNow } : {}),
    ...(input.maturityTarget !== undefined ? { maturityTarget: input.maturityTarget } : {})
  };
  if (nextParentId) raw.parentId = nextParentId;
  else delete raw.parentId;
  if (nextDomainId) raw.domainId = nextDomainId;
  else delete raw.domainId;
  if (nextOwnerId) raw.businessOwnerPersonId = nextOwnerId;
  else delete raw.businessOwnerPersonId;
  if (nextOwnerTeam) raw.ownerTeamId = nextOwnerTeam;
  else delete raw.ownerTeamId;
  if (nextSupportTeam) raw.supportedByTeamId = nextSupportTeam;
  else delete raw.supportedByTeamId;
  if (nextCode) raw.code = nextCode;
  else delete raw.code;
  if (nextCategory) raw.capabilityCategory = nextCategory;
  else delete raw.capabilityCategory;
  if (nextMaturityNote) raw.maturityNote = nextMaturityNote;
  else delete raw.maturityNote;
  if (nextIsDraft !== undefined) raw.isDraft = nextIsDraft;
  else delete raw.isDraft;

  const check = validateEANodePayload(raw);
  if (!check.valid) {
    throw new HttpDomainError(400, check.errors.join(" "));
  }
  if (check.value.type !== "Formaga") {
    throw new HttpDomainError(400, "Ogiltig objekttyp för förmåga.");
  }
  return check.value;
}

export async function createCapabilityInDb(
  sqlDb: SqlDatabase,
  input: CapabilityMutationInput
): Promise<{ capability: EANode }> {
  if (!input.name || String(input.name).trim().length === 0) {
    throw new HttpDomainError(400, "Förmågenamn krävs.");
  }
  return sqlDb.withTransaction(async tx => {
    const txDb = bindTransactionAsDatabase(tx, sqlDb.dialect);
    const txGraph = createGraphRepo(txDb);
    const graph = await txGraph.getGraph();
    const capById = new Map(
      graph.nodes.filter((n): n is EANodeByType<"Formaga"> => n.type === "Formaga").map(c => [c.id, c])
    );

    const parentId = input.parentId || undefined;
    const parent = parentId ? capById.get(parentId) : undefined;
    const computedLevel = computeNodeDepthFromRoot(parentId, capById);
    const resolvedPerspective: CapabilityPerspective =
      input.perspective ?? (parent?.perspective ?? "Business");
    if (parent && (parent.perspective ?? "Business") !== resolvedPerspective) {
      throw new HttpDomainError(
        400,
        `Underförmåga måste dela perspektiv (${parent.perspective ?? "Business"}) med sin föräldraförmåga.`
      );
    }

    const id = input.id && input.id.trim().length > 0 ? input.id.trim() : `cap-${crypto.randomUUID().slice(0, 8)}`;
    if (capById.has(id)) {
      throw new HttpDomainError(409, `Förmåga '${id}' finns redan.`);
    }
    assertUniqueCapabilityCode(input.code ?? undefined, id, capById);

    const base: EANodeByType<"Formaga"> = {
      id,
      type: "Formaga",
      name: String(input.name).trim(),
      description: input.description ?? ""
    };
    const nextNode = buildCapabilityNodePayload(base, input, computedLevel, resolvedPerspective);
    const saved = await txGraph.upsertNode(nextNode);
    const savedCap = saved.node.type === "Formaga" ? saved.node : nextNode;
    await syncCapabilityHierarchyAndDomainEdges(tx, savedCap, [], txGraph);
    return { capability: saved.node };
  });
}

export async function updateCapabilityInDb(
  sqlDb: SqlDatabase,
  capabilityId: string,
  input: CapabilityMutationInput
): Promise<{ capability: EANode }> {
  return sqlDb.withTransaction(async tx => {
    const txDb = bindTransactionAsDatabase(tx, sqlDb.dialect);
    const txGraph = createGraphRepo(txDb);
    const graph = await txGraph.getGraph();
    const existing = graph.nodes.find(n => n.id === capabilityId);
    if (!existing || existing.type !== "Formaga") {
      throw new HttpDomainError(404, `Förmåga '${capabilityId}' hittades inte.`);
    }

    const capNodes = graph.nodes.filter((n): n is EANodeByType<"Formaga"> => n.type === "Formaga");
    const capById = new Map(capNodes.map(c => [c.id, c]));
    const { childrenByParent } = buildCapabilityHierarchyMaps(capNodes, graph.edges);

    const nextParentId = input.parentId === null ? undefined : input.parentId ?? existing.parentId;
    if (nextParentId === capabilityId) {
      throw new HttpDomainError(400, "En förmåga kan inte vara förälder till sig själv.");
    }
    const descendants = new Set(collectDescendantsBfs(capabilityId, childrenByParent));
    if (nextParentId && descendants.has(nextParentId)) {
      throw new HttpDomainError(400, "Cykel upptäckt: en förmåga kan inte flyttas under sin egen underförmåga.");
    }

    const newLevel = computeNodeDepthFromRoot(nextParentId, capById);
    const parent = nextParentId ? capById.get(nextParentId) : undefined;
    const resolvedPerspective = input.perspective ?? existing.perspective ?? parent?.perspective ?? "Business";
    if (parent && (parent.perspective ?? "Business") !== resolvedPerspective) {
      throw new HttpDomainError(
        400,
        `Underförmåga måste dela perspektiv (${parent.perspective ?? "Business"}) med sin föräldraförmåga.`
      );
    }
    assertUniqueCapabilityCode(input.code === null ? undefined : input.code ?? existing.code, capabilityId, capById);

    const updatedBase = applySealGuardOnNodeUpdate(
      existing,
      buildCapabilityNodePayload(existing, input, newLevel, resolvedPerspective)
    );
    const saved = await txGraph.upsertNode(updatedBase);
    const savedCap = saved.node.type === "Formaga" ? saved.node : updatedBase;
    if (savedCap.type === "Formaga") {
      await syncCapabilityHierarchyAndDomainEdges(tx, savedCap, graph.edges, txGraph);
    }

    return { capability: saved.node };
  });
}

export async function deleteCapabilityInDb(
  sqlDb: SqlDatabase,
  capabilityId: string
): Promise<{ deletedId: string }> {
  return sqlDb.withTransaction(async tx => {
    const txDb = bindTransactionAsDatabase(tx, sqlDb.dialect);
    const txGraph = createGraphRepo(txDb);
    const graph = await txGraph.getGraph();
    const existing = graph.nodes.find(n => n.id === capabilityId);
    if (!existing || existing.type !== "Formaga") {
      throw new HttpDomainError(404, `Förmåga '${capabilityId}' hittades inte.`);
    }

    const capNodes = graph.nodes.filter((n): n is EANodeByType<"Formaga"> => n.type === "Formaga");
    const { childrenByParent } = buildCapabilityHierarchyMaps(capNodes, graph.edges);
    if ((childrenByParent.get(capabilityId)?.size ?? 0) > 0) {
      throw new HttpDomainError(
        400,
        "Förmågan har underförmågor och kan inte tas bort förrän underförmågorna flyttats eller tagits bort."
      );
    }

    await txGraph.deleteNode(capabilityId);
    return { deletedId: capabilityId };
  });
}

export async function linkObjectToCapabilityInDb(
  sqlDb: SqlDatabase,
  capabilityId: string,
  input: CapabilityLinkInput
): Promise<{ edge: EAEdge }> {
  if (!input.objectId || !input.relationType) {
    throw new HttpDomainError(400, "objectId och relationType krävs.");
  }

  return sqlDb.withTransaction(async tx => {
    const txDb = bindTransactionAsDatabase(tx, sqlDb.dialect);
    const txGraph = createGraphRepo(txDb);
    const [capRec, objRec, existingEdges] = await Promise.all([
      txGraph.getNodeById(capabilityId),
      txGraph.getNodeById(input.objectId),
      txGraph.listEdges({ nodeId: capabilityId })
    ]);

    if (!capRec || capRec.node.type !== "Formaga") {
      throw new HttpDomainError(404, `Förmåga '${capabilityId}' hittades inte.`);
    }
    if (!objRec) {
      throw new HttpDomainError(404, `Målobjekt '${input.objectId}' hittades inte.`);
    }

    const obj = objRec.node;
    let sourceId = obj.id;
    let targetId = capabilityId;

    if (input.relationType === "REALISES") {
      if (!isCapabilityRealisingObjectType(obj.type)) {
        throw new HttpDomainError(
          400,
          `Endast Applikation, Service, Komponent eller Produkt kan kopplas med REALISES (ej '${obj.type}').`
        );
      }
      sourceId = obj.id;
      targetId = capabilityId;
    } else if (TEAM_CAPABILITY_RELATIONS.has(input.relationType)) {
      if (obj.type !== "Team") {
        throw new HttpDomainError(400, `Relationen '${input.relationType}' kräver ett Team-objekt.`);
      }
      sourceId = capabilityId;
      targetId = obj.id;
    } else {
      throw new HttpDomainError(400, `Ogiltig relationstyp '${String(input.relationType)}'.`);
    }

    const duplicate = existingEdges.find(
      e => e.edge.type === input.relationType && e.edge.sourceId === sourceId && e.edge.targetId === targetId
    );
    if (duplicate) {
      return { edge: duplicate.edge };
    }

    const edge: EAEdge = {
      id: `edge-${crypto.randomUUID().slice(0, 10)}`,
      sourceId,
      targetId,
      type: input.relationType
    };
    const savedEdge = await txGraph.upsertEdge(edge);

    if (input.relationType === "OWNED_BY") {
      await txGraph.upsertNode({ ...capRec.node, ownerTeamId: obj.id });
    } else if (input.relationType === "SUPPORTED_BY") {
      await txGraph.upsertNode({ ...capRec.node, supportedByTeamId: obj.id });
    }

    return { edge: savedEdge.edge };
  });
}

export async function addUnmappedCapabilityFindingInDb(
  sqlDb: SqlDatabase,
  capabilityId: string,
  input: UnmappedFindingMutationInput
): Promise<{ finding: UnmappedCapabilityFindingRecord }> {
  const repo = createGraphRepo(sqlDb);
  const finding = await repo.upsertUnmappedCapabilityFinding({
    id: input.id,
    capabilityId,
    unmappedSourceName: input.unmappedSourceName,
    note: input.note
  });
  return { finding };
}

export async function deleteUnmappedCapabilityFindingInDb(
  sqlDb: SqlDatabase,
  capabilityId: string,
  findingId: string
): Promise<{ deletedId: string }> {
  const repo = createGraphRepo(sqlDb);
  const existing = (await repo.listUnmappedCapabilityFindings({ capabilityId })).find(
    f => f.id === findingId
  );
  if (!existing) {
    throw new HttpDomainError(404, `Omappat workshopfynd '${findingId}' hittades inte på förmåga '${capabilityId}'.`);
  }
  await repo.deleteUnmappedCapabilityFinding(findingId);
  return { deletedId: findingId };
}

export async function unlinkEdgeFromCapabilityInDb(
  sqlDb: SqlDatabase,
  capabilityId: string,
  edgeId: string
): Promise<{ deletedEdgeId: string }> {
  return sqlDb.withTransaction(async tx => {
    const txDb = bindTransactionAsDatabase(tx, sqlDb.dialect);
    const txGraph = createGraphRepo(txDb);
    const edgeRec = await txGraph.getEdgeById(edgeId);
    if (!edgeRec) {
      const deletedFinding = await txGraph.deleteUnmappedCapabilityFinding(edgeId);
      if (deletedFinding) {
        return { deletedEdgeId: edgeId };
      }
      throw new HttpDomainError(404, `Koppling '${edgeId}' hittades inte.`);
    }
    const e = edgeRec.edge;
    if (e.sourceId !== capabilityId && e.targetId !== capabilityId) {
      throw new HttpDomainError(400, `Koppling '${edgeId}' tillhör inte förmåga '${capabilityId}'.`);
    }

    await txGraph.deleteEdge(edgeId);

    const capRec = await txGraph.getNodeById(capabilityId);
    if (capRec && capRec.node.type === "Formaga") {
      const teamId = e.sourceId === capabilityId ? e.targetId : e.sourceId;
      if (e.type === "OWNED_BY" && capRec.node.ownerTeamId === teamId) {
        const nextCap = { ...capRec.node };
        delete nextCap.ownerTeamId;
        await txGraph.upsertNode(nextCap);
      } else if (e.type === "SUPPORTED_BY" && capRec.node.supportedByTeamId === teamId) {
        const nextCap = { ...capRec.node };
        delete nextCap.supportedByTeamId;
        await txGraph.upsertNode(nextCap);
      }
    }

    return { deletedEdgeId: edgeId };
  });
}

export async function overrideOrResetObjectLifecycleInDb(
  sqlDb: SqlDatabase,
  objectId: string,
  input: ObjectLifecycleOverrideInput,
  actorEmail: string
): Promise<{ node: EANode; lifecycle: CalculatedObjectLifecycleDto }> {
  if (
    !input.resetToCalculated &&
    input.portfolioAction === undefined &&
    input.architectureState === undefined
  ) {
    throw new HttpDomainError(400, "Ange portfolioAction, architectureState eller resetToCalculated=true.");
  }
  if (
    input.portfolioAction !== undefined &&
    input.portfolioAction !== null &&
    !TIME_ACTION_SET.has(input.portfolioAction)
  ) {
    throw new HttpDomainError(400, `Ogiltigt TIME-värde '${String(input.portfolioAction)}'.`);
  }
  if (
    input.architectureState !== undefined &&
    input.architectureState !== null &&
    !ARCH_STATE_SET.has(input.architectureState)
  ) {
    throw new HttpDomainError(400, `Ogiltigt arkitekturläge '${String(input.architectureState)}'.`);
  }

  return sqlDb.withTransaction(async tx => {
    const txDb = bindTransactionAsDatabase(tx, sqlDb.dialect);
    const txGraph = createGraphRepo(txDb);
    const portfolioRepo = createPortfolioRepo(txDb);

    const [{ nodes, edges }, initiatives, replacementCandidates, versions, bindings] = await Promise.all([
      txGraph.getGraph(),
      listInitiativesRecordsInDb(txDb),
      portfolioRepo.listReplacementCandidates(),
      portfolioRepo.listComponentVersions(),
      portfolioRepo.listObjectComponentVersions()
    ]);

    const existing = nodes.find(n => n.id === objectId);
    if (!existing) {
      throw new HttpDomainError(404, `Objekt '${objectId}' hittades inte.`);
    }
    if (!isCapabilityRealisingObjectType(existing.type)) {
      throw new HttpDomainError(
        400,
        `Livscykelöverstyrning stöds för Applikation, Service, Komponent och Produkt (ej '${existing.type}').`
      );
    }

    const appLifecycleById = new Map(
      evaluateAllAppsLifecycle([...nodes], [...edges], new Date(), versions, bindings).map(e => [e.appId, e])
    );

    const baseCalc = calculateObjectLifecycleFromChangeNeeds({
      node: existing,
      allNodes: nodes,
      allEdges: edges,
      initiatives,
      replacementCandidates,
      appLifecycleById
    });

    const lifecycleExisting = isLifecycleEANode(existing) ? existing : null;
    if (!lifecycleExisting) {
      throw new HttpDomainError(
        400,
        `Livscykelöverstyrning stöds för Applikation, Service, Komponent och Produkt (ej '${existing.type}').`
      );
    }

    const nextNode: EANodeByType<"Applikation" | "Service" | "Komponent" | "Produkt"> = { ...lifecycleExisting } as EANodeByType<"Applikation" | "Service" | "Komponent" | "Produkt">;
    if (input.resetToCalculated) {
      nextNode.portfolioAction = baseCalc.calculatedAction;
      nextNode.architectureState = baseCalc.calculatedState;
      delete nextNode.actionManualOverride;
      delete nextNode.stateManualOverride;
      delete nextNode.lifecycleOverrideReason;
      delete nextNode.lifecycleOverrideBy;
      delete nextNode.lifecycleOverrideAt;
    } else {
      if (input.portfolioAction !== undefined && input.portfolioAction !== null) {
        nextNode.portfolioAction = input.portfolioAction;
        nextNode.actionManualOverride = true;
      }
      if (input.architectureState !== undefined && input.architectureState !== null) {
        nextNode.architectureState = input.architectureState;
        nextNode.stateManualOverride = true;
      }
      if (typeof input.overrideReason === "string") {
        const trimmed = input.overrideReason.trim();
        if (trimmed.length > 0) nextNode.lifecycleOverrideReason = trimmed;
        else delete nextNode.lifecycleOverrideReason;
      }
      nextNode.lifecycleOverrideBy = actorEmail;
      nextNode.lifecycleOverrideAt = new Date().toISOString();
    }

    const guarded = applySealGuardOnNodeUpdate(existing, nextNode);
    const check = validateEANodePayload(guarded);
    if (!check.valid) {
      throw new HttpDomainError(400, check.errors.join(" "));
    }
    const saved = await txGraph.upsertNode(check.value);

    const updatedCalc = calculateObjectLifecycleFromChangeNeeds({
      node: saved.node,
      allNodes: nodes.map(n => (n.id === saved.node.id ? saved.node : n)),
      allEdges: edges,
      initiatives,
      replacementCandidates,
      appLifecycleById
    });

    return { node: saved.node, lifecycle: updatedCalc };
  });
}
