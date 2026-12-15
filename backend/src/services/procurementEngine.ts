import crypto from "crypto";
import { EANode, GraphStoreAdapter, resolveVendorDomain } from "../types/coreTypes";
import { persistDomainSlice, registerDomainSliceHydrator } from "./statePersistence";
import {
  getInitiativeById,
  listInitiatives,
  registerInitiativeImpactHook,
  InitiativeImpactRow
} from "./initiativesEngine";
import {
  compareRequirementVersions,
  DeliveryForm,
  getRequirementsForVersion,
  listRequirementLibraryVersions
} from "./requirementsEngine";
import {
  registerDomainProposalApplyHook,
  StructuralProposalRecord,
  submitStructuralProposalsBatch
} from "./proposalsEngine";

export type KravurvalState = "Utkast" | "Fryst" | "Granskat";
export type ProcurementReqType = "Skall" | "Bör" | "Redogör";
export type ProcurementSheetName = "1 Baskrav" | "2 Funktionella krav" | "3 Leverans- & SaaS-krav";

export interface ProcurementRequirementItem {
  id: string;
  source: "Bibliotek" | "Härledd" | "Manuell";
  key?: string;
  title: string;
  sheet: ProcurementSheetName;
  area: string;
  requirementText: string;
  // Kanoniska engelska fältnamn (#135)
  catalogType?: "Skall" | "Bör";
  requirementType?: ProcurementReqType;
  typeChanged?: boolean;
  typeOverrideRationale?: string;
  // Bakåtkompatibla svenska alias
  catalogTyp?: "Skall" | "Bör";
  typ: ProcurementReqType;
  typChanged: boolean;
  typMotivering?: string;
  comment?: string;
  isDriver: boolean;
  acceptanceCriterion?: string;
}

export interface ReviewedInternalObject {
  objectId: string;
  objectName: string;
  objectType: string;
  triggerReason: string;
  addedAt: string;
}

export interface DecisionOptionRecord {
  id: string;
  name: string;
  deliveryForm: DeliveryForm;
  targetObjectId?: string; // Befintlig Applikation/Service/Komponent eller Kandidat-Produkt
  vendorId?: string;
  isRecommended?: boolean;
  conflictAffected?: boolean; // Jävsberört alternativ (P23)
  isReference?: boolean;      // Nuläge / Referenslinje i jämförelsematrisen (#114)
}

export interface ProcurementDecisionGate {
  id: string;
  gateKind: "GoNoGo" | "Val";
  title: string;
  status: "Utredning" | "Beslutat" | "Avbrutet";
  selectedOptionId?: string;
  decidedBy?: string;
  decidedAt?: string;
  options: DecisionOptionRecord[];
}

export interface ProcurementAuditEvent {
  timestamp: string;
  event: string;
  actor: string;
  source: string;
  comment?: string;
}

export interface ProcurementRecord {
  id: string;
  initiativeId: string;
  title: string;
  type: "SaaS-upphandling" | "Intern prövning" | "Hybrid utvärdering";
  description: string;
  createdAt: string;
  createdBy: string;
  libraryVersionNumber: number;
  stayedAtVersionBefore?: number;
  versionDecisionRationale?: string;
  kravurvalState: KravurvalState;
  frozenAt?: string;
  frozenBy?: string;
  reviewedAt?: string;
  reviewedBy?: string;
  selectedImpactIds: string[];
  selectedCapabilityIds: string[];
  requirements: ProcurementRequirementItem[];
  reviewedObjects: ReviewedInternalObject[];
  goNoGoDecision: ProcurementDecisionGate;
  valDecision: ProcurementDecisionGate;
  events: ProcurementAuditEvent[];
}

export interface VendorConcentrationWarning {
  kind: "Koncerngemenskap" | "Delad infrastrukturägare";
  sharedEntityId: string;
  sharedEntityName: string;
  affectedOptionIds: string[];
  affectedOptionNames: string[];
  warningText: string;
}

export interface ConflictGuardStatus {
  conflictDeclared: boolean;
  conflictedActors: string[];
  reviewers: string[];
  selfAssessmentBlocked: boolean; // P23
  warnings: string[];
}

// Callback hook so Etapp 4's assessmentEngine can ingest sondering assessments seamlessly
let sonderingAssessmentHook:
  | ((
      procurementId: string,
      decisionId: string,
      optionId: string,
      assessments: NonNullable<StructuralProposalRecord["sonderingPayload"]>["assessments"]
    ) => void)
  | undefined;

export function registerSonderingAssessmentHook(
  hook: (
    procurementId: string,
    decisionId: string,
    optionId: string,
    assessments: NonNullable<StructuralProposalRecord["sonderingPayload"]>["assessments"]
  ) => void
) {
  sonderingAssessmentHook = hook;
}

