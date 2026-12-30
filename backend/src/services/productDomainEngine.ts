import {
  EANode,
  EAEdge,
  EANodeByType,
  GraphStoreAdapter,
  deriveTechnicalObjectSecurity,
  isDomainScopedEANode,
  isTeamOwnedEANode,
  isTechnicalEANode
} from "../types/coreTypes";
import { calculatePolymorphicSeams, SEAM_BUDGET_S_MAX } from "./seamsEngine";
import {
  evaluateAllAppsLifecycle,
  evaluateLcmContractWarnings,
  ComponentVersionRecord,
  AppComponentVersionBinding
} from "./lifecycleEngine";
import { computeNodeQualitySeal } from "./sealEngine";
import { listInitiatives, InitiativeRecord } from "./initiativesEngine";

export interface ResponsibilityTriangle {
  areaArchitectId?: string;
  areaArchitectName: string;
  productOwnerId?: string;
  productOwnerName: string;
  ownerTeamId?: string;
  ownerTeamName: string;
}

export interface DomainObjectItem {
  id: string;
  name: string;
  type: string;
  domainId: string;
  domainName: string;
  architectureState: string | null;
  portfolioAction: string | null;
  operationalState: string | null;
  lifecycleState: string | null;
  workState: string | null;
  state: string | null;
  action: string | null;
  techDebt: string | null;
  criticality: string | null;
  annualTcoSek: number;
  derivedSecurity: string | null;
  derivedConfidentiality: string | null;
  linkedInformationNames: string[];
  handlesGdpr: boolean;
  ownerTeamName?: string;
  replacementInitiative?: {
    initiativeId: string;
    initiativeName: string;
    changeType: string;
    targetQuarter?: string;
    replacesObjectId?: string;
  };
}

export interface DomainDeviationItem {
  domainId: string;
  domainName: string;
  objectId: string;
  objectName: string;
  objectType: string;
  category:
    | "Brutet kvalitetssigill"
    | "EOL-risk (<12m / Utgången)"
    | "Kritisk skjuvning (S > 0.35)"
    | "Utgående Entra-hemlighet (<60d)"
    | "LCM-kontraktsvarning (Transition/Target + Active)"
    | "Öppen/utgående dispens (Avvikelse)";
  severity: "Critical" | "High" | "Medium";
  description: string;
  actionOwnerTeamName: string;
}

export interface ProductDomainSummaryDto {
  id: string;
  name: string;
  description: string;
  parentDomainId?: string;
  childDomainIds: string[];
  cloudDomainTag?: string;
  costCenter?: string;
  responsibility: ResponsibilityTriangle;
  directObjectCount: number;
  rolledUpObjectCount: number;
  rolledUpAnnualTcoSek: number;
  transitionOrTargetCount: number;
  highTechDebtCount: number;
  highestConfidentiality: string | null;
  highestSecurity: string | null;
  handlesGdpr: boolean;
  deviationCount: number;
  objects: DomainObjectItem[];
}

export interface UnassignedDomainCandidate {
  objectId: string;
  objectName: string;
  objectType: string;
  ownerTeamId?: string;
  ownerTeamName?: string;
  suggestedDomainId?: string;
  suggestedDomainName?: string;
  suggestionReason?: string;
}

export interface CrossDomainSeamItem {
  id: string;
  sourceObjectId: string;
  sourceObjectName: string;
  sourceObjectType: string;
  sourceDomainId: string;
  sourceDomainName: string;
  targetObjectId: string;
  targetObjectName: string;
  targetObjectType: string;
  targetDomainId: string;
  targetDomainName: string;
  edgeType: string;
  protocolOrContract: string;
  implementedIn?: string;
  shear: number;
  coupling: number;
  deltaTempo: number;
  exceedsBudget: boolean;
  patternWarning?: string;
  transportsGdpr: boolean;
}

export interface CrossDomainSharedBoundaryItem {
  sharedObjectId: string;
  sharedObjectName: string;
  sharedObjectType: "Formaga" | "Information";
  domains: Array<{
    domainId: string;
    domainName: string;
    objects: Array<{ id: string; name: string; role: string }>;
  }>;
  dualMasterConflict: boolean;
  conwayWarning: string;
}

