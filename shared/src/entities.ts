import type {
  ApplicationRole,
  ApplicationType,
  ArchitectureState,
  AvailabilityLevel,
  CapabilityCategory,
  CapabilityPerspective,
  ComponentType,
  ConfidentialityLevel,
  CriticalityLevel,
  DeliveryModel,
  DeployModel,
  EAObjectType,
  EnvironmentScope,
  EvidenceLevel,
  ExceptionDomain,
  ExceptionStatus,
  IntegrityLevel,
  LifecycleState,
  OperationalState,
  OrganisationType,
  ProcessCategory,
  SecurityClassification,
  SemanticClassificationStatus,
  ServiceKind,
  ServiceTier,
  ServiceType,
  SloClass,
  SourceOfTruth,
  TechnicalControl,
  TechnicalVisibility,
  TimeAction,
  WorkState
} from "./metamodel";

/** Gemensam proveniens & synkbrygga mot CMDB/upptäcktskällor på alla EA-objekt (ADR 0025) */
export interface ProvenanceFields {
  externalKey?: string;
  sourceOfTruth?: SourceOfTruth;
  sourceRef?: string;
  lastVerifiedAt?: string;
  evidenceLevel?: EvidenceLevel;
  confidence?: number;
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

/** Spårbar manuell överstyrning av TIME / ArchitectureState (ADR 0026) */
export interface LifecycleOverrideFields {
  architectureState?: ArchitectureState;
  portfolioAction?: TimeAction;
  actionManualOverride?: boolean;
  stateManualOverride?: boolean;
  lifecycleOverrideReason?: string;
  lifecycleOverrideBy?: string;
  lifecycleOverrideAt?: string;
}

/** Gemensamma 5 ortogonala LCM-axlar, förändringstakt & klassningsfält enbart på exekveringsobjekt (ADR 0025, ADR 0027) */
export interface LifecycleAndClassificationFields extends LifecycleOverrideFields {
  tempo?: number; // Förändringstakt τ i månader (Stuart Brand Shearing Layers)
  criticality?: CriticalityLevel;
  techDebt?: CriticalityLevel;
  operationalState?: OperationalState;
  lifecycleState?: LifecycleState;
  workState?: WorkState;
  decisionRef?: string;
  decisionId?: string;
  environmentScope?: EnvironmentScope[];
  commercialProductId?: string;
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

export interface BaseEANodeFields extends ProvenanceFields, QualitySealFields {
  id: string;
  name: string;
  description: string;
}

export interface ProduktomradeNode extends BaseEANodeFields {
  type: "Produktomrade";
  parentDomainId?: string;
  domainOwnerPersonId?: string;
  ownerTeamId?: string;
  cloudDomainTag?: string;
  intentionallyCrossDomain?: boolean;
  costCenter?: string;
  externalIds?: Record<string, string>;
}

export interface FormagaNode extends BaseEANodeFields, LifecycleOverrideFields {
  type: "Formaga";
  perspective?: CapabilityPerspective;
  code?: string;
  level?: number; // Godtyckligt djup 1..N (ADR 0027)
  parentId?: string;
  domainId?: string;
  capabilityCategory?: CapabilityCategory;
  domainCategory?: string;
  strategicType?: string;
  criticality?: CriticalityLevel;
  maturityNow?: number;
  maturityTarget?: number;
  maturityNote?: string;
  isDraft?: boolean;
  businessOwnerPersonId?: string;
  ownerTeamId?: string;
  supportedByTeamId?: string;
  downtimeImpactPerHourSek?: number;
  impactNote?: string;
}

export interface ProcessNode extends BaseEANodeFields {
  type: "Process";
  code?: string;
  processCategory?: ProcessCategory;
  parentProcessId?: string;
  domainId?: string;
  ownerPersonId?: string;
}

export interface InformationNode extends BaseEANodeFields {
  type: "Information";
  parentInformationId?: string;
  gdpr?: boolean | null;
  security?: SecurityClassification;
  dataOwnerPersonId?: string;
  domain?: string; // Informationsdomän / Subdomän (separerad från Leverantor.vendorDomain)
  formatType?: "Structured" | "SemiStructured" | "Unstructured";
  confidentiality?: ConfidentialityLevel;
  integrity?: IntegrityLevel;
  availability?: AvailabilityLevel;
  article9Sensitive?: boolean | null;
  hasFreeTextFields?: boolean | null;
  retentionRequirement?: string;
  purgingCapability?: "Automated" | "Manual" | "NotSupported";
  dataResidency?: "EU_EEA" | "ThirdCountry";
  nis2Scope?: boolean | null;
  rpoHours?: number;
  rtoHours?: number;
  encryptionAtRest?: boolean | null;
  encryptionInTransit?: boolean | null;
  auditLoggingRequired?: boolean | null;
}

export interface AvvikelseNode extends BaseEANodeFields {
  type: "Avvikelse";
  code?: string;
  exceptionDomain?: ExceptionDomain;
  severity?: CriticalityLevel;
  status?: ExceptionStatus;
  expiresAt?: string;
  ownerTeamId?: string;
  approvedByPersonId?: string;
  decisionId?: string;
  remediationPlan?: string;
  affectedObjectIds?: string[];
}

export interface ApplikationNode
  extends BaseEANodeFields,
    LifecycleAndClassificationFields,
    MultiTeamRoleFields {
  type: "Applikation";
  aliases?: string[];
  domainId?: string;
  intentionallyCrossDomain?: boolean;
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

export interface ServiceNode
  extends BaseEANodeFields,
    LifecycleAndClassificationFields,
    MultiTeamRoleFields {
  type: "Service";
  domainId?: string;
  intentionallyCrossDomain?: boolean;
  serviceType?: ServiceType;
  serviceKind?: ServiceKind;
  serviceTier?: ServiceTier;
  sloClass?: SloClass;
  owningApplicationId?: string;
  exposedByAppId?: string;
  contractRef?: string;
  targetAvailabilitySlo?: string;
}

export interface KomponentNode
  extends BaseEANodeFields,
    LifecycleAndClassificationFields,
    MultiTeamRoleFields {
  type: "Komponent";
  domainId?: string;
  intentionallyCrossDomain?: boolean;
  componentType?: ComponentType;
  version?: string;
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

export interface IntegrationNode
  extends BaseEANodeFields,
    LifecycleAndClassificationFields,
    MultiTeamRoleFields {
  type: "Integration";
  domainId?: string;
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

export interface ProduktNode extends BaseEANodeFields, LifecycleOverrideFields {
  type: "Produkt";
  vendorId?: string;
  infraOwnerId?: string;
  serviceVendorIds?: string[];
  ownerTeamId?: string;
  slaAvailability?: string;
  contractUrl?: string;
  externalContractRef?: string;
  productCategory?: string;
  licenseModel?: string;
  supportTier?: string;
  isCandidate?: boolean;
  criticality?: CriticalityLevel;
}

export interface LeverantorNode extends BaseEANodeFields {
  type: "Leverantor";
  legalName?: string;
  vendorDomain?: string;
  /** @deprecated Använd vendorDomain; behålls enbart för läsbakåtkompatibilitet */
  domain?: string;
  parentVendorId?: string;
  infraOwnerId?: string;
  orgNumber?: string;
  organisationType?: OrganisationType;
  countryOfOrigin?: string;
  supplierRiskLevel?: string;
  dpaSigned?: boolean | null;
  nis2Audited?: boolean | null;
  isCandidate?: boolean;
  contractUrl?: string;
  externalContractRef?: string;
}

export interface TeamNode extends BaseEANodeFields {
  type: "Team";
  domainId?: string;
  teamType?: "Stream-aligned" | "Platform" | "Enabling" | "Complicated-subsystem";
  slackChannel?: string;
  wikiUrl?: string;
  costCenter?: string;
  department?: string;
  leadPersonId?: string;
  productOwnerId?: string;
  externalIds?: Record<string, string>;
}

export interface PersonNode extends BaseEANodeFields {
  type: "Person";
  email?: string;
  roleTitle?: string;
  employmentType?: "Anställd" | "Konsult" | "Partner";
  entraId?: string;
  githubUsername?: string;
}

/** Diskriminerad union för alla 13 kanoniska EA-objekttyper (ADR 0027) */
export type EANode =
  | ProduktomradeNode
  | FormagaNode
  | ProcessNode
  | InformationNode
  | AvvikelseNode
  | ApplikationNode
  | ServiceNode
  | KomponentNode
  | IntegrationNode
  | ProduktNode
  | LeverantorNode
  | TeamNode
  | PersonNode;

export type TechnicalEANode = ApplikationNode | ServiceNode | KomponentNode | IntegrationNode;
export type LifecycleEANode = TechnicalEANode | FormagaNode | ProduktNode;
export type TeamOwnedEANode =
  | TechnicalEANode
  | FormagaNode
  | ProduktNode
  | ProduktomradeNode
  | AvvikelseNode;
export type DomainScopedEANode = TechnicalEANode | FormagaNode | ProcessNode | TeamNode;

export type EANodeByType<T extends EAObjectType> = Extract<EANode, { type: T }>;

type DistributiveKeys<T> = T extends unknown ? keyof T : never;
export type EANodeFieldName = DistributiveKeys<EANode> & string;

type UnionPropertyValue<U, K extends PropertyKey> = U extends unknown
  ? K extends keyof U
    ? U[K]
    : never
  : never;

/** Platt utkasttyp enbart för generiska UI-formulärbuffertar och kontraktsmallar */
export type EANodeDraft = {
  [K in EANodeFieldName]?: UnionPropertyValue<EANode, K>;
};

const TECHNICAL_TYPE_SET: ReadonlySet<EAObjectType> = new Set([
  "Applikation",
  "Service",
  "Komponent",
  "Integration"
]);
const LIFECYCLE_TYPE_SET: ReadonlySet<EAObjectType> = new Set([
  "Applikation",
  "Service",
  "Komponent",
  "Integration",
  "Formaga",
  "Produkt"
]);
const TEAM_OWNED_TYPE_SET: ReadonlySet<EAObjectType> = new Set([
  "Applikation",
  "Service",
  "Komponent",
  "Integration",
  "Formaga",
  "Produkt",
  "Produktomrade",
  "Avvikelse"
]);
const DOMAIN_SCOPED_TYPE_SET: ReadonlySet<EAObjectType> = new Set([
  "Applikation",
  "Service",
  "Komponent",
  "Integration",
  "Formaga",
  "Process",
  "Team"
]);

export function isTechnicalEANode(node: EANode | undefined | null): node is TechnicalEANode {
  return Boolean(node && TECHNICAL_TYPE_SET.has(node.type));
}

export function isLifecycleEANode(node: EANode | undefined | null): node is LifecycleEANode {
  return Boolean(node && LIFECYCLE_TYPE_SET.has(node.type));
}

export function isTeamOwnedEANode(node: EANode | undefined | null): node is TeamOwnedEANode {
  return Boolean(node && TEAM_OWNED_TYPE_SET.has(node.type));
}

export function isDomainScopedEANode(node: EANode | undefined | null): node is DomainScopedEANode {
  return Boolean(node && DOMAIN_SCOPED_TYPE_SET.has(node.type));
}

export function isCandidateEANode(node: EANode | undefined | null): boolean {
  return Boolean(node && (node.type === "Produkt" || node.type === "Leverantor") && node.isCandidate === true);
}

const BASE_NODE_FIELD_KEYS = [
  "id",
  "type",
  "name",
  "description",
  "externalKey",
  "sourceOfTruth",
  "sourceRef",
  "lastVerifiedAt",
  "evidenceLevel",
  "confidence",
  "confirmedAt",
  "confirmedBy",
  "needsReview",
  "needsReviewReason",
  "flaggedBy",
  "flaggedAt"
] as const;

const LIFECYCLE_OVERRIDE_FIELD_KEYS = [
  "architectureState",
  "portfolioAction",
  "actionManualOverride",
  "stateManualOverride",
  "lifecycleOverrideReason",
  "lifecycleOverrideBy",
  "lifecycleOverrideAt"
] as const;

const TECHNICAL_LCM_FIELD_KEYS = [
  ...LIFECYCLE_OVERRIDE_FIELD_KEYS,
  "tempo",
  "criticality",
  "techDebt",
  "operationalState",
  "lifecycleState",
  "workState",
  "decisionRef",
  "decisionId",
  "environmentScope",
  "commercialProductId"
] as const;

const MULTI_TEAM_FIELD_KEYS = [
  "ownerTeamId",
  "developedByTeamId",
  "operatedByTeamId",
  "securedByTeamId",
  "integratedByTeamId",
  "supportedByTeamId"
] as const;

const fieldSet = (specificKeys: readonly string[]): ReadonlySet<string> =>
  new Set([...BASE_NODE_FIELD_KEYS, ...specificKeys]);

/** Sluten fältmatris per EAObjectType för körningsvalidering av diskriminerade noder (ADR 0027) */
export const ALLOWED_NODE_FIELDS_BY_TYPE: Record<EAObjectType, ReadonlySet<string>> = {
  Produktomrade: fieldSet([
    "parentDomainId",
    "domainOwnerPersonId",
    "ownerTeamId",
    "cloudDomainTag",
    "intentionallyCrossDomain",
    "costCenter",
    "externalIds"
  ]),
  Formaga: fieldSet([
    ...LIFECYCLE_OVERRIDE_FIELD_KEYS,
    "perspective",
    "code",
    "level",
    "parentId",
    "domainId",
    "capabilityCategory",
    "domainCategory",
    "strategicType",
    "criticality",
    "maturityNow",
    "maturityTarget",
    "maturityNote",
    "isDraft",
    "businessOwnerPersonId",
    "ownerTeamId",
    "supportedByTeamId",
    "downtimeImpactPerHourSek",
    "impactNote"
  ]),
  Process: fieldSet([
    "code",
    "processCategory",
    "parentProcessId",
    "domainId",
    "ownerPersonId"
  ]),
  Information: fieldSet([
    "parentInformationId",
    "gdpr",
    "security",
    "dataOwnerPersonId",
    "domain",
    "formatType",
    "confidentiality",
    "integrity",
    "availability",
    "article9Sensitive",
    "hasFreeTextFields",
    "retentionRequirement",
    "purgingCapability",
    "dataResidency",
    "nis2Scope",
    "rpoHours",
    "rtoHours",
    "encryptionAtRest",
    "encryptionInTransit",
    "auditLoggingRequired"
  ]),
  Avvikelse: fieldSet([
    "code",
    "exceptionDomain",
    "severity",
    "status",
    "expiresAt",
    "ownerTeamId",
    "approvedByPersonId",
    "decisionId",
    "remediationPlan",
    "affectedObjectIds"
  ]),
  Applikation: fieldSet([
    ...TECHNICAL_LCM_FIELD_KEYS,
    ...MULTI_TEAM_FIELD_KEYS,
    "aliases",
    "domainId",
    "intentionallyCrossDomain",
    "systemOwnerPersonId",
    "systemManagerPersonId",
    "targetAvailabilitySlo",
    "targetLatencyP99Ms",
    "serviceWindow",
    "decommissionTargetYear",
    "annualTcoSek",
    "documentationUrl",
    "techDebtDescription",
    "applicationType",
    "applicationRole",
    "deliveryModel",
    "deployModel",
    "technicalControl",
    "technicalVisibility",
    "semanticClassificationStatus",
    "classificationComment",
    "entraAppIds",
    "accessOwnerTeamId",
    "ssoStatus",
    "credentialExpiryDate"
  ]),
  Service: fieldSet([
    ...TECHNICAL_LCM_FIELD_KEYS,
    ...MULTI_TEAM_FIELD_KEYS,
    "domainId",
    "intentionallyCrossDomain",
    "serviceType",
    "serviceKind",
    "serviceTier",
    "sloClass",
    "owningApplicationId",
    "exposedByAppId",
    "contractRef",
    "targetAvailabilitySlo"
  ]),
  Komponent: fieldSet([
    ...TECHNICAL_LCM_FIELD_KEYS,
    ...MULTI_TEAM_FIELD_KEYS,
    "domainId",
    "intentionallyCrossDomain",
    "componentType",
    "version",
    "vendorOrSource",
    "endOfLifeDate",
    "eolProductSlug",
    "trackLifecycle",
    "techRadarStatus",
    "licenseType",
    "hasKnownVulnerabilities",
    "cveSeverityMax",
    "sharedConsumerCount"
  ]),
  Integration: fieldSet([
    ...TECHNICAL_LCM_FIELD_KEYS,
    ...MULTI_TEAM_FIELD_KEYS,
    "domainId",
    "protocol",
    "integrationType",
    "integrationPattern",
    "dataFormat",
    "version",
    "hasBreakingChanges",
    "couplingFactor",
    "networkExposure",
    "authMethod",
    "avgThroughputRps",
    "peakThroughputRps",
    "initiation",
    "implementedIn",
    "viaComponentIds"
  ]),
  Produkt: fieldSet([
    ...LIFECYCLE_OVERRIDE_FIELD_KEYS,
    "vendorId",
    "infraOwnerId",
    "serviceVendorIds",
    "ownerTeamId",
    "slaAvailability",
    "contractUrl",
    "externalContractRef",
    "productCategory",
    "licenseModel",
    "supportTier",
    "isCandidate",
    "criticality"
  ]),
  Leverantor: fieldSet([
    "legalName",
    "vendorDomain",
    "domain",
    "parentVendorId",
    "infraOwnerId",
    "orgNumber",
    "organisationType",
    "countryOfOrigin",
    "supplierRiskLevel",
    "dpaSigned",
    "nis2Audited",
    "isCandidate",
    "contractUrl",
    "externalContractRef"
  ]),
  Team: fieldSet([
    "domainId",
    "teamType",
    "slackChannel",
    "wikiUrl",
    "costCenter",
    "department",
    "leadPersonId",
    "productOwnerId",
    "externalIds"
  ]),
  Person: fieldSet([
    "email",
    "roleTitle",
    "employmentType",
    "entraId",
    "githubUsername"
  ])
};