let procurementsStore: ProcurementRecord[] = [
  {
    id: "proc-billing-1",
    initiativeId: "init-slag-1",
    title: "Upphandling & Prövning: Modern Reskontra & Betalningsmotor",
    type: "Hybrid utvärdering",
    description:
      "Jämför befintlig Mainframe-reskontra (nuläge/referenslinje), intern målapplikation CloudPay Target Ledger (prövas vid rollbyte P24) samt två SaaS-kandidater (Stripe & MuleSoft/Salesforce).",
    createdAt: "2026-12-01T09:00:00.000Z",
    createdBy: "Erik Bergström",
    libraryVersionNumber: 1, // Avsiktligt v1 medan biblioteket har v2 -> visar Versionsnotis (Följ med / Stanna kvar)!
    kravurvalState: "Fryst",
    frozenAt: "2026-12-10T10:30:00.000Z",
    frozenBy: "Erik Bergström",
    selectedImpactIds: ["imp-1", "imp-2", "imp-3"],
    selectedCapabilityIds: ["cap-3", "cap-11", "cap-21"],
    requirements: [
      {
        id: "preq-1",
        source: "Bibliotek",
        key: "SAAS-IAM-001",
        title: "Federerad inloggning & SSO mot Microsoft Entra ID",
        sheet: "1 Baskrav",
        area: "Identitet & Åtkomst",
        requirementText: "Lösningen skall stödja federerad enkel inloggning (OIDC eller SAML 2.0) mot organisationens Entra ID.",
        catalogTyp: "Skall",
        typ: "Skall",
        typChanged: false,
        isDriver: false
      },
      {
        id: "preq-2",
        source: "Bibliotek",
        key: "GDPR-001",
        title: "EU/EES-datalagring & automatiserad gallring",
        sheet: "1 Baskrav",
        area: "Dataskydd & GDPR",
        requirementText: "Personuppgifter och finansiell reskontra skall lagras inom EU/EES med automatiserad gallring.",
        catalogTyp: "Skall",
        typ: "Skall",
        typChanged: false,
        isDriver: false
      },
      {
        id: "preq-3",
        source: "Härledd",
        key: "FUNC-2001",
        title: "Händelsestyrd SEPA / ISO 20022-betalningsclearing i realtid",
        sheet: "2 Funktionella krav",
        area: "Betalning & Fakturering",
        requirementText: "Lösningen skall cleara och bokföra ISO 20022-betalningshändelser med latens < 500 ms utan nattlig batchkörning.",
        catalogTyp: "Skall",
        typ: "Skall",
        typChanged: false,
        isDriver: true,
        acceptanceCriterion: "Verifierad genomströmning >= 200 tx/s i referensdrift eller PoC utan mainframe-batch."
      },
      {
        id: "preq-4",
        source: "Härledd",
        key: "FUNC-2002",
        title: "Öppna versionerade API- & AsyncAPI-kontrakt (Glidlager)",
        sheet: "2 Funktionella krav",
        area: "Integration & Kontrakt",
        requirementText: "Alla reskontra- och betalningsgränssnitt skall exponeras med OpenAPI/Protobuf/AsyncAPI utan direkt databaskoppling.",
        catalogTyp: "Skall",
        typ: "Skall",
        typChanged: false,
        isDriver: true,
        acceptanceCriterion: "Publicerad kontraktsspecifikation och noll direkta tabellberoenden."
      },
      {
        id: "preq-5",
        source: "Bibliotek",
        key: "SEC-001",
        title: "Oberoende säkerhetsrevision (ISO 27001 / SOC 2 Type II)",
        sheet: "3 Leverans- & SaaS-krav",
        area: "Informationssäkerhet",
        requirementText: "Leverantören eller driftsmiljön skall omfattas av giltig ISO 27001- eller SOC 2 Type II-revision.",
        catalogTyp: "Skall",
        typ: "Bör",
        typChanged: true,
        typMotivering: "Lättad från Skall till Bör för att inte formellt utesluta egenutvecklat målsystem under pågående intern certifiering.",
        isDriver: false
      }
    ],
    reviewedObjects: [
      {
        objectId: "app-4",
        objectName: "Mainframe Billing Engine",
        objectType: "Applikation",
        triggerReason: "Referenslinje (Nuläge i drift)",
        addedAt: "2026-12-01T09:00:00.000Z"
      },
      {
        objectId: "app-7",
        objectName: "CloudPay Target Ledger",
        objectType: "Applikation",
        triggerReason: "P24 Rollbyte: Införs / Tar över reskontraansvar i Slag 1",
        addedAt: "2026-12-02T11:00:00.000Z"
      }
    ],
    goNoGoDecision: {
      id: "dec-gonogo-1",
      gateKind: "GoNoGo",
      title: "Beslut 1 (Go/No-Go): Inleda formell prövning & marknadssondering för Reskontra",
      status: "Beslutat",
      selectedOptionId: "gng-go",
      decidedBy: "Anna Lindqvist",
      decidedAt: "2026-12-05T14:00:00.000Z",
      options: [
        { id: "gng-go", name: "Go — Genomför full prövning (Internt + SaaS)", deliveryForm: "SaaS", isRecommended: true },
        { id: "gng-nogo", name: "No-Go — Avvakta och behåll Mainframe", deliveryForm: "On-prem" }
      ]
    },
    valDecision: {
      id: "dec-val-1",
      gateKind: "Val",
      title: "Beslut 2 (Val): Val av målplattform för Reskontra & Betalningsmotor",
      status: "Utredning",
      options: [
        {
          id: "opt-ref-mainframe",
          name: "Nuläge: Behåll Mainframe Billing Engine",
          deliveryForm: "On-prem",
          targetObjectId: "app-4",
          vendorId: "vendor-0",
          isReference: true
        },
        {
          id: "opt-internal-cloudpay",
          name: "Alternativ A (Internt): CloudPay Target Ledger",
          deliveryForm: "Egen drift",
          targetObjectId: "app-7",
          vendorId: "vendor-5",
          isRecommended: true,
          conflictAffected: true // Jävsberört tills oberoende granskare godkänt kravurvalet (P23)!
        },
        {
          id: "opt-saas-stripe",
          name: "Alternativ B (Kandidat SaaS): Stripe Revenue & Billing",
          deliveryForm: "SaaS",
          targetObjectId: "prod-cand-1",
          vendorId: "vendor-cand-1"
        },
        {
          id: "opt-saas-mulesoft",
          name: "Alternativ C (Kandidat SaaS): MuleSoft Billing Subledger",
          deliveryForm: "SaaS",
          targetObjectId: "prod-cand-2",
          vendorId: "vendor-cand-2"
        },
        {
          id: "opt-saas-salesforce",
          name: "Alternativ D (SaaS): Salesforce Customer & Billing Cloud",
          deliveryForm: "SaaS",
          targetObjectId: "prod-0",
          vendorId: "vendor-2"
        }
      ]
    },
    events: [
      {
        timestamp: "2026-12-01T09:00:00.000Z",
        event: "Upphandling skapad",
        actor: "Erik Bergström",
        source: "APM Lens UI"
      },
      {
        timestamp: "2026-12-10T10:30:00.000Z",
        event: "Kravurval fryst (5 krav, 1 typändring motiverad)",
        actor: "Erik Bergström",
        source: "APM Lens UI"
      }
    ]
  }
];

function normalizeTextKey(s: string): string {
  return String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9åäö]/gi, "")
    .trim();
}

export function normalizeVendorDomain(raw: string): string {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split("/")[0]
    .trim();
}

