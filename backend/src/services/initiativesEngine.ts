import crypto from "crypto";
import { EANode, EANodeByType, EAEdge, isTechnicalEANode } from "../types/coreTypes";
import type { SqlDatabase } from "../db/database";
import { createTransformationRepo } from "../db/repos/transformationRepo";
import {
  CustomRequirementRecord,
  DeliveryForm,
  getRequirementsForVersion,
  RequirementLibraryVersion
} from "./requirementsEngine";
import { computeCapabilityCoverage } from "./capabilityRealisation";
import { buildStewardshipAndQualitySummary } from "./sealEngine";

export type InitiativeLevel = "Kampanj" | "Slag";
export type ImpactChangeType = "Införs" | "Förändras" | "Avvecklas" | "Tar över" | "Ej påverkad";
export type ChangeCategory =
  | "Nybyggnation"
  | "Konfiguration"
  | "Integration"
  | "Datamigrering"
  | "Licensavveckling"
  | "Kontraktsändring"
  | "Masterskap";

export type DerivedImpactLage = "Gäller" | "Villkorad" | "Bortvald";

export interface InitiativeOption {
  id: string;
  name: string;
  deliveryForm: DeliveryForm;
  summary: string;
  estimatedTcoSekPerYear: number;
  estimatedMonths: number;
  isRecommended?: boolean;
}

export interface InitiativeImpactRow {
  id: string;
  objectId: string;
  objectName: string;
  objectType: string;
  changeType: ImpactChangeType;
  changeCategories: ChangeCategory[];
  optionIds?: string[]; // tom/undefined = ovillkorad (gäller alla alternativ)
  replacesObjectId?: string;
  rationale?: string;
}

export interface InitiativeRoleAssignment {
  id: string;
  personId: string;
  personName: string;
  role: "Initiativägare" | "Lösningsarkitekt" | "Kravställare" | "Granskare_P25" | "Leverantörskontakt";
  conflictDeclared: boolean;
  conflictNote?: string;
}

export interface FrozenBaselineItem {
  reqId: string;
  sourceType: "Härledd" | "Bibliotek" | "Manuell";
  area: string;
  title: string;
  requirementText: string;
  mustOrShould: "Skall" | "Bör";
  rationaleOrOrigin: string;
}

export interface FrozenRequirementBaseline {
  baselineVersion: number;
  frozenAt: string;
  frozenBy: string;
  deliveryForm: DeliveryForm;
  libraryVersionNumber: number;
  sha256Hash: string;
  items: FrozenBaselineItem[];
}

export interface P25ReviewDecision {
  status: "Ej prövad" | "Godkänd" | "Återremitterad";
  reviewerPersonId?: string;
  reviewerName?: string;
  decidedAt?: string;
  comment?: string;
}

