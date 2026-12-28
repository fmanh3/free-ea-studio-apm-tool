import { EANode, EAEdge } from "../types/coreTypes";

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

/**
 * Beräknar förmågerealisering (REALISES) med automatisk uppåthärledning längs CHILD_OF (L3 -> L2 -> L1).
 * Eliminerar behovet av dubbla REALISES-kanter på föräldraförmågor.
 */
export function computeCapabilityCoverage(nodes: EANode[], edges: EAEdge[]): CapabilityCoverageSummary[] {
  const capabilities = nodes.filter(n => n.type === "Formaga");
  const nodeMap = new Map(nodes.map(n => [n.id, n]));

  // Map parentId -> child capability IDs (both via node.parentId and CHILD_OF edges)
  const childrenByParent = new Map<string, Set<string>>();
  for (const cap of capabilities) {
    if (cap.parentId) {
      if (!childrenByParent.has(cap.parentId)) childrenByParent.set(cap.parentId, new Set());
      childrenByParent.get(cap.parentId)!.add(cap.id);
    }
  }
  for (const edge of edges) {
    if (edge.type === "CHILD_OF") {
      const child = nodeMap.get(edge.sourceId);
      const parent = nodeMap.get(edge.targetId);
      if (child?.type === "Formaga" && parent?.type === "Formaga") {
        if (!childrenByParent.has(parent.id)) childrenByParent.set(parent.id, new Set());
        childrenByParent.get(parent.id)!.add(child.id);
      }
    } else if (edge.type === "PARENT_OF") {
      const parent = nodeMap.get(edge.sourceId);
      const child = nodeMap.get(edge.targetId);
      if (child?.type === "Formaga" && parent?.type === "Formaga") {
        if (!childrenByParent.has(parent.id)) childrenByParent.set(parent.id, new Set());
        childrenByParent.get(parent.id)!.add(child.id);
      }
    }
  }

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
      level: cap.level ?? 1,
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
