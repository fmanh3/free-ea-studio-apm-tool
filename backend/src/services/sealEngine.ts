import {
  EANode,
  EAEdge,
  EANodeFieldName,
  GraphStoreAdapter,
  isTeamOwnedEANode,
  type StewardshipDispensationDto
} from "../types/coreTypes";
import { bindTransactionAsDatabase, type SqlDatabase } from "../db/database";
import { createGovernanceRepo } from "../db/repos/governanceRepo";
import { createGraphRepo } from "../db/repos/graphRepo";
import {
  AppComponentVersionBinding,
  ComponentVersionRecord,
  evaluateAllAppsLifecycle,
  TechnicalLifecycleRiskLevel
} from "./lifecycleEngine";

export type QualitySealStatus = "Bekräftad" | "Behöver kontroll" | "Ej bekräftad";

export const SEAL_FRESHNESS_DAYS = 180;

const MONITORED_SEAL_FIELDS: Array<EANodeFieldName> = [
  "tempo",
  "criticality",
  "techDebt",
  "architectureState",
  "portfolioAction",
  "operationalState",
  "lifecycleState",
  "workState",
  "security",
  "targetAvailabilitySlo",
  "ownerTeamId",
  "domainId",
  "gdpr",
  "confidentiality",
  "version",
  "endOfLifeDate"
];

export interface NodeQualitySeal {
  nodeId: string;
  nodeName: string;
  nodeType: string;
  ownerTeamId?: string;
  ownerTeamName?: string;
  status: QualitySealStatus;
  reason: string;
  confirmedAt?: string;
  confirmedBy?: string;
  daysSinceConfirmed?: number;
  lifecycleRisk?: TechnicalLifecycleRiskLevel;
}

export function computeNodeQualitySeal(
  node: EANode,
  teamMap: Map<string, EANode>,
  lifecycleRisk?: TechnicalLifecycleRiskLevel,
  refDate: Date = new Date()
): NodeQualitySeal {
  const ownerTeamId = isTeamOwnedEANode(node) ? node.ownerTeamId : undefined;
  const ownerTeamName = ownerTeamId ? teamMap.get(ownerTeamId)?.name : undefined;

  if (node.needsReview) {
    return {
      nodeId: node.id,
      nodeName: node.name,
      nodeType: node.type,
      ownerTeamId,
      ownerTeamName,
      status: "Behöver kontroll",
      reason: node.needsReviewReason || "Flaggad för förvaltningskontroll",
      confirmedAt: node.confirmedAt,
      confirmedBy: node.confirmedBy,
      lifecycleRisk
    };
  }

  if (lifecycleRisk === "Utgången (EOL)") {
    return {
      nodeId: node.id,
      nodeName: node.name,
      nodeType: node.type,
      ownerTeamId,
      ownerTeamName,
      status: "Behöver kontroll",
      reason: "Sigill brutet automatiskt: Styrande komponentversion har passerat EOL",
      confirmedAt: node.confirmedAt,
      confirmedBy: node.confirmedBy,
      lifecycleRisk
    };
  }

  if (node.confirmedAt) {
    const parsed = new Date(node.confirmedAt);
    if (!Number.isNaN(parsed.getTime())) {
      const days = Math.max(0, Math.floor((refDate.getTime() - parsed.getTime()) / (1000 * 3600 * 24)));
      if (days <= SEAL_FRESHNESS_DAYS) {
        return {
          nodeId: node.id,
          nodeName: node.name,
          nodeType: node.type,
          ownerTeamId,
          ownerTeamName,
          status: "Bekräftad",
          reason: `Bekräftad för ${days} dagar sedan av ${node.confirmedBy || "förvaltningsteam"}`,
          confirmedAt: node.confirmedAt,
          confirmedBy: node.confirmedBy,
          daysSinceConfirmed: days,
          lifecycleRisk
        };
      }
      return {
        nodeId: node.id,
        nodeName: node.name,
        nodeType: node.type,
        ownerTeamId,
        ownerTeamName,
        status: "Ej bekräftad",
        reason: `Bekräftelsen har löpt ut (${days} dagar > ${SEAL_FRESHNESS_DAYS} dagar)`,
        confirmedAt: node.confirmedAt,
        confirmedBy: node.confirmedBy,
        daysSinceConfirmed: days,
        lifecycleRisk
      };
    }
  }

  return {
    nodeId: node.id,
    nodeName: node.name,
    nodeType: node.type,
    ownerTeamId,
    ownerTeamName,
    status: "Ej bekräftad",
    reason: "Saknar aktuell sigillbekräftelse från förvaltande team",
    lifecycleRisk
  };
}

