import crypto from "crypto";
import { EANode } from "../types/coreTypes";
import { HttpDomainError, SqlDatabase, bindTransactionAsDatabase } from "../db/database";
import { createGraphRepo } from "../db/repos/graphRepo";
import { createTransformationRepo } from "../db/repos/transformationRepo";
import {
  createDefaultInitiatives,
  InitiativeImpactRow,
  InitiativeRecord
} from "./initiativesEngine";
import {
  compareRequirementVersions,
  createDefaultRequirementLibraryVersions,
  CustomRequirementRecord,
  DeliveryForm,
  getRequirementsForVersion,
  listRequirementLibraryVersions,
  RequirementLibraryVersion
} from "./requirementsEngine";
import {
  buildStructuralProposalsBatch,
  StructuralProposalRecord,
  submitStructuralProposalsBatchInDb
} from "./proposalsEngine";

import type {
  DecisionOptionRecord,
  KravurvalState,
  ProcurementAuditEvent,
  ProcurementDecisionGate,
  ProcurementRecord,
  ProcurementReqType,
  ProcurementRequirementItem,
  ProcurementSheetName,
  ReviewedInternalObject
} from "../../../shared";

export type {
  DecisionOptionRecord,
  KravurvalState,
  ProcurementAuditEvent,
  ProcurementDecisionGate,
  ProcurementRecord,
  ProcurementReqType,
  ProcurementRequirementItem,
  ProcurementSheetName,
  ReviewedInternalObject
};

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

const DEFAULT_PROCUREMENTS: readonly ProcurementRecord[] = [
  {
    id: "proc-billing-1",
    initiativeId: "init-slag-1",
    title: "Upphandling & Prövning: Modern Reskontra & Betalningsmotor",
    type: "Hybrid utvärdering",
    description:
      "Jämför befintlig Mainframe-reskontra (nuläge/referenslinje), intern målapplikation CloudPay Target Ledger (prövas vid rollbyte P24) samt två SaaS-kandidater (Stripe & MuleSoft/Salesforce).",
    createdAt: "2026-12-01T09:00:00.000Z",
    createdBy: "Kim Exempel",
    libraryVersionNumber: 1, // Avsiktligt v1 medan biblioteket har v2 -> visar Versionsnotis (Följ med / Stanna kvar)!
    kravurvalState: "Fryst",
    frozenAt: "2026-12-10T10:30:00.000Z",
    frozenBy: "Kim Exempel",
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
      decidedBy: "Alex Exempel",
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
        actor: "Kim Exempel",
        source: "APM Lens UI"
      },
      {
        timestamp: "2026-12-10T10:30:00.000Z",
        event: "Kravurval fryst (5 krav, 1 typändring motiverad)",
        actor: "Kim Exempel",
        source: "APM Lens UI"
      }
    ]
  }
];

