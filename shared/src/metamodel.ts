export const METAMODEL_VERSION = 3 as const;

export const EA_OBJECT_TYPES = [
  "Produktomrade",
  "Formaga",
  "Applikation",
  "Service",
  "Komponent",
  "Integration",
  "Produkt",
  "Information",
  "Team",
  "Leverantor",
  "Person"
] as const;

export type EAObjectType = (typeof EA_OBJECT_TYPES)[number];

export const CRITICALITY_LEVELS = ["Low", "Medium", "High", "Critical"] as const;
export type CriticalityLevel = (typeof CRITICALITY_LEVELS)[number];

export const TIME_ACTIONS = ["Tolerate", "Invest", "Migrate", "Eliminate"] as const;
export type TimeAction = (typeof TIME_ACTIONS)[number];

export const ARCHITECTURE_STATES = ["AsIs", "Transition", "Target"] as const;
export type ArchitectureState = (typeof ARCHITECTURE_STATES)[number];

export const OPERATIONAL_STATES = ["Active", "Inactive", "Closed"] as const;
export type OperationalState = (typeof OPERATIONAL_STATES)[number];

export const LIFECYCLE_STATES = ["Planned", "Live", "Sunset", "Retired"] as const;
export type LifecycleState = (typeof LIFECYCLE_STATES)[number];

export const WORK_STATES = ["NoChange", "Planned", "InProgress", "Blocked"] as const;
export type WorkState = (typeof WORK_STATES)[number];

export const ENVIRONMENT_SCOPES = ["dev", "test", "stage", "prod"] as const;
export type EnvironmentScope = (typeof ENVIRONMENT_SCOPES)[number];

export const SOURCES_OF_TRUTH = [
  "APM",
  "CMDB",
  "Pipeline",
  "Import",
  "Discovery",
  "Manual"
] as const;
export type SourceOfTruth = (typeof SOURCES_OF_TRUTH)[number];

export const EVIDENCE_LEVELS = ["Observed", "Declared", "Inferred"] as const;
export type EvidenceLevel = (typeof EVIDENCE_LEVELS)[number];

export const APPLICATION_TYPES = [
  "API",
  "Worker",
  "Frontend",
  "Batch",
  "Function",
  "ContainerApp",
  "Desktop",
  "Other"
] as const;
export type ApplicationType = (typeof APPLICATION_TYPES)[number];

export const APPLICATION_ROLES = [
  "Business",
  "Workplace",
  "Analytics",
  "Security",
  "Integration"
] as const;
export type ApplicationRole = (typeof APPLICATION_ROLES)[number];

export const DELIVERY_MODELS = [
  "SaaS",
  "CustomBuilt",
  "PurchasedOnPrem",
  "PaaSBased"
] as const;
export type DeliveryModel = (typeof DELIVERY_MODELS)[number];

export const DEPLOY_MODELS = [
  "ContainerApp",
  "ManagedWebApp",
  "ServerlessFunction",
  "VM",
  "StaticWeb",
  "EdgeWorker",
  "SaaS",
  "OnPremServer",
  "Mainframe",
  "DesktopClient",
  "Other"
] as const;
export type DeployModel = (typeof DEPLOY_MODELS)[number];

export const TECHNICAL_CONTROLS = [
  "Full",
  "Shared",
  "ConfigurationOrIntegration",
  "None"
] as const;
export type TechnicalControl = (typeof TECHNICAL_CONTROLS)[number];

export const TECHNICAL_VISIBILITIES = [
  "Full",
  "Limited",
  "DeclaredOnly"
] as const;
export type TechnicalVisibility = (typeof TECHNICAL_VISIBILITIES)[number];

export const SEMANTIC_CLASSIFICATION_STATUSES = [
  "Classified",
  "Derived",
  "NeedsReview"
] as const;
export type SemanticClassificationStatus = (typeof SEMANTIC_CLASSIFICATION_STATUSES)[number];

export const SERVICE_KINDS = [
  "BusinessService",
  "ApplicationService",
  "TechnicalService",
  "SharedPlatformService"
] as const;
export type ServiceKind = (typeof SERVICE_KINDS)[number];

export const SERVICE_TIERS = ["Tier1", "Tier2", "Tier3", "Tier4"] as const;
export type ServiceTier = (typeof SERVICE_TIERS)[number];

