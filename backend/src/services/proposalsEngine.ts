import crypto from "crypto";
import { EANode, EAEdge, GraphStoreAdapter } from "../types/coreTypes";

export type StructuralProposalKind = "NyRelation" | "TaBortRelation" | "NyttObjekt" | "Paverkan";

export interface StructuralProposalRecord {
  id: string;
  batchId: string;
  batchTitle: string;
  proposalKind: StructuralProposalKind;
  dedupKey: string;
  agentSource: string;
  confidence: number;
  rationale: string;
  sourceRef?: string;
  status: "pending" | "accepted" | "rejected";
  createdAt: string;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewComment?: string;

  // Payload beroende på proposalKind
  edgePayload?: EAEdge;
  targetEdgeId?: string;
  nodePayload?: EANode;
  impactPayload?: {
    initiativeId: string;
    initiativeName?: string;
    objectId: string;
    objectName: string;
    objectType: string;
    changeType: "Införs" | "Förändras" | "Avvecklas" | "Tar över" | "Ej påverkad";
    changeCategories?: string[];
    optionIds?: string[];
    replacesObjectId?: string;
  };
}

let structuralProposalsStore: StructuralProposalRecord[] = [
  {
    id: "sprop-seed-1",
    batchId: "batch-seed-netpol",
    batchTitle: "Nätverksanalys Q2 – Betalningsflöden",
    proposalKind: "NyRelation",
    dedupKey: "NyRelation:app-5:CONSUMES_SERVICE:srv-0",
    agentSource: "NetworkPolicy Discovery Agent",
    confidence: 91,
    rationale: "Observerad mTLS-trafik (42 req/s) från Logistics API Router mot Customer Profile REST API v2.",
    sourceRef: "k8s://prod/netpol-logistics-egress",
    status: "pending",
    createdAt: new Date(Date.now() - 3 * 3600 * 1000).toISOString(),
    edgePayload: {
      id: "edge-prop-app5-srv0",
      sourceId: "app-5",
      targetId: "srv-0",
      type: "CONSUMES_SERVICE",
      coupling: 0.20,
      kontrakt: "openapi://customer-profile/v2"
    }
  },
  {
    id: "sprop-seed-2",
    batchId: "batch-seed-netpol",
    batchTitle: "Nätverksanalys Q2 – Betalningsflöden",
    proposalKind: "Paverkan",
    dedupKey: "Paverkan:init-slag-1:app-5:Förändras",
    agentSource: "Impact Traversal Agent",
    confidence: 86,
    rationale: "Logistics API Router läser fakturastatus via händelsebussen och behöver uppdatera Avro-schema vid Mainframe-avveckling.",
    sourceRef: "MCP get_derived_impact (2 led)",
    status: "pending",
    createdAt: new Date(Date.now() - 3 * 3600 * 1000).toISOString(),
    impactPayload: {
      initiativeId: "init-slag-1",
      initiativeName: "Slag 1: Klyv & Avveckla Mainframe Billing",
      objectId: "app-5",
      objectName: "Logistics API Router",
      objectType: "Applikation",
      changeType: "Förändras",
      changeCategories: ["Integration", "Kontraktsändring"]
    }
  }
];

// Avslagna nycklar fungerar som permanent ignoreringslista så agenter inte föreslår samma sak igen
const rejectedDedupKeys = new Map<string, { rejectedAt: string; rejectedBy: string; reason?: string }>();

export function listStructuralProposals(statusFilter?: string, batchFilter?: string): {
  proposals: StructuralProposalRecord[];
  ignoredKeys: Array<{ dedupKey: string; rejectedAt: string; rejectedBy: string; reason?: string }>;
} {
  let list = [...structuralProposalsStore];
  if (statusFilter && statusFilter !== "ALL") {
    list = list.filter(p => p.status === statusFilter);
  }
  if (batchFilter) {
    list = list.filter(p => p.batchId === batchFilter);
  }
  return {
    proposals: list,
    ignoredKeys: Array.from(rejectedDedupKeys.entries()).map(([dedupKey, meta]) => ({ dedupKey, ...meta }))
  };
}

export function isProposalKeyIgnored(dedupKey: string): boolean {
  return rejectedDedupKeys.has(dedupKey);
}

export function clearIgnoredProposalKey(dedupKey: string): boolean {
  return rejectedDedupKeys.delete(dedupKey);
}