export function getCorporateRootVendor(vendorId: string | undefined, vendorMap: Map<string, EANode>): EANode | undefined {
  if (!vendorId) return undefined;
  const visited = new Set<string>();
  let current = vendorMap.get(vendorId);
  while (current?.parentVendorId && !visited.has(current.id)) {
    visited.add(current.id);
    const parent = vendorMap.get(current.parentVendorId);
    if (!parent) break;
    current = parent;
  }
  return current;
}

export function evaluateVendorConcentrationWarnings(
  options: DecisionOptionRecord[],
  nodes: EANode[]
): VendorConcentrationWarning[] {
  const vendorMap = new Map(nodes.filter(n => n.type === "Leverantor").map(v => [v.id, v]));
  const productMap = new Map(nodes.filter(n => n.type === "Produkt").map(p => [p.id, p]));

  const byCorpRoot = new Map<string, { rootName: string; opts: DecisionOptionRecord[] }>();
  const byInfra = new Map<string, { infraName: string; opts: DecisionOptionRecord[] }>();

  for (const opt of options) {
    if (opt.isReference) continue; // Jämför konkurrerande vägval
    let vId = opt.vendorId;
    if (!vId && opt.targetObjectId && productMap.has(opt.targetObjectId)) {
      vId = productMap.get(opt.targetObjectId)?.vendorId;
    }
    if (!vId || !vendorMap.has(vId)) continue;
    const vendor = vendorMap.get(vId)!;

    // 1. Corporate group chain
    const corpRoot = getCorporateRootVendor(vendor.id, vendorMap);
    if (corpRoot) {
      if (!byCorpRoot.has(corpRoot.id)) {
        byCorpRoot.set(corpRoot.id, { rootName: corpRoot.name, opts: [] });
      }
      byCorpRoot.get(corpRoot.id)!.opts.push(opt);
    }

    // 2. Underlying cloud / infrastructure owner
    const infraId = vendor.infraOwnerId || (vendor.id === "vendor-5" || vendor.id === "vendor-1" ? vendor.id : undefined);
    if (infraId && vendorMap.has(infraId)) {
      const infraVendor = vendorMap.get(infraId)!;
      if (!byInfra.has(infraVendor.id)) {
        byInfra.set(infraVendor.id, { infraName: infraVendor.name, opts: [] });
      }
      byInfra.get(infraVendor.id)!.opts.push(opt);
    }
  }

  const warnings: VendorConcentrationWarning[] = [];

  for (const [rootId, group] of byCorpRoot.entries()) {
    if (group.opts.length >= 2) {
      warnings.push({
        kind: "Koncerngemenskap",
        sharedEntityId: rootId,
        sharedEntityName: group.rootName,
        affectedOptionIds: group.opts.map(o => o.id),
        affectedOptionNames: group.opts.map(o => o.name),
        warningText: `Koncernberoende: ${group.opts.map(o => `'${o.name}'`).join(" och ")} tillhör samma koncern (${group.rootName}) — alternativen är mindre oberoende än de ser ut.`
      });
    }
  }

  for (const [infraId, group] of byInfra.entries()) {
    if (group.opts.length >= 2) {
      warnings.push({
        kind: "Delad infrastrukturägare",
        sharedEntityId: infraId,
        sharedEntityName: group.infraName,
        affectedOptionIds: group.opts.map(o => o.id),
        affectedOptionNames: group.opts.map(o => o.name),
        warningText: `Moln-/infrastrukturkoncentration: ${group.opts.length} prövade alternativ vilar på samma infrastrukturägare (${group.infraName}).`
      });
    }
  }

  return warnings;
}

export function evaluateProcurementConflictGuard(proc: ProcurementRecord): ConflictGuardStatus {
  let conflictedActors: string[] = [];
  try {
    const init = getInitiativeById(proc.initiativeId);
    conflictedActors = (init.roles || [])
      .filter(r => r.conflictDeclared)
      .map(r => `${r.personName} (${r.role})`);
  } catch {
    conflictedActors = [];
  }

  const hasConflictedOption = proc.valDecision.options.some(o => o.conflictAffected);
  const conflictDeclared = conflictedActors.length > 0 || hasConflictedOption;
  const reviewers = proc.reviewedBy ? [proc.reviewedBy] : [];
  const selfAssessmentBlocked = conflictDeclared && proc.kravurvalState !== "Granskat";

  const warnings: string[] = [];
  if (selfAssessmentBlocked) {
    warnings.push(
      "P23 Självbedömningsspärr aktiv: Jäv är deklarerat och kravurvalet är ännu inte godkänt (Granskat) av en oberoende granskare. Kravbedömning av jävsberörda alternativ spärras (HTTP 409)."
    );
  }

  return {
    conflictDeclared,
    conflictedActors,
    reviewers,
    selfAssessmentBlocked,
    warnings
  };
}

export function computeProcurementVersionNotice(proc: ProcurementRecord) {
  const libMeta = listRequirementLibraryVersions();
  const latestVer = libMeta.versions.reduce((max, v) => Math.max(max, v.versionNumber), 1);
  if (proc.libraryVersionNumber >= latestVer) return null;

  const diff = compareRequirementVersions(proc.libraryVersionNumber, latestVer);
  const selectedKeys = new Set(proc.requirements.map(r => r.key).filter(Boolean));
  const changedInSelection = diff.modified.filter((m: any) => selectedKeys.has(m.id)).length;
  const removedInSelection = diff.removed.filter((r: any) => selectedKeys.has(r.id)).length;
  const addedInCatalog = diff.added.length;

  const stayed = proc.stayedAtVersionBefore === latestVer;

  return {
    latestVersionNumber: latestVer,
    currentVersionNumber: proc.libraryVersionNumber,
    changedInSelection,
    removedInSelection,
    addedInCatalog,
    stayedAtCurrent: stayed,
    rationale: proc.versionDecisionRationale,
    summaryText: stayed
      ? `Upphandlingen har valt att stanna kvar på v${proc.libraryVersionNumber} (nyare katalog v${latestVer} finns). Motivering: ${proc.versionDecisionRationale || "Angiven"}`
      : `Nyare kravbibliotek v${latestVer} finns publicerat (${addedInCatalog} nya katalogkrav, ${changedInSelection} ändrade i urvalet). Välj 'Följ med' eller 'Stanna kvar'.`
  };
}

export function getRawProcurements(): ProcurementRecord[] {
  return procurementsStore;
}