/**
 * Sigillvakt (Seal-Breaker Guard): om ett tidigare bekräftat objekt får ändrade kärnattribut
 * bryts sigillet automatiskt till "Behöver kontroll" tills en människa bekräftar posten på nytt.
 */
export function applySealGuardOnNodeUpdate(existing: EANode | undefined, incoming: EANode): EANode {
  if (!existing || !existing.confirmedAt) return incoming;

  const changedFields: string[] = [];
  const existingMap = new Map<string, unknown>(Object.entries(existing));
  const incomingMap = new Map<string, unknown>(Object.entries(incoming));
  for (const field of MONITORED_SEAL_FIELDS) {
    const nextVal = incomingMap.get(field);
    if (nextVal !== undefined && nextVal !== existingMap.get(field)) {
      changedFields.push(String(field));
    }
  }

  if (changedFields.length > 0 && incoming.confirmedAt === existing.confirmedAt) {
    return {
      ...incoming,
      needsReview: true,
      needsReviewReason: `Sigillvakt: Fält ändrade (${changedFields.join(", ")}) sedan senaste bekräftelse`
    };
  }
  return incoming;
}

export async function confirmNodeStewardshipSeal(
  store: GraphStoreAdapter,
  nodeId: string,
  reviewerName: string
): Promise<EANode> {
  const { nodes } = await store.getGraph();
  const target = nodes.find(n => n.id === nodeId);
  if (!target) throw new Error(`Objektet '${nodeId}' hittades inte.`);

  const updated: EANode = {
    ...target,
    confirmedAt: new Date().toISOString(),
    confirmedBy: reviewerName || "Förvaltningsansvarig",
    needsReview: false,
    needsReviewReason: undefined
  };
  return store.upsertNode(updated);
}

export async function flagNodeStewardshipReview(
  store: GraphStoreAdapter,
  nodeId: string,
  reason: string,
  flaggedBy: string
): Promise<EANode> {
  const { nodes } = await store.getGraph();
  const target = nodes.find(n => n.id === nodeId);
  if (!target) throw new Error(`Objektet '${nodeId}' hittades inte.`);

  const updated: EANode = {
    ...target,
    needsReview: true,
    needsReviewReason: reason || "Manuellt flaggad för kontroll",
    flaggedBy: flaggedBy || "Arkitekt",
    flaggedAt: new Date().toISOString()
  };
  return store.upsertNode(updated);
}