export const SLO_CLASSES = ["Gold", "Silver", "Bronze", "Undefined"] as const;
export type SloClass = (typeof SLO_CLASSES)[number];

export const COMPONENT_TYPES = [
  "Language",
  "Runtime",
  "FrameworkLibrary",
  "Tool",
  "PlatformService",
  "ProductModule",
  "Other"
] as const;
export type ComponentType = (typeof COMPONENT_TYPES)[number];

export const SECURITY_CLASSIFICATIONS = ["Public", "Internal", "Confidential", "Restricted"] as const;
export type SecurityClassification = (typeof SECURITY_CLASSIFICATIONS)[number];

export const CONFIDENTIALITY_LEVELS = ["K1", "K2", "K3", "K4"] as const;
export type ConfidentialityLevel = (typeof CONFIDENTIALITY_LEVELS)[number];

export const INTEGRITY_LEVELS = ["R1", "R2", "R3", "R4"] as const;
export type IntegrityLevel = (typeof INTEGRITY_LEVELS)[number];

export const AVAILABILITY_LEVELS = ["T1", "T2", "T3", "T4"] as const;
export type AvailabilityLevel = (typeof AVAILABILITY_LEVELS)[number];

export const SERVICE_TYPES = [
  "REST_API",
  "gRPC",
  "GraphQL",
  "GraphQL_API",
  "SOAP",
  "EventTopic",
  "BatchQueue",
  "MCP_Tool",
  "Webhook",
  "FileTransfer"
] as const;
export type ServiceType = (typeof SERVICE_TYPES)[number];

export const ORGANISATION_TYPES = [
  "Myndighet",
  "Leverantor",
  "Kund",
  "Partner",
  "Koncernintern",
  "Offentlig",
  "Privat"
] as const;
export type OrganisationType = (typeof ORGANISATION_TYPES)[number];

export const CANONICAL_EDGE_TYPES = [
  "REALISES",
  "BELONGS_TO_DOMAIN",
  "BELONGS_TO",
  "EXPOSES_SERVICE",
  "CONSUMES_SERVICE",
  "COMMERCIALIZED_AS",
  "COMPOSED_OF",
  "INTEGRATES",
  "MASTERED_BY",
  "OWNED_BY",
  "OWNS",
  "OPERATES",
  "DEVELOPS",
  "SECURES",
  "SUPPORTS",
  "SUPPLIED_BY",
  "SUPPLIES",
  "MEMBER_OF",
  "EXPOSED_BY",
  "FLOWS_TO",
  "HOLDS_ROLE",
  "CHILD_OF",
  "PARENT_OF",
  "DEPENDS_ON",
  "RUNS_ON_VERSION",
  "HOSTED_ON",
  "TRANSPORTS",
  "MASTER_OF",
  "READS",
  "WRITES",
  "ACCESSES",
  "PERSISTS",
  "BACKS_UP",
  "USES_PRODUCT",
  "OPERATED_BY",
  "DEVELOPED_BY",
  "SECURED_BY",
  "INTEGRATED_BY",
  "SUPPORTED_BY"
] as const;

export type CanonicalEdgeType = (typeof CANONICAL_EDGE_TYPES)[number];
export type EAEdgeType = CanonicalEdgeType;

/** Gemensam proveniens & synkbrygga mot CMDB/upptäcktskällor på alla EA-objekt (ADR 0025) */
export interface ProvenanceFields {
  externalKey?: string;
  sourceOfTruth?: SourceOfTruth;
  sourceRef?: string;
  lastVerifiedAt?: string;
  evidenceLevel?: EvidenceLevel;
  confidence?: number;
}

/** Gemensamma 5 ortogonala LCM-axlar, förändringstakt & klassningsfält på Treklövern (ADR 0025) */
export interface LifecycleAndClassificationFields {
  tempo?: number; // Förändringstakt τ i månader (Stuart Brand Shearing Layers)
  criticality?: CriticalityLevel;
  techDebt?: CriticalityLevel;
  architectureState?: ArchitectureState;
  portfolioAction?: TimeAction;
  operationalState?: OperationalState;
  lifecycleState?: LifecycleState;
  workState?: WorkState;
  decisionRef?: string;
  environmentScope?: EnvironmentScope[];
  commercialProductId?: string;
  actionManualOverride?: boolean;
  stateManualOverride?: boolean;
  lifecycleOverrideReason?: string;
  lifecycleOverrideBy?: string;
  lifecycleOverrideAt?: string;
}

