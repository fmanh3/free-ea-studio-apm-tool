import type { EANode, EAObjectType, EvidenceLevel, SourceOfTruth } from "../../types/coreTypes";
import { HttpDomainError, OptimisticLockConflictError, type SqlExecutor, toIsoTimestamp } from "../database";

export interface VersionedNodeRecord {
  node: EANode;
  revision: number;
  updatedAt: string;
}

export type FieldKind = "text" | "number" | "boolean" | "timestamptz" | "text_array" | "tri_boolean";

export interface ColumnMapping {
  col: string;
  prop: string;
  kind: FieldKind;
}

export interface TeamRoleColumnSpec {
  prop: string;
  col: string;
  role: "OWNED_BY" | "DEVELOPED_BY" | "OPERATED_BY" | "SECURED_BY" | "INTEGRATED_BY" | "SUPPORTED_BY";
  idPrefix: string;
}

export interface EntityTableSpec {
  objectType: EAObjectType;
  tableName: string;
  columns: readonly ColumnMapping[];
  hasExplicitNullFlags?: boolean;
  teamRoleColumns?: readonly TeamRoleColumnSpec[];
  scalarFkEdgeIdCols?: readonly { fkCol: string; edgeIdCol: string }[];
}

const OVERRIDE_COLS: readonly ColumnMapping[] = [
  { col: "architecture_state", prop: "architectureState", kind: "text" },
  { col: "portfolio_action", prop: "portfolioAction", kind: "text" },
  { col: "action_manual_override", prop: "actionManualOverride", kind: "boolean" },
  { col: "state_manual_override", prop: "stateManualOverride", kind: "boolean" },
  { col: "lifecycle_override_reason", prop: "lifecycleOverrideReason", kind: "text" },
  { col: "lifecycle_override_by", prop: "lifecycleOverrideBy", kind: "text" },
  { col: "lifecycle_override_at", prop: "lifecycleOverrideAt", kind: "timestamptz" }
];

const EXEC_LCM_COLS: readonly ColumnMapping[] = [
  ...OVERRIDE_COLS,
  { col: "commercial_product_id", prop: "commercialProductId", kind: "text" },
  { col: "tempo", prop: "tempo", kind: "number" },
  { col: "criticality", prop: "criticality", kind: "text" },
  { col: "tech_debt", prop: "techDebt", kind: "text" },
  { col: "operational_state", prop: "operationalState", kind: "text" },
  { col: "lifecycle_state", prop: "lifecycleState", kind: "text" },
  { col: "work_state", prop: "workState", kind: "text" },
  { col: "decision_ref", prop: "decisionRef", kind: "text" },
  { col: "decision_id", prop: "decisionId", kind: "text" },
  { col: "environment_scope", prop: "environmentScope", kind: "text_array" }
];

const FULL_MULTI_TEAM_SPECS: readonly TeamRoleColumnSpec[] = [
  { prop: "ownerTeamId", col: "owner_team_id", role: "OWNED_BY", idPrefix: "owned" },
  { prop: "developedByTeamId", col: "developed_by_team_id", role: "DEVELOPED_BY", idPrefix: "dev" },
  { prop: "operatedByTeamId", col: "operated_by_team_id", role: "OPERATED_BY", idPrefix: "op" },
  { prop: "securedByTeamId", col: "secured_by_team_id", role: "SECURED_BY", idPrefix: "sec" },
  { prop: "integratedByTeamId", col: "integrated_by_team_id", role: "INTEGRATED_BY", idPrefix: "int" },
  { prop: "supportedByTeamId", col: "supported_by_team_id", role: "SUPPORTED_BY", idPrefix: "sup" }
];

const MULTI_TEAM_COLS: readonly ColumnMapping[] = FULL_MULTI_TEAM_SPECS.map((s) => ({
  col: s.col,
  prop: s.prop,
  kind: "text"
}));

