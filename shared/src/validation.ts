import {
  ALLOWED_NODE_FIELDS_BY_TYPE,
  APPLICATION_ROLES,
  APPLICATION_TYPES,
  ARCHITECTURE_STATES,
  AVAILABILITY_LEVELS,
  CANONICAL_EDGE_TYPES,
  CAPABILITY_CATEGORIES,
  CAPABILITY_PERSPECTIVES,
  COMPONENT_TYPES,
  CONFIDENTIALITY_LEVELS,
  CRITICALITY_LEVELS,
  DELIVERY_MODELS,
  DEPLOY_MODELS,
  EA_OBJECT_TYPES,
  ENVIRONMENT_SCOPES,
  EVIDENCE_LEVELS,
  EXCEPTION_DOMAINS,
  EXCEPTION_STATUSES,
  INTEGRITY_LEVELS,
  LIFECYCLE_STATES,
  OPERATIONAL_STATES,
  ORGANISATION_TYPES,
  PROCESS_CATEGORIES,
  SECURITY_CLASSIFICATIONS,
  SEMANTIC_CLASSIFICATION_STATUSES,
  SERVICE_KINDS,
  SERVICE_TIERS,
  SERVICE_TYPES,
  SLO_CLASSES,
  SOURCES_OF_TRUTH,
  TECHNICAL_CONTROLS,
  TECHNICAL_VISIBILITIES,
  TIME_ACTIONS,
  WORK_STATES
} from "./metamodel";
import type {
  CanonicalEdgeType,
  EAEdge,
  EANode,
  EAObjectType
} from "./metamodel";
import type {
  AssessmentValueDto,
  CapabilityCoverageStatusDto,
  EvidenceSourceClassDto,
  FieldLeverageEntryDto,
  LeverageRecommendationDto,
  QuestionStatusDto,
  QuestionSummaryDto,
  VendorConcentrationWarningDto,
  WsTicketResponseDto
} from "./dto";

const OBJECT_TYPE_SET: ReadonlySet<string> = new Set(EA_OBJECT_TYPES);
const EDGE_TYPE_SET: ReadonlySet<string> = new Set(CANONICAL_EDGE_TYPES);
const CRITICALITY_SET: ReadonlySet<string> = new Set(CRITICALITY_LEVELS);
const TIME_ACTION_SET: ReadonlySet<string> = new Set(TIME_ACTIONS);
const ARCH_STATE_SET: ReadonlySet<string> = new Set(ARCHITECTURE_STATES);
const OPERATIONAL_STATE_SET: ReadonlySet<string> = new Set(OPERATIONAL_STATES);
const LIFECYCLE_STATE_SET: ReadonlySet<string> = new Set(LIFECYCLE_STATES);
const WORK_STATE_SET: ReadonlySet<string> = new Set(WORK_STATES);
const ENVIRONMENT_SCOPE_SET: ReadonlySet<string> = new Set(ENVIRONMENT_SCOPES);
const SOURCE_OF_TRUTH_SET: ReadonlySet<string> = new Set(SOURCES_OF_TRUTH);
const EVIDENCE_LEVEL_SET: ReadonlySet<string> = new Set(EVIDENCE_LEVELS);
const APPLICATION_TYPE_SET: ReadonlySet<string> = new Set(APPLICATION_TYPES);
const APPLICATION_ROLE_SET: ReadonlySet<string> = new Set(APPLICATION_ROLES);
const DELIVERY_MODEL_SET: ReadonlySet<string> = new Set(DELIVERY_MODELS);
const DEPLOY_MODEL_SET: ReadonlySet<string> = new Set(DEPLOY_MODELS);
const TECHNICAL_CONTROL_SET: ReadonlySet<string> = new Set(TECHNICAL_CONTROLS);
const TECHNICAL_VISIBILITY_SET: ReadonlySet<string> = new Set(TECHNICAL_VISIBILITIES);
const SEMANTIC_STATUS_SET: ReadonlySet<string> = new Set(SEMANTIC_CLASSIFICATION_STATUSES);
const SERVICE_KIND_SET: ReadonlySet<string> = new Set(SERVICE_KINDS);
const SERVICE_TIER_SET: ReadonlySet<string> = new Set(SERVICE_TIERS);
const SLO_CLASS_SET: ReadonlySet<string> = new Set(SLO_CLASSES);
const COMPONENT_TYPE_SET: ReadonlySet<string> = new Set(COMPONENT_TYPES);
const SECURITY_SET: ReadonlySet<string> = new Set(SECURITY_CLASSIFICATIONS);
const CONF_SET: ReadonlySet<string> = new Set(CONFIDENTIALITY_LEVELS);
const INTEG_SET: ReadonlySet<string> = new Set(INTEGRITY_LEVELS);
const AVAIL_SET: ReadonlySet<string> = new Set(AVAILABILITY_LEVELS);
const SERVICE_TYPE_SET: ReadonlySet<string> = new Set(SERVICE_TYPES);
const ORG_TYPE_SET: ReadonlySet<string> = new Set(ORGANISATION_TYPES);
const CAP_PERSPECTIVE_SET: ReadonlySet<string> = new Set(CAPABILITY_PERSPECTIVES);
const CAP_CATEGORY_SET: ReadonlySet<string> = new Set(CAPABILITY_CATEGORIES);
const PROCESS_CATEGORY_SET: ReadonlySet<string> = new Set(PROCESS_CATEGORIES);
const EXCEPTION_DOMAIN_SET: ReadonlySet<string> = new Set(EXCEPTION_DOMAINS);
const EXCEPTION_STATUS_SET: ReadonlySet<string> = new Set(EXCEPTION_STATUSES);