/** Multi-team ansvarsroller (Issue #65) */
export interface MultiTeamRoleFields {
  ownerTeamId?: string;
  developedByTeamId?: string;
  operatedByTeamId?: string;
  securedByTeamId?: string;
  integratedByTeamId?: string;
  supportedByTeamId?: string;
}

/** Produktområde / Domän (Beslut 1B - Issue #99 & Spår C #117) */
export interface ProduktomradeFields {
  parentDomainId?: string;
  domainOwnerPersonId?: string;
  cloudDomainTag?: string; // ex: "domain:payments-billing"
  intentionallyCrossDomain?: boolean; // Medvetet områdesoberoende (t.ex. delad plattformskomponent, A8-08)
}

/** Team (Issue #61) */
export interface TeamFields {
  teamType?: "Stream-aligned" | "Platform" | "Enabling" | "Complicated-subsystem";
  slackChannel?: string;
  wikiUrl?: string;
  costCenter?: string;
  department?: string;
  leadPersonId?: string;
  productOwnerId?: string;
  externalIds?: Record<string, string>;
}

/** Person (Issue #62) */
export interface PersonFields {
  email?: string;
  roleTitle?: string;
  employmentType?: "Anställd" | "Konsult" | "Partner";
  entraId?: string;
  githubUsername?: string;
}

/** Information (Issue #63) — äger informationsdomän `domain` och direkt säkerhetsklass `security` */
export interface InformationFields {
  gdpr?: boolean;
  security?: SecurityClassification;
  dataOwnerPersonId?: string;
  domain?: string; // Informationsdomän / Subdomän. OBS: Leverantörs webbdomän lagras i vendorDomain!
  formatType?: "Structured" | "SemiStructured" | "Unstructured";
  confidentiality?: ConfidentialityLevel;
  integrity?: IntegrityLevel;
  availability?: AvailabilityLevel;
  article9Sensitive?: boolean;
  hasFreeTextFields?: boolean;
  retentionRequirement?: string;
  purgingCapability?: "Automated" | "Manual" | "NotSupported";
  dataResidency?: "EU_EEA" | "ThirdCountry";
  nis2Scope?: boolean;
  rpoHours?: number;
  rtoHours?: number;
  encryptionAtRest?: boolean;
  encryptionInTransit?: boolean;
  auditLoggingRequired?: boolean;
}

/** Applikation & Styrprofil — frikopplad från CMDB-inventariefält (ADR 0025) */
export interface ApplikationFields {
  aliases?: string[];
  domainId?: string; // Tillhörande Produktområde
  systemOwnerPersonId?: string;
  systemManagerPersonId?: string;
  targetAvailabilitySlo?: string;
  targetLatencyP99Ms?: number;
  serviceWindow?: string;
  decommissionTargetYear?: string;
  annualTcoSek?: number;
  documentationUrl?: string;
  techDebtDescription?: string;
  applicationType?: ApplicationType;
  applicationRole?: ApplicationRole;
  deliveryModel?: DeliveryModel;
  deployModel?: DeployModel;
  technicalControl?: TechnicalControl;
  technicalVisibility?: TechnicalVisibility;
  semanticClassificationStatus?: SemanticClassificationStatus;
  classificationComment?: string;
  entraAppIds?: string[];
  accessOwnerTeamId?: string;
  ssoStatus?: "VerifiedEntraSso" | "RegisteredNoSso" | "Unlinked";
  credentialExpiryDate?: string;
}

/** Service / Kontrakt / Glidlager (Beslut 1A & ADR 0025) */
export interface ServiceFields {
  serviceType?: ServiceType;
  serviceKind?: ServiceKind;
  serviceTier?: ServiceTier;
  sloClass?: SloClass;
  owningApplicationId?: string;
  contractRef?: string;
  exposedByAppId?: string;
}

/** Integration (Issue #67 & #93) */
export interface IntegrationFields {
  protocol?: string;
  integrationType?: string;
  integrationPattern?: string;
  dataFormat?: string;
  version?: string;
  hasBreakingChanges?: boolean;
  couplingFactor?: number;
  networkExposure?: string;
  authMethod?: string;
  avgThroughputRps?: number;
  peakThroughputRps?: number;
  initiation?: string;
  implementedIn?: string;
  viaComponentIds?: string[];
}

