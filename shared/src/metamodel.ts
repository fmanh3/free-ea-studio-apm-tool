export const METAMODEL_VERSION = 4 as const;

export const EA_OBJECT_TYPES = [
  "Produktomrade",
  "Formaga",
  "Process",
  "Information",
  "Avvikelse",
  "Applikation",
  "Service",
  "Komponent",
  "Integration",
  "Produkt",
  "Leverantor",
  "Team",
  "Person"
] as const;

export type EAObjectType = (typeof EA_OBJECT_TYPES)[number];

export const CAPABILITY_PERSPECTIVES = ["Business", "Platform"] as const;
export type CapabilityPerspective = (typeof CAPABILITY_PERSPECTIVES)[number];

export const CAPABILITY_CATEGORIES = ["Core", "Supporting", "Management"] as const;
export type CapabilityCategory = (typeof CAPABILITY_CATEGORIES)[number];

export const PROCESS_CATEGORIES = ["Core", "Supporting", "Management"] as const;
export type ProcessCategory = (typeof PROCESS_CATEGORIES)[number];

export const EXCEPTION_DOMAINS = ["Architecture", "Security"] as const;
export type ExceptionDomain = (typeof EXCEPTION_DOMAINS)[number];

export const EXCEPTION_STATUSES = ["Open", "InProgress", "Resolved", "AcceptedRisk"] as const;
export type ExceptionStatus = (typeof EXCEPTION_STATUSES)[number];

export const QUALITY_EXCEPTION_SCOPES = [
  "MissingInformationLink",
  "MissingComponentLink",
  "MissingCapabilityLink",
  "MissingDomainLink"
] as const;
export type QualityExceptionScope = (typeof QUALITY_EXCEPTION_SCOPES)[number];

export const CRITICALITY_LEVELS = ["Low", "Medium", "High", "Critical"] as const;
export type CriticalityLevel = (typeof CRITICALITY_LEVELS)[number];

export const TIME_ACTIONS = ["Tolerate", "Invest", "Migrate", "Eliminate"] as const;
export type TimeAction = (typeof TIME_ACTIONS)[number];

export const ARCHITECTURE_STATES = ["AsIs", "Transition", "Target"] as const;
export type ArchitectureState = (typeof ARCHITECTURE_STATES)[number];

export const OPERATIONAL_STATES = ["Active", "Inactive", "Closed"] as const;
export type OperationalState = (typeof OPERATIONAL_STATES)[number];

export const LIFECYCLE_STATES = ["Planned", "Live", "Sunset", "Retired"] as const;
export type LifecycleState = (typeof LIFECYCLE_STATES)[number];

export const WORK_STATES = ["NoChange", "Planned", "InProgress", "Blocked"] as const;
export type WorkState = (typeof WORK_STATES)[number];

export const ENVIRONMENT_SCOPES = ["dev", "test", "stage", "prod"] as const;
export type EnvironmentScope = (typeof ENVIRONMENT_SCOPES)[number];

export const SOURCES_OF_TRUTH = [
  "APM",
  "CMDB",
  "Pipeline",
  "Import",
  "Discovery",
  "Manual"
] as const;
export type SourceOfTruth = (typeof SOURCES_OF_TRUTH)[number];

export const EVIDENCE_LEVELS = ["Observed", "Declared", "Inferred"] as const;
export type EvidenceLevel = (typeof EVIDENCE_LEVELS)[number];

export const APPLICATION_TYPES = [
  "API",
  "Worker",
  "Frontend",
  "Batch",
  "Function",
  "ContainerApp",
  "Desktop",
  "Other"
] as const;
export type ApplicationType = (typeof APPLICATION_TYPES)[number];

export const APPLICATION_ROLES = [
  "Business",
  "Workplace",
  "Analytics",
  "Security",
  "Integration"
] as const;
export type ApplicationRole = (typeof APPLICATION_ROLES)[number];

export const DELIVERY_MODELS = [
  "SaaS",
  "CustomBuilt",
  "PurchasedOnPrem",
  "PaaSBased"
] as const;
export type DeliveryModel = (typeof DELIVERY_MODELS)[number];

