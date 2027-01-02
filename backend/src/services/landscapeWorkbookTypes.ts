import type {
  ApplicationRole,
  ApplicationType,
  CapabilityCategory,
  ComponentType,
  CriticalityLevel,
  DeliveryModel,
  DeployModel,
  EAEdge,
  EANode,
  ProcessCategory,
  ServiceKind,
  TeamNode
} from "../../../shared";
import type { SubmitStructuralBatchInput } from "./proposalsEngine";

export type TrefoilTargetType = "Applikation" | "Service" | "Komponent";

export interface SystemClassificationTarget {
  targetType: TrefoilTargetType;
  applicationType?: ApplicationType;
  applicationRole?: ApplicationRole;
  serviceKind?: ServiceKind;
  componentType?: ComponentType;
  createCommercialProduct?: boolean;
  classificationComment?: string;
}

export interface SystemReviewRule {
  sourceId: string;
  proposedType: TrefoilTargetType;
  reason: string;
  excludeFromDirectGraph?: boolean;
  applicationRole?: ApplicationRole;
  serviceKind?: ServiceKind;
  componentType?: ComponentType;
}

export interface StaticTeamSpec {
  id: string;
  name: string;
  department?: string;
  teamType?: TeamNode["teamType"];
  description?: string;
  domainId?: string;
}

export interface LandscapeWorkbookProfile {
  profileName: string;
  unknownTokens?: string[];
  skipFirstColValues?: string[];
  defaultOwnerTeamId?: string;
  staticTeams?: StaticTeamSpec[];
  decisionLevelTeamMap?: Record<string, string>;
  domainsSheet?: {
    sheet: string;
    dataStartRow: number;
    idCol: string;
    nameCol: string;
    descriptionCol?: string;
    ownerCol?: string;
  };
  capabilitiesSheet?: {
    sheet: string;
    dataStartRow: number;
    idCol: string;
    nameCol: string;
    descriptionCol?: string;
    layerCol?: string;
    layerMap?: Record<string, { capabilityCategory: CapabilityCategory; domainCategory?: string }>;
  };
  capabilityDomainMatrix?: {
    sheet: string;
    colIdRow?: number;
    colNameRow: number;
    dataStartRow: number;
    rowIdCol: string;
    startCol: string;
    endCol: string;
    ownerCellValues: string[];
  };
  systemsSheet?: {
    sheet: string;
    dataStartRow: number;
    idCol: string;
    nameCol: string;
    typeCol?: string;
    hostingCol?: string;
    purposeCol?: string;
    statusCol?: string;
    ownerCol?: string;
    decisionLevelCol?: string;
    managerCol?: string;
    vendorCol?: string;
    ssoCol?: string;
    gdprCol?: string;
    usersCol?: string;
    annualCostTkrCol?: string;
    docUrlCol?: string;
    sourceCol?: string;
    commentCol?: string;
    externalIdCol?: string;
    externalNameCol?: string;
    internalVendorTokens?: string[];
    defaultTypeBySourceType: Record<string, SystemClassificationTarget>;
    typeOverridesBySourceId?: Record<string, SystemClassificationTarget>;
    reviewUnknownTypeRows?: boolean;
    reviewRules?: SystemReviewRule[];
    hostingMap?: Record<string, { deliveryModel?: DeliveryModel; deployModel?: DeployModel }>;
  };
  systemOrgMatrix?: {
    sheet: string;
    headerRow: number;
    dataStartRow: number;
    rowIdCol: string;
    unitColumns: Array<{ col: string; teamId: string; teamName: string }>;
    activeValues: string[];
    criticalValues: string[];
  };
  systemCapabilityMatrix?: {
    sheet: string;
    headerRow: number;
    dataStartRow: number;
    rowIdCol: string;
    startCol: string;
    endCol: string;
    truthyValues: string[];
  };
  integrationsSheet?: {
    sheet: string;
    dataStartRow: number;
    idCol: string;
    fromSystemCol: string;
    toSystemCol: string;
    directionCol?: string;
    methodCol?: string;
    frequencyCol?: string;
    toolCol?: string;
    ownerCol?: string;
    criticalityCol?: string;
    knownIssuesCol?: string;
    commentCol?: string;
  };
  informationSheet?: {
    sheet: string;
    dataStartRow: number;
    idCol: string;
    nameCol: string;
    definitionCol?: string;
    domainCol?: string;
    personalDataCol?: string;
    attributesCol?: string;
    treatmentCol?: string;
    commentCol?: string;
  };
  informationRelationsMatrix?: {
    sheet: string;
    headerRow: number;
    dataStartRow: number;
    rowIdCol: string;
    startCol: string;
    endCol: string;
  };
  workshopInformationSheet?: {
    sheet: string;
    dataStartRow: number;
    idCol: string;
    nameCol: string;
    definitionCol?: string;
    domainCol?: string;
    attributesCol?: string;
    commentCol?: string;
  };
  processMatrixSheet?: {
    sheet: string;
    parentGroupRow?: number;
    headerRow: number;
    dataStartRow: number;
    rowIdCol: string;
    rowNameCol?: string;
    startCol: string;
    endCol: string;
    processCategoryByGroup?: Record<string, ProcessCategory>;
    routeCellsToReviewQueue?: boolean;
  };
  systemInfoMatrixCheck?: {
    sheet: string;
    headerRow: number;
    dataStartRow: number;
    rowIdCol: string;
    startCol: string;
    endCol: string;
  };
  curatedSystemInfoProposals?: Array<{
    systemSourceId: string;
    infoName: string;
    rawEntityLabel: string;
    rationale: string;
    creates?: boolean;
    reads?: boolean;
    updates?: boolean;
    criticality?: CriticalityLevel;
  }>;
}

export interface LandscapeWorkbookAnomaly {
  code: string;
  sheet: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface LandscapeWorkbookPlanSummary {
  nodeCountsByType: Record<string, number>;
  edgeCountsByType: Record<string, number>;
  proposalCountsByKind: Record<string, number>;
  totalNodes: number;
  totalEdges: number;
  totalProposals: number;
  totalAnomalies: number;
  skippedRows: number;
}

export interface LandscapeWorkbookPlanResult {
  nodes: EANode[];
  edges: EAEdge[];
  structuralProposalItems: SubmitStructuralBatchInput["items"];
  anomalies: LandscapeWorkbookAnomaly[];
  summary: LandscapeWorkbookPlanSummary;
}

export interface LandscapeWorkbookBeforeCounts {
  graphNodes: number;
  graphEdges: number;
  proposals: number;
  preservedIamUsers?: number;
  preservedIamRoles?: number;
  preservedIamRoleGroups?: number;
}

export interface LandscapeWorkbookExecutionReport {
  dryRun: boolean;
  mode: "merge" | "replace_domain_keep_iam";
  summary: LandscapeWorkbookPlanSummary;
  anomalies: LandscapeWorkbookAnomaly[];
  beforeCounts?: LandscapeWorkbookBeforeCounts;
  applied?: {
    upsertedNodes: number;
    upsertedEdges: number;
    proposalBatchId: string | null;
    proposalsCreatedCount: number;
    clearedDomainTables: string[];
  };
}