export function getRawProcurementById(id: string): ProcurementRecord | undefined {
  return procurementsStore.find(p => p.id === id);
}

export function listProcurements(initiativeId?: string, nodes: EANode[] = []) {
  const list = initiativeId
    ? procurementsStore.filter(p => p.initiativeId === initiativeId)
    : procurementsStore;

  return list.map(p => ({
    id: p.id,
    initiativeId: p.initiativeId,
    title: p.title,
    type: p.type,
    requirementSelectionState: p.kravurvalState,
    kravurvalState: p.kravurvalState,
    requirementsCount: p.requirements.length,
    typeChangedCount: p.requirements.filter(r => r.typChanged).length,
    typChangedCount: p.requirements.filter(r => r.typChanged).length,
    driversCount: p.requirements.filter(r => r.isDriver).length,
    reviewedObjectsCount: p.reviewedObjects.length,
    goNoGoStatus: p.goNoGoDecision.status,
    valStatus: p.valDecision.status,
    valDecisionId: p.valDecision.id,
    conflictGuard: evaluateProcurementConflictGuard(p),
    versionNotice: computeProcurementVersionNotice(p),
    concentrationWarnings: nodes.length > 0 ? evaluateVendorConcentrationWarnings(p.valDecision.options, nodes) : []
  }));
}

export function getProcurementDetail(id: string, nodes: EANode[] = []) {
  const proc = procurementsStore.find(p => p.id === id);
  if (!proc) throw new Error(`Upphandling '${id}' hittades inte.`);

  let initiativeName = proc.initiativeId;
  let availableImpacts: any[] = [];
  try {
    const init = getInitiativeById(proc.initiativeId);
    initiativeName = init.name;
    availableImpacts = init.impacts;
  } catch {
    availableImpacts = [];
  }

  const perSheet = (["1 Baskrav", "2 Funktionella krav", "3 Leverans- & SaaS-krav"] as ProcurementSheetName[]).map(
    sheet => {
      const inSheet = proc.requirements.filter(r => r.sheet === sheet);
      const mustCount = inSheet.filter(r => r.typ === "Skall").length;
      const shouldCount = inSheet.filter(r => r.typ === "Bör").length;
      const describeCount = inSheet.filter(r => r.typ === "Redogör").length;
      return {
        sheet,
        mustCount,
        shouldCount,
        describeCount,
        skall: mustCount,
        bor: shouldCount,
        redogor: describeCount
      };
    }
  );

  return {
    ...proc,
    requirementSelectionState: proc.kravurvalState,
    requirements: proc.requirements.map(r => ({
      ...r,
      catalogType: r.catalogType ?? r.catalogTyp,
      requirementType: r.requirementType ?? r.typ,
      typeChanged: r.typeChanged ?? r.typChanged,
      typeOverrideRationale: r.typeOverrideRationale ?? r.typMotivering
    })),
    initiativeName,
    availableImpacts,
    perSheet,
    versionNotice: computeProcurementVersionNotice(proc),
    conflictGuard: evaluateProcurementConflictGuard(proc),
    concentrationWarnings: evaluateVendorConcentrationWarnings(proc.valDecision.options, nodes)
  };
}

export function createOrUpdateProcurement(input: {
  id?: string;
  initiativeId: string;
  title: string;
  type?: ProcurementRecord["type"];
  description?: string;
  actor?: string;
}): ProcurementRecord {
  if (input.id) {
    const existing = procurementsStore.find(p => p.id === input.id);
    if (existing) {
      existing.title = input.title || existing.title;
      existing.type = input.type || existing.type;
      existing.description = input.description ?? existing.description;
      return existing;
    }
  }

  const libMeta = listRequirementLibraryVersions();
  const latestVer = libMeta.versions.reduce((max, v) => Math.max(max, v.versionNumber), 1);
  const actor = input.actor || "Arkitekt";
  const now = new Date().toISOString();

  const created: ProcurementRecord = {
    id: `proc-${crypto.randomUUID().split("-")[0]}`,
    initiativeId: input.initiativeId,
    title: input.title,
    type: input.type || "Hybrid utvärdering",
    description: input.description || "",
    createdAt: now,
    createdBy: actor,
    libraryVersionNumber: latestVer,
    kravurvalState: "Utkast",
    selectedImpactIds: [],
    selectedCapabilityIds: [],
    requirements: [],
    reviewedObjects: [],
    goNoGoDecision: {
      id: `dec-gng-${crypto.randomUUID().split("-")[0]}`,
      gateKind: "GoNoGo",
      title: `Beslut 1 (Go/No-Go): ${input.title}`,
      status: "Utredning",
      options: [
        { id: "gng-go", name: "Go — Genomför prövning", deliveryForm: "SaaS", isRecommended: true },
        { id: "gng-nogo", name: "No-Go — Avstå", deliveryForm: "On-prem" }
      ]
    },
    valDecision: {
      id: `dec-val-${crypto.randomUUID().split("-")[0]}`,
      gateKind: "Val",
      title: `Beslut 2 (Val): ${input.title}`,
      status: "Utredning",
      options: []
    },
    events: [{ timestamp: now, event: "Upphandling skapad", actor, source: "API/UI" }]
  };
  procurementsStore.push(created);
  void persistDomainSlice("procurements", procurementsStore);
  return created;
}