export const DEPLOY_MODELS = [
  "ContainerApp",
  "ManagedWebApp",
  "ServerlessFunction",
  "VM",
  "StaticWeb",
  "EdgeWorker",
  "SaaS",
  "OnPremServer",
  "Mainframe",
  "DesktopClient",
  "Other"
] as const;
export type DeployModel = (typeof DEPLOY_MODELS)[number];

export const TECHNICAL_CONTROLS = [
  "Full",
  "Shared",
  "ConfigurationOrIntegration",
  "None"
] as const;
export type TechnicalControl = (typeof TECHNICAL_CONTROLS)[number];

export const TECHNICAL_VISIBILITIES = [
  "Full",
  "Limited",
  "DeclaredOnly"
] as const;
export type TechnicalVisibility = (typeof TECHNICAL_VISIBILITIES)[number];

export const SEMANTIC_CLASSIFICATION_STATUSES = [
  "Classified",
  "Derived",
  "NeedsReview"
] as const;
export type SemanticClassificationStatus = (typeof SEMANTIC_CLASSIFICATION_STATUSES)[number];

export const SERVICE_KINDS = [
  "BusinessService",
  "ApplicationService",
  "TechnicalService",
  "SharedPlatformService"
] as const;
export type ServiceKind = (typeof SERVICE_KINDS)[number];

export const SERVICE_TIERS = ["Tier1", "Tier2", "Tier3", "Tier4"] as const;
export type ServiceTier = (typeof SERVICE_TIERS)[number];

export const SLO_CLASSES = ["Gold", "Silver", "Bronze", "Undefined"] as const;
export type SloClass = (typeof SLO_CLASSES)[number];

export const COMPONENT_TYPES = [
  "Language",
  "Runtime",
  "FrameworkLibrary",
  "Tool",
  "PlatformService",
  "ProductModule",
  "Other"
] as const;
export type ComponentType = (typeof COMPONENT_TYPES)[number];

export const SECURITY_CLASSIFICATIONS = ["Public", "Internal", "Confidential", "Restricted"] as const;
export type SecurityClassification = (typeof SECURITY_CLASSIFICATIONS)[number];

export const CONFIDENTIALITY_LEVELS = ["K1", "K2", "K3", "K4"] as const;
export type ConfidentialityLevel = (typeof CONFIDENTIALITY_LEVELS)[number];

export const INTEGRITY_LEVELS = ["R1", "R2", "R3", "R4"] as const;
export type IntegrityLevel = (typeof INTEGRITY_LEVELS)[number];

export const AVAILABILITY_LEVELS = ["T1", "T2", "T3", "T4"] as const;
export type AvailabilityLevel = (typeof AVAILABILITY_LEVELS)[number];

export const SERVICE_TYPES = [
  "REST_API",
  "gRPC",
  "GraphQL",
  "GraphQL_API",
  "SOAP",
  "EventTopic",
  "BatchQueue",
  "MCP_Tool",
  "Webhook",
  "FileTransfer"
] as const;
export type ServiceType = (typeof SERVICE_TYPES)[number];

export const ORGANISATION_TYPES = [
  "Myndighet",
  "Leverantor",
  "Kund",
  "Partner",
  "Koncernintern",
  "Offentlig",
  "Privat"
] as const;
export type OrganisationType = (typeof ORGANISATION_TYPES)[number];

export const CANONICAL_EDGE_TYPES = [
  "REALISES",
  "BELONGS_TO_DOMAIN",
  "BELONGS_TO",
  "EXPOSES_SERVICE",
  "CONSUMES_SERVICE",
  "COMMERCIALIZED_AS",
  "COMPOSED_OF",
  "INTEGRATES",
  "MASTERED_BY",
  "OWNED_BY",
  "OWNS",
  "OPERATES",
  "DEVELOPS",
  "SECURES",
  "SUPPORTS",
  "SUPPLIED_BY",
  "SUPPLIES",
  "MEMBER_OF",
  "EXPOSED_BY",
  "FLOWS_TO",
  "HOLDS_ROLE",
  "CHILD_OF",
  "PARENT_OF",
  "DEPENDS_ON",
  "RUNS_ON_VERSION",
  "HOSTED_ON",
  "TRANSPORTS",
  "MASTER_OF",
  "READS",
  "WRITES",
  "ACCESSES",
  "PERSISTS",
  "BACKS_UP",
  "USES_PRODUCT",
  "OPERATED_BY",
  "DEVELOPED_BY",
  "SECURED_BY",
  "INTEGRATED_BY",
  "SUPPORTED_BY",
  "SUPPORTS_CAPABILITY",
  "USES_INFORMATION",
  "SUPPORTED_BY_TECH",
  "APPLIES_TO",
  "SERVICE_VENDOR"
] as const;

