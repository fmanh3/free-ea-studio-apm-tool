import type {
  ArchitectureState,
  CapabilityCategory,
  CapabilityPerspective,
  ConfidentialityLevel,
  CriticalityLevel,
  EAObjectType,
  QualityExceptionScope,
  SecurityClassification,
  TimeAction
} from "./metamodel";

export type QuestionStatusDto = "Besvaras" | "Delvis" | "Blockerad" | "Inte byggd" | "Utanför modellen";

export interface QuestionSummaryDto {
  id: string;
  themeId: string;
  themeName: string;
  text: string;
  personas: string[];
  personaNames: string[];
  status: QuestionStatusDto;
  targetTab: string | null;
  subTab: string | null;
  description: string;
  note: string | null;
  coveragePct: number | null;
  dependency: { objectType: EAObjectType; fieldName: string } | null;
  apiEndpoint: string | null;
}

export interface LeverageRecommendationDto {
  rank: number;
  objectType: EAObjectType;
  fieldName: string;
  label: string;
  coveragePct: number;
  objectsNeededFor50Pct: number;
  blockedOrPartialQuestionsCount: number;
  dependentQuestionIds: string[];
  dependentQuestionTexts: string[];
  missingObjectIds: string[];
  missingObjectNames: string[];
}

export type DataQualityCategoryDto =
  | "Kontraktsbrott"
  | "Beslutsunderlag"
  | "Tillit"
  | "Intetsägande"
  | "Kända undantag"
  | "Ok";

export type PriorityActionClassDto =
  | "Kontraktsbrott"
  | "UtsvultenVy"
  | "PartielltBeslutsunderlag"
  | "Tillit"
  | "Intetsägande";

export interface FieldLeverageEntryDto {
  objectType: EAObjectType;
  fieldName: string;
  label: string;
  isMust: boolean;
  totalEligible: number;
  filledValid: number;
  unknownCount?: number;
  missingCount: number;
  placeholderCount: number;
  distinctValuesCount?: number;
  dominantValue?: string;
  coveragePct: number;
  objectsNeededFor50Pct: number;
  category: DataQualityCategoryDto | string;
  missingObjectIds: string[];
  missingObjectNames: string[];
  totalDependentQuestionsCount: number;
  unlockedQuestionsCount: number;
  unlockedQuestions: Array<{ id: string; text: string; status: QuestionStatusDto }>;
}

export interface PriorityActionDto extends FieldLeverageEntryDto {
  unknownCount: number;
  distinctValuesCount: number;
  category: DataQualityCategoryDto;
  rank: number;
  priorityClass: PriorityActionClassDto;
  priorityClassLabel: string;
  explorerCondition: ExplorerFieldCondition;
  explorerUrlQuery: string;
}

export interface TrustProfileDto {
  objectType: EAObjectType;
  displayName: string;
  total: number;
  missingSourceOfTruth: number;
  missingSourceRef: number;
  missingLastVerifiedAt: number;
  staleVerificationCount: number;
  lowConfidenceCount: number;
  missingConfidenceCount: number;
  inferredCount: number;
  placeholderOwnerCount: number;
  noOwnerCount: number;
  withoutOwner: number;
  placeholderOwner: number;
  unconfirmed: number;
  staleConfirmation: number;
}

export interface KnownQualityExceptionDto {
  id: string;
  objectType: EAObjectType;
  fieldName: string;
  label: string;
  reason: string;
  scopeDescription: string;
  acceptedBy: string;
  acceptedAt: string;
  affectedCount: number;
  totalEligible: number;
}

export interface PlaceholderOwnerAnomalyDto {
  objectId: string;
  objectName: string;
  objectType: EAObjectType;
  fieldName: string;
  rawValue: string;
  reason: string;
}

export interface ComponentBreakdownHygieneDto {
  totalTechnicalApps: number;
  exemptSaasOrReviewedCount: number;
  missingBreakdownIds: string[];
  missingBreakdownNames: string[];
}

