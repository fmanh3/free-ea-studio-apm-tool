export const METAMODEL_VERSION = 1 as const;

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

/** Gemensamma livscykel- och klassningsfält (Zon 1–2) */
export interface LifecycleAndClassificationFields {
  tempo?: number; // Förändringstakt τ i månader (Stuart Brand Shearing Layers)
  criticality?: CriticalityLevel;
  techDebt?: CriticalityLevel;
  state?: ArchitectureState;
  action?: TimeAction;
  security?: SecurityClassification;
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
  cloudDomainTag?: string; // ex: "domain:payments-billing" (Entra / GCP / AWS tagg)
  intentionallyCrossDomain?: boolean; // Medvetet områdesoberoende (t.ex. delad plattformskomponent, A8-08)
}

/** Team (Issue #61) */
export interface TeamFields {
  teamType?: "Stream-aligned" | "Platform" | "Enabling" | "Complicated-subsystem";
  slackChannel?: string;
  wikiUrl?: string;
  costCenter?: string;
  department?: string;
  deliveryModel?: string; // Inhouse, Konsult, Hybrid, Offshore, SaaS, PaaS_Cloud, OnPremise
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

/** Information (Issue #63) — äger informationsdomän `domain` */
export interface InformationFields {
  gdpr?: boolean;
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

/** Applikation & Driftsprofil (Issue #66, #95 & #119) */
export interface ApplikationFields {
  aliases?: string[];
  domainId?: string; // Tillhörande Produktområde
  systemOwnerPersonId?: string;
  systemManagerPersonId?: string;
  hostingLocation?: string;
  targetAvailabilitySlo?: string;
  targetLatencyP99Ms?: number;
  serviceWindow?: string;
  operationalStatus?: string;
  decommissionTargetYear?: string;
  annualTcoSek?: number;
  documentationUrl?: string;
  gitRepoUrl?: string;
  subpath?: string;
  defaultBranch?: string;
  ciPipelineUrl?: string;
  primaryLanguage?: string;
  runtimeFramework?: string;
  runtimeEnvironment?: string;
  containerImage?: string;
  deploymentFrequency?: string;
  techDebtDescription?: string;
  sbomArtifactUrl?: string;
  entraAppIds?: string[];
  accessOwnerTeamId?: string;
  ssoStatus?: "VerifiedEntraSso" | "RegisteredNoSso" | "Unlinked";
  credentialExpiryDate?: string;
}

/** Service / Kontrakt / Glidlager (Beslut 1A - Issue #95) */
export interface ServiceFields {
  serviceType?: ServiceType;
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

/** Komponent (Issue #68, #92 & #95) */
export interface KomponentFields {
  componentType?: string;
  vendorOrSource?: string;
  endOfLifeDate?: string;
  eolProductSlug?: string;
  trackLifecycle?: boolean;
  techRadarStatus?: string;
  licenseType?: string;
  hasKnownVulnerabilities?: boolean;
  cveSeverityMax?: string;
  purl?: string;
  hostingEnvironment?: string;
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
  extends LifecycleAndClassificationFields,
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

export interface GraphStoreAdapter {
  getGraph: () => Promise<{ nodes: EANode[]; edges: EAEdge[] }>;
  upsertNode: (node: EANode) => Promise<EANode>;
  deleteNode: (id: string) => Promise<void>;
  upsertEdge: (edge: EAEdge) => Promise<EAEdge>;
  deleteEdge: (id: string) => Promise<void>;
}