export type CanonicalEdgeType = (typeof CANONICAL_EDGE_TYPES)[number];
export type EAEdgeType = CanonicalEdgeType;

import type { EANode, InformationNode, LeverantorNode } from "./entities";
export type {
  ApplikationNode,
  AvvikelseNode,
  BaseEANodeFields,
  DomainScopedEANode,
  EANode,
  EANodeByType,
  EANodeDraft,
  EANodeFieldName,
  FormagaNode,
  InformationNode,
  IntegrationNode,
  KomponentNode,
  LeverantorNode,
  LifecycleAndClassificationFields,
  LifecycleEANode,
  LifecycleOverrideFields,
  MultiTeamRoleFields,
  PersonNode,
  ProcessNode,
  ProduktNode,
  ProduktomradeNode,
  ProvenanceFields,
  QualitySealFields,
  ServiceNode,
  TeamNode,
  TeamOwnedEANode,
  TechnicalEANode
} from "./entities";
export {
  ALLOWED_NODE_FIELDS_BY_TYPE,
  isCandidateEANode,
  isDomainScopedEANode,
  isLifecycleEANode,
  isTeamOwnedEANode,
  isTechnicalEANode
} from "./entities";

/**
 * Returnerar kanonisk webbdomän för en Leverantor med bakåtkompatibel fallback till äldre `domain`-fält.
 */
export function resolveVendorDomain(
  node: Pick<LeverantorNode, "vendorDomain" | "domain"> | undefined | null
): string | undefined {
  if (!node) return undefined;
  return node.vendorDomain || node.domain;
}

export interface EAEdge {
  id: string;
  sourceId: string;
  targetId: string;
  type: CanonicalEdgeType;
  coupling?: number;
  contract?: string; // Kanoniskt engelskt fältnamn (#135)
  move?: string;     // Kanoniskt engelskt fältnamn (#135)
  kontrakt?: string; // Bakåtkompatibelt alias för contract
  drag?: string;     // Bakåtkompatibelt alias för move
  // S/L/Ä kvalificering för informationsåtkomst (Spår C - Issue #90)
  creates?: boolean;
  reads?: boolean;
  updates?: boolean;
  viaComponentIds?: string[];
}

export function resolveEdgeContract(
  edge: Pick<EAEdge, "contract" | "kontrakt"> | undefined | null
): string | undefined {
  if (!edge) return undefined;
  return edge.contract ?? edge.kontrakt;
}

export function resolveEdgeMove(
  edge: Pick<EAEdge, "move" | "drag"> | undefined | null
): string | undefined {
  if (!edge) return undefined;
  return edge.move ?? edge.drag;
}

export interface DerivedSecuritySummary {
  derivedSecurity: SecurityClassification | null;
  derivedConfidentiality: ConfidentialityLevel | null;
  handlesGdpr: boolean;
  hasArticle9: boolean;
  linkedInformationIds: string[];
  linkedInformationNames: string[];
}

const SECURITY_RANK: Record<SecurityClassification, number> = {
  Public: 1,
  Internal: 2,
  Confidential: 3,
  Restricted: 4
};

const CONF_LEVEL_RANK: Record<ConfidentialityLevel, number> = {
  K1: 1,
  K2: 2,
  K3: 3,
  K4: 4
};

const RANK_TO_SECURITY: Record<number, SecurityClassification> = {
  1: "Public",
  2: "Internal",
  3: "Confidential",
  4: "Restricted"
};

const RANK_TO_CONF: Record<number, ConfidentialityLevel> = {
  1: "K1",
  2: "K2",
  3: "K3",
  4: "K4"
};