export const ENTITY_SPEC_BY_TYPE: Record<EAObjectType, EntityTableSpec> = {
  Person: {
    objectType: "Person",
    tableName: "persons",
    columns: [
      { col: "email", prop: "email", kind: "text" },
      { col: "role_title", prop: "roleTitle", kind: "text" },
      { col: "employment_type", prop: "employmentType", kind: "text" },
      { col: "entra_id", prop: "entraId", kind: "text" },
      { col: "github_username", prop: "githubUsername", kind: "text" }
    ]
  },
  Produktomrade: {
    objectType: "Produktomrade",
    tableName: "product_domains",
    columns: [
      { col: "parent_domain_id", prop: "parentDomainId", kind: "text" },
      { col: "domain_owner_person_id", prop: "domainOwnerPersonId", kind: "text" },
      { col: "owner_team_id", prop: "ownerTeamId", kind: "text" },
      { col: "cloud_domain_tag", prop: "cloudDomainTag", kind: "text" },
      { col: "intentionally_cross_domain", prop: "intentionallyCrossDomain", kind: "boolean" },
      { col: "cost_center", prop: "costCenter", kind: "text" }
    ],
    teamRoleColumns: [FULL_MULTI_TEAM_SPECS[0]],
    scalarFkEdgeIdCols: [{ fkCol: "parent_domain_id", edgeIdCol: "parent_edge_id" }]
  },
  Team: {
    objectType: "Team",
    tableName: "teams",
    columns: [
      { col: "domain_id", prop: "domainId", kind: "text" },
      { col: "team_type", prop: "teamType", kind: "text" },
      { col: "slack_channel", prop: "slackChannel", kind: "text" },
      { col: "wiki_url", prop: "wikiUrl", kind: "text" },
      { col: "cost_center", prop: "costCenter", kind: "text" },
      { col: "department", prop: "department", kind: "text" },
      { col: "lead_person_id", prop: "leadPersonId", kind: "text" },
      { col: "product_owner_id", prop: "productOwnerId", kind: "text" }
    ],
    scalarFkEdgeIdCols: [{ fkCol: "domain_id", edgeIdCol: "domain_edge_id" }]
  },
  Leverantor: {
    objectType: "Leverantor",
    tableName: "vendors",
    hasExplicitNullFlags: true,
    columns: [
      { col: "legal_name", prop: "legalName", kind: "text" },
      { col: "vendor_domain", prop: "vendorDomain", kind: "text" },
      { col: "legacy_domain", prop: "domain", kind: "text" },
      { col: "parent_vendor_id", prop: "parentVendorId", kind: "text" },
      { col: "infra_owner_id", prop: "infraOwnerId", kind: "text" },
      { col: "org_number", prop: "orgNumber", kind: "text" },
      { col: "organisation_type", prop: "organisationType", kind: "text" },
      { col: "country_of_origin", prop: "countryOfOrigin", kind: "text" },
      { col: "supplier_risk_level", prop: "supplierRiskLevel", kind: "text" },
      { col: "dpa_signed", prop: "dpaSigned", kind: "tri_boolean" },
      { col: "nis2_audited", prop: "nis2Audited", kind: "tri_boolean" },
      { col: "is_candidate", prop: "isCandidate", kind: "boolean" },
      { col: "contract_url", prop: "contractUrl", kind: "text" },
      { col: "external_contract_ref", prop: "externalContractRef", kind: "text" }
    ],
    scalarFkEdgeIdCols: [{ fkCol: "parent_vendor_id", edgeIdCol: "parent_edge_id" }]
  },
  Produkt: {
    objectType: "Produkt",
    tableName: "products",
    columns: [
      ...OVERRIDE_COLS,
      { col: "vendor_id", prop: "vendorId", kind: "text" },
      { col: "infra_owner_id", prop: "infraOwnerId", kind: "text" },
      { col: "owner_team_id", prop: "ownerTeamId", kind: "text" },
      { col: "sla_availability", prop: "slaAvailability", kind: "text" },
      { col: "contract_url", prop: "contractUrl", kind: "text" },
      { col: "external_contract_ref", prop: "externalContractRef", kind: "text" },
      { col: "product_category", prop: "productCategory", kind: "text" },
      { col: "license_model", prop: "licenseModel", kind: "text" },
      { col: "support_tier", prop: "supportTier", kind: "text" },
      { col: "is_candidate", prop: "isCandidate", kind: "boolean" },
      { col: "criticality", prop: "criticality", kind: "text" }
    ],
    teamRoleColumns: [FULL_MULTI_TEAM_SPECS[0]],
    scalarFkEdgeIdCols: [{ fkCol: "vendor_id", edgeIdCol: "vendor_edge_id" }]
  },
  Formaga: {
    objectType: "Formaga",
    tableName: "capabilities",
    columns: [
      ...OVERRIDE_COLS,
      { col: "code", prop: "code", kind: "text" },
      { col: "perspective", prop: "perspective", kind: "text" },
      { col: "level", prop: "level", kind: "number" },
      { col: "parent_id", prop: "parentId", kind: "text" },
      { col: "domain_id", prop: "domainId", kind: "text" },
      { col: "capability_category", prop: "capabilityCategory", kind: "text" },
      { col: "domain_category", prop: "domainCategory", kind: "text" },
      { col: "strategic_type", prop: "strategicType", kind: "text" },
      { col: "criticality", prop: "criticality", kind: "text" },
      { col: "maturity_now", prop: "maturityNow", kind: "number" },
      { col: "maturity_target", prop: "maturityTarget", kind: "number" },
      { col: "maturity_note", prop: "maturityNote", kind: "text" },
      { col: "is_draft", prop: "isDraft", kind: "boolean" },
      { col: "business_owner_person_id", prop: "businessOwnerPersonId", kind: "text" },
      { col: "owner_team_id", prop: "ownerTeamId", kind: "text" },
      { col: "supported_by_team_id", prop: "supportedByTeamId", kind: "text" },
      { col: "downtime_impact_per_hour_sek", prop: "downtimeImpactPerHourSek", kind: "number" },
      { col: "impact_note", prop: "impactNote", kind: "text" }
    ],
    teamRoleColumns: [FULL_MULTI_TEAM_SPECS[0], FULL_MULTI_TEAM_SPECS[5]],
    scalarFkEdgeIdCols: [
      { fkCol: "parent_id", edgeIdCol: "parent_edge_id" },
      { fkCol: "domain_id", edgeIdCol: "domain_edge_id" }
    ]
  },
  Process: {
    objectType: "Process",
    tableName: "processes",
    columns: [
      { col: "code", prop: "code", kind: "text" },
      { col: "process_category", prop: "processCategory", kind: "text" },
      { col: "parent_process_id", prop: "parentProcessId", kind: "text" },
      { col: "domain_id", prop: "domainId", kind: "text" },
      { col: "owner_person_id", prop: "ownerPersonId", kind: "text" }
    ],
    scalarFkEdgeIdCols: [
      { fkCol: "parent_process_id", edgeIdCol: "parent_edge_id" },
      { fkCol: "domain_id", edgeIdCol: "domain_edge_id" }
    ]
  },
  Information: {
    objectType: "Information",
    tableName: "information_assets",
    hasExplicitNullFlags: true,
    columns: [
      { col: "parent_information_id", prop: "parentInformationId", kind: "text" },
      { col: "information_domain", prop: "domain", kind: "text" },
      { col: "gdpr", prop: "gdpr", kind: "tri_boolean" },
      { col: "security", prop: "security", kind: "text" },
      { col: "data_owner_person_id", prop: "dataOwnerPersonId", kind: "text" },
      { col: "format_type", prop: "formatType", kind: "text" },
      { col: "confidentiality", prop: "confidentiality", kind: "text" },
      { col: "integrity", prop: "integrity", kind: "text" },
      { col: "availability", prop: "availability", kind: "text" },
      { col: "article9_sensitive", prop: "article9Sensitive", kind: "tri_boolean" },
      { col: "has_free_text_fields", prop: "hasFreeTextFields", kind: "tri_boolean" },
      { col: "retention_requirement", prop: "retentionRequirement", kind: "text" },
      { col: "purging_capability", prop: "purgingCapability", kind: "text" },
      { col: "data_residency", prop: "dataResidency", kind: "text" },
      { col: "nis2_scope", prop: "nis2Scope", kind: "tri_boolean" },
      { col: "rpo_hours", prop: "rpoHours", kind: "number" },
      { col: "rto_hours", prop: "rtoHours", kind: "number" },
      { col: "encryption_at_rest", prop: "encryptionAtRest", kind: "tri_boolean" },
      { col: "encryption_in_transit", prop: "encryptionInTransit", kind: "tri_boolean" },
      { col: "audit_logging_required", prop: "auditLoggingRequired", kind: "tri_boolean" }
    ],
    scalarFkEdgeIdCols: [{ fkCol: "parent_information_id", edgeIdCol: "parent_edge_id" }]
  },
  Avvikelse: {
    objectType: "Avvikelse",
    tableName: "architecture_exceptions",
    columns: [
      { col: "code", prop: "code", kind: "text" },
      { col: "exception_domain", prop: "exceptionDomain", kind: "text" },
      { col: "severity", prop: "severity", kind: "text" },
      { col: "status", prop: "status", kind: "text" },
      { col: "expires_at", prop: "expiresAt", kind: "text" },
      { col: "owner_team_id", prop: "ownerTeamId", kind: "text" },
      { col: "approved_by_person_id", prop: "approvedByPersonId", kind: "text" },
      { col: "decision_id", prop: "decisionId", kind: "text" },
      { col: "remediation_plan", prop: "remediationPlan", kind: "text" }
    ],
    teamRoleColumns: [FULL_MULTI_TEAM_SPECS[0]]
  },
  Applikation: {
    objectType: "Applikation",
    tableName: "applications",
    columns: [
      ...EXEC_LCM_COLS,
      ...MULTI_TEAM_COLS,
      { col: "aliases", prop: "aliases", kind: "text_array" },
      { col: "domain_id", prop: "domainId", kind: "text" },
      { col: "intentionally_cross_domain", prop: "intentionallyCrossDomain", kind: "boolean" },
      { col: "system_owner_person_id", prop: "systemOwnerPersonId", kind: "text" },
      { col: "system_manager_person_id", prop: "systemManagerPersonId", kind: "text" },
      { col: "target_availability_slo", prop: "targetAvailabilitySlo", kind: "text" },
      { col: "target_latency_p99_ms", prop: "targetLatencyP99Ms", kind: "number" },
      { col: "service_window", prop: "serviceWindow", kind: "text" },
      { col: "decommission_target_year", prop: "decommissionTargetYear", kind: "text" },
      { col: "annual_tco_sek", prop: "annualTcoSek", kind: "number" },
      { col: "documentation_url", prop: "documentationUrl", kind: "text" },
      { col: "tech_debt_description", prop: "techDebtDescription", kind: "text" },
      { col: "application_type", prop: "applicationType", kind: "text" },
      { col: "application_role", prop: "applicationRole", kind: "text" },
      { col: "delivery_model", prop: "deliveryModel", kind: "text" },
      { col: "deploy_model", prop: "deployModel", kind: "text" },
      { col: "technical_control", prop: "technicalControl", kind: "text" },
      { col: "technical_visibility", prop: "technicalVisibility", kind: "text" },
      { col: "semantic_classification_status", prop: "semanticClassificationStatus", kind: "text" },
      { col: "classification_comment", prop: "classificationComment", kind: "text" },
      { col: "entra_app_ids", prop: "entraAppIds", kind: "text_array" },
      { col: "access_owner_team_id", prop: "accessOwnerTeamId", kind: "text" },
      { col: "sso_status", prop: "ssoStatus", kind: "text" },
      { col: "credential_expiry_date", prop: "credentialExpiryDate", kind: "text" }
    ],
    teamRoleColumns: FULL_MULTI_TEAM_SPECS,
    scalarFkEdgeIdCols: [
      { fkCol: "domain_id", edgeIdCol: "domain_edge_id" },
      { fkCol: "commercial_product_id", edgeIdCol: "commercial_product_edge_id" }
    ]
  },
  Service: {
    objectType: "Service",
    tableName: "services",
    columns: [
      ...EXEC_LCM_COLS,
      ...MULTI_TEAM_COLS,
      { col: "domain_id", prop: "domainId", kind: "text" },
      { col: "intentionally_cross_domain", prop: "intentionallyCrossDomain", kind: "boolean" },
      { col: "service_type", prop: "serviceType", kind: "text" },
      { col: "service_kind", prop: "serviceKind", kind: "text" },
      { col: "service_tier", prop: "serviceTier", kind: "text" },
      { col: "slo_class", prop: "sloClass", kind: "text" },
      { col: "owning_application_id", prop: "owningApplicationId", kind: "text" },
      { col: "exposed_by_app_id", prop: "exposedByAppId", kind: "text" },
      { col: "contract_ref", prop: "contractRef", kind: "text" },
      { col: "target_availability_slo", prop: "targetAvailabilitySlo", kind: "text" }
    ],
    teamRoleColumns: FULL_MULTI_TEAM_SPECS,
    scalarFkEdgeIdCols: [
      { fkCol: "domain_id", edgeIdCol: "domain_edge_id" },
      { fkCol: "commercial_product_id", edgeIdCol: "commercial_product_edge_id" }
    ]
  },
  Komponent: {
    objectType: "Komponent",
    tableName: "components",
    columns: [
      ...EXEC_LCM_COLS,
      ...MULTI_TEAM_COLS,
      { col: "domain_id", prop: "domainId", kind: "text" },
      { col: "intentionally_cross_domain", prop: "intentionallyCrossDomain", kind: "boolean" },
      { col: "component_type", prop: "componentType", kind: "text" },
      { col: "version", prop: "version", kind: "text" },
      { col: "vendor_or_source", prop: "vendorOrSource", kind: "text" },
      { col: "end_of_life_date", prop: "endOfLifeDate", kind: "text" },
      { col: "eol_product_slug", prop: "eolProductSlug", kind: "text" },
      { col: "track_lifecycle", prop: "trackLifecycle", kind: "boolean" },
      { col: "tech_radar_status", prop: "techRadarStatus", kind: "text" },
      { col: "license_type", prop: "licenseType", kind: "text" },
      { col: "has_known_vulnerabilities", prop: "hasKnownVulnerabilities", kind: "boolean" },
      { col: "cve_severity_max", prop: "cveSeverityMax", kind: "text" },
      { col: "shared_consumer_count", prop: "sharedConsumerCount", kind: "number" }
    ],
    teamRoleColumns: FULL_MULTI_TEAM_SPECS,
    scalarFkEdgeIdCols: [
      { fkCol: "domain_id", edgeIdCol: "domain_edge_id" },
      { fkCol: "commercial_product_id", edgeIdCol: "commercial_product_edge_id" }
    ]
  },
  Integration: {
    objectType: "Integration",
    tableName: "integrations",
    columns: [
      ...EXEC_LCM_COLS,
      ...MULTI_TEAM_COLS,
      { col: "domain_id", prop: "domainId", kind: "text" },
      { col: "protocol", prop: "protocol", kind: "text" },
      { col: "integration_type", prop: "integrationType", kind: "text" },
      { col: "integration_pattern", prop: "integrationPattern", kind: "text" },
      { col: "data_format", prop: "dataFormat", kind: "text" },
      { col: "version", prop: "version", kind: "text" },
      { col: "has_breaking_changes", prop: "hasBreakingChanges", kind: "boolean" },
      { col: "coupling_factor", prop: "couplingFactor", kind: "number" },
      { col: "network_exposure", prop: "networkExposure", kind: "text" },
      { col: "auth_method", prop: "authMethod", kind: "text" },
      { col: "avg_throughput_rps", prop: "avgThroughputRps", kind: "number" },
      { col: "peak_throughput_rps", prop: "peakThroughputRps", kind: "number" },
      { col: "initiation", prop: "initiation", kind: "text" },
      { col: "implemented_in", prop: "implementedIn", kind: "text" }
    ],
    teamRoleColumns: FULL_MULTI_TEAM_SPECS,
    scalarFkEdgeIdCols: [
      { fkCol: "domain_id", edgeIdCol: "domain_edge_id" },
      { fkCol: "commercial_product_id", edgeIdCol: "commercial_product_edge_id" }
    ]
  }
};

