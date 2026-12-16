import crypto from "crypto";
import { EANode, EAEdge, GraphStoreAdapter, resolveVendorDomain } from "../types/coreTypes";
import { persistDomainSlice, registerDomainSliceHydrator } from "./statePersistence";

export interface FieldProposalRecord {
  id: string;
  title: string;
  agentSource: string;
  targetId: string;
  targetEntity: string;
  targetType: string;
  field: string;
  currentValue: string;
  proposedValue: string;
  source?: string;
  confidence: number;
  rationale: string;
  status: "pending" | "accepted" | "rejected";
  timestamp: string;
  reviewedBy?: string;
  reviewedByEmail?: string;
  reviewedAt?: string;
  reviewComment?: string;
}

export interface CreateFieldProposalInput {
  objectId: string;
  fieldName: string;
  proposedValue: string;
  source?: string;
  rationale?: string;
  confidence?: number;
  agentSource?: string;
  title?: string;
}

export function createDefaultFieldProposals(): FieldProposalRecord[] {
  return [
    {
      id: "prop-1",
      title: "Uppdatera SLO-mål för Customer Web Portal",
      agentSource: "Codebase Scanner Agent",
      targetId: "app-0",
      targetEntity: "Customer Web Portal",
      targetType: "Applikation",
      field: "targetAvailabilitySlo",
      currentValue: "99.95%",
      proposedValue: "99.99%",
      source: "Terraform / Cloud Run SLA config",
      confidence: 94,
      rationale: "Observerad multi-region failover och redundant Cloud Run-konfiguration stödjer 99.99% tillgänglighet.",
      status: "pending",
      timestamp: new Date(Date.now() - 2 * 3600 * 1000).toISOString()
    },
    {
      id: "prop-2",
      title: "Justera teknisk skuld för Payment Broker Gateway",
      agentSource: "Repo & Runtime Analyzer",
      targetId: "app-2",
      targetEntity: "Payment Broker Gateway",
      targetType: "Applikation",
      field: "techDebt",
      currentValue: "Medium",
      proposedValue: "High",
      source: "Dependency Audit / SBOM",
      confidence: 89,
      rationale: "Synkron koppling mot Mainframe Billing Engine ökar förändringskostnaden tills glidlagret är infört.",
      status: "pending",
      timestamp: new Date(Date.now() - 5 * 3600 * 1000).toISOString()
    },
    {
      id: "prop-3",
      title: "Rekommendera TIME-åtgärd Eliminate för Mainframe Billing Engine",
      agentSource: "AURA Portfolio Agent",
      targetId: "app-4",
      targetEntity: "Mainframe Billing Engine",
      targetType: "Applikation",
      field: "action",
      currentValue: "Migrate",
      proposedValue: "Eliminate",
      source: "Scenario ADR & TCO-kalkyl",
      confidence: 91,
      rationale: "Hög underhållskostnad och 60-månaders releasecykel motiverar avveckling efter CloudPay Target Ledger-migrering.",
      status: "accepted",
      timestamp: new Date(Date.now() - 24 * 3600 * 1000).toISOString(),
      reviewedBy: "Chefsarkitekt",
      reviewedAt: new Date(Date.now() - 12 * 3600 * 1000).toISOString()
    }
  ];
}

