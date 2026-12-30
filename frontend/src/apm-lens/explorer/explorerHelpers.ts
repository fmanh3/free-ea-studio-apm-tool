import {
  EA_OBJECT_TYPES,
  OBJECT_TYPE_LABELS,
  getFieldCatalogForType,
  isEAObjectType,
  type EANode,
  type EAObjectType,
  type FieldCatalogEntry,
  type FieldOptionItem
} from "../apmCoreTypes";
import type { ExplorerFieldCondition } from "../sharedDtoTypes";

export interface ExplorerQueryState {
  type: EAObjectType | "ALL";
  q: string;
  field: string;
  condition: ExplorerFieldCondition;
  value: string;
}

export const CONDITION_OPTIONS: ReadonlyArray<{
  value: ExplorerFieldCondition;
  label: string;
  requiresValue: boolean;
}> = [
  { value: "empty", label: "är tomt", requiresValue: false },
  { value: "notempty", label: "är ifyllt", requiresValue: false },
  { value: "equals", label: "är lika med", requiresValue: true },
  { value: "contains", label: "innehåller", requiresValue: true }
];

const VALID_CONDITIONS = new Set<string>(CONDITION_OPTIONS.map(opt => opt.value));

export function readExplorerUrlState(): ExplorerQueryState {
  if (typeof window === "undefined") {
    return { type: "ALL", q: "", field: "", condition: "empty", value: "" };
  }
  const params = new URLSearchParams(window.location.search);
  const rawType = params.get("type") || "ALL";
  const type: EAObjectType | "ALL" = rawType !== "ALL" && isEAObjectType(rawType) ? rawType : "ALL";
  const q = params.get("q") || "";
  const field = type === "ALL" ? "" : params.get("field") || "";
  const rawCondition = params.get("condition") || "empty";
  const condition: ExplorerFieldCondition = VALID_CONDITIONS.has(rawCondition)
    ? (rawCondition as ExplorerFieldCondition)
    : "empty";
  const value = params.get("value") || "";

  return { type, q, field, condition, value };
}

export function writeExplorerUrlState(state: ExplorerQueryState): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (state.type !== "ALL") {
    url.searchParams.set("type", state.type);
  } else {
    url.searchParams.delete("type");
  }

  if (state.q.trim().length > 0) {
    url.searchParams.set("q", state.q.trim());
  } else {
    url.searchParams.delete("q");
  }

  if (state.type !== "ALL" && state.field.trim().length > 0) {
    url.searchParams.set("field", state.field.trim());
    url.searchParams.set("condition", state.condition);
    if ((state.condition === "equals" || state.condition === "contains") && state.value.trim().length > 0) {
      url.searchParams.set("value", state.value.trim());
    } else {
      url.searchParams.delete("value");
    }
  } else {
    url.searchParams.delete("field");
    url.searchParams.delete("condition");
    url.searchParams.delete("value");
  }

  window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
}

export function resolveFieldSuggestions(
  entry: FieldCatalogEntry | undefined,
  nodes: readonly EANode[]
): readonly FieldOptionItem[] {
  if (!entry) return [];

  if (entry.valueType === "enum" || entry.valueType === "enum_array") {
    return entry.options ?? [];
  }

  if (entry.valueType === "boolean") {
    return [
      { value: "true", label: "Ja (true)" },
      { value: "false", label: "Nej (false)" }
    ];
  }

  if (entry.valueType === "reference" && entry.referenceTypes && entry.referenceTypes.length > 0) {
    const allowedTypes = new Set<EAObjectType>(entry.referenceTypes);
    return nodes
      .filter(n => allowedTypes.has(n.type))
      .sort((a, b) => a.name.localeCompare(b.name, "sv"))
      .map(n => ({
        value: n.id,
        label: `${n.name} (${OBJECT_TYPE_LABELS[n.type] || n.type})`
      }));
  }

  const distinctValues = new Set<string>();
  for (const node of nodes) {
    const propMap = new Map<string, unknown>(Object.entries(node));
    const val = propMap.get(entry.fieldName);
    if (typeof val === "string" && val.trim().length > 0) {
      distinctValues.add(val.trim());
    } else if (typeof val === "number" && Number.isFinite(val)) {
      distinctValues.add(String(val));
    }
  }

  return Array.from(distinctValues)
    .sort((a, b) => a.localeCompare(b, "sv"))
    .slice(0, 40)
    .map(value => ({ value, label: value }));
}

