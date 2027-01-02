import crypto from "crypto";
import zlib from "zlib";
import {
  ALLOWED_NODE_FIELDS_BY_TYPE,
  type CustomRequirementRecord,
  type EAEdge,
  type EANode,
  type EAObjectType,
  type InitiativeRecord,
  type LibraryRequirement,
  METAMODEL_VERSION,
  type ProcurementRecord,
  type RequirementLibraryVersion,
  type ScenarioRecord,
  type StoredCellAssessment,
  type StudioCanvasNode,
  isContainerCanvasNodeKind,
  isInitiativeScopeAnchorType,
  normalizeLocalChangeStatus,
  normalizePageReviewStatus,
  normalizeStudioArchitectureState,
  normalizeStudioCanvasNode,
  resolveCanvasNodeApmObjectId
} from "../../../shared";
import {
  HttpDomainError,
  type SqlDatabase,
  type SqlExecutor,
  bindTransactionAsDatabase,
  parseJsonColumn,
  toIsoTimestamp
} from "./database";
import { checkDatabaseReadiness } from "./migrator";
import { createGraphRepo } from "./repos/graphRepo";
import { parseTextArray } from "./repos/graphRepoNodes";
import {
  createPortfolioRepo,
  type PortfolioObsolescenceRecord,
  type PortfolioReplacementCandidateRecord
} from "./repos/portfolioRepo";
import { createTransformationRepo } from "./repos/transformationRepo";

export const SNAPSHOT_FORMAT = "free-apm-portable-snapshot-v2" as const;
export const LEGACY_SNAPSHOT_FORMAT_V1 = "free-apm-portable-snapshot-v1" as const;
export type PortableSnapshotFormat = typeof SNAPSHOT_FORMAT | typeof LEGACY_SNAPSHOT_FORMAT_V1;

export const SNAPSHOT_SESSION_EXCLUDED_TABLES = [
  "user_sessions",
  "ws_tickets",
  "broker_ticket_nonces"
] as const;

export const IAM_SNAPSHOT_TABLES = [
  "iam_access_policy",
  "iam_roles",
  "iam_role_groups",
  "iam_users"
] as const;

export const SNAPSHOT_EXCLUDED_TABLES = [
  ...SNAPSHOT_SESSION_EXCLUDED_TABLES,
  ...IAM_SNAPSHOT_TABLES
] as const;
const MAX_DECOMPRESSED_SNAPSHOT_BYTES = 100 * 1024 * 1024;

type ColumnKind = "scalar" | "jsonb" | "timestamptz" | "bytea" | "text_array";

interface SnapshotColumnSpec {
  name: string;
  kind: ColumnKind;
}

interface SnapshotTableSpec {
  name: string;
  orderBy: string;
  columns: readonly SnapshotColumnSpec[];
  selfReferencingParentColumn?: string;
  serialSequenceColumn?: string;
}

const c = (name: string, kind: ColumnKind = "scalar"): SnapshotColumnSpec => ({ name, kind });

const OVERRIDE_SNAP_COLS: readonly SnapshotColumnSpec[] = [
  c("architecture_state"),
  c("portfolio_action"),
  c("action_manual_override"),
  c("state_manual_override"),
  c("lifecycle_override_reason"),
  c("lifecycle_override_by"),
  c("lifecycle_override_at", "timestamptz")
];

const EXEC_LCM_SNAP_COLS: readonly SnapshotColumnSpec[] = [
  ...OVERRIDE_SNAP_COLS,
  c("commercial_product_id"),
  c("commercial_product_edge_id"),
  c("tempo"),
  c("criticality"),
  c("tech_debt"),
  c("operational_state"),
  c("lifecycle_state"),
  c("work_state"),
  c("decision_ref"),
  c("decision_id"),
  c("environment_scope", "text_array")
];

const MULTI_TEAM_SNAP_COLS: readonly SnapshotColumnSpec[] = [
  c("owner_team_id"),
  c("developed_by_team_id"),
  c("operated_by_team_id"),
  c("secured_by_team_id"),
  c("integrated_by_team_id"),
  c("supported_by_team_id")
];

const GOVERNANCE_SPECS: readonly SnapshotTableSpec[] = [
  {
    name: "proposals",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("proposal_category"),
      c("proposal_kind"),
      c("batch_id"),
      c("dedup_key"),
      c("status"),
      c("agent_source"),
      c("confidence"),
      c("payload", "jsonb"),
      c("reviewed_by"),
      c("reviewed_by_email"),
      c("reviewed_at", "timestamptz"),
      c("review_comment"),
      c("revision"),
      c("created_at", "timestamptz"),
      c("updated_at", "timestamptz")
    ]
  },
  {
    name: "ignored_dedup_keys",
    orderBy: "dedup_key ASC",
    columns: [c("dedup_key"), c("ignored_by"), c("reason"), c("created_at", "timestamptz")]
  },
  {
    name: "audit_events",
    orderBy: "created_at ASC, id ASC",
    columns: [
      c("id"),
      c("event_type"),
      c("entity_type"),
      c("entity_id"),
      c("actor_name"),
      c("actor_email"),
      c("auth_method"),
      c("source"),
      c("payload", "jsonb"),
      c("created_at", "timestamptz")
    ]
  }
];

const LEGACY_ZONE4_SPECS_V1: readonly SnapshotTableSpec[] = [
  {
    name: "initiatives",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("name"),
      c("level"),
      c("parent_initiative_id"),
      c("status"),
      c("owner_team_id"),
      c("payload", "jsonb"),
      c("revision"),
      c("created_at", "timestamptz"),
      c("updated_at", "timestamptz")
    ]
  },
  {
    name: "initiative_impacts",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("initiative_id"),
      c("object_id"),
      c("object_name"),
      c("object_type"),
      c("change_type"),
      c("payload", "jsonb"),
      c("updated_at", "timestamptz")
    ]
  },
  {
    name: "scenarios",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("name"),
      c("description"),
      c("status"),
      c("payload", "jsonb"),
      c("revision"),
      c("created_at", "timestamptz"),
      c("updated_at", "timestamptz")
    ]
  },
  {
    name: "requirement_libraries",
    orderBy: "version_number ASC",
    columns: [
      c("version_number"),
      c("version_label"),
      c("published_at", "timestamptz"),
      c("published_by"),
      c("change_summary"),
      c("requirements", "jsonb")
    ]
  },
  {
    name: "custom_requirements",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("initiative_id"),
      c("area"),
      c("title"),
      c("requirement_text"),
      c("must_or_should"),
      c("delivery_forms", "jsonb"),
      c("created_by"),
      c("created_at", "timestamptz")
    ]
  },
  {
    name: "procurements",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("initiative_id"),
      c("title"),
      c("type"),
      c("kravurval_state"),
      c("library_version_number"),
      c("payload", "jsonb"),
      c("revision"),
      c("created_at", "timestamptz"),
      c("updated_at", "timestamptz")
    ]
  },
  {
    name: "assessments",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("procurement_id"),
      c("decision_id"),
      c("option_id"),
      c("requirement_id"),
      c("varde"),
      c("lage"),
      c("payload", "jsonb"),
      c("revision"),
      c("updated_at", "timestamptz")
    ]
  },
  {
    name: "market_soundings",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("procurement_id"),
      c("decision_id"),
      c("option_name"),
      c("vendor_name"),
      c("vendor_domain"),
      c("status"),
      c("payload", "jsonb"),
      c("created_at", "timestamptz")
    ]
  }
];