export function createDefaultProcurements(): ProcurementRecord[] {
  return structuredClone(DEFAULT_PROCUREMENTS) as ProcurementRecord[];
}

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
  while (current?.type === "Leverantor" && current.parentVendorId && !visited.has(current.id)) {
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
    const vendorIds = new Set<string>();
    if (opt.vendorId && vendorMap.has(opt.vendorId)) {
      vendorIds.add(opt.vendorId);
    }
    if (opt.targetObjectId && productMap.has(opt.targetObjectId)) {
      const pVendorId = productMap.get(opt.targetObjectId)?.vendorId;
      if (pVendorId && vendorMap.has(pVendorId)) vendorIds.add(pVendorId);
    }
    for (const link of opt.objectLinks ?? []) {
      if (vendorMap.has(link.objectId)) {
        vendorIds.add(link.objectId);
      }
      const linkedProduct = productMap.get(link.objectId);
      if (linkedProduct?.vendorId && vendorMap.has(linkedProduct.vendorId)) {
        vendorIds.add(linkedProduct.vendorId);
      }
    }

    for (const vId of vendorIds) {
      const vendor = vendorMap.get(vId);
      if (!vendor) continue;

      // 1. Corporate group chain
      const corpRoot = getCorporateRootVendor(vendor.id, vendorMap);
      if (corpRoot) {
        const group = byCorpRoot.get(corpRoot.id) ?? { rootName: corpRoot.name, opts: [] };
        if (!group.opts.some(existing => existing.id === opt.id)) {
          group.opts.push(opt);
        }
        byCorpRoot.set(corpRoot.id, group);
      }

      // 2. Underlying cloud / infrastructure owner
      const infraId =
        vendor.infraOwnerId || (vendor.id === "vendor-5" || vendor.id === "vendor-1" ? vendor.id : undefined);
      if (infraId && vendorMap.has(infraId)) {
        const infraVendor = vendorMap.get(infraId)!;
        const group = byInfra.get(infraVendor.id) ?? { infraName: infraVendor.name, opts: [] };
        if (!group.opts.some(existing => existing.id === opt.id)) {
          group.opts.push(opt);
        }
        byInfra.set(infraVendor.id, group);
      }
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

export function evaluateProcurementConflictGuard(
  proc: ProcurementRecord,
  initiatives: readonly InitiativeRecord[] = createDefaultInitiatives()
): ConflictGuardStatus {
  const init = initiatives.find(i => i.id === proc.initiativeId);
  const conflictedActors = init
    ? (init.roles || [])
        .filter(r => r.conflictDeclared)
        .map(r => `${r.personName} (${r.role})`)
    : [];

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

export function computeProcurementVersionNotice(
  proc: ProcurementRecord,
  versions?: readonly RequirementLibraryVersion[]
) {
  const libMeta = listRequirementLibraryVersions(versions);
  const latestVer = libMeta.versions.reduce((max, v) => Math.max(max, v.versionNumber), 1);
  if (proc.libraryVersionNumber >= latestVer) return null;

  const diff = compareRequirementVersions(proc.libraryVersionNumber, latestVer, versions);
  const selectedKeys = new Set(proc.requirements.map(r => r.key).filter(Boolean));
  const changedInSelection = diff.modified.filter((m: { id: string }) => selectedKeys.has(m.id)).length;
  const removedInSelection = diff.removed.filter((r: { id: string }) => selectedKeys.has(r.id)).length;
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

export function listProcurements(
  initiativeId?: string,
  nodes: EANode[] = [],
  procurements: readonly ProcurementRecord[] = DEFAULT_PROCUREMENTS,
  initiatives: readonly InitiativeRecord[] = createDefaultInitiatives(),
  versions?: readonly RequirementLibraryVersion[]
) {
  const list = initiativeId
    ? procurements.filter(p => p.initiativeId === initiativeId)
    : procurements;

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
    conflictGuard: evaluateProcurementConflictGuard(p, initiatives),
    versionNotice: computeProcurementVersionNotice(p, versions),
    concentrationWarnings: nodes.length > 0 ? evaluateVendorConcentrationWarnings(p.valDecision.options, nodes) : []
  }));
}

export function getProcurementDetail(
  id: string,
  nodes: EANode[] = [],
  procurements: readonly ProcurementRecord[] = DEFAULT_PROCUREMENTS,
  initiatives: readonly InitiativeRecord[] = createDefaultInitiatives(),
  versions?: readonly RequirementLibraryVersion[]
) {
  const proc = procurements.find(p => p.id === id);
  if (!proc) throw new Error(`Upphandling '${id}' hittades inte.`);

  const init = initiatives.find(i => i.id === proc.initiativeId);
  const initiativeName = init ? init.name : proc.initiativeId;
  const availableImpacts = init ? init.impacts : [];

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
    procurement: proc,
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
    versionNotice: computeProcurementVersionNotice(proc, versions),
    conflictGuard: evaluateProcurementConflictGuard(proc, initiatives),
    concentrationWarnings: evaluateVendorConcentrationWarnings(proc.valDecision.options, nodes)
  };
}

function sheetForArea(area: string): ProcurementSheetName {
  const lower = area.toLowerCase();
  if (lower.includes("säkerhet") || lower.includes("gdpr") || lower.includes("identitet") || lower.includes("nis2")) {
    return "1 Baskrav";
  }
  if (lower.includes("drift") || lower.includes("saas") || lower.includes("resiliens") || lower.includes("integration")) {
    return "3 Leverans- & SaaS-krav";
  }
  return "2 Funktionella krav";
}

function assembleInitialProcurementRequirements(
  initiative: InitiativeRecord | undefined,
  latestVersion: RequirementLibraryVersion,
  customRequirements: readonly CustomRequirementRecord[],
  type: ProcurementRecord["type"]
): ProcurementRequirementItem[] {
  const deliveryFilter: DeliveryForm | undefined =
    type === "Intern prövning" ? "Egen drift" : type === "SaaS-upphandling" ? "SaaS" : undefined;

  const selectedIds = new Set(initiative?.selectedLibraryReqIds ?? []);
  const libReqs = latestVersion.requirements.filter((r) => {
    const forms = r.deliveryForms ?? r.leveransformer ?? [];
    if (deliveryFilter && forms.length > 0 && !forms.includes(deliveryFilter)) return false;
    return selectedIds.size === 0 || selectedIds.has(r.id) || r.mustOrShould === "Redogör";
  });
  const effectiveLib = libReqs.length > 0 ? libReqs : latestVersion.requirements.slice(0, 5);

  const items: ProcurementRequirementItem[] = effectiveLib.map((r) => ({
    id: `preq-${r.id.toLowerCase()}`,
    source: "Bibliotek",
    key: r.id,
    title: r.title,
    sheet: sheetForArea(r.area),
    area: r.area,
    requirementText: r.requirementText,
    catalogType: r.mustOrShould,
    requirementType: r.mustOrShould,
    typeChanged: false,
    catalogTyp: r.mustOrShould,
    typ: r.mustOrShould,
    typChanged: false,
    ...(r.weight !== undefined ? { weight: r.weight } : {}),
    ...(r.planDependency ? { planDependency: r.planDependency } : {}),
    isDriver: false
  }));

  for (const c of customRequirements) {
    if (c.status === "Retired") continue;
    if (c.initiativeId && initiative && c.initiativeId !== initiative.id) continue;
    items.push({
      id: `preq-${c.id.toLowerCase()}`,
      source: "Manuell",
      key: c.id,
      title: c.title,
      sheet: sheetForArea(c.area),
      area: c.area,
      requirementText: c.requirementText,
      catalogType: c.mustOrShould,
      requirementType: c.mustOrShould,
      typeChanged: false,
      catalogTyp: c.mustOrShould,
      typ: c.mustOrShould,
      typChanged: false,
      ...(c.weight !== undefined ? { weight: c.weight } : {}),
      ...(c.planDependency ? { planDependency: c.planDependency } : {}),
      isDriver: false
    });
  }

  return items;
}

