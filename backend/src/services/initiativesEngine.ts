import crypto from "crypto";
import {
  type ChangeCategory,
  DOCUMENT_KINDS,
  type DecisionRecord,
  type DeliveryForm,
  type DerivedImpactLage,
  type DocumentKind,
  type DocumentLinkRecord,
  type FrozenBaselineItem,
  type FrozenRequirementBaseline,
  INITIATIVE_STEP_STATUSES,
  type ImpactChangeType,
  type InitiativeImpactRow,
  type InitiativeLevel,
  type InitiativeOption,
  type InitiativeRecord,
  type InitiativeRoleAssignment,
  type InitiativeStepRecord,
  type InitiativeStepStatus,
  type P25ReviewDecision,
  type PlannedMastershipTransitionDto,
  isHttpDocumentUrl,
  isInitiativeScopeAnchorType,
  normalizeImpactChangeType
} from "../../../shared";
import { EANode, EANodeByType, EAEdge, isTechnicalEANode } from "../types/coreTypes";
import { HttpDomainError, type SqlDatabase } from "../db/database";
import { createTransformationRepo } from "../db/repos/transformationRepo";
import {
  CustomRequirementRecord,
  getRequirementsForVersion,
  RequirementLibraryVersion
} from "./requirementsEngine";
import { computeCapabilityCoverage } from "./capabilityRealisation";
import { buildStewardshipAndQualitySummary } from "./sealEngine";

export type {
  ChangeCategory,
  DerivedImpactLage,
  FrozenBaselineItem,
  FrozenRequirementBaseline,
  ImpactChangeType,
  InitiativeImpactRow,
  InitiativeLevel,
  InitiativeOption,
  InitiativeRecord,
  InitiativeRoleAssignment,
  P25ReviewDecision
};

const DEFAULT_INITIATIVES: InitiativeRecord[] = [
  {
    id: "init-kampanj-1",
    name: "Kampanj: Modernisering Betalning & Koncernekonomi 2026–2027",
    level: "Kampanj",
    description: "Övergripande förflyttning bort från stordatorbaserad reskontra och täta SOAP-kopplingar mot händelsestyrd betalningskärna.",
    status: "Utredning",
    startQuarter: "2026-Q2",
    endQuarter: "2027-Q4",
    ownerTeamId: "team-1",
    scopeAnchorIds: ["dom-1", "dom-3", "cap-11", "cap-21"],
    options: [],
    impacts: [],
    roles: [
      { id: "role-k1", personId: "person-3", personName: "Sam Exempel", role: "Initiativägare", conflictDeclared: false }
    ],
    selectedLibraryReqIds: ["SEC-001", "IAM-001", "GDPR-001", "INT-001", "NIS2-001"],
    frozenBaselines: [],
    p25Review: { status: "Ej prövad" }
  },
  {
    id: "init-slag-1",
    name: "Slag 1: Klyv & Avveckla Mainframe Billing Engine",
    level: "Slag",
    parentInitiativeId: "init-kampanj-1",
    description: "Ersätter COBOL-reskontran och etablerar versionerat betalningsglidlager (Make-vs-Buy mellan CloudPay Egen drift och SaaS Core).",
    effectGoals: "Minska TCO för reskontra med 65% och nå daglig stängning utan stordatorbatcher.",
    status: "Utredning",
    startQuarter: "2026-Q2",
    endQuarter: "2027-Q2",
    ownerTeamId: "team-1",
    scopeAnchorIds: ["cap-21", "cap-3"],
    steps: [
      {
        id: "step-s1-1",
        initiativeId: "init-slag-1",
        sortOrder: 1,
        title: "Etapp 1: Glidlager & Parallellavveckling Q3",
        description: "Förbereder gRPC-glidlager i Payment Broker Gateway inför avveckling av stordatorreskontran.",
        status: "Pågående",
        startDate: "2026-06-01",
        targetDate: "2026-10-31",
        eaBoardPageId: "wf-page-1"
      }
    ],
    options: [
      {
        id: "opt-1-egen",
        name: "Alt A: CloudPay Target Ledger (Egen drift / K8s)",
        deliveryForm: "Egen drift",
        summary: "Egenutvecklad händelsestyrd reskontra i containerplattform (Kubernetes/OpenStack) med PostgreSQL 16 och gRPC-glidlager.",
        estimatedTcoSekPerYear: 790000,
        estimatedMonths: 12,
        isRecommended: true
      },
      {
        id: "opt-1-saas",
        name: "Alt B: FinCore Enterprise SaaS Billing",
        deliveryForm: "SaaS",
        summary: "Kommersiell molntjänst för reskontra och clearing med REST-webhooks.",
        estimatedTcoSekPerYear: 1650000,
        estimatedMonths: 6
      }
    ],
    selectedOptionId: undefined,
    impacts: [
      {
        id: "imp-1",
        objectId: "app-4",
        objectName: "Mainframe Billing Engine",
        objectType: "Applikation",
        changeType: "Avvecklas",
        changeCategories: ["Datamigrering", "Licensavveckling"],
        replacesObjectId: "app-7",
        rationale: "Avvecklas helt när transaktionshistorik och clearing flyttats."
      },
      {
        id: "imp-2",
        objectId: "app-7",
        objectName: "CloudPay Target Ledger",
        objectType: "Applikation",
        changeType: "Införs",
        changeCategories: ["Nybyggnation", "Integration"],
        optionIds: ["opt-1-egen"],
        rationale: "Införs endast i Alt A (Egen drift)."
      },
      {
        id: "imp-3",
        objectId: "prod-0",
        objectName: "Salesforce Customer Cloud",
        objectType: "Produkt",
        changeType: "Ej påverkad",
        changeCategories: [],
        rationale: "Uttryckligen verifierad utanför scope (kunddata berörs ej av reskontrabyte)."
      },
      {
        id: "imp-4",
        objectId: "app-2",
        objectName: "Payment Broker Gateway",
        objectType: "Applikation",
        changeType: "Förändras",
        changeCategories: ["Integration", "Kontraktsändring"],
        stepId: "step-s1-1",
        rationale: "Byter ut stordatorkö mot nytt clearingkontrakt."
      },
      {
        id: "imp-5",
        objectId: "srv-1",
        objectName: "Payment Clearing gRPC Contract",
        objectType: "Service",
        changeType: "Tar över",
        changeCategories: ["Kontraktsändring"],
        optionIds: ["opt-1-egen"],
        rationale: "Blir kanoniskt glidlager i Alt A."
      }
    ],
    roles: [
      { id: "role-s1", personId: "person-3", personName: "Sam Exempel", role: "Initiativägare", conflictDeclared: false },
      { id: "role-s2", personId: "person-1", personName: "Kim Exempel", role: "Lösningsarkitekt", conflictDeclared: false },
      { id: "role-s3", personId: "person-2", personName: "Robin Exempel", role: "Kravställare", conflictDeclared: false }
    ],
    selectedLibraryReqIds: ["SEC-001-DRIFT", "IAM-001", "GDPR-001", "INT-001", "NIS2-001"],
    frozenBaselines: [],
    p25Review: { status: "Ej prövad" }
  },
  {
    id: "init-slag-2",
    name: "Slag 2: SAP Faktura-konsolidering & Momsautomatisering",
    level: "Slag",
    parentInitiativeId: "init-kampanj-1",
    description: "Fasar ut SOAP-fakturering och automatiserar myndighetsrapportering via händelsebussen.",
    effectGoals: "Eliminera manuella fakturaexporter och sänka skjuvningen under S_max.",
    status: "Utredning",
    startQuarter: "2026-Q3",
    endQuarter: "2027-Q1",
    ownerTeamId: "team-3",
    scopeAnchorIds: ["cap-12"],
    steps: [
      {
        id: "step-s2-1",
        initiativeId: "init-slag-2",
        sortOrder: 1,
        title: "Etapp 1: Momsavstämning & Gateway-anpassning",
        description: "Samordnad Q3-etapp för interimistisk momsavstämning och fakturamigrering.",
        status: "Planerad",
        startDate: "2026-07-01",
        targetDate: "2026-11-30",
        eaBoardPageId: "wf-page-1"
      }
    ],
    options: [
      {
        id: "opt-2-mod",
        name: "Alt A: Migrera fakturering till Payment Broker & Event Stream",
        deliveryForm: "Egen drift",
        summary: "Konsoliderar fakturaflödet och återanvänder Kafka Event Broker.",
        estimatedTcoSekPerYear: 450000,
        estimatedMonths: 8,
        isRecommended: true
      }
    ],
    selectedOptionId: "opt-2-mod",
    impacts: [
      {
        id: "imp-20",
        objectId: "app-4",
        objectName: "Mainframe Billing Engine",
        objectType: "Applikation",
        changeType: "Förändras",
        changeCategories: ["Integration"],
        stepId: "step-s2-1",
        rationale: "Behöver ny interimistisk momsavstämning under Q3 (SKAPAR HOTSPOT-KONFLIKT MOT SLAG 1 SOM AVVECKLAR APP-4!)."
      },
      {
        id: "imp-21",
        objectId: "app-2",
        objectName: "Payment Broker Gateway",
        objectType: "Applikation",
        changeType: "Förändras",
        changeCategories: ["Konfiguration", "Integration"],
        stepId: "step-s2-1",
        rationale: "Samordningsbehov: både Slag 1 och Slag 2 ändrar Payment Broker Gateway under 2026-Q3!"
      },
      {
        id: "imp-22",
        objectId: "app-3",
        objectName: "SAP Invoice Scheduler",
        objectType: "Applikation",
        changeType: "Avvecklas",
        changeCategories: ["Licensavveckling", "Datamigrering", "Masterskap"],
        stepId: "step-s2-1",
        hasMastershipChange: true,
        informationId: "info-2",
        rationale: "Ersätts av händelsestyrt fakturaflöde inkl. överföring av masterskap för Invoice & Billing Ledger."
      }
    ],
    roles: [
      { id: "role-s20", personId: "person-3", personName: "Sam Exempel", role: "Initiativägare", conflictDeclared: false }
    ],
    selectedLibraryReqIds: ["IAM-001", "GDPR-001", "INT-001"],
    frozenBaselines: [],
    p25Review: { status: "Ej prövad" }
  },
  {
    id: "init-portal-ux",
    name: "Initiativ: Kundportal Realtidsöversikt (Utan tidsplan)",
    level: "Slag",
    description: "Ny realtidsvy för fakturor och betalstatus i kundportalen (saknar fastställt start-/slutkvartal -> triggar Okänd tid-hotspot).",
    status: "Idé",
    startQuarter: undefined,
    endQuarter: undefined,
    ownerTeamId: "team-0",
    scopeAnchorIds: ["cap-10", "cap-12"],
    options: [],
    impacts: [
      {
        id: "imp-30",
        objectId: "app-0",
        objectName: "Customer Web Portal",
        objectType: "Applikation",
        changeType: "Förändras",
        changeCategories: ["Nybyggnation", "Integration"],
        rationale: "Bygger ny betalöversikt i kundportalen."
      },
      {
        id: "imp-31",
        objectId: "app-3",
        objectName: "SAP Invoice Scheduler",
        objectType: "Applikation",
        changeType: "Förändras",
        changeCategories: ["Integration"],
        rationale: "Vill läsa fakturor från SAP Invoice Scheduler (som Slag 2 planerar att avveckla!)."
      }
    ],
    roles: [
      { id: "role-p1", personId: "person-1", personName: "Kim Exempel", role: "Lösningsarkitekt", conflictDeclared: false }
    ],
    selectedLibraryReqIds: ["IAM-001"],
    frozenBaselines: [],
    p25Review: { status: "Ej prövad" }
  }
];