export function upsertProcurementRequirement(
  procurementId: string,
  input: {
    id?: string;
    source?: "Bibliotek" | "Härledd" | "Manuell";
    key?: string;
    title: string;
    sheet?: ProcurementSheetName;
    area?: string;
    requirementText: string;
    catalogType?: "Skall" | "Bör";
    catalogTyp?: "Skall" | "Bör";
    requirementType?: ProcurementReqType;
    typ?: ProcurementReqType;
    typeOverrideRationale?: string;
    typMotivering?: string;
    isDriver?: boolean;
    acceptanceCriterion?: string;
    actor?: string;
  }
): ProcurementRequirementItem {
  const proc = procurementsStore.find(p => p.id === procurementId);
  if (!proc) throw new Error(`Upphandling '${procurementId}' hittades inte.`);

  const existing = input.id
    ? proc.requirements.find(r => r.id === input.id)
    : input.key
    ? proc.requirements.find(r => r.key === input.key)
    : undefined;

  const resolvedTyp = input.requirementType ?? input.typ ?? existing?.typ ?? "Skall";
  const effectiveCatalogTyp = input.catalogType ?? input.catalogTyp ?? existing?.catalogTyp;
  const resolvedRationale = input.typeOverrideRationale ?? input.typMotivering;
  const typChanged = Boolean(effectiveCatalogTyp && effectiveCatalogTyp !== resolvedTyp);

  // Regel A14: Överstyrning av katalogtyp kräver obligatorisk typeOverrideRationale / typMotivering
  if (typChanged && (!resolvedRationale || !resolvedRationale.trim())) {
    const err: any = new Error(
      `Motivering krävs (A14) när kravtypen ändras från katalogens '${effectiveCatalogTyp}' till '${resolvedTyp}'.`
    );
    err.statusCode = 400;
    throw err;
  }

  // Regel P11: Drivkraft kräver acceptanskriterium
  if (input.isDriver && (!input.acceptanceCriterion || !input.acceptanceCriterion.trim())) {
    const err: any = new Error("Acceptanskriterium krävs när ett krav markeras som Drivkraft (🎯).");
    err.statusCode = 400;
    throw err;
  }

  const trimmedRationale = typChanged ? resolvedRationale?.trim() : undefined;
  const item: ProcurementRequirementItem = {
    id: existing?.id || `preq-${crypto.randomUUID().split("-")[0]}`,
    source: input.source || existing?.source || "Manuell",
    key: input.key ?? existing?.key,
    title: input.title,
    sheet: input.sheet || existing?.sheet || "2 Funktionella krav",
    area: input.area || existing?.area || "Verksamhet",
    requirementText: input.requirementText,
    catalogType: effectiveCatalogTyp,
    requirementType: resolvedTyp,
    typeChanged: typChanged,
    typeOverrideRationale: trimmedRationale,
    catalogTyp: effectiveCatalogTyp,
    typ: resolvedTyp,
    typChanged,
    typMotivering: trimmedRationale,
    isDriver: Boolean(input.isDriver ?? existing?.isDriver),
    acceptanceCriterion: input.acceptanceCriterion?.trim() ?? existing?.acceptanceCriterion
  };

  if (existing) {
    Object.assign(existing, item);
  } else {
    proc.requirements.push(item);
  }
  void persistDomainSlice("procurements", procurementsStore);
  return item;
}

export function transitionKravurvalState(
  procurementId: string,
  action: "freeze" | "review_approve" | "reopen",
  actorPersonId: string,
  actorName: string,
  comment?: string
): ProcurementRecord {
  const proc = procurementsStore.find(p => p.id === procurementId);
  if (!proc) throw new Error(`Upphandling '${procurementId}' hittades inte.`);
  const now = new Date().toISOString();

  if (action === "freeze") {
    proc.kravurvalState = "Fryst";
    proc.frozenAt = now;
    proc.frozenBy = actorName;
    proc.events.push({ timestamp: now, event: "Kravurval fryst", actor: actorName, source: "UI/API", comment });
    void persistDomainSlice("procurements", procurementsStore);
    return proc;
  }

  if (action === "reopen") {
    proc.kravurvalState = "Utkast";
    proc.reviewedAt = undefined;
    proc.reviewedBy = undefined;
    proc.events.push({ timestamp: now, event: "Kravurval återöppnat till Utkast", actor: actorName, source: "UI/API", comment });
    void persistDomainSlice("procurements", procurementsStore);
    return proc;
  }

  // review_approve -> Oberoende granskning (P23: kontrollera att granskaren inte själv deklarerat jäv!)
  try {
    const init = getInitiativeById(proc.initiativeId);
    const reviewerConflict = (init.roles || []).find(
      r => r.conflictDeclared && (r.personId === actorPersonId || r.personName.toLowerCase() === actorName.toLowerCase())
    );
    if (reviewerConflict) {
      const err: any = new Error(
        `Jävsspärr (P23): ${actorName} har deklarerat jäv i initiativet och kan inte godkänna kravurvalet som oberoende granskare.`
      );
      err.statusCode = 409;
      throw err;
    }
  } catch (e: any) {
    if (e?.statusCode === 409) throw e;
  }

  proc.kravurvalState = "Granskat";
  proc.reviewedAt = now;
  proc.reviewedBy = actorName;
  proc.events.push({
    timestamp: now,
    event: "Kravurval granskat och godkänt av oberoende part (P23 hävd)",
    actor: actorName,
    source: "UI/API",
    comment
  });
  void persistDomainSlice("procurements", procurementsStore);
  return proc;
}

export function resolveProcurementVersionChoice(
  procurementId: string,
  choice: "follow" | "stay",
  rationale: string,
  actor: string
): ProcurementRecord {
  const proc = procurementsStore.find(p => p.id === procurementId);
  if (!proc) throw new Error(`Upphandling '${procurementId}' hittades inte.`);
  if (!rationale || !rationale.trim()) {
    const err: any = new Error("Motivering krävs vid val mellan 'Följ med' och 'Stanna kvar'.");
    err.statusCode = 400;
    throw err;
  }

  const libMeta = listRequirementLibraryVersions();
  const latestVer = libMeta.versions.reduce((max, v) => Math.max(max, v.versionNumber), 1);
  const now = new Date().toISOString();

  if (choice === "stay") {
    proc.stayedAtVersionBefore = latestVer;
    proc.versionDecisionRationale = rationale.trim();
    proc.events.push({
      timestamp: now,
      event: `Valde att stanna kvar på kravbibliotek v${proc.libraryVersionNumber}`,
      actor,
      source: "Versionsval",
      comment: rationale.trim()
    });
  } else {
    const latestReqs = getRequirementsForVersion({ versionNumber: latestVer }).requirements;
    const latestByKey = new Map(latestReqs.map(r => [r.id, r]));
    for (const req of proc.requirements) {
      if (req.key && latestByKey.has(req.key)) {
        const libR = latestByKey.get(req.key)!;
        req.title = libR.title;
        req.requirementText = libR.requirementText;
        req.catalogTyp = libR.mustOrShould;
      }
    }
    proc.libraryVersionNumber = latestVer;
    proc.stayedAtVersionBefore = undefined;
    proc.versionDecisionRationale = rationale.trim();
    proc.events.push({
      timestamp: now,
      event: `Uppgraderade kravurval till kravbibliotek v${latestVer} (Följ med)`,
      actor,
      source: "Versionsval",
      comment: rationale.trim()
    });
  }
  void persistDomainSlice("procurements", procurementsStore);
  return proc;
}

