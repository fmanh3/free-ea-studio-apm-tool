import { type CapabilityPerspective, EANode, type EANodeByType, EAEdge } from "../types/coreTypes";

export const CAPABILITY_REALISING_OBJECT_TYPES = [
  "Applikation",
  "Service",
  "Komponent",
  "Produkt"
] as const;

export type CapabilityRealisingObjectType = (typeof CAPABILITY_REALISING_OBJECT_TYPES)[number];

const REALISING_TYPE_SET: ReadonlySet<string> = new Set(CAPABILITY_REALISING_OBJECT_TYPES);

export function isCapabilityRealisingObjectType(value: string): value is CapabilityRealisingObjectType {
  return REALISING_TYPE_SET.has(value);
}

export interface CapabilityRealiserEntry {
  nodeId: string;
  nodeName: string;
  nodeType: string;
  direct: boolean;
  viaCapabilityId?: string;
  viaCapabilityName?: string;
}

export interface CapabilityCoverageSummary {
  capabilityId: string;
  name: string;
  code: string | null;
  perspective: CapabilityPerspective;
  isDraft: boolean;
  level: number;
  parentId?: string;
  criticality: string;
  downtimeImpactPerHourSek: number;
  maturityNow: number;
  maturityTarget: number;
  maturityGap: number;
  directRealisers: CapabilityRealiserEntry[];
  inheritedRealisers: CapabilityRealiserEntry[];
  allRealisers: CapabilityRealiserEntry[];
  isUncovered: boolean;
}

export function buildCapabilityHierarchyMaps(
  capabilities: readonly EANodeByType<"Formaga">[],
  edges: readonly EAEdge[]
): {
  capById: Map<string, EANodeByType<"Formaga">>;
  parentById: Map<string, string>;
  childrenByParent: Map<string, Set<string>>;
} {
  const capById = new Map(capabilities.map(c => [c.id, c]));
  const parentById = new Map<string, string>();
  const childrenByParent = new Map<string, Set<string>>();

  const addLink = (parentId: string | undefined, childId: string): void => {
    if (!parentId || parentId === childId || !capById.has(parentId) || !capById.has(childId)) return;
    if (!parentById.has(childId)) parentById.set(childId, parentId);
    const set = childrenByParent.get(parentId) ?? new Set<string>();
    set.add(childId);
    childrenByParent.set(parentId, set);
  };

  for (const cap of capabilities) addLink(cap.parentId, cap.id);
  for (const edge of edges) {
    if (edge.type === "CHILD_OF") addLink(edge.targetId, edge.sourceId);
    else if (edge.type === "PARENT_OF") addLink(edge.sourceId, edge.targetId);
  }

  return { capById, parentById, childrenByParent };
}

export function computeDynamicCapabilityLevels(
  capabilities: readonly EANodeByType<"Formaga">[],
  edges: readonly EAEdge[]
): Map<string, number> {
  const { capById, parentById } = buildCapabilityHierarchyMaps(capabilities, edges);
  const levels = new Map<string, number>();

  for (const cap of capabilities) {
    let currId = cap.id;
    let hops = 0;
    const visited = new Set<string>();
    let rootNode: EANodeByType<"Formaga"> | undefined = cap;

    while (currId && !visited.has(currId)) {
      visited.add(currId);
      const nextParentId = parentById.get(currId);
      if (!nextParentId || !capById.has(nextParentId)) {
        rootNode = capById.get(currId);
        break;
      }
      hops += 1;
      currId = nextParentId;
      rootNode = capById.get(currId);
    }

    const rootBase =
      rootNode && typeof rootNode.level === "number" && Number.isInteger(rootNode.level) && rootNode.level >= 1
        ? rootNode.level
        : 1;
    levels.set(cap.id, rootBase + hops);
  }

  return levels;
}

/**
 * Beräknar förmågerealisering (REALISES) med automatisk uppåthärledning längs CHILD_OF (godtyckligt djup 1..N).
 * Eliminerar behovet av dubbla REALISES-kanter på föräldraförmågor.
 */