export function createOrUpdateProcurement(
  input: {
    id?: string;
    initiativeId: string;
    title: string;
    type?: ProcurementRecord["type"];
    description?: string;
    actor?: string;
    reviewedObjects?: Array<{
      objectId: string;
      objectName?: string;
      objectType?: string;
      triggerReason?: string;
      addedAt?: string;
    }>;
  },
  existingProc?: ProcurementRecord,
  versions?: readonly RequirementLibraryVersion[],
  options?: {
    customRequirements?: readonly CustomRequirementRecord[];
    initiative?: InitiativeRecord;
    nodes?: readonly EANode[];
  }
): ProcurementRecord {
  const nodeMap = new Map((options?.nodes ?? []).map((n) => [n.id, n]));
  const now = new Date().toISOString();
  const normalizedReviewed = (input.reviewedObjects ?? []).map((rev) => {
    const gNode = nodeMap.get(rev.objectId);
    if (nodeMap.size > 0 && !gNode) {
      throw new HttpDomainError(400, `Prövningsobjekt '${rev.objectId}' hittades inte i arkitekturgrafen.`);
    }
    return {
      objectId: rev.objectId,
      objectName: gNode?.name || rev.objectName || rev.objectId,
      objectType: gNode?.type || rev.objectType || "Applikation",
      triggerReason: rev.triggerReason || "Manuellt tillagd i prövning (P24)",
      addedAt: rev.addedAt || now
    };
  });

  if (existingProc) {
    const mergedReviewed = [...existingProc.reviewedObjects];
    for (const rev of normalizedReviewed) {
      if (!mergedReviewed.some((r) => r.objectId === rev.objectId)) {
        mergedReviewed.push(rev);
      }
    }
    return {
      ...structuredClone(existingProc),
      title: input.title || existingProc.title,
      type: input.type || existingProc.type,
      description: input.description ?? existingProc.description,
      reviewedObjects: mergedReviewed
    };
  }

  const activeVersions =
    versions && versions.length > 0 ? versions : createDefaultRequirementLibraryVersions();
  const latestVersion = activeVersions[activeVersions.length - 1];
  const procType = input.type || "Hybrid utvärdering";
  const actor = input.actor || "Arkitekt";
  const id = input.id?.trim() || `proc-${crypto.randomUUID().split("-")[0]}`;
  const initialRequirements = assembleInitialProcurementRequirements(
    options?.initiative,
    latestVersion,
    options?.customRequirements ?? [],
    procType
  );

  return {
    id,
    initiativeId: input.initiativeId,
    title: input.title,
    type: procType,
    description: input.description || "",
    createdAt: now,
    createdBy: actor,
    libraryVersionNumber: latestVersion.versionNumber,
    kravurvalState: "Utkast",
    selectedImpactIds: [],
    selectedCapabilityIds: [],
    requirements: initialRequirements,
    reviewedObjects: normalizedReviewed,
    goNoGoDecision: {
      id: `dec-gng-${id}`,
      gateKind: "GoNoGo",
      title: `Beslut 1 (Go/No-Go): ${input.title}`,
      status: "Utredning",
      options: [
        { id: `gng-go-${id}`, name: "Go — Genomför prövning", deliveryForm: "SaaS", isRecommended: true },
        { id: `gng-nogo-${id}`, name: "No-Go — Avstå", deliveryForm: "On-prem" }
      ]
    },
    valDecision: {
      id: `dec-val-${id}`,
      gateKind: "Val",
      title: `Beslut 2 (Val): ${input.title}`,
      status: "Utredning",
      options: []
    },
    events: [{ timestamp: now, event: "Upphandling skapad", actor, source: "API/UI" }]
  };
}