export interface TreeInformationSecuritySummary {
  effectiveSecurity: SecurityClassification | null;
  effectiveConfidentiality: ConfidentialityLevel | null;
  handlesGdpr: boolean;
  hasArticle9: boolean;
  treeInfoIds: string[];
}

function buildInformationHierarchyMaps(
  nodes: readonly EANode[],
  edges: readonly EAEdge[]
): {
  infoById: Map<string, InformationNode>;
  parentByInfoId: Map<string, string>;
  childrenByInfoId: Map<string, Set<string>>;
} {
  const infoById = new Map<string, InformationNode>();
  for (const n of nodes) {
    if (n.type === "Information") infoById.set(n.id, n);
  }

  const parentByInfoId = new Map<string, string>();
  const childrenByInfoId = new Map<string, Set<string>>();
  const addLink = (childId: string, parentId: string): void => {
    if (!childId || !parentId || childId === parentId) return;
    if (!infoById.has(childId) || !infoById.has(parentId)) return;
    if (!parentByInfoId.has(childId)) {
      parentByInfoId.set(childId, parentId);
    }
    const set = childrenByInfoId.get(parentId) ?? new Set<string>();
    set.add(childId);
    childrenByInfoId.set(parentId, set);
  };

  for (const info of infoById.values()) {
    if (info.parentInformationId) addLink(info.id, info.parentInformationId);
  }
  for (const e of edges) {
    if (e.type === "CHILD_OF") addLink(e.sourceId, e.targetId);
    else if (e.type === "PARENT_OF") addLink(e.targetId, e.sourceId);
  }

  return { infoById, parentByInfoId, childrenByInfoId };
}

function collectVerticalInformationTreeIds(
  rootInfoId: string,
  parentByInfoId: ReadonlyMap<string, string>,
  childrenByInfoId: ReadonlyMap<string, ReadonlySet<string>>
): string[] {
  const treeIds = new Set<string>([rootInfoId]);

  let curr = parentByInfoId.get(rootInfoId);
  while (curr && !treeIds.has(curr)) {
    treeIds.add(curr);
    curr = parentByInfoId.get(curr);
  }

  const queue = [rootInfoId];
  while (queue.length > 0) {
    const id = queue.shift()!;
    for (const childId of childrenByInfoId.get(id) ?? []) {
      if (!treeIds.has(childId)) {
        treeIds.add(childId);
        queue.push(childId);
      }
    }
  }

  return Array.from(treeIds);
}

/**
 * Beräknar effektiv säkerhetsklassning för en Information-nod längs hela Information-trädet:
 * ärver miniminivå uppifrån föräldradomän och lyfter till high-water-mark från underliggande informationsmängder.
 */
export function resolveInformationTreeEffectiveSecurity(
  infoId: string,
  nodes: readonly EANode[],
  edges: readonly EAEdge[]
): TreeInformationSecuritySummary {
  const { infoById, parentByInfoId, childrenByInfoId } = buildInformationHierarchyMaps(nodes, edges);
  if (!infoById.has(infoId)) {
    return {
      effectiveSecurity: null,
      effectiveConfidentiality: null,
      handlesGdpr: false,
      hasArticle9: false,
      treeInfoIds: []
    };
  }

  const treeInfoIds = collectVerticalInformationTreeIds(infoId, parentByInfoId, childrenByInfoId);
  let maxRank = 0;
  let handlesGdpr = false;
  let hasArticle9 = false;

  for (const id of treeInfoIds) {
    const inf = infoById.get(id);
    if (!inf) continue;
    if (inf.gdpr === true) handlesGdpr = true;
    if (inf.article9Sensitive === true) hasArticle9 = true;
    const secRank = inf.security && inf.security in SECURITY_RANK ? SECURITY_RANK[inf.security] : 0;
    const confRank =
      inf.confidentiality && inf.confidentiality in CONF_LEVEL_RANK
        ? CONF_LEVEL_RANK[inf.confidentiality]
        : 0;
    const gdprFloor = inf.gdpr === true ? 3 : 0;
    const art9Floor = inf.article9Sensitive === true ? 4 : 0;
    maxRank = Math.max(maxRank, secRank, confRank, gdprFloor, art9Floor);
  }

  return {
    effectiveSecurity: maxRank > 0 ? RANK_TO_SECURITY[maxRank] : null,
    effectiveConfidentiality: maxRank > 0 ? RANK_TO_CONF[maxRank] : null,
    handlesGdpr,
    hasArticle9,
    treeInfoIds: treeInfoIds.sort((a, b) => a.localeCompare(b, "en"))
  };
}

