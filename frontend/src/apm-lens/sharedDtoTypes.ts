/**
 * Delade typsäkra API-DTO-kontrakt mellan Backend och APM Lens Frontend (Issue #128).
 */
import type { EAObjectType } from "./apmCoreTypes";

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