const RETIRED_V1_AND_CMDB_FIELDS = [
  "state",
  "action",
  "operationalStatus",
  "primaryLanguage",
  "runtimeFramework",
  "runtimeEnvironment",
  "containerImage",
  "gitRepoUrl",
  "subpath",
  "defaultBranch",
  "ciPipelineUrl",
  "deploymentFrequency",
  "hostingLocation",
  "sbomArtifactUrl",
  "hostingEnvironment",
  "purl"
] as const;

export function isEAObjectType(value: unknown): value is EAObjectType {
  return typeof value === "string" && OBJECT_TYPE_SET.has(value);
}

export function isCanonicalEdgeType(value: unknown): value is CanonicalEdgeType {
  return typeof value === "string" && EDGE_TYPE_SET.has(value);
}

function validateOptionalEnum(
  record: Record<string, unknown>,
  field: string,
  allowed: ReadonlySet<string>,
  errors: string[]
): void {
  const val = record[field];
  if (val === undefined || val === null || val === "") return;
  if (typeof val !== "string" || !allowed.has(val)) {
    errors.push(`Ogiltigt värde '${String(val)}' för fält '${field}'.`);
  }
}

function validateOptionalEnumArray(
  record: Record<string, unknown>,
  field: string,
  allowed: ReadonlySet<string>,
  errors: string[]
): void {
  const val = record[field];
  if (val === undefined || val === null) return;
  if (!Array.isArray(val)) {
    errors.push(`Fält '${field}' måste vara en lista.`);
    return;
  }
  for (const item of val) {
    if (typeof item !== "string" || !allowed.has(item)) {
      errors.push(`Ogiltigt listvärde '${String(item)}' i '${field}'.`);
    }
  }
}

export type ValidationResult<T> =
  | { valid: true; value: T }
  | { valid: false; errors: string[] };

/**
 * Strikt körningsvalidering av inkommande nod mot den stängda metamodellen (ADR 0017 & ADR 0025).
 */