export type StructuralProposalKind =
  | "NyRelation"
  | "TaBortRelation"
  | "NyttObjekt"
  | "Paverkan"
  | "Krav"
  | "Provning"
  | "Kandidat"
  | "Sondering";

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
  reviewedByEmail?: string;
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
  requirementPayload?: {
    initiativeId: string;
    procurementId?: string;
    reqKey?: string;
    title: string;
    area: string;
    sheet?: "1 Baskrav" | "2 Funktionella krav" | "3 Leverans- & SaaS-krav";
    requirementText: string;
    catalogTyp?: "Skall" | "Bör";
    typ: "Skall" | "Bör" | "Redogör";
    typMotivering?: string;
    isDriver?: boolean;
    acceptanceCriterion?: string;
    duplicateWarnings?: string[];
    versionAdvice?: string;
    conflictImpactNote?: string;
  };
  reviewPayload?: {
    initiativeId: string;
    procurementId?: string;
    objectId: string;
    objectName: string;
    objectType: string;
    triggerReason: string;
  };
  candidatePayload?: {
    procurementId?: string;
    decisionId?: string;
    optionName?: string;
    vendorNode?: EANode;
    productNode?: EANode;
  };
  sonderingPayload?: {
    procurementId: string;
    decisionId?: string;
    optionName: string;
    vendorName: string;
    legalName?: string;
    vendorDomain?: string;
    domain: string;
    parentVendorId?: string;
    infraOwnerId?: string;
    assessments: Array<{
      reqKey: string;
      value?: "Uppfyllt" | "Delvis" | "Ej uppfyllt" | "Okänt";
      varde?: "Uppfyllt" | "Delvis" | "Ej uppfyllt" | "Okänt";
      source?: string;
      kalla?: string;
      quote?: string;
      citat?: string;
      url?: string;
      confidence?: "Hög" | "Medel" | "Låg";
      konfidens?: "Hög" | "Medel" | "Låg";
      sourceClass?: "Oberoende" | "Leverantörens" | "Egen";
      kallklass?: "Oberoende" | "Leverantörens" | "Egen";
    }>;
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
      coupling: 0.2,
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

const rejectedDedupKeys = new Map<string, { rejectedAt: string; rejectedBy: string; reason?: string }>();

// Optional domain hooks registered by procurement/assessment engines to apply accepted proposals without circular imports
let domainProposalHook:
  | ((proposal: StructuralProposalRecord, store: GraphStoreAdapter) => Promise<void> | void)
  | undefined;

export function registerDomainProposalApplyHook(
  hook: (proposal: StructuralProposalRecord, store: GraphStoreAdapter) => Promise<void> | void
) {
  domainProposalHook = hook;
}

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
  const deleted = rejectedDedupKeys.delete(dedupKey);
  if (deleted) {
    void persistDomainSlice("proposals", {
      proposals: structuralProposalsStore,
      rejectedKeys: Array.from(rejectedDedupKeys.entries())
    });
  }
  return deleted;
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
    requirementPayload?: StructuralProposalRecord["requirementPayload"];
    reviewPayload?: StructuralProposalRecord["reviewPayload"];
    candidatePayload?: StructuralProposalRecord["candidatePayload"];
    sonderingPayload?: StructuralProposalRecord["sonderingPayload"];
  }>;
  alsoAffectedLookup?: (
    objectId: string,
    excludeInitiativeId: string
  ) => Array<{ initiativeId: string; initiativeName: string; changeType: string }>;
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
    } else if (item.proposalKind === "Krav" && item.requirementPayload) {
      const rp = item.requirementPayload;
      dedupKey = `Krav:${rp.procurementId || rp.initiativeId}:${(rp.reqKey || rp.title).toLowerCase().trim()}`;
    } else if (item.proposalKind === "Provning" && item.reviewPayload) {
      const rv = item.reviewPayload;
      dedupKey = `Provning:${rv.procurementId || rv.initiativeId}:${rv.objectId}`;
    } else if (item.proposalKind === "Kandidat" && item.candidatePayload) {
      const cp = item.candidatePayload;
      const keyPart =
        resolveVendorDomain(cp.vendorNode) ||
        cp.productNode?.name?.toLowerCase().trim() ||
        cp.vendorNode?.name?.toLowerCase().trim() ||
        "cand";
      dedupKey = `Kandidat:${cp.procurementId || "global"}:${keyPart}`;
    } else if (item.proposalKind === "Sondering" && item.sonderingPayload) {
      const sp = item.sonderingPayload;
      dedupKey = `Sondering:${sp.procurementId}:${sp.domain.toLowerCase().trim()}:${sp.optionName.toLowerCase().trim()}`;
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
      impactPayload: item.impactPayload,
      requirementPayload: item.requirementPayload,
      reviewPayload: item.reviewPayload,
      candidatePayload: item.candidatePayload,
      sonderingPayload: item.sonderingPayload
    };
    created.push(rec);
  }

  if (!input.dryRun && created.length > 0) {
    structuralProposalsStore = [...created, ...structuralProposalsStore];
    void persistDomainSlice("proposals", {
      proposals: structuralProposalsStore,
      rejectedKeys: Array.from(rejectedDedupKeys.entries())
    });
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
  applyImpactCallback?: (impact: NonNullable<StructuralProposalRecord["impactPayload"]>) => void,
  reviewerEmail?: string
): Promise<StructuralProposalRecord> {
  const idx = structuralProposalsStore.findIndex(p => p.id === proposalId);
  if (idx === -1) {
    const err = new Error(`Strukturförslag '${proposalId}' hittades inte.`) as Error & { statusCode?: number };
    err.statusCode = 404;
    throw err;
  }

  const current = structuralProposalsStore[idx];
  if (current.status !== "pending") {
    const err = new Error(
      `Strukturförslag '${proposalId}' har redan status '${current.status}' och kan inte beslutas på nytt.`
    ) as Error & { statusCode?: number };
    err.statusCode = 409;
    throw err;
  }

  const updated: StructuralProposalRecord = {
    ...current,
    status: decision,
    reviewedBy: reviewerName,
    ...(reviewerEmail ? { reviewedByEmail: reviewerEmail } : {}),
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
    } else if (domainProposalHook) {
      await domainProposalHook(current, store);
    }
  }

  structuralProposalsStore[idx] = updated;
  void persistDomainSlice("proposals", {
    proposals: structuralProposalsStore,
    rejectedKeys: Array.from(rejectedDedupKeys.entries())
  });
  return updated;
}