export interface DataQualityReportDto {
  generatedAt: string;
  thresholdPct: number;
  totalObjectsCount: number;
  contractViolationsCount: number;
  decisionGapsCount: number;
  trustGapsCount: number;
  meaninglessFieldsCount: number;
  knownExceptionsCount: number;
  highLeverageFieldsCount: number;
  placeholderAnomalies: PlaceholderOwnerAnomalyDto[];
  componentHygiene: ComponentBreakdownHygieneDto;
  trustProfile: TrustProfileDto[];
  knownExceptions: KnownQualityExceptionDto[];
  qualityExceptions?: QualityExceptionDto[];
  priorityActions: PriorityActionDto[];
  leverageActionList: FieldLeverageEntryDto[];
  allFieldMeasurements: FieldLeverageEntryDto[];
  templatesCount: number;
  informationHierarchy?: {
    totalNodes: number;
    unassessedTriStateCount: number;
    nodesWithUnassessedFlagsCount: number;
  };
}

export interface VendorConcentrationWarningDto {
  kind: "Koncerngemenskap" | "Delad infrastrukturägare";
  sharedEntityId: string;
  sharedEntityName: string;
  affectedOptionIds: string[];
  affectedOptionNames: string[];
  warningText: string;
}

export type AssessmentValueDto = "Uppfyllt" | "Delvis" | "Ej uppfyllt" | "Okänt" | "Ej bedömt";
export type EvidenceSourceClassDto = "Oberoende" | "Leverantörens" | "Egen";

export interface TechnicalRelationReviewDto {
  objectId: string;
  objectType: "Applikation" | "Service" | "Komponent";
  fingerprint: string;
  reviewedBy: string;
  reviewedAt: string;
  note: string | null;
}

export type ExplorerFieldCondition = "empty" | "notempty" | "equals" | "contains";

export type RelationReviewState = "NotReviewed" | "Current" | "Changed";

export interface TechnicalRelationReviewStatusDto {
  status: RelationReviewState;
  statusLabel: string;
  currentFingerprint: string;
  savedFingerprint: string | null;
  reviewedBy?: string;
  reviewedAt?: string;
  note?: string | null;
}

export interface ExplorerListItemDto {
  id: string;
  type: EAObjectType;
  typeLabel: string;
  name: string;
  description: string;
  externalKey?: string;
  ownerTeamId?: string;
  ownerTeamName?: string;
  domainId?: string;
  domainName?: string;
  architectureState?: string;
  portfolioAction?: string;
  operationalState?: string;
  lifecycleState?: string;
  workState?: string;
  deliveryModel?: string;
  deployModel?: string;
  technicalControl?: string;
  sourceOfTruth?: string;
  evidenceLevel?: string;
  confidence?: number;
  lastVerifiedAt?: string;
  derivedSecurity?: {
    derivedSecurity: string | null;
    derivedConfidentiality: string | null;
    handlesGdpr: boolean;
    hasArticle9: boolean;
    linkedInformationNames: string[];
  } | null;
  relationCount: number;
  filteredFieldValue?: string;
}

export interface ExplorerSearchResponseDto {
  generatedAt: string;
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  typeCounts: Record<string, number>;
  items: ExplorerListItemDto[];
}

export interface ObjectDetailAttributeDto {
  fieldName: string;
  label: string;
  section: string;
  valueType: string;
  rawValue: unknown;
  displayValue: string;
  isEmpty: boolean;
  helpText: string;
  resolvedReferenceId?: string;
  resolvedReferenceType?: EAObjectType;
}

export interface ObjectDetailSectionDto {
  section: string;
  attributes: ObjectDetailAttributeDto[];
}

export interface ObjectRelationTargetDto {
  edgeId: string;
  targetId: string;
  targetName: string;
  targetType: EAObjectType;
  contract?: string;
}

export interface ObjectRelationGroupDto {
  edgeType: string;
  edgeLabel: string;
  direction: "outgoing" | "incoming";
  count: number;
  targets: ObjectRelationTargetDto[];
}

export interface ObjectDetailResponseDto {
  id: string;
  type: EAObjectType;
  typeLabel: string;
  name: string;
  description: string;
  sections: ObjectDetailSectionDto[];
  derivedSecurity: {
    derivedSecurity: string | null;
    derivedConfidentiality: string | null;
    handlesGdpr: boolean;
    hasArticle9: boolean;
    linkedInformationIds: string[];
    linkedInformationNames: string[];
  } | null;
  relationGroups: ObjectRelationGroupDto[];
  relationReview?: TechnicalRelationReviewStatusDto | null;
}

export interface BulkSetFieldRequestDto {
  objectIds: string[];
  fieldName: string;
  value: unknown;
  overwriteExisting?: boolean;
}

export interface BulkSetFieldResponseDto {
  fieldName: string;
  updatedCount: number;
  skippedNotEmptyCount: number;
  updatedObjectIds: string[];
  skippedObjectIds: string[];
}