export interface InitiativeRecord {
  id: string;
  name: string;
  level: InitiativeLevel;
  parentInitiativeId?: string;
  description: string;
  status: "Idé" | "Utredning" | "Beslutad" | "Pågående" | "Genomförd";
  startQuarter?: string;
  endQuarter?: string;
  ownerTeamId?: string;
  scopeAnchorIds: string[];
  options: InitiativeOption[];
  selectedOptionId?: string;
  impacts: InitiativeImpactRow[];
  roles: InitiativeRoleAssignment[];
  selectedLibraryReqIds: string[];
  frozenBaselines: FrozenRequirementBaseline[];
  p25Review: P25ReviewDecision;
}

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
    status: "Utredning",
    startQuarter: "2026-Q2",
    endQuarter: "2027-Q2",
    ownerTeamId: "team-1",
    scopeAnchorIds: ["cap-21", "cap-3", "app-4", "app-7"],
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
    status: "Utredning",
    startQuarter: "2026-Q3",
    endQuarter: "2027-Q1",
    ownerTeamId: "team-3",
    scopeAnchorIds: ["cap-12", "app-3"],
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
        rationale: "Behöver ny interimistisk momsavstämning under Q3 (SKAPAR HOTSPOT-KONFLIKT MOT SLAG 1 SOM AVVECKLAR APP-4!)."
      },
      {
        id: "imp-21",
        objectId: "app-2",
        objectName: "Payment Broker Gateway",
        objectType: "Applikation",
        changeType: "Förändras",
        changeCategories: ["Konfiguration", "Integration"],
        rationale: "Samordningsbehov: både Slag 1 och Slag 2 ändrar Payment Broker Gateway under 2026-Q3!"
      },
      {
        id: "imp-22",
        objectId: "app-3",
        objectName: "SAP Invoice Scheduler",
        objectType: "Applikation",
        changeType: "Avvecklas",
        changeCategories: ["Licensavveckling", "Datamigrering"],
        rationale: "Ersätts av händelsestyrt fakturaflöde."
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
    scopeAnchorIds: ["cap-10", "cap-12", "app-0"],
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

export function deriveImpactLage(impact: InitiativeImpactRow, activeOptionId?: string): DerivedImpactLage {
  if (!impact.optionIds || impact.optionIds.length === 0) {
    return "Gäller";
  }
  if (!activeOptionId) {
    return "Villkorad";
  }
  return impact.optionIds.includes(activeOptionId) ? "Gäller" : "Bortvald";
}

export function listInitiatives(
  activeOptionOverrides?: Record<string, string>,
  initiatives: readonly InitiativeRecord[] = DEFAULT_INITIATIVES
) {
  return initiatives.map(init => {
    const effectiveOptionId = activeOptionOverrides?.[init.id] ?? init.selectedOptionId;
    return {
      ...init,
      impacts: init.impacts.map(imp => ({
        ...imp,
        lage: deriveImpactLage(imp, effectiveOptionId)
      })),
      conflictWarnings: evaluateInitiativeRoleConflicts(init)
    };
  });
}

export function getInitiativeById(
  id: string,
  inspectOptionId?: string,
  initiatives: readonly InitiativeRecord[] = DEFAULT_INITIATIVES
) {
  const init = initiatives.find(i => i.id === id);
  if (!init) throw new Error(`Initiativ '${id}' hittades inte.`);
  const effectiveOptionId = inspectOptionId ?? init.selectedOptionId;

  // Build Option Comparison Matrix (Alternativmatris)
  const optionMatrix = init.impacts.map(imp => {
    const perOption: Record<string, { applies: boolean; changeType: string }> = {};
    for (const opt of init.options) {
      const applies = !imp.optionIds || imp.optionIds.length === 0 || imp.optionIds.includes(opt.id);
      perOption[opt.id] = {
        applies,
        changeType: applies ? imp.changeType : "—"
      };
    }
    return {
      objectId: imp.objectId,
      objectName: imp.objectName,
      objectType: imp.objectType,
      unconditional: !imp.optionIds || imp.optionIds.length === 0,
      changeType: imp.changeType,
      perOption
    };
  });

  return {
    ...init,
    effectiveOptionId,
    impacts: init.impacts.map(imp => ({
      ...imp,
      lage: deriveImpactLage(imp, effectiveOptionId)
    })),
    optionMatrix,
    conflictWarnings: evaluateInitiativeRoleConflicts(init)
  };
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
    status: input.status || "Utredning",
    startQuarter: input.startQuarter,
    endQuarter: input.endQuarter,
    ownerTeamId: input.ownerTeamId,
    scopeAnchorIds: input.scopeAnchorIds || [],
    options: input.options || [],
    selectedOptionId: input.selectedOptionId,
    impacts: input.impacts || [],
    roles: input.roles || [],
    selectedLibraryReqIds: input.selectedLibraryReqIds || ["IAM-001", "GDPR-001"],
    frozenBaselines: input.frozenBaselines || [],
    p25Review: input.p25Review || { status: "Ej prövad" }
  };
}