export interface RawBaseObjectRow extends Record<string, unknown> {
  id: string;
  object_type: EAObjectType;
  name: string;
  description: string;
  external_key: string | null;
  source_of_truth: SourceOfTruth | null;
  source_ref: string | null;
  last_verified_at: unknown;
  evidence_level: EvidenceLevel | null;
  confidence: number | null;
  confirmed_at: unknown;
  confirmed_by: string | null;
  needs_review: boolean | null;
  needs_review_reason: string | null;
  flagged_by: string | null;
  flagged_at: unknown;
  revision: number;
  updated_at: unknown;
}

export function parseTextArray(raw: unknown): string[] | null {
  if (raw === null || raw === undefined) return null;
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item));
  }
  if (typeof raw === "string" && raw.startsWith("{") && raw.endsWith("}")) {
    const inner = raw.slice(1, -1);
    if (!inner) return [];
    return inner.split(",").map((s) => s.replace(/^"(.*)"$/, "$1"));
  }
  return null;
}

interface ChildCollections {
  externalIdsByObject: Map<string, Record<string, string>>;
  viaByIntegration: Map<string, string[]>;
  serviceVendorsByProduct: Map<string, string[]>;
  affectedObjectsByException: Map<string, string[]>;
}

const UNIQUE_CODE_PROPS = new Set(["code"]);