export function createDefaultInitiatives(): InitiativeRecord[] {
  return JSON.parse(JSON.stringify(DEFAULT_INITIATIVES)) as InitiativeRecord[];
}

export function deriveImpactLage(
  impact: InitiativeImpactRow,
  activeOptionId?: string,
  decisionsById?: ReadonlyMap<string, DecisionRecord>
): DerivedImpactLage {
  const rowOptIds =
    impact.optionIds && impact.optionIds.length > 0
      ? impact.optionIds
      : impact.optionId
      ? [impact.optionId]
      : [];
  if (rowOptIds.length === 0) {
    return "Gäller";
  }

  if (decisionsById) {
    for (const dec of decisionsById.values()) {
      const ownsRowOption = dec.options.some((o) => rowOptIds.includes(o.id));
      if (!ownsRowOption) continue;
      if (dec.status !== "Beslutat" || !dec.decidedOptionId) {
        return "Villkorad";
      }
      return rowOptIds.includes(dec.decidedOptionId) ? "Gäller" : "Bortvald";
    }
  }

  if (!activeOptionId) {
    return "Villkorad";
  }
  return rowOptIds.includes(activeOptionId) ? "Gäller" : "Bortvald";
}

export function listInitiatives(
  activeOptionOverrides?: Record<string, string>,
  initiatives: readonly InitiativeRecord[] = DEFAULT_INITIATIVES,
  decisionsById?: ReadonlyMap<string, DecisionRecord>
) {
  return initiatives.map(init => {
    const effectiveOptionId = activeOptionOverrides?.[init.id] ?? init.selectedOptionId;
    return {
      ...init,
      impacts: init.impacts.map(imp => ({
        ...imp,
        lage: deriveImpactLage(imp, effectiveOptionId, decisionsById)
      })),
      conflictWarnings: evaluateInitiativeRoleConflicts(init)
    };
  });
}