/**
 * Härleder säkerhetsklassning (high-water-mark) för ett tekniskt objekt strikt från kopplade Information-noder
 * inklusive Information-hierarkin (föräldradomän -> informationsmängd).
 * Returnerar null vid avsaknad av informationskoppling (aldrig uppfunnen Public/K1, ADR 0025).
 */
export function deriveTechnicalObjectSecurity(
  objectId: string,
  nodes: readonly EANode[],
  edges: readonly EAEdge[]
): DerivedSecuritySummary {
  const nodeMap = new Map<string, EANode>(nodes.map(n => [n.id, n]));
  const infoMap = new Map<string, InformationNode>();
  const integrationIds = new Set<string>();

  for (const e of edges) {
    const otherId = e.sourceId === objectId ? e.targetId : e.targetId === objectId ? e.sourceId : null;
    if (!otherId) continue;
    const other = nodeMap.get(otherId);
    if (!other) continue;
    if (other.type === "Information") {
      infoMap.set(other.id, other);
    } else if (other.type === "Integration") {
      integrationIds.add(other.id);
    }
  }

  // 1-hopp via Integration -> TRANSPORTS / Information
  if (integrationIds.size > 0) {
    for (const e of edges) {
      if (integrationIds.has(e.sourceId)) {
        const tgt = nodeMap.get(e.targetId);
        if (tgt?.type === "Information") infoMap.set(tgt.id, tgt);
      }
      if (integrationIds.has(e.targetId)) {
        const src = nodeMap.get(e.sourceId);
        if (src?.type === "Information") infoMap.set(src.id, src);
      }
    }
  }

  const linkedInfos = Array.from(infoMap.values()).sort((a, b) => a.id.localeCompare(b.id, "en"));
  if (linkedInfos.length === 0) {
    return {
      derivedSecurity: null,
      derivedConfidentiality: null,
      handlesGdpr: false,
      hasArticle9: false,
      linkedInformationIds: [],
      linkedInformationNames: []
    };
  }

  let maxRank = 0;
  let handlesGdpr = false;
  let hasArticle9 = false;

  for (const inf of linkedInfos) {
    const treeSummary = resolveInformationTreeEffectiveSecurity(inf.id, nodes, edges);
    if (treeSummary.handlesGdpr) handlesGdpr = true;
    if (treeSummary.hasArticle9) hasArticle9 = true;
    const secRank =
      treeSummary.effectiveSecurity && treeSummary.effectiveSecurity in SECURITY_RANK
        ? SECURITY_RANK[treeSummary.effectiveSecurity]
        : 0;
    const confRank =
      treeSummary.effectiveConfidentiality && treeSummary.effectiveConfidentiality in CONF_LEVEL_RANK
        ? CONF_LEVEL_RANK[treeSummary.effectiveConfidentiality]
        : 0;
    maxRank = Math.max(maxRank, secRank, confRank);
  }

  return {
    derivedSecurity: maxRank > 0 ? RANK_TO_SECURITY[maxRank] : null,
    derivedConfidentiality: maxRank > 0 ? RANK_TO_CONF[maxRank] : null,
    handlesGdpr,
    hasArticle9,
    linkedInformationIds: linkedInfos.map(i => i.id),
    linkedInformationNames: linkedInfos.map(i => i.name)
  };
}

export interface GraphStoreAdapter {
  getGraph: () => Promise<{ nodes: EANode[]; edges: EAEdge[] }>;
  upsertNode: (node: EANode) => Promise<EANode>;
  deleteNode: (id: string) => Promise<void>;
  upsertEdge: (edge: EAEdge) => Promise<EAEdge>;
  deleteEdge: (id: string) => Promise<void>;
}
