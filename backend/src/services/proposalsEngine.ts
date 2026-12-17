import crypto from "crypto";
import { EANode, EAEdge, resolveVendorDomain } from "../types/coreTypes";
import {
  HttpDomainError,
  SqlDatabase,
  bindTransactionAsDatabase
} from "../db/database";
import { createGovernanceRepo } from "../db/repos/governanceRepo";
import { createGraphRepo } from "../db/repos/graphRepo";
import { createTransformationRepo } from "../db/repos/transformationRepo";
import { applyInitiativeImpactToRecord, findOtherInitiativesTouchingObject } from "./initiativesEngine";
import {
  applyUpsertProcurementRequirement,
  buildP24ReviewProposalForImpactRow,
  normalizeVendorDomain
} from "./procurementEngine";
import { applyDecisionAssessmentsSubmission } from "./assessmentEngine";
import { isSafeUpdatableNodeField } from "./securityEngine";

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

const BASELINE_STRUCTURAL_PROPOSALS: readonly StructuralProposalRecord[] = [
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

export function createDefaultStructuralProposals(): StructuralProposalRecord[] {
  return structuredClone(BASELINE_STRUCTURAL_PROPOSALS) as StructuralProposalRecord[];
}

export type SubmitStructuralBatchInput = {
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
};

export interface IgnoredKeyMeta {
  rejectedAt?: string;
  rejectedBy?: string;
  reason?: string;
}

export function buildStructuralProposalsBatch(
  input: SubmitStructuralBatchInput,
  existingProposals: readonly StructuralProposalRecord[] = [],
  ignoredDedupKeys: ReadonlyMap<string, IgnoredKeyMeta> = new Map()
) {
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

    if (!input.forceOverrideIgnoreList && ignoredDedupKeys.has(dedupKey)) {
      const meta = ignoredDedupKeys.get(dedupKey)!;
      skippedIgnored.push({
        dedupKey,
        reason: `Tidigare avslagen av ${meta.rejectedBy || "granskare"} (${meta.reason || "Ignoreringslista"})`
      });
      continue;
    }

    const existingPending =
      existingProposals.some(p => p.dedupKey === dedupKey && p.status === "pending") ||
      created.some(p => p.dedupKey === dedupKey);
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

export async function submitStructuralProposalsBatchInDb(
  sqlDb: SqlDatabase,
  input: SubmitStructuralBatchInput
) {
  return sqlDb.withTransaction(async tx => {
    const txDb = bindTransactionAsDatabase(tx, sqlDb.dialect);
    const govRepo = createGovernanceRepo(txDb);
    const transRepo = createTransformationRepo(txDb);

    const ignoredRows = await txDb.query<{
      dedup_key: string;
      ignored_by: string | null;
      reason: string | null;
      created_at: unknown;
    }>("SELECT dedup_key, ignored_by, reason, created_at FROM ignored_dedup_keys");

    const ignoredMap = new Map<string, IgnoredKeyMeta>();
    for (const row of ignoredRows.rows) {
      ignoredMap.set(row.dedup_key, {
        rejectedBy: row.ignored_by ?? undefined,
        reason: row.reason ?? undefined
      });
    }

    const pendingEntries = await govRepo.listProposals({ category: "structural", status: "pending" });
    const existingPending = pendingEntries
      .filter((e): e is Extract<typeof e, { category: "structural" }> => e.category === "structural")
      .map(e => e.record);

    let effectiveInput = input;
    if (!input.alsoAffectedLookup && input.items.some(i => i.proposalKind === "Paverkan" && i.impactPayload)) {
      const initiatives = (await transRepo.listInitiatives()).map(i => i.record);
      effectiveInput = {
        ...input,
        alsoAffectedLookup: (objectId: string, excludeInitId: string) =>
          findOtherInitiativesTouchingObject(objectId, excludeInitId, initiatives)
      };
    }

    const batch = buildStructuralProposalsBatch(effectiveInput, existingPending, ignoredMap);
    if (!input.dryRun && batch.proposals.length > 0) {
      for (const prop of batch.proposals) {
        await govRepo.upsertStructuralProposal(prop);
      }
    }
    return batch;
  });
}

export function applyAcceptedFieldProposalToNode(
  node: EANode,
  proposal: FieldProposalRecord,
  reviewedBy: string,
  confirmedAt: string = new Date().toISOString()
): EANode {
  if (!isSafeUpdatableNodeField(proposal.field)) {
    throw new HttpDomainError(400, `Fältet '${proposal.field}' får inte uppdateras dynamiskt.`);
  }
  let nextVal: unknown = proposal.proposedValue;
  if (proposal.field === "tempo" || proposal.field === "annualTcoSek") {
    const num = Number(proposal.proposedValue);
    if (!Number.isNaN(num)) nextVal = num;
  } else if (proposal.field === "gdpr") {
    nextVal = proposal.proposedValue === "true";
  }
  return {
    ...node,
    [proposal.field]: nextVal,
    confirmedBy: reviewedBy,
    confirmedAt,
    needsReview: false,
    needsReviewReason: undefined
  };
}

export async function decideFieldProposalTransactional(
  sqlDb: SqlDatabase,
  params: {
    proposalId: string;
    decision: "accepted" | "rejected";
    reviewerName: string;
    reviewerEmail?: string;
    authMethod?: string;
    comment?: string;
    expectedRevision?: number;
    beforeCommitHook?: () => Promise<void> | void;
  }
): Promise<FieldProposalRecord> {
  return sqlDb.withTransaction(async tx => {
    const txDb = bindTransactionAsDatabase(tx, sqlDb.dialect);
    const govRepo = createGovernanceRepo(txDb);
    const graphRepo = createGraphRepo(txDb);

    const stored = await govRepo.getProposalById(params.proposalId);
    if (!stored || stored.category !== "field") {
      throw new HttpDomainError(404, "Förslag hittades inte.");
    }
    if (stored.record.status !== "pending") {
      throw new HttpDomainError(
        409,
        `Förslag '${params.proposalId}' har redan status '${stored.record.status}' och kan inte beslutas på nytt.`
      );
    }

    const decided = await govRepo.decideProposal({
      id: params.proposalId,
      decision: params.decision,
      reviewedBy: params.reviewerName,
      reviewedByEmail: params.reviewerEmail,
      comment: params.comment,
      expectedRevision: params.expectedRevision ?? stored.revision
    });
    if (!decided || decided.category !== "field") {
      throw new HttpDomainError(404, "Förslag hittades inte.");
    }

    if (params.decision === "accepted") {
      const targetNode = await graphRepo.getNodeById(stored.record.targetId);
      if (targetNode) {
        const confirmedAt = decided.record.reviewedAt || new Date().toISOString();
        const patchedNode = applyAcceptedFieldProposalToNode(
          targetNode.node,
          stored.record,
          params.reviewerName,
          confirmedAt
        );
        await graphRepo.upsertNode(patchedNode);
        await govRepo.upsertQualitySeal({
          nodeId: patchedNode.id,
          status: "Bekräftad",
          confirmedBy: params.reviewerName,
          confirmedByEmail: params.reviewerEmail,
          confirmedAt,
          needsReview: false
        });
      }
    }

    await govRepo.appendAuditEvent({
      id: `audit-${crypto.randomUUID()}`,
      eventType: `field_proposal.${params.decision}`,
      entityType: "proposal",
      entityId: params.proposalId,
      actorName: params.reviewerName,
      actorEmail: params.reviewerEmail,
      authMethod: params.authMethod,
      source: "GovernanceQueue",
      payload: {
        targetId: stored.record.targetId,
        field: stored.record.field,
        proposedValue: stored.record.proposedValue,
        comment: params.comment
      }
    });

    if (params.beforeCommitHook) {
      await params.beforeCommitHook();
    }

    return decided.record;
  });
}

async function applyStructuralDecisionWithinTx(
  txDb: SqlDatabase,
  stored: Extract<Awaited<ReturnType<ReturnType<typeof createGovernanceRepo>["getProposalById"]>>, { category: "structural" }>,
  params: {
    decision: "accepted" | "rejected";
    reviewerName: string;
    reviewerEmail?: string;
    authMethod?: string;
    comment?: string;
    expectedRevision?: number;
  }
): Promise<StructuralProposalRecord> {
  const govRepo = createGovernanceRepo(txDb);
  const graphRepo = createGraphRepo(txDb);
  const transRepo = createTransformationRepo(txDb);

  const current = stored.record;
  const decided = await govRepo.decideProposal({
    id: current.id,
    decision: params.decision,
    reviewedBy: params.reviewerName,
    reviewedByEmail: params.reviewerEmail,
    comment: params.comment,
    expectedRevision: params.expectedRevision ?? stored.revision
  });
  if (!decided || decided.category !== "structural") {
    throw new HttpDomainError(404, `Strukturförslag '${current.id}' hittades inte.`);
  }

  if (params.decision === "rejected") {
    await govRepo.ignoreDedupKey(
      current.dedupKey,
      params.reviewerName,
      params.comment || "Avslaget vid arkitekturgranskning"
    );
  } else {
    if (current.proposalKind === "NyRelation" && current.edgePayload) {
      await graphRepo.upsertEdge(current.edgePayload);
    } else if (current.proposalKind === "TaBortRelation" && current.targetEdgeId) {
      await graphRepo.deleteEdge(current.targetEdgeId);
    } else if (current.proposalKind === "NyttObjekt" && current.nodePayload) {
      await graphRepo.upsertNode(current.nodePayload);
    } else if (current.proposalKind === "Paverkan" && current.impactPayload) {
      const imp = current.impactPayload;
      const initEntry = await transRepo.getInitiativeById(imp.initiativeId);
      if (!initEntry) {
        throw new HttpDomainError(404, `Initiativ '${imp.initiativeId}' hittades inte.`);
      }
      const { updatedInitiative, row } = applyInitiativeImpactToRecord(initEntry.record, {
        objectId: imp.objectId,
        objectName: imp.objectName,
        objectType: imp.objectType,
        changeType: imp.changeType,
        changeCategories: imp.changeCategories
      });
      await transRepo.upsertInitiative(updatedInitiative, { expectedRevision: initEntry.revision });

      // Queue P24 review proposal automatically if role changed
      const allProcs = await transRepo.listProcurements();
      const targetProc = allProcs.find(p => p.record.initiativeId === imp.initiativeId)?.record;
      const p24Item = buildP24ReviewProposalForImpactRow(imp.initiativeId, row, targetProc);
      if (p24Item) {
        const batch = buildStructuralProposalsBatch(
          {
            batchTitle: `P24 Automatisk prövning vid rollbyte (${row.objectName})`,
            agentSource: "P24 Rollbytesvakt",
            dryRun: false,
            items: [p24Item]
          },
          [],
          new Map()
        );
        for (const p of batch.proposals) {
          await govRepo.upsertStructuralProposal(p);
        }
      }
    } else if (current.proposalKind === "Krav" && current.requirementPayload) {
      const rp = current.requirementPayload;
      const allProcs = await transRepo.listProcurements();
      const procEntry = rp.procurementId
        ? allProcs.find(p => p.record.id === rp.procurementId)
        : allProcs.find(p => p.record.initiativeId === rp.initiativeId);
      if (procEntry) {
        const { procurement } = applyUpsertProcurementRequirement(procEntry.record, {
          source: rp.reqKey ? "Bibliotek" : "Manuell",
          key: rp.reqKey,
          title: rp.title,
          sheet: rp.sheet,
          area: rp.area,
          requirementText: rp.requirementText,
          typ: rp.typ,
          typMotivering: rp.typMotivering || "Godkänt ur granskningskön",
          isDriver: rp.isDriver,
          acceptanceCriterion: rp.acceptanceCriterion
        });
        await transRepo.upsertProcurement(procurement, { expectedRevision: procEntry.revision });
      }
    } else if (current.proposalKind === "Provning" && current.reviewPayload) {
      const rv = current.reviewPayload;
      const allProcs = await transRepo.listProcurements();
      const procEntry = rv.procurementId
        ? allProcs.find(p => p.record.id === rv.procurementId)
        : allProcs.find(p => p.record.initiativeId === rv.initiativeId);
      if (procEntry && !procEntry.record.reviewedObjects.some(o => o.objectId === rv.objectId)) {
        const updatedProc = structuredClone(procEntry.record);
        updatedProc.reviewedObjects.push({
          objectId: rv.objectId,
          objectName: rv.objectName,
          objectType: rv.objectType,
          triggerReason: rv.triggerReason,
          addedAt: new Date().toISOString()
        });
        if (!updatedProc.valDecision.options.some(o => o.targetObjectId === rv.objectId)) {
          updatedProc.valDecision.options.push({
            id: `opt-rev-${rv.objectId}`,
            name: `Befintligt objekt: ${rv.objectName}`,
            deliveryForm: "Egen drift",
            targetObjectId: rv.objectId
          });
        }
        await transRepo.upsertProcurement(updatedProc, { expectedRevision: procEntry.revision });
      }
    } else if (current.proposalKind === "Kandidat" && current.candidatePayload) {
      const cp = current.candidatePayload;
      if (cp.vendorNode) await graphRepo.upsertNode(cp.vendorNode);
      if (cp.productNode) {
        await graphRepo.upsertNode(cp.productNode);
        if (cp.vendorNode) {
          await graphRepo.upsertEdge({
            id: `edge-${cp.productNode.id}-sup-${cp.vendorNode.id}`,
            sourceId: cp.productNode.id,
            targetId: cp.vendorNode.id,
            type: "SUPPLIED_BY"
          });
        }
      }
      if (cp.procurementId) {
        const procEntry = await transRepo.getProcurementById(cp.procurementId);
        if (procEntry) {
          const updatedProc = structuredClone(procEntry.record);
          updatedProc.valDecision.options.push({
            id: `opt-cand-${crypto.randomUUID().split("-")[0]}`,
            name: cp.optionName || cp.productNode?.name || cp.vendorNode?.name || "Ny kandidat",
            deliveryForm: "SaaS",
            targetObjectId: cp.productNode?.id || cp.vendorNode?.id,
            vendorId: cp.vendorNode?.id
          });
          await transRepo.upsertProcurement(updatedProc, { expectedRevision: procEntry.revision });
        }
      }
    } else if (current.proposalKind === "Sondering" && current.sonderingPayload) {
      const sp = current.sonderingPayload;
      const cleanDom = normalizeVendorDomain(sp.domain);
      const { nodes } = await graphRepo.getGraph();
      let vendor = nodes.find(
        n => n.type === "Leverantor" && normalizeVendorDomain(resolveVendorDomain(n) || "") === cleanDom
      );
      if (!vendor) {
        vendor = {
          id: `vendor-sond-${cleanDom.replace(/[^a-z0-9]/g, "").slice(0, 10)}`,
          type: "Leverantor",
          name: sp.vendorName,
          legalName: sp.legalName || sp.vendorName,
          vendorDomain: cleanDom,
          parentVendorId: sp.parentVendorId,
          infraOwnerId: sp.infraOwnerId,
          isCandidate: true,
          organisationType: "Leverantor",
          description: `Sonderad kandidatleverantör (${cleanDom}) [Kandidat].`
        };
        await graphRepo.upsertNode(vendor);
      }
      const prodId = `prod-sond-${cleanDom.replace(/[^a-z0-9]/g, "").slice(0, 10)}`;
      await graphRepo.upsertNode({
        id: prodId,
        type: "Produkt",
        name: sp.optionName,
        vendorId: vendor.id,
        isCandidate: true,
        productCategory: "SaaS_Application",
        description: `Sonderad marknadskandidat (${cleanDom}) [Kandidat].`
      });

      const procEntry = await transRepo.getProcurementById(sp.procurementId);
      if (procEntry) {
        const updatedProc = structuredClone(procEntry.record);
        const optId = `opt-sond-${crypto.randomUUID().split("-")[0]}`;
        updatedProc.valDecision.options.push({
          id: optId,
          name: sp.optionName,
          deliveryForm: "SaaS",
          targetObjectId: prodId,
          vendorId: vendor.id
        });
        await transRepo.upsertProcurement(updatedProc, { expectedRevision: procEntry.revision });

        await transRepo.recordMarketSounding({
          id: `sond-${crypto.randomUUID().split("-")[0]}`,
          procurementId: updatedProc.id,
          decisionId: updatedProc.valDecision.id,
          optionName: sp.optionName,
          vendorName: sp.vendorName,
          vendorDomain: cleanDom,
          status: "accepted",
          payload: sp as unknown as Record<string, unknown>
        });

        const existingAssessments = await transRepo.listAssessmentsForProcurement(updatedProc.id);
        const initiatives = (await transRepo.listInitiatives()).map(i => i.record);
        const assessmentResult = applyDecisionAssessmentsSubmission(
          updatedProc,
          updatedProc.valDecision,
          existingAssessments.map(a => a.record),
          {
            decisionOrProcId: updatedProc.id,
            procurementId: updatedProc.id,
            optionId: optId,
            actor: "Marknadssonderingsagent",
            dryRun: false,
            rows: sp.assessments.map(a => ({
              key: a.reqKey,
              value: a.value ?? a.varde,
              confirm: false,
              evidence: [
                {
                  value: a.value ?? a.varde ?? "Okänt",
                  source: a.source ?? a.kalla ?? "Marknadssondering",
                  quote: a.quote ?? a.citat,
                  url: a.url,
                  confidence: a.confidence ?? a.konfidens ?? "Medel",
                  origin: "Sondering",
                  sourceClass: a.sourceClass ?? a.kallklass ?? "Leverantörens"
                }
              ]
            }))
          },
          initiatives
        );
        const revMap = new Map(existingAssessments.map(a => [a.record.id, a.revision]));
        for (const rec of assessmentResult.upserted) {
          await transRepo.upsertAssessment(
            rec,
            revMap.has(rec.id) ? { expectedRevision: revMap.get(rec.id) } : undefined
          );
        }
      }
    }
  }

  await govRepo.appendAuditEvent({
    id: `audit-${crypto.randomUUID()}`,
    eventType: `structural_proposal.${params.decision}`,
    entityType: "proposal",
    entityId: current.id,
    actorName: params.reviewerName,
    actorEmail: params.reviewerEmail,
    authMethod: params.authMethod,
    source: "GovernanceQueue",
    payload: {
      proposalKind: current.proposalKind,
      dedupKey: current.dedupKey,
      batchId: current.batchId,
      comment: params.comment
    }
  });

  return decided.record;
}

export async function decideStructuralProposalTransactional(
  sqlDb: SqlDatabase,
  params: {
    proposalId: string;
    decision: "accepted" | "rejected";
    reviewerName: string;
    reviewerEmail?: string;
    authMethod?: string;
    comment?: string;
    expectedRevision?: number;
    beforeCommitHook?: () => Promise<void> | void;
  }
): Promise<StructuralProposalRecord> {
  return sqlDb.withTransaction(async tx => {
    const txDb = bindTransactionAsDatabase(tx, sqlDb.dialect);
    const govRepo = createGovernanceRepo(txDb);

    const stored = await govRepo.getProposalById(params.proposalId);
    if (!stored || stored.category !== "structural") {
      throw new HttpDomainError(404, `Strukturförslag '${params.proposalId}' hittades inte.`);
    }
    if (stored.record.status !== "pending") {
      throw new HttpDomainError(
        409,
        `Strukturförslag '${params.proposalId}' har redan status '${stored.record.status}' och kan inte beslutas på nytt.`
      );
    }

    const result = await applyStructuralDecisionWithinTx(txDb, stored, params);
    if (params.beforeCommitHook) {
      await params.beforeCommitHook();
    }
    return result;
  });
}

export async function decideStructuralBatchTransactional(
  sqlDb: SqlDatabase,
  params: {
    batchId: string;
    decision: "accepted" | "rejected";
    reviewerName: string;
    reviewerEmail?: string;
    authMethod?: string;
    comment?: string;
    beforeCommitHook?: () => Promise<void> | void;
  }
): Promise<StructuralProposalRecord[]> {
  return sqlDb.withTransaction(async tx => {
    const txDb = bindTransactionAsDatabase(tx, sqlDb.dialect);
    const govRepo = createGovernanceRepo(txDb);

    const allStructural = await govRepo.listProposals({ category: "structural" });
    const allInBatch = allStructural.filter(
      (p): p is Extract<typeof p, { category: "structural" }> =>
        p.category === "structural" && p.record.batchId === params.batchId
    );
    if (allInBatch.length === 0) {
      throw new HttpDomainError(404, `Förslagsomgång '${params.batchId}' hittades inte.`);
    }
    const pendingInBatch = allInBatch.filter(p => p.record.status === "pending");
    if (pendingInBatch.length === 0) {
      throw new HttpDomainError(
        409,
        `Alla förslag i omgång '${params.batchId}' är redan beslutade och kan inte beslutas på nytt.`
      );
    }

    const results: StructuralProposalRecord[] = [];
    for (const entry of pendingInBatch) {
      const decided = await applyStructuralDecisionWithinTx(txDb, entry, {
        decision: params.decision,
        reviewerName: params.reviewerName,
        reviewerEmail: params.reviewerEmail,
        authMethod: params.authMethod,
        comment: params.comment,
        expectedRevision: entry.revision
      });
      results.push(decided);
    }

    if (params.beforeCommitHook) {
      await params.beforeCommitHook();
    }
    return results;
  });
}