function buildEntityParamValue(rec: Record<string, unknown>, mapping: ColumnMapping): unknown {
  const val = rec[mapping.prop];
  if (val === undefined || val === null) return null;
  if (mapping.kind === "text_array") {
    return Array.isArray(val) ? val.map(String) : null;
  }
  if (mapping.kind === "text" && UNIQUE_CODE_PROPS.has(mapping.prop) && typeof val === "string") {
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return val;
}

export function hydrateCombinedObjectRow(
  base: RawBaseObjectRow,
  entityRow: Record<string, unknown> | undefined,
  collections: ChildCollections
): VersionedNodeRecord {
  const out: Record<string, unknown> = {
    id: base.id,
    type: base.object_type,
    name: base.name,
    description: base.description ?? ""
  };

  if (base.external_key !== null && base.external_key !== undefined) out.externalKey = base.external_key;
  if (base.source_of_truth !== null && base.source_of_truth !== undefined) out.sourceOfTruth = base.source_of_truth;
  if (base.source_ref !== null && base.source_ref !== undefined) out.sourceRef = base.source_ref;
  if (base.last_verified_at !== null && base.last_verified_at !== undefined) {
    out.lastVerifiedAt = toIsoTimestamp(base.last_verified_at);
  }
  if (base.evidence_level !== null && base.evidence_level !== undefined) out.evidenceLevel = base.evidence_level;
  if (base.confidence !== null && base.confidence !== undefined) out.confidence = Number(base.confidence);
  if (base.confirmed_at !== null && base.confirmed_at !== undefined) out.confirmedAt = toIsoTimestamp(base.confirmed_at);
  if (base.confirmed_by !== null && base.confirmed_by !== undefined) out.confirmedBy = base.confirmed_by;
  if (base.needs_review !== null && base.needs_review !== undefined) out.needsReview = Boolean(base.needs_review);
  if (base.needs_review_reason !== null && base.needs_review_reason !== undefined) {
    out.needsReviewReason = base.needs_review_reason;
  }
  if (base.flagged_by !== null && base.flagged_by !== undefined) out.flaggedBy = base.flagged_by;
  if (base.flagged_at !== null && base.flagged_at !== undefined) out.flaggedAt = toIsoTimestamp(base.flagged_at);

  const spec = ENTITY_SPEC_BY_TYPE[base.object_type];
  const explicitNullSet = new Set(
    spec.hasExplicitNullFlags && entityRow ? parseTextArray(entityRow.explicit_null_flags) ?? [] : []
  );

  if (entityRow) {
    for (const mapping of spec.columns) {
      const rawVal = entityRow[mapping.col];
      if (rawVal === null || rawVal === undefined) {
        if (mapping.kind === "tri_boolean" && explicitNullSet.has(mapping.prop)) {
          out[mapping.prop] = null;
        }
        continue;
      }
      if (mapping.kind === "number") {
        out[mapping.prop] = Number(rawVal);
      } else if (mapping.kind === "boolean" || mapping.kind === "tri_boolean") {
        out[mapping.prop] = Boolean(rawVal);
      } else if (mapping.kind === "timestamptz") {
        out[mapping.prop] = toIsoTimestamp(rawVal);
      } else if (mapping.kind === "text_array") {
        const arr = parseTextArray(rawVal);
        if (arr !== null) out[mapping.prop] = arr;
      } else {
        out[mapping.prop] = String(rawVal);
      }
    }
  }

  const extIds = collections.externalIdsByObject.get(base.id);
  if (extIds && Object.keys(extIds).length > 0) {
    out.externalIds = extIds;
  }
  if (base.object_type === "Integration") {
    const via = collections.viaByIntegration.get(base.id);
    if (via && via.length > 0) out.viaComponentIds = via;
  }
  if (base.object_type === "Produkt") {
    const sv = collections.serviceVendorsByProduct.get(base.id);
    if (sv && sv.length > 0) out.serviceVendorIds = sv;
  }
  if (base.object_type === "Avvikelse") {
    const aff = collections.affectedObjectsByException.get(base.id);
    if (aff && aff.length > 0) out.affectedObjectIds = aff;
  }

  return {
    node: out as unknown as EANode,
    revision: Number(base.revision),
    updatedAt: toIsoTimestamp(base.updated_at)
  };
}

async function loadChildCollections(tx: SqlExecutor, ids?: readonly string[]): Promise<ChildCollections> {
  const externalIdsByObject = new Map<string, Record<string, string>>();
  const viaByIntegration = new Map<string, string[]>();
  const serviceVendorsByProduct = new Map<string, string[]>();
  const affectedObjectsByException = new Map<string, string[]>();

  if (ids && ids.length === 0) {
    return { externalIdsByObject, viaByIntegration, serviceVendorsByProduct, affectedObjectsByException };
  }

  const filterClause = (col: string): string => (ids ? `WHERE ${col} = ANY($1::text[])` : "");
  const params = ids ? [[...ids]] : [];

  const [extRes, viaRes, svRes, affRes] = await Promise.all([
    tx.query<{ object_id: string; system_key: string; external_value: string }>(
      `SELECT object_id, system_key, external_value FROM object_external_ids ${filterClause("object_id")} ORDER BY system_key ASC`,
      params
    ),
    tx.query<{ integration_id: string; component_id: string }>(
      `SELECT integration_id, component_id FROM integration_via_components ${filterClause("integration_id")} ORDER BY sort_order ASC, component_id ASC`,
      params
    ),
    tx.query<{ product_id: string; vendor_id: string }>(
      `SELECT product_id, vendor_id FROM product_service_vendors ${filterClause("product_id")} ORDER BY sort_order ASC, id ASC`,
      params
    ),
    tx.query<{ exception_id: string; object_id: string }>(
      `SELECT exception_id, object_id FROM exception_affected_objects ${filterClause("exception_id")} ORDER BY sort_order ASC, id ASC`,
      params
    )
  ]);

  for (const r of extRes.rows) {
    const map = externalIdsByObject.get(r.object_id) ?? {};
    map[r.system_key] = r.external_value;
    externalIdsByObject.set(r.object_id, map);
  }
  for (const r of viaRes.rows) {
    const arr = viaByIntegration.get(r.integration_id) ?? [];
    arr.push(r.component_id);
    viaByIntegration.set(r.integration_id, arr);
  }
  for (const r of svRes.rows) {
    const arr = serviceVendorsByProduct.get(r.product_id) ?? [];
    arr.push(r.vendor_id);
    serviceVendorsByProduct.set(r.product_id, arr);
  }
  for (const r of affRes.rows) {
    const arr = affectedObjectsByException.get(r.exception_id) ?? [];
    arr.push(r.object_id);
    affectedObjectsByException.set(r.exception_id, arr);
  }

  return { externalIdsByObject, viaByIntegration, serviceVendorsByProduct, affectedObjectsByException };
}

const BASE_OBJECT_SELECT = `
  id, object_type, name, description, external_key, source_of_truth, source_ref,
  last_verified_at, evidence_level, confidence, confirmed_at, confirmed_by,
  needs_review, needs_review_reason, flagged_by, flagged_at, revision, updated_at
`;

export async function loadNodesByIds(
  tx: SqlExecutor,
  ids?: readonly string[],
  filterType?: EAObjectType
): Promise<VersionedNodeRecord[]> {
  let baseRes;
  if (ids) {
    if (ids.length === 0) return [];
    baseRes = await tx.query<RawBaseObjectRow>(
      `SELECT ${BASE_OBJECT_SELECT} FROM ea_objects WHERE id = ANY($1::text[]) ORDER BY id ASC`,
      [[...ids]]
    );
  } else if (filterType) {
    baseRes = await tx.query<RawBaseObjectRow>(
      `SELECT ${BASE_OBJECT_SELECT} FROM ea_objects WHERE object_type = $1 ORDER BY id ASC`,
      [filterType]
    );
  } else {
    baseRes = await tx.query<RawBaseObjectRow>(
      `SELECT ${BASE_OBJECT_SELECT} FROM ea_objects ORDER BY id ASC`
    );
  }

  if (baseRes.rows.length === 0) return [];

  const idsByType = new Map<EAObjectType, string[]>();
  for (const row of baseRes.rows) {
    const list = idsByType.get(row.object_type) ?? [];
    list.push(row.id);
    idsByType.set(row.object_type, list);
  }

  const entityRowsById = new Map<string, Record<string, unknown>>();
  const queries: Promise<void>[] = [];
  for (const [objType, typeIds] of idsByType.entries()) {
    const spec = ENTITY_SPEC_BY_TYPE[objType];
    queries.push(
      tx
        .query<Record<string, unknown>>(`SELECT * FROM ${spec.tableName} WHERE id = ANY($1::text[])`, [typeIds])
        .then((res) => {
          for (const row of res.rows) {
            entityRowsById.set(String(row.id), row);
          }
        })
    );
  }

  const [collections] = await Promise.all([
    loadChildCollections(tx, baseRes.rows.map((r) => r.id)),
    ...queries
  ]);

  return baseRes.rows.map((base) => hydrateCombinedObjectRow(base, entityRowsById.get(base.id), collections));
}

export const HIERARCHY_SPEC_BY_TYPE: Partial<
  Record<EAObjectType, { table: string; col: string; prop: string; label: string }>
> = {
  Produktomrade: { table: "product_domains", col: "parent_domain_id", prop: "parentDomainId", label: "produktområdeshierarkin" },
  Formaga: { table: "capabilities", col: "parent_id", prop: "parentId", label: "förmågehierarkin" },
  Process: { table: "processes", col: "parent_process_id", prop: "parentProcessId", label: "processhierarkin" },
  Information: { table: "information_assets", col: "parent_information_id", prop: "parentInformationId", label: "informationshierarkin" },
  Leverantor: { table: "vendors", col: "parent_vendor_id", prop: "parentVendorId", label: "leverantörshierarkin" }
};

export async function assertNoHierarchyCycleInTx(
  tx: SqlExecutor,
  objectType: EAObjectType,
  nodeId: string,
  nextParentId: string | null | undefined,
  batchTypeById?: ReadonlyMap<string, EAObjectType>
): Promise<void> {
  if (!nextParentId) return;
  const spec = HIERARCHY_SPEC_BY_TYPE[objectType];
  if (!spec) return;

  if (nextParentId === nodeId) {
    throw new HttpDomainError(
      409,
      `Cykel upptäckt i ${spec.label}: objekt '${nodeId}' kan inte vara förälder till sig själv.`
    );
  }

  const res = await tx.query<{ id: string }>(
    `WITH RECURSIVE ancestors AS (
       SELECT id, ${spec.col} AS parent_id, ARRAY[id]::TEXT[] AS visited
       FROM ${spec.table}
       WHERE id = $1
       UNION ALL
       SELECT p.id, p.${spec.col} AS parent_id, a.visited || p.id
       FROM ancestors a
       JOIN ${spec.table} p ON p.id = a.parent_id
       WHERE a.parent_id IS NOT NULL
         AND NOT (p.id = ANY(a.visited))
     )
     SELECT id FROM ancestors`,
    [nextParentId]
  );

  if (res.rows.length === 0 && batchTypeById?.get(nextParentId) === objectType) {
    return;
  }

  if (res.rows.some(r => r.id === nodeId)) {
    throw new HttpDomainError(
      409,
      `Cykel upptäckt i ${spec.label}: '${nodeId}' kan inte flyttas under sin egen avkomma '${nextParentId}'.`
    );
  }
}

export async function syncCapabilityLevelsInTx(tx: SqlExecutor): Promise<void> {
  await tx.query(
    `WITH RECURSIVE cap_depths AS (
       SELECT
         c.id,
         CASE WHEN c.parent_id IS NULL THEN GREATEST(COALESCE(c.level, 1), 1) ELSE 1 END AS depth,
         ARRAY[c.id]::TEXT[] AS visited
       FROM capabilities c
       WHERE c.parent_id IS NULL
          OR NOT EXISTS (SELECT 1 FROM capabilities p WHERE p.id = c.parent_id)
       UNION ALL
       SELECT
         ch.id,
         d.depth + 1 AS depth,
         d.visited || ch.id
       FROM cap_depths d
       JOIN capabilities ch ON ch.parent_id = d.id
       WHERE NOT (ch.id = ANY(d.visited))
     )
     UPDATE capabilities cap
     SET level = cd.depth
     FROM cap_depths cd
     WHERE cap.id = cd.id
       AND cap.level IS DISTINCT FROM cd.depth`
  );
}

export async function upsertValidatedNodeInTx(
  tx: SqlExecutor,
  node: EANode,
  expectedRevision?: number,
  batchTypeById?: ReadonlyMap<string, EAObjectType>
): Promise<VersionedNodeRecord> {
  const existingBase = await tx.query<{ object_type: EAObjectType; revision: number }>(
    "SELECT object_type, revision FROM ea_objects WHERE id = $1",
    [node.id]
  );
  const currentRow = existingBase.rows[0] ?? null;

  if (expectedRevision !== undefined) {
    const actualRevision = currentRow ? Number(currentRow.revision) : null;
    if (actualRevision === null && expectedRevision !== 0) {
      throw new OptimisticLockConflictError("ea_node", node.id, expectedRevision, null);
    }
    if (actualRevision !== null && actualRevision !== expectedRevision) {
      throw new OptimisticLockConflictError("ea_node", node.id, expectedRevision, actualRevision);
    }
  }

  if (currentRow && currentRow.object_type !== node.type) {
    throw new Error(
      `CTI-typfel: objekt '${node.id}' är redan registrerat som '${currentRow.object_type}' och kan inte bytas till '${node.type}'.`
    );
  }

  const hierarchySpec = HIERARCHY_SPEC_BY_TYPE[node.type];
  if (hierarchySpec) {
    const rawParent = (node as unknown as Record<string, unknown>)[hierarchySpec.prop];
    const nextParentId = typeof rawParent === "string" && rawParent.trim().length > 0 ? rawParent.trim() : undefined;
    await assertNoHierarchyCycleInTx(tx, node.type, node.id, nextParentId, batchTypeById);
  }

  const spec = ENTITY_SPEC_BY_TYPE[node.type];
  const prevTeamIds = new Map<string, string | null>();
  if (currentRow && spec.teamRoleColumns && spec.teamRoleColumns.length > 0) {
    const cols = spec.teamRoleColumns.map((t) => t.col).join(", ");
    const prevRes = await tx.query<Record<string, string | null>>(
      `SELECT ${cols} FROM ${spec.tableName} WHERE id = $1`,
      [node.id]
    );
    if (prevRes.rows[0]) {
      for (const tc of spec.teamRoleColumns) {
        prevTeamIds.set(tc.col, prevRes.rows[0][tc.col] ?? null);
      }
    }
  }

  const baseRes = await tx.query<RawBaseObjectRow>(
    `INSERT INTO ea_objects (
       id, object_type, name, description, external_key, source_of_truth, source_ref,
       last_verified_at, evidence_level, confidence,
       confirmed_at, confirmed_by, needs_review, needs_review_reason, flagged_by, flagged_at,
       revision, updated_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz, $9, $10, $11::timestamptz, $12, $13, $14, $15, $16::timestamptz, 1, NOW())
     ON CONFLICT (id) DO UPDATE SET
       name = EXCLUDED.name,
       description = EXCLUDED.description,
       external_key = EXCLUDED.external_key,
       source_of_truth = EXCLUDED.source_of_truth,
       source_ref = EXCLUDED.source_ref,
       last_verified_at = EXCLUDED.last_verified_at,
       evidence_level = EXCLUDED.evidence_level,
       confidence = EXCLUDED.confidence,
       confirmed_at = EXCLUDED.confirmed_at,
       confirmed_by = EXCLUDED.confirmed_by,
       needs_review = EXCLUDED.needs_review,
       needs_review_reason = EXCLUDED.needs_review_reason,
       flagged_by = EXCLUDED.flagged_by,
       flagged_at = EXCLUDED.flagged_at,
       revision = ea_objects.revision + 1,
       updated_at = NOW()
     RETURNING ${BASE_OBJECT_SELECT}`,
    [
      node.id,
      node.type,
      node.name,
      node.description ?? "",
      node.externalKey ?? null,
      node.sourceOfTruth ?? null,
      node.sourceRef ?? null,
      node.lastVerifiedAt ?? null,
      node.evidenceLevel ?? null,
      node.confidence ?? null,
      node.confirmedAt ?? null,
      node.confirmedBy ?? null,
      node.needsReview ?? null,
      node.needsReviewReason ?? null,
      node.flaggedBy ?? null,
      node.flaggedAt ?? null
    ]
  );

  const nodeRec = node as unknown as Record<string, unknown>;
  const insertCols = ["id", "object_type", ...spec.columns.map((c) => c.col)];
  const placeholders = ["$1", "$2"];
  const params: unknown[] = [node.id, node.type];
  let idx = 3;

  for (const mapping of spec.columns) {
    if (mapping.kind === "timestamptz") placeholders.push(`$${idx}::timestamptz`);
    else if (mapping.kind === "text_array") placeholders.push(`$${idx}::text[]`);
    else placeholders.push(`$${idx}`);
    params.push(buildEntityParamValue(nodeRec, mapping));
    idx += 1;
  }

  if (spec.hasExplicitNullFlags) {
    insertCols.push("explicit_null_flags");
    placeholders.push(`$${idx}::text[]`);
    const nullFlags = spec.columns
      .filter((c) => c.kind === "tri_boolean" && nodeRec[c.prop] === null)
      .map((c) => c.prop);
    params.push(nullFlags);
    idx += 1;
  }

  const updateAssignments = spec.columns.map((c) => `${c.col} = EXCLUDED.${c.col}`);
  if (spec.hasExplicitNullFlags) {
    updateAssignments.push("explicit_null_flags = EXCLUDED.explicit_null_flags");
  }
  for (const fkSpec of spec.scalarFkEdgeIdCols ?? []) {
    updateAssignments.push(
      `${fkSpec.edgeIdCol} = CASE WHEN ${spec.tableName}.${fkSpec.fkCol} IS NOT DISTINCT FROM EXCLUDED.${fkSpec.fkCol} THEN ${spec.tableName}.${fkSpec.edgeIdCol} ELSE NULL END`
    );
  }

  const entitySql =
    updateAssignments.length > 0
      ? `INSERT INTO ${spec.tableName} (${insertCols.join(", ")})
         VALUES (${placeholders.join(", ")})
         ON CONFLICT (id) DO UPDATE SET ${updateAssignments.join(", ")}
         RETURNING *`
      : `INSERT INTO ${spec.tableName} (${insertCols.join(", ")})
         VALUES (${placeholders.join(", ")})
         ON CONFLICT (id) DO NOTHING
         RETURNING *`;

  let entityRes = await tx.query<Record<string, unknown>>(entitySql, params);
  if (entityRes.rows.length === 0) {
    entityRes = await tx.query<Record<string, unknown>>(`SELECT * FROM ${spec.tableName} WHERE id = $1`, [node.id]);
  }
  if (node.type === "Formaga") {
    await syncCapabilityLevelsInTx(tx);
    entityRes = await tx.query<Record<string, unknown>>(`SELECT * FROM capabilities WHERE id = $1`, [node.id]);
  }

  // Sync discrete child collections & scalar team roles
  if (node.type === "Produktomrade" || node.type === "Team") {
    await tx.query("DELETE FROM object_external_ids WHERE object_id = $1", [node.id]);
    const entries = node.externalIds ? Object.entries(node.externalIds) : [];
    for (const [k, v] of entries) {
      await tx.query(
        `INSERT INTO object_external_ids (object_id, object_type, system_key, external_value)
         VALUES ($1, $2, $3, $4)`,
        [node.id, node.type, k, String(v)]
      );
    }
  } else if (node.type === "Integration") {
    await tx.query("DELETE FROM integration_via_components WHERE integration_id = $1", [node.id]);
    const viaIds = node.viaComponentIds ?? [];
    for (let i = 0; i < viaIds.length; i += 1) {
      await tx.query(
        `INSERT INTO integration_via_components (integration_id, component_id, sort_order)
         VALUES ($1, $2, $3)
         ON CONFLICT (integration_id, component_id) DO UPDATE SET sort_order = EXCLUDED.sort_order`,
        [node.id, viaIds[i], i]
      );
    }
  } else if (node.type === "Produkt") {
    const svIds = node.serviceVendorIds ?? [];
    if (svIds.length === 0) {
      await tx.query("DELETE FROM product_service_vendors WHERE product_id = $1", [node.id]);
    } else {
      await tx.query("DELETE FROM product_service_vendors WHERE product_id = $1 AND NOT (vendor_id = ANY($2::text[]))", [
        node.id,
        svIds
      ]);
      for (let i = 0; i < svIds.length; i += 1) {
        const vid = svIds[i];
        await tx.query(
          `INSERT INTO product_service_vendors (id, product_id, vendor_id, sort_order)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (product_id, vendor_id) DO UPDATE SET sort_order = EXCLUDED.sort_order, updated_at = NOW()`,
          [`edge-${node.id}-sv-${vid}`, node.id, vid, i]
        );
      }
    }
  } else if (node.type === "Avvikelse") {
    const affIds = node.affectedObjectIds ?? [];
    if (affIds.length === 0) {
      await tx.query("DELETE FROM exception_affected_objects WHERE exception_id = $1", [node.id]);
    } else {
      await tx.query(
        "DELETE FROM exception_affected_objects WHERE exception_id = $1 AND NOT (object_id = ANY($2::text[]))",
        [node.id, affIds]
      );
      for (let i = 0; i < affIds.length; i += 1) {
        const targetId = affIds[i];
        const objRes = await tx.query<{ object_type: EAObjectType }>(
          "SELECT object_type FROM ea_objects WHERE id = $1",
          [targetId]
        );
        const targetType = objRes.rows[0]?.object_type ?? batchTypeById?.get(targetId);
        if (!targetType) {
          throw new Error(`Avvikelse '${node.id}' refererar till okänt målobjekt '${targetId}'.`);
        }
        await tx.query(
          `INSERT INTO exception_affected_objects (id, exception_id, object_id, object_type, sort_order)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (exception_id, object_id) DO UPDATE SET sort_order = EXCLUDED.sort_order, updated_at = NOW()`,
          [`edge-${node.id}-applies-${targetId}`, node.id, targetId, targetType, i]
        );
      }
    }
  }

  for (const tc of spec.teamRoleColumns ?? []) {
    const prevTeamId = prevTeamIds.get(tc.col) ?? null;
    const rawNext = nodeRec[tc.prop];
    const nextTeamId = typeof rawNext === "string" && rawNext.length > 0 ? rawNext : null;
    if (prevTeamId && prevTeamId !== nextTeamId) {
      await tx.query(
        `DELETE FROM object_team_roles
         WHERE object_id = $1 AND team_id = $2 AND role = $3 AND direction = 'object_to_team'`,
        [node.id, prevTeamId, tc.role]
      );
    }
    if (nextTeamId) {
      await tx.query(
        `INSERT INTO object_team_roles (id, object_id, object_type, team_id, role, direction)
         VALUES ($1, $2, $3, $4, $5, 'object_to_team')
         ON CONFLICT (object_id, team_id, role, direction) DO NOTHING`,
        [`edge-${node.id}-${tc.idPrefix}-${nextTeamId}`, node.id, node.type, nextTeamId, tc.role]
      );
    }
  }

  const collections = await loadChildCollections(tx, [node.id]);
  return hydrateCombinedObjectRow(baseRes.rows[0], entityRes.rows[0], collections);
}