export function validateEANodePayload(raw: unknown): ValidationResult<EANode> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { valid: false, errors: ["Nodpayload måste vara ett objekt."] };
  }
  const obj = raw as Record<string, unknown>;
  const errors: string[] = [];

  if (typeof obj.id !== "string" || obj.id.trim().length === 0) {
    errors.push("id måste vara en icke-tom sträng.");
  }
  if (!isEAObjectType(obj.type)) {
    errors.push(
      `Ogiltig objekttyp '${String(obj.type)}'. Tillåtna typer: ${EA_OBJECT_TYPES.join(", ")}.`
    );
  }
  if (typeof obj.name !== "string" || obj.name.trim().length === 0) {
    errors.push("name måste vara en icke-tom sträng.");
  }
  if (obj.description !== undefined && typeof obj.description !== "string") {
    errors.push("description måste vara en sträng.");
  }

  for (const retiredField of RETIRED_V1_AND_CMDB_FIELDS) {
    if (obj[retiredField] !== undefined) {
      errors.push(
        `Fältet '${retiredField}' är pensionerat i METAMODEL_VERSION=2 (CMDB-gräns / namnbyte enligt ADR 0025).`
      );
    }
  }

  if (obj.type !== "Applikation" && obj.deliveryModel !== undefined && obj.deliveryModel !== null && obj.deliveryModel !== "") {
    errors.push("deliveryModel får endast anges på Applikation (ej Team eller andra objekttyper).");
  }

  if (isEAObjectType(obj.type)) {
    const allowedFields = ALLOWED_NODE_FIELDS_BY_TYPE[obj.type];
    for (const [key, val] of Object.entries(obj)) {
      if (val !== undefined && !allowedFields.has(key)) {
        errors.push(`Fältet '${key}' är inte tillåtet på objekttypen '${obj.type}' (ADR 0027).`);
      }
    }
  }

  if (obj.type !== "Information") {
    if (obj.security !== undefined && obj.security !== null && obj.security !== "") {
      errors.push("security får endast anges på Information; tekniska objekt härleder säkerhetsklassning automatiskt.");
    }
  } else {
    validateOptionalEnum(obj, "security", SECURITY_SET, errors);
    for (const triFlag of [
      "gdpr",
      "article9Sensitive",
      "nis2Scope",
      "hasFreeTextFields",
      "encryptionAtRest",
      "encryptionInTransit",
      "auditLoggingRequired"
    ]) {
      const flagVal = obj[triFlag];
      if (flagVal !== undefined && flagVal !== null && typeof flagVal !== "boolean") {
        errors.push(`${triFlag} på Information måste vara true, false eller null (ej bedömt).`);
      }
    }
  }

  if (obj.type === "Formaga") {
    validateOptionalEnum(obj, "perspective", CAP_PERSPECTIVE_SET, errors);
    validateOptionalEnum(obj, "capabilityCategory", CAP_CATEGORY_SET, errors);
    if (obj.level !== undefined && obj.level !== null) {
      if (typeof obj.level !== "number" || !Number.isInteger(obj.level) || obj.level < 1) {
        errors.push("level på Formaga måste vara ett heltal >= 1.");
      }
    }
    if (obj.isDraft !== undefined && obj.isDraft !== null && typeof obj.isDraft !== "boolean") {
      errors.push("isDraft på Formaga måste vara en boolean.");
    }
    if (obj.maturityNote !== undefined && obj.maturityNote !== null && typeof obj.maturityNote !== "string") {
      errors.push("maturityNote på Formaga måste vara en sträng.");
    }
  }

  if (obj.type === "Process") {
    validateOptionalEnum(obj, "processCategory", PROCESS_CATEGORY_SET, errors);
  }

  if (obj.type === "Avvikelse") {
    validateOptionalEnum(obj, "exceptionDomain", EXCEPTION_DOMAIN_SET, errors);
    validateOptionalEnum(obj, "severity", CRITICALITY_SET, errors);
    validateOptionalEnum(obj, "status", EXCEPTION_STATUS_SET, errors);
    if (obj.affectedObjectIds !== undefined && obj.affectedObjectIds !== null && !isStringArray(obj.affectedObjectIds)) {
      errors.push("affectedObjectIds på Avvikelse måste vara en lista av objekt-ID:n.");
    }
  }

  if (obj.type === "Produkt") {
    if (obj.serviceVendorIds !== undefined && obj.serviceVendorIds !== null && !isStringArray(obj.serviceVendorIds)) {
      errors.push("serviceVendorIds på Produkt måste vara en lista av leverantörs-ID:n.");
    }
  }

  if (obj.confidence !== undefined && obj.confidence !== null) {
    if (typeof obj.confidence !== "number" || !Number.isFinite(obj.confidence) || obj.confidence < 0 || obj.confidence > 100) {
      errors.push("confidence måste vara ett tal mellan 0 och 100.");
    }
  }

  validateOptionalEnum(obj, "criticality", CRITICALITY_SET, errors);
  validateOptionalEnum(obj, "techDebt", CRITICALITY_SET, errors);
  validateOptionalEnum(obj, "architectureState", ARCH_STATE_SET, errors);
  validateOptionalEnum(obj, "portfolioAction", TIME_ACTION_SET, errors);
  validateOptionalEnum(obj, "operationalState", OPERATIONAL_STATE_SET, errors);
  validateOptionalEnum(obj, "lifecycleState", LIFECYCLE_STATE_SET, errors);
  validateOptionalEnum(obj, "workState", WORK_STATE_SET, errors);
  validateOptionalEnumArray(obj, "environmentScope", ENVIRONMENT_SCOPE_SET, errors);

  validateOptionalEnum(obj, "sourceOfTruth", SOURCE_OF_TRUTH_SET, errors);
  validateOptionalEnum(obj, "evidenceLevel", EVIDENCE_LEVEL_SET, errors);

  validateOptionalEnum(obj, "applicationType", APPLICATION_TYPE_SET, errors);
  validateOptionalEnum(obj, "applicationRole", APPLICATION_ROLE_SET, errors);
  if (obj.type === "Applikation") {
    validateOptionalEnum(obj, "deliveryModel", DELIVERY_MODEL_SET, errors);
  }
  validateOptionalEnum(obj, "deployModel", DEPLOY_MODEL_SET, errors);
  validateOptionalEnum(obj, "technicalControl", TECHNICAL_CONTROL_SET, errors);
  validateOptionalEnum(obj, "technicalVisibility", TECHNICAL_VISIBILITY_SET, errors);
  validateOptionalEnum(obj, "semanticClassificationStatus", SEMANTIC_STATUS_SET, errors);

  validateOptionalEnum(obj, "serviceKind", SERVICE_KIND_SET, errors);
  validateOptionalEnum(obj, "serviceTier", SERVICE_TIER_SET, errors);
  validateOptionalEnum(obj, "sloClass", SLO_CLASS_SET, errors);
  validateOptionalEnum(obj, "componentType", COMPONENT_TYPE_SET, errors);

  validateOptionalEnum(obj, "confidentiality", CONF_SET, errors);
  validateOptionalEnum(obj, "integrity", INTEG_SET, errors);
  validateOptionalEnum(obj, "availability", AVAIL_SET, errors);
  validateOptionalEnum(obj, "serviceType", SERVICE_TYPE_SET, errors);
  validateOptionalEnum(obj, "organisationType", ORG_TYPE_SET, errors);

  if (obj.actionManualOverride !== undefined && obj.actionManualOverride !== null && typeof obj.actionManualOverride !== "boolean") {
    errors.push("actionManualOverride måste vara en boolean.");
  }
  if (obj.stateManualOverride !== undefined && obj.stateManualOverride !== null && typeof obj.stateManualOverride !== "boolean") {
    errors.push("stateManualOverride måste vara en boolean.");
  }
  if (
    obj.lifecycleOverrideReason !== undefined &&
    obj.lifecycleOverrideReason !== null &&
    (typeof obj.lifecycleOverrideReason !== "string" || obj.lifecycleOverrideReason.length > 1000)
  ) {
    errors.push("lifecycleOverrideReason måste vara en sträng (max 1000 tecken).");
  }
  if (
    obj.lifecycleOverrideBy !== undefined &&
    obj.lifecycleOverrideBy !== null &&
    (typeof obj.lifecycleOverrideBy !== "string" || obj.lifecycleOverrideBy.length > 200)
  ) {
    errors.push("lifecycleOverrideBy måste vara en sträng (max 200 tecken).");
  }
  if (obj.lifecycleOverrideAt !== undefined && obj.lifecycleOverrideAt !== null) {
    if (
      typeof obj.lifecycleOverrideAt !== "string" ||
      (obj.lifecycleOverrideAt.trim().length > 0 && Number.isNaN(Date.parse(obj.lifecycleOverrideAt)))
    ) {
      errors.push("lifecycleOverrideAt måste vara en giltig ISO-8601-tidpunkt.");
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  const normalized: EANode = {
    ...(obj as unknown as EANode),
    description: typeof obj.description === "string" ? obj.description : ""
  };
  return { valid: true, value: normalized };
}

/**
 * Strikt körningsvalidering av inkommande relation mot den stängda metamodellen (ADR 0017).
 */
export function validateEAEdgePayload(raw: unknown): ValidationResult<EAEdge> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { valid: false, errors: ["Kantpayload måste vara ett objekt."] };
  }
  const obj = raw as Record<string, unknown>;
  const errors: string[] = [];

  if (typeof obj.id !== "string" || obj.id.trim().length === 0) {
    errors.push("id måste vara en icke-tom sträng.");
  }
  if (typeof obj.sourceId !== "string" || obj.sourceId.trim().length === 0) {
    errors.push("sourceId måste vara en icke-tom sträng.");
  }
  if (typeof obj.targetId !== "string" || obj.targetId.trim().length === 0) {
    errors.push("targetId måste vara en icke-tom sträng.");
  }
  if (!isCanonicalEdgeType(obj.type)) {
    errors.push(
      `Ogiltig relationstyp '${String(obj.type)}'. Kontrollera att stavningen följer CanonicalEdgeType (t.ex. REALISES).`
    );
  }
  if (obj.coupling !== undefined && (typeof obj.coupling !== "number" || Number.isNaN(obj.coupling))) {
    errors.push("coupling måste vara ett tal.");
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return { valid: true, value: obj as unknown as EAEdge };
}