export async function recordProcurementGateDecision(
  store: GraphStoreAdapter,
  procurementId: string,
  gateKind: "GoNoGo" | "Val",
  selectedOptionId: string,
  actor: string
) {
  const proc = procurementsStore.find(p => p.id === procurementId);
  if (!proc) throw new Error(`Upphandling '${procurementId}' hittades inte.`);
  const gate = gateKind === "GoNoGo" ? proc.goNoGoDecision : proc.valDecision;
  const opt = gate.options.find(o => o.id === selectedOptionId);
  if (!opt) throw new Error(`Alternativ '${selectedOptionId}' finns inte i beslutet.`);

  const now = new Date().toISOString();
  gate.status = gateKind === "GoNoGo" && selectedOptionId === "gng-nogo" ? "Avbrutet" : "Beslutat";
  gate.selectedOptionId = selectedOptionId;
  gate.decidedBy = actor;
  gate.decidedAt = now;

  // Envägsbefordran (#112): Om ett kandidatobjekt vinner i Beslut 2 (Val) befordras Produkt + Leverantör ur isCandidate!
  const promotedSet = new Set<string>();
  if (gateKind === "Val" && gate.status === "Beslutat") {
    const { nodes } = await store.getGraph();
    const nodeMap = new Map(nodes.map(n => [n.id, n]));
    const promoteIds = Array.from(new Set([opt.targetObjectId, opt.vendorId].filter(Boolean) as string[]));
    for (const id of promoteIds) {
      const n = nodeMap.get(id);
      if (n?.isCandidate && !promotedSet.has(n.id)) {
        await store.upsertNode({
          ...n,
          isCandidate: false,
          description: n.description.replace(/\s*\[Kandidat[^\]]*\]/gi, "").trim()
        });
        promotedSet.add(n.id);
      }
      if (n?.type === "Produkt" && n.vendorId) {
        const v = nodeMap.get(n.vendorId);
        if (v?.isCandidate && !promotedSet.has(v.id)) {
          await store.upsertNode({
            ...v,
            isCandidate: false,
            description: v.description.replace(/\s*\[Kandidat[^\]]*\]/gi, "").trim()
          });
          promotedSet.add(v.id);
        }
      }
    }
  }
  const promotedIds = Array.from(promotedSet);

  proc.events.push({
    timestamp: now,
    event: `${gateKind === "GoNoGo" ? "Beslut 1 (Go/No-Go)" : "Beslut 2 (Val)"} fattat: ${opt.name}${
      promotedIds.length > 0 ? ` (Befordrade kandidater: ${promotedIds.join(", ")})` : ""
    }`,
    actor,
    source: "Beslutsgrind"
  });

  void persistDomainSlice("procurements", procurementsStore);
  return { gate, promotedCandidateIds: promotedIds };
}

export function assertOptionScoringAllowed(procurementId: string, optionId: string) {
  const proc = procurementsStore.find(p => p.id === procurementId);
  if (!proc) throw new Error(`Upphandling '${procurementId}' hittades inte.`);
  const guard = evaluateProcurementConflictGuard(proc);
  const opt = proc.valDecision.options.find(o => o.id === optionId);
  if (guard.selfAssessmentBlocked && opt?.conflictAffected) {
    const err: any = new Error(
      `Självbedömningsspärr (P23): Alternativet '${opt.name}' är jävsberört och kravurvalet är ännu inte Granskat av oberoende part.`
    );
    err.statusCode = 409;
    throw err;
  }
}

export function proposeRequirementsWithChecks(input: {
  initiativeId: string;
  procurementId?: string;
  dryRun?: boolean;
  agentSource?: string;
  items: Array<{
    reqKey?: string;
    title: string;
    area?: string;
    sheet?: ProcurementSheetName;
    requirementText: string;
    requirementType?: ProcurementReqType;
    typ?: ProcurementReqType;
    typeOverrideRationale?: string;
    typMotivering?: string;
    isDriver?: boolean;
    acceptanceCriterion?: string;
    conflictImpactNote?: string;
    rationale?: string;
  }>;
}) {
  const dryRun = input.dryRun !== false;
  const proc = input.procurementId
    ? procurementsStore.find(p => p.id === input.procurementId)
    : procurementsStore.find(p => p.initiativeId === input.initiativeId);

  const existingKeys = new Set((proc?.requirements || []).map(r => (r.key || "").toLowerCase()).filter(Boolean));
  const existingTitles = new Set((proc?.requirements || []).map(r => normalizeTextKey(r.title)));

  const seenInBatch = new Set<string>();
  const duplicateWarnings: Array<{ title: string; reason: string }> = [];
  const versionNotice = proc ? computeProcurementVersionNotice(proc) : null;
  const guard = proc ? evaluateProcurementConflictGuard(proc) : null;

  const proposalItems: Parameters<typeof submitStructuralProposalsBatch>[0]["items"] = [];

  for (const raw of input.items) {
    const normTitle = normalizeTextKey(raw.title);
    const keyLower = (raw.reqKey || "").toLowerCase().trim();
    const itemDupes: string[] = [];

    if (keyLower && existingKeys.has(keyLower)) {
      itemDupes.push(`Kravnyckel '${raw.reqKey}' finns redan i upphandlingens kravurval`);
    }
    if (normTitle && existingTitles.has(normTitle)) {
      itemDupes.push(`Liknande titel finns redan i upphandlingens kravurval`);
    }
    if (seenInBatch.has(keyLower || normTitle)) {
      itemDupes.push(`Dubblett inom samma föreslagna batch`);
    }
    seenInBatch.add(keyLower || normTitle);

    for (const d of itemDupes) {
      duplicateWarnings.push({ title: raw.title, reason: d });
    }

    proposalItems.push({
      proposalKind: "Krav",
      confidence: 88,
      rationale: raw.rationale || `Föreslaget krav för ${proc?.title || input.initiativeId}`,
      sourceRef: raw.reqKey ? `kravbibliotek://${raw.reqKey}` : "kravurval-skill",
      requirementPayload: {
        initiativeId: input.initiativeId,
        procurementId: proc?.id,
        reqKey: raw.reqKey,
        title: raw.title,
        area: raw.area || "Funktionellt",
        sheet: raw.sheet || "2 Funktionella krav",
        requirementText: raw.requirementText,
        typ: raw.requirementType ?? raw.typ ?? "Skall",
        typMotivering: raw.typeOverrideRationale ?? raw.typMotivering,
        isDriver: raw.isDriver,
        acceptanceCriterion: raw.acceptanceCriterion,
        duplicateWarnings: itemDupes,
        versionAdvice: versionNotice?.summaryText,
        conflictImpactNote:
          raw.conflictImpactNote ||
          (guard?.conflictDeclared
            ? "Jäv deklarerat i initiativet: verifiera att kravet är teknikneutralt mellan interna och externa alternativ."
            : undefined)
      }
    });
  }

  const batchResult = submitStructuralProposalsBatch({
    batchTitle: `Kravförslag: ${proc?.title || input.initiativeId}`,
    agentSource: input.agentSource || "Kravurval Agent",
    dryRun,
    items: proposalItems
  });

  return {
    dryRun,
    procurementId: proc?.id,
    duplicateWarnings,
    versionAdvice: versionNotice?.summaryText || "Upphandlingen använder senaste kravbiblioteksversion.",
    conflictGuardActive: Boolean(guard?.conflictDeclared),
    batch: batchResult
  };
}

