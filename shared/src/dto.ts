import type { EAObjectType } from "./metamodel";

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
  priorityActions: PriorityActionDto[];
  leverageActionList: FieldLeverageEntryDto[];
  allFieldMeasurements: FieldLeverageEntryDto[];
  templatesCount: number;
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
