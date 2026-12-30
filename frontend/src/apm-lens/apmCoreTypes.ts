/**
 * Frontend-brygga mot den gemensamma stängda metamodellen i @shared (ADR 0017)
 * samt rena klientsidiga vyer för skjuvning och förmågerealisering.
 */
export {
  ALLOWED_NODE_FIELDS_BY_TYPE,
  APPLICATION_ROLES,
  APPLICATION_TYPES,
  ARCHITECTURE_STATES,
  AVAILABILITY_LEVELS,
  CANONICAL_EDGE_TYPES,
  CAPABILITY_CATEGORIES,
  CAPABILITY_PERSPECTIVES,
  COMPONENT_TYPES,
  CONFIDENTIALITY_LEVELS,
  CRITICALITY_LEVELS,
  DELIVERY_MODELS,
  DEPLOY_MODELS,
  EA_OBJECT_TYPES,
  EDGE_TYPE_LABELS,
  ENVIRONMENT_SCOPES,
  EVIDENCE_LEVELS,
  EXCEPTION_DOMAINS,
  EXCEPTION_STATUSES,
  FIELD_CATALOG_SECTIONS,
  INTEGRITY_LEVELS,
  LIFECYCLE_STATES,
  METAMODEL_VERSION,
  OBJECT_TYPE_LABELS,
  OPERATIONAL_STATES,
  ORGANISATION_TYPES,
  PROCESS_CATEGORIES,
  QUALITY_EXCEPTION_SCOPES,
  SECURITY_CLASSIFICATIONS,
  SEMANTIC_CLASSIFICATION_STATUSES,
  SERVICE_KINDS,
  SERVICE_TIERS,
  SERVICE_TYPES,
  SLO_CLASSES,
  SOURCES_OF_TRUTH,
  TECHNICAL_CONTROLS,
  TECHNICAL_VISIBILITIES,
  TIME_ACTIONS,
  WORK_STATES,
  deriveTechnicalObjectSecurity,
  formatFieldDisplayValue,
  generateDecoupledLandscape,
  getFieldCatalogEntry,
  getFieldCatalogForType,
  isCanonicalEdgeType,
  isCandidateEANode,
  isEAObjectType,
  isDomainScopedEANode,
  isFieldValueEmpty,
  isLifecycleEANode,
  isTeamOwnedEANode,
  isTechnicalEANode,
  resolveEdgeContract,
  resolveEdgeMove,
  resolveInformationTreeEffectiveSecurity,
  resolveVendorDomain
} from "@shared";

export type {
  ApplicationRole,
  ApplicationType,
  ApplikationNode,
  ArchitectureState,
  AvailabilityLevel,
  AvvikelseNode,
  CanonicalEdgeType,
  CapabilityCategory,
  CapabilityPerspective,
  ComponentType,
  ConfidentialityLevel,
  CriticalityLevel,
  DeliveryModel,
  DeployModel,
  DerivedSecuritySummary,
  DomainScopedEANode,
  EAEdge,
  EAEdgeType,
  EANode,
  EANodeByType,
  EANodeDraft,
  EANodeFieldName,
  EAObjectType,
  EnvironmentScope,
  EvidenceLevel,
  ExceptionDomain,
  ExceptionStatus,
  FieldCatalogEntry,
  FieldCatalogSection,
  FieldOptionItem,
  FieldValueKind,
  FormagaNode,
  InformationNode,
  IntegrationNode,
  IntegrityLevel,
  KomponentNode,
  LeverantorNode,
  LifecycleEANode,
  LifecycleState,
  OperationalState,
  OrganisationType,
  PersonNode,
  ProcessCategory,
  ProcessNode,
  ProduktNode,
  ProduktomradeNode,
  ProvenanceFields,
  QualityExceptionDto,
  QualityExceptionScope,
  SecurityClassification,
  SemanticClassificationStatus,
  ServiceKind,
  ServiceNode,
  ServiceTier,
  ServiceType,
  SloClass,
  SourceOfTruth,
  TeamNode,
  TeamOwnedEANode,
  TechnicalControl,
  TechnicalEANode,
  TechnicalRelationReviewDto,
  TechnicalVisibility,
  TimeAction,
  TreeInformationSecuritySummary,
  WorkState
} from "@shared";

import type { EAEdge, EANode } from "@shared";

export type SeamCategory =
  | "Integrationsskjuvning"
  | "Kontraktsskjuvning (Glidlager)"
  | "Beroendeskjuvning (Plattform)";

export interface ClientCalculatedSeam {
  id: string;
  edgeType: string;
  seamCategory: SeamCategory;
  sourceId: string;
  srcName: string;
  srcType: string;
  srcTempo: number;
  targetId: string;
  tgtName: string;
  tgtType: string;
  tgtTempo: number;
  coupling: number;
  delta: number;
  shear: number;
  kontrakt: string;
  drag?: string;
}

const SHEAR_ELIGIBLE_TYPES = new Set(["Applikation", "Service", "Komponent"]);
const SHEAR_EDGE_TYPES = new Set(["INTEGRATES", "EXPOSES_SERVICE", "CONSUMES_SERVICE", "DEPENDS_ON", "COMPOSED_OF"]);