const ZONE4_SPECS_V2: readonly SnapshotTableSpec[] = [
  {
    name: "decisions",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("title"),
      c("question"),
      c("decision_scope"),
      c("status"),
      c("decided_option_id"),
      c("decided_by"),
      c("decided_at", "timestamptz"),
      c("rationale"),
      c("revision"),
      c("created_at", "timestamptz"),
      c("updated_at", "timestamptz")
    ]
  },
  {
    name: "decision_options",
    orderBy: "decision_id ASC, sort_order ASC, id ASC",
    columns: [
      c("id"),
      c("decision_id"),
      c("name"),
      c("delivery_form"),
      c("summary"),
      c("estimated_tco_sek_per_year"),
      c("estimated_months"),
      c("vendor_id"),
      c("target_object_id"),
      c("is_recommended"),
      c("is_approved"),
      c("conflict_affected"),
      c("is_reference"),
      c("sort_order")
    ]
  },
  {
    name: "decision_option_objects",
    orderBy: "option_id ASC, sort_order ASC, object_id ASC",
    columns: [c("option_id"), c("object_id"), c("object_type"), c("role_note"), c("sort_order")]
  },
  {
    name: "decision_capabilities",
    orderBy: "decision_id ASC, capability_id ASC",
    columns: [c("decision_id"), c("capability_id")]
  },
  {
    name: "decision_criteria",
    orderBy: "decision_id ASC, sort_order ASC, criterion_key ASC",
    columns: [c("decision_id"), c("criterion_key"), c("name"), c("sort_order")]
  },
  {
    name: "decision_option_scores",
    orderBy: "option_id ASC, criterion_key ASC",
    columns: [c("option_id"), c("decision_id"), c("criterion_key"), c("score"), c("rationale")]
  },
  {
    name: "scenarios",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("name"),
      c("description"),
      c("background"),
      c("status"),
      c("revision"),
      c("created_at", "timestamptz"),
      c("updated_at", "timestamptz")
    ]
  },
  {
    name: "scenario_decisions",
    orderBy: "scenario_id ASC, sort_order ASC, decision_id ASC",
    columns: [c("scenario_id"), c("decision_id"), c("sort_order")]
  },
  {
    name: "scenario_affected_systems",
    orderBy: "scenario_id ASC, sort_order ASC, system_name ASC",
    columns: [c("scenario_id"), c("system_name"), c("sort_order")]
  },
  {
    name: "initiatives",
    orderBy: "id ASC",
    selfReferencingParentColumn: "parent_initiative_id",
    columns: [
      c("id"),
      c("name"),
      c("level"),
      c("parent_initiative_id"),
      c("description"),
      c("effect_goals"),
      c("status"),
      c("start_quarter"),
      c("end_quarter"),
      c("owner_team_id"),
      c("primary_decision_id"),
      c("selected_option_id"),
      c("p25_status"),
      c("p25_reviewer_person_id"),
      c("p25_reviewer_name"),
      c("p25_decided_at", "timestamptz"),
      c("p25_comment"),
      c("revision"),
      c("created_at", "timestamptz"),
      c("updated_at", "timestamptz")
    ]
  },
  {
    name: "initiative_decisions",
    orderBy: "initiative_id ASC, sort_order ASC, decision_id ASC",
    columns: [c("initiative_id"), c("decision_id"), c("sort_order")]
  },
  {
    name: "initiative_steps",
    orderBy: "initiative_id ASC, sort_order ASC, id ASC",
    columns: [
      c("id"),
      c("initiative_id"),
      c("sort_order"),
      c("title"),
      c("description"),
      c("status"),
      c("start_date"),
      c("target_date"),
      c("ea_board_page_id"),
      c("created_at", "timestamptz"),
      c("updated_at", "timestamptz")
    ]
  },
  {
    name: "initiative_scope_anchors",
    orderBy: "initiative_id ASC, sort_order ASC, anchor_id ASC",
    columns: [c("initiative_id"), c("anchor_id"), c("anchor_type"), c("sort_order")]
  },
  {
    name: "initiative_impacts",
    orderBy: "initiative_id ASC, sort_order ASC, id ASC",
    columns: [
      c("id"),
      c("initiative_id"),
      c("step_id"),
      c("option_id"),
      c("object_id"),
      c("object_name"),
      c("object_type"),
      c("change_type"),
      c("replaces_object_id"),
      c("has_mastership_change"),
      c("information_id"),
      c("rationale"),
      c("sort_order"),
      c("updated_at", "timestamptz")
    ]
  },
  {
    name: "initiative_impact_categories",
    orderBy: "impact_id ASC, sort_order ASC, category ASC",
    columns: [c("impact_id"), c("category"), c("sort_order")]
  },
  {
    name: "initiative_impact_options",
    orderBy: "impact_id ASC, sort_order ASC, option_id ASC",
    columns: [c("impact_id"), c("option_id"), c("sort_order")]
  },
  {
    name: "initiative_roles",
    orderBy: "initiative_id ASC, sort_order ASC, id ASC",
    columns: [
      c("id"),
      c("initiative_id"),
      c("person_id"),
      c("person_name"),
      c("role"),
      c("conflict_declared"),
      c("conflict_note"),
      c("sort_order")
    ]
  },
  {
    name: "initiative_library_selections",
    orderBy: "initiative_id ASC, sort_order ASC, req_id ASC",
    columns: [c("initiative_id"), c("req_id"), c("sort_order")]
  },
  {
    name: "frozen_requirement_baselines",
    orderBy: "initiative_id ASC, baseline_version ASC",
    columns: [
      c("id"),
      c("initiative_id"),
      c("baseline_version"),
      c("frozen_at", "timestamptz"),
      c("frozen_by"),
      c("delivery_form"),
      c("library_version_number"),
      c("sha256_hash")
    ]
  },
  {
    name: "frozen_baseline_items",
    orderBy: "baseline_id ASC, sort_order ASC",
    columns: [
      c("baseline_id"),
      c("sort_order"),
      c("req_id"),
      c("source_type"),
      c("area"),
      c("title"),
      c("requirement_text"),
      c("must_or_should"),
      c("rationale_or_origin")
    ]
  },
  {
    name: "document_links",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("title"),
      c("document_kind"),
      c("url"),
      c("initiative_id"),
      c("decision_id"),
      c("added_by"),
      c("added_at", "timestamptz")
    ]
  },
  {
    name: "requirement_library_versions",
    orderBy: "version_number ASC",
    columns: [
      c("version_number"),
      c("version_label"),
      c("published_at", "timestamptz"),
      c("published_by"),
      c("change_summary")
    ]
  },
  {
    name: "library_requirements",
    orderBy: "version_number ASC, sort_order ASC, req_id ASC",
    columns: [
      c("version_number"),
      c("req_id"),
      c("area"),
      c("title"),
      c("requirement_text"),
      c("must_or_should"),
      c("weight"),
      c("plan_dependency"),
      c("previous_req_id"),
      c("delivery_forms", "text_array"),
      c("equivalents", "text_array"),
      c("ai_screenable"),
      c("verification_evidence"),
      c("ai_prompt_hint"),
      c("disqualifying_if_missing"),
      c("sort_order")
    ]
  },
  {
    name: "custom_requirements",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("initiative_id"),
      c("area"),
      c("title"),
      c("requirement_text"),
      c("must_or_should"),
      c("status"),
      c("catalog_req_id"),
      c("weight"),
      c("plan_dependency"),
      c("delivery_forms", "text_array"),
      c("created_by"),
      c("created_at", "timestamptz")
    ]
  },
  {
    name: "procurements",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("initiative_id"),
      c("title"),
      c("type"),
      c("description"),
      c("created_at", "timestamptz"),
      c("created_by"),
      c("library_version_number"),
      c("stayed_at_version_before"),
      c("version_decision_rationale"),
      c("kravurval_state"),
      c("frozen_at", "timestamptz"),
      c("frozen_by"),
      c("reviewed_at", "timestamptz"),
      c("reviewed_by"),
      c("go_no_go_decision_id"),
      c("val_decision_id"),
      c("revision"),
      c("updated_at", "timestamptz")
    ]
  },
  {
    name: "procurement_scope_impacts",
    orderBy: "procurement_id ASC, sort_order ASC, impact_id ASC",
    columns: [c("procurement_id"), c("impact_id"), c("sort_order")]
  },
  {
    name: "procurement_scope_capabilities",
    orderBy: "procurement_id ASC, sort_order ASC, capability_id ASC",
    columns: [c("procurement_id"), c("capability_id"), c("sort_order")]
  },
  {
    name: "procurement_requirements",
    orderBy: "procurement_id ASC, sort_order ASC, id ASC",
    columns: [
      c("id"),
      c("procurement_id"),
      c("sort_order"),
      c("source"),
      c("req_key"),
      c("title"),
      c("sheet"),
      c("area"),
      c("requirement_text"),
      c("catalog_typ"),
      c("typ"),
      c("typ_changed"),
      c("typ_motivering"),
      c("comment_text"),
      c("is_driver"),
      c("acceptance_criterion")
    ]
  },
  {
    name: "procurement_reviewed_objects",
    orderBy: "procurement_id ASC, sort_order ASC, object_id ASC",
    columns: [
      c("procurement_id"),
      c("object_id"),
      c("object_name"),
      c("object_type"),
      c("trigger_reason"),
      c("added_at", "timestamptz"),
      c("sort_order")
    ]
  },
  {
    name: "procurement_events",
    orderBy: "procurement_id ASC, sort_order ASC, id ASC",
    columns: [
      c("id"),
      c("procurement_id"),
      c("sort_order"),
      c("event_at", "timestamptz"),
      c("event_name"),
      c("actor"),
      c("source"),
      c("comment_text")
    ]
  },
  {
    name: "assessments",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("procurement_id"),
      c("decision_id"),
      c("option_id"),
      c("reviewed_object_id"),
      c("requirement_id"),
      c("varde"),
      c("lage"),
      c("atgard"),
      c("motivering"),
      c("bedomd_av"),
      c("bedomd_at", "timestamptz"),
      c("bekraftad_av"),
      c("bekraftad_at", "timestamptz"),
      c("nya_belagg_efter_bekraftelse"),
      c("revision"),
      c("updated_at", "timestamptz")
    ]
  },
  {
    name: "assessment_evidences",
    orderBy: "assessment_id ASC, sort_order ASC, id ASC",
    columns: [
      c("id"),
      c("assessment_id"),
      c("sort_order"),
      c("varde"),
      c("kalla"),
      c("citat"),
      c("url"),
      c("datum"),
      c("konfidens"),
      c("ursprung"),
      c("kallklass"),
      c("registered_at", "timestamptz")
    ]
  },
  {
    name: "market_soundings",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("procurement_id"),
      c("decision_id"),
      c("option_name"),
      c("vendor_name"),
      c("legal_name"),
      c("vendor_domain"),
      c("parent_vendor_id"),
      c("infra_owner_id"),
      c("status"),
      c("note"),
      c("source_url"),
      c("assessment_count"),
      c("created_at", "timestamptz")
    ]
  }
];

const EA_STUDIO_SPECS_V1: readonly SnapshotTableSpec[] = [
  {
    name: "folders",
    orderBy: "id ASC",
    selfReferencingParentColumn: "parent_id",
    columns: [
      c("id"),
      c("name"),
      c("parent_id"),
      c("sort_order"),
      c("props", "jsonb"),
      c("created_at", "timestamptz"),
      c("updated_at", "timestamptz")
    ]
  },
  {
    name: "boards",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("folder_id"),
      c("name"),
      c("description"),
      c("pages", "jsonb"),
      c("props", "jsonb"),
      c("yjs_state", "bytea"),
      c("revision"),
      c("created_at", "timestamptz"),
      c("updated_at", "timestamptz")
    ]
  },
  {
    name: "page_versions",
    orderBy: "board_id ASC, page_id ASC, version_number ASC",
    columns: [
      c("id"),
      c("board_id"),
      c("page_id"),
      c("version_number"),
      c("page_name"),
      c("label"),
      c("saved_by"),
      c("saved_at", "timestamptz"),
      c("revision"),
      c("nodes", "jsonb"),
      c("edges", "jsonb")
    ]
  },
  {
    name: "yjs_room_updates",
    orderBy: "seq ASC",
    serialSequenceColumn: "seq",
    columns: [c("seq"), c("room_key"), c("instance_id"), c("update_bytes", "bytea"), c("created_at", "timestamptz")]
  }
];

const EA_STUDIO_SPECS_V2: readonly SnapshotTableSpec[] = [
  {
    name: "folders",
    orderBy: "id ASC",
    selfReferencingParentColumn: "parent_id",
    columns: [
      c("id"),
      c("name"),
      c("parent_id"),
      c("sort_order"),
      c("created_at", "timestamptz"),
      c("updated_at", "timestamptz")
    ]
  },
  {
    name: "boards",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("folder_id"),
      c("name"),
      c("description"),
      c("created_by"),
      c("revision"),
      c("created_at", "timestamptz"),
      c("updated_at", "timestamptz")
    ]
  },
  {
    name: "board_pages",
    orderBy: "board_id ASC, sort_order ASC, id ASC",
    columns: [
      c("id"),
      c("board_id"),
      c("sort_order"),
      c("name"),
      c("description"),
      c("architecture_state"),
      c("review_status"),
      c("default_lens"),
      c("default_lens_parameter_id"),
      c("default_lens_option_id"),
      c("viewport", "jsonb"),
      c("nodes", "jsonb"),
      c("edges", "jsonb"),
      c("revision"),
      c("created_at", "timestamptz"),
      c("updated_at", "timestamptz")
    ]
  },
  {
    name: "board_page_elements",
    orderBy: "page_id ASC, canvas_node_id ASC",
    columns: [
      c("id"),
      c("page_id"),
      c("canvas_node_id"),
      c("node_kind"),
      c("label"),
      c("apm_object_id"),
      c("apm_object_type"),
      c("local_change_status")
    ]
  },
  {
    name: "page_versions",
    orderBy: "board_id ASC, page_id ASC, version_number ASC",
    columns: [
      c("id"),
      c("board_id"),
      c("page_id"),
      c("version_number"),
      c("page_name"),
      c("label"),
      c("saved_by"),
      c("saved_at", "timestamptz"),
      c("revision"),
      c("nodes", "jsonb"),
      c("edges", "jsonb")
    ]
  },
  {
    name: "yjs_room_updates",
    orderBy: "seq ASC",
    serialSequenceColumn: "seq",
    columns: [
      c("seq"),
      c("room_key"),
      c("board_id"),
      c("page_id"),
      c("instance_id"),
      c("update_bytes", "bytea"),
      c("created_at", "timestamptz")
    ]
  }
];

/**
 * Topologically ordered CTI v4 domain tables for lossless PostgreSQL backup & restore (v2).
 * Excludes transient auth/WS state (`user_sessions`, `ws_tickets`, `broker_ticket_nonces`) per ADR 0021/0023.
 */
