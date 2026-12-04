import vocabulary from "./architecture.json";

export interface ModelElement {
  kind: string;
  label: string;
  group: string;
  icon: string;
  color: string;
  hint: string;
  apmLinkable?: boolean;
}

export interface ModelRelation {
  kind: string;
  label: string;
  hint: string;
  sources: string[];
  targets: string[];
  self?: boolean;
}

export interface ModelGroup {
  id: string;
  label: string;
  badge: string;
  color: string;
}

export const objectTypes: ModelElement[] = vocabulary.objects;
export const relationTypes: ModelRelation[] = vocabulary.relations;
export const paletteGroups: ModelGroup[] = vocabulary.groups;
export const gridSize: number = vocabulary.grid;

const objectMap = new Map<string, ModelElement>(objectTypes.map(o => [o.kind, o]));
const relationMap = new Map<string, ModelRelation>(relationTypes.map(r => [r.kind, r]));

export function objectType(kind: string): ModelElement | undefined {
  return objectMap.get(kind);
}

export function relationType(kind: string): ModelRelation | undefined {
  return relationMap.get(kind);
}

export function apmLinkable(kind: string): boolean {
  return objectMap.get(kind)?.apmLinkable ?? false;
}