export async function decideStructuralBatch(
  batchId: string,
  decision: "accepted" | "rejected",
  reviewerName: string,
  comment: string | undefined,
  store: GraphStoreAdapter,
  applyImpactCallback?: (impact: NonNullable<StructuralProposalRecord["impactPayload"]>) => void,
  reviewerEmail?: string
): Promise<StructuralProposalRecord[]> {
  const allInBatch = structuralProposalsStore.filter(p => p.batchId === batchId);
  if (allInBatch.length === 0) {
    const err = new Error(`Förslagsomgång '${batchId}' hittades inte.`) as Error & { statusCode?: number };
    err.statusCode = 404;
    throw err;
  }
  const pendingInBatch = allInBatch.filter(p => p.status === "pending");
  if (pendingInBatch.length === 0) {
    const err = new Error(
      `Alla förslag i omgång '${batchId}' är redan beslutade och kan inte beslutas på nytt.`
    ) as Error & { statusCode?: number };
    err.statusCode = 409;
    throw err;
  }
  const results: StructuralProposalRecord[] = [];
  for (const p of pendingInBatch) {
    const res = await decideStructuralProposal(
      p.id,
      decision,
      reviewerName,
      comment,
      store,
      applyImpactCallback,
      reviewerEmail
    );
    results.push(res);
  }
  return results;
}

registerDomainSliceHydrator("proposals", payload => {
  if (payload && typeof payload === "object") {
    const rec = payload as {
      proposals?: StructuralProposalRecord[];
      rejectedKeys?: Array<[string, { rejectedAt: string; rejectedBy: string; reason?: string }]>;
    };
    if (Array.isArray(rec.proposals)) {
      structuralProposalsStore = rec.proposals;
    }
    if (Array.isArray(rec.rejectedKeys)) {
      rejectedDedupKeys.clear();
      for (const [k, v] of rec.rejectedKeys) {
        rejectedDedupKeys.set(k, v);
      }
    }
  }
});