export function getInitiativeById(
  id: string,
  inspectOptionId?: string,
  initiatives: readonly InitiativeRecord[] = DEFAULT_INITIATIVES,
  decisionsById?: ReadonlyMap<string, DecisionRecord>
) {
  const init = initiatives.find(i => i.id === id);
  if (!init) throw new Error(`Initiativ '${id}' hittades inte.`);
  const effectiveOptionId = inspectOptionId ?? init.selectedOptionId;

  // Build Option Comparison Matrix (Alternativmatris)
  const optionMatrix = init.impacts.map(imp => {
    const rowOptIds =
      imp.optionIds && imp.optionIds.length > 0 ? imp.optionIds : imp.optionId ? [imp.optionId] : [];
    const perOption: Record<string, { applies: boolean; changeType: string }> = {};
    for (const opt of init.options) {
      const applies = rowOptIds.length === 0 || rowOptIds.includes(opt.id);
      perOption[opt.id] = {
        applies,
        changeType: applies ? imp.changeType : "—"
      };
    }
    return {
      objectId: imp.objectId,
      objectName: imp.objectName,
      objectType: imp.objectType,
      unconditional: rowOptIds.length === 0,
      changeType: imp.changeType,
      perOption
    };
  });

  const derivedImpacts = init.impacts.map(imp => ({
    ...imp,
    lage: deriveImpactLage(imp, effectiveOptionId, decisionsById)
  }));

  return {
    ...init,
    initiative: init,
    effectiveOptionId,
    impacts: derivedImpacts,
    derivedImpacts,
    optionMatrix,
    conflictWarnings: evaluateInitiativeRoleConflicts(init)
  };
}

export function validateScopeAnchorIds(
  scopeAnchorIds: readonly string[] | undefined,
  nodesById: ReadonlyMap<string, EANode>
): string[] {
  const cleaned = Array.from(new Set((scopeAnchorIds ?? []).map((s) => String(s).trim()).filter(Boolean)));
  for (const anchorId of cleaned) {
    const node = nodesById.get(anchorId);
    if (!node) {
      throw new HttpDomainError(400, `Avgränsningsankare '${anchorId}' hittades inte i arkitekturgrafen.`);
    }
    if (!isInitiativeScopeAnchorType(node.type)) {
      throw new HttpDomainError(
        400,
        `Objektet '${node.name}' (${anchorId}) har typen '${node.type}'. scopeAnchorIds får endast peka på Formaga, Information, Process eller Produktomrade.`
      );
    }
  }
  return cleaned;
}

export interface UpsertImpactInput {
  id?: string;
  objectId: string;
  objectName: string;
  objectType: string;
  changeType: ImpactChangeType;
  changeCategories?: string[];
  optionIds?: string[];
  stepId?: string;
  optionId?: string;
  replacesObjectId?: string;
  hasMastershipChange?: boolean;
  informationId?: string;
  rationale?: string;
}

export function validateAndNormalizeImpactInput(
  init: InitiativeRecord,
  rawInput: UpsertImpactInput,
  nodesById: ReadonlyMap<string, EANode>
): UpsertImpactInput {
  const categories = Array.from(new Set((rawInput.changeCategories ?? []).filter(Boolean)));
  const hasMastership = Boolean(rawInput.hasMastershipChange || categories.includes("Masterskap"));
  if (hasMastership && !categories.includes("Masterskap")) {
    categories.push("Masterskap");
  }

  const infoId = rawInput.informationId?.trim() || undefined;
  if (hasMastership && !infoId) {
    throw new HttpDomainError(
      400,
      "Påverkan med 'Masterskap' (eller hasMastershipChange: true) måste ange ett giltigt informationId till ett Informationsobjekt."
    );
  }
  if (infoId) {
    const infoNode = nodesById.get(infoId);
    if (!infoNode || infoNode.type !== "Information") {
      throw new HttpDomainError(
        400,
        `informationId '${infoId}' måste peka på en existerande Information-nod i arkitekturgrafen.`
      );
    }
  }

  const stepId = rawInput.stepId?.trim() || undefined;
  if (stepId) {
    const hasStep = (init.steps ?? []).some((s) => s.id === stepId);
    if (!hasStep) {
      throw new HttpDomainError(
        400,
        `Steg '${stepId}' tillhör inte initiativ '${init.id}'.`
      );
    }
  }

  const objNode = nodesById.get(rawInput.objectId);
  if (nodesById.size > 0 && !objNode) {
    throw new HttpDomainError(400, `Påverkat objekt '${rawInput.objectId}' hittades inte i arkitekturgrafen.`);
  }

  return {
    ...rawInput,
    objectName: objNode?.name || rawInput.objectName,
    objectType: objNode?.type || rawInput.objectType,
    changeCategories: categories,
    stepId,
    hasMastershipChange: hasMastership,
    informationId: infoId
  };
}