export function calculateClientPolymorphicSeams(nodes: EANode[], edges: EAEdge[]): ClientCalculatedSeam[] {
  const nodeMap = new Map(nodes.map(n => [n.id, n]));
  const result: ClientCalculatedSeam[] = [];

  for (const edge of edges) {
    if (!SHEAR_EDGE_TYPES.has(edge.type)) continue;
    const src = nodeMap.get(edge.sourceId);
    const tgt = nodeMap.get(edge.targetId);
    if (!src || !tgt) continue;
    if (!SHEAR_ELIGIBLE_TYPES.has(src.type) || !SHEAR_ELIGIBLE_TYPES.has(tgt.type)) continue;

    const srcTempo =
      src.type === "Applikation" || src.type === "Service" || src.type === "Komponent"
        ? src.tempo || (src.type === "Komponent" ? 24 : 12)
        : 12;
    const tgtTempo =
      tgt.type === "Applikation" || tgt.type === "Service" || tgt.type === "Komponent"
        ? tgt.tempo || (tgt.type === "Komponent" ? 24 : 12)
        : 12;
    const coupling = edge.coupling ?? (
      edge.type === "EXPOSES_SERVICE" ? 0.20 :
      edge.type === "CONSUMES_SERVICE" ? 0.25 :
      edge.type === "COMPOSED_OF" ? 0.30 :
      edge.type === "DEPENDS_ON" ? 0.40 : 0.50
    );
    const delta = Number(Math.abs(Math.log10(srcTempo) - Math.log10(tgtTempo)).toFixed(2));
    const shear = Number((coupling * delta).toFixed(2));

    let seamCategory: SeamCategory = "Integrationsskjuvning";
    if (edge.type === "EXPOSES_SERVICE" || edge.type === "CONSUMES_SERVICE" || src.type === "Service" || tgt.type === "Service") {
      seamCategory = "Kontraktsskjuvning (Glidlager)";
    } else if (edge.type === "DEPENDS_ON" || edge.type === "COMPOSED_OF" || src.type === "Komponent" || tgt.type === "Komponent") {
      seamCategory = "Beroendeskjuvning (Plattform)";
    }

    const kontrakt = edge.kontrakt
      || (tgt.type === "Service" ? (tgt.contractRef || `${tgt.serviceType || "API"}-kontrakt`) :
          edge.type === "COMPOSED_OF" && tgt.type === "Komponent" ? `Intern uppbyggnad (${tgt.componentType || "Komponent"})` :
          tgt.type === "Komponent" ? `Plattformsberoende (${tgt.componentType || "Komponent"})` :
          "Direktkoppling");

    result.push({
      id: edge.id,
      edgeType: edge.type,
      seamCategory,
      sourceId: src.id,
      srcName: src.name,
      srcType: src.type,
      srcTempo,
      targetId: tgt.id,
      tgtName: tgt.name,
      tgtType: tgt.type,
      tgtTempo,
      coupling: Number(coupling.toFixed(2)),
      delta,
      shear,
      kontrakt,
      drag: edge.drag
    });
  }

  return result.sort((a, b) => b.shear - a.shear);
}

export function computeClientCapabilityRealisers(
  capabilityId: string,
  nodes: EANode[],
  edges: EAEdge[]
): { direct: EANode[]; inherited: Array<{ node: EANode; viaCapName: string }> } {
  const nodeMap = new Map(nodes.map(n => [n.id, n]));
  const childrenByParent = new Map<string, Set<string>>();

  for (const n of nodes) {
    if (n.type === "Formaga" && n.parentId) {
      if (!childrenByParent.has(n.parentId)) childrenByParent.set(n.parentId, new Set());
      childrenByParent.get(n.parentId)!.add(n.id);
    }
  }
  for (const e of edges) {
    if (e.type === "CHILD_OF") {
      const child = nodeMap.get(e.sourceId);
      const parent = nodeMap.get(e.targetId);
      if (child?.type === "Formaga" && parent?.type === "Formaga") {
        if (!childrenByParent.has(parent.id)) childrenByParent.set(parent.id, new Set());
        childrenByParent.get(parent.id)!.add(child.id);
      }
    }
  }

  const direct: EANode[] = [];
  const directIds = new Set<string>();
  for (const e of edges) {
    if (e.type === "REALISES" && e.targetId === capabilityId) {
      const src = nodeMap.get(e.sourceId);
      if (src && !directIds.has(src.id)) {
        direct.push(src);
        directIds.add(src.id);
      }
    }
  }

  const descendants: string[] = [];
  const visited = new Set<string>([capabilityId]);
  const queue = Array.from(childrenByParent.get(capabilityId) || []);
  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (visited.has(curr)) continue;
    visited.add(curr);
    descendants.push(curr);
    for (const ch of childrenByParent.get(curr) || []) queue.push(ch);
  }

  const inherited: Array<{ node: EANode; viaCapName: string }> = [];
  const seenInherited = new Set<string>();
  for (const descId of descendants) {
    const descNode = nodeMap.get(descId);
    for (const e of edges) {
      if (e.type === "REALISES" && e.targetId === descId) {
        const src = nodeMap.get(e.sourceId);
        if (src && !directIds.has(src.id) && !seenInherited.has(src.id)) {
          seenInherited.add(src.id);
          inherited.push({ node: src, viaCapName: descNode?.name || descId });
        }
      }
    }
  }

  return { direct, inherited };
}
