import {
  CHANGE_CATEGORIES,
  CUSTOM_REQUIREMENT_STATUSES,
  DECISION_SCOPES,
  DELIVERY_FORMS,
  DOCUMENT_KINDS,
  INITIATIVE_SCOPE_ANCHOR_TYPES,
  INITIATIVE_STEP_STATUSES,
  PROCUREMENT_TYPES,
  REQUIREMENT_PLAN_DEPENDENCIES,
  REQUIREMENT_SHARPNESS_TYPES,
  isHttpDocumentUrl,
  isInitiativeScopeAnchorType,
  type AssessmentValue,
  type ChangeCategory,
  type CustomRequirementRecord,
  type CustomRequirementStatus,
  type DecisionOptionObjectLink,
  type DecisionOptionRecord,
  type DecisionRecord,
  type DecisionScope,
  type DecisionStatus,
  type DeliveryForm,
  type DerivedImpactLage,
  type DocumentKind,
  type DocumentLinkRecord,
  type EAObjectType,
  type EvidenceConfidence,
  type EvidenceOrigin,
  type EvidenceSourceClass,
  type ImpactChangeType,
  type InitiativeImpactRow,
  type InitiativeOption,
  type InitiativeRecord,
  type InitiativeStepRecord,
  type InitiativeStepStatus,
  type LibraryRequirement,
  type ProcurementRecord,
  type ProcurementRequirementItem,
  type ProcurementType,
  type RequirementLibraryVersion,
  type RequirementPlanDependency,
  type RequirementSharpness,
  type ReviewedInternalObject,
  type VendorConcentrationWarningDto
} from "@shared";

export {
  CHANGE_CATEGORIES,
  CUSTOM_REQUIREMENT_STATUSES,
  DECISION_SCOPES,
  DELIVERY_FORMS,
  DOCUMENT_KINDS,
  INITIATIVE_SCOPE_ANCHOR_TYPES,
  INITIATIVE_STEP_STATUSES,
  PROCUREMENT_TYPES,
  REQUIREMENT_PLAN_DEPENDENCIES,
  REQUIREMENT_SHARPNESS_TYPES,
  isHttpDocumentUrl,
  isInitiativeScopeAnchorType
};

export type {
  AssessmentValue,
  ChangeCategory,
  CustomRequirementRecord,
  CustomRequirementStatus,
  DecisionOptionObjectLink,
  DecisionOptionRecord,
  DecisionRecord,
  DecisionScope,
  DecisionStatus,
  DeliveryForm,
  DerivedImpactLage,
  DocumentKind,
  DocumentLinkRecord,
  EAObjectType,
  EvidenceConfidence,
  EvidenceOrigin,
  EvidenceSourceClass,
  ImpactChangeType,
  InitiativeImpactRow,
  InitiativeOption,
  InitiativeRecord,
  InitiativeStepRecord,
  InitiativeStepStatus,
  LibraryRequirement,
  ProcurementRecord,
  ProcurementRequirementItem,
  ProcurementType,
  RequirementLibraryVersion,
  RequirementPlanDependency,
  RequirementSharpness,
  ReviewedInternalObject,
  VendorConcentrationWarningDto
};

export interface GraphNodeSummary {
  id: string;
  name: string;
  type: string;
  roleTitle?: string;
  description?: string;
}

export interface HydratedImpactRow extends InitiativeImpactRow {
  lage?: DerivedImpactLage;
}

export interface OptionMatrixCell {
  applies?: boolean;
  changeType?: string;
}

export interface OptionMatrixRow {
  objectId: string;
  objectName: string;
  objectType: string;
  perOption?: Record<string, OptionMatrixCell>;
}

export interface EnrichedInitiativeDetail extends Omit<InitiativeRecord, "impacts"> {
  impacts: HydratedImpactRow[];
  optionMatrix?: OptionMatrixRow[];
  conflictWarnings?: string[];
}

export interface DerivedCandidateItem {
  nodeId: string;
  name: string;
  type: string;
  viaNodeName?: string;
  viaRelation?: string;
  hop: number;
}

export interface DerivedImpactBfsResult {
  graphStrength?: {
    scorePct?: number;
    blindSpots?: string[];
  };
  derivedCandidates?: DerivedCandidateItem[];
}