/** Komponent — logisk återanvändbar styrningsbyggsten (ADR 0006 reviderad & ADR 0025) */
export interface KomponentFields {
  componentType?: ComponentType;
  vendorOrSource?: string;
  endOfLifeDate?: string;
  eolProductSlug?: string;
  trackLifecycle?: boolean;
  techRadarStatus?: string;
  licenseType?: string;
  hasKnownVulnerabilities?: boolean;
  cveSeverityMax?: string;
  sharedConsumerCount?: number;
}

/** Produkt & Leverantör (Issue #69, #93 & #112) — äger leverantörens webbdomän `vendorDomain` */
export interface ProduktAndLeverantorFields {
  vendorId?: string;
  slaAvailability?: string;
  contractUrl?: string;
  externalContractRef?: string;
  productCategory?: string;
  licenseModel?: string;
  supportTier?: string;
  orgNumber?: string;
  organisationType?: OrganisationType;
  countryOfOrigin?: string;
  supplierRiskLevel?: string;
  dpaSigned?: boolean;
  nis2Audited?: boolean;
  isCandidate?: boolean;
  legalName?: string;
  vendorDomain?: string; // Normaliserad webbdomän för Leverantor — separerad från Information.domain
  parentVendorId?: string;
  infraOwnerId?: string;
}

/** Förmåga (Issue #71 & #99) */
export interface FormagaFields {
  level?: number; // 1, 2, 3
  parentId?: string;
  domainCategory?: string;
  strategicType?: string;
  maturityNow?: number;
  maturityTarget?: number;
  businessOwnerPersonId?: string;
  downtimeImpactPerHourSek?: number;
  impactNote?: string;
}

/** Kvalitetssigill & Förvaltning (Spår C - Issue #91) */
export interface QualitySealFields {
  confirmedAt?: string;
  confirmedBy?: string;
  needsReview?: boolean;
  needsReviewReason?: string;
  flaggedBy?: string;
  flaggedAt?: string;
}

export interface EANode
  extends ProvenanceFields,
    LifecycleAndClassificationFields,
    MultiTeamRoleFields,
    ProduktomradeFields,
    TeamFields,
    PersonFields,
    InformationFields,
    ApplikationFields,
    ServiceFields,
    IntegrationFields,
    KomponentFields,
    ProduktAndLeverantorFields,
    FormagaFields,
    QualitySealFields {
  id: string;
  type: EAObjectType;
  name: string;
  description: string;
}

/**
 * Returnerar kanonisk webbdomän för en Leverantor med bakåtkompatibel fallback till äldre `domain`-fält.
 */
export function resolveVendorDomain(
  node: Pick<EANode, "vendorDomain" | "domain"> | undefined | null
): string | undefined {
  if (!node) return undefined;
  return node.vendorDomain || node.domain;
}

export interface EAEdge {
  id: string;
  sourceId: string;
  targetId: string;
  type: CanonicalEdgeType;
  coupling?: number;
  contract?: string; // Kanoniskt engelskt fältnamn (#135)
  move?: string;     // Kanoniskt engelskt fältnamn (#135)
  kontrakt?: string; // Bakåtkompatibelt alias för contract
  drag?: string;     // Bakåtkompatibelt alias för move
  // S/L/Ä kvalificering för informationsåtkomst (Spår C - Issue #90)
  creates?: boolean;
  reads?: boolean;
  updates?: boolean;
  viaComponentIds?: string[];
}

export function resolveEdgeContract(
  edge: Pick<EAEdge, "contract" | "kontrakt"> | undefined | null
): string | undefined {
  if (!edge) return undefined;
  return edge.contract ?? edge.kontrakt;
}

export function resolveEdgeMove(
  edge: Pick<EAEdge, "move" | "drag"> | undefined | null
): string | undefined {
  if (!edge) return undefined;
  return edge.move ?? edge.drag;
}

export interface DerivedSecuritySummary {
  derivedSecurity: SecurityClassification | null;
  derivedConfidentiality: ConfidentialityLevel | null;
  handlesGdpr: boolean;
  hasArticle9: boolean;
  linkedInformationIds: string[];
  linkedInformationNames: string[];
}

