import type { EAObjectType } from "./metamodel";

export const DECISION_SCOPES = [
  "Architecture",
  "Scenario",
  "Initiative",
  "ProcurementGoNoGo",
  "ProcurementSelection"
] as const;
export type DecisionScope = (typeof DECISION_SCOPES)[number];

export const DECISION_STATUSES = ["Utredning", "Beslutat", "Avbrutet"] as const;
export type DecisionStatus = (typeof DECISION_STATUSES)[number];

export const DELIVERY_FORMS = ["SaaS", "Egen drift", "On-prem"] as const;
export type DeliveryForm = (typeof DELIVERY_FORMS)[number];

export const INITIATIVE_LEVELS = ["Kampanj", "Slag"] as const;
export type InitiativeLevel = (typeof INITIATIVE_LEVELS)[number];

export const INITIATIVE_STATUSES = [
  "Idé",
  "Utredning",
  "Beslutad",
  "Pågående",
  "Genomförd",
  "Avbruten"
] as const;
export type InitiativeStatus = (typeof INITIATIVE_STATUSES)[number];

export const INITIATIVE_STEP_STATUSES = ["Planerad", "Pågående", "Klar"] as const;
export type InitiativeStepStatus = (typeof INITIATIVE_STEP_STATUSES)[number];

export const INITIATIVE_SCOPE_ANCHOR_TYPES = [
  "Formaga",
  "Information",
  "Process",
  "Produktomrade"
] as const;
export type InitiativeScopeAnchorType = (typeof INITIATIVE_SCOPE_ANCHOR_TYPES)[number];

export const IMPACT_CHANGE_TYPES = [
  "Införs",
  "Förändras",
  "Avvecklas",
  "Tar över",
  "Ej påverkad"
] as const;
export type ImpactChangeType = (typeof IMPACT_CHANGE_TYPES)[number];

export const CHANGE_CATEGORIES = [
  "Nybyggnation",
  "Konfiguration",
  "Integration",
  "Datamigrering",
  "Licensavveckling",
  "Kontraktsändring",
  "Masterskap"
] as const;
export type ChangeCategory = (typeof CHANGE_CATEGORIES)[number];

export const DERIVED_IMPACT_LAGEN = ["Gäller", "Villkorad", "Bortvald"] as const;
export type DerivedImpactLage = (typeof DERIVED_IMPACT_LAGEN)[number];

export const INITIATIVE_ROLES = [
  "Initiativägare",
  "Lösningsarkitekt",
  "Kravställare",
  "Granskare_P25",
  "Leverantörskontakt"
] as const;
export type InitiativeRoleKind = (typeof INITIATIVE_ROLES)[number];

export const P25_REVIEW_STATUSES = ["Ej prövad", "Godkänd", "Återremitterad"] as const;
export type P25ReviewStatus = (typeof P25_REVIEW_STATUSES)[number];

export const DOCUMENT_KINDS = ["Behovsanalys", "RFI", "Svar", "Rapport", "Ovrigt"] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export const REQUIREMENT_SHARPNESS_TYPES = ["Skall", "Bör", "Redogör"] as const;
export type RequirementSharpness = (typeof REQUIREMENT_SHARPNESS_TYPES)[number];
export type ProcurementReqType = RequirementSharpness;

export const REQUIREMENT_PLAN_DEPENDENCIES = ["Included", "AddOn", "Unknown"] as const;
export type RequirementPlanDependency = (typeof REQUIREMENT_PLAN_DEPENDENCIES)[number];

export const CUSTOM_REQUIREMENT_STATUSES = [
  "Local",
  "Proposed",
  "InCatalog",
  "Retired"
] as const;
export type CustomRequirementStatus = (typeof CUSTOM_REQUIREMENT_STATUSES)[number];

export const KRAVURVAL_STATES = ["Utkast", "Fryst", "Granskat"] as const;
export type KravurvalState = (typeof KRAVURVAL_STATES)[number];

export const PROCUREMENT_TYPES = [
  "SaaS-upphandling",
  "Intern prövning",
  "Hybrid utvärdering"
] as const;
export type ProcurementType = (typeof PROCUREMENT_TYPES)[number];