export async function upsertProcurementInDb(
  sqlDb: SqlDatabase,
  input: {
    id?: string;
    initiativeId: string;
    title: string;
    type?: ProcurementRecord["type"];
    description?: string;
    actor?: string;
    reviewedObjects?: Array<{
      objectId: string;
      objectName?: string;
      objectType?: string;
      triggerReason?: string;
    }>;
  }
): Promise<ProcurementRecord> {
  const repo = createTransformationRepo(sqlDb);
  const graphRepo = createGraphRepo(sqlDb);
  const [existing, versions, customReqs, initEntry, graph] = await Promise.all([
    input.id ? repo.getProcurementById(input.id) : Promise.resolve(null),
    repo.listRequirementLibraryVersions(),
    repo.listCustomRequirements(),
    repo.getInitiativeById(input.initiativeId),
    graphRepo.getGraph()
  ]);
  const next = createOrUpdateProcurement(
    input,
    existing?.record,
    versions.length > 0 ? versions : undefined,
    {
      customRequirements: customReqs,
      initiative: initEntry?.record,
      nodes: graph.nodes
    }
  );
  const saved = await repo.upsertProcurement(
    next,
    existing ? { expectedRevision: existing.revision } : undefined
  );
  return saved.record;
}

export async function addReviewedObjectToProcurementInDb(
  sqlDb: SqlDatabase,
  procurementId: string,
  input: { objectId: string; triggerReason?: string; actor?: string }
): Promise<ProcurementRecord> {
  return sqlDb.withTransaction(async (tx) => {
    const txDb = bindTransactionAsDatabase(tx, sqlDb.dialect);
    const repo = createTransformationRepo(txDb);
    const graphRepo = createGraphRepo(txDb);
    const [existing, graph] = await Promise.all([
      repo.getProcurementById(procurementId),
      graphRepo.getGraph()
    ]);
    if (!existing) throw new HttpDomainError(404, `Upphandling '${procurementId}' hittades inte.`);
    const node = graph.nodes.find((n) => n.id === input.objectId);
    if (!node) {
      throw new HttpDomainError(400, `Objekt '${input.objectId}' hittades inte i arkitekturgrafen.`);
    }
    const nextProc = structuredClone(existing.record);
    if (!nextProc.reviewedObjects.some((r) => r.objectId === node.id)) {
      nextProc.reviewedObjects.push({
        objectId: node.id,
        objectName: node.name,
        objectType: node.type,
        triggerReason: input.triggerReason || "Manuellt tillagd för prövning",
        addedAt: new Date().toISOString()
      });
    }
    if (
      nextProc.type !== "Intern prövning" &&
      !nextProc.valDecision.options.some((o) => o.targetObjectId === node.id)
    ) {
      nextProc.valDecision.options.push({
        id: `opt-rev-${node.id}`,
        name: `Befintligt objekt: ${node.name}`,
        deliveryForm: "Egen drift",
        targetObjectId: node.id
      });
    }
    const saved = await repo.upsertProcurement(nextProc, { expectedRevision: existing.revision });
    return saved.record;
  });
}

export interface UpsertProcurementRequirementInput {
  id?: string;
  source?: "Bibliotek" | "Härledd" | "Manuell";
  key?: string;
  title: string;
  sheet?: ProcurementSheetName;
  area?: string;
  requirementText: string;
  catalogType?: ProcurementReqType;
  catalogTyp?: ProcurementReqType;
  requirementType?: ProcurementReqType;
  typ?: ProcurementReqType;
  typeOverrideRationale?: string;
  typMotivering?: string;
  weight?: 1 | 2 | 3 | 4 | 5;
  planDependency?: "Included" | "AddOn" | "Unknown";
  isDriver?: boolean;
  acceptanceCriterion?: string;
  actor?: string;
}