export function applyInitiativeImpactToRecord(
  init: InitiativeRecord,
  input: {
    objectId: string;
    objectName: string;
    objectType: string;
    changeType: ImpactChangeType;
    changeCategories?: string[];
    optionIds?: string[];
    replacesObjectId?: string;
    rationale?: string;
  }
): { updatedInitiative: InitiativeRecord; row: InitiativeImpactRow } {
  const nextImpacts = [...init.impacts];
  const existingIdx = nextImpacts.findIndex(imp => imp.objectId === input.objectId);
  const row: InitiativeImpactRow = {
    id: existingIdx !== -1 ? nextImpacts[existingIdx].id : `imp-${crypto.randomUUID().split("-")[0]}`,
    objectId: input.objectId,
    objectName: input.objectName,
    objectType: input.objectType,
    changeType: input.changeType,
    changeCategories: (input.changeCategories as ChangeCategory[]) || [],
    optionIds: input.optionIds,
    replacesObjectId: input.replacesObjectId,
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

function quartersOverlap(aStart?: string, aEnd?: string, bStart?: string, bEnd?: string): "overlap" | "unknown" | "disjoint" {
  if (!aStart || !aEnd || !bStart || !bEnd) return "unknown";
  if (aEnd < bStart || bEnd < aStart) return "disjoint";
  return "overlap";
}

// ==================== ISSUE #85: SKÄRNINGSPUNKTER (HOTSPOTS) & ÖVERLAPPSVY ====================
export function detectPortfolioIntersections(
  nodes: EANode[],
  edges: EAEdge[],
  initiatives: readonly InitiativeRecord[] = DEFAULT_INITIATIVES
) {
  const intersections: Array<{
    id: string;
    category: "Konflikt" | "Samordning" | "Gemensamt beroende" | "Synergi" | "Okänd tid";
    severity: "critical" | "warning" | "info";
    objectId: string;
    objectName: string;
    objectType: string;
    initiativeA: { id: string; name: string; changeType: string; period: string };
    initiativeB: { id: string; name: string; changeType: string; period: string };
    explanation: string;
  }> = [];

  const activeInitiatives = initiatives.filter(i => i.status !== "Genomförd");

  for (let i = 0; i < activeInitiatives.length; i++) {
    for (let j = i + 1; j < activeInitiatives.length; j++) {
      const initA = activeInitiatives[i];
      const initB = activeInitiatives[j];
      const periodA = initA.startQuarter && initA.endQuarter ? `${initA.startQuarter}–${initA.endQuarter}` : "Okänd tid";
      const periodB = initB.startQuarter && initB.endQuarter ? `${initB.startQuarter}–${initB.endQuarter}` : "Okänd tid";
      const timeRel = quartersOverlap(initA.startQuarter, initA.endQuarter, initB.startQuarter, initB.endQuarter);

      const impactsA = initA.impacts.filter(imp => deriveImpactLage(imp, initA.selectedOptionId) !== "Bortvald" && imp.changeType !== "Ej påverkad");
      const impactsB = initB.impacts.filter(imp => deriveImpactLage(imp, initB.selectedOptionId) !== "Bortvald" && imp.changeType !== "Ej påverkad");

      // 1. Direct same-object collisions (Konflikt / Okänd tid / Samordning)
      for (const impA of impactsA) {
        for (const impB of impactsB) {
          if (impA.objectId !== impB.objectId) continue;

          if (timeRel === "unknown") {
            intersections.push({
              id: `hot-${initA.id}-${initB.id}-${impA.objectId}-time`,
              category: "Okänd tid",
              severity: "warning",
              objectId: impA.objectId,
              objectName: impA.objectName,
              objectType: impA.objectType,
              initiativeA: { id: initA.id, name: initA.name, changeType: impA.changeType, period: periodA },
              initiativeB: { id: initB.id, name: initB.name, changeType: impB.changeType, period: periodB },
              explanation: `Båda initiativen berör '${impA.objectName}' (${impA.changeType} vs ${impB.changeType}), men minst ett saknar fastställd kvartalsplan.`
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
              initiativeA: { id: initA.id, name: initA.name, changeType: impA.changeType, period: periodA },
              initiativeB: { id: initB.id, name: initB.name, changeType: impB.changeType, period: periodB },
              explanation: isConflict
                ? `Målkonflikt: '${initA.name}' har '${impA.changeType}' medan '${initB.name}' har '${impB.changeType}' på ${impA.objectName} under överlappande period!`
                : `Samordningsbehov: Båda initiativen ändrar '${impA.objectName}' under överlappande kvartal.`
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
            initiativeA: { id: initA.id, name: initA.name, changeType: "Målförmåga", period: periodA },
            initiativeB: { id: initB.id, name: initB.name, changeType: "Målförmåga", period: periodB },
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
              initiativeA: { id: initA.id, name: initA.name, changeType: "Plattformsberoende", period: periodA },
              initiativeB: { id: initB.id, name: initB.name, changeType: "Plattformsberoende", period: periodB },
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

  // KÄLLA 1: Härledda krav ur grafen (Avveckling + Förmågemognadsgap + Informationsklassning)
  const activeImpacts = init.impacts.filter(imp => deriveImpactLage(imp, init.selectedOptionId) !== "Bortvald");
  for (const imp of activeImpacts) {
    if (imp.changeType === "Avvecklas") {
      const masteredInfo = edges
        .filter(e => e.type === "MASTER_OF" && e.sourceId === imp.objectId)
        .map(e => nodes.find(n => n.id === e.targetId))
        .filter((n): n is EANodeByType<"Information"> => Boolean(n && n.type === "Information"));
      for (const info of masteredInfo) {
        items.push({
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
        items.push({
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
        rationaleOrOrigin: `Kravbibliotek ${libData.versionLabel} (${deliveryForm})`
      });
    }
  }

  // KÄLLA 3: Manuella / Egna krav (EGEN-serien)
  for (const cust of libData.customRequirements.filter(c => c.initiativeId === init.id)) {
    items.push({
      reqId: cust.id,
      sourceType: "Manuell",
      area: cust.area,
      title: cust.title,
      requirementText: cust.requirementText,
      mustOrShould: cust.mustOrShould,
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