export interface BoardPageOption {
  boardId: string;
  boardName: string;
  pageId: string;
  pageName: string;
  architectureState?: string;
}

export interface EnrichedDecisionItem {
  decision: DecisionRecord;
  revision: number;
  updatedAt: string;
  linkedInitiativeIds: string[];
  concentrationWarnings: VendorConcentrationWarningDto[];
}

export interface ProcurementSummaryListItem extends ProcurementRecord {
  requirementsCount?: number;
  requirementSelectionState?: string;
}

export interface ProcurementVersionNotice {
  currentVersionNumber: number;
  latestVersionNumber: number;
  summaryText: string;
}

export interface ProcurementDetailResponse extends ProcurementRecord {
  requirementSelectionState?: string;
  versionNotice?: ProcurementVersionNotice | null;
  concentrationWarnings?: VendorConcentrationWarningDto[];
  conflictGuard?: {
    selfAssessmentBlocked?: boolean;
    warnings?: string[];
  };
}

export interface MatrixEvidenceView {
  id: string;
  value?: AssessmentValue;
  varde?: AssessmentValue;
  source?: string;
  kalla?: string;
  quote?: string;
  citat?: string;
  sourceClass?: EvidenceSourceClass;
  kallklass?: EvidenceSourceClass;
  origin?: EvidenceOrigin;
  ursprung?: EvidenceOrigin;
}

export interface MatrixCellView {
  optionId: string;
  reviewedObjectId?: string;
  assessmentId?: string;
  value?: AssessmentValue;
  varde?: AssessmentValue;
  symbol?: string;
  status?: string | null;
  lage?: string | null;
  action?: string | null;
  atgard?: string | null;
  rationale?: string | null;
  motivering?: string | null;
  vsReference?: "Bättre" | "Sämre" | "Lika" | null;
  motReferens?: "Bättre" | "Sämre" | "Lika" | null;
  evidenceCount?: number;
  antalBelagg?: number;
  conflictingEvidence?: boolean;
  motstridiga?: boolean;
  belaggVarden?: string[];
  evidence?: MatrixEvidenceView[];
  belagg?: MatrixEvidenceView[];
}

export interface MatrixAlternativeColumn {
  columnKind?: "option" | "reviewedObject";
  reviewedObjectId?: string;
  objectType?: string;
  id: string;
  name: string;
  isReference?: boolean;
  sourceClassSummary?: string;
  kallklassSummary?: string;
  vsReference?: { better: number; worse: number; equal: number; incomparable: number } | null;
  summary?: { mustUnknownCount?: number };
  summa?: { skallObekraftade?: number };
}

export interface MatrixRequirementRow {
  requirementId: string;
  key?: string;
  title: string;
  sheet: string;
  area?: string;
  requirementType?: RequirementSharpness;
  typ?: RequirementSharpness;
  weight?: number;
  planDependency?: RequirementPlanDependency;
  isDriver?: boolean;
  acceptanceCriterion?: string;
  cells: MatrixCellView[];
}

export interface MatrixObservationItem {
  kind?: string;
  typ?: string;
  text: string;
}

export interface DecisionComparisonMatrixResponse {
  decisionId: string;
  decisionTitle: string;
  procurementId: string;
  procurementTitle: string;
  requirementSelectionState?: string;
  referenceOptionId?: string | null;
  referensAlternativId?: string | null;
  observations?: MatrixObservationItem[];
  iakttagelser?: MatrixObservationItem[];
  alternatives: MatrixAlternativeColumn[];
  rows: MatrixRequirementRow[];
}

export function formatPlanDependencyLabel(dep?: RequirementPlanDependency | null): string {
  if (dep === "Included") return "Ingår";
  if (dep === "AddOn") return "Tillägg";
  if (dep === "Unknown") return "Okänt";
  return "";
}

export function formatCustomReqStatusLabel(status?: CustomRequirementStatus | null): string {
  if (status === "Proposed") return "Föreslaget";
  if (status === "InCatalog") return "I katalogen";
  if (status === "Retired") return "Avfört";
  return "Lokalt";
}
