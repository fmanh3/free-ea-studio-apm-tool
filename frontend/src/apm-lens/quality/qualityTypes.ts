import type { EAObjectType } from "../apmCoreTypes";
import type {
  DataQualityCategoryDto,
  FieldLeverageEntryDto,
  QuestionStatusDto,
  QuestionSummaryDto
} from "../sharedDtoTypes";

export interface QuestionPersonaUi {
  id: string;
  name: string;
}

export interface QuestionThemeGroupUi {
  id: string;
  name: string;
  guidingQuestion: string;
  questions: QuestionSummaryDto[];
}

export interface QuestionRegistryResponseUi {
  generatedAt: string;
  thresholdPct: number;
  totalCount: number;
  besvarasCount: number;
  delvisCount: number;
  blockeradCount: number;
  inteByggdCount: number;
  utanforModellenCount: number;
  personas: QuestionPersonaUi[];
  themes: QuestionThemeGroupUi[];
}

export interface QuestionDetailResponseUi {
  question: QuestionSummaryDto;
  guidingQuestion: string;
  berakning: FieldLeverageEntryDto | null;
  lasesUppTillsammansMed: Array<{
    id: string;
    text: string;
    status: QuestionStatusDto;
  }>;
}

export interface ObjectContractFieldUi {
  fieldName: string;
  label: string;
  isMust: boolean;
  description: string;
  requiresTechnicalControl?: boolean;
  isTrustField?: boolean;
}

export interface ObjectContractTemplateUi {
  objectType: EAObjectType;
  displayName: string;
  zone: string;
  cardinalityNotes: string[];
  fields: ObjectContractFieldUi[];
  examplePayload: Record<string, unknown>;
}

export function questionStatusBadgeClass(status: string): string {
  switch (status) {
    case "Besvaras":
      return "bg-emerald-950/90 text-emerald-300 border-emerald-500/70";
    case "Delvis":
      return "bg-sky-950/90 text-sky-300 border-sky-500/60";
    case "Blockerad":
      return "bg-rose-950/90 text-rose-300 border-rose-500/70";
    case "Inte byggd":
      return "bg-amber-950/80 text-amber-300 border-amber-500/60";
    default:
      return "bg-slate-900 text-slate-400 border-slate-700";
  }
}

export function qualityCategoryBadgeClass(category: DataQualityCategoryDto | string): string {
  switch (category) {
    case "Kontraktsbrott":
      return "bg-rose-950/90 text-rose-200 border-rose-500/60";
    case "Beslutsunderlag":
      return "bg-amber-950/90 text-amber-200 border-amber-500/60";
    case "Tillit":
      return "bg-purple-950/90 text-purple-200 border-purple-500/60";
    case "Intetsägande":
      return "bg-sky-950/90 text-sky-200 border-sky-500/60";
    case "Kända undantag":
      return "bg-slate-900 text-slate-300 border-slate-600";
    default:
      return "bg-emerald-950/90 text-emerald-300 border-emerald-500/60";
  }
}