const QUESTION_STATUS_SET: ReadonlySet<string> = new Set<QuestionStatusDto>([
  "Besvaras",
  "Delvis",
  "Blockerad",
  "Inte byggd",
  "Utanför modellen"
]);

const ASSESSMENT_VALUE_SET: ReadonlySet<string> = new Set<AssessmentValueDto>([
  "Uppfyllt",
  "Delvis",
  "Ej uppfyllt",
  "Okänt",
  "Ej bedömt"
]);

const EVIDENCE_SOURCE_CLASS_SET: ReadonlySet<string> = new Set<EvidenceSourceClassDto>([
  "Oberoende",
  "Leverantörens",
  "Egen"
]);

const VENDOR_WARNING_KIND_SET: ReadonlySet<string> = new Set([
  "Koncerngemenskap",
  "Delad infrastrukturägare"
]);

const CAPABILITY_COVERAGE_STATUS_SET: ReadonlySet<string> = new Set<CapabilityCoverageStatusDto>([
  "covered",
  "phase_out_risk",
  "uncovered"
]);

export function isCapabilityCoverageStatusDto(value: unknown): value is CapabilityCoverageStatusDto {
  return typeof value === "string" && CAPABILITY_COVERAGE_STATUS_SET.has(value);
}

export function isQuestionStatusDto(value: unknown): value is QuestionStatusDto {
  return typeof value === "string" && QUESTION_STATUS_SET.has(value);
}