export const PROCUREMENT_SHEETS = [
  "1 Baskrav",
  "2 Funktionella krav",
  "3 Leverans- & SaaS-krav"
] as const;
export type ProcurementSheetName = (typeof PROCUREMENT_SHEETS)[number];

export const ASSESSMENT_VALUES = [
  "Uppfyllt",
  "Delvis",
  "Ej uppfyllt",
  "Okänt",
  "Ej bedömt"
] as const;
export type AssessmentValue = (typeof ASSESSMENT_VALUES)[number];

export const ASSESSMENT_LAGEN = ["Föreslaget", "Bekräftat"] as const;
export type AssessmentLage = (typeof ASSESSMENT_LAGEN)[number];

export const ASSESSMENT_ATGARDER = ["RFI-fråga", "Uteslutning"] as const;
export type AssessmentAtgard = (typeof ASSESSMENT_ATGARDER)[number];

export const EVIDENCE_CONFIDENCES = ["Hög", "Medel", "Låg"] as const;
export type EvidenceConfidence = (typeof EVIDENCE_CONFIDENCES)[number];

export const EVIDENCE_SOURCE_CLASSES = ["Oberoende", "Leverantörens", "Egen"] as const;
export type EvidenceSourceClass = (typeof EVIDENCE_SOURCE_CLASSES)[number];

export const EVIDENCE_ORIGINS = [
  "Sondering",
  "RFI",
  "Demo",
  "Befintligt avtal",
  "Egen prövning",
  "Självbedömning",
  "EntraIngest"
] as const;
export type EvidenceOrigin = (typeof EVIDENCE_ORIGINS)[number];

const IMPACT_CHANGE_ALIAS_MAP: Record<string, ImpactChangeType> = {
  "Införs": "Införs",
  Add: "Införs",
  New: "Införs",
  "Förändras": "Förändras",
  Modify: "Förändras",
  Change: "Förändras",
  "Avvecklas": "Avvecklas",
  Retire: "Avvecklas",
  Decommission: "Avvecklas",
  "Tar över": "Tar över",
  TakeOver: "Tar över",
  "Ej påverkad": "Ej påverkad",
  Unchanged: "Ej påverkad"
};

export function normalizeImpactChangeType(raw: string): ImpactChangeType {
  const trimmed = raw.trim();
  const mapped = IMPACT_CHANGE_ALIAS_MAP[trimmed];
  if (!mapped) {
    throw new Error(`Ogiltig förändringstyp för initiativpåverkan: '${raw}'.`);
  }
  return mapped;
}

export function normalizeDecisionStatus(raw?: string): DecisionStatus {
  const trimmed = (raw ?? "").trim();
  if (trimmed === "Beslutat") return "Beslutat";
  if (trimmed === "Avbrutet") return "Avbrutet";
  return "Utredning";
}

export function isInitiativeScopeAnchorType(value: string): value is InitiativeScopeAnchorType {
  return (INITIATIVE_SCOPE_ANCHOR_TYPES as readonly string[]).includes(value);
}

export function isHttpDocumentUrl(url: string): boolean {
  return /^https?:\/\/\S+$/i.test(url.trim());
}

export interface DecisionOptionObjectLink {
  objectId: string;
  objectType: EAObjectType;
  roleNote?: string;
}

export interface DecisionCriterionRecord {
  key: string;
  name: string;
}

export interface DecisionOptionCriterionScore {
  criterionKey: string;
  score: number;
  motivering: string;
}

export interface DecisionOptionRecord {
  id: string;
  name: string;
  deliveryForm?: DeliveryForm;
  summary?: string;
  description?: string;
  estimatedTcoSekPerYear?: number;
  estimatedMonths?: number;
  targetObjectId?: string;
  vendorId?: string;
  objectLinks?: DecisionOptionObjectLink[];
  isRecommended?: boolean;
  isApproved?: boolean;
  conflictAffected?: boolean;
  isReference?: boolean;
  bedomningar?: DecisionOptionCriterionScore[];
}

export interface DecisionRecord {
  id: string;
  title: string;
  question: string;
  decisionScope: DecisionScope;
  status: DecisionStatus;
  decidedOptionId?: string;
  decidedBy?: string;
  decidedAt?: string;
  rationale?: string;
  capabilityIds?: string[];
  criteria?: DecisionCriterionRecord[];
  options: DecisionOptionRecord[];
  linkedInitiativeIds?: string[];
  documentLinks?: DocumentLinkRecord[];
}