const CTI_CORE_AND_PORTFOLIO_SPECS_V2: readonly SnapshotTableSpec[] = [
  {
    name: "ea_objects",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("object_type"),
      c("name"),
      c("description"),
      c("external_key"),
      c("source_of_truth"),
      c("source_ref"),
      c("last_verified_at", "timestamptz"),
      c("evidence_level"),
      c("confidence"),
      c("confirmed_at", "timestamptz"),
      c("confirmed_by"),
      c("needs_review"),
      c("needs_review_reason"),
      c("flagged_by"),
      c("flagged_at", "timestamptz"),
      c("revision"),
      c("created_at", "timestamptz"),
      c("updated_at", "timestamptz")
    ]
  },
  {
    name: "persons",
    orderBy: "id ASC",
    columns: [c("id"), c("object_type"), c("email"), c("role_title"), c("employment_type"), c("entra_id"), c("github_username")]
  },
  {
    name: "vendors",
    orderBy: "id ASC",
    selfReferencingParentColumn: "parent_vendor_id",
    columns: [
      c("id"),
      c("object_type"),
      c("legal_name"),
      c("vendor_domain"),
      c("legacy_domain"),
      c("parent_vendor_id"),
      c("parent_edge_id"),
      c("infra_owner_id"),
      c("org_number"),
      c("organisation_type"),
      c("country_of_origin"),
      c("supplier_risk_level"),
      c("dpa_signed"),
      c("nis2_audited"),
      c("is_candidate"),
      c("contract_url"),
      c("external_contract_ref"),
      c("explicit_null_flags", "text_array")
    ]
  },
  {
    name: "product_domains",
    orderBy: "id ASC",
    selfReferencingParentColumn: "parent_domain_id",
    columns: [
      c("id"),
      c("object_type"),
      c("parent_domain_id"),
      c("parent_edge_id"),
      c("domain_owner_person_id"),
      c("owner_team_id"),
      c("cloud_domain_tag"),
      c("intentionally_cross_domain"),
      c("cost_center")
    ]
  },
  {
    name: "teams",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("object_type"),
      c("domain_id"),
      c("domain_edge_id"),
      c("team_type"),
      c("slack_channel"),
      c("wiki_url"),
      c("cost_center"),
      c("department"),
      c("lead_person_id"),
      c("product_owner_id")
    ]
  },
  {
    name: "products",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("object_type"),
      c("vendor_id"),
      c("vendor_edge_id"),
      c("infra_owner_id"),
      c("owner_team_id"),
      c("sla_availability"),
      c("contract_url"),
      c("external_contract_ref"),
      c("product_category"),
      c("license_model"),
      c("support_tier"),
      c("is_candidate"),
      c("criticality"),
      ...OVERRIDE_SNAP_COLS
    ]
  },
  {
    name: "capabilities",
    orderBy: "id ASC",
    selfReferencingParentColumn: "parent_id",
    columns: [
      c("id"),
      c("object_type"),
      c("code"),
      c("perspective"),
      c("level"),
      c("parent_id"),
      c("parent_edge_id"),
      c("domain_id"),
      c("domain_edge_id"),
      c("capability_category"),
      c("domain_category"),
      c("strategic_type"),
      c("criticality"),
      c("maturity_now"),
      c("maturity_target"),
      c("maturity_note"),
      c("is_draft"),
      c("business_owner_person_id"),
      c("owner_team_id"),
      c("supported_by_team_id"),
      c("downtime_impact_per_hour_sek"),
      c("impact_note"),
      ...OVERRIDE_SNAP_COLS
    ]
  },
  {
    name: "processes",
    orderBy: "id ASC",
    selfReferencingParentColumn: "parent_process_id",
    columns: [
      c("id"),
      c("object_type"),
      c("code"),
      c("process_category"),
      c("parent_process_id"),
      c("parent_edge_id"),
      c("domain_id"),
      c("domain_edge_id"),
      c("owner_person_id")
    ]
  },
  {
    name: "information_assets",
    orderBy: "id ASC",
    selfReferencingParentColumn: "parent_information_id",
    columns: [
      c("id"),
      c("object_type"),
      c("parent_information_id"),
      c("parent_edge_id"),
      c("information_domain"),
      c("gdpr"),
      c("security"),
      c("data_owner_person_id"),
      c("format_type"),
      c("confidentiality"),
      c("integrity"),
      c("availability"),
      c("article9_sensitive"),
      c("has_free_text_fields"),
      c("retention_requirement"),
      c("purging_capability"),
      c("data_residency"),
      c("nis2_scope"),
      c("rpo_hours"),
      c("rto_hours"),
      c("encryption_at_rest"),
      c("encryption_in_transit"),
      c("audit_logging_required"),
      c("explicit_null_flags", "text_array")
    ]
  },
  {
    name: "architecture_exceptions",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("object_type"),
      c("code"),
      c("exception_domain"),
      c("severity"),
      c("status"),
      c("expires_at"),
      c("owner_team_id"),
      c("approved_by_person_id"),
      c("decision_id"),
      c("remediation_plan")
    ]
  },
  {
    name: "applications",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("object_type"),
      c("aliases", "text_array"),
      c("domain_id"),
      c("domain_edge_id"),
      c("intentionally_cross_domain"),
      c("system_owner_person_id"),
      c("system_manager_person_id"),
      c("target_availability_slo"),
      c("target_latency_p99_ms"),
      c("service_window"),
      c("decommission_target_year"),
      c("annual_tco_sek"),
      c("documentation_url"),
      c("tech_debt_description"),
      c("application_type"),
      c("application_role"),
      c("delivery_model"),
      c("deploy_model"),
      c("technical_control"),
      c("technical_visibility"),
      c("semantic_classification_status"),
      c("classification_comment"),
      c("entra_app_ids", "text_array"),
      c("access_owner_team_id"),
      c("sso_status"),
      c("credential_expiry_date"),
      ...EXEC_LCM_SNAP_COLS,
      ...MULTI_TEAM_SNAP_COLS
    ]
  },
  {
    name: "services",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("object_type"),
      c("domain_id"),
      c("domain_edge_id"),
      c("intentionally_cross_domain"),
      c("service_type"),
      c("service_kind"),
      c("service_tier"),
      c("slo_class"),
      c("owning_application_id"),
      c("exposed_by_app_id"),
      c("contract_ref"),
      c("target_availability_slo"),
      ...EXEC_LCM_SNAP_COLS,
      ...MULTI_TEAM_SNAP_COLS
    ]
  },
  {
    name: "components",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("object_type"),
      c("domain_id"),
      c("domain_edge_id"),
      c("intentionally_cross_domain"),
      c("component_type"),
      c("version"),
      c("vendor_or_source"),
      c("end_of_life_date"),
      c("eol_product_slug"),
      c("track_lifecycle"),
      c("tech_radar_status"),
      c("license_type"),
      c("has_known_vulnerabilities"),
      c("cve_severity_max"),
      c("shared_consumer_count"),
      ...EXEC_LCM_SNAP_COLS,
      ...MULTI_TEAM_SNAP_COLS
    ]
  },
  {
    name: "integrations",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("object_type"),
      c("domain_id"),
      c("domain_edge_id"),
      c("protocol"),
      c("integration_type"),
      c("integration_pattern"),
      c("data_format"),
      c("version"),
      c("has_breaking_changes"),
      c("coupling_factor"),
      c("network_exposure"),
      c("auth_method"),
      c("avg_throughput_rps"),
      c("peak_throughput_rps"),
      c("initiation"),
      c("implemented_in"),
      ...EXEC_LCM_SNAP_COLS,
      ...MULTI_TEAM_SNAP_COLS
    ]
  },
  {
    name: "object_external_ids",
    orderBy: "object_id ASC, system_key ASC",
    columns: [c("object_id"), c("object_type"), c("system_key"), c("external_value")]
  },
  {
    name: "integration_via_components",
    orderBy: "integration_id ASC, sort_order ASC, component_id ASC",
    columns: [c("integration_id"), c("component_id"), c("sort_order")]
  },
  {
    name: "product_service_vendors",
    orderBy: "product_id ASC, sort_order ASC, id ASC",
    columns: [
      c("id"),
      c("product_id"),
      c("vendor_id"),
      c("sort_order"),
      c("coupling"),
      c("contract"),
      c("move"),
      c("revision"),
      c("created_at", "timestamptz"),
      c("updated_at", "timestamptz")
    ]
  },
  {
    name: "exception_affected_objects",
    orderBy: "exception_id ASC, sort_order ASC, id ASC",
    columns: [
      c("id"),
      c("exception_id"),
      c("object_id"),
      c("object_type"),
      c("sort_order"),
      c("coupling"),
      c("contract"),
      c("move"),
      c("revision"),
      c("created_at", "timestamptz"),
      c("updated_at", "timestamptz")
    ]
  },
  {
    name: "capability_realisations",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("capability_id"),
      c("realiser_id"),
      c("realiser_type"),
      c("unmapped_source_name"),
      c("coupling"),
      c("contract"),
      c("move"),
      c("note"),
      c("revision"),
      c("created_at", "timestamptz"),
      c("updated_at", "timestamptz")
    ]
  },
  {
    name: "process_links",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("process_id"),
      c("target_id"),
      c("target_type"),
      c("relation_kind"),
      c("coupling"),
      c("contract"),
      c("move"),
      c("creates"),
      c("reads"),
      c("updates"),
      c("revision"),
      c("created_at", "timestamptz"),
      c("updated_at", "timestamptz")
    ]
  },
  {
    name: "information_handlings",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("actor_id"),
      c("actor_type"),
      c("information_id"),
      c("relation_type"),
      c("direction"),
      c("coupling"),
      c("contract"),
      c("move"),
      c("creates"),
      c("reads"),
      c("updates"),
      c("revision"),
      c("created_at", "timestamptz"),
      c("updated_at", "timestamptz")
    ]
  },
  {
    name: "information_handling_via_components",
    orderBy: "handling_id ASC, sort_order ASC, component_id ASC",
    columns: [c("handling_id"), c("component_id"), c("sort_order")]
  },
  {
    name: "object_team_roles",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("object_id"),
      c("object_type"),
      c("team_id"),
      c("role"),
      c("direction"),
      c("coupling"),
      c("contract"),
      c("move"),
      c("revision"),
      c("created_at", "timestamptz"),
      c("updated_at", "timestamptz")
    ]
  },
  {
    name: "team_memberships",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("person_id"),
      c("team_id"),
      c("relation_type"),
      c("role_label"),
      c("coupling"),
      c("contract"),
      c("move"),
      c("revision"),
      c("created_at", "timestamptz"),
      c("updated_at", "timestamptz")
    ]
  },
  {
    name: "architecture_relations",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("source_id"),
      c("source_type"),
      c("target_id"),
      c("target_type"),
      c("relation_type"),
      c("coupling"),
      c("contract"),
      c("move"),
      c("creates"),
      c("reads"),
      c("updates"),
      c("revision"),
      c("created_at", "timestamptz"),
      c("updated_at", "timestamptz")
    ]
  },
  {
    name: "architecture_relation_via_components",
    orderBy: "relation_id ASC, sort_order ASC, component_id ASC",
    columns: [c("relation_id"), c("component_id"), c("sort_order")]
  },
  {
    name: "quality_seals",
    orderBy: "node_id ASC",
    columns: [
      c("node_id"),
      c("status"),
      c("confirmed_by"),
      c("confirmed_by_email"),
      c("confirmed_at", "timestamptz"),
      c("needs_review"),
      c("needs_review_reason"),
      c("flagged_by"),
      c("flagged_at", "timestamptz"),
      c("updated_at", "timestamptz")
    ]
  },
  {
    name: "quality_exceptions",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("object_id"),
      c("object_type"),
      c("exception_scope"),
      c("reason"),
      c("registered_by"),
      c("registered_at", "timestamptz"),
      c("review_by")
    ]
  },
  {
    name: "technical_relation_reviews",
    orderBy: "object_id ASC",
    columns: [c("object_id"), c("object_type"), c("fingerprint"), c("reviewed_by"), c("reviewed_at", "timestamptz"), c("note")]
  },
  {
    name: "lifecycle_records",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("component_id"),
      c("component_name"),
      c("eol_product_slug"),
      c("version_cycle"),
      c("full_version"),
      c("release_date"),
      c("eol_date"),
      c("extended_support_date"),
      c("lts"),
      c("source"),
      c("last_synced_at", "timestamptz"),
      c("updated_at", "timestamptz")
    ]
  },
  {
    name: "object_component_versions",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("object_id"),
      c("object_type"),
      c("component_id"),
      c("version_id"),
      c("replacement_target_id"),
      c("notes"),
      c("updated_at", "timestamptz")
    ]
  },
  {
    name: "horizon_signals",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("title"),
      c("category"),
      c("severity"),
      c("source_name"),
      c("source_url"),
      c("published_at"),
      c("target_keywords", "text_array"),
      c("summary"),
      c("recommended_action"),
      c("alert_status"),
      c("acknowledged_by"),
      c("acknowledged_at", "timestamptz"),
      c("acknowledged_note"),
      c("created_at", "timestamptz"),
      c("updated_at", "timestamptz")
    ]
  },
  {
    name: "portfolio_obsolescence",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("name"),
      c("category"),
      c("version"),
      c("eol_date"),
      c("status"),
      c("suggested_upgrade"),
      c("updated_at", "timestamptz")
    ]
  },
  {
    name: "obsolescence_affected_objects",
    orderBy: "obsolescence_id ASC, sort_order ASC, system_id ASC",
    columns: [c("obsolescence_id"), c("sort_order"), c("system_id"), c("system_name")]
  },
  {
    name: "replacement_analyses",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("target_object_id"),
      c("name"),
      c("domain"),
      c("current_cost_sek"),
      c("tech_debt_years"),
      c("criticality"),
      c("replacement_object_id"),
      c("replacement_system_name"),
      c("target_cost_sek"),
      c("status"),
      c("rationale"),
      c("updated_at", "timestamptz")
    ]
  }
];

export const SNAPSHOT_TABLE_SPECS: readonly SnapshotTableSpec[] = [
  ...CTI_CORE_AND_PORTFOLIO_SPECS_V2,
  ...GOVERNANCE_SPECS,
  ...EA_STUDIO_SPECS_V2,
  ...ZONE4_SPECS_V2
];