export function isAssessmentValueDto(value: unknown): value is AssessmentValueDto {
  return typeof value === "string" && ASSESSMENT_VALUE_SET.has(value);
}

export function isEvidenceSourceClassDto(value: unknown): value is EvidenceSourceClassDto {
  return typeof value === "string" && EVIDENCE_SOURCE_CLASS_SET.has(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === "string");
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * Körtidsvalidering av QuestionSummaryDto för /api/questions och /api/questions/:id (#217).
 */
export function validateQuestionSummaryDto(raw: unknown): ValidationResult<QuestionSummaryDto> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { valid: false, errors: ["QuestionSummaryDto måste vara ett objekt."] };
  }
  const obj = raw as Record<string, unknown>;
  const errors: string[] = [];

  if (typeof obj.id !== "string" || obj.id.trim().length === 0) errors.push("id måste vara en icke-tom sträng.");
  if (typeof obj.themeId !== "string" || obj.themeId.trim().length === 0) errors.push("themeId måste vara en sträng.");
  if (typeof obj.themeName !== "string") errors.push("themeName måste vara en sträng.");
  if (typeof obj.text !== "string" || obj.text.trim().length === 0) errors.push("text måste vara en icke-tom sträng.");
  if (!isStringArray(obj.personas)) errors.push("personas måste vara en string[].");
  if (!isStringArray(obj.personaNames)) errors.push("personaNames måste vara en string[].");
  if (!isQuestionStatusDto(obj.status)) errors.push(`Ogiltig frågestatus '${String(obj.status)}'.`);
  if (obj.targetTab !== null && typeof obj.targetTab !== "string") errors.push("targetTab måste vara sträng eller null.");
  if (obj.subTab !== null && typeof obj.subTab !== "string") errors.push("subTab måste vara sträng eller null.");
  if (typeof obj.description !== "string") errors.push("description måste vara en sträng.");
  if (obj.note !== null && typeof obj.note !== "string") errors.push("note måste vara sträng eller null.");
  if (obj.coveragePct !== null && !isFiniteNumber(obj.coveragePct)) {
    errors.push("coveragePct måste vara ett tal eller null.");
  }
  if (obj.dependency !== null) {
    if (!obj.dependency || typeof obj.dependency !== "object" || Array.isArray(obj.dependency)) {
      errors.push("dependency måste vara ett objekt eller null.");
    } else {
      const dep = obj.dependency as Record<string, unknown>;
      if (!isEAObjectType(dep.objectType)) errors.push("dependency.objectType måste vara en giltig EAObjectType.");
      if (typeof dep.fieldName !== "string" || dep.fieldName.length === 0) {
        errors.push("dependency.fieldName måste vara en sträng.");
      }
    }
  }
  if (obj.apiEndpoint !== null && typeof obj.apiEndpoint !== "string") {
    errors.push("apiEndpoint måste vara sträng eller null.");
  }

  return errors.length > 0 ? { valid: false, errors } : { valid: true, value: obj as unknown as QuestionSummaryDto };
}

