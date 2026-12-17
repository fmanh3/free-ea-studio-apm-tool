export interface AgentProposalItem {
  id: string;
  title: string;
  agentSource: string;
  targetId?: string;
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
  reviewedAt?: string;
  reviewComment?: string;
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
  reviewedAt?: string;
  reviewComment?: string;
  edgePayload?: {
    id: string;
    sourceId: string;
    targetId: string;
    type: string;
    coupling?: number;
    kontrakt?: string;
  };
  targetEdgeId?: string;
  nodePayload?: {
    id: string;
    type: string;
    name: string;
    description?: string;
  };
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
    typ: string;
    duplicateWarnings?: string[];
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
    optionName?: string;
    vendorNode?: { name: string; vendorDomain?: string; domain?: string; legalName?: string };
    productNode?: { name: string };
  };
  sonderingPayload?: {
    procurementId: string;
    optionName: string;
    vendorName: string;
    domain: string;
    assessments: any[];
  };
}

export interface IgnoredProposalKeyEntry {
  dedupKey: string;
  rejectedAt: string;
  rejectedBy: string;
  reason?: string;
}

export interface StructuralProposalBatch {
  batchId: string;
  batchTitle: string;
  items: StructuralProposalRecord[];
  pendingCountInBatch: number;
  totalInStore: number;
}

export function getKindBadgeStyle(kind: StructuralProposalKind): {
  label: string;
  classes: string;
} {
  switch (kind) {
    case "NyRelation":
      return {
        label: "NyRelation",
        classes: "bg-sky-950/80 text-sky-300 border-sky-500/50"
      };
    case "TaBortRelation":
      return {
        label: "TaBortRelation",
        classes: "bg-rose-950/80 text-rose-300 border-rose-500/50"
      };
    case "NyttObjekt":
      return {
        label: "NyttObjekt",
        classes: "bg-emerald-950/80 text-emerald-300 border-emerald-500/50"
      };
    case "Paverkan":
      return {
        label: "Påverkan (Initiativ)",
        classes: "bg-purple-950/80 text-purple-300 border-purple-500/50"
      };
    case "Krav":
      return {
        label: "Kravförslag (#111)",
        classes: "bg-indigo-950/80 text-indigo-300 border-indigo-500/50"
      };
    case "Provning":
      return {
        label: "P24 Prövning (#112)",
        classes: "bg-amber-950/80 text-amber-300 border-amber-500/50"
      };
    case "Kandidat":
      return {
        label: "Kandidatobjekt (#112)",
        classes: "bg-teal-950/80 text-teal-300 border-teal-500/50"
      };
    case "Sondering":
      return {
        label: "Marknadssondering (#112)",
        classes: "bg-fuchsia-950/80 text-fuchsia-300 border-fuchsia-500/50"
      };
  }
}
