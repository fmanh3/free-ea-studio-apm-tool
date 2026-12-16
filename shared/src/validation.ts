import {
  ARCHITECTURE_STATES,
  AVAILABILITY_LEVELS,
  CANONICAL_EDGE_TYPES,
  CONFIDENTIALITY_LEVELS,
  CRITICALITY_LEVELS,
  EA_OBJECT_TYPES,
  INTEGRITY_LEVELS,
  ORGANISATION_TYPES,
  SECURITY_CLASSIFICATIONS,
  SERVICE_TYPES,
  TIME_ACTIONS
} from "./metamodel";
import type {
  CanonicalEdgeType,
  EAEdge,
  EANode,
  EAObjectType
} from "./metamodel";

const OBJECT_TYPE_SET: ReadonlySet<string> = new Set(EA_OBJECT_TYPES);
const EDGE_TYPE_SET: ReadonlySet<string> = new Set(CANONICAL_EDGE_TYPES);
const CRITICALITY_SET: ReadonlySet<string> = new Set(CRITICALITY_LEVELS);
const TIME_ACTION_SET: ReadonlySet<string> = new Set(TIME_ACTIONS);
const ARCH_STATE_SET: ReadonlySet<string> = new Set(ARCHITECTURE_STATES);
const SECURITY_SET: ReadonlySet<string> = new Set(SECURITY_CLASSIFICATIONS);
const CONF_SET: ReadonlySet<string> = new Set(CONFIDENTIALITY_LEVELS);
const INTEG_SET: ReadonlySet<string> = new Set(INTEGRITY_LEVELS);
const AVAIL_SET: ReadonlySet<string> = new Set(AVAILABILITY_LEVELS);
const SERVICE_TYPE_SET: ReadonlySet<string> = new Set(SERVICE_TYPES);
const ORG_TYPE_SET: ReadonlySet<string> = new Set(ORGANISATION_TYPES);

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

export type ValidationResult<T> =
  | { valid: true; value: T }
  | { valid: false; errors: string[] };

/**
 * Strikt körningsvalidering av inkommande nod mot den stängda metamodellen (ADR 0017).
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

  validateOptionalEnum(obj, "criticality", CRITICALITY_SET, errors);
  validateOptionalEnum(obj, "techDebt", CRITICALITY_SET, errors);
  validateOptionalEnum(obj, "state", ARCH_STATE_SET, errors);
  validateOptionalEnum(obj, "action", TIME_ACTION_SET, errors);
  validateOptionalEnum(obj, "security", SECURITY_SET, errors);
  validateOptionalEnum(obj, "confidentiality", CONF_SET, errors);
  validateOptionalEnum(obj, "integrity", INTEG_SET, errors);
  validateOptionalEnum(obj, "availability", AVAIL_SET, errors);
  validateOptionalEnum(obj, "serviceType", SERVICE_TYPE_SET, errors);
  validateOptionalEnum(obj, "organisationType", ORG_TYPE_SET, errors);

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