export function applyUpsertProcurementRequirement(
  proc: ProcurementRecord,
  input: UpsertProcurementRequirementInput
): { procurement: ProcurementRecord; item: ProcurementRequirementItem } {
  const nextProc = structuredClone(proc);
  const existing = input.id
    ? nextProc.requirements.find(r => r.id === input.id)
    : input.key
    ? nextProc.requirements.find(r => r.key === input.key)
    : undefined;

  const resolvedTyp = input.requirementType ?? input.typ ?? existing?.typ ?? "Skall";
  const effectiveCatalogTyp = input.catalogType ?? input.catalogTyp ?? existing?.catalogTyp;
  const resolvedRationale = input.typeOverrideRationale ?? input.typMotivering;
  const typChanged = Boolean(effectiveCatalogTyp && effectiveCatalogTyp !== resolvedTyp);

  // Regel A14: Överstyrning av katalogtyp kräver obligatorisk typeOverrideRationale / typMotivering
  if (typChanged && (!resolvedRationale || !resolvedRationale.trim())) {
    const err = new Error(
      `Motivering krävs (A14) när kravtypen ändras från katalogens '${effectiveCatalogTyp}' till '${resolvedTyp}'.`
    ) as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }

  // Regel P11: Drivkraft kräver acceptanskriterium
  if (input.isDriver && (!input.acceptanceCriterion || !input.acceptanceCriterion.trim())) {
    const err = new Error(
      "Acceptanskriterium krävs när ett krav markeras som Drivkraft (🎯)."
    ) as Error & { statusCode?: number };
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
    ...(input.weight !== undefined
      ? { weight: input.weight }
      : existing?.weight !== undefined
      ? { weight: existing.weight }
      : {}),
    ...(input.planDependency !== undefined
      ? { planDependency: input.planDependency }
      : existing?.planDependency
      ? { planDependency: existing.planDependency }
      : {}),
    isDriver: Boolean(input.isDriver ?? existing?.isDriver),
    acceptanceCriterion: input.acceptanceCriterion?.trim() ?? existing?.acceptanceCriterion
  };

  if (existing) {
    Object.assign(existing, item);
  } else {
    nextProc.requirements.push(item);
  }
  return { procurement: nextProc, item };
}

export async function upsertProcurementRequirementInDb(
  sqlDb: SqlDatabase,
  procurementId: string,
  input: UpsertProcurementRequirementInput
): Promise<ProcurementRequirementItem> {
  return sqlDb.withTransaction(async tx => {
    const repo = createTransformationRepo(bindTransactionAsDatabase(tx, sqlDb.dialect));
    const existing = await repo.getProcurementById(procurementId);
    if (!existing) throw new Error(`Upphandling '${procurementId}' hittades inte.`);
    const { procurement, item } = applyUpsertProcurementRequirement(existing.record, input);
    await repo.upsertProcurement(procurement, { expectedRevision: existing.revision });
    return item;
  });
}

export function applyKravurvalTransition(
  proc: ProcurementRecord,
  action: "freeze" | "review_approve" | "reopen",
  actorPersonId: string,
  actorName: string,
  comment?: string,
  initiatives: readonly InitiativeRecord[] = createDefaultInitiatives()
): ProcurementRecord {
  const nextProc = structuredClone(proc);
  const now = new Date().toISOString();

  if (action === "freeze") {
    nextProc.kravurvalState = "Fryst";
    nextProc.frozenAt = now;
    nextProc.frozenBy = actorName;
    nextProc.events.push({ timestamp: now, event: "Kravurval fryst", actor: actorName, source: "UI/API", comment });
    return nextProc;
  }

  if (action === "reopen") {
    nextProc.kravurvalState = "Utkast";
    nextProc.reviewedAt = undefined;
    nextProc.reviewedBy = undefined;
    nextProc.events.push({
      timestamp: now,
      event: "Kravurval återöppnat till Utkast",
      actor: actorName,
      source: "UI/API",
      comment
    });
    return nextProc;
  }

  // review_approve -> Oberoende granskning (P23: kontrollera att granskaren inte själv deklarerat jäv!)
  const init = initiatives.find(i => i.id === nextProc.initiativeId);
  if (init) {
    const reviewerConflict = (init.roles || []).find(
      r =>
        r.conflictDeclared &&
        (r.personId === actorPersonId || r.personName.toLowerCase() === actorName.toLowerCase())
    );
    if (reviewerConflict) {
      const err = new Error(
        `Jävsspärr (P23): ${actorName} har deklarerat jäv i initiativet och kan inte godkänna kravurvalet som oberoende granskare.`
      ) as Error & { statusCode?: number };
      err.statusCode = 409;
      throw err;
    }
  }

  nextProc.kravurvalState = "Granskat";
  nextProc.reviewedAt = now;
  nextProc.reviewedBy = actorName;
  nextProc.events.push({
    timestamp: now,
    event: "Kravurval granskat och godkänt av oberoende part (P23 hävd)",
    actor: actorName,
    source: "UI/API",
    comment
  });
  return nextProc;
}

export async function transitionKravurvalStateInDb(
  sqlDb: SqlDatabase,
  procurementId: string,
  action: "freeze" | "review_approve" | "reopen",
  actorPersonId: string,
  actorName: string,
  comment?: string
): Promise<ProcurementRecord> {
  return sqlDb.withTransaction(async tx => {
    const repo = createTransformationRepo(bindTransactionAsDatabase(tx, sqlDb.dialect));
    const existing = await repo.getProcurementById(procurementId);
    if (!existing) throw new Error(`Upphandling '${procurementId}' hittades inte.`);
    const initiatives = (await repo.listInitiatives()).map(i => i.record);
    const updated = applyKravurvalTransition(
      existing.record,
      action,
      actorPersonId,
      actorName,
      comment,
      initiatives
    );
    const saved = await repo.upsertProcurement(updated, { expectedRevision: existing.revision });
    return saved.record;
  });
}

