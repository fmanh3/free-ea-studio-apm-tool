export type EAObjectType =
  | "Produktomrade"
  | "Formaga"
  | "Applikation"
  | "Service"
  | "Komponent"
  | "Integration"
  | "Produkt"
  | "Information"
  | "Team"
  | "Leverantor"
  | "Person";

export interface EANode {
  id: string;
  type: EAObjectType | string;
  name: string;
  description: string;

  // Grund- och livscykel (Applikation / Service / Komponent / Integration)
  tempo?: number;             // Förändringstakt τ i månader (Stuart Brand Shearing Layers)
  criticality?: string;       // Low, Medium, High, Critical (Förmåga, Applikation, Service, Komponent)
  techDebt?: string;          // Low, Medium, High, Critical (Applikation, Komponent)
  state?: string;             // AsIs, Transition, Target
  action?: string;            // TIME: Tolerate, Invest, Migrate, Eliminate
  security?: string;          // Public, Internal, Confidential, Restricted

  // Multi-team ansvarsroller (Issue #65)
  ownerTeamId?: string;
  developedByTeamId?: string;
  operatedByTeamId?: string;
  securedByTeamId?: string;
  integratedByTeamId?: string;
  supportedByTeamId?: string;

  // Produktområde / Domän (Beslut 1B - Issue #99 & Spår C #117)
  parentDomainId?: string;
  domainOwnerPersonId?: string;
  cloudDomainTag?: string;    // ex: "domain:payments-billing" (Entra / GCP / AWS tagg)
  intentionallyCrossDomain?: boolean; // Medvetet områdesoberoende (t.ex. delad plattformskomponent, A8-08)

  // Team (Issue #61)
  teamType?: "Stream-aligned" | "Platform" | "Enabling" | "Complicated-subsystem";
  slackChannel?: string;
  wikiUrl?: string;
  costCenter?: string;
  department?: string;
  deliveryModel?: string;     // Inhouse, Konsult, Hybrid, Offshore, SaaS, PaaS_Cloud, OnPremise
  leadPersonId?: string;
  productOwnerId?: string;
  externalIds?: Record<string, string>;

  // Person (Issue #62)
  email?: string;
  roleTitle?: string;
  employmentType?: "Anställd" | "Konsult" | "Partner";
  entraId?: string;
  githubUsername?: string;

  // Information (Issue #63)
  gdpr?: boolean;
  dataOwnerPersonId?: string;
  domain?: string;
  formatType?: "Structured" | "SemiStructured" | "Unstructured";
  confidentiality?: "K1" | "K2" | "K3" | "K4";
  integrity?: "R1" | "R2" | "R3" | "R4";
  availability?: "T1" | "T2" | "T3" | "T4";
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

  // Applikation & Driftsprofil (Issue #66 & #95 - ersätter System)
  aliases?: string[];
  domainId?: string;          // Tillhörande Produktområde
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
  // Entra ID & IAM-styrning (Spår D - Issue #119)
  entraAppIds?: string[];
  accessOwnerTeamId?: string;
  ssoStatus?: "VerifiedEntraSso" | "RegisteredNoSso" | "Unlinked";
  credentialExpiryDate?: string;

  // Service / Kontrakt / Glidlager (Beslut 1A - Issue #95)
  serviceType?: "REST_API" | "gRPC" | "GraphQL" | "SOAP" | "EventTopic" | "BatchQueue" | "MCP_Tool" | string;
  contractRef?: string;
  exposedByAppId?: string;

  // Integration (Issue #67 & #93)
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

  // Komponent (Issue #68 & #92 & #95)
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

  // Produkt & Leverantör (Issue #69 & #93)
  vendorId?: string;
  slaAvailability?: string;
  contractUrl?: string;
  externalContractRef?: string;
  productCategory?: string;
  licenseModel?: string;
  supportTier?: string;
  orgNumber?: string;
  organisationType?: "Myndighet" | "Leverantor" | "Kund" | "Partner" | "Koncernintern" | string;
  countryOfOrigin?: string;
  supplierRiskLevel?: string;
  dpaSigned?: boolean;
  nis2Audited?: boolean;
  // Kandidatobjekt, Leverantörsidentitet & Koncern-/Infraberoende (Spår A - Issue #112)
  isCandidate?: boolean;
  legalName?: string;
  parentVendorId?: string;
  infraOwnerId?: string;

  // Förmåga (Issue #71 & #99 - bär affärskritikalitet & avbrottskonsekvens direkt)
  level?: number;             // 1, 2, 3
  parentId?: string;
  domainCategory?: string;
  strategicType?: string;
  maturityNow?: number;
  maturityTarget?: number;
  businessOwnerPersonId?: string;
  downtimeImpactPerHourSek?: number;
  impactNote?: string;

  // Kvalitetssigill & Förvaltning (Spår C - Issue #91)
  confirmedAt?: string;
  confirmedBy?: string;
  needsReview?: boolean;
  needsReviewReason?: string;
  flaggedBy?: string;
  flaggedAt?: string;
}

export interface EAEdge {
  id: string;
  sourceId: string;
  targetId: string;
  type: string;
  coupling?: number;
  kontrakt?: string;
  drag?: string;
  // S/L/Ä kvalificering för informationsåtkomst (Spår C - Issue #90)
  creates?: boolean;
  reads?: boolean;
  updates?: boolean;
  viaComponentIds?: string[];
}

export interface GraphStoreAdapter {
  getGraph: () => Promise<{ nodes: EANode[]; edges: EAEdge[] }>;
  upsertNode: (node: EANode) => Promise<EANode>;
  deleteNode: (id: string) => Promise<void>;
  upsertEdge: (edge: EAEdge) => Promise<EAEdge>;
  deleteEdge: (id: string) => Promise<void>;
}