export function proposeProcurementReviewsForRoleChanges(
  initiativeId: string,
  options?: { procurementId?: string; dryRun?: boolean }
) {
  const dryRun = options?.dryRun !== false;
  const init = getInitiativeById(initiativeId);
  const proc = options?.procurementId
    ? procurementsStore.find(p => p.id === options.procurementId)
    : procurementsStore.find(p => p.initiativeId === initiativeId);

  const alreadyReviewed = new Set((proc?.reviewedObjects || []).map(r => r.objectId));
  const items: Parameters<typeof submitStructuralProposalsBatch>[0]["items"] = [];

  for (const imp of init.impacts) {
    if (!["Applikation", "Service", "Komponent"].includes(imp.objectType)) continue;
    if (alreadyReviewed.has(imp.objectId)) continue;

    const isRoleChange =
      imp.changeType === "Införs" ||
      imp.changeType === "Tar över" ||
      (imp.changeType === "Förändras" && (imp.changeCategories || []).includes("Masterskap"));

    if (isRoleChange) {
      const reason = `P24 Rollbyte: '${imp.objectName}' har påverkan '${imp.changeType}'${
        imp.changeCategories?.length ? ` (${imp.changeCategories.join(", ")})` : ""
      } i ${init.name}`;
      items.push({
        proposalKind: "Provning",
        confidence: 95,
        rationale: `${reason} — befintligt objekt ska prövas mot samma kravurval som externa kandidater.`,
        sourceRef: `p24://${initiativeId}/${imp.objectId}`,
        reviewPayload: {
          initiativeId,
          procurementId: proc?.id,
          objectId: imp.objectId,
          objectName: imp.objectName,
          objectType: imp.objectType,
          triggerReason: reason
        }
      });
    }
  }

  return submitStructuralProposalsBatch({
    batchTitle: `P24 Prövningsförslag vid rollbyte (${init.name})`,
    agentSource: "P24 Rollbytesvakt",
    dryRun,
    items
  });
}

export function proposeMarketCandidate(input: {
  procurementId: string;
  optionName: string;
  vendorName: string;
  legalName?: string;
  vendorDomain?: string;
  domain?: string;
  parentVendorId?: string;
  infraOwnerId?: string;
  productName?: string;
  deliveryForm?: DeliveryForm;
  dryRun?: boolean;
  assessments?: NonNullable<StructuralProposalRecord["sonderingPayload"]>["assessments"];
}) {
  const dryRun = input.dryRun !== false;
  const cleanDomain = normalizeVendorDomain(input.vendorDomain ?? input.domain ?? "");
  if (!cleanDomain) {
    throw new Error("Normaliserad leverantörsdomän (t.ex. 'brevo.com') krävs för att undvika namnkrockar.");
  }

  if (input.assessments && input.assessments.length > 0) {
    return submitStructuralProposalsBatch({
      batchTitle: `Marknadssondering: ${input.optionName} (${cleanDomain})`,
      agentSource: "Marknadssonderingsagent",
      dryRun,
      items: [
        {
          proposalKind: "Sondering",
          confidence: 84,
          rationale: `Sonderingsförslag för '${input.optionName}' (${input.legalName || input.vendorName}, domän: ${cleanDomain}) inkl. ${input.assessments.length} beläggsbedömningar.`,
          sourceRef: `https://${cleanDomain}`,
          sonderingPayload: {
            procurementId: input.procurementId,
            optionName: input.optionName,
            vendorName: input.vendorName,
            legalName: input.legalName,
            vendorDomain: cleanDomain,
            domain: cleanDomain,
            parentVendorId: input.parentVendorId,
            infraOwnerId: input.infraOwnerId,
            assessments: input.assessments
          }
        }
      ]
    });
  }

  const vendorId = `vendor-cand-${cleanDomain.replace(/[^a-z0-9]/g, "").slice(0, 10)}`;
  const productId = `prod-cand-${cleanDomain.replace(/[^a-z0-9]/g, "").slice(0, 10)}`;

  return submitStructuralProposalsBatch({
    batchTitle: `Kandidatförslag: ${input.optionName} (${cleanDomain})`,
    agentSource: "Upphandlingsagent",
    dryRun,
    items: [
      {
        proposalKind: "Kandidat",
        confidence: 86,
        rationale: `Ny utredningskandidat '${input.productName || input.optionName}' från ${input.legalName || input.vendorName} (${cleanDomain}). Isolerad från driftintegrationer tills beslut fattas.`,
        sourceRef: `https://${cleanDomain}`,
        candidatePayload: {
          procurementId: input.procurementId,
          optionName: input.optionName,
          vendorNode: {
            id: vendorId,
            type: "Leverantor",
            name: input.vendorName,
            legalName: input.legalName || input.vendorName,
            vendorDomain: cleanDomain,
            parentVendorId: input.parentVendorId,
            infraOwnerId: input.infraOwnerId,
            isCandidate: true,
            organisationType: "Leverantor",
            description: `Kandidatleverantör (${cleanDomain}) [Kandidat under utredning].`
          },
          productNode: {
            id: productId,
            type: "Produkt",
            name: input.productName || input.optionName,
            vendorId,
            isCandidate: true,
            productCategory: "SaaS_Application",
            description: `Kandidatprodukt i utredning (${cleanDomain}) [Kandidat].`
          }
        }
      }
    ]
  });
}