export interface ScenarioAlternativeView {
  id: string;
  name: string;
  description: string;
  isRecommended: boolean;
  isApproved: boolean;
  deliveryForm?: DeliveryForm;
  vendorId?: string;
  targetObjectId?: string;
  bedomningar: DecisionOptionCriterionScore[];
}

export interface ScenarioDecisionView {
  id: string;
  title: string;
  question: string;
  status: DecisionStatus | "Under utredning";
  criteria: DecisionCriterionRecord[];
  alternatives: ScenarioAlternativeView[];
}

export interface ScenarioRecord {
  id: string;
  name: string;
  description: string;
  background?: string;
  status: string;
  affectedSystems?: string[];
  decisionIds?: string[];
  decisions?: ScenarioDecisionView[];
}

export interface InitiativeOption {
  id: string;
  name: string;
  deliveryForm: DeliveryForm;
  summary: string;
  estimatedTcoSekPerYear: number;
  estimatedMonths: number;
  isRecommended?: boolean;
}

export interface InitiativeStepRecord {
  id: string;
  initiativeId: string;
  sortOrder: number;
  title: string;
  description?: string;
  status: InitiativeStepStatus;
  startDate?: string;
  targetDate?: string;
  eaBoardPageId?: string;
}

export interface InitiativeScopeAnchorRecord {
  anchorId: string;
  anchorType: InitiativeScopeAnchorType;
}

export interface InitiativeImpactRow {
  id: string;
  objectId: string;
  objectName: string;
  objectType: string;
  changeType: ImpactChangeType;
  changeCategories: ChangeCategory[];
  stepId?: string;
  optionId?: string;
  optionIds?: string[];
  replacesObjectId?: string;
  hasMastershipChange?: boolean;
  informationId?: string;
  rationale?: string;
}

export interface InitiativeRoleAssignment {
  id: string;
  personId: string;
  personName: string;
  role: InitiativeRoleKind;
  conflictDeclared: boolean;
  conflictNote?: string;
}

export interface FrozenBaselineItem {
  reqId: string;
  sourceType: "Härledd" | "Bibliotek" | "Manuell";
  area: string;
  title: string;
  requirementText: string;
  mustOrShould: RequirementSharpness;
  weight?: 1 | 2 | 3 | 4 | 5;
  planDependency?: RequirementPlanDependency;
  rationaleOrOrigin: string;
}

export interface FrozenRequirementBaseline {
  baselineVersion: number;
  frozenAt: string;
  frozenBy: string;
  deliveryForm: DeliveryForm;
  libraryVersionNumber: number;
  sha256Hash: string;
  items: FrozenBaselineItem[];
}

export interface P25ReviewDecision {
  status: P25ReviewStatus;
  reviewerPersonId?: string;
  reviewerName?: string;
  decidedAt?: string;
  comment?: string;
}

export interface DocumentLinkRecord {
  id: string;
  title: string;
  documentKind: DocumentKind;
  url: string;
  initiativeId?: string;
  decisionId?: string;
  addedBy: string;
  addedAt: string;
}

export interface InitiativeRecord {
  id: string;
  name: string;
  level: InitiativeLevel;
  parentInitiativeId?: string;
  description: string;
  effectGoals?: string;
  status: InitiativeStatus;
  startQuarter?: string;
  endQuarter?: string;
  ownerTeamId?: string;
  scopeAnchorIds: string[];
  primaryDecisionId?: string;
  decisionIds?: string[];
  options: InitiativeOption[];
  selectedOptionId?: string;
  steps?: InitiativeStepRecord[];
  impacts: InitiativeImpactRow[];
  roles: InitiativeRoleAssignment[];
  selectedLibraryReqIds: string[];
  frozenBaselines: FrozenRequirementBaseline[];
  p25Review: P25ReviewDecision;
  documentLinks?: DocumentLinkRecord[];
}

export interface LibraryRequirement {
  id: string;
  area: string;
  title: string;
  requirementText: string;
  mustOrShould: RequirementSharpness;
  weight?: 1 | 2 | 3 | 4 | 5;
  planDependency?: RequirementPlanDependency;
  previousReqId?: string;
  deliveryForms?: DeliveryForm[];
  equivalents?: string[];
  leveransformer: DeliveryForm[];
  motsvarigheter: string[];
  aiScreenable: boolean;
  verificationEvidence: string;
  aiPromptHint: string;
  disqualifyingIfMissing: boolean;
}