export function computeCapabilityCoverage(
  nodes: EANode[],
  edges: EAEdge[],
  filter?: { perspective?: CapabilityPerspective }
): CapabilityCoverageSummary[] {
  const allCapabilities = nodes.filter((n): n is EANodeByType<"Formaga"> => n.type === "Formaga");
  const capabilities = filter?.perspective
    ? allCapabilities.filter(c => (c.perspective ?? "Business") === filter.perspective)
    : allCapabilities;
  const nodeMap = new Map(nodes.map(n => [n.id, n]));
  const { childrenByParent } = buildCapabilityHierarchyMaps(allCapabilities, edges);
  const levelById = computeDynamicCapabilityLevels(allCapabilities, edges);

  // Direct REALISES edges: source (Applikation | Service | Komponent | Produkt) -[REALISES]-> target (Formaga)
  const directByCap = new Map<string, CapabilityRealiserEntry[]>();
  const directSeenByCap = new Map<string, Set<string>>();
  for (const edge of edges) {
    if (edge.type !== "REALISES") continue;
    const src = nodeMap.get(edge.sourceId);
    const tgt = nodeMap.get(edge.targetId);
    if (!src || !tgt || tgt.type !== "Formaga" || !isCapabilityRealisingObjectType(src.type)) continue;
    if (!directByCap.has(tgt.id)) {
      directByCap.set(tgt.id, []);
      directSeenByCap.set(tgt.id, new Set());
    }
    const seen = directSeenByCap.get(tgt.id)!;
    if (seen.has(src.id)) continue;
    seen.add(src.id);
    directByCap.get(tgt.id)!.push({
      nodeId: src.id,
      nodeName: src.name,
      nodeType: src.type,
      direct: true
    });
  }

  function collectDescendants(capId: string, visited = new Set<string>()): string[] {
    if (visited.has(capId)) return [];
    visited.add(capId);
    const directChildren = Array.from(childrenByParent.get(capId) || []);
    const all: string[] = [];
    for (const childId of directChildren) {
      all.push(childId);
      all.push(...collectDescendants(childId, visited));
    }
    return all;
  }

  return capabilities.map(cap => {
    const directRealisers = directByCap.get(cap.id) || [];
    const directIds = new Set(directRealisers.map(r => r.nodeId));
    const inheritedRealisers: CapabilityRealiserEntry[] = [];
    const seenInherited = new Set<string>();

    const descendants = collectDescendants(cap.id);
    for (const descId of descendants) {
      const descNode = nodeMap.get(descId);
      const descDirect = directByCap.get(descId) || [];
      for (const entry of descDirect) {
        if (directIds.has(entry.nodeId) || seenInherited.has(entry.nodeId)) continue;
        seenInherited.add(entry.nodeId);
        inheritedRealisers.push({
          nodeId: entry.nodeId,
          nodeName: entry.nodeName,
          nodeType: entry.nodeType,
          direct: false,
          viaCapabilityId: descId,
          viaCapabilityName: descNode?.name || descId
        });
      }
    }

    const allRealisers = [...directRealisers, ...inheritedRealisers];
    const maturityNow = cap.maturityNow ?? 3;
    const maturityTarget = cap.maturityTarget ?? 5;

    return {
      capabilityId: cap.id,
      name: cap.name,
      code: cap.code ?? null,
      perspective: cap.perspective ?? "Business",
      isDraft: Boolean(cap.isDraft),
      level: levelById.get(cap.id) ?? cap.level ?? 1,
      parentId: cap.parentId,
      criticality: cap.criticality || "Medium",
      downtimeImpactPerHourSek: cap.downtimeImpactPerHourSek ?? 0,
      maturityNow,
      maturityTarget,
      maturityGap: Math.max(0, maturityTarget - maturityNow),
      directRealisers,
      inheritedRealisers,
      allRealisers,
      isUncovered: allRealisers.length === 0
    };
  });
}