export interface TechnicalPortfolioCapabilityRefDto {
  id: string;
  name: string;
  level: number;
  direct: boolean;
  viaCapabilityName?: string;
}

export interface TechnicalPortfolioRefDto {
  id: string;
  name: string;
  version?: string;
}

export interface TechnicalPortfolioItemDto {
  id: string;
  type: "Applikation" | "Service" | "Komponent";
  typeLabel: string;
  name: string;
  description: string;
  externalKey?: string;
  ownerTeamId?: string;
  ownerTeamName?: string;
  domainId?: string;
  domainName?: string;
  commercialProductId?: string;
  commercialProductName?: string;
  applicationRole?: string;
  deliveryModel?: string;
  deployModel?: string;
  technicalControl?: string;
  architectureState?: string;
  portfolioAction?: string;
  operationalState?: string;
  lifecycleState?: string;
  workState?: string;
  directCapabilities: TechnicalPortfolioCapabilityRefDto[];
  inheritedCapabilities: TechnicalPortfolioCapabilityRefDto[];
  allCapabilitiesCount: number;
  composedOfComponents: TechnicalPortfolioRefDto[];
  dependsOnComponents: TechnicalPortfolioRefDto[];
  exposedServices: TechnicalPortfolioRefDto[];
  consumedServices: TechnicalPortfolioRefDto[];
  derivedSecurity: string | null;
  relationReview: TechnicalRelationReviewStatusDto;
}

export interface TechnicalPortfolioResponseDto {
  generatedAt: string;
  summary: {
    totalCount: number;
    byType: {
      Applikation: number;
      Service: number;
      Komponent: number;
    };
    withCapabilitiesCount: number;
    withoutCapabilitiesCount: number;
    relationsNeedsAttentionCount: number;
    relationsCurrentCount: number;
  };
  items: TechnicalPortfolioItemDto[];
}

export interface WsTicketResponseDto {
  ticket: string;
  expiresInMs: number;
}

export type CapabilityCoverageStatusDto = "covered" | "phase_out_risk" | "uncovered";

export type TechnicalLifecycleRiskLevelDto =
  | "Utgången (EOL)"
  | "Inom 6 mån"
  | "Okänd"
  | "Inom 12 mån"
  | "Inom 24 mån"
  | "Aktivt stöd"
  | "Ej spårad";

export interface CalculatedObjectLifecycleDto {
  objectId: string;
  objectName: string;
  objectType: "Applikation" | "Service" | "Komponent" | "Produkt";
  calculatedAction: TimeAction;
  calculatedState: ArchitectureState;
  calculationReasons: string[];
  storedAction: TimeAction | null;
  storedState: ArchitectureState | null;
  effectiveAction: TimeAction;
  effectiveState: ArchitectureState;
  isActionOverridden: boolean;
  isStateOverridden: boolean;
  isOverridden: boolean;
  overrideReason: string | null;
  overrideBy: string | null;
  overrideAt: string | null;
  technicalLifecycleRisk?: TechnicalLifecycleRiskLevelDto | null;
}

export interface CapabilityTimeDistributionDto {
  totalCount: number;
  investCount: number;
  tolerateCount: number;
  migrateCount: number;
  eliminateCount: number;
  investPct: number;
  toleratePct: number;
  migratePct: number;
  eliminatePct: number;
  overriddenCount: number;
}

export interface CapabilityRealiserDetailDto extends CalculatedObjectLifecycleDto {
  edgeId: string | null;
  isInherited: boolean;
  inheritedFromCapabilityId: string | null;
  inheritedFromCapabilityName: string | null;
  criticality: CriticalityLevel | null;
  techDebt: CriticalityLevel | null;
  annualTcoSek: number | null;
  ownerTeamId: string | null;
  ownerTeamName: string | null;
}

export interface CapabilityUnmappedFindingDto {
  id: string;
  capabilityId: string;
  unmappedSourceName: string;
  note: string | null;
  isInherited: boolean;
  inheritedFromCapabilityId: string | null;
  inheritedFromCapabilityName: string | null;
  updatedAt?: string;
}

export interface CapabilityTeamLinkDto {
  teamId: string;
  teamName: string;
  teamType: string | null;
  relationType: "OWNED_BY" | "SUPPORTED_BY" | "SUPPORTS";
  edgeId: string | null;
  isInherited: boolean;
  inheritedFromCapabilityId: string | null;
  inheritedFromCapabilityName: string | null;
}