function parseDateBound(raw: string | undefined, edge: "start" | "end"): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const quarterMatch = /^(\d{4})-Q([1-4])$/i.exec(trimmed);
  if (quarterMatch) {
    const year = quarterMatch[1];
    const q = Number(quarterMatch[2]);
    if (q === 1) return edge === "start" ? `${year}-01-01` : `${year}-03-31`;
    if (q === 2) return edge === "start" ? `${year}-04-01` : `${year}-06-30`;
    if (q === 3) return edge === "start" ? `${year}-07-01` : `${year}-09-30`;
    return edge === "start" ? `${year}-10-01` : `${year}-12-31`;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export function validateInitiativeStepInput(
  initiativeId: string,
  raw: Partial<InitiativeStepRecord>,
  existing?: InitiativeStepRecord
): InitiativeStepRecord {
  const title = String(raw.title ?? existing?.title ?? "").trim();
  if (!title) {
    throw new HttpDomainError(400, "Stegets titel (title) får inte vara tom.");
  }
  const status = (raw.status ?? existing?.status ?? "Planerad") as InitiativeStepStatus;
  if (!(INITIATIVE_STEP_STATUSES as readonly string[]).includes(status)) {
    throw new HttpDomainError(400, `Ogiltig stegstatus '${status}'.`);
  }
  const startDate = raw.startDate !== undefined ? raw.startDate?.trim() || undefined : existing?.startDate;
  const targetDate = raw.targetDate !== undefined ? raw.targetDate?.trim() || undefined : existing?.targetDate;
  const startBound = parseDateBound(startDate, "start");
  const endBound = parseDateBound(targetDate, "end");
  if (startDate && !startBound) {
    throw new HttpDomainError(400, `Ogiltigt startDate-format '${startDate}'. Använd YYYY-MM-DD eller YYYY-Q#.`);
  }
  if (targetDate && !endBound) {
    throw new HttpDomainError(400, `Ogiltigt targetDate-format '${targetDate}'. Använd YYYY-MM-DD eller YYYY-Q#.`);
  }
  if (startBound && endBound && startBound > endBound) {
    throw new HttpDomainError(400, `Stegets startdatum (${startDate}) får inte vara senare än måldatum (${targetDate}).`);
  }
  const eaBoardPageId =
    raw.eaBoardPageId !== undefined ? raw.eaBoardPageId?.trim() || undefined : existing?.eaBoardPageId;

  return {
    id: existing?.id ?? (raw.id?.trim() || `step-${crypto.randomUUID().split("-")[0]}`),
    initiativeId,
    sortOrder: typeof raw.sortOrder === "number" ? raw.sortOrder : existing?.sortOrder ?? 0,
    title,
    ...(raw.description !== undefined
      ? { description: raw.description }
      : existing?.description !== undefined
      ? { description: existing.description }
      : {}),
    status,
    ...(startDate ? { startDate } : {}),
    ...(targetDate ? { targetDate } : {}),
    ...(eaBoardPageId ? { eaBoardPageId } : {})
  };
}

export function validateDocumentLinkInput(raw: Partial<DocumentLinkRecord>): DocumentLinkRecord {
  const title = String(raw.title || "").trim();
  if (!title) {
    throw new HttpDomainError(400, "Dokumentlänkens titel (title) får inte vara tom.");
  }
  const documentKind = (raw.documentKind ?? "Ovrigt") as DocumentKind;
  if (!(DOCUMENT_KINDS as readonly string[]).includes(documentKind)) {
    throw new HttpDomainError(400, `Ogiltig documentKind '${documentKind}'.`);
  }
  const url = String(raw.url || "").trim();
  if (!isHttpDocumentUrl(url)) {
    throw new HttpDomainError(400, "Dokumentlänkens URL måste börja med http:// eller https://.");
  }
  const initiativeId = raw.initiativeId?.trim() || undefined;
  const decisionId = raw.decisionId?.trim() || undefined;
  if (Boolean(initiativeId) === Boolean(decisionId)) {
    throw new HttpDomainError(
      400,
      "Dokumentlänk måste kopplas till exakt ett mål: antingen initiativeId ELLER decisionId (XOR)."
    );
  }
  return {
    id: raw.id?.trim() || `doc-${crypto.randomUUID().split("-")[0]}`,
    title,
    documentKind,
    url,
    ...(initiativeId ? { initiativeId } : {}),
    ...(decisionId ? { decisionId } : {}),
    addedBy: raw.addedBy?.trim() || "Arkitekt",
    addedAt: raw.addedAt || new Date().toISOString()
  };
}

export function collectPlannedMastershipTransitions(
  initiatives: readonly InitiativeRecord[],
  decisionsById?: ReadonlyMap<string, DecisionRecord>
): PlannedMastershipTransitionDto[] {
  const transitions: PlannedMastershipTransitionDto[] = [];
  for (const init of initiatives) {
    if (init.status === "Avbruten" || init.status === "Genomförd") continue;
    const stepById = new Map((init.steps ?? []).map((s) => [s.id, s]));
    for (const imp of init.impacts) {
      const hasMastership = Boolean(imp.hasMastershipChange || imp.changeCategories.includes("Masterskap"));
      if (!hasMastership || !imp.informationId) continue;
      const lage = deriveImpactLage(imp, init.selectedOptionId, decisionsById);
      if (lage === "Bortvald") continue;
      const step = imp.stepId ? stepById.get(imp.stepId) : undefined;
      transitions.push({
        informationId: imp.informationId,
        initiativeId: init.id,
        initiativeName: init.name,
        ...(step ? { stepId: step.id, stepTitle: step.title, ...(step.targetDate ? { targetDate: step.targetDate } : {}) } : {}),
        objectId: imp.objectId,
        objectName: imp.objectName,
        objectType: imp.objectType,
        changeType: imp.changeType,
        lage
      });
    }
  }
  return transitions;
}

export function buildUpsertedInitiativeRecord(
  input: Partial<InitiativeRecord> & { name: string },
  existing?: InitiativeRecord
): InitiativeRecord {
  if (existing) {
    return { ...existing, ...input, id: existing.id };
  }
  const id = input.id || `init-${crypto.randomUUID().split("-")[0]}`;
  return {
    id,
    name: input.name,
    level: input.level || "Slag",
    parentInitiativeId: input.parentInitiativeId,
    description: input.description || "",
    effectGoals: input.effectGoals ?? "",
    status: input.status || "Utredning",
    startQuarter: input.startQuarter,
    endQuarter: input.endQuarter,
    ownerTeamId: input.ownerTeamId,
    scopeAnchorIds: input.scopeAnchorIds || [],
    primaryDecisionId: input.primaryDecisionId,
    decisionIds: input.decisionIds,
    options: input.options || [],
    selectedOptionId: input.selectedOptionId,
    steps: input.steps,
    impacts: input.impacts || [],
    roles: input.roles || [],
    selectedLibraryReqIds: input.selectedLibraryReqIds || ["IAM-001", "GDPR-001"],
    frozenBaselines: input.frozenBaselines || [],
    p25Review: input.p25Review || { status: "Ej prövad" },
    documentLinks: input.documentLinks
  };
}

export function applyInitiativeImpactToRecord(
  init: InitiativeRecord,
  input: UpsertImpactInput
): { updatedInitiative: InitiativeRecord; row: InitiativeImpactRow } {
  const nextImpacts = [...init.impacts];
  const existingIdx = nextImpacts.findIndex(
    (imp) => (input.id && imp.id === input.id) || imp.objectId === input.objectId
  );
  const categories = Array.from(new Set((input.changeCategories as ChangeCategory[]) || []));
  const hasMastership = Boolean(
    input.hasMastershipChange || (categories.includes("Masterskap") && Boolean(input.informationId))
  );
  if (hasMastership && !categories.includes("Masterskap")) {
    categories.push("Masterskap");
  }
  const row: InitiativeImpactRow = {
    id: input.id?.trim() || (existingIdx !== -1 ? nextImpacts[existingIdx].id : `imp-${crypto.randomUUID().split("-")[0]}`),
    objectId: input.objectId,
    objectName: input.objectName,
    objectType: input.objectType,
    changeType: normalizeImpactChangeType(input.changeType),
    changeCategories: categories,
    stepId: input.stepId,
    optionId: input.optionId ?? input.optionIds?.[0],
    optionIds: input.optionIds,
    replacesObjectId: input.replacesObjectId,
    hasMastershipChange: hasMastership || undefined,
    informationId: input.informationId,
    rationale: input.rationale
  };
  if (existingIdx !== -1) nextImpacts[existingIdx] = row;
  else nextImpacts.push(row);

  return {
    updatedInitiative: { ...init, impacts: nextImpacts },
    row
  };
}

export function findOtherInitiativesTouchingObject(
  objectId: string,
  excludeInitiativeId: string,
  initiatives: readonly InitiativeRecord[] = DEFAULT_INITIATIVES
) {
  const hits: Array<{ initiativeId: string; initiativeName: string; changeType: string }> = [];
  for (const init of initiatives) {
    if (init.id === excludeInitiativeId) continue;
    for (const imp of init.impacts) {
      const lage = deriveImpactLage(imp, init.selectedOptionId);
      if (lage !== "Bortvald" && imp.objectId === objectId && imp.changeType !== "Ej påverkad") {
        hits.push({
          initiativeId: init.id,
          initiativeName: init.name,
          changeType: imp.changeType
        });
      }
    }
  }
  return hits;
}

interface ResolvedTimeWindow {
  startIso?: string;
  endIso?: string;
  label: string;
  step?: InitiativeStepRecord;
}

function resolveImpactTimeWindow(
  init: InitiativeRecord,
  impact?: InitiativeImpactRow
): ResolvedTimeWindow {
  const step = impact?.stepId ? (init.steps ?? []).find((s) => s.id === impact.stepId) : undefined;
  if (step && (step.startDate || step.targetDate)) {
    const sBound = parseDateBound(step.startDate, "start") ?? (step.targetDate ? "0001-01-01" : undefined);
    const eBound = parseDateBound(step.targetDate, "end") ?? (step.startDate ? "9999-12-31" : undefined);
    const label =
      step.startDate && step.targetDate
        ? `${step.startDate}–${step.targetDate}`
        : step.startDate
        ? `fr.o.m. ${step.startDate}`
        : `t.o.m. ${step.targetDate}`;
    return { startIso: sBound, endIso: eBound, label, step };
  }
  const sBound = parseDateBound(init.startQuarter, "start") ?? undefined;
  const eBound = parseDateBound(init.endQuarter, "end") ?? undefined;
  const label =
    init.startQuarter && init.endQuarter ? `${init.startQuarter}–${init.endQuarter}` : "Okänd tid";
  return { startIso: sBound, endIso: eBound, label, step };
}

function timeWindowsOverlap(
  a: ResolvedTimeWindow,
  b: ResolvedTimeWindow
): "overlap" | "unknown" | "disjoint" {
  if (!a.startIso || !a.endIso || !b.startIso || !b.endIso) return "unknown";
  if (a.endIso < b.startIso || b.endIso < a.startIso) return "disjoint";
  return "overlap";
}

// ==================== ISSUE #85 / #349: STEG- OCH SKÄRNINGSPUNKTER (HOTSPOTS) ====================
export function detectPortfolioIntersections(
  nodes: EANode[],
  edges: EAEdge[],
  initiatives: readonly InitiativeRecord[] = DEFAULT_INITIATIVES,
  decisionsById?: ReadonlyMap<string, DecisionRecord>
) {
  const intersections: Array<{
    id: string;
    category: "Konflikt" | "Samordning" | "Gemensamt beroende" | "Synergi" | "Okänd tid";
    severity: "critical" | "warning" | "info";
    objectId: string;
    objectName: string;
    objectType: string;
    initiativeA: {
      id: string;
      name: string;
      changeType: string;
      period: string;
      stepId?: string;
      stepTitle?: string;
    };
    initiativeB: {
      id: string;
      name: string;
      changeType: string;
      period: string;
      stepId?: string;
      stepTitle?: string;
    };
    initiatives: Array<{
      initiativeId: string;
      initiativeName: string;
      changeType: string;
      stepId?: string;
      stepTitle?: string;
      effectivePeriod: string;
    }>;
    explanation: string;
  }> = [];

  const activeInitiatives = initiatives.filter(i => i.status !== "Genomförd" && i.status !== "Avbruten");

  for (let i = 0; i < activeInitiatives.length; i++) {
    for (let j = i + 1; j < activeInitiatives.length; j++) {
      const initA = activeInitiatives[i];
      const initB = activeInitiatives[j];
      const baseWinA = resolveImpactTimeWindow(initA);
      const baseWinB = resolveImpactTimeWindow(initB);

      const impactsA = initA.impacts.filter(
        imp => deriveImpactLage(imp, initA.selectedOptionId, decisionsById) !== "Bortvald" && imp.changeType !== "Ej påverkad"
      );
      const impactsB = initB.impacts.filter(
        imp => deriveImpactLage(imp, initB.selectedOptionId, decisionsById) !== "Bortvald" && imp.changeType !== "Ej påverkad"
      );

      // 1. Direct same-object collisions (Konflikt / Okänd tid / Samordning), scoped to step windows when set
      for (const impA of impactsA) {
        const winA = resolveImpactTimeWindow(initA, impA);
        for (const impB of impactsB) {
          if (impA.objectId !== impB.objectId) continue;
          const winB = resolveImpactTimeWindow(initB, impB);
          const timeRel = timeWindowsOverlap(winA, winB);

          const partyA = {
            id: initA.id,
            name: initA.name,
            changeType: impA.changeType,
            period: winA.label,
            ...(winA.step ? { stepId: winA.step.id, stepTitle: winA.step.title } : {})
          };
          const partyB = {
            id: initB.id,
            name: initB.name,
            changeType: impB.changeType,
            period: winB.label,
            ...(winB.step ? { stepId: winB.step.id, stepTitle: winB.step.title } : {})
          };
          const partiesList = [
            {
              initiativeId: initA.id,
              initiativeName: initA.name,
              changeType: impA.changeType,
              ...(winA.step ? { stepId: winA.step.id, stepTitle: winA.step.title } : {}),
              effectivePeriod: winA.label
            },
            {
              initiativeId: initB.id,
              initiativeName: initB.name,
              changeType: impB.changeType,
              ...(winB.step ? { stepId: winB.step.id, stepTitle: winB.step.title } : {}),
              effectivePeriod: winB.label
            }
          ];

          if (timeRel === "unknown") {
            intersections.push({
              id: `hot-${initA.id}-${initB.id}-${impA.objectId}-time`,
              category: "Okänd tid",
              severity: "warning",
              objectId: impA.objectId,
              objectName: impA.objectName,
              objectType: impA.objectType,
              initiativeA: partyA,
              initiativeB: partyB,
              initiatives: partiesList,
              explanation: `Båda initiativen berör '${impA.objectName}' (${impA.changeType} vs ${impB.changeType}), men minst ett saknar fastställd steg-/kvartalsplan.`
            });
          } else if (timeRel === "overlap") {
            const isConflict =
              (impA.changeType === "Avvecklas" && impB.changeType !== "Avvecklas") ||
              (impB.changeType === "Avvecklas" && impA.changeType !== "Avvecklas");

            intersections.push({
              id: `hot-${initA.id}-${initB.id}-${impA.objectId}`,
              category: isConflict ? "Konflikt" : "Samordning",
              severity: isConflict ? "critical" : "warning",
              objectId: impA.objectId,
              objectName: impA.objectName,
              objectType: impA.objectType,
              initiativeA: partyA,
              initiativeB: partyB,
              initiatives: partiesList,
              explanation: isConflict
                ? `Målkonflikt: '${initA.name}' (${winA.label}) har '${impA.changeType}' medan '${initB.name}' (${winB.label}) har '${impB.changeType}' på ${impA.objectName} under överlappande period!`
                : `Samordningsbehov: Båda initiativen ändrar '${impA.objectName}' under överlappande steg/kvartal (${winA.label} vs ${winB.label}).`
            });
          }
        }
      }

      // 2. Shared capability anchors -> Synergi
      const sharedCapIds = initA.scopeAnchorIds.filter(id => initB.scopeAnchorIds.includes(id));
      for (const capId of sharedCapIds) {
        const capNode = nodes.find(n => n.id === capId && n.type === "Formaga");
        if (capNode) {
          intersections.push({
            id: `hot-syn-${initA.id}-${initB.id}-${capId}`,
            category: "Synergi",
            severity: "info",
            objectId: capNode.id,
            objectName: capNode.name,
            objectType: "Formaga",
            initiativeA: { id: initA.id, name: initA.name, changeType: "Målförmåga", period: baseWinA.label },
            initiativeB: { id: initB.id, name: initB.name, changeType: "Målförmåga", period: baseWinB.label },
            initiatives: [
              { initiativeId: initA.id, initiativeName: initA.name, changeType: "Målförmåga", effectivePeriod: baseWinA.label },
              { initiativeId: initB.id, initiativeName: initB.name, changeType: "Målförmåga", effectivePeriod: baseWinB.label }
            ],
            explanation: `Synergimöjlighet: Båda initiativen adresserar förmågan '${capNode.name}' – pröva gemensam komponent eller samordnad upphandling.`
          });
        }
      }

      // 3. Shared underlying platform component dependency (Gemensamt beroende)
      const compsForImpacts = (imps: InitiativeImpactRow[]) => {
        const cIds = new Set<string>();
        for (const imp of imps) {
          for (const e of edges) {
            if (e.type === "DEPENDS_ON" && e.sourceId === imp.objectId) cIds.add(e.targetId);
          }
        }
        return cIds;
      };
      const compsA = compsForImpacts(impactsA);
      const compsB = compsForImpacts(impactsB);
      for (const cId of compsA) {
        if (compsB.has(cId)) {
          const comp = nodes.find(n => n.id === cId);
          if (comp) {
            intersections.push({
              id: `hot-dep-${initA.id}-${initB.id}-${cId}`,
              category: "Gemensamt beroende",
              severity: "info",
              objectId: comp.id,
              objectName: comp.name,
              objectType: "Komponent",
              initiativeA: { id: initA.id, name: initA.name, changeType: "Plattformsberoende", period: baseWinA.label },
              initiativeB: { id: initB.id, name: initB.name, changeType: "Plattformsberoende", period: baseWinB.label },
              initiatives: [
                { initiativeId: initA.id, initiativeName: initA.name, changeType: "Plattformsberoende", effectivePeriod: baseWinA.label },
                { initiativeId: initB.id, initiativeName: initB.name, changeType: "Plattformsberoende", effectivePeriod: baseWinB.label }
              ],
              explanation: `Gemensamt plattformsberoende: Berörda applikationer delar komponenten '${comp.name}'.`
            });
          }
        }
      }
    }
  }

  return intersections;
}

export function getInitiativeCapabilityOverlap(
  nodes: EANode[],
  edges: EAEdge[],
  initiatives: readonly InitiativeRecord[] = DEFAULT_INITIATIVES
) {
  const coverage = computeCapabilityCoverage(nodes, edges);
  return coverage.map(cov => {
    const touchingInitiatives = initiatives
      .filter(init =>
        init.scopeAnchorIds.includes(cov.capabilityId) ||
        init.impacts.some(imp => cov.allRealisers.some(r => r.nodeId === imp.objectId))
      )
      .map(init => ({
        id: init.id,
        name: init.name,
        level: init.level,
        status: init.status
      }));

    return {
      capabilityId: cov.capabilityId,
      capabilityName: cov.name,
      level: cov.level,
      criticality: cov.criticality,
      maturityNow: cov.maturityNow,
      maturityTarget: cov.maturityTarget,
      maturityGap: cov.maturityGap,
      existingRealisers: cov.allRealisers,
      touchingInitiatives,
      makeVsBuyHint:
        cov.allRealisers.length >= 2
          ? "Hög befintlig täckning – pröva återanvändning/konsolidering före nyköp"
          : cov.isUncovered
            ? "Förmågelucka – kandidat för nyanskaffning (Buy SaaS) eller nybyggnation (Make)"
            : "En befintlig realiserare – utvärdera vidareutveckling mot ersättning"
    };
  });
}

// ==================== ISSUE #87: TREKÄLLORS FRYST KRAVBILD & JÄVS-/P25-PRÖVNING ====================
export function evaluateInitiativeRoleConflicts(init: InitiativeRecord): string[] {
  const warnings: string[] = [];
  const authoringRoles = new Set(["Initiativägare", "Lösningsarkitekt", "Kravställare", "Leverantörskontakt"]);
  const authorIds = new Set(init.roles.filter(r => authoringRoles.has(r.role)).map(r => r.personId));

  for (const r of init.roles) {
    if (r.conflictDeclared) {
      warnings.push(`${r.personName} (${r.role}) har deklarerat jäv/intressekonflikt: ${r.conflictNote || "Se notering"}.`);
    }
    if (r.role === "Granskare_P25" && (authorIds.has(r.personId) || r.conflictDeclared)) {
      warnings.push(`JÄVSKONFLIKT: ${r.personName} kan inte vara oberoende P25-granskare och samtidigt inneha projektroll eller deklarerat jäv!`);
    }
  }
  return warnings;
}

export function previewOrFreezeRequirementBaseline(
  initiativeId: string,
  nodes: EANode[],
  edges: EAEdge[],
  options: {
    deliveryForm?: DeliveryForm;
    freeze?: boolean;
    frozenBy?: string;
    versions?: readonly RequirementLibraryVersion[];
    customRequirements?: readonly CustomRequirementRecord[];
  } = {},
  initiatives: readonly InitiativeRecord[] = DEFAULT_INITIATIVES
) {
  const init = initiatives.find(i => i.id === initiativeId);
  if (!init) throw new Error(`Initiativ '${initiativeId}' hittades inte.`);

  const chosenOpt = init.options.find(o => o.id === init.selectedOptionId) || init.options[0];
  const deliveryForm: DeliveryForm = options.deliveryForm || chosenOpt?.deliveryForm || "Egen drift";

  const items: FrozenBaselineItem[] = [];

  // KÄLLA 1: Härledda krav ur grafen (Avveckling + Masterskap + Förmågemognadsgap + Informationsklassning)
  const activeImpacts = init.impacts.filter(imp => deriveImpactLage(imp, init.selectedOptionId) !== "Bortvald");
  const pushedDerivedKeys = new Set<string>();
  const pushDerived = (item: FrozenBaselineItem) => {
    if (pushedDerivedKeys.has(item.reqId)) return;
    pushedDerivedKeys.add(item.reqId);
    items.push(item);
  };

  for (const imp of activeImpacts) {
    if ((imp.hasMastershipChange || imp.changeCategories.includes("Masterskap")) && imp.informationId) {
      const typedInfo = nodes.find(
        (n): n is EANodeByType<"Information"> => n.id === imp.informationId && n.type === "Information"
      );
      if (typedInfo) {
        pushDerived({
          reqId: `DER-MAST-${typedInfo.id.toUpperCase()}-${imp.objectId.toUpperCase()}`,
          sourceType: "Härledd",
          area: "Data & Masterskap",
          title: `Masterskapsövergång för ${typedInfo.name} (${imp.objectName})`,
          requirementText: `Vid förändrat masterskap (${imp.changeType}) kring '${imp.objectName}' skall System of Record-ansvar, datakontrakt och historik (${typedInfo.retentionRequirement || "lagstadgad tid"}, skyddsklass ${typedInfo.confidentiality || "K3"}) för '${typedInfo.name}' säkras utan dataförlust.`,
          mustOrShould: "Skall",
          rationaleOrOrigin: `Härledd ur typat masterskapsbyte '${typedInfo.name}' (${typedInfo.id}) på '${imp.objectName}'`
        });
      }
    }

    if (imp.changeType === "Avvecklas") {
      const masteredInfo = edges
        .filter(e => e.type === "MASTER_OF" && e.sourceId === imp.objectId)
        .map(e => nodes.find(n => n.id === e.targetId))
        .filter((n): n is EANodeByType<"Information"> => Boolean(n && n.type === "Information"));
      for (const info of masteredInfo) {
        pushDerived({
          reqId: `DER-ARCH-${info.id.toUpperCase()}`,
          sourceType: "Härledd",
          area: "Data & Arkivering",
          title: `Migrering & arkivplikt för ${info.name} vid avveckling av ${imp.objectName}`,
          requirementText: `Vid avveckling av '${imp.objectName}' skall System of Record-ansvar och historik (${info.retentionRequirement || "lagstadgad tid"}, skyddsklass ${info.confidentiality || "K3"}) för '${info.name}' överföras utan informationsförlust.`,
          mustOrShould: "Skall",
          rationaleOrOrigin: `Härledd ur MASTER_OF '${info.name}' på avvecklad '${imp.objectName}'`
        });
      }

      const exposedServices = edges
        .filter(e => e.type === "EXPOSES_SERVICE" && e.sourceId === imp.objectId)
        .map(e => nodes.find(n => n.id === e.targetId))
        .filter((n): n is EANode => Boolean(n));
      for (const srv of exposedServices) {
        const srvSlo = srv.type === "Applikation" || srv.type === "Service" ? srv.targetAvailabilitySlo : undefined;
        pushDerived({
          reqId: `DER-SVC-${srv.id.toUpperCase()}`,
          sourceType: "Härledd",
          area: "Integration & Kontrakt",
          title: `Ersättning av tjänstekontrakt ${srv.name}`,
          requirementText: `Mållösningen skall överta eller ersätta konsumentkontraktet '${srv.name}' (SLO ${srvSlo || "99.9%"}) utan oplanerat avbrott för anslutna konsumenter.`,
          mustOrShould: "Skall",
          rationaleOrOrigin: `Härledd ur EXPOSES_SERVICE '${srv.name}'`
        });
      }
    }
  }

  for (const anchorId of init.scopeAnchorIds) {
    const cap = nodes.find((n): n is EANodeByType<"Formaga"> => n.id === anchorId && n.type === "Formaga");
    if (cap && (cap.maturityTarget || 5) > (cap.maturityNow || 3)) {
      items.push({
        reqId: `DER-CAP-${cap.id.toUpperCase()}`,
        sourceType: "Härledd",
        area: "Förmågelyft",
        title: `Förmågelyft för ${cap.name} (Mognad ${cap.maturityNow} → ${cap.maturityTarget})`,
        requirementText: `Lösningen skall lyfta förmågan '${cap.name}' från mognadsnivå ${cap.maturityNow}/5 till ${cap.maturityTarget}/5 och klara kritikalitetskrav '${cap.criticality || "High"}' (${((cap.downtimeImpactPerHourSek || 0) / 1000).toFixed(0)} kSEK/h).`,
        mustOrShould: "Skall",
        rationaleOrOrigin: `Härledd ur avgränsningsförmåga '${cap.name}'`
      });
    }
  }

  // KÄLLA 2: Versionerat Kravbibliotek (med automatisk leveransforms-motsvarighet)
  const libData = getRequirementsForVersion(
    { includeCustom: true, initiativeId: init.id },
    options.versions,
    options.customRequirements
  );
  const allLibMap = new Map(libData.requirements.map(r => [r.id, r]));

  for (const reqId of init.selectedLibraryReqIds) {
    let req = allLibMap.get(reqId);
    if (!req) continue;
    // Om valt krav inte matchar leveransformen men har en motsvarighet för leveransformen, byt automatiskt!
    if (!req.leveransformer.includes(deliveryForm) && req.motsvarigheter.length > 0) {
      const alt = req.motsvarigheter.map(id => allLibMap.get(id)).find(r => r && r.leveransformer.includes(deliveryForm));
      if (alt) req = alt;
    }
    if (req.leveransformer.includes(deliveryForm)) {
      items.push({
        reqId: req.id,
        sourceType: "Bibliotek",
        area: req.area,
        title: req.title,
        requirementText: req.requirementText,
        mustOrShould: req.mustOrShould,
        ...(req.weight !== undefined ? { weight: req.weight } : {}),
        ...(req.planDependency ? { planDependency: req.planDependency } : {}),
        rationaleOrOrigin: `Kravbibliotek ${libData.versionLabel} (${deliveryForm})`
      });
    }
  }

  // KÄLLA 3: Manuella / Egna krav (EGEN-serien; exkludera Retired)
  for (const cust of libData.customRequirements.filter(
    c => c.initiativeId === init.id && c.status !== "Retired"
  )) {
    items.push({
      reqId: cust.id,
      sourceType: "Manuell",
      area: cust.area,
      title: cust.title,
      requirementText: cust.requirementText,
      mustOrShould: cust.mustOrShould,
      ...(cust.weight !== undefined ? { weight: cust.weight } : {}),
      ...(cust.planDependency ? { planDependency: cust.planDependency } : {}),
      rationaleOrOrigin: `Eget krav skapat av ${cust.createdBy}`
    });
  }

  const hash = crypto.createHash("sha256").update(JSON.stringify(items)).digest("hex").slice(0, 16);

  if (options.freeze) {
    const nextVer = init.frozenBaselines.length + 1;
    const frozen: FrozenRequirementBaseline = {
      baselineVersion: nextVer,
      frozenAt: new Date().toISOString(),
      frozenBy: options.frozenBy || "Arkitekt",
      deliveryForm,
      libraryVersionNumber: libData.versionNumber,
      sha256Hash: hash,
      items
    };
    const updatedInitiative: InitiativeRecord = {
      ...init,
      frozenBaselines: [...init.frozenBaselines, frozen]
    };
    return { frozen: true as const, baseline: frozen, updatedInitiative };
  }

  return {
    frozen: false as const,
    preview: {
      deliveryForm,
      libraryVersionNumber: libData.versionNumber,
      sha256Hash: hash,
      countsBySource: {
        Härledd: items.filter(i => i.sourceType === "Härledd").length,
        Bibliotek: items.filter(i => i.sourceType === "Bibliotek").length,
        Manuell: items.filter(i => i.sourceType === "Manuell").length
      },
      items
    }
  };
}

export function evaluateIndependentP25Review(
  input: {
    initiativeId: string;
    reviewerPersonId: string;
    reviewerName: string;
    decision: "Godkänd" | "Återremitterad";
    comment?: string;
  },
  initiatives: readonly InitiativeRecord[] = DEFAULT_INITIATIVES
):
  | { ok: true; p25Review: P25ReviewDecision; updatedInitiative: InitiativeRecord }
  | { ok: false; conflictError: string } {
  const init = initiatives.find(i => i.id === input.initiativeId);
  if (!init) throw new Error(`Initiativ '${input.initiativeId}' hittades inte.`);

  const parentInit = init.parentInitiativeId
    ? initiatives.find(p => p.id === init.parentInitiativeId)
    : undefined;

  const combinedRoles = [...init.roles, ...(parentInit?.roles || [])];
  const blockingRoles = combinedRoles.filter(
    r =>
      r.personId === input.reviewerPersonId &&
      (r.conflictDeclared || ["Initiativägare", "Lösningsarkitekt", "Kravställare", "Leverantörskontakt"].includes(r.role))
  );

  if (blockingRoles.length > 0) {
    const roleNames = blockingRoles.map(r => (r.conflictDeclared ? `${r.role} (deklarerat jäv)` : r.role)).join(", ");
    return {
      ok: false,
      conflictError: `Oberoendespärr (P25): ${input.reviewerName} (${input.reviewerPersonId}) innehar rollen '${roleNames}' på initiativet/kampanjen och får enligt P25 inte utföra oberoende arkitekturprövning (Jäv). Utse en oberoende granskare (t.ex. Alex Exempel, person-0).`
    };
  }

  const p25Review: P25ReviewDecision = {
    status: input.decision,
    reviewerPersonId: input.reviewerPersonId,
    reviewerName: input.reviewerName,
    decidedAt: new Date().toISOString(),
    comment: input.comment || "Oberoende P25-prövning genomförd utan jävsanmärkning."
  };
  return {
    ok: true,
    p25Review,
    updatedInitiative: { ...init, p25Review }
  };
}

// ==================== ISSUE #88: HÄRLEDD PÅVERKANSANALYS I 1–3 LED (BFS) ====================
export function getDerivedImpactBfs(
  initiativeId: string,
  nodes: EANode[],
  edges: EAEdge[],
  options: { maxHops?: number; optionId?: string } = {},
  initiatives: readonly InitiativeRecord[] = DEFAULT_INITIATIVES
) {
  const init = initiatives.find(i => i.id === initiativeId);
  if (!init) throw new Error(`Initiativ '${initiativeId}' hittades inte.`);

  const maxHops = Math.max(1, Math.min(3, options.maxHops ?? 2));
  const effectiveOptionId = options.optionId ?? init.selectedOptionId;
  const nodeMap = new Map(nodes.map(n => [n.id, n]));

  const seedImpacts = init.impacts.filter(
    imp => deriveImpactLage(imp, effectiveOptionId) !== "Bortvald" && imp.changeType !== "Ej påverkad"
  );
  const explicitlyExcludedIds = new Set(
    init.impacts.filter(imp => imp.changeType === "Ej påverkad").map(imp => imp.objectId)
  );
  const seedIds = new Set(seedImpacts.map(s => s.objectId));

  const TRAVERSABLE_EDGES = new Set([
    "INTEGRATES",
    "EXPOSES_SERVICE",
    "CONSUMES_SERVICE",
    "DEPENDS_ON",
    "MASTER_OF",
    "READS",
    "WRITES",
    "TRANSPORTS",
    "EXPOSED_BY",
    "FLOWS_TO",
    "REALISES"
  ]);

  const visited = new Map<string, { hop: number; viaNodeId: string; viaRelation: string }>();
  const queue: Array<{ id: string; hop: number }> = [];
  for (const s of seedIds) {
    if (nodeMap.has(s)) queue.push({ id: s, hop: 0 });
  }

  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (curr.hop >= maxHops) continue;

    for (const e of edges) {
      if (!TRAVERSABLE_EDGES.has(e.type)) continue;
      let neighborId: string | null = null;
      if (e.sourceId === curr.id) neighborId = e.targetId;
      else if (e.targetId === curr.id) neighborId = e.sourceId;

      if (!neighborId || seedIds.has(neighborId) || explicitlyExcludedIds.has(neighborId) || visited.has(neighborId)) continue;
      if (!nodeMap.has(neighborId)) continue;

      visited.set(neighborId, { hop: curr.hop + 1, viaNodeId: curr.id, viaRelation: e.type });
      queue.push({ id: neighborId, hop: curr.hop + 1 });
    }

    // Also traverse viaComponentIds on Integration nodes
    const currNode = nodeMap.get(curr.id);
    if (currNode?.type === "Integration" && currNode.viaComponentIds) {
      for (const compId of currNode.viaComponentIds) {
        if (!seedIds.has(compId) && !visited.has(compId) && nodeMap.has(compId)) {
          visited.set(compId, { hop: curr.hop + 1, viaNodeId: curr.id, viaRelation: "INTEGRATION_VIA" });
          queue.push({ id: compId, hop: curr.hop + 1 });
        }
      }
    }
  }

  const stewardship = buildStewardshipAndQualitySummary(nodes, edges);
  const sealMap = new Map(stewardship.worklist.map(s => [s.nodeId, s]));

  const derivedCandidates = Array.from(visited.entries()).map(([nodeId, pathInfo]) => {
    const n = nodeMap.get(nodeId)!;
    const viaNode = nodeMap.get(pathInfo.viaNodeId);
    const seal = sealMap.get(nodeId);
    const criticality =
      isTechnicalEANode(n) || n.type === "Formaga" || n.type === "Produkt" ? n.criticality || "Medium" : "Medium";
    return {
      nodeId: n.id,
      name: n.name,
      type: n.type,
      hop: pathInfo.hop,
      viaNodeName: viaNode?.name || pathInfo.viaNodeId,
      viaRelation: pathInfo.viaRelation,
      criticality,
      sealStatus: seal?.status || "Ej bekräftad",
      suggestedChangeType: pathInfo.hop === 1 ? "Förändras" : "Ej påverkad"
    };
  });

  // Evaluate Graph Strength & Blind Spots along touched + 1-hop neighborhood
  const inspectedIds = [...Array.from(seedIds), ...derivedCandidates.map(d => d.nodeId)];
  const blindSpots: string[] = [];
  let confirmedCount = 0;
  for (const id of inspectedIds) {
    const seal = sealMap.get(id);
    if (seal?.status === "Bekräftad") confirmedCount++;
    else if (seal?.status === "Behöver kontroll") {
      blindSpots.push(`${seal.nodeName}: ${seal.reason}`);
    }
  }
  const graphStrengthScore = inspectedIds.length > 0 ? Math.round((confirmedCount / inspectedIds.length) * 100) : 100;

  return {
    initiativeId: init.id,
    initiativeName: init.name,
    effectiveOptionId: effectiveOptionId || "Alla (ovillkorade + villkorade)",
    maxHops,
    directImpactsCount: seedImpacts.length,
    explicitlyExcludedCount: explicitlyExcludedIds.size,
    derivedCandidates,
    graphStrength: {
      scorePct: graphStrengthScore,
      confirmedInScope: confirmedCount,
      totalInScope: inspectedIds.length,
      blindSpots
    }
  };
}

export async function listInitiativesRecordsInDb(sqlDb: SqlDatabase): Promise<InitiativeRecord[]> {
  return (await createTransformationRepo(sqlDb).listInitiatives()).map(i => i.record);
}