const SECURITY_RANK: Record<SecurityClassification, number> = {
  Public: 1,
  Internal: 2,
  Confidential: 3,
  Restricted: 4
};

const CONF_LEVEL_RANK: Record<ConfidentialityLevel, number> = {
  K1: 1,
  K2: 2,
  K3: 3,
  K4: 4
};

const RANK_TO_SECURITY: Record<number, SecurityClassification> = {
  1: "Public",
  2: "Internal",
  3: "Confidential",
  4: "Restricted"
};

const RANK_TO_CONF: Record<number, ConfidentialityLevel> = {
  1: "K1",
  2: "K2",
  3: "K3",
  4: "K4"
};

/**
 * Härleder säkerhetsklassning (high-water-mark) för ett tekniskt objekt strikt från kopplade Information-noder.
 * Returnerar null vid avsaknad av informationskoppling (aldrig uppfunnen Public/K1, ADR 0025).
 */
export function deriveTechnicalObjectSecurity(
  objectId: string,
  nodes: readonly EANode[],
  edges: readonly EAEdge[]
): DerivedSecuritySummary {
  const nodeMap = new Map<string, EANode>(nodes.map(n => [n.id, n]));
  const infoMap = new Map<string, EANode>();
  const integrationIds = new Set<string>();

  for (const e of edges) {
    const otherId = e.sourceId === objectId ? e.targetId : e.targetId === objectId ? e.sourceId : null;
    if (!otherId) continue;
    const other = nodeMap.get(otherId);
    if (!other) continue;
    if (other.type === "Information") {
      infoMap.set(other.id, other);
    } else if (other.type === "Integration") {
      integrationIds.add(other.id);
    }
  }

  // 1-hopp via Integration -> TRANSPORTS / Information
  if (integrationIds.size > 0) {
    for (const e of edges) {
      if (integrationIds.has(e.sourceId)) {
        const tgt = nodeMap.get(e.targetId);
        if (tgt?.type === "Information") infoMap.set(tgt.id, tgt);
      }
      if (integrationIds.has(e.targetId)) {
        const src = nodeMap.get(e.sourceId);
        if (src?.type === "Information") infoMap.set(src.id, src);
      }
    }
  }

  const linkedInfos = Array.from(infoMap.values()).sort((a, b) => a.id.localeCompare(b.id, "en"));
  if (linkedInfos.length === 0) {
    return {
      derivedSecurity: null,
      derivedConfidentiality: null,
      handlesGdpr: false,
      hasArticle9: false,
      linkedInformationIds: [],
      linkedInformationNames: []
    };
  }

  let maxRank = 0;
  let handlesGdpr = false;
  let hasArticle9 = false;

  for (const inf of linkedInfos) {
    if (inf.gdpr) handlesGdpr = true;
    if (inf.article9Sensitive) hasArticle9 = true;
    const secRank = inf.security && inf.security in SECURITY_RANK ? SECURITY_RANK[inf.security] : 0;
    const confRank =
      inf.confidentiality && inf.confidentiality in CONF_LEVEL_RANK
        ? CONF_LEVEL_RANK[inf.confidentiality]
        : 0;
    const gdprFloor = inf.gdpr ? 3 : 0;
    const art9Floor = inf.article9Sensitive ? 4 : 0;
    maxRank = Math.max(maxRank, secRank, confRank, gdprFloor, art9Floor);
  }

  return {
    derivedSecurity: maxRank > 0 ? RANK_TO_SECURITY[maxRank] : null,
    derivedConfidentiality: maxRank > 0 ? RANK_TO_CONF[maxRank] : null,
    handlesGdpr,
    hasArticle9,
    linkedInformationIds: linkedInfos.map(i => i.id),
    linkedInformationNames: linkedInfos.map(i => i.name)
  };
}

export interface GraphStoreAdapter {
  getGraph: () => Promise<{ nodes: EANode[]; edges: EAEdge[] }>;
  upsertNode: (node: EANode) => Promise<EANode>;
  deleteNode: (id: string) => Promise<void>;
  upsertEdge: (edge: EAEdge) => Promise<EAEdge>;
  deleteEdge: (id: string) => Promise<void>;
}