export function coerceFieldInputValue(
  entry: FieldCatalogEntry,
  raw: string | string[]
): unknown {
  if (entry.valueType === "enum_array") {
    if (Array.isArray(raw)) return raw.filter(Boolean);
    return String(raw)
      .split(",")
      .map(s => s.trim())
      .filter(Boolean);
  }

  const trimmed = String(Array.isArray(raw) ? raw.join(", ") : raw).trim();
  if (trimmed.length === 0) return undefined;

  if (entry.valueType === "number") {
    const num = Number(trimmed);
    return Number.isFinite(num) ? num : undefined;
  }

  if (entry.valueType === "boolean") {
    if (trimmed === "true" || trimmed.toLowerCase() === "ja") return true;
    if (trimmed === "false" || trimmed.toLowerCase() === "nej") return false;
    return undefined;
  }

  if (entry.valueType === "string_array") {
    return trimmed
      .split(",")
      .map(s => s.trim())
      .filter(Boolean);
  }

  return trimmed;
}

export function formatRawValueForInput(
  entry: FieldCatalogEntry,
  rawValue: unknown
): string {
  if (rawValue === null || rawValue === undefined) return "";
  if (Array.isArray(rawValue)) return rawValue.map(v => String(v)).join(", ");
  if (typeof rawValue === "boolean") return rawValue ? "true" : "false";
  if (typeof rawValue === "number") return Number.isFinite(rawValue) ? String(rawValue) : "";
  if (entry.valueType === "string" || entry.valueType === "enum" || entry.valueType === "reference") {
    return String(rawValue);
  }
  return String(rawValue);
}

export function applyCatalogFieldUpdatesToNode(
  baseNode: EANode,
  draftValues: ReadonlyMap<string, string | string[]>
): EANode {
  const fieldMap = new Map<string, unknown>(Object.entries(baseNode));
  const catalogEntries = getFieldCatalogForType(baseNode.type);

  for (const entry of catalogEntries) {
    if (!draftValues.has(entry.fieldName)) continue;
    const raw = draftValues.get(entry.fieldName);
    if (raw === undefined) continue;

    if (entry.fieldName === "name") {
      const trimmed = String(Array.isArray(raw) ? raw.join(" ") : raw).trim();
      if (trimmed.length > 0) {
        fieldMap.set("name", trimmed);
      }
      continue;
    }

    if (entry.fieldName === "description") {
      fieldMap.set("description", String(Array.isArray(raw) ? raw.join(" ") : raw));
      continue;
    }

    const coerced = coerceFieldInputValue(entry, raw);
    if (coerced === undefined) {
      if (baseNode.type === "Information" && entry.valueType === "boolean") {
        fieldMap.set(entry.fieldName, null);
      } else {
        fieldMap.delete(entry.fieldName);
      }
    } else {
      fieldMap.set(entry.fieldName, coerced);
    }
  }

  return Object.fromEntries(fieldMap) as unknown as EANode;
}

export function getCommonBulkEditableFieldsForTypes(types: readonly EAObjectType[]): readonly FieldCatalogEntry[] {
  const uniqueTypes = Array.from(new Set(types.filter(t => EA_OBJECT_TYPES.includes(t))));
  if (uniqueTypes.length === 0) return [];
  const firstEntries = getFieldCatalogForType(uniqueTypes[0]).filter(entry => !entry.readOnlyInBulk);
  if (uniqueTypes.length === 1) return firstEntries;

  return firstEntries.filter(entry =>
    uniqueTypes.slice(1).every(otherType =>
      getFieldCatalogForType(otherType).some(
        other => other.fieldName === entry.fieldName && !other.readOnlyInBulk
      )
    )
  );
}