export function applyProcurementVersionChoice(
  proc: ProcurementRecord,
  choice: "follow" | "stay",
  rationale: string,
  actor: string,
  versions?: readonly RequirementLibraryVersion[],
  customRequirements?: readonly CustomRequirementRecord[],
  targetVersionNumber?: number
): ProcurementRecord {
  const nextProc = structuredClone(proc);
  const libMeta = listRequirementLibraryVersions(versions, customRequirements);
  const latestVer =
    targetVersionNumber ?? libMeta.versions.reduce((max, v) => Math.max(max, v.versionNumber), 1);
  const now = new Date().toISOString();

  if (choice === "stay") {
    if (!rationale || !rationale.trim()) {
      const err = new Error("Motivering krävs vid val att 'Stanna kvar'.") as Error & {
        statusCode?: number;
      };
      err.statusCode = 400;
      throw err;
    }
    nextProc.stayedAtVersionBefore = latestVer;
    nextProc.versionDecisionRationale = rationale.trim();
    nextProc.events.push({
      timestamp: now,
      event: `Valde att stanna kvar på kravbibliotek v${nextProc.libraryVersionNumber}`,
      actor,
      source: "Versionsval",
      comment: rationale.trim()
    });
  } else {
    const targetReqs = getRequirementsForVersion(
      { versionNumber: latestVer },
      versions,
      customRequirements
    ).requirements;
    const byKey = new Map(targetReqs.map(r => [r.id, r]));
    const byPreviousKey = new Map(
      targetReqs.filter(r => Boolean(r.previousReqId)).map(r => [r.previousReqId!, r])
    );

    for (const req of nextProc.requirements) {
      if (!req.key) continue;
      const libR = byKey.get(req.key) ?? byPreviousKey.get(req.key);
      if (libR) {
        req.key = libR.id;
        req.title = libR.title;
        req.requirementText = libR.requirementText;
        req.catalogTyp = libR.mustOrShould;
        req.catalogType = libR.mustOrShould;
        if (!req.typChanged) {
          req.typ = libR.mustOrShould;
          req.requirementType = libR.mustOrShould;
        }
        if (libR.weight !== undefined) req.weight = libR.weight;
        if (libR.planDependency) req.planDependency = libR.planDependency;
      }
    }
    nextProc.libraryVersionNumber = latestVer;
    nextProc.stayedAtVersionBefore = undefined;
    nextProc.versionDecisionRationale = rationale?.trim() || "Uppgraderad till senaste kravkatalog";
    nextProc.events.push({
      timestamp: now,
      event: `Uppgraderade kravurval till kravbibliotek v${latestVer} (Följ med)`,
      actor,
      source: "Versionsval",
      comment: nextProc.versionDecisionRationale
    });
  }
  return nextProc;
}

export async function resolveProcurementVersionChoiceInDb(
  sqlDb: SqlDatabase,
  procurementId: string,
  choice: "follow" | "stay",
  rationale: string,
  actor: string,
  targetVersionNumber?: number
): Promise<ProcurementRecord> {
  return sqlDb.withTransaction(async tx => {
    const repo = createTransformationRepo(bindTransactionAsDatabase(tx, sqlDb.dialect));
    const existing = await repo.getProcurementById(procurementId);
    if (!existing) throw new Error(`Upphandling '${procurementId}' hittades inte.`);
    const versions = await repo.listRequirementLibraryVersions();
    const customReqs = await repo.listCustomRequirements();
    const updated = applyProcurementVersionChoice(
      existing.record,
      choice,
      rationale,
      actor,
      versions.length > 0 ? versions : undefined,
      customReqs.length > 0 ? customReqs : undefined,
      targetVersionNumber
    );
    const saved = await repo.upsertProcurement(updated, { expectedRevision: existing.revision });
    return saved.record;
  });
}

/**
 * Envägsbefordran (#112 / #349): När ett beslutsalternativ vinner befordras
 * kandidatobjekt (`Produkt` & `Leverantor`) ur `isCandidate: true` över
 * `targetObjectId`, `vendorId` samt polymorfa `objectLinks`.
 */
export function promoteDecisionOptionCandidates(
  opt: DecisionOptionRecord,
  nodes: readonly EANode[]
): EANode[] {
  const promotedNodes: EANode[] = [];
  const promotedSet = new Set<string>();
  const nodeMap = new Map(nodes.map(n => [n.id, n]));
  const linkObjectIds = (opt.objectLinks ?? []).map(link => link.objectId);
  const promoteIds = Array.from(
    new Set([opt.targetObjectId, opt.vendorId, ...linkObjectIds].filter(Boolean) as string[])
  );

  const promoteNode = (node: EANode | undefined) => {
    if (!node || (node.type !== "Produkt" && node.type !== "Leverantor")) return;
    if (!node.isCandidate || promotedSet.has(node.id)) return;
    promotedNodes.push({
      ...node,
      isCandidate: false,
      description: node.description.replace(/\s*\[Kandidat[^\]]*\]/gi, "").trim()
    });
    promotedSet.add(node.id);
  };

  for (const id of promoteIds) {
    const n = nodeMap.get(id);
    promoteNode(n);
    if (n?.type === "Produkt" && n.vendorId) {
      promoteNode(nodeMap.get(n.vendorId));
    }
  }
  return promotedNodes;
}