/**
 * Körtidsvalidering av datakvalitetshävstång (FieldLeverageEntryDto) från GET /api/data-quality (#217).
 */
export function validateFieldLeverageEntryDto(raw: unknown): ValidationResult<FieldLeverageEntryDto> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { valid: false, errors: ["FieldLeverageEntryDto måste vara ett objekt."] };
  }
  const obj = raw as Record<string, unknown>;
  const errors: string[] = [];

  if (!isEAObjectType(obj.objectType)) errors.push("objectType måste vara en giltig EAObjectType.");
  if (typeof obj.fieldName !== "string" || obj.fieldName.length === 0) errors.push("fieldName måste vara en sträng.");
  if (typeof obj.label !== "string" || obj.label.length === 0) errors.push("label måste vara en sträng.");
  if (typeof obj.isMust !== "boolean") errors.push("isMust måste vara boolean.");
  for (const numField of [
    "totalEligible",
    "filledValid",
    "missingCount",
    "placeholderCount",
    "coveragePct",
    "objectsNeededFor50Pct",
    "totalDependentQuestionsCount",
    "unlockedQuestionsCount"
  ]) {
    if (!isFiniteNumber(obj[numField])) errors.push(`${numField} måste vara ett tal.`);
  }
  if (typeof obj.category !== "string" || obj.category.length === 0) errors.push("category måste vara en sträng.");
  if (!isStringArray(obj.missingObjectIds)) errors.push("missingObjectIds måste vara en string[].");
  if (!isStringArray(obj.missingObjectNames)) errors.push("missingObjectNames måste vara en string[].");
  if (!Array.isArray(obj.unlockedQuestions)) {
    errors.push("unlockedQuestions måste vara en array.");
  } else {
    for (const q of obj.unlockedQuestions) {
      const qRec = q as Record<string, unknown>;
      if (!qRec || typeof qRec.id !== "string" || typeof qRec.text !== "string" || !isQuestionStatusDto(qRec.status)) {
        errors.push("Varje unlockedQuestions-post måste ha id, text och giltig QuestionStatusDto.");
        break;
      }
    }
  }

  return errors.length > 0 ? { valid: false, errors } : { valid: true, value: obj as unknown as FieldLeverageEntryDto };
}

/**
 * Körtidsvalidering av LeverageRecommendationDto (#217).
 */