export function submitStructuralProposalsBatch(input: {
  batchId?: string;
  batchTitle?: string;
  agentSource?: string;
  dryRun?: boolean;
  forceOverrideIgnoreList?: boolean;
  items: Array<{
    proposalKind: StructuralProposalKind;
    confidence?: number;
    rationale: string;
    sourceRef?: string;
    edgePayload?: EAEdge;
    targetEdgeId?: string;
    nodePayload?: EANode;
    impactPayload?: StructuralProposalRecord["impactPayload"];
  }>;
  alsoAffectedLookup?: (objectId: string, excludeInitiativeId: string) => Array<{ initiativeId: string; initiativeName: string; changeType: string }>;
}) {
  const batchId = input.batchId || `batch-${crypto.randomUUID().split("-")[0]}`;
  const batchTitle = input.batchTitle || `Agentförslag (${new Date().toISOString().slice(0, 10)})`;
  const agentSource = input.agentSource || "MCP Strukturagent";

  const created: StructuralProposalRecord[] = [];
  const skippedIgnored: Array<{ dedupKey: string; reason: string }> = [];
  const skippedDuplicatePending: string[] = [];
  const crossInitiativeWarnings: Array<{
    objectId: string;
    objectName: string;
    alsoIn: Array<{ initiativeId: string; initiativeName: string; changeType: string }>;
  }> = [];

  for (const item of input.items) {
    let dedupKey = "";
    if (item.proposalKind === "NyRelation" && item.edgePayload) {
      dedupKey = `NyRelation:${item.edgePayload.sourceId}:${item.edgePayload.type}:${item.edgePayload.targetId}`;
    } else if (item.proposalKind === "TaBortRelation") {
      dedupKey = `TaBortRelation:${item.targetEdgeId || "unknown"}`;
    } else if (item.proposalKind === "NyttObjekt" && item.nodePayload) {
      dedupKey = `NyttObjekt:${item.nodePayload.type}:${item.nodePayload.name.toLowerCase().trim()}`;
    } else if (item.proposalKind === "Paverkan" && item.impactPayload) {
      dedupKey = `Paverkan:${item.impactPayload.initiativeId}:${item.impactPayload.objectId}:${item.impactPayload.changeType}`;
      if (input.alsoAffectedLookup) {
        const collisions = input.alsoAffectedLookup(item.impactPayload.objectId, item.impactPayload.initiativeId);
        if (collisions.length > 0) {
          crossInitiativeWarnings.push({
            objectId: item.impactPayload.objectId,
            objectName: item.impactPayload.objectName,
            alsoIn: collisions
          });
        }
      }
    }

    if (!input.forceOverrideIgnoreList && rejectedDedupKeys.has(dedupKey)) {
      const meta = rejectedDedupKeys.get(dedupKey)!;
      skippedIgnored.push({
        dedupKey,
        reason: `Tidigare avslagen av ${meta.rejectedBy} (${meta.reason || "Ignoreringslista"})`
      });
      continue;
    }

    const existingPending = structuralProposalsStore.find(p => p.dedupKey === dedupKey && p.status === "pending");
    if (existingPending) {
      skippedDuplicatePending.push(dedupKey);
      continue;
    }

    const rec: StructuralProposalRecord = {
      id: `sprop-${crypto.randomUUID().split("-")[0]}`,
      batchId,
      batchTitle,
      proposalKind: item.proposalKind,
      dedupKey,
      agentSource,
      confidence: item.confidence ?? 85,
      rationale: item.rationale,
      sourceRef: item.sourceRef,
      status: "pending",
      createdAt: new Date().toISOString(),
      edgePayload: item.edgePayload,
      targetEdgeId: item.targetEdgeId,
      nodePayload: item.nodePayload,
      impactPayload: item.impactPayload
    };
    created.push(rec);
  }

  if (!input.dryRun && created.length > 0) {
    structuralProposalsStore = [...created, ...structuralProposalsStore];
  }

  return {
    dryRun: Boolean(input.dryRun),
    batchId,
    batchTitle,
    createdCount: created.length,
    proposals: created,
    skippedIgnored,
    skippedDuplicatePending,
    crossInitiativeWarnings
  };
}

export async function decideStructuralProposal(
  proposalId: string,
  decision: "accepted" | "rejected",
  reviewerName: string,
  comment: string | undefined,
  store: GraphStoreAdapter,
  applyImpactCallback?: (impact: NonNullable<StructuralProposalRecord["impactPayload"]>) => void
): Promise<StructuralProposalRecord> {
  const idx = structuralProposalsStore.findIndex(p => p.id === proposalId);
  if (idx === -1) throw new Error(`Strukturförslag '${proposalId}' hittades inte.`);

  const current = structuralProposalsStore[idx];
  const updated: StructuralProposalRecord = {
    ...current,
    status: decision,
    reviewedBy: reviewerName || "Arkitekt",
    reviewedAt: new Date().toISOString(),
    reviewComment: comment
  };

  if (decision === "rejected") {
    rejectedDedupKeys.set(current.dedupKey, {
      rejectedAt: updated.reviewedAt!,
      rejectedBy: updated.reviewedBy!,
      reason: comment || "Avslaget vid arkitekturgranskning"
    });
  } else if (decision === "accepted") {
    if (current.proposalKind === "NyRelation" && current.edgePayload) {
      await store.upsertEdge(current.edgePayload);
    } else if (current.proposalKind === "TaBortRelation" && current.targetEdgeId) {
      await store.deleteEdge(current.targetEdgeId);
    } else if (current.proposalKind === "NyttObjekt" && current.nodePayload) {
      await store.upsertNode(current.nodePayload);
    } else if (current.proposalKind === "Paverkan" && current.impactPayload && applyImpactCallback) {
      applyImpactCallback(current.impactPayload);
    }
  }

  structuralProposalsStore[idx] = updated;
  return updated;
}

export async function decideStructuralBatch(
  batchId: string,
  decision: "accepted" | "rejected",
  reviewerName: string,
  comment: string | undefined,
  store: GraphStoreAdapter,
  applyImpactCallback?: (impact: NonNullable<StructuralProposalRecord["impactPayload"]>) => void
): Promise<StructuralProposalRecord[]> {
  const pendingInBatch = structuralProposalsStore.filter(p => p.batchId === batchId && p.status === "pending");
  const results: StructuralProposalRecord[] = [];
  for (const p of pendingInBatch) {
    const res = await decideStructuralProposal(p.id, decision, reviewerName, comment, store, applyImpactCallback);
    results.push(res);
  }
  return results;
}