const CONF_RANK: Record<string, number> = { K0: 0, K1: 1, K2: 2, K3: 3, K4: 4 };

export function resolveEffectiveDomainId(node: EANode, nodeMap: Map<string, EANode>, edges: EAEdge[]): string | undefined {
  if (node.type === "Produktomrade") return node.id;
  if (isDomainScopedEANode(node) && node.domainId) return node.domainId;
  const domEdge = edges.find(e => e.sourceId === node.id && e.type === "BELONGS_TO_DOMAIN");
  if (domEdge) return domEdge.targetId;
  if (node.type === "Service") {
    const ownerAppId = node.owningApplicationId || node.exposedByAppId;
    if (ownerAppId) {
      const provider = nodeMap.get(ownerAppId);
      if (provider && isDomainScopedEANode(provider) && provider.domainId) return provider.domainId;
    }
  }
  return undefined;
}

const SEC_RANK: Record<string, number> = { Public: 1, Internal: 2, Confidential: 3, Restricted: 4 };

export function buildProductDomainPortfolio(
  nodes: EANode[],
  edges: EAEdge[],
  options?: {
    domainId?: string;
    includeDescendants?: boolean;
    initiatives?: readonly InitiativeRecord[];
    versions?: readonly ComponentVersionRecord[];
    bindings?: readonly AppComponentVersionBinding[];
  }
) {
  const nodeMap = new Map(nodes.map(n => [n.id, n]));
  const domains = nodes.filter((n): n is EANodeByType<"Produktomrade"> => n.type === "Produktomrade");
  const domainMap = new Map(domains.map(d => [d.id, d]));
  const teamMap = new Map(nodes.filter((n): n is EANodeByType<"Team"> => n.type === "Team").map(t => [t.id, t]));
  const personMap = new Map(nodes.filter((n): n is EANodeByType<"Person"> => n.type === "Person").map(p => [p.id, p]));

  // Map team -> primary domain
  const teamPrimaryDomain = new Map<string, string>();
  for (const e of edges) {
    if (e.type === "BELONGS_TO_DOMAIN" && teamMap.has(e.sourceId) && domainMap.has(e.targetId)) {
      teamPrimaryDomain.set(e.sourceId, e.targetId);
    }
  }

  // Map replacement initiatives per object (A8-06)
  const initiatives = listInitiatives(undefined, options?.initiatives);
  const replacementByObj = new Map<string, DomainObjectItem["replacementInitiative"]>();
  for (const init of initiatives) {
    for (const imp of init.impacts || []) {
      if (imp.changeType !== "Ej påverkad") {
        replacementByObj.set(imp.objectId, {
          initiativeId: init.id,
          initiativeName: init.name,
          changeType: imp.changeType,
          targetQuarter: init.endQuarter,
          replacesObjectId: imp.replacesObjectId
        });
      }
    }
  }

  const techNodes = nodes.filter(
    (n): n is EANodeByType<"Applikation" | "Service" | "Komponent"> =>
      n.type === "Applikation" || n.type === "Service" || n.type === "Komponent"
  );

  // Build hygiene queues (A8-08)
  const unassignedObjects: UnassignedDomainCandidate[] = [];
  const intentionallyCrossDomainObjects: Array<{ id: string; name: string; type: string; ownerTeamName?: string }> = [];

  const directObjectsByDomain = new Map<string, DomainObjectItem[]>();
  for (const d of domains) directObjectsByDomain.set(d.id, []);

  for (const obj of techNodes) {
    const explicitDomainId =
      obj.domainId || edges.find(e => e.sourceId === obj.id && e.type === "BELONGS_TO_DOMAIN")?.targetId;

    if (!explicitDomainId) {
      if (obj.intentionallyCrossDomain) {
        intentionallyCrossDomainObjects.push({
          id: obj.id,
          name: obj.name,
          type: obj.type,
          ownerTeamName: obj.ownerTeamId ? teamMap.get(obj.ownerTeamId)?.name : undefined
        });
      } else {
        // Suggest domain via provider app or ownerTeam
        let suggestedDomainId: string | undefined;
        let suggestionReason: string | undefined;

        if (obj.type === "Service") {
          const ownerAppId = obj.owningApplicationId || obj.exposedByAppId;
          if (ownerAppId) {
            const prov = nodeMap.get(ownerAppId);
            if (prov && isDomainScopedEANode(prov) && prov.domainId && domainMap.has(prov.domainId)) {
              suggestedDomainId = prov.domainId;
              suggestionReason = `Exponeras av '${prov.name}' i ${domainMap.get(prov.domainId)?.name}`;
            }
          }
        }
        if (!suggestedDomainId && obj.ownerTeamId && teamPrimaryDomain.has(obj.ownerTeamId)) {
          suggestedDomainId = teamPrimaryDomain.get(obj.ownerTeamId);
          suggestionReason = `Ägarteamet '${teamMap.get(obj.ownerTeamId)?.name}' tillhör området`;
        }

        unassignedObjects.push({
          objectId: obj.id,
          objectName: obj.name,
          objectType: obj.type,
          ownerTeamId: obj.ownerTeamId,
          ownerTeamName: obj.ownerTeamId ? teamMap.get(obj.ownerTeamId)?.name : undefined,
          suggestedDomainId,
          suggestedDomainName: suggestedDomainId ? domainMap.get(suggestedDomainId)?.name : undefined,
          suggestionReason
        });
      }
      continue;
    }

    if (!directObjectsByDomain.has(explicitDomainId)) continue;
    const hw = deriveTechnicalObjectSecurity(obj.id, nodes, edges);
    const archState = obj.architectureState ?? null;
    const portAction = obj.portfolioAction ?? null;
    directObjectsByDomain.get(explicitDomainId)!.push({
      id: obj.id,
      name: obj.name,
      type: obj.type,
      domainId: explicitDomainId,
      domainName: domainMap.get(explicitDomainId)?.name || explicitDomainId,
      architectureState: archState,
      portfolioAction: portAction,
      operationalState: obj.operationalState ?? null,
      lifecycleState: obj.lifecycleState ?? null,
      workState: obj.workState ?? null,
      state: archState,
      action: portAction,
      techDebt: obj.techDebt ?? null,
      criticality: obj.criticality ?? null,
      annualTcoSek: obj.type === "Applikation" ? obj.annualTcoSek || 0 : 0,
      derivedSecurity: hw.derivedSecurity,
      derivedConfidentiality: hw.derivedConfidentiality,
      linkedInformationNames: hw.linkedInformationNames,
      handlesGdpr: hw.handlesGdpr,
      ownerTeamName: obj.ownerTeamId ? teamMap.get(obj.ownerTeamId)?.name : undefined,
      replacementInitiative: replacementByObj.get(obj.id)
    });
  }

  const processNodes = nodes.filter((n): n is EANodeByType<"Process"> => n.type === "Process");
  for (const proc of processNodes) {
    const explicitDomainId =
      proc.domainId || edges.find(e => e.sourceId === proc.id && e.type === "BELONGS_TO_DOMAIN")?.targetId;
    if (!explicitDomainId || !directObjectsByDomain.has(explicitDomainId)) continue;
    const ownerName = proc.ownerPersonId ? personMap.get(proc.ownerPersonId)?.name : undefined;
    directObjectsByDomain.get(explicitDomainId)!.push({
      id: proc.id,
      name: proc.name,
      type: proc.type,
      domainId: explicitDomainId,
      domainName: domainMap.get(explicitDomainId)?.name || explicitDomainId,
      architectureState: null,
      portfolioAction: null,
      operationalState: null,
      lifecycleState: null,
      workState: null,
      state: null,
      action: null,
      techDebt: null,
      criticality: null,
      annualTcoSek: 0,
      derivedSecurity: null,
      derivedConfidentiality: null,
      linkedInformationNames: [],
      handlesGdpr: false,
      ownerTeamName: ownerName ? `${ownerName} (Processägare)` : undefined,
      replacementInitiative: replacementByObj.get(proc.id)
    });
  }

  // Compute deviations per domain (A8-07)
  const lifecycleByApp = new Map(
    evaluateAllAppsLifecycle(nodes, edges, new Date(), options?.versions, options?.bindings).map(ev => [ev.appId, ev])
  );
  const seams = calculatePolymorphicSeams(nodes, edges);
  const deviations: DomainDeviationItem[] = [];

  for (const obj of techNodes) {
    const domId = resolveEffectiveDomainId(obj, nodeMap, edges);
    if (!domId || !domainMap.has(domId)) continue;
    const domName = domainMap.get(domId)!.name;
    const teamName = (obj.ownerTeamId && teamMap.get(obj.ownerTeamId)?.name) || "Ej tilldelat team";
    const lc = lifecycleByApp.get(obj.id);
    const seal = computeNodeQualitySeal(obj, teamMap, lc?.riskLevel);

    if (seal.status === "Behöver kontroll") {
      deviations.push({
        domainId: domId,
        domainName: domName,
        objectId: obj.id,
        objectName: obj.name,
        objectType: obj.type,
        category: "Brutet kvalitetssigill",
        severity: "High",
        description: seal.reason,
        actionOwnerTeamName: teamName
      });
    }

    if (lc && (lc.riskLevel === "Utgången (EOL)" || lc.riskLevel === "Inom 6 mån" || lc.riskLevel === "Inom 12 mån")) {
      deviations.push({
        domainId: domId,
        domainName: domName,
        objectId: obj.id,
        objectName: obj.name,
        objectType: obj.type,
        category: "EOL-risk (<12m / Utgången)",
        severity: lc.riskLevel === "Utgången (EOL)" ? "Critical" : "High",
        description: `${lc.governingComponent || "Komponent"} (${lc.governingVersion || ""}): ${lc.riskLevel}`,
        actionOwnerTeamName: teamName
      });
    }

    if (obj.type === "Applikation" && obj.credentialExpiryDate) {
      const days = Math.round((new Date(obj.credentialExpiryDate).getTime() - Date.now()) / 86400000);
      if (!Number.isNaN(days) && days <= 60) {
        deviations.push({
          domainId: domId,
          domainName: domName,
          objectId: obj.id,
          objectName: obj.name,
          objectType: obj.type,
          category: "Utgående Entra-hemlighet (<60d)",
          severity: days < 0 ? "Critical" : "Medium",
          description: `Entra-klienthemlighet/certifikat utgår ${obj.credentialExpiryDate} (${days} dagar)`,
          actionOwnerTeamName: (obj.accessOwnerTeamId && teamMap.get(obj.accessOwnerTeamId)?.name) || teamName
        });
      }
    }
  }

  for (const lcmWarn of evaluateLcmContractWarnings(techNodes)) {
    const obj = nodeMap.get(lcmWarn.objectId);
    const domId = obj ? resolveEffectiveDomainId(obj, nodeMap, edges) : undefined;
    if (!domId || !domainMap.has(domId)) continue;
    const objOwnerTeamId = obj && isTeamOwnedEANode(obj) ? obj.ownerTeamId : undefined;
    const teamName = (objOwnerTeamId && teamMap.get(objOwnerTeamId)?.name) || "Ej tilldelat team";
    deviations.push({
      domainId: domId,
      domainName: domainMap.get(domId)!.name,
      objectId: lcmWarn.objectId,
      objectName: lcmWarn.objectName,
      objectType: lcmWarn.objectType,
      category: "LCM-kontraktsvarning (Transition/Target + Active)",
      severity: "Medium",
      description: lcmWarn.reason,
      actionOwnerTeamName: teamName
    });
  }

  for (const s of seams) {
    if (s.shear > SEAM_BUDGET_S_MAX) {
      const srcNode = nodeMap.get(s.sourceId);
      const domId = srcNode ? resolveEffectiveDomainId(srcNode, nodeMap, edges) : undefined;
      const srcOwnerTeamId = srcNode && isTeamOwnedEANode(srcNode) ? srcNode.ownerTeamId : undefined;
      if (domId && domainMap.has(domId)) {
        deviations.push({
          domainId: domId,
          domainName: domainMap.get(domId)!.name,
          objectId: s.sourceId,
          objectName: s.srcName,
          objectType: s.srcType,
          category: "Kritisk skjuvning (S > 0.35)",
          severity: s.shear >= 0.5 ? "Critical" : "High",
          description: `Söm mot ${s.tgtName}: S = ${s.shear} (${s.seamCategory})`,
          actionOwnerTeamName: (srcOwnerTeamId && teamMap.get(srcOwnerTeamId)?.name) || "Ej tilldelat team"
        });
      }
    }
  }

  for (const avv of nodes) {
    if (avv.type !== "Avvikelse" || avv.status === "Resolved") continue;
    const targetIds = new Set<string>(avv.affectedObjectIds ?? []);
    for (const e of edges) {
      if (e.sourceId === avv.id && e.type === "APPLIES_TO") targetIds.add(e.targetId);
    }
    const sev: "Critical" | "High" | "Medium" =
      avv.severity === "Critical" ? "Critical" : avv.severity === "High" ? "High" : "Medium";
    const teamName = (avv.ownerTeamId && teamMap.get(avv.ownerTeamId)?.name) || "Ej tilldelat team";
    for (const tgtId of targetIds) {
      const tgt = nodeMap.get(tgtId);
      if (!tgt) continue;
      const domId =
        resolveEffectiveDomainId(tgt, nodeMap, edges) ??
        (avv.ownerTeamId ? teamPrimaryDomain.get(avv.ownerTeamId) : undefined);
      if (!domId || !domainMap.has(domId)) continue;
      deviations.push({
        domainId: domId,
        domainName: domainMap.get(domId)!.name,
        objectId: tgt.id,
        objectName: tgt.name,
        objectType: tgt.type,
        category: "Öppen/utgående dispens (Avvikelse)",
        severity: sev,
        description: `${avv.code || avv.id}: ${avv.name} (${avv.status || "Open"}${avv.expiresAt ? `, utgår ${avv.expiresAt}` : ""})`,
        actionOwnerTeamName: teamName
      });
    }
  }

  // Helper to collect descendant domain IDs (A8-02)
  const getDescendantIds = (rootId: string): string[] => {
    const children = domains.filter(d => d.parentDomainId === rootId).map(d => d.id);
    const all = [...children];
    for (const c of children) {
      all.push(...getDescendantIds(c));
    }
    return all;
  };

  const domainDtos: ProductDomainSummaryDto[] = domains.map(d => {
    const childIds = domains.filter(c => c.parentDomainId === d.id).map(c => c.id);
    const scopeIds = options?.includeDescendants === false ? [d.id] : [d.id, ...getDescendantIds(d.id)];
    const rolledObjects = scopeIds.flatMap(id => directObjectsByDomain.get(id) || []);
    const directObjs = directObjectsByDomain.get(d.id) || [];

    const ownerTeam = d.ownerTeamId ? teamMap.get(d.ownerTeamId) : undefined;
    const archPerson = d.domainOwnerPersonId ? personMap.get(d.domainOwnerPersonId) : undefined;
    const poPersonId = ownerTeam?.productOwnerId || ownerTeam?.leadPersonId;
    const poPerson = poPersonId ? personMap.get(poPersonId) : undefined;

    let highestConf: string | null = null;
    let highestSec: string | null = null;
    let gdpr = false;
    for (const o of rolledObjects) {
      if (o.derivedConfidentiality && (CONF_RANK[o.derivedConfidentiality] ?? 0) > (highestConf ? (CONF_RANK[highestConf] ?? 0) : 0)) {
        highestConf = o.derivedConfidentiality;
      }
      if (o.derivedSecurity && (SEC_RANK[o.derivedSecurity] ?? 0) > (highestSec ? (SEC_RANK[highestSec] ?? 0) : 0)) {
        highestSec = o.derivedSecurity;
      }
      if (o.handlesGdpr) gdpr = true;
    }

    const domDeviations = deviations.filter(dev => scopeIds.includes(dev.domainId));

    return {
      id: d.id,
      name: d.name,
      description: d.description,
      parentDomainId: d.parentDomainId,
      childDomainIds: childIds,
      cloudDomainTag: d.cloudDomainTag,
      costCenter: d.costCenter,
      responsibility: {
        areaArchitectId: d.domainOwnerPersonId,
        areaArchitectName: archPerson?.name || d.domainOwnerPersonId || "Ej utpekad områdesarkitekt",
        productOwnerId: poPersonId,
        productOwnerName: poPerson?.name || poPersonId || "Ej utpekad produktägare",
        ownerTeamId: d.ownerTeamId,
        ownerTeamName: ownerTeam?.name || "Ej utpekat ägarteam"
      },
      directObjectCount: directObjs.length,
      rolledUpObjectCount: rolledObjects.length,
      rolledUpAnnualTcoSek: rolledObjects.reduce((acc, o) => acc + o.annualTcoSek, 0),
      transitionOrTargetCount: rolledObjects.filter(o => o.architectureState === "Transition" || o.architectureState === "Target").length,
      highTechDebtCount: rolledObjects.filter(o => o.techDebt === "High" || o.techDebt === "Critical").length,
      highestConfidentiality: highestConf,
      highestSecurity: highestSec,
      handlesGdpr: gdpr,
      deviationCount: domDeviations.length,
      objects: rolledObjects
    };
  });

  const filteredDomains = options?.domainId
    ? domainDtos.filter(d => d.id === options.domainId || d.parentDomainId === options.domainId)
    : domainDtos;

  const filteredDeviations = options?.domainId
    ? deviations.filter(d => d.domainId === options.domainId)
    : deviations;

  return {
    generatedAt: new Date().toISOString(),
    totalDomains: domains.length,
    assignedObjectCount: techNodes.length - unassignedObjects.length - intentionallyCrossDomainObjects.length,
    unassignedCount: unassignedObjects.length,
    intentionallyCrossDomainCount: intentionallyCrossDomainObjects.length,
    domains: filteredDomains,
    unassignedObjects,
    intentionallyCrossDomainObjects,
    deviations: filteredDeviations
  };
}