export function validateLeverageRecommendationDto(raw: unknown): ValidationResult<LeverageRecommendationDto> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { valid: false, errors: ["LeverageRecommendationDto måste vara ett objekt."] };
  }
  const obj = raw as Record<string, unknown>;
  const errors: string[] = [];

  if (!isFiniteNumber(obj.rank)) errors.push("rank måste vara ett tal.");
  if (!isEAObjectType(obj.objectType)) errors.push("objectType måste vara en giltig EAObjectType.");
  if (typeof obj.fieldName !== "string" || obj.fieldName.length === 0) errors.push("fieldName måste vara en sträng.");
  if (typeof obj.label !== "string" || obj.label.length === 0) errors.push("label måste vara en sträng.");
  if (!isFiniteNumber(obj.coveragePct)) errors.push("coveragePct måste vara ett tal.");
  if (!isFiniteNumber(obj.objectsNeededFor50Pct)) errors.push("objectsNeededFor50Pct måste vara ett tal.");
  if (!isFiniteNumber(obj.blockedOrPartialQuestionsCount)) {
    errors.push("blockedOrPartialQuestionsCount måste vara ett tal.");
  }
  if (!isStringArray(obj.dependentQuestionIds)) errors.push("dependentQuestionIds måste vara en string[].");
  if (!isStringArray(obj.dependentQuestionTexts)) errors.push("dependentQuestionTexts måste vara en string[].");
  if (!isStringArray(obj.missingObjectIds)) errors.push("missingObjectIds måste vara en string[].");
  if (!isStringArray(obj.missingObjectNames)) errors.push("missingObjectNames måste vara en string[].");

  return errors.length > 0
    ? { valid: false, errors }
    : { valid: true, value: obj as unknown as LeverageRecommendationDto };
}

/**
 * Körtidsvalidering av VendorConcentrationWarningDto (#217).
 */
export function validateVendorConcentrationWarningDto(
  raw: unknown
): ValidationResult<VendorConcentrationWarningDto> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { valid: false, errors: ["VendorConcentrationWarningDto måste vara ett objekt."] };
  }
  const obj = raw as Record<string, unknown>;
  const errors: string[] = [];

  if (typeof obj.kind !== "string" || !VENDOR_WARNING_KIND_SET.has(obj.kind)) {
    errors.push(`Ogiltig koncentrationsvarning '${String(obj.kind)}'.`);
  }
  if (typeof obj.sharedEntityId !== "string" || obj.sharedEntityId.length === 0) {
    errors.push("sharedEntityId måste vara en sträng.");
  }
  if (typeof obj.sharedEntityName !== "string" || obj.sharedEntityName.length === 0) {
    errors.push("sharedEntityName måste vara en sträng.");
  }
  if (!isStringArray(obj.affectedOptionIds)) errors.push("affectedOptionIds måste vara en string[].");
  if (!isStringArray(obj.affectedOptionNames)) errors.push("affectedOptionNames måste vara en string[].");
  if (typeof obj.warningText !== "string" || obj.warningText.length === 0) {
    errors.push("warningText måste vara en sträng.");
  }

  return errors.length > 0
    ? { valid: false, errors }
    : { valid: true, value: obj as unknown as VendorConcentrationWarningDto };
}

/**
 * Körtidsvalidering av WsTicketResponseDto för POST /api/auth/ws-ticket (#240).
 */
export function validateWsTicketResponseDto(raw: unknown): ValidationResult<WsTicketResponseDto> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { valid: false, errors: ["WsTicketResponseDto måste vara ett objekt."] };
  }
  const obj = raw as Record<string, unknown>;
  const errors: string[] = [];

  if (typeof obj.ticket !== "string" || obj.ticket.trim().length < 16) {
    errors.push("ticket måste vara en icke-tom kryptografisk biljettsträng.");
  }
  if (!isFiniteNumber(obj.expiresInMs) || obj.expiresInMs <= 0) {
    errors.push("expiresInMs måste vara ett positivt tal.");
  }

  return errors.length > 0
    ? { valid: false, errors }
    : { valid: true, value: obj as unknown as WsTicketResponseDto };
}