export function buildStewardshipAndQualitySummary(
  nodes: EANode[],
  edges: EAEdge[],
  filterTeamId?: string,
  lifecycleState?: {
    versions?: readonly ComponentVersionRecord[];
    bindings?: readonly AppComponentVersionBinding[];
  }
) {
  const STEWARDSHIP_TYPES = new Set(["Applikation", "Service", "Komponent", "Integration", "Information", "Formaga", "Produktomrade"]);
  const teamMap = new Map(nodes.filter(n => n.type === "Team").map(t => [t.id, t]));
  const appLifecycles = new Map(
    evaluateAllAppsLifecycle(
      nodes,
      edges,
      new Date(),
      lifecycleState?.versions,
      lifecycleState?.bindings
    ).map(ev => [ev.appId, ev.riskLevel])
  );

  const relevantNodes = nodes.filter(n => STEWARDSHIP_TYPES.has(n.type));
  const seals = relevantNodes.map(n => computeNodeQualitySeal(n, teamMap, appLifecycles.get(n.id)));

  const filteredSeals = filterTeamId && filterTeamId !== "ALL"
    ? seals.filter(s => s.ownerTeamId === filterTeamId)
    : seals;

  // Sort worklist: "Behöver kontroll" first, then "Ej bekräftad", then "Bekräftad"
  const statusOrder: Record<QualitySealStatus, number> = {
    "Behöver kontroll": 0,
    "Ej bekräftad": 1,
    "Bekräftad": 2
  };
  filteredSeals.sort((a, b) => statusOrder[a.status] - statusOrder[b.status]);

  const byTeam = Array.from(teamMap.values()).map(team => {
    const teamItems = seals.filter(s => s.ownerTeamId === team.id);
    const confirmed = teamItems.filter(s => s.status === "Bekräftad").length;
    const needsReview = teamItems.filter(s => s.status === "Behöver kontroll").length;
    const unconfirmed = teamItems.filter(s => s.status === "Ej bekräftad").length;
    const total = teamItems.length;
    return {
      teamId: team.id,
      teamName: team.name,
      total,
      confirmed,
      needsReview,
      unconfirmed,
      freshnessPct: total > 0 ? Math.round((confirmed / total) * 100) : 100
    };
  });

  const orphanObjects = relevantNodes
    .filter(
      n =>
        (n.type === "Applikation" || n.type === "Service" || n.type === "Komponent" || n.type === "Produktomrade") &&
        !n.ownerTeamId
    )
    .map(n => ({ id: n.id, name: n.name, type: n.type }));

  const nodeMap = new Map(nodes.map(n => [n.id, n]));
  const personMap = new Map(nodes.filter(n => n.type === "Person").map(p => [p.id, p]));
  const refMs = Date.now();
  const dispensations: StewardshipDispensationDto[] = nodes
    .filter((n): n is Extract<EANode, { type: "Avvikelse" }> => n.type === "Avvikelse")
    .filter(avv => !filterTeamId || filterTeamId === "ALL" || avv.ownerTeamId === filterTeamId)
    .map(avv => {
      const affectedIdSet = new Set<string>(avv.affectedObjectIds ?? []);
      for (const e of edges) {
        if (e.sourceId === avv.id && e.type === "APPLIES_TO") {
          affectedIdSet.add(e.targetId);
        }
      }
      const affectedObjects = Array.from(affectedIdSet)
        .map(id => nodeMap.get(id))
        .filter((n): n is EANode => Boolean(n))
        .map(n => ({ id: n.id, name: n.name, type: n.type }));

      let daysUntilExpiry: number | null = null;
      if (avv.expiresAt) {
        const parsedMs = Date.parse(`${avv.expiresAt.slice(0, 10)}T23:59:59Z`);
        if (!Number.isNaN(parsedMs)) {
          daysUntilExpiry = Math.floor((parsedMs - refMs) / 86_400_000);
        }
      }
      const isOpen = avv.status !== "Resolved";
      const isExpired = isOpen && daysUntilExpiry !== null && daysUntilExpiry < 0;
      const isExpiringSoon = isOpen && daysUntilExpiry !== null && daysUntilExpiry >= 0 && daysUntilExpiry <= 60;

      return {
        id: avv.id,
        name: avv.name,
        code: avv.code,
        exceptionDomain: avv.exceptionDomain || "Architecture",
        severity: avv.severity || "Medium",
        status: avv.status || "Open",
        expiresAt: avv.expiresAt,
        daysUntilExpiry,
        isExpired,
        isExpiringSoon,
        ownerTeamId: avv.ownerTeamId,
        ownerTeamName: avv.ownerTeamId ? teamMap.get(avv.ownerTeamId)?.name : undefined,
        approvedByPersonId: avv.approvedByPersonId,
        approvedByName: avv.approvedByPersonId ? personMap.get(avv.approvedByPersonId)?.name : undefined,
        remediationPlan: avv.remediationPlan,
        affectedObjects
      };
    })
    .sort((a, b) => {
      if (a.isExpired !== b.isExpired) return a.isExpired ? -1 : 1;
      if (a.isExpiringSoon !== b.isExpiringSoon) return a.isExpiringSoon ? -1 : 1;
      const aDays = a.daysUntilExpiry ?? Number.POSITIVE_INFINITY;
      const bDays = b.daysUntilExpiry ?? Number.POSITIVE_INFINITY;
      if (aDays !== bDays) return aDays - bDays;
      return a.name.localeCompare(b.name, "sv");
    });

  return {
    totalTracked: seals.length,
    confirmedCount: seals.filter(s => s.status === "Bekräftad").length,
    needsReviewCount: seals.filter(s => s.status === "Behöver kontroll").length,
    unconfirmedCount: seals.filter(s => s.status === "Ej bekräftad").length,
    orphanObjects,
    byTeam,
    worklist: filteredSeals,
    dispensations,
    expiringOrExpiredDispensationsCount: dispensations.filter(d => d.isExpired || d.isExpiringSoon).length
  };
}