export interface CapabilityMapNodeDto {
  id: string;
  name: string;
  description: string;
  code: string | null;
  perspective: CapabilityPerspective;
  capabilityCategory: CapabilityCategory | null;
  level: number;
  parentId: string | null;
  domainId: string | null;
  domainName: string | null;
  strategicType: string | null;
  criticality: CriticalityLevel | null;
  maturityNow: number | null;
  maturityTarget: number | null;
  maturityGap: number;
  maturityNote: string | null;
  isDraft: boolean;
  downtimeImpactPerHourSek: number | null;
  impactNote: string | null;
  businessOwnerPersonId: string | null;
  businessOwnerName: string | null;
  coverageStatus: CapabilityCoverageStatusDto;
  directRealiserCount: number;
  inheritedRealiserCount: number;
  totalRealiserCount: number;
  realisingAppCount: number;
  consolidationCandidate: boolean;
  timeDistribution: CapabilityTimeDistributionDto;
  realisers: CapabilityRealiserDetailDto[];
  unmappedFindings: CapabilityUnmappedFindingDto[];
  unmappedFindingsCount: number;
  teams: CapabilityTeamLinkDto[];
  children: CapabilityMapNodeDto[];
}

export interface CapabilityMapReportDto {
  generatedAt: string;
  totalCapabilities: number;
  businessCapabilitiesCount: number;
  platformCapabilitiesCount: number;
  draftCount: number;
  unmappedFindingsCount: number;
  coveredCount: number;
  phaseOutRiskCount: number;
  uncoveredCount: number;
  overriddenObjectsCount: number;
  consolidationCandidatesCount: number;
  overallTimeDistribution: CapabilityTimeDistributionDto;
  roots: CapabilityMapNodeDto[];
  flatCapabilities: CapabilityMapNodeDto[];
}

export type InformationTriStateFlagName =
  | "gdpr"
  | "article9Sensitive"
  | "nis2Scope"
  | "hasFreeTextFields"
  | "encryptionAtRest"
  | "encryptionInTransit"
  | "auditLoggingRequired";

export interface PlannedMastershipTransitionDto {
  informationId: string;
  initiativeId: string;
  initiativeName: string;
  stepId?: string;
  stepTitle?: string;
  targetDate?: string;
  objectId: string;
  objectName: string;
  objectType: string;
  changeType: string;
  lage: "Gäller" | "Villkorad";
}

export interface InformationHierarchyNodeDto {
  id: string;
  name: string;
  description: string;
  parentInformationId: string | null;
  level: number;
  domain: string | null;
  ownSecurity: SecurityClassification | null;
  ownConfidentiality: ConfidentialityLevel | null;
  effectiveSecurity: SecurityClassification | null;
  effectiveConfidentiality: ConfidentialityLevel | null;
  effectiveGdpr: boolean;
  effectiveArticle9: boolean;
  triStateFlags: Record<InformationTriStateFlagName, boolean | null>;
  unassessedTriStateFlags: InformationTriStateFlagName[];
  plannedMastershipTransitions?: PlannedMastershipTransitionDto[];
  children: InformationHierarchyNodeDto[];
}

export interface InformationHierarchyReportDto {
  generatedAt: string;
  totalNodes: number;
  rootCount: number;
  maxDepth: number;
  unassessedTriStateCount: number;
  nodesWithUnassessedFlagsCount: number;
  plannedMastershipTransitionCount?: number;
  roots: InformationHierarchyNodeDto[];
  flatNodes: InformationHierarchyNodeDto[];
}

export interface QualityExceptionDto {
  id: string;
  objectId: string;
  objectType: EAObjectType;
  exceptionScope: QualityExceptionScope;
  reason: string;
  registeredBy: string;
  registeredAt: string;
  reviewBy?: string | null;
}

export interface StewardshipDispensationDto {
  id: string;
  name: string;
  code?: string;
  exceptionDomain: "Architecture" | "Security";
  severity: CriticalityLevel;
  status: "Open" | "InProgress" | "Resolved" | "AcceptedRisk";
  expiresAt?: string;
  daysUntilExpiry: number | null;
  isExpired: boolean;
  isExpiringSoon: boolean;
  ownerTeamId?: string;
  ownerTeamName?: string;
  approvedByPersonId?: string;
  approvedByName?: string;
  remediationPlan?: string;
  affectedObjects: Array<{ id: string; name: string; type: EAObjectType }>;
}