export function applyProcurementGateDecision(
  proc: ProcurementRecord,
  nodes: readonly EANode[],
  gateKind: "GoNoGo" | "Val",
  selectedOptionId: string,
  actor: string
): {
  procurement: ProcurementRecord;
  gate: ProcurementRecord["goNoGoDecision"];
  promotedNodes: EANode[];
} {
  const nextProc = structuredClone(proc);
  const gate = gateKind === "GoNoGo" ? nextProc.goNoGoDecision : nextProc.valDecision;
  const opt = gate.options.find(o => o.id === selectedOptionId);
  if (!opt) throw new Error(`Alternativ '${selectedOptionId}' finns inte i beslutet.`);

  const now = new Date().toISOString();
  gate.status = gateKind === "GoNoGo" && selectedOptionId === "gng-nogo" ? "Avbrutet" : "Beslutat";
  gate.selectedOptionId = selectedOptionId;
  gate.decidedBy = actor;
  gate.decidedAt = now;

  const promotedNodes =
    gateKind === "Val" && gate.status === "Beslutat"
      ? promoteDecisionOptionCandidates(opt, nodes)
      : [];
  const promotedIds = promotedNodes.map(n => n.id);

  nextProc.events.push({
    timestamp: now,
    event: `${gateKind === "GoNoGo" ? "Beslut 1 (Go/No-Go)" : "Beslut 2 (Val)"} fattat: ${opt.name}${
      promotedIds.length > 0 ? ` (Befordrade kandidater: ${promotedIds.join(", ")})` : ""
    }`,
    actor,
    source: "Beslutsgrind"
  });

  return { procurement: nextProc, gate, promotedNodes };
}

export async function recordProcurementGateDecisionInDb(
  sqlDb: SqlDatabase,
  procurementId: string,
  gateKind: "GoNoGo" | "Val",
  selectedOptionId: string,
  actor: string
) {
  return sqlDb.withTransaction(async tx => {
    const txDb = bindTransactionAsDatabase(tx, sqlDb.dialect);
    const transRepo = createTransformationRepo(txDb);
    const graphRepo = createGraphRepo(txDb);

    const existing = await transRepo.getProcurementById(procurementId);
    if (!existing) throw new Error(`Upphandling '${procurementId}' hittades inte.`);

    const graph = await graphRepo.getGraph();
    const { procurement, gate, promotedNodes } = applyProcurementGateDecision(
      existing.record,
      graph.nodes,
      gateKind,
      selectedOptionId,
      actor
    );

    for (const promoted of promotedNodes) {
      await graphRepo.upsertNode(promoted);
    }
    await transRepo.upsertProcurement(procurement, { expectedRevision: existing.revision });
    return {
      gate,
      promotedCandidateIds: promotedNodes.map(n => n.id)
    };
  });
}

export function assertOptionScoringAllowed(
  proc: ProcurementRecord,
  optionId: string,
  initiatives: readonly InitiativeRecord[] = createDefaultInitiatives()
) {
  const guard = evaluateProcurementConflictGuard(proc, initiatives);
  const opt = proc.valDecision.options.find(o => o.id === optionId);
  if (guard.selfAssessmentBlocked && opt?.conflictAffected) {
    const err = new Error(
      `Självbedömningsspärr (P23): Alternativet '${opt.name}' är jävsberört och kravurvalet är ännu inte Granskat av oberoende part.`
    ) as Error & { statusCode?: number };
    err.statusCode = 409;
    throw err;
  }
}

export function prepareRequirementProposalInput(
  input: {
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
      weight?: 1 | 2 | 3 | 4 | 5;
      planDependency?: "Included" | "AddOn" | "Unknown";
      isDriver?: boolean;
      acceptanceCriterion?: string;
      conflictImpactNote?: string;
      rationale?: string;
    }>;
  },
  proc?: ProcurementRecord,
  initiatives?: readonly InitiativeRecord[],
  versions?: readonly RequirementLibraryVersion[]
) {
  const existingKeys = new Set((proc?.requirements || []).map(r => (r.key || "").toLowerCase()).filter(Boolean));
  const existingTitles = new Set((proc?.requirements || []).map(r => normalizeTextKey(r.title)));

  const seenInBatch = new Set<string>();
  const duplicateWarnings: Array<{ title: string; reason: string }> = [];
  const versionNotice = proc ? computeProcurementVersionNotice(proc, versions) : null;
  const guard = proc ? evaluateProcurementConflictGuard(proc, initiatives) : null;

  const proposalItems: Parameters<typeof buildStructuralProposalsBatch>[0]["items"] = [];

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
        ...(raw.weight !== undefined ? { weight: raw.weight } : {}),
        ...(raw.planDependency ? { planDependency: raw.planDependency } : {}),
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

  return { duplicateWarnings, versionNotice, guard, proposalItems };
}