export interface RequirementLibraryVersion {
  versionNumber: number;
  versionLabel: string;
  publishedAt: string;
  publishedBy: string;
  immutable: true;
  changeSummary: string;
  requirements: LibraryRequirement[];
}

export interface CustomRequirementRecord {
  id: string;
  initiativeId?: string;
  area: string;
  title: string;
  requirementText: string;
  mustOrShould: RequirementSharpness;
  status?: CustomRequirementStatus;
  catalogReqId?: string;
  weight?: 1 | 2 | 3 | 4 | 5;
  planDependency?: RequirementPlanDependency;
  deliveryForms?: DeliveryForm[];
  leveransformer: DeliveryForm[];
  createdBy: string;
  createdAt: string;
}

export interface ProcurementRequirementItem {
  id: string;
  source: "Bibliotek" | "Härledd" | "Manuell";
  key?: string;
  title: string;
  sheet: ProcurementSheetName;
  area: string;
  requirementText: string;
  catalogType?: RequirementSharpness;
  requirementType?: ProcurementReqType;
  typeChanged?: boolean;
  typeOverrideRationale?: string;
  catalogTyp?: RequirementSharpness;
  typ: ProcurementReqType;
  typChanged: boolean;
  typMotivering?: string;
  weight?: 1 | 2 | 3 | 4 | 5;
  planDependency?: RequirementPlanDependency;
  comment?: string;
  isDriver: boolean;
  acceptanceCriterion?: string;
}

export interface ReviewedInternalObject {
  objectId: string;
  objectName: string;
  objectType: string;
  triggerReason: string;
  addedAt: string;
}

export interface ProcurementDecisionGate {
  id: string;
  gateKind: "GoNoGo" | "Val";
  title: string;
  status: DecisionStatus;
  selectedOptionId?: string;
  decidedBy?: string;
  decidedAt?: string;
  options: DecisionOptionRecord[];
}

export interface ProcurementAuditEvent {
  timestamp: string;
  event: string;
  actor: string;
  source: string;
  comment?: string;
}

export interface ProcurementRecord {
  id: string;
  initiativeId: string;
  title: string;
  type: ProcurementType;
  description: string;
  createdAt: string;
  createdBy: string;
  libraryVersionNumber: number;
  stayedAtVersionBefore?: number;
  versionDecisionRationale?: string;
  kravurvalState: KravurvalState;
  frozenAt?: string;
  frozenBy?: string;
  reviewedAt?: string;
  reviewedBy?: string;
  selectedImpactIds: string[];
  selectedCapabilityIds: string[];
  requirements: ProcurementRequirementItem[];
  reviewedObjects: ReviewedInternalObject[];
  goNoGoDecision: ProcurementDecisionGate;
  valDecision: ProcurementDecisionGate;
  events: ProcurementAuditEvent[];
}

export interface AssessmentEvidenceItem {
  id: string;
  varde: AssessmentValue;
  kalla: string;
  citat?: string;
  url?: string;
  datum?: string;
  konfidens: EvidenceConfidence;
  ursprung: EvidenceOrigin;
  kallklass: EvidenceSourceClass;
  registeredAt: string;
}

export interface StoredCellAssessment {
  id: string;
  procurementId: string;
  decisionId: string;
  optionId: string;
  reviewedObjectId?: string;
  requirementId: string;
  varde: AssessmentValue;
  lage: AssessmentLage;
  atgard?: AssessmentAtgard;
  motivering?: string;
  bedomdAv?: string;
  bedomdAt?: string;
  bekraftadAv?: string;
  bekraftadAt?: string;
  nyaBelaggEfterBekraftelse: number;
  belagg: AssessmentEvidenceItem[];
}

export interface MarketSoundingRecord {
  id: string;
  procurementId: string;
  decisionId?: string;
  optionName: string;
  vendorName: string;
  legalName?: string;
  vendorDomain?: string;
  parentVendorId?: string;
  infraOwnerId?: string;
  status: string;
  note?: string;
  sourceUrl?: string;
  assessmentCount?: number;
  createdAt: string;
}
