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

export interface FieldLeverageEntryDto {
  objectType: EAObjectType;
  fieldName: string;
  label: string;
  isMust: boolean;
  totalEligible: number;
  filledValid: number;
  missingCount: number;
  placeholderCount: number;
  coveragePct: number;
  objectsNeededFor50Pct: number;
  category: string;
  missingObjectIds: string[];
  missingObjectNames: string[];
  totalDependentQuestionsCount: number;
  unlockedQuestionsCount: number;
  unlockedQuestions: Array<{ id: string; text: string; status: QuestionStatusDto }>;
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

export interface WsTicketResponseDto {
  ticket: string;
  expiresInMs: number;
}