export function buildCrossDomainSeamsAndOverlap(
  nodes: EANode[],
  edges: EAEdge[],
  filterDomainId?: string
) {
  const nodeMap = new Map(nodes.map(n => [n.id, n]));
  const domains = nodes.filter(n => n.type === "Produktomrade");
  const domainMap = new Map(domains.map(d => [d.id, d]));
  const seamsByPair = new Map(
    calculatePolymorphicSeams(nodes, edges).map(s => [`${s.sourceId}->${s.targetId}`, s])
  );

  // A8-04: Cross-Domain Integrations & Seams
  const crossSeams: CrossDomainSeamItem[] = [];
  const traversalTypes = new Set(["INTEGRATES", "CONSUMES_SERVICE", "DEPENDS_ON", "COMPOSED_OF", "FLOWS_TO"]);

  for (const e of edges) {
    if (!traversalTypes.has(e.type)) continue;
    const src = nodeMap.get(e.sourceId);
    const tgt = nodeMap.get(e.targetId);
    if (!src || !tgt) continue;
    const srcCross = "intentionallyCrossDomain" in src && Boolean(src.intentionallyCrossDomain);
    const tgtCross = "intentionallyCrossDomain" in tgt && Boolean(tgt.intentionallyCrossDomain);
    if (srcCross || tgtCross) continue;

    const srcDomId = resolveEffectiveDomainId(src, nodeMap, edges);
    const tgtDomId = resolveEffectiveDomainId(tgt, nodeMap, edges);
    if (!srcDomId || !tgtDomId || srcDomId === tgtDomId) continue;
    if (!domainMap.has(srcDomId) || !domainMap.has(tgtDomId)) continue;
    if (filterDomainId && srcDomId !== filterDomainId && tgtDomId !== filterDomainId) continue;

    const seamCalc = seamsByPair.get(`${src.id}->${tgt.id}`);
    const srcTempo = isTechnicalEANode(src) && src.tempo ? src.tempo : 6;
    const tgtTempo = isTechnicalEANode(tgt) && tgt.tempo ? tgt.tempo : 12;
    const coupling = e.coupling ?? 0.35;
    const deltaTempo = seamCalc ? seamCalc.delta : Number(Math.abs(Math.log10(srcTempo) - Math.log10(tgtTempo)).toFixed(2));
    const shear = seamCalc ? seamCalc.shear : Number((coupling * deltaTempo).toFixed(2));

    const srcHw = deriveTechnicalObjectSecurity(src.id, nodes, edges);
    const tgtHw = deriveTechnicalObjectSecurity(tgt.id, nodes, edges);
    const srcImplementedIn = src.type === "Integration" ? src.implementedIn : undefined;

    let patternWarning: string | undefined;
    if ((e.kontrakt || "").toLowerCase().includes("db2") || (e.kontrakt || "").toLowerCase().includes("tabell")) {
      patternWarning = "Direkt databaskoppling över produktområdesgräns (Saknar API-/händelseglidlager)";
    } else if (srcImplementedIn === "ClientScript") {
      patternWarning = "ClientScript-integration över områdesgräns";
    } else if (shear > SEAM_BUDGET_S_MAX) {
      patternWarning = `Hög tempofriktion över områdesgräns (S = ${shear} > ${SEAM_BUDGET_S_MAX})`;
    }

    crossSeams.push({
      id: e.id,
      sourceObjectId: src.id,
      sourceObjectName: src.name,
      sourceObjectType: src.type,
      sourceDomainId: srcDomId,
      sourceDomainName: domainMap.get(srcDomId)!.name,
      targetObjectId: tgt.id,
      targetObjectName: tgt.name,
      targetObjectType: tgt.type,
      targetDomainId: tgtDomId,
      targetDomainName: domainMap.get(tgtDomId)!.name,
      edgeType: e.type,
      protocolOrContract: e.kontrakt || e.type,
      implementedIn: srcImplementedIn,
      shear,
      coupling,
      deltaTempo,
      exceedsBudget: shear > SEAM_BUDGET_S_MAX,
      patternWarning,
      transportsGdpr: srcHw.handlesGdpr || tgtHw.handlesGdpr
    });
  }

  crossSeams.sort((a, b) => b.shear - a.shear);

  // Domain × Domain pair summary matrix
  const pairMap = new Map<
    string,
    {
      fromDomainId: string;
      fromDomainName: string;
      toDomainId: string;
      toDomainName: string;
      count: number;
      maxShear: number;
      gdprCount: number;
    }
  >();

  for (const cs of crossSeams) {
    const key = `${cs.sourceDomainId}->${cs.targetDomainId}`;
    const existing = pairMap.get(key) || {
      fromDomainId: cs.sourceDomainId,
      fromDomainName: cs.sourceDomainName,
      toDomainId: cs.targetDomainId,
      toDomainName: cs.targetDomainName,
      count: 0,
      maxShear: 0,
      gdprCount: 0
    };
    existing.count += 1;
    if (cs.shear > existing.maxShear) existing.maxShear = cs.shear;
    if (cs.transportsGdpr) existing.gdprCount += 1;
    pairMap.set(key, existing);
  }

  // A8-05: Shared Capabilities & Information across >=2 Product Domains
  const sharedBoundaries: CrossDomainSharedBoundaryItem[] = [];
  const capAndInfo = nodes.filter(n => n.type === "Formaga" || n.type === "Information");

  for (const target of capAndInfo) {
    const byDom = new Map<string, Array<{ id: string; name: string; role: string; creates: boolean }>>();

    for (const e of edges) {
      const otherId = e.targetId === target.id ? e.sourceId : e.sourceId === target.id ? e.targetId : null;
      if (!otherId) continue;
      const other = nodeMap.get(otherId);
      if (
        !other ||
        (other.type !== "Applikation" && other.type !== "Service" && other.type !== "Komponent")
      ) {
        continue;
      }
      if (other.intentionallyCrossDomain) continue;

      const domId = resolveEffectiveDomainId(other, nodeMap, edges);
      if (!domId || !domainMap.has(domId)) continue;

      let role: string = e.type;
      let creates = Boolean(e.creates);
      if (target.type === "Information") {
        const flags = [e.creates ? "Skapar" : "", e.updates ? "Ändrar" : "", e.reads ? "Läser" : ""].filter(Boolean);
        if (flags.length > 0) role = flags.join("/");
        else if (e.type === "WRITES" || e.type === "MASTER_OF") {
          role = "Skapar";
          creates = true;
        }
      }

      if (!byDom.has(domId)) byDom.set(domId, []);
      const list = byDom.get(domId)!;
      if (!list.some(x => x.id === other.id)) {
        list.push({ id: other.id, name: other.name, role, creates });
      }
    }

    if (byDom.size >= 2) {
      if (filterDomainId && !byDom.has(filterDomainId)) continue;
      const domainsWithCreator = Array.from(byDom.entries()).filter(([, objs]) => objs.some(o => o.creates));
      const dualMasterConflict = target.type === "Information" && domainsWithCreator.length >= 2;

      sharedBoundaries.push({
        sharedObjectId: target.id,
        sharedObjectName: target.name,
        sharedObjectType: target.type as "Formaga" | "Information",
        domains: Array.from(byDom.entries()).map(([domId, objs]) => ({
          domainId: domId,
          domainName: domainMap.get(domId)!.name,
          objects: objs.map(({ id, name, role }) => ({ id, name, role }))
        })),
        dualMasterConflict,
        conwayWarning: dualMasterConflict
          ? `Dubbel informationsmaster över områdesgräns (${domainsWithCreator.map(([d]) => domainMap.get(d)?.name).join(" & ")})`
          : target.type === "Formaga"
          ? `Flera produktområden realiserar samma förmåga — utred domängräns eller konsolideringsmöjlighet`
          : `Delad informationsdomän över ${byDom.size} produktområden — säkerställ tydligt S/L/Ä-kontrakt`
      });
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    crossDomainSeamsCount: crossSeams.length,
    budgetExceededCount: crossSeams.filter(s => s.exceedsBudget).length,
    domainPairs: Array.from(pairMap.values()),
    crossDomainSeams: crossSeams,
    sharedBoundariesCount: sharedBoundaries.length,
    sharedBoundaries
  };
}

export async function assignProductDomainBulk(
  store: GraphStoreAdapter,
  assignments: Array<{ objectId: string; domainId?: string; intentionallyCrossDomain?: boolean }>
) {
  const { nodes, edges } = await store.getGraph();
  const nodeMap = new Map(nodes.map(n => [n.id, n]));
  let updatedCount = 0;

  for (const item of assignments) {
    const existing = nodeMap.get(item.objectId);
    if (!existing) continue;

    const prevDomainId = isDomainScopedEANode(existing) ? existing.domainId : undefined;
    const prevCross = "intentionallyCrossDomain" in existing ? existing.intentionallyCrossDomain : undefined;
    const nextDomainId = item.intentionallyCrossDomain ? undefined : item.domainId ?? prevDomainId;
    const nextCross =
      item.intentionallyCrossDomain !== undefined ? item.intentionallyCrossDomain : prevCross;

    const updated = {
      ...existing,
      ...(isDomainScopedEANode(existing) ? { domainId: nextDomainId } : {}),
      ...(existing.type === "Applikation" ||
      existing.type === "Service" ||
      existing.type === "Komponent" ||
      existing.type === "Produktomrade"
        ? { intentionallyCrossDomain: nextCross }
        : {})
    } as EANode;
    await store.upsertNode(updated);

    const updatedDomainId = isDomainScopedEANode(updated) ? updated.domainId : undefined;
    if (updatedDomainId) {
      const hasEdge = edges.some(
        e => e.sourceId === updated.id && e.targetId === updatedDomainId && e.type === "BELONGS_TO_DOMAIN"
      );
      if (!hasEdge) {
        await store.upsertEdge({
          id: `edge-${updated.id}-dom-${updatedDomainId}`,
          sourceId: updated.id,
          targetId: updatedDomainId,
          type: "BELONGS_TO_DOMAIN"
        });
      }
    }
    updatedCount++;
  }

  return { updatedCount };
}