const IAM_SNAPSHOT_TABLE_SPECS: readonly SnapshotTableSpec[] = [
  {
    name: "iam_roles",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("name"),
      c("description"),
      c("app_scope"),
      c("permissions", "jsonb"),
      c("is_system"),
      c("created_at", "timestamptz"),
      c("updated_at", "timestamptz")
    ]
  },
  {
    name: "iam_role_groups",
    orderBy: "id ASC",
    columns: [
      c("id"),
      c("name"),
      c("description"),
      c("role_ids", "jsonb"),
      c("is_system"),
      c("created_at", "timestamptz"),
      c("updated_at", "timestamptz")
    ]
  },
  {
    name: "iam_access_policy",
    orderBy: "id ASC",
    columns: [c("id"), c("access_mode"), c("default_group_id"), c("updated_by"), c("updated_at", "timestamptz")]
  },
  {
    name: "iam_users",
    orderBy: "email ASC",
    columns: [
      c("email"),
      c("display_name"),
      c("status"),
      c("is_root"),
      c("is_env_bootstrapped_root"),
      c("group_ids", "jsonb"),
      c("direct_role_ids", "jsonb"),
      c("invited_by"),
      c("invited_at", "timestamptz"),
      c("last_login_at", "timestamptz"),
      c("created_at", "timestamptz"),
      c("updated_at", "timestamptz")
    ]
  }
];

const LEGACY_SNAPSHOT_TABLE_SPECS_V1: readonly SnapshotTableSpec[] = [
  {
    name: "ea_nodes",
    orderBy: "id ASC",
    columns: [c("id"), c("type"), c("name"), c("description"), c("props", "jsonb"), c("revision"), c("created_at", "timestamptz"), c("updated_at", "timestamptz")]
  },
  {
    name: "ea_edges",
    orderBy: "id ASC",
    columns: [
      c("id"), c("source_id"), c("target_id"), c("type"), c("coupling"), c("contract"), c("move"),
      c("creates"), c("reads"), c("updates"), c("via_component_ids", "jsonb"), c("props", "jsonb"),
      c("revision"), c("created_at", "timestamptz"), c("updated_at", "timestamptz")
    ]
  },
  {
    name: "quality_seals",
    orderBy: "node_id ASC",
    columns: [
      c("node_id"), c("status"), c("confirmed_by"), c("confirmed_by_email"), c("confirmed_at", "timestamptz"),
      c("needs_review"), c("needs_review_reason"), c("flagged_by"), c("flagged_at", "timestamptz"), c("updated_at", "timestamptz")
    ]
  },
  {
    name: "technical_relation_reviews",
    orderBy: "object_id ASC",
    columns: [c("object_id"), c("object_type"), c("fingerprint"), c("reviewed_by"), c("reviewed_at", "timestamptz"), c("note")]
  },
  {
    name: "lifecycle_records",
    orderBy: "id ASC",
    columns: [
      c("id"), c("component_id"), c("component_name"), c("eol_product_slug"), c("version_cycle"),
      c("full_version"), c("release_date"), c("eol_date"), c("extended_support_date"), c("lts"),
      c("source"), c("last_synced_at", "timestamptz"), c("updated_at", "timestamptz")
    ]
  },
  {
    name: "replacements",
    orderBy: "id ASC",
    columns: [c("id"), c("app_id"), c("component_id"), c("version_id"), c("replacement_target_id"), c("notes"), c("updated_at", "timestamptz")]
  },
  {
    name: "horizon_signals",
    orderBy: "id ASC",
    columns: [
      c("id"), c("title"), c("category"), c("severity"), c("source_name"), c("source_url"), c("published_at"),
      c("target_keywords", "jsonb"), c("summary"), c("recommended_action"), c("alert_status"),
      c("acknowledged_by"), c("acknowledged_at", "timestamptz"), c("acknowledged_note"),
      c("created_at", "timestamptz"), c("updated_at", "timestamptz")
    ]
  },
  {
    name: "portfolio_obsolescence",
    orderBy: "id ASC",
    columns: [c("id"), c("name"), c("category"), c("version"), c("eol_date"), c("status"), c("payload", "jsonb"), c("updated_at", "timestamptz")]
  },
  {
    name: "portfolio_replacement_candidates",
    orderBy: "id ASC",
    columns: [c("id"), c("target_id"), c("name"), c("status"), c("payload", "jsonb"), c("updated_at", "timestamptz")]
  },
  ...GOVERNANCE_SPECS,
  ...LEGACY_ZONE4_SPECS_V1,
  ...EA_STUDIO_SPECS_V1
];

export class SnapshotIntegrityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SnapshotIntegrityError";
  }
}

export interface PortableSnapshotManifest {
  format: PortableSnapshotFormat;
  exportedAt: string;
  sourceDialect: SqlDatabase["dialect"];
  sourceInstanceId: string | null;
  schemaVersion: string | null;
  appliedMigrations: string[];
  metamodelVersion: number;
  excludedTables: readonly string[];
  rowCounts: Record<string, number>;
  sha256: string;
}

export interface PortableSnapshotEnvelope {
  manifest: PortableSnapshotManifest;
  systemMetadata: Record<string, string>;
  tables: Record<string, Array<Record<string, unknown>>>;
}

export interface ExportPortableSnapshotOptions {
  sourceInstanceId?: string | null;
  migrationsDir?: string;
  includeIamState?: boolean;
}

export interface RestorePortableSnapshotOptions {
  mode?: "empty-only" | "replace";
  appEnv?: string | null;
  confirmProductionReplace?: boolean;
  migrationsDir?: string;
  restoreIamState?: boolean;
}

export interface RestorePortableSnapshotResult {
  restoredTables: string[];
  totalRowsRestored: number;
  rowCounts: Record<string, number>;
  sourceInstanceId: string | null;
  metamodelVersion: number;
}

function encodeByteaValue(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  if (raw instanceof Uint8Array) {
    return Buffer.from(raw).toString("base64");
  }
  if (typeof raw === "string") {
    if (raw.startsWith("\\x")) {
      return Buffer.from(raw.slice(2), "hex").toString("base64");
    }
    return raw;
  }
  throw new SnapshotIntegrityError("Oväntat format för binär BYTEA-kolumn vid export.");
}

function serializeColumnValue(raw: unknown, kind: ColumnKind): unknown {
  if (raw === null || raw === undefined) return null;
  if (kind === "jsonb") {
    return parseJsonColumn<unknown>(raw, {});
  }
  if (kind === "text_array") {
    return parseTextArray(raw);
  }
  if (kind === "timestamptz") {
    return toIsoTimestamp(raw);
  }
  if (kind === "bytea") {
    return encodeByteaValue(raw);
  }
  return typeof raw === "bigint" ? Number(raw) : raw;
}

function deserializeColumnValue(raw: unknown, kind: ColumnKind): unknown {
  if (raw === null || raw === undefined) return null;
  if (kind === "jsonb") {
    return typeof raw === "string" ? raw : JSON.stringify(raw);
  }
  if (kind === "text_array") {
    return Array.isArray(raw) ? raw.map(String) : parseTextArray(raw);
  }
  if (kind === "bytea") {
    if (typeof raw !== "string") {
      throw new SnapshotIntegrityError("Ogiltig base64-sträng för BYTEA-kolumn i snapshot.");
    }
    return Buffer.from(raw, "base64");
  }
  return raw;
}

function sortCanonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortCanonicalValue);
  }
  if (value && typeof value === "object" && !(value instanceof Date)) {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = sortCanonicalValue((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

export function computeSnapshotPayloadSha256(
  systemMetadata: Record<string, string>,
  tables: Record<string, Array<Record<string, unknown>>>
): string {
  const canonical = JSON.stringify(sortCanonicalValue({ systemMetadata, tables }));
  return crypto.createHash("sha256").update(canonical, "utf8").digest("hex");
}

export function encodeSnapshotGzip(snapshot: PortableSnapshotEnvelope): Buffer {
  return zlib.gzipSync(Buffer.from(JSON.stringify(snapshot), "utf8"));
}

export function decodeSnapshotBuffer(rawBuffer: Buffer | Uint8Array | string): PortableSnapshotEnvelope {
  let jsonText: string;
  if (typeof rawBuffer === "string") {
    jsonText = rawBuffer;
  } else {
    const buf = Buffer.from(rawBuffer);
    const isGzip = buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b;
    const uncompressed = isGzip
      ? zlib.gunzipSync(buf, { maxOutputLength: MAX_DECOMPRESSED_SNAPSHOT_BYTES })
      : buf;
    jsonText = uncompressed.toString("utf8");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    throw new SnapshotIntegrityError(
      `Snapshot kunde inte tolkas som JSON: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  if (!parsed || typeof parsed !== "object") {
    throw new SnapshotIntegrityError("Ogiltigt snapshot-format (saknar rot-objekt).");
  }
  const envelope = parsed as Partial<PortableSnapshotEnvelope>;
  const fmt = envelope.manifest?.format;
  if (
    !envelope.manifest ||
    (fmt !== SNAPSHOT_FORMAT && fmt !== LEGACY_SNAPSHOT_FORMAT_V1) ||
    !envelope.tables ||
    !envelope.systemMetadata
  ) {
    throw new SnapshotIntegrityError(
      `Ogiltigt eller okänt snapshot-format (förväntade ${SNAPSHOT_FORMAT} eller ${LEGACY_SNAPSHOT_FORMAT_V1}).`
    );
  }
  return envelope as PortableSnapshotEnvelope;
}

export async function exportPortableSnapshot(
  db: SqlDatabase,
  options: ExportPortableSnapshotOptions = {}
): Promise<PortableSnapshotEnvelope> {
  const readiness = await checkDatabaseReadiness(db, { migrationsDir: options.migrationsDir });
  if (!readiness.databaseConnected || readiness.metamodelVersion === null) {
    throw new SnapshotIntegrityError(
      readiness.reason || "Databasen är inte redo för portabel snapshot-export."
    );
  }

  return db.withTransaction(async (tx) => {
    const migRows = await tx.query<{ version: string }>(
      "SELECT version FROM schema_migrations ORDER BY version ASC"
    );
    const metaRows = await tx.query<{ key: string; value: string }>(
      "SELECT key, value FROM system_metadata ORDER BY key ASC"
    );
    const tableRows = await tx.query<{ table_name: string }>(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'"
    );
    const existingTables = new Set(tableRows.rows.map((r) => r.table_name));
    const hasCtiSchema = existingTables.has("ea_objects");
    const hasStudioV2 = existingTables.has("board_pages");
    const hasZone4V2 = existingTables.has("decisions");
    const hasIamTables = existingTables.has("iam_users");
    const format: PortableSnapshotFormat = hasCtiSchema ? SNAPSHOT_FORMAT : LEGACY_SNAPSHOT_FORMAT_V1;
    const includeIam = hasCtiSchema && hasIamTables && options.includeIamState === true;
    const baseSpecs = hasCtiSchema
      ? [
          ...CTI_CORE_AND_PORTFOLIO_SPECS_V2,
          ...GOVERNANCE_SPECS,
          ...(hasStudioV2 ? EA_STUDIO_SPECS_V2 : EA_STUDIO_SPECS_V1),
          ...(hasZone4V2 ? ZONE4_SPECS_V2 : LEGACY_ZONE4_SPECS_V1)
        ]
      : LEGACY_SNAPSHOT_TABLE_SPECS_V1;
    const specs = includeIam ? [...baseSpecs, ...IAM_SNAPSHOT_TABLE_SPECS] : baseSpecs;

    const systemMetadata: Record<string, string> = {};
    for (const row of metaRows.rows) {
      systemMetadata[row.key] = String(row.value);
    }

    const tables: Record<string, Array<Record<string, unknown>>> = {};
    const rowCounts: Record<string, number> = {};

    for (const spec of specs) {
      if (!existingTables.has(spec.name)) {
        tables[spec.name] = [];
        rowCounts[spec.name] = 0;
        continue;
      }
      const colList = spec.columns.map((col) => col.name).join(", ");
      const res = await tx.query<Record<string, unknown>>(
        `SELECT ${colList} FROM ${spec.name} ORDER BY ${spec.orderBy}`
      );
      const serializedRows = res.rows.map((row) => {
        const out: Record<string, unknown> = {};
        for (const col of spec.columns) {
          out[col.name] = serializeColumnValue(row[col.name], col.kind);
        }
        return out;
      });
      tables[spec.name] = serializedRows;
      rowCounts[spec.name] = serializedRows.length;
    }

    const sha256 = computeSnapshotPayloadSha256(systemMetadata, tables);
    return {
      manifest: {
        format,
        exportedAt: new Date().toISOString(),
        sourceDialect: db.dialect,
        sourceInstanceId: options.sourceInstanceId ? String(options.sourceInstanceId) : null,
        schemaVersion: readiness.schemaVersion,
        appliedMigrations: migRows.rows.map((r) => r.version),
        metamodelVersion: readiness.metamodelVersion ?? METAMODEL_VERSION,
        excludedTables: includeIam ? [...SNAPSHOT_SESSION_EXCLUDED_TABLES] : [...SNAPSHOT_EXCLUDED_TABLES],
        rowCounts,
        sha256
      },
      systemMetadata,
      tables
    };
  });
}

async function insertSnapshotRow(
  tx: SqlExecutor,
  spec: SnapshotTableSpec,
  row: Record<string, unknown>,
  overrideNullColumn?: string
): Promise<void> {
  const cols = spec.columns.map((col) => col.name).join(", ");
  const placeholders = spec.columns
    .map((col, idx) => {
      const n = idx + 1;
      if (col.kind === "jsonb") return `$${n}::jsonb`;
      if (col.kind === "timestamptz") return `$${n}::timestamptz`;
      if (col.kind === "text_array") return `$${n}::text[]`;
      return `$${n}`;
    })
    .join(", ");
  const params = spec.columns.map((col) => {
    if (overrideNullColumn && col.name === overrideNullColumn) return null;
    return deserializeColumnValue(row[col.name], col.kind);
  });

  await tx.query(`INSERT INTO ${spec.name} (${cols}) VALUES (${placeholders})`, params);
}

async function restoreTableFromRows(
  tx: SqlExecutor,
  spec: SnapshotTableSpec,
  rows: Array<Record<string, unknown>>
): Promise<number> {
  for (const row of rows) {
    await insertSnapshotRow(tx, spec, row, spec.selfReferencingParentColumn);
  }
  if (spec.selfReferencingParentColumn) {
    const parentCol = spec.selfReferencingParentColumn;
    for (const row of rows) {
      const parentVal = row[parentCol];
      if (parentVal !== null && parentVal !== undefined) {
        await tx.query(`UPDATE ${spec.name} SET ${parentCol} = $2 WHERE id = $1`, [row.id, parentVal]);
      }
    }
  }
  if (spec.serialSequenceColumn) {
    const seqCol = spec.serialSequenceColumn;
    await tx.query(
      `SELECT setval(
         pg_get_serial_sequence('${spec.name}', '${seqCol}'),
         COALESCE((SELECT MAX(${seqCol}) FROM ${spec.name}), 1),
         (SELECT COUNT(*) > 0 FROM ${spec.name})
       )`
    );
  }
  return rows.length;
}

const SCALAR_REF_KEYS = new Set([
  "parentDomainId",
  "domainOwnerPersonId",
  "ownerTeamId",
  "domainId",
  "leadPersonId",
  "productOwnerId",
  "parentVendorId",
  "infraOwnerId",
  "vendorId",
  "parentId",
  "businessOwnerPersonId",
  "supportedByTeamId",
  "parentProcessId",
  "ownerPersonId",
  "parentInformationId",
  "dataOwnerPersonId",
  "approvedByPersonId",
  "systemOwnerPersonId",
  "systemManagerPersonId",
  "accessOwnerTeamId",
  "developedByTeamId",
  "operatedByTeamId",
  "securedByTeamId",
  "integratedByTeamId",
  "commercialProductId",
  "owningApplicationId",
  "exposedByAppId"
]);

function sanitizeLegacyV1Node(
  rawRow: Record<string, unknown>,
  validNodeIds: ReadonlySet<string>
): EANode {
  const nodeType = String(rawRow.type) as EAObjectType;
  const props = parseJsonColumn<Record<string, unknown>>(rawRow.props, {});
  const allowed = ALLOWED_NODE_FIELDS_BY_TYPE[nodeType];
  if (!allowed) {
    throw new SnapshotIntegrityError(`Okänd EA-objekttyp '${String(rawRow.type)}' i v1-snapshot.`);
  }

  const normalizedProps: Record<string, unknown> = { ...props };
  if (normalizedProps.state && !normalizedProps.architectureState) {
    normalizedProps.architectureState = normalizedProps.state;
  }
  if (normalizedProps.action && !normalizedProps.portfolioAction) {
    normalizedProps.portfolioAction = normalizedProps.action;
  }
  if (normalizedProps.operationalStatus && !normalizedProps.operationalState) {
    normalizedProps.operationalState = normalizedProps.operationalStatus;
  }
  if (nodeType === "Applikation" && normalizedProps.deliveryModel === "PaaS_Cloud") {
    normalizedProps.deliveryModel = "PaaSBased";
  }

  const sanitized: Record<string, unknown> = {
    id: String(rawRow.id),
    type: nodeType,
    name: String(rawRow.name ?? ""),
    description: String(rawRow.description ?? "")
  };

  for (const [k, v] of Object.entries(normalizedProps)) {
    if (v === undefined || !allowed.has(k) || k === "id" || k === "type" || k === "name" || k === "description") {
      continue;
    }
    if (SCALAR_REF_KEYS.has(k)) {
      if (typeof v === "string" && validNodeIds.has(v)) {
        sanitized[k] = v;
      }
      continue;
    }
    if ((k === "viaComponentIds" || k === "serviceVendorIds" || k === "affectedObjectIds") && Array.isArray(v)) {
      sanitized[k] = v.filter((item): item is string => typeof item === "string" && validNodeIds.has(item));
      continue;
    }
    sanitized[k] = v;
  }

  return sanitized as unknown as EANode;
}

async function restoreLegacyV1Snapshot(
  tx: SqlExecutor,
  dialect: SqlDatabase["dialect"],
  tables: Record<string, Array<Record<string, unknown>>>
): Promise<{ restoredTables: string[]; rowCounts: Record<string, number>; totalRowsRestored: number }> {
  const txDb = bindTransactionAsDatabase(tx, dialect);
  const graphRepo = createGraphRepo(txDb);
  const portfolioRepo = createPortfolioRepo(txDb);
  const specByName = new Map(SNAPSHOT_TABLE_SPECS.map((s) => [s.name, s]));

  const rawNodes = Array.isArray(tables.ea_nodes) ? tables.ea_nodes : [];
  const validNodeIds = new Set(rawNodes.map((n) => String(n.id)));
  const nodeTypeById = new Map(rawNodes.map((n) => [String(n.id), String(n.type) as EAObjectType]));

  const nodes = rawNodes.map((row) => sanitizeLegacyV1Node(row, validNodeIds));
  await graphRepo.upsertNodesBatch(nodes);
  for (const row of rawNodes) {
    if (row.revision || row.created_at || row.updated_at) {
      await tx.query(
        `UPDATE ea_objects
         SET revision = COALESCE($2, revision),
             created_at = COALESCE($3::timestamptz, created_at),
             updated_at = COALESCE($4::timestamptz, updated_at)
         WHERE id = $1`,
        [row.id, row.revision ?? null, row.created_at ?? null, row.updated_at ?? null]
      );
    }
  }

  const rawEdges = Array.isArray(tables.ea_edges) ? tables.ea_edges : [];
  const edges: EAEdge[] = [];
  for (const row of rawEdges) {
    const srcId = String(row.source_id);
    const tgtId = String(row.target_id);
    if (!validNodeIds.has(srcId) || !validNodeIds.has(tgtId)) continue;
    const edge: EAEdge = {
      id: String(row.id),
      sourceId: srcId,
      targetId: tgtId,
      type: String(row.type) as EAEdge["type"]
    };
    if (row.coupling !== null && row.coupling !== undefined) edge.coupling = Number(row.coupling);
    if (row.contract !== null && row.contract !== undefined) edge.contract = String(row.contract);
    if (row.move !== null && row.move !== undefined) edge.move = String(row.move);
    if (row.creates !== null && row.creates !== undefined) edge.creates = Boolean(row.creates);
    if (row.reads !== null && row.reads !== undefined) edge.reads = Boolean(row.reads);
    if (row.updates !== null && row.updates !== undefined) edge.updates = Boolean(row.updates);
    const via = parseJsonColumn<string[]>(row.via_component_ids, []).filter((cid) => validNodeIds.has(cid));
    if (via.length > 0) edge.viaComponentIds = via;
    edges.push(edge);
  }
  await graphRepo.upsertEdgesBatch(edges);

  const restoredTables = ["ea_objects"];
  const rowCounts: Record<string, number> = { ea_objects: nodes.length };
  let totalRowsRestored = nodes.length;

  for (const tableName of ["quality_seals", "technical_relation_reviews", "lifecycle_records"]) {
    const spec = specByName.get(tableName);
    if (!spec) continue;
    const rows = Array.isArray(tables[tableName]) ? tables[tableName] : [];
    await restoreTableFromRows(tx, spec, rows);
    restoredTables.push(tableName);
    rowCounts[tableName] = rows.length;
    totalRowsRestored += rows.length;
  }

  const rawReplacements = Array.isArray(tables.replacements) ? tables.replacements : [];
  let ocvCount = 0;
  for (const row of rawReplacements) {
    const objId = String(row.app_id);
    const compId = String(row.component_id);
    const objType = nodeTypeById.get(objId);
    if ((objType !== "Applikation" && objType !== "Service") || !validNodeIds.has(compId)) continue;
    await portfolioRepo.upsertObjectComponentVersion({
      id: String(row.id),
      objectId: objId,
      objectType: objType,
      componentId: compId,
      versionId: row.version_id ? String(row.version_id) : undefined,
      replacementTargetId: row.replacement_target_id ? String(row.replacement_target_id) : undefined,
      notes: row.notes ? String(row.notes) : undefined
    });
    ocvCount += 1;
  }
  restoredTables.push("object_component_versions");
  rowCounts.object_component_versions = ocvCount;
  totalRowsRestored += ocvCount;

  const rawHorizon = Array.isArray(tables.horizon_signals) ? tables.horizon_signals : [];
  for (const row of rawHorizon) {
    const kw = parseJsonColumn<string[]>(row.target_keywords, []);
    await portfolioRepo.upsertHorizonSignal({
      id: String(row.id),
      title: String(row.title),
      category: String(row.category) as Parameters<typeof portfolioRepo.upsertHorizonSignal>[0]["category"],
      severity: String(row.severity) as Parameters<typeof portfolioRepo.upsertHorizonSignal>[0]["severity"],
      sourceName: String(row.source_name),
      sourceUrl: row.source_url ? String(row.source_url) : undefined,
      publishedAt: String(row.published_at),
      targetKeywords: kw,
      summary: String(row.summary),
      recommendedAction: String(row.recommended_action) as Parameters<
        typeof portfolioRepo.upsertHorizonSignal
      >[0]["recommendedAction"]
    });
    if (row.alert_status === "acknowledged" && row.acknowledged_by) {
      await tx.query(
        `UPDATE horizon_signals
         SET alert_status = 'acknowledged',
             acknowledged_by = $2,
             acknowledged_at = COALESCE($3::timestamptz, NOW()),
             acknowledged_note = $4
         WHERE id = $1`,
        [row.id, String(row.acknowledged_by), row.acknowledged_at ?? null, row.acknowledged_note ?? null]
      );
    }
  }
  restoredTables.push("horizon_signals");
  rowCounts.horizon_signals = rawHorizon.length;
  totalRowsRestored += rawHorizon.length;

  const rawObs = Array.isArray(tables.portfolio_obsolescence) ? tables.portfolio_obsolescence : [];
  for (const row of rawObs) {
    const payload = parseJsonColumn<Partial<PortfolioObsolescenceRecord>>(row.payload, {});
    await portfolioRepo.upsertObsolescenceRecord({
      id: String(row.id),
      name: String(row.name),
      category: row.category ? String(row.category) : payload.category,
      version: row.version !== undefined && row.version !== null ? String(row.version) : payload.version,
      eolDate: row.eol_date ? String(row.eol_date) : payload.eolDate,
      status: row.status ? String(row.status) : payload.status,
      suggestedUpgrade: payload.suggestedUpgrade,
      affectedSystems: Array.isArray(payload.affectedSystems) ? payload.affectedSystems : undefined
    });
  }
  restoredTables.push("portfolio_obsolescence");
  rowCounts.portfolio_obsolescence = rawObs.length;
  totalRowsRestored += rawObs.length;

  const rawCands = Array.isArray(tables.portfolio_replacement_candidates)
    ? tables.portfolio_replacement_candidates
    : [];
  for (const row of rawCands) {
    const payload = parseJsonColumn<Partial<PortfolioReplacementCandidateRecord>>(row.payload, {});
    const targetCandidate = payload.targetId ?? (row.target_id ? String(row.target_id) : undefined);
    const replCandidate = payload.replacementSystemId;
    await portfolioRepo.upsertReplacementCandidate({
      id: String(row.id),
      targetId: targetCandidate && validNodeIds.has(targetCandidate) ? targetCandidate : undefined,
      name: String(row.name),
      domain: payload.domain,
      currentCost: typeof payload.currentCost === "number" ? payload.currentCost : undefined,
      techDebtYears: typeof payload.techDebtYears === "number" ? payload.techDebtYears : undefined,
      criticality: payload.criticality,
      replacementSystemId: replCandidate && validNodeIds.has(replCandidate) ? replCandidate : undefined,
      replacementSystemName: payload.replacementSystemName,
      targetCost: typeof payload.targetCost === "number" ? payload.targetCost : undefined,
      status: row.status ? String(row.status) : payload.status,
      rationale: payload.rationale
    });
  }
  restoredTables.push("replacement_analyses");
  rowCounts.replacement_analyses = rawCands.length;
  totalRowsRestored += rawCands.length;

  for (const spec of GOVERNANCE_SPECS) {
    const rows = Array.isArray(tables[spec.name]) ? tables[spec.name] : [];
    await restoreTableFromRows(tx, spec, rows);
    restoredTables.push(spec.name);
    rowCounts[spec.name] = rows.length;
    totalRowsRestored += rows.length;
  }

  totalRowsRestored += await restoreLegacyStudioV1IntoV2({
    tx,
    specByName,
    tables,
    validNodeIds,
    nodeTypeById,
    restoredTables,
    rowCounts
  });
  totalRowsRestored += await restoreLegacyZone4V1IntoV2({
    txDb,
    tables,
    validNodeIds,
    nodeTypeById,
    restoredTables,
    rowCounts
  });
  return { restoredTables, rowCounts, totalRowsRestored };
}

async function restoreLegacyStudioV1IntoV2(ctx: {
  tx: SqlExecutor;
  specByName: ReadonlyMap<string, SnapshotTableSpec>;
  tables: Record<string, Array<Record<string, unknown>>>;
  validNodeIds: ReadonlySet<string>;
  nodeTypeById: ReadonlyMap<string, EAObjectType>;
  restoredTables: string[];
  rowCounts: Record<string, number>;
}): Promise<number> {
  const { tx, specByName, tables, validNodeIds, nodeTypeById, restoredTables, rowCounts } = ctx;
  let totalRowsRestored = 0;

  // Restore EA Studio tables into normalized v4 schema (folders -> boards -> board_pages -> board_page_elements -> page_versions -> yjs_room_updates)
  const foldersSpec = specByName.get("folders");
  const boardsSpec = specByName.get("boards");
  const boardPagesSpec = specByName.get("board_pages");
  const boardPageElementsSpec = specByName.get("board_page_elements");
  const pageVersionsSpec = specByName.get("page_versions");
  const yjsSpec = specByName.get("yjs_room_updates");

  const nowIso = new Date().toISOString();
  const rawFolders = Array.isArray(tables.folders) ? tables.folders : [];
  if (foldersSpec) {
    await restoreTableFromRows(tx, foldersSpec, rawFolders);
    restoredTables.push("folders");
    rowCounts.folders = rawFolders.length;
    totalRowsRestored += rawFolders.length;
  }

  const rawBoards = Array.isArray(tables.boards) ? tables.boards : [];
  const boardRowsNormalized: Array<Record<string, unknown>> = [];
  const boardPageRowsNormalized: Array<Record<string, unknown>> = [];
  const boardPageElementRowsNormalized: Array<Record<string, unknown>> = [];
  const claimedPageIds = new Set<string>();
  const pageIdRemap = new Map<string, string>();
  const roomToBoardPage = new Map<string, { boardId: string; pageId: string; newRoomKey: string }>();
  const validBoardPagePairs = new Set<string>();

  for (const rawBoard of rawBoards) {
    const boardId = String(rawBoard.id);
    const boardCreatedAt = rawBoard.created_at ?? nowIso;
    const boardUpdatedAt = rawBoard.updated_at ?? nowIso;
    boardRowsNormalized.push({
      id: boardId,
      folder_id: rawBoard.folder_id ?? null,
      name: String(rawBoard.name ?? ""),
      description: String(rawBoard.description ?? ""),
      created_by: rawBoard.created_by ?? null,
      revision: rawBoard.revision ?? 1,
      created_at: boardCreatedAt,
      updated_at: boardUpdatedAt
    });

    const rawPages = parseJsonColumn<Array<Record<string, unknown>>>(rawBoard.pages, []);
    for (let idx = 0; idx < rawPages.length; idx += 1) {
      const p = rawPages[idx] ?? {};
      const ord = idx + 1;
      const rawPageId =
        typeof p.id === "string" && p.id.trim().length > 0 ? p.id.trim() : `page-${ord}`;
      let newPageId = rawPageId;
      if (claimedPageIds.has(newPageId)) {
        newPageId = `${boardId}__${rawPageId}`;
        if (claimedPageIds.has(newPageId)) {
          newPageId = `${boardId}__${rawPageId}__${ord}`;
        }
      }
      claimedPageIds.add(newPageId);
      pageIdRemap.set(`${boardId}\u0000${rawPageId}`, newPageId);
      validBoardPagePairs.add(`${boardId}\u0000${newPageId}`);
      roomToBoardPage.set(`${boardId}-${rawPageId}`, {
        boardId,
        pageId: newPageId,
        newRoomKey: `${boardId}-${newPageId}`
      });
      roomToBoardPage.set(`${boardId}-${newPageId}`, {
        boardId,
        pageId: newPageId,
        newRoomKey: `${boardId}-${newPageId}`
      });

      const rawNodes = Array.isArray(p.nodes) ? (p.nodes as Array<Record<string, unknown>>) : [];
      const normNodes: StudioCanvasNode[] = rawNodes.map((rawNode, nodeIdx) => {
        const cloned = normalizeStudioCanvasNode({
          ...rawNode,
          id:
            typeof rawNode.id === "string" && rawNode.id.trim().length > 0
              ? rawNode.id.trim()
              : `node-${nodeIdx + 1}`
        });
        const apmId = resolveCanvasNodeApmObjectId(cloned);
        if (apmId && !validNodeIds.has(apmId) && cloned.data) {
          delete cloned.data.apmObjectId;
        }
        return cloned;
      });

      boardPageRowsNormalized.push({
        id: newPageId,
        board_id: boardId,
        sort_order: typeof p.sortOrder === "number" ? p.sortOrder : idx,
        name: typeof p.name === "string" && p.name.trim().length > 0 ? p.name : `Flik ${ord}`,
        description: typeof p.description === "string" ? p.description : "",
        architecture_state: normalizeStudioArchitectureState(p.architectureState, "Target"),
        review_status: normalizePageReviewStatus(p.reviewStatus, "Draft"),
        default_lens: typeof p.defaultLens === "string" ? p.defaultLens : null,
        default_lens_parameter_id:
          typeof p.defaultLensParameterId === "string" ? p.defaultLensParameterId : null,
        default_lens_option_id:
          typeof p.defaultLensOptionId === "string" ? p.defaultLensOptionId : null,
        viewport: p.viewport && typeof p.viewport === "object" ? p.viewport : null,
        nodes: normNodes,
        edges: Array.isArray(p.edges) ? p.edges : [],
        revision: typeof p.revision === "number" && p.revision >= 1 ? Math.trunc(p.revision) : 1,
        created_at: boardCreatedAt,
        updated_at: boardUpdatedAt
      });

      for (const normNode of normNodes) {
        if (isContainerCanvasNodeKind(normNode.type)) continue;
        const apmObjId = resolveCanvasNodeApmObjectId(normNode);
        const apmObjType = apmObjId ? nodeTypeById.get(apmObjId) ?? null : null;
        boardPageElementRowsNormalized.push({
          id: `${newPageId}::${normNode.id}`,
          page_id: newPageId,
          canvas_node_id: normNode.id,
          node_kind: String(normNode.type || "node"),
          label: String(normNode.data?.label || normNode.name || normNode.id),
          apm_object_id: apmObjType ? apmObjId : null,
          apm_object_type: apmObjType,
          local_change_status: normalizeLocalChangeStatus(normNode.data?.changeStatus) ?? null
        });
      }
    }
  }

  if (boardsSpec) {
    await restoreTableFromRows(tx, boardsSpec, boardRowsNormalized);
    restoredTables.push("boards");
    rowCounts.boards = boardRowsNormalized.length;
    totalRowsRestored += boardRowsNormalized.length;
  }
  if (boardPagesSpec) {
    await restoreTableFromRows(tx, boardPagesSpec, boardPageRowsNormalized);
    restoredTables.push("board_pages");
    rowCounts.board_pages = boardPageRowsNormalized.length;
    totalRowsRestored += boardPageRowsNormalized.length;
  }
  if (boardPageElementsSpec) {
    await restoreTableFromRows(tx, boardPageElementsSpec, boardPageElementRowsNormalized);
    restoredTables.push("board_page_elements");
    rowCounts.board_page_elements = boardPageElementRowsNormalized.length;
    totalRowsRestored += boardPageElementRowsNormalized.length;
  }

  const rawPageVersions = Array.isArray(tables.page_versions) ? tables.page_versions : [];
  const remappedPageVersions = rawPageVersions
    .map((pv) => {
      const boardId = String(pv.board_id);
      const rawPageId = String(pv.page_id);
      const remappedPageId = pageIdRemap.get(`${boardId}\u0000${rawPageId}`) ?? rawPageId;
      if (!validBoardPagePairs.has(`${boardId}\u0000${remappedPageId}`)) return null;
      return { ...pv, page_id: remappedPageId };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);
  if (pageVersionsSpec) {
    await restoreTableFromRows(tx, pageVersionsSpec, remappedPageVersions);
    restoredTables.push("page_versions");
    rowCounts.page_versions = remappedPageVersions.length;
    totalRowsRestored += remappedPageVersions.length;
  }

  const rawYjsRows = Array.isArray(tables.yjs_room_updates) ? tables.yjs_room_updates : [];
  const remappedYjsRows = rawYjsRows
    .map((yru) => {
      const roomKey = String(yru.room_key);
      const match = roomToBoardPage.get(roomKey);
      if (!match) return null;
      return {
        ...yru,
        room_key: match.newRoomKey,
        board_id: match.boardId,
        page_id: match.pageId
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);
  if (yjsSpec) {
    await restoreTableFromRows(tx, yjsSpec, remappedYjsRows);
    restoredTables.push("yjs_room_updates");
    rowCounts.yjs_room_updates = remappedYjsRows.length;
    totalRowsRestored += remappedYjsRows.length;
  }

  return totalRowsRestored;
}

async function restoreLegacyZone4V1IntoV2(ctx: {
  txDb: SqlDatabase;
  tables: Record<string, Array<Record<string, unknown>>>;
  validNodeIds: ReadonlySet<string>;
  nodeTypeById: ReadonlyMap<string, EAObjectType>;
  restoredTables: string[];
  rowCounts: Record<string, number>;
}): Promise<number> {
  const { txDb, tables, validNodeIds, nodeTypeById, restoredTables, rowCounts } = ctx;
  const nowIso = new Date().toISOString();
  let totalRowsRestored = 0;

  // Restore Zone 4 legacy v1 tables into normalized v4 tables via transformationRepo
  const transRepo = createTransformationRepo(txDb);

  const rawLibs = Array.isArray(tables.requirement_libraries) ? tables.requirement_libraries : [];
  for (const row of rawLibs) {
    const rawReqs = parseJsonColumn<Array<Record<string, unknown>>>(row.requirements, []);
    const reqs: LibraryRequirement[] = rawReqs.map((r) => {
      const forms = (Array.isArray(r.deliveryForms)
        ? r.deliveryForms
        : Array.isArray(r.leveransformer)
        ? r.leveransformer
        : []) as LibraryRequirement["leveransformer"];
      const equivs = (Array.isArray(r.equivalents)
        ? r.equivalents
        : Array.isArray(r.motsvarigheter)
        ? r.motsvarigheter
        : []) as string[];
      return {
        id: String(r.id),
        area: String(r.area ?? ""),
        title: String(r.title ?? ""),
        requirementText: String(r.requirementText ?? ""),
        mustOrShould: (r.mustOrShould === "Bör" || r.mustOrShould === "Redogör" ? r.mustOrShould : "Skall") as LibraryRequirement["mustOrShould"],
        deliveryForms: forms,
        equivalents: equivs,
        leveransformer: forms,
        motsvarigheter: equivs,
        aiScreenable: Boolean(r.aiScreenable ?? true),
        verificationEvidence: String(r.verificationEvidence ?? ""),
        aiPromptHint: String(r.aiPromptHint ?? ""),
        disqualifyingIfMissing: Boolean(r.disqualifyingIfMissing ?? false)
      };
    });
    const ver: RequirementLibraryVersion = {
      versionNumber: Number(row.version_number),
      versionLabel: String(row.version_label ?? ""),
      publishedAt: row.published_at ? String(row.published_at) : nowIso,
      publishedBy: String(row.published_by ?? "System"),
      immutable: true,
      changeSummary: String(row.change_summary ?? ""),
      requirements: reqs
    };
    await transRepo.upsertRequirementLibraryVersion(ver);
  }
  restoredTables.push("requirement_library_versions");
  rowCounts.requirement_library_versions = rawLibs.length;
  totalRowsRestored += rawLibs.length;

  const rawInits = Array.isArray(tables.initiatives) ? tables.initiatives : [];
  const sortedInits = [...rawInits].sort((a, b) => {
    const aHasParent = a.parent_initiative_id ? 1 : 0;
    const bHasParent = b.parent_initiative_id ? 1 : 0;
    return aHasParent - bHasParent;
  });
  const restoredInitIds = new Set<string>();
  const validOptionIds = new Set<string>();
  for (const row of sortedInits) {
    const payload = parseJsonColumn<Partial<InitiativeRecord>>(row.payload, {});
    const initId = String(row.id);
    const parentId =
      payload.parentInitiativeId && restoredInitIds.has(payload.parentInitiativeId)
        ? payload.parentInitiativeId
        : typeof row.parent_initiative_id === "string" && restoredInitIds.has(row.parent_initiative_id)
        ? row.parent_initiative_id
        : undefined;
    const rawAnchors = Array.isArray(payload.scopeAnchorIds) ? payload.scopeAnchorIds : [];
    const safeAnchors = rawAnchors.filter((id): id is string => {
      const t = nodeTypeById.get(id);
      return typeof t === "string" && isInitiativeScopeAnchorType(t);
    });
    const rawImpacts = Array.isArray(payload.impacts) ? payload.impacts : [];
    const safeImpacts = rawImpacts.filter((imp) => validNodeIds.has(imp.objectId)).map((imp) => ({
      ...imp,
      replacesObjectId: imp.replacesObjectId && validNodeIds.has(imp.replacesObjectId) ? imp.replacesObjectId : undefined,
      informationId: imp.informationId && validNodeIds.has(imp.informationId) ? imp.informationId : undefined
    }));
    const rawRoles = Array.isArray(payload.roles) ? payload.roles : [];
    const safeRoles = rawRoles.filter((r) => validNodeIds.has(r.personId));
    const opts = Array.isArray(payload.options) ? payload.options : [];
    for (const o of opts) validOptionIds.add(o.id);

    await transRepo.upsertInitiative({
      id: initId,
      name: String(row.name ?? payload.name ?? initId),
      level: (row.level === "Kampanj" ? "Kampanj" : "Slag"),
      parentInitiativeId: parentId,
      description: String(payload.description ?? ""),
      effectGoals: payload.effectGoals,
      status: (payload.status ?? "Utredning") as InitiativeRecord["status"],
      startQuarter: payload.startQuarter,
      endQuarter: payload.endQuarter,
      ownerTeamId: payload.ownerTeamId && validNodeIds.has(payload.ownerTeamId) ? payload.ownerTeamId : undefined,
      scopeAnchorIds: safeAnchors,
      options: opts,
      selectedOptionId: payload.selectedOptionId,
      impacts: safeImpacts,
      roles: safeRoles,
      selectedLibraryReqIds: Array.isArray(payload.selectedLibraryReqIds) ? payload.selectedLibraryReqIds : [],
      frozenBaselines: Array.isArray(payload.frozenBaselines) ? payload.frozenBaselines : [],
      p25Review: payload.p25Review ?? { status: "Ej prövad" }
    });
    restoredInitIds.add(initId);
  }
  restoredTables.push("initiatives");
  rowCounts.initiatives = restoredInitIds.size;
  totalRowsRestored += restoredInitIds.size;

  const rawCustomReqs = Array.isArray(tables.custom_requirements) ? tables.custom_requirements : [];
  for (const row of rawCustomReqs) {
    const forms = parseJsonColumn<CustomRequirementRecord["leveransformer"]>(row.delivery_forms, []);
    await transRepo.upsertCustomRequirement({
      id: String(row.id),
      initiativeId:
        typeof row.initiative_id === "string" && restoredInitIds.has(row.initiative_id)
          ? row.initiative_id
          : undefined,
      area: String(row.area ?? ""),
      title: String(row.title ?? ""),
      requirementText: String(row.requirement_text ?? ""),
      mustOrShould: (row.must_or_should === "Bör" || row.must_or_should === "Redogör"
        ? row.must_or_should
        : "Skall") as CustomRequirementRecord["mustOrShould"],
      deliveryForms: forms,
      leveransformer: forms,
      createdBy: String(row.created_by ?? "System"),
      createdAt: row.created_at ? String(row.created_at) : nowIso
    });
  }
  restoredTables.push("custom_requirements");
  rowCounts.custom_requirements = rawCustomReqs.length;
  totalRowsRestored += rawCustomReqs.length;

  const rawScenarios = Array.isArray(tables.scenarios) ? tables.scenarios : [];
  for (const row of rawScenarios) {
    const payload = parseJsonColumn<Partial<ScenarioRecord>>(row.payload, {});
    const decs = Array.isArray(payload.decisions) ? payload.decisions : [];
    for (const d of decs) {
      for (const a of d.alternatives ?? []) validOptionIds.add(a.id);
    }
    await transRepo.upsertScenario({
      id: String(row.id),
      name: String(row.name ?? payload.name ?? ""),
      description: String(row.description ?? payload.description ?? ""),
      background: typeof payload.background === "string" ? payload.background : "",
      status: String(row.status ?? payload.status ?? "Utkast"),
      affectedSystems: Array.isArray(payload.affectedSystems) ? payload.affectedSystems : [],
      decisions: decs
    });
  }
  restoredTables.push("scenarios");
  rowCounts.scenarios = rawScenarios.length;
  totalRowsRestored += rawScenarios.length;

  const rawProcs = Array.isArray(tables.procurements) ? tables.procurements : [];
  const restoredProcIds = new Set<string>();
  const validDecisionIds = new Set<string>();
  for (const row of rawProcs) {
    const procId = String(row.id);
    const payload = parseJsonColumn<Partial<ProcurementRecord>>(row.payload, {});
    const initId = String(row.initiative_id ?? payload.initiativeId ?? "");
    if (!restoredInitIds.has(initId)) continue;
    const sanitizeOptions = (opts: ProcurementRecord["valDecision"]["options"] = []) =>
      opts.map((o) => {
        validOptionIds.add(o.id);
        return {
          ...o,
          vendorId: o.vendorId && validNodeIds.has(o.vendorId) ? o.vendorId : undefined,
          targetObjectId: o.targetObjectId && validNodeIds.has(o.targetObjectId) ? o.targetObjectId : undefined
        };
      });
    const gng = payload.goNoGoDecision ?? {
      id: `dec-gng-${procId}`,
      gateKind: "GoNoGo" as const,
      title: "Go/No-Go",
      status: "Utredning" as const,
      options: []
    };
    const val = payload.valDecision ?? {
      id: `dec-val-${procId}`,
      gateKind: "Val" as const,
      title: "Val",
      status: "Utredning" as const,
      options: []
    };
    validDecisionIds.add(gng.id);
    validDecisionIds.add(val.id);

    await transRepo.upsertProcurement({
      id: procId,
      initiativeId: initId,
      title: String(row.title ?? payload.title ?? procId),
      type: (row.type ?? payload.type ?? "SaaS-upphandling") as ProcurementRecord["type"],
      description: String(payload.description ?? ""),
      createdAt: payload.createdAt ?? nowIso,
      createdBy: payload.createdBy ?? "System",
      libraryVersionNumber: Number(row.library_version_number ?? payload.libraryVersionNumber ?? 1),
      stayedAtVersionBefore: payload.stayedAtVersionBefore,
      versionDecisionRationale: payload.versionDecisionRationale,
      kravurvalState: (row.kravurval_state ?? payload.kravurvalState ?? "Utkast") as ProcurementRecord["kravurvalState"],
      frozenAt: payload.frozenAt,
      frozenBy: payload.frozenBy,
      reviewedAt: payload.reviewedAt,
      reviewedBy: payload.reviewedBy,
      selectedImpactIds: Array.isArray(payload.selectedImpactIds) ? payload.selectedImpactIds : [],
      selectedCapabilityIds: Array.isArray(payload.selectedCapabilityIds) ? payload.selectedCapabilityIds : [],
      requirements: Array.isArray(payload.requirements) ? payload.requirements : [],
      reviewedObjects: (Array.isArray(payload.reviewedObjects) ? payload.reviewedObjects : []).filter((r) =>
        validNodeIds.has(r.objectId)
      ),
      goNoGoDecision: { ...gng, options: sanitizeOptions(gng.options) },
      valDecision: { ...val, options: sanitizeOptions(val.options) },
      events: Array.isArray(payload.events) ? payload.events : []
    });
    restoredProcIds.add(procId);
  }
  restoredTables.push("procurements");
  rowCounts.procurements = restoredProcIds.size;
  totalRowsRestored += restoredProcIds.size;

  const rawAssessments = Array.isArray(tables.assessments) ? tables.assessments : [];
  let restoredAssCount = 0;
  for (const row of rawAssessments) {
    const procId = String(row.procurement_id);
    if (!restoredProcIds.has(procId)) continue;
    const payload = parseJsonColumn<Partial<StoredCellAssessment>>(row.payload, {});
    const optId = row.option_id ? String(row.option_id) : payload.optionId ?? "";
    const revObjId = payload.reviewedObjectId && validNodeIds.has(payload.reviewedObjectId) ? payload.reviewedObjectId : undefined;
    const hasOpt = Boolean(optId && validOptionIds.has(optId));
    if (!hasOpt && !revObjId) continue;

    await transRepo.upsertAssessment({
      id: String(row.id),
      procurementId: procId,
      decisionId:
        row.decision_id && validDecisionIds.has(String(row.decision_id)) ? String(row.decision_id) : "",
      optionId: hasOpt ? optId : "",
      reviewedObjectId: hasOpt ? undefined : revObjId,
      requirementId: String(row.requirement_id),
      varde: (row.varde ?? payload.varde ?? "Okänt") as StoredCellAssessment["varde"],
      lage: (row.lage ?? payload.lage ?? "Föreslaget") as StoredCellAssessment["lage"],
      atgard: payload.atgard,
      motivering: payload.motivering,
      bedomdAv: payload.bedomdAv,
      bedomdAt: payload.bedomdAt,
      bekraftadAv: payload.bekraftadAv,
      bekraftadAt: payload.bekraftadAt,
      nyaBelaggEfterBekraftelse: Number(payload.nyaBelaggEfterBekraftelse ?? 0),
      belagg: Array.isArray(payload.belagg) ? payload.belagg : []
    });
    restoredAssCount += 1;
  }
  restoredTables.push("assessments");
  rowCounts.assessments = restoredAssCount;
  totalRowsRestored += restoredAssCount;

  const rawSoundings = Array.isArray(tables.market_soundings) ? tables.market_soundings : [];
  let restoredMsCount = 0;
  for (const row of rawSoundings) {
    const procId = String(row.procurement_id);
    if (!restoredProcIds.has(procId)) continue;
    const payload = parseJsonColumn<Record<string, unknown>>(row.payload, {});
    const decId = row.decision_id && validDecisionIds.has(String(row.decision_id)) ? String(row.decision_id) : undefined;
    await transRepo.recordMarketSounding({
      id: String(row.id),
      procurementId: procId,
      decisionId: decId,
      optionName: String(row.option_name ?? ""),
      vendorName: String(row.vendor_name ?? ""),
      legalName: typeof payload.legalName === "string" ? payload.legalName : undefined,
      vendorDomain: row.vendor_domain ? String(row.vendor_domain) : undefined,
      parentVendorId:
        typeof payload.parentVendorId === "string" && validNodeIds.has(payload.parentVendorId)
          ? payload.parentVendorId
          : undefined,
      infraOwnerId:
        typeof payload.infraOwnerId === "string" && validNodeIds.has(payload.infraOwnerId)
          ? payload.infraOwnerId
          : undefined,
      status: String(row.status ?? "recorded"),
      note: typeof payload.note === "string" ? payload.note : undefined,
      sourceUrl: typeof payload.sourceUrl === "string" ? payload.sourceUrl : undefined,
      assessmentCount: Array.isArray(payload.assessments) ? payload.assessments.length : 0
    });
    restoredMsCount += 1;
  }
  restoredTables.push("market_soundings");
  rowCounts.market_soundings = restoredMsCount;
  totalRowsRestored += restoredMsCount;

  return totalRowsRestored;
}

export function getDomainSnapshotTableNames(): string[] {
  return SNAPSHOT_TABLE_SPECS.map((spec) => spec.name);
}

export async function clearAllDomainDataPreservingIamInTx(
  tx: SqlExecutor,
  options: { appEnv?: string | null; confirmProductionReplace?: boolean } = {}
): Promise<{ clearedTables: string[] }> {
  const rawAppEnv = (options.appEnv ?? "").trim().toLowerCase();
  if ((rawAppEnv === "production" || rawAppEnv === "prod") && !options.confirmProductionReplace) {
    throw new HttpDomainError(
      400,
      "Rensning med mode='replace_domain_keep_iam' i produktionsmiljö kräver uttrycklig confirmProductionReplace=true (ADR 0023)."
    );
  }
  const clearedTables = getDomainSnapshotTableNames();
  await tx.exec(`TRUNCATE TABLE ${clearedTables.join(", ")} RESTART IDENTITY CASCADE`);
  return { clearedTables };
}

export async function inspectDomainVsIamCounts(db: SqlDatabase): Promise<{
  graphNodes: number;
  graphEdges: number;
  proposals: number;
  preservedIamUsers: number;
  preservedIamRoles: number;
  preservedIamRoleGroups: number;
}> {
  const [nRes, eRes, pRes, uRes, rRes, gRes] = await Promise.all([
    db.query<{ cnt: number }>("SELECT COUNT(*)::int AS cnt FROM ea_objects"),
    db.query<{ cnt: number }>("SELECT COUNT(*)::int AS cnt FROM v_ea_edges"),
    db.query<{ cnt: number }>("SELECT COUNT(*)::int AS cnt FROM proposals"),
    db.query<{ cnt: number }>("SELECT COUNT(*)::int AS cnt FROM iam_users"),
    db.query<{ cnt: number }>("SELECT COUNT(*)::int AS cnt FROM iam_roles"),
    db.query<{ cnt: number }>("SELECT COUNT(*)::int AS cnt FROM iam_role_groups")
  ]);
  return {
    graphNodes: Number(nRes.rows[0]?.cnt ?? 0),
    graphEdges: Number(eRes.rows[0]?.cnt ?? 0),
    proposals: Number(pRes.rows[0]?.cnt ?? 0),
    preservedIamUsers: Number(uRes.rows[0]?.cnt ?? 0),
    preservedIamRoles: Number(rRes.rows[0]?.cnt ?? 0),
    preservedIamRoleGroups: Number(gRes.rows[0]?.cnt ?? 0)
  };
}

export async function restorePortableSnapshot(
  db: SqlDatabase,
  snapshotOrBuffer: PortableSnapshotEnvelope | Buffer | Uint8Array | string,
  options: RestorePortableSnapshotOptions = {}
): Promise<RestorePortableSnapshotResult> {
  const envelope =
    snapshotOrBuffer instanceof Uint8Array || typeof snapshotOrBuffer === "string"
      ? decodeSnapshotBuffer(snapshotOrBuffer)
      : snapshotOrBuffer;

  const { manifest, systemMetadata, tables } = envelope;
  const fmt = manifest?.format;
  if (!manifest || (fmt !== SNAPSHOT_FORMAT && fmt !== LEGACY_SNAPSHOT_FORMAT_V1) || !tables || !systemMetadata) {
    throw new SnapshotIntegrityError(
      `Ogiltigt snapshot-format (förväntade ${SNAPSHOT_FORMAT} eller ${LEGACY_SNAPSHOT_FORMAT_V1}).`
    );
  }

  for (const excluded of SNAPSHOT_SESSION_EXCLUDED_TABLES) {
    if (Object.hasOwn(tables, excluded)) {
      throw new SnapshotIntegrityError(`Snapshot innehåller förbjuden sessionstabell '${excluded}'.`);
    }
  }

  if (fmt === SNAPSHOT_FORMAT && manifest.metamodelVersion !== METAMODEL_VERSION) {
    throw new SnapshotIntegrityError(
      `Metamodellversion i snapshot (${manifest.metamodelVersion}) matchar inte applikationens version (${METAMODEL_VERSION}).`
    );
  }
  if (
    fmt === LEGACY_SNAPSHOT_FORMAT_V1 &&
    (!Number.isInteger(manifest.metamodelVersion) ||
      manifest.metamodelVersion < 1 ||
      manifest.metamodelVersion > METAMODEL_VERSION)
  ) {
    throw new SnapshotIntegrityError(
      `Ogiltig metamodellversion (${manifest.metamodelVersion}) i äldre v1-snapshot.`
    );
  }

  const expectedSha = computeSnapshotPayloadSha256(systemMetadata, tables);
  if (manifest.sha256 !== expectedSha) {
    throw new SnapshotIntegrityError(
      `SHA-256-kontrollsumma stämmer inte för snapshot (förväntade ${expectedSha}, fick ${manifest.sha256}).`
    );
  }

  const mode = options.mode ?? "empty-only";
  const rawAppEnv = (options.appEnv ?? "").trim().toLowerCase();
  if (mode === "replace" && (rawAppEnv === "production" || rawAppEnv === "prod") && !options.confirmProductionReplace) {
    throw new Error(
      "Återställning med mode='replace' i produktionsmiljö kräver uttrycklig confirmProductionReplace=true (ADR 0023)."
    );
  }

  const readiness = await checkDatabaseReadiness(db, { migrationsDir: options.migrationsDir });
  if (!readiness.ready) {
    throw new SnapshotIntegrityError(
      readiness.reason || "Måldatabasen måste vara migrerad och redo innan återställning."
    );
  }

  const missingMigrations = manifest.appliedMigrations.filter(
    (ver) => readiness.expectedSchemaVersion !== null && ver > readiness.expectedSchemaVersion
  );
  if (missingMigrations.length > 0) {
    throw new SnapshotIntegrityError(
      `Snapshot kommer från nyare schemamigrering (${missingMigrations.join(", ")}) än måldatabasen.`
    );
  }

  return db.withTransaction(async (tx) => {
    if (mode === "empty-only") {
      for (const spec of SNAPSHOT_TABLE_SPECS) {
        const cntRes = await tx.query<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM ${spec.name}`);
        if (Number(cntRes.rows[0]?.cnt ?? 0) > 0) {
          throw new Error(
            `Måldatabasen är inte tom (tabellen '${spec.name}' innehåller rader). Använd mode='replace' om överskrivning är avsiktlig.`
          );
        }
      }
    } else {
      const truncateList = SNAPSHOT_TABLE_SPECS.map((spec) => spec.name).join(", ");
      await tx.exec(`TRUNCATE TABLE ${truncateList} RESTART IDENTITY CASCADE`);
    }

    for (const [key, value] of Object.entries(systemMetadata)) {
      await tx.query(
        `INSERT INTO system_metadata (key, value, updated_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
        [key, String(value)]
      );
    }

    if (fmt === LEGACY_SNAPSHOT_FORMAT_V1) {
      const legacyResult = await restoreLegacyV1Snapshot(tx, db.dialect, tables);
      await tx.query(
        `INSERT INTO system_metadata (key, value, updated_at)
         VALUES ('metamodel_version', $1, NOW())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
        [String(METAMODEL_VERSION)]
      );
      return {
        ...legacyResult,
        sourceInstanceId: manifest.sourceInstanceId,
        metamodelVersion: METAMODEL_VERSION
      };
    }

    const restoredTables: string[] = [];
    const rowCounts: Record<string, number> = {};
    let totalRowsRestored = 0;

    const hasStudioV2InSnapshot = Object.hasOwn(tables, "board_pages");
    const hasZone4V2InSnapshot = Object.hasOwn(tables, "decisions");
    const v2DirectSpecs = [
      ...CTI_CORE_AND_PORTFOLIO_SPECS_V2,
      ...GOVERNANCE_SPECS,
      ...(hasStudioV2InSnapshot ? EA_STUDIO_SPECS_V2 : []),
      ...(hasZone4V2InSnapshot ? ZONE4_SPECS_V2 : [])
    ];

    for (const spec of v2DirectSpecs) {
      const rows = Array.isArray(tables[spec.name]) ? tables[spec.name] : [];
      await restoreTableFromRows(tx, spec, rows);
      restoredTables.push(spec.name);
      rowCounts[spec.name] = rows.length;
      totalRowsRestored += rows.length;
    }

    if (!hasStudioV2InSnapshot || !hasZone4V2InSnapshot) {
      const rawEaObjects = Array.isArray(tables.ea_objects) ? tables.ea_objects : [];
      const validNodeIds = new Set(rawEaObjects.map((row) => String(row.id)));
      const nodeTypeById = new Map(
        rawEaObjects.map((row) => [String(row.id), String(row.object_type) as EAObjectType])
      );
      if (!hasStudioV2InSnapshot) {
        totalRowsRestored += await restoreLegacyStudioV1IntoV2({
          tx,
          specByName: new Map(SNAPSHOT_TABLE_SPECS.map((s) => [s.name, s])),
          tables,
          validNodeIds,
          nodeTypeById,
          restoredTables,
          rowCounts
        });
      }
      if (!hasZone4V2InSnapshot) {
        totalRowsRestored += await restoreLegacyZone4V1IntoV2({
          txDb: bindTransactionAsDatabase(tx, db.dialect),
          tables,
          validNodeIds,
          nodeTypeById,
          restoredTables,
          rowCounts
        });
      }
    }

    if (options.restoreIamState === true) {
      if (mode === "empty-only") {
        const iamUserCnt = await tx.query<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM iam_users`);
        if (Number(iamUserCnt.rows[0]?.cnt ?? 0) > 0) {
          throw new Error(
            "Måldatabasen har redan användare i 'iam_users'. Använd mode='replace' om överskrivning är avsiktlig."
          );
        }
      }
      await tx.exec(`TRUNCATE TABLE iam_users, iam_access_policy, iam_role_groups, iam_roles RESTART IDENTITY CASCADE`);
      for (const spec of IAM_SNAPSHOT_TABLE_SPECS) {
        if (!Object.hasOwn(tables, spec.name)) continue;
        const rows = Array.isArray(tables[spec.name]) ? tables[spec.name] : [];
        await restoreTableFromRows(tx, spec, rows);
        restoredTables.push(spec.name);
        rowCounts[spec.name] = rows.length;
        totalRowsRestored += rows.length;
      }
    }

    return {
      restoredTables,
      totalRowsRestored,
      rowCounts,
      sourceInstanceId: manifest.sourceInstanceId,
      metamodelVersion: manifest.metamodelVersion
    };
  });
}