export async function proposeRequirementsWithChecksInDb(
  sqlDb: SqlDatabase,
  input: Parameters<typeof prepareRequirementProposalInput>[0]
) {
  const dryRun = input.dryRun !== false;
  const repo = createTransformationRepo(sqlDb);
  const procs = (await repo.listProcurements()).map(p => p.record);
  const proc = input.procurementId
    ? procs.find(p => p.id === input.procurementId)
    : procs.find(p => p.initiativeId === input.initiativeId);
  const initiatives = (await repo.listInitiatives()).map(i => i.record);
  const versions = await repo.listRequirementLibraryVersions();

  const prepared = prepareRequirementProposalInput(
    input,
    proc,
    initiatives.length > 0 ? initiatives : undefined,
    versions.length > 0 ? versions : undefined
  );

  const batchResult = await submitStructuralProposalsBatchInDb(sqlDb, {
    batchTitle: `Kravförslag: ${proc?.title || input.initiativeId}`,
    agentSource: input.agentSource || "Kravurval Agent",
    dryRun,
    items: prepared.proposalItems
  });

  return {
    dryRun,
    procurementId: proc?.id,
    duplicateWarnings: prepared.duplicateWarnings,
    versionAdvice: prepared.versionNotice?.summaryText || "Upphandlingen använder senaste kravbiblioteksversion.",
    conflictGuardActive: Boolean(prepared.guard?.conflictDeclared),
    batch: batchResult
  };
}

export function buildP24ReviewProposalForImpactRow(
  initiativeId: string,
  row: InitiativeImpactRow,
  proc?: ProcurementRecord
): Parameters<typeof buildStructuralProposalsBatch>[0]["items"][number] | null {
  if (!["Applikation", "Service", "Komponent"].includes(row.objectType)) return null;
  const isRoleChange =
    row.changeType === "Införs" ||
    row.changeType === "Tar över" ||
    (row.changeType === "Förändras" && (row.changeCategories || []).includes("Masterskap"));
  if (!isRoleChange) return null;
  if (proc && proc.reviewedObjects.some(r => r.objectId === row.objectId)) return null;

  return {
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
  };
}

export async function proposeProcurementReviewsForRoleChangesInDb(
  sqlDb: SqlDatabase,
  initiativeId: string,
  options?: { procurementId?: string; dryRun?: boolean }
) {
  const dryRun = options?.dryRun !== false;
  const repo = createTransformationRepo(sqlDb);
  const initEntry = await repo.getInitiativeById(initiativeId);
  if (!initEntry) throw new Error(`Initiativ '${initiativeId}' hittades inte.`);
  const init = initEntry.record;
  const procs = (await repo.listProcurements()).map(p => p.record);
  const proc = options?.procurementId
    ? procs.find(p => p.id === options.procurementId)
    : procs.find(p => p.initiativeId === initiativeId);

  const alreadyReviewed = new Set((proc?.reviewedObjects || []).map(r => r.objectId));
  const items: Parameters<typeof buildStructuralProposalsBatch>[0]["items"] = [];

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

  return submitStructuralProposalsBatchInDb(sqlDb, {
    batchTitle: `P24 Prövningsförslag vid rollbyte (${init.name})`,
    agentSource: "P24 Rollbytesvakt",
    dryRun,
    items
  });
}

export function buildMarketCandidateProposalInput(input: {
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
}): Parameters<typeof buildStructuralProposalsBatch>[0] {
  const dryRun = input.dryRun !== false;
  const cleanDomain = normalizeVendorDomain(input.vendorDomain ?? input.domain ?? "");
  if (!cleanDomain) {
    throw new Error("Normaliserad leverantörsdomän (t.ex. 'brevo.com') krävs för att undvika namnkrockar.");
  }

  if (input.assessments && input.assessments.length > 0) {
    return {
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
    };
  }

  const vendorId = `vendor-cand-${cleanDomain.replace(/[^a-z0-9]/g, "").slice(0, 10)}`;
  const productId = `prod-cand-${cleanDomain.replace(/[^a-z0-9]/g, "").slice(0, 10)}`;

  return {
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
  };
}

export async function proposeMarketCandidateInDb(
  sqlDb: SqlDatabase,
  input: Parameters<typeof buildMarketCandidateProposalInput>[0]
) {
  const batchInput = buildMarketCandidateProposalInput(input);
  return submitStructuralProposalsBatchInDb(sqlDb, batchInput);
}