// Register automatic P24 trigger when an impact row changes role on an initiative!
registerInitiativeImpactHook((initiativeId: string, row: InitiativeImpactRow) => {
  if (!["Applikation", "Service", "Komponent"].includes(row.objectType)) return;
  const isRoleChange =
    row.changeType === "Införs" ||
    row.changeType === "Tar över" ||
    (row.changeType === "Förändras" && (row.changeCategories || []).includes("Masterskap"));
  if (!isRoleChange) return;

  const proc = procurementsStore.find(p => p.initiativeId === initiativeId);
  if (proc && proc.reviewedObjects.some(r => r.objectId === row.objectId)) return;

  submitStructuralProposalsBatch({
    batchTitle: `P24 Automatisk prövning vid rollbyte (${row.objectName})`,
    agentSource: "P24 Rollbytesvakt",
    dryRun: false,
    items: [
      {
        proposalKind: "Provning",
        confidence: 95,
        rationale: `Automatiskt köad prövning (P24): '${row.objectName}' fick påverkan '${row.changeType}' och behöver prövas mot kravurvalet.`,
        sourceRef: `p24://${initiativeId}/${row.objectId}`,
        reviewPayload: {
          initiativeId,
          procurementId: proc?.id,
          objectId: row.objectId,
          objectName: row.objectName,
          objectType: row.objectType,
          triggerReason: `P24 Rollbyte (${row.changeType})`
        }
      }
    ]
  });
});

// Register hook to apply accepted Krav / Provning / Kandidat / Sondering proposals
registerDomainProposalApplyHook(async (proposal: StructuralProposalRecord, store: GraphStoreAdapter) => {
  if (proposal.proposalKind === "Krav" && proposal.requirementPayload) {
    const rp = proposal.requirementPayload;
    const proc = rp.procurementId
      ? procurementsStore.find(p => p.id === rp.procurementId)
      : procurementsStore.find(p => p.initiativeId === rp.initiativeId);
    if (proc) {
      upsertProcurementRequirement(proc.id, {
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
    }
  } else if (proposal.proposalKind === "Provning" && proposal.reviewPayload) {
    const rv = proposal.reviewPayload;
    const proc = rv.procurementId
      ? procurementsStore.find(p => p.id === rv.procurementId)
      : procurementsStore.find(p => p.initiativeId === rv.initiativeId);
    if (proc && !proc.reviewedObjects.some(o => o.objectId === rv.objectId)) {
      proc.reviewedObjects.push({
        objectId: rv.objectId,
        objectName: rv.objectName,
        objectType: rv.objectType,
        triggerReason: rv.triggerReason,
        addedAt: new Date().toISOString()
      });
      if (!proc.valDecision.options.some(o => o.targetObjectId === rv.objectId)) {
        proc.valDecision.options.push({
          id: `opt-rev-${rv.objectId}`,
          name: `Befintligt objekt: ${rv.objectName}`,
          deliveryForm: "Egen drift",
          targetObjectId: rv.objectId
        });
      }
    }
  } else if (proposal.proposalKind === "Kandidat" && proposal.candidatePayload) {
    const cp = proposal.candidatePayload;
    if (cp.vendorNode) await store.upsertNode(cp.vendorNode);
    if (cp.productNode) {
      await store.upsertNode(cp.productNode);
      if (cp.vendorNode) {
        await store.upsertEdge({
          id: `edge-${cp.productNode.id}-sup-${cp.vendorNode.id}`,
          sourceId: cp.productNode.id,
          targetId: cp.vendorNode.id,
          type: "SUPPLIED_BY"
        });
      }
    }
    const proc = cp.procurementId ? procurementsStore.find(p => p.id === cp.procurementId) : undefined;
    if (proc) {
      proc.valDecision.options.push({
        id: `opt-cand-${crypto.randomUUID().split("-")[0]}`,
        name: cp.optionName || cp.productNode?.name || cp.vendorNode?.name || "Ny kandidat",
        deliveryForm: "SaaS",
        targetObjectId: cp.productNode?.id || cp.vendorNode?.id,
        vendorId: cp.vendorNode?.id
      });
    }
  } else if (proposal.proposalKind === "Sondering" && proposal.sonderingPayload) {
    const sp = proposal.sonderingPayload;
    const cleanDom = normalizeVendorDomain(sp.domain);
    const { nodes } = await store.getGraph();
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
      await store.upsertNode(vendor);
    }
    const prodId = `prod-sond-${cleanDom.replace(/[^a-z0-9]/g, "").slice(0, 10)}`;
    await store.upsertNode({
      id: prodId,
      type: "Produkt",
      name: sp.optionName,
      vendorId: vendor.id,
      isCandidate: true,
      productCategory: "SaaS_Application",
      description: `Sonderad marknadskandidat (${cleanDom}) [Kandidat].`
    });

    const proc = procurementsStore.find(p => p.id === sp.procurementId);
    if (proc) {
      const optId = `opt-sond-${crypto.randomUUID().split("-")[0]}`;
      proc.valDecision.options.push({
        id: optId,
        name: sp.optionName,
        deliveryForm: "SaaS",
        targetObjectId: prodId,
        vendorId: vendor.id
      });
      if (sonderingAssessmentHook) {
        sonderingAssessmentHook(proc.id, proc.valDecision.id, optId, sp.assessments);
      }
    }
  }
  void persistDomainSlice("procurements", procurementsStore);
});

registerDomainSliceHydrator("procurements", payload => {
  if (Array.isArray(payload)) {
    procurementsStore = payload as ProcurementRecord[];
  }
});