export async function breakQualitySealInDb(
  sqlDb: SqlDatabase,
  nodeId: string,
  brokenBy: string,
  reason: string
): Promise<void> {
  await createGovernanceRepo(sqlDb).breakQualitySeal(nodeId, brokenBy, reason);
}

export async function confirmNodeStewardshipSealInDb(
  sqlDb: SqlDatabase,
  params: {
    nodeId: string;
    reviewerName: string;
    reviewerEmail?: string;
  }
): Promise<EANode> {
  return sqlDb.withTransaction(async tx => {
    const txDb = bindTransactionAsDatabase(tx, sqlDb.dialect);
    const txGraph = createGraphRepo(txDb);
    const txGov = createGovernanceRepo(txDb);
    const adapter: GraphStoreAdapter = {
      getGraph: () => txGraph.getGraph(),
      upsertNode: async (n: EANode) => (await txGraph.upsertNode(n)).node,
      deleteNode: async (id: string) => {
        await txGraph.deleteNode(id);
      },
      upsertEdge: async (e: EAEdge) => (await txGraph.upsertEdge(e)).edge,
      deleteEdge: async (id: string) => {
        await txGraph.deleteEdge(id);
      }
    };
    const resNode = await confirmNodeStewardshipSeal(adapter, params.nodeId, params.reviewerName);
    const confirmedAt = resNode.confirmedAt || new Date().toISOString();
    await txGov.upsertQualitySeal({
      nodeId: resNode.id,
      status: "Bekräftad",
      confirmedBy: params.reviewerName,
      confirmedByEmail: params.reviewerEmail,
      confirmedAt,
      needsReview: false
    });
    return resNode;
  });
}

export async function flagNodeStewardshipReviewInDb(
  sqlDb: SqlDatabase,
  params: {
    nodeId: string;
    reason: string;
    flaggedBy: string;
  }
): Promise<EANode> {
  return sqlDb.withTransaction(async tx => {
    const txDb = bindTransactionAsDatabase(tx, sqlDb.dialect);
    const txGraph = createGraphRepo(txDb);
    const txGov = createGovernanceRepo(txDb);
    const adapter: GraphStoreAdapter = {
      getGraph: () => txGraph.getGraph(),
      upsertNode: async (n: EANode) => (await txGraph.upsertNode(n)).node,
      deleteNode: async (id: string) => {
        await txGraph.deleteNode(id);
      },
      upsertEdge: async (e: EAEdge) => (await txGraph.upsertEdge(e)).edge,
      deleteEdge: async (id: string) => {
        await txGraph.deleteEdge(id);
      }
    };
    const flagged = await flagNodeStewardshipReview(adapter, params.nodeId, params.reason, params.flaggedBy);
    await txGov.breakQualitySeal(flagged.id, params.flaggedBy, params.reason);
    return flagged;
  });
}
