-- Metamodel v4 CTI Schema (Del M1.2 / #342): Class Table Inheritance (ea_objects + 13 entity tables),
-- normalized relation tables with zero JSONB, quality_exceptions, read views (v_ea_objects, v_ea_edges),
-- normalized portfolio tables (object_component_versions, replacement_analyses, portfolio_obsolescence),
-- lossless migration from ea_nodes/ea_edges/replacements/portfolio_replacement_candidates, and DROP of retired tables.

-- ============================================================================
-- 1. Supertype identity registry: ea_objects (0 JSONB)
-- ============================================================================

CREATE TABLE ea_objects (
  id TEXT PRIMARY KEY,
  object_type TEXT NOT NULL CHECK (object_type IN (
    'Produktomrade',
    'Formaga',
    'Process',
    'Information',
    'Avvikelse',
    'Applikation',
    'Service',
    'Komponent',
    'Integration',
    'Produkt',
    'Leverantor',
    'Team',
    'Person'
  )),
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  external_key TEXT,
  source_of_truth TEXT CHECK (source_of_truth IN ('APM', 'CMDB', 'Pipeline', 'Import', 'Discovery', 'Manual')),
  source_ref TEXT,
  last_verified_at TIMESTAMPTZ,
  evidence_level TEXT CHECK (evidence_level IN ('Observed', 'Declared', 'Inferred')),
  confidence DOUBLE PRECISION CHECK (confidence >= 0 AND confidence <= 100),
  confirmed_at TIMESTAMPTZ,
  confirmed_by TEXT,
  needs_review BOOLEAN,
  needs_review_reason TEXT,
  flagged_by TEXT,
  flagged_at TIMESTAMPTZ,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id, object_type)
);

CREATE INDEX idx_ea_objects_type ON ea_objects (object_type);
CREATE INDEX idx_ea_objects_external_key ON ea_objects (external_key);

-- ============================================================================
-- 2. The 13 discrete entity tables (0 props JSONB, composite CTI FK -> ea_objects)
-- ============================================================================

CREATE TABLE persons (
  id TEXT PRIMARY KEY,
  object_type TEXT NOT NULL DEFAULT 'Person' CHECK (object_type = 'Person'),
  email TEXT,
  role_title TEXT,
  employment_type TEXT CHECK (employment_type IN ('Anställd', 'Konsult', 'Partner')),
  entra_id TEXT,
  github_username TEXT,
  FOREIGN KEY (id, object_type) REFERENCES ea_objects(id, object_type) ON DELETE CASCADE
);

CREATE TABLE product_domains (
  id TEXT PRIMARY KEY,
  object_type TEXT NOT NULL DEFAULT 'Produktomrade' CHECK (object_type = 'Produktomrade'),
  parent_domain_id TEXT REFERENCES product_domains(id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED,
  parent_edge_id TEXT,
  domain_owner_person_id TEXT REFERENCES persons(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  owner_team_id TEXT,
  cloud_domain_tag TEXT,
  intentionally_cross_domain BOOLEAN,
  cost_center TEXT,
  FOREIGN KEY (id, object_type) REFERENCES ea_objects(id, object_type) ON DELETE CASCADE
);

CREATE TABLE teams (
  id TEXT PRIMARY KEY,
  object_type TEXT NOT NULL DEFAULT 'Team' CHECK (object_type = 'Team'),
  domain_id TEXT REFERENCES product_domains(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  domain_edge_id TEXT,
  team_type TEXT CHECK (team_type IN ('Stream-aligned', 'Platform', 'Enabling', 'Complicated-subsystem')),
  slack_channel TEXT,
  wiki_url TEXT,
  cost_center TEXT,
  department TEXT,
  lead_person_id TEXT REFERENCES persons(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  product_owner_id TEXT REFERENCES persons(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (id, object_type) REFERENCES ea_objects(id, object_type) ON DELETE CASCADE
);

ALTER TABLE product_domains
  ADD CONSTRAINT fk_product_domains_owner_team
  FOREIGN KEY (owner_team_id) REFERENCES teams(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED;

CREATE TABLE vendors (
  id TEXT PRIMARY KEY,
  object_type TEXT NOT NULL DEFAULT 'Leverantor' CHECK (object_type = 'Leverantor'),
  legal_name TEXT,
  vendor_domain TEXT,
  legacy_domain TEXT,
  parent_vendor_id TEXT REFERENCES vendors(id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED,
  parent_edge_id TEXT,
  infra_owner_id TEXT REFERENCES vendors(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  org_number TEXT,
  organisation_type TEXT CHECK (organisation_type IN ('Myndighet', 'Leverantor', 'Kund', 'Partner', 'Koncernintern', 'Offentlig', 'Privat')),
  country_of_origin TEXT,
  supplier_risk_level TEXT,
  dpa_signed BOOLEAN,
  nis2_audited BOOLEAN,
  is_candidate BOOLEAN,
  contract_url TEXT,
  external_contract_ref TEXT,
  explicit_null_flags TEXT[] NOT NULL DEFAULT '{}'::text[],
  FOREIGN KEY (id, object_type) REFERENCES ea_objects(id, object_type) ON DELETE CASCADE
);

CREATE TABLE products (
  id TEXT PRIMARY KEY,
  object_type TEXT NOT NULL DEFAULT 'Produkt' CHECK (object_type = 'Produkt'),
  vendor_id TEXT REFERENCES vendors(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  vendor_edge_id TEXT,
  infra_owner_id TEXT REFERENCES vendors(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  owner_team_id TEXT REFERENCES teams(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  sla_availability TEXT,
  contract_url TEXT,
  external_contract_ref TEXT,
  product_category TEXT,
  license_model TEXT,
  support_tier TEXT,
  is_candidate BOOLEAN,
  criticality TEXT CHECK (criticality IN ('Low', 'Medium', 'High', 'Critical')),
  architecture_state TEXT CHECK (architecture_state IN ('AsIs', 'Transition', 'Target')),
  portfolio_action TEXT CHECK (portfolio_action IN ('Tolerate', 'Invest', 'Migrate', 'Eliminate')),
  action_manual_override BOOLEAN,
  state_manual_override BOOLEAN,
  lifecycle_override_reason TEXT,
  lifecycle_override_by TEXT,
  lifecycle_override_at TIMESTAMPTZ,
  FOREIGN KEY (id, object_type) REFERENCES ea_objects(id, object_type) ON DELETE CASCADE
);

CREATE TABLE capabilities (
  id TEXT PRIMARY KEY,
  object_type TEXT NOT NULL DEFAULT 'Formaga' CHECK (object_type = 'Formaga'),
  code TEXT UNIQUE,
  perspective TEXT CHECK (perspective IN ('Business', 'Platform')),
  level INTEGER CHECK (level >= 1),
  parent_id TEXT REFERENCES capabilities(id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED,
  parent_edge_id TEXT,
  domain_id TEXT REFERENCES product_domains(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  domain_edge_id TEXT,
  capability_category TEXT CHECK (capability_category IN ('Core', 'Supporting', 'Management')),
  domain_category TEXT,
  strategic_type TEXT,
  criticality TEXT CHECK (criticality IN ('Low', 'Medium', 'High', 'Critical')),
  maturity_now DOUBLE PRECISION,
  maturity_target DOUBLE PRECISION,
  maturity_note TEXT,
  is_draft BOOLEAN,
  business_owner_person_id TEXT REFERENCES persons(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  owner_team_id TEXT REFERENCES teams(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  supported_by_team_id TEXT REFERENCES teams(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  downtime_impact_per_hour_sek DOUBLE PRECISION,
  impact_note TEXT,
  architecture_state TEXT CHECK (architecture_state IN ('AsIs', 'Transition', 'Target')),
  portfolio_action TEXT CHECK (portfolio_action IN ('Tolerate', 'Invest', 'Migrate', 'Eliminate')),
  action_manual_override BOOLEAN,
  state_manual_override BOOLEAN,
  lifecycle_override_reason TEXT,
  lifecycle_override_by TEXT,
  lifecycle_override_at TIMESTAMPTZ,
  FOREIGN KEY (id, object_type) REFERENCES ea_objects(id, object_type) ON DELETE CASCADE
);

CREATE TABLE processes (
  id TEXT PRIMARY KEY,
  object_type TEXT NOT NULL DEFAULT 'Process' CHECK (object_type = 'Process'),
  code TEXT UNIQUE,
  process_category TEXT CHECK (process_category IN ('Core', 'Supporting', 'Management')),
  parent_process_id TEXT REFERENCES processes(id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED,
  parent_edge_id TEXT,
  domain_id TEXT REFERENCES product_domains(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  domain_edge_id TEXT,
  owner_person_id TEXT REFERENCES persons(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (id, object_type) REFERENCES ea_objects(id, object_type) ON DELETE CASCADE
);

CREATE TABLE information_assets (
  id TEXT PRIMARY KEY,
  object_type TEXT NOT NULL DEFAULT 'Information' CHECK (object_type = 'Information'),
  parent_information_id TEXT REFERENCES information_assets(id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED,
  parent_edge_id TEXT,
  information_domain TEXT,
  gdpr BOOLEAN,
  security TEXT CHECK (security IN ('Public', 'Internal', 'Confidential', 'Restricted')),
  data_owner_person_id TEXT REFERENCES persons(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  format_type TEXT CHECK (format_type IN ('Structured', 'SemiStructured', 'Unstructured')),
  confidentiality TEXT CHECK (confidentiality IN ('K1', 'K2', 'K3', 'K4')),
  integrity TEXT CHECK (integrity IN ('R1', 'R2', 'R3', 'R4')),
  availability TEXT CHECK (availability IN ('T1', 'T2', 'T3', 'T4')),
  article9_sensitive BOOLEAN,
  has_free_text_fields BOOLEAN,
  retention_requirement TEXT,
  purging_capability TEXT CHECK (purging_capability IN ('Automated', 'Manual', 'NotSupported')),
  data_residency TEXT CHECK (data_residency IN ('EU_EEA', 'ThirdCountry')),
  nis2_scope BOOLEAN,
  rpo_hours DOUBLE PRECISION,
  rto_hours DOUBLE PRECISION,
  encryption_at_rest BOOLEAN,
  encryption_in_transit BOOLEAN,
  audit_logging_required BOOLEAN,
  explicit_null_flags TEXT[] NOT NULL DEFAULT '{}'::text[],
  FOREIGN KEY (id, object_type) REFERENCES ea_objects(id, object_type) ON DELETE CASCADE
);

CREATE TABLE architecture_exceptions (
  id TEXT PRIMARY KEY,
  object_type TEXT NOT NULL DEFAULT 'Avvikelse' CHECK (object_type = 'Avvikelse'),
  code TEXT UNIQUE,
  exception_domain TEXT CHECK (exception_domain IN ('Architecture', 'Security')),
  severity TEXT CHECK (severity IN ('Low', 'Medium', 'High', 'Critical')),
  status TEXT CHECK (status IN ('Open', 'InProgress', 'Resolved', 'AcceptedRisk')),
  expires_at TEXT,
  owner_team_id TEXT REFERENCES teams(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  approved_by_person_id TEXT REFERENCES persons(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  decision_id TEXT,
  remediation_plan TEXT,
  FOREIGN KEY (id, object_type) REFERENCES ea_objects(id, object_type) ON DELETE CASCADE
);

CREATE TABLE applications (
  id TEXT PRIMARY KEY,
  object_type TEXT NOT NULL DEFAULT 'Applikation' CHECK (object_type = 'Applikation'),
  aliases TEXT[],
  domain_id TEXT REFERENCES product_domains(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  domain_edge_id TEXT,
  intentionally_cross_domain BOOLEAN,
  system_owner_person_id TEXT REFERENCES persons(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  system_manager_person_id TEXT REFERENCES persons(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  target_availability_slo TEXT,
  target_latency_p99_ms DOUBLE PRECISION,
  service_window TEXT,
  decommission_target_year TEXT,
  annual_tco_sek DOUBLE PRECISION,
  documentation_url TEXT,
  tech_debt_description TEXT,
  application_type TEXT CHECK (application_type IN ('API', 'Worker', 'Frontend', 'Batch', 'Function', 'ContainerApp', 'Desktop', 'Other')),
  application_role TEXT CHECK (application_role IN ('Business', 'Workplace', 'Analytics', 'Security', 'Integration')),
  delivery_model TEXT CHECK (delivery_model IN ('SaaS', 'CustomBuilt', 'PurchasedOnPrem', 'PaaSBased')),
  deploy_model TEXT CHECK (deploy_model IN ('ContainerApp', 'ManagedWebApp', 'ServerlessFunction', 'VM', 'StaticWeb', 'EdgeWorker', 'SaaS', 'OnPremServer', 'Mainframe', 'DesktopClient', 'Other')),
  technical_control TEXT CHECK (technical_control IN ('Full', 'Shared', 'ConfigurationOrIntegration', 'None')),
  technical_visibility TEXT CHECK (technical_visibility IN ('Full', 'Limited', 'DeclaredOnly')),
  semantic_classification_status TEXT CHECK (semantic_classification_status IN ('Classified', 'Derived', 'NeedsReview')),
  classification_comment TEXT,
  entra_app_ids TEXT[],
  access_owner_team_id TEXT REFERENCES teams(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  sso_status TEXT CHECK (sso_status IN ('VerifiedEntraSso', 'RegisteredNoSso', 'Unlinked')),
  credential_expiry_date TEXT,
  commercial_product_id TEXT REFERENCES products(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  commercial_product_edge_id TEXT,
  tempo DOUBLE PRECISION,
  criticality TEXT CHECK (criticality IN ('Low', 'Medium', 'High', 'Critical')),
  tech_debt TEXT CHECK (tech_debt IN ('Low', 'Medium', 'High', 'Critical')),
  architecture_state TEXT CHECK (architecture_state IN ('AsIs', 'Transition', 'Target')),
  portfolio_action TEXT CHECK (portfolio_action IN ('Tolerate', 'Invest', 'Migrate', 'Eliminate')),
  operational_state TEXT CHECK (operational_state IN ('Active', 'Inactive', 'Closed')),
  lifecycle_state TEXT CHECK (lifecycle_state IN ('Planned', 'Live', 'Sunset', 'Retired')),
  work_state TEXT CHECK (work_state IN ('NoChange', 'Planned', 'InProgress', 'Blocked')),
  decision_ref TEXT,
  decision_id TEXT,
  environment_scope TEXT[],
  action_manual_override BOOLEAN,
  state_manual_override BOOLEAN,
  lifecycle_override_reason TEXT,
  lifecycle_override_by TEXT,
  lifecycle_override_at TIMESTAMPTZ,
  owner_team_id TEXT REFERENCES teams(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  developed_by_team_id TEXT REFERENCES teams(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  operated_by_team_id TEXT REFERENCES teams(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  secured_by_team_id TEXT REFERENCES teams(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  integrated_by_team_id TEXT REFERENCES teams(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  supported_by_team_id TEXT REFERENCES teams(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (id, object_type) REFERENCES ea_objects(id, object_type) ON DELETE CASCADE
);

CREATE TABLE services (
  id TEXT PRIMARY KEY,
  object_type TEXT NOT NULL DEFAULT 'Service' CHECK (object_type = 'Service'),
  domain_id TEXT REFERENCES product_domains(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  domain_edge_id TEXT,
  intentionally_cross_domain BOOLEAN,
  service_type TEXT CHECK (service_type IN ('REST_API', 'gRPC', 'GraphQL', 'GraphQL_API', 'SOAP', 'EventTopic', 'BatchQueue', 'MCP_Tool', 'Webhook', 'FileTransfer')),
  service_kind TEXT CHECK (service_kind IN ('BusinessService', 'ApplicationService', 'TechnicalService', 'SharedPlatformService')),
  service_tier TEXT CHECK (service_tier IN ('Tier1', 'Tier2', 'Tier3', 'Tier4')),
  slo_class TEXT CHECK (slo_class IN ('Gold', 'Silver', 'Bronze', 'Undefined')),
  owning_application_id TEXT REFERENCES applications(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  exposed_by_app_id TEXT REFERENCES applications(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  contract_ref TEXT,
  target_availability_slo TEXT,
  commercial_product_id TEXT REFERENCES products(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  commercial_product_edge_id TEXT,
  tempo DOUBLE PRECISION,
  criticality TEXT CHECK (criticality IN ('Low', 'Medium', 'High', 'Critical')),
  tech_debt TEXT CHECK (tech_debt IN ('Low', 'Medium', 'High', 'Critical')),
  architecture_state TEXT CHECK (architecture_state IN ('AsIs', 'Transition', 'Target')),
  portfolio_action TEXT CHECK (portfolio_action IN ('Tolerate', 'Invest', 'Migrate', 'Eliminate')),
  operational_state TEXT CHECK (operational_state IN ('Active', 'Inactive', 'Closed')),
  lifecycle_state TEXT CHECK (lifecycle_state IN ('Planned', 'Live', 'Sunset', 'Retired')),
  work_state TEXT CHECK (work_state IN ('NoChange', 'Planned', 'InProgress', 'Blocked')),
  decision_ref TEXT,
  decision_id TEXT,
  environment_scope TEXT[],
  action_manual_override BOOLEAN,
  state_manual_override BOOLEAN,
  lifecycle_override_reason TEXT,
  lifecycle_override_by TEXT,
  lifecycle_override_at TIMESTAMPTZ,
  owner_team_id TEXT REFERENCES teams(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  developed_by_team_id TEXT REFERENCES teams(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  operated_by_team_id TEXT REFERENCES teams(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  secured_by_team_id TEXT REFERENCES teams(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  integrated_by_team_id TEXT REFERENCES teams(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  supported_by_team_id TEXT REFERENCES teams(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (id, object_type) REFERENCES ea_objects(id, object_type) ON DELETE CASCADE
);

CREATE TABLE components (
  id TEXT PRIMARY KEY,
  object_type TEXT NOT NULL DEFAULT 'Komponent' CHECK (object_type = 'Komponent'),
  domain_id TEXT REFERENCES product_domains(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  domain_edge_id TEXT,
  intentionally_cross_domain BOOLEAN,
  component_type TEXT CHECK (component_type IN ('Language', 'Runtime', 'FrameworkLibrary', 'Tool', 'PlatformService', 'ProductModule', 'Other')),
  version TEXT,
  vendor_or_source TEXT,
  end_of_life_date TEXT,
  eol_product_slug TEXT,
  track_lifecycle BOOLEAN,
  tech_radar_status TEXT,
  license_type TEXT,
  has_known_vulnerabilities BOOLEAN,
  cve_severity_max TEXT,
  shared_consumer_count INTEGER,
  commercial_product_id TEXT REFERENCES products(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  commercial_product_edge_id TEXT,
  tempo DOUBLE PRECISION,
  criticality TEXT CHECK (criticality IN ('Low', 'Medium', 'High', 'Critical')),
  tech_debt TEXT CHECK (tech_debt IN ('Low', 'Medium', 'High', 'Critical')),
  architecture_state TEXT CHECK (architecture_state IN ('AsIs', 'Transition', 'Target')),
  portfolio_action TEXT CHECK (portfolio_action IN ('Tolerate', 'Invest', 'Migrate', 'Eliminate')),
  operational_state TEXT CHECK (operational_state IN ('Active', 'Inactive', 'Closed')),
  lifecycle_state TEXT CHECK (lifecycle_state IN ('Planned', 'Live', 'Sunset', 'Retired')),
  work_state TEXT CHECK (work_state IN ('NoChange', 'Planned', 'InProgress', 'Blocked')),
  decision_ref TEXT,
  decision_id TEXT,
  environment_scope TEXT[],
  action_manual_override BOOLEAN,
  state_manual_override BOOLEAN,
  lifecycle_override_reason TEXT,
  lifecycle_override_by TEXT,
  lifecycle_override_at TIMESTAMPTZ,
  owner_team_id TEXT REFERENCES teams(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  developed_by_team_id TEXT REFERENCES teams(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  operated_by_team_id TEXT REFERENCES teams(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  secured_by_team_id TEXT REFERENCES teams(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  integrated_by_team_id TEXT REFERENCES teams(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  supported_by_team_id TEXT REFERENCES teams(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (id, object_type) REFERENCES ea_objects(id, object_type) ON DELETE CASCADE
);

CREATE TABLE integrations (
  id TEXT PRIMARY KEY,
  object_type TEXT NOT NULL DEFAULT 'Integration' CHECK (object_type = 'Integration'),
  domain_id TEXT REFERENCES product_domains(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  domain_edge_id TEXT,
  protocol TEXT,
  integration_type TEXT,
  integration_pattern TEXT,
  data_format TEXT,
  version TEXT,
  has_breaking_changes BOOLEAN,
  coupling_factor DOUBLE PRECISION,
  network_exposure TEXT,
  auth_method TEXT,
  avg_throughput_rps DOUBLE PRECISION,
  peak_throughput_rps DOUBLE PRECISION,
  initiation TEXT,
  implemented_in TEXT,
  commercial_product_id TEXT REFERENCES products(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  commercial_product_edge_id TEXT,
  tempo DOUBLE PRECISION,
  criticality TEXT CHECK (criticality IN ('Low', 'Medium', 'High', 'Critical')),
  tech_debt TEXT CHECK (tech_debt IN ('Low', 'Medium', 'High', 'Critical')),
  architecture_state TEXT CHECK (architecture_state IN ('AsIs', 'Transition', 'Target')),
  portfolio_action TEXT CHECK (portfolio_action IN ('Tolerate', 'Invest', 'Migrate', 'Eliminate')),
  operational_state TEXT CHECK (operational_state IN ('Active', 'Inactive', 'Closed')),
  lifecycle_state TEXT CHECK (lifecycle_state IN ('Planned', 'Live', 'Sunset', 'Retired')),
  work_state TEXT CHECK (work_state IN ('NoChange', 'Planned', 'InProgress', 'Blocked')),
  decision_ref TEXT,
  decision_id TEXT,
  environment_scope TEXT[],
  action_manual_override BOOLEAN,
  state_manual_override BOOLEAN,
  lifecycle_override_reason TEXT,
  lifecycle_override_by TEXT,
  lifecycle_override_at TIMESTAMPTZ,
  owner_team_id TEXT REFERENCES teams(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  developed_by_team_id TEXT REFERENCES teams(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  operated_by_team_id TEXT REFERENCES teams(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  secured_by_team_id TEXT REFERENCES teams(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  integrated_by_team_id TEXT REFERENCES teams(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  supported_by_team_id TEXT REFERENCES teams(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (id, object_type) REFERENCES ea_objects(id, object_type) ON DELETE CASCADE
);

-- ============================================================================
-- 3. Discrete collections, relation tables, portfolio & quality_exceptions (0 JSONB)
-- ============================================================================

CREATE TABLE object_external_ids (
  object_id TEXT NOT NULL,
  object_type TEXT NOT NULL CHECK (object_type IN ('Produktomrade', 'Team')),
  system_key TEXT NOT NULL,
  external_value TEXT NOT NULL,
  PRIMARY KEY (object_id, system_key),
  FOREIGN KEY (object_id, object_type) REFERENCES ea_objects(id, object_type) ON DELETE CASCADE
);

CREATE TABLE integration_via_components (
  integration_id TEXT NOT NULL REFERENCES integrations(id) ON DELETE CASCADE,
  component_id TEXT NOT NULL REFERENCES components(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (integration_id, component_id)
);

CREATE TABLE product_service_vendors (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  vendor_id TEXT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  sort_order INTEGER NOT NULL DEFAULT 0,
  coupling DOUBLE PRECISION,
  contract TEXT,
  move TEXT,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (product_id, vendor_id)
);

CREATE TABLE exception_affected_objects (
  id TEXT PRIMARY KEY,
  exception_id TEXT NOT NULL REFERENCES architecture_exceptions(id) ON DELETE CASCADE,
  object_id TEXT NOT NULL,
  object_type TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  coupling DOUBLE PRECISION,
  contract TEXT,
  move TEXT,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (exception_id, object_id),
  FOREIGN KEY (object_id, object_type) REFERENCES ea_objects(id, object_type) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE capability_realisations (
  id TEXT PRIMARY KEY,
  capability_id TEXT NOT NULL REFERENCES capabilities(id) ON DELETE CASCADE,
  realiser_id TEXT,
  realiser_type TEXT CHECK (realiser_type IN ('Applikation', 'Service', 'Komponent', 'Produkt')),
  unmapped_source_name TEXT,
  coupling DOUBLE PRECISION,
  contract TEXT,
  move TEXT,
  note TEXT,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (
    (realiser_id IS NOT NULL AND realiser_type IS NOT NULL) OR
    (realiser_id IS NULL AND realiser_type IS NULL AND unmapped_source_name IS NOT NULL)
  ),
  FOREIGN KEY (realiser_id, realiser_type) REFERENCES ea_objects(id, object_type) ON DELETE CASCADE
);

CREATE UNIQUE INDEX idx_capability_realisations_pair
  ON capability_realisations (capability_id, realiser_id)
  WHERE realiser_id IS NOT NULL;

CREATE TABLE process_links (
  id TEXT PRIMARY KEY,
  process_id TEXT NOT NULL REFERENCES processes(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL,
  target_type TEXT NOT NULL CHECK (target_type IN ('Formaga', 'Information', 'Applikation', 'Service', 'Integration')),
  relation_kind TEXT NOT NULL CHECK (relation_kind IN ('SUPPORTS_CAPABILITY', 'USES_INFORMATION', 'SUPPORTED_BY_TECH')),
  coupling DOUBLE PRECISION,
  contract TEXT,
  move TEXT,
  creates BOOLEAN,
  reads BOOLEAN,
  updates BOOLEAN,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (process_id, target_id, relation_kind),
  FOREIGN KEY (target_id, target_type) REFERENCES ea_objects(id, object_type) ON DELETE CASCADE
);

CREATE TABLE information_handlings (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('Applikation', 'Service', 'Komponent', 'Integration')),
  information_id TEXT NOT NULL REFERENCES information_assets(id) ON DELETE CASCADE,
  relation_type TEXT NOT NULL CHECK (relation_type IN (
    'MASTER_OF', 'READS', 'WRITES', 'ACCESSES', 'PERSISTS', 'BACKS_UP', 'TRANSPORTS', 'MASTERED_BY'
  )),
  direction TEXT NOT NULL DEFAULT 'actor_to_info' CHECK (direction IN ('actor_to_info', 'info_to_actor')),
  coupling DOUBLE PRECISION,
  contract TEXT,
  move TEXT,
  creates BOOLEAN,
  reads BOOLEAN,
  updates BOOLEAN,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (actor_id, information_id, relation_type, direction),
  FOREIGN KEY (actor_id, actor_type) REFERENCES ea_objects(id, object_type) ON DELETE CASCADE
);

CREATE TABLE information_handling_via_components (
  handling_id TEXT NOT NULL REFERENCES information_handlings(id) ON DELETE CASCADE,
  component_id TEXT NOT NULL REFERENCES components(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (handling_id, component_id)
);

CREATE TABLE object_team_roles (
  id TEXT PRIMARY KEY,
  object_id TEXT NOT NULL,
  object_type TEXT NOT NULL,
  team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  role TEXT NOT NULL CHECK (role IN (
    'OWNED_BY', 'DEVELOPED_BY', 'OPERATED_BY', 'SECURED_BY', 'INTEGRATED_BY', 'SUPPORTED_BY',
    'OWNS', 'OPERATES', 'DEVELOPS', 'SECURES', 'SUPPORTS'
  )),
  direction TEXT NOT NULL DEFAULT 'object_to_team' CHECK (direction IN ('object_to_team', 'team_to_object')),
  coupling DOUBLE PRECISION,
  contract TEXT,
  move TEXT,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (object_id, team_id, role, direction),
  FOREIGN KEY (object_id, object_type) REFERENCES ea_objects(id, object_type) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE team_memberships (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
  team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  relation_type TEXT NOT NULL DEFAULT 'MEMBER_OF' CHECK (relation_type IN ('MEMBER_OF', 'HOLDS_ROLE')),
  role_label TEXT,
  coupling DOUBLE PRECISION,
  contract TEXT,
  move TEXT,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (person_id, team_id, relation_type)
);

CREATE TABLE architecture_relations (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL,
  source_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  target_type TEXT NOT NULL,
  relation_type TEXT NOT NULL CHECK (relation_type IN (
    'REALISES', 'BELONGS_TO_DOMAIN', 'BELONGS_TO', 'EXPOSES_SERVICE', 'CONSUMES_SERVICE',
    'COMMERCIALIZED_AS', 'COMPOSED_OF', 'INTEGRATES', 'MASTERED_BY', 'OWNED_BY', 'OWNS',
    'OPERATES', 'DEVELOPS', 'SECURES', 'SUPPORTS', 'SUPPLIED_BY', 'SUPPLIES', 'MEMBER_OF',
    'EXPOSED_BY', 'FLOWS_TO', 'HOLDS_ROLE', 'CHILD_OF', 'PARENT_OF', 'DEPENDS_ON',
    'RUNS_ON_VERSION', 'HOSTED_ON', 'TRANSPORTS', 'MASTER_OF', 'READS', 'WRITES', 'ACCESSES',
    'PERSISTS', 'BACKS_UP', 'USES_PRODUCT', 'OPERATED_BY', 'DEVELOPED_BY', 'SECURED_BY',
    'INTEGRATED_BY', 'SUPPORTED_BY', 'SUPPORTS_CAPABILITY', 'USES_INFORMATION',
    'SUPPORTED_BY_TECH', 'APPLIES_TO', 'SERVICE_VENDOR'
  )),
  coupling DOUBLE PRECISION,
  contract TEXT,
  move TEXT,
  creates BOOLEAN,
  reads BOOLEAN,
  updates BOOLEAN,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (source_id, source_type) REFERENCES ea_objects(id, object_type) ON DELETE CASCADE,
  FOREIGN KEY (target_id, target_type) REFERENCES ea_objects(id, object_type) ON DELETE CASCADE
);

CREATE INDEX idx_arch_relations_source ON architecture_relations (source_id);
CREATE INDEX idx_arch_relations_target ON architecture_relations (target_id);
CREATE INDEX idx_arch_relations_type ON architecture_relations (relation_type);

CREATE TABLE architecture_relation_via_components (
  relation_id TEXT NOT NULL REFERENCES architecture_relations(id) ON DELETE CASCADE,
  component_id TEXT NOT NULL REFERENCES components(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (relation_id, component_id)
);

CREATE TABLE object_component_versions (
  id TEXT PRIMARY KEY,
  object_id TEXT NOT NULL,
  object_type TEXT NOT NULL DEFAULT 'Applikation' CHECK (object_type IN ('Applikation', 'Service')),
  component_id TEXT NOT NULL REFERENCES components(id) ON DELETE CASCADE,
  version_id TEXT REFERENCES lifecycle_records(id) ON DELETE SET NULL,
  replacement_target_id TEXT,
  notes TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (object_id, object_type) REFERENCES ea_objects(id, object_type) ON DELETE CASCADE
);

CREATE INDEX idx_object_component_versions_obj ON object_component_versions (object_id);
CREATE INDEX idx_object_component_versions_comp ON object_component_versions (component_id);

CREATE TABLE replacement_analyses (
  id TEXT PRIMARY KEY,
  target_object_id TEXT REFERENCES ea_objects(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  domain TEXT,
  current_cost_sek DOUBLE PRECISION,
  tech_debt_years DOUBLE PRECISION,
  criticality TEXT,
  replacement_object_id TEXT REFERENCES ea_objects(id) ON DELETE SET NULL,
  replacement_system_name TEXT,
  target_cost_sek DOUBLE PRECISION,
  status TEXT NOT NULL DEFAULT 'Analyseras',
  rationale TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE obsolescence_affected_objects (
  obsolescence_id TEXT NOT NULL REFERENCES portfolio_obsolescence(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  system_id TEXT NOT NULL,
  system_name TEXT NOT NULL,
  PRIMARY KEY (obsolescence_id, system_id)
);

CREATE TABLE quality_exceptions (
  id TEXT PRIMARY KEY,
  object_id TEXT NOT NULL,
  object_type TEXT NOT NULL,
  exception_scope TEXT NOT NULL CHECK (exception_scope IN (
    'MissingInformationLink',
    'MissingComponentLink',
    'MissingCapabilityLink',
    'MissingDomainLink'
  )),
  reason TEXT NOT NULL CHECK (length(btrim(reason)) >= 5),
  registered_by TEXT NOT NULL,
  registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  review_by TEXT,
  UNIQUE (object_id, exception_scope),
  FOREIGN KEY (object_id, object_type) REFERENCES ea_objects(id, object_type) ON DELETE CASCADE
);

-- ============================================================================
-- 4. Lossless migration from ea_nodes -> ea_objects + 13 entity tables
-- ============================================================================

INSERT INTO ea_objects (
  id, object_type, name, description, external_key, source_of_truth, source_ref,
  last_verified_at, evidence_level, confidence,
  confirmed_at, confirmed_by, needs_review, needs_review_reason, flagged_by, flagged_at,
  revision, created_at, updated_at
)
SELECT
  n.id,
  n.type,
  n.name,
  n.description,
  n.props->>'externalKey',
  n.props->>'sourceOfTruth',
  n.props->>'sourceRef',
  CASE WHEN NULLIF(n.props->>'lastVerifiedAt', '') IS NOT NULL THEN (n.props->>'lastVerifiedAt')::timestamptz ELSE NULL END,
  n.props->>'evidenceLevel',
  CASE WHEN n.props ? 'confidence' AND jsonb_typeof(n.props->'confidence') = 'number' THEN (n.props->>'confidence')::double precision ELSE NULL END,
  CASE WHEN NULLIF(n.props->>'confirmedAt', '') IS NOT NULL THEN (n.props->>'confirmedAt')::timestamptz ELSE NULL END,
  n.props->>'confirmedBy',
  CASE WHEN n.props ? 'needsReview' AND jsonb_typeof(n.props->'needsReview') = 'boolean' THEN (n.props->>'needsReview')::boolean ELSE NULL END,
  n.props->>'needsReviewReason',
  n.props->>'flaggedBy',
  CASE WHEN NULLIF(n.props->>'flaggedAt', '') IS NOT NULL THEN (n.props->>'flaggedAt')::timestamptz ELSE NULL END,
  n.revision,
  n.created_at,
  n.updated_at
FROM ea_nodes n;

INSERT INTO persons (id, email, role_title, employment_type, entra_id, github_username)
SELECT
  n.id,
  n.props->>'email',
  n.props->>'roleTitle',
  n.props->>'employmentType',
  n.props->>'entraId',
  n.props->>'githubUsername'
FROM ea_nodes n WHERE n.type = 'Person';

INSERT INTO product_domains (
  id, parent_domain_id, domain_owner_person_id, owner_team_id,
  cloud_domain_tag, intentionally_cross_domain, cost_center
)
SELECT
  n.id,
  (SELECT p.id FROM ea_nodes p WHERE p.id = n.props->>'parentDomainId' AND p.type = 'Produktomrade'),
  (SELECT p.id FROM ea_nodes p WHERE p.id = n.props->>'domainOwnerPersonId' AND p.type = 'Person'),
  (SELECT t.id FROM ea_nodes t WHERE t.id = n.props->>'ownerTeamId' AND t.type = 'Team'),
  n.props->>'cloudDomainTag',
  CASE WHEN n.props ? 'intentionallyCrossDomain' AND jsonb_typeof(n.props->'intentionallyCrossDomain') = 'boolean' THEN (n.props->>'intentionallyCrossDomain')::boolean ELSE NULL END,
  n.props->>'costCenter'
FROM ea_nodes n WHERE n.type = 'Produktomrade';

INSERT INTO teams (
  id, domain_id, team_type, slack_channel, wiki_url, cost_center, department,
  lead_person_id, product_owner_id
)
SELECT
  n.id,
  (SELECT d.id FROM ea_nodes d WHERE d.id = n.props->>'domainId' AND d.type = 'Produktomrade'),
  n.props->>'teamType',
  n.props->>'slackChannel',
  n.props->>'wikiUrl',
  n.props->>'costCenter',
  n.props->>'department',
  (SELECT p.id FROM ea_nodes p WHERE p.id = n.props->>'leadPersonId' AND p.type = 'Person'),
  (SELECT p.id FROM ea_nodes p WHERE p.id = n.props->>'productOwnerId' AND p.type = 'Person')
FROM ea_nodes n WHERE n.type = 'Team';

INSERT INTO vendors (
  id, legal_name, vendor_domain, legacy_domain, parent_vendor_id, infra_owner_id,
  org_number, organisation_type, country_of_origin, supplier_risk_level,
  dpa_signed, nis2_audited, is_candidate, contract_url, external_contract_ref, explicit_null_flags
)
SELECT
  n.id,
  n.props->>'legalName',
  n.props->>'vendorDomain',
  n.props->>'domain',
  (SELECT v.id FROM ea_nodes v WHERE v.id = n.props->>'parentVendorId' AND v.type = 'Leverantor'),
  (SELECT v.id FROM ea_nodes v WHERE v.id = n.props->>'infraOwnerId' AND v.type = 'Leverantor'),
  n.props->>'orgNumber',
  n.props->>'organisationType',
  n.props->>'countryOfOrigin',
  n.props->>'supplierRiskLevel',
  CASE WHEN n.props ? 'dpaSigned' AND jsonb_typeof(n.props->'dpaSigned') = 'boolean' THEN (n.props->>'dpaSigned')::boolean ELSE NULL END,
  CASE WHEN n.props ? 'nis2Audited' AND jsonb_typeof(n.props->'nis2Audited') = 'boolean' THEN (n.props->>'nis2Audited')::boolean ELSE NULL END,
  CASE WHEN n.props ? 'isCandidate' AND jsonb_typeof(n.props->'isCandidate') = 'boolean' THEN (n.props->>'isCandidate')::boolean ELSE NULL END,
  n.props->>'contractUrl',
  n.props->>'externalContractRef',
  ARRAY(
    SELECT k FROM unnest(ARRAY['dpaSigned', 'nis2Audited']) AS k
    WHERE n.props ? k AND jsonb_typeof(n.props->k) = 'null'
  )
FROM ea_nodes n WHERE n.type = 'Leverantor';

INSERT INTO products (
  id, vendor_id, infra_owner_id, owner_team_id, sla_availability, contract_url,
  external_contract_ref, product_category, license_model, support_tier, is_candidate, criticality,
  architecture_state, portfolio_action, action_manual_override, state_manual_override,
  lifecycle_override_reason, lifecycle_override_by, lifecycle_override_at
)
SELECT
  n.id,
  (SELECT v.id FROM ea_nodes v WHERE v.id = n.props->>'vendorId' AND v.type = 'Leverantor'),
  (SELECT v.id FROM ea_nodes v WHERE v.id = n.props->>'infraOwnerId' AND v.type = 'Leverantor'),
  (SELECT t.id FROM ea_nodes t WHERE t.id = n.props->>'ownerTeamId' AND t.type = 'Team'),
  n.props->>'slaAvailability',
  n.props->>'contractUrl',
  n.props->>'externalContractRef',
  n.props->>'productCategory',
  n.props->>'licenseModel',
  n.props->>'supportTier',
  CASE WHEN n.props ? 'isCandidate' AND jsonb_typeof(n.props->'isCandidate') = 'boolean' THEN (n.props->>'isCandidate')::boolean ELSE NULL END,
  n.props->>'criticality',
  n.props->>'architectureState',
  n.props->>'portfolioAction',
  CASE WHEN n.props ? 'actionManualOverride' AND jsonb_typeof(n.props->'actionManualOverride') = 'boolean' THEN (n.props->>'actionManualOverride')::boolean ELSE NULL END,
  CASE WHEN n.props ? 'stateManualOverride' AND jsonb_typeof(n.props->'stateManualOverride') = 'boolean' THEN (n.props->>'stateManualOverride')::boolean ELSE NULL END,
  n.props->>'lifecycleOverrideReason',
  n.props->>'lifecycleOverrideBy',
  CASE WHEN NULLIF(n.props->>'lifecycleOverrideAt', '') IS NOT NULL THEN (n.props->>'lifecycleOverrideAt')::timestamptz ELSE NULL END
FROM ea_nodes n WHERE n.type = 'Produkt';

INSERT INTO capabilities (
  id, code, perspective, level, parent_id, domain_id, capability_category, domain_category,
  strategic_type, criticality, maturity_now, maturity_target, maturity_note, is_draft,
  business_owner_person_id, owner_team_id, supported_by_team_id, downtime_impact_per_hour_sek, impact_note,
  architecture_state, portfolio_action, action_manual_override, state_manual_override,
  lifecycle_override_reason, lifecycle_override_by, lifecycle_override_at
)
SELECT
  n.id,
  NULLIF(btrim(n.props->>'code'), ''),
  n.props->>'perspective',
  CASE WHEN n.props ? 'level' AND jsonb_typeof(n.props->'level') = 'number' THEN (n.props->>'level')::integer ELSE NULL END,
  (SELECT c.id FROM ea_nodes c WHERE c.id = n.props->>'parentId' AND c.type = 'Formaga'),
  (SELECT d.id FROM ea_nodes d WHERE d.id = n.props->>'domainId' AND d.type = 'Produktomrade'),
  n.props->>'capabilityCategory',
  n.props->>'domainCategory',
  n.props->>'strategicType',
  n.props->>'criticality',
  CASE WHEN n.props ? 'maturityNow' AND jsonb_typeof(n.props->'maturityNow') = 'number' THEN (n.props->>'maturityNow')::double precision ELSE NULL END,
  CASE WHEN n.props ? 'maturityTarget' AND jsonb_typeof(n.props->'maturityTarget') = 'number' THEN (n.props->>'maturityTarget')::double precision ELSE NULL END,
  n.props->>'maturityNote',
  CASE WHEN n.props ? 'isDraft' AND jsonb_typeof(n.props->'isDraft') = 'boolean' THEN (n.props->>'isDraft')::boolean ELSE NULL END,
  (SELECT p.id FROM ea_nodes p WHERE p.id = n.props->>'businessOwnerPersonId' AND p.type = 'Person'),
  (SELECT t.id FROM ea_nodes t WHERE t.id = n.props->>'ownerTeamId' AND t.type = 'Team'),
  (SELECT t.id FROM ea_nodes t WHERE t.id = n.props->>'supportedByTeamId' AND t.type = 'Team'),
  CASE WHEN n.props ? 'downtimeImpactPerHourSek' AND jsonb_typeof(n.props->'downtimeImpactPerHourSek') = 'number' THEN (n.props->>'downtimeImpactPerHourSek')::double precision ELSE NULL END,
  n.props->>'impactNote',
  n.props->>'architectureState',
  n.props->>'portfolioAction',
  CASE WHEN n.props ? 'actionManualOverride' AND jsonb_typeof(n.props->'actionManualOverride') = 'boolean' THEN (n.props->>'actionManualOverride')::boolean ELSE NULL END,
  CASE WHEN n.props ? 'stateManualOverride' AND jsonb_typeof(n.props->'stateManualOverride') = 'boolean' THEN (n.props->>'stateManualOverride')::boolean ELSE NULL END,
  n.props->>'lifecycleOverrideReason',
  n.props->>'lifecycleOverrideBy',
  CASE WHEN NULLIF(n.props->>'lifecycleOverrideAt', '') IS NOT NULL THEN (n.props->>'lifecycleOverrideAt')::timestamptz ELSE NULL END
FROM ea_nodes n WHERE n.type = 'Formaga';

INSERT INTO processes (id, code, process_category, parent_process_id, domain_id, owner_person_id)
SELECT
  n.id,
  NULLIF(btrim(n.props->>'code'), ''),
  n.props->>'processCategory',
  (SELECT pr.id FROM ea_nodes pr WHERE pr.id = n.props->>'parentProcessId' AND pr.type = 'Process'),
  (SELECT d.id FROM ea_nodes d WHERE d.id = n.props->>'domainId' AND d.type = 'Produktomrade'),
  (SELECT p.id FROM ea_nodes p WHERE p.id = n.props->>'ownerPersonId' AND p.type = 'Person')
FROM ea_nodes n WHERE n.type = 'Process';

INSERT INTO information_assets (
  id, parent_information_id, information_domain, gdpr, security, data_owner_person_id,
  format_type, confidentiality, integrity, availability, article9_sensitive, has_free_text_fields,
  retention_requirement, purging_capability, data_residency, nis2_scope, rpo_hours, rto_hours,
  encryption_at_rest, encryption_in_transit, audit_logging_required, explicit_null_flags
)
SELECT
  n.id,
  (SELECT inf.id FROM ea_nodes inf WHERE inf.id = n.props->>'parentInformationId' AND inf.type = 'Information'),
  n.props->>'domain',
  CASE WHEN n.props ? 'gdpr' AND jsonb_typeof(n.props->'gdpr') = 'boolean' THEN (n.props->>'gdpr')::boolean ELSE NULL END,
  n.props->>'security',
  (SELECT p.id FROM ea_nodes p WHERE p.id = n.props->>'dataOwnerPersonId' AND p.type = 'Person'),
  n.props->>'formatType',
  n.props->>'confidentiality',
  n.props->>'integrity',
  n.props->>'availability',
  CASE WHEN n.props ? 'article9Sensitive' AND jsonb_typeof(n.props->'article9Sensitive') = 'boolean' THEN (n.props->>'article9Sensitive')::boolean ELSE NULL END,
  CASE WHEN n.props ? 'hasFreeTextFields' AND jsonb_typeof(n.props->'hasFreeTextFields') = 'boolean' THEN (n.props->>'hasFreeTextFields')::boolean ELSE NULL END,
  n.props->>'retentionRequirement',
  n.props->>'purgingCapability',
  n.props->>'dataResidency',
  CASE WHEN n.props ? 'nis2Scope' AND jsonb_typeof(n.props->'nis2Scope') = 'boolean' THEN (n.props->>'nis2Scope')::boolean ELSE NULL END,
  CASE WHEN n.props ? 'rpoHours' AND jsonb_typeof(n.props->'rpoHours') = 'number' THEN (n.props->>'rpoHours')::double precision ELSE NULL END,
  CASE WHEN n.props ? 'rtoHours' AND jsonb_typeof(n.props->'rtoHours') = 'number' THEN (n.props->>'rtoHours')::double precision ELSE NULL END,
  CASE WHEN n.props ? 'encryptionAtRest' AND jsonb_typeof(n.props->'encryptionAtRest') = 'boolean' THEN (n.props->>'encryptionAtRest')::boolean ELSE NULL END,
  CASE WHEN n.props ? 'encryptionInTransit' AND jsonb_typeof(n.props->'encryptionInTransit') = 'boolean' THEN (n.props->>'encryptionInTransit')::boolean ELSE NULL END,
  CASE WHEN n.props ? 'auditLoggingRequired' AND jsonb_typeof(n.props->'auditLoggingRequired') = 'boolean' THEN (n.props->>'auditLoggingRequired')::boolean ELSE NULL END,
  ARRAY(
    SELECT k FROM unnest(ARRAY[
      'gdpr', 'article9Sensitive', 'hasFreeTextFields', 'nis2Scope',
      'encryptionAtRest', 'encryptionInTransit', 'auditLoggingRequired'
    ]) AS k
    WHERE n.props ? k AND jsonb_typeof(n.props->k) = 'null'
  )
FROM ea_nodes n WHERE n.type = 'Information';

INSERT INTO architecture_exceptions (
  id, code, exception_domain, severity, status, expires_at,
  owner_team_id, approved_by_person_id, decision_id, remediation_plan
)
SELECT
  n.id,
  NULLIF(btrim(n.props->>'code'), ''),
  n.props->>'exceptionDomain',
  n.props->>'severity',
  n.props->>'status',
  n.props->>'expiresAt',
  (SELECT t.id FROM ea_nodes t WHERE t.id = n.props->>'ownerTeamId' AND t.type = 'Team'),
  (SELECT p.id FROM ea_nodes p WHERE p.id = n.props->>'approvedByPersonId' AND p.type = 'Person'),
  n.props->>'decisionId',
  n.props->>'remediationPlan'
FROM ea_nodes n WHERE n.type = 'Avvikelse';

INSERT INTO applications (
  id, aliases, domain_id, intentionally_cross_domain, system_owner_person_id, system_manager_person_id,
  target_availability_slo, target_latency_p99_ms, service_window, decommission_target_year,
  annual_tco_sek, documentation_url, tech_debt_description, application_type, application_role,
  delivery_model, deploy_model, technical_control, technical_visibility, semantic_classification_status,
  classification_comment, entra_app_ids, access_owner_team_id, sso_status, credential_expiry_date,
  commercial_product_id, tempo, criticality, tech_debt, architecture_state, portfolio_action,
  operational_state, lifecycle_state, work_state, decision_ref, decision_id, environment_scope,
  action_manual_override, state_manual_override, lifecycle_override_reason, lifecycle_override_by, lifecycle_override_at,
  owner_team_id, developed_by_team_id, operated_by_team_id, secured_by_team_id, integrated_by_team_id, supported_by_team_id
)
SELECT
  n.id,
  CASE WHEN jsonb_typeof(n.props->'aliases') = 'array' THEN ARRAY(SELECT jsonb_array_elements_text(n.props->'aliases')) ELSE NULL::text[] END,
  (SELECT d.id FROM ea_nodes d WHERE d.id = n.props->>'domainId' AND d.type = 'Produktomrade'),
  CASE WHEN n.props ? 'intentionallyCrossDomain' AND jsonb_typeof(n.props->'intentionallyCrossDomain') = 'boolean' THEN (n.props->>'intentionallyCrossDomain')::boolean ELSE NULL END,
  (SELECT p.id FROM ea_nodes p WHERE p.id = n.props->>'systemOwnerPersonId' AND p.type = 'Person'),
  (SELECT p.id FROM ea_nodes p WHERE p.id = n.props->>'systemManagerPersonId' AND p.type = 'Person'),
  n.props->>'targetAvailabilitySlo',
  CASE WHEN n.props ? 'targetLatencyP99Ms' AND jsonb_typeof(n.props->'targetLatencyP99Ms') = 'number' THEN (n.props->>'targetLatencyP99Ms')::double precision ELSE NULL END,
  n.props->>'serviceWindow',
  n.props->>'decommissionTargetYear',
  CASE WHEN n.props ? 'annualTcoSek' AND jsonb_typeof(n.props->'annualTcoSek') = 'number' THEN (n.props->>'annualTcoSek')::double precision ELSE NULL END,
  n.props->>'documentationUrl',
  n.props->>'techDebtDescription',
  n.props->>'applicationType',
  n.props->>'applicationRole',
  n.props->>'deliveryModel',
  n.props->>'deployModel',
  n.props->>'technicalControl',
  n.props->>'technicalVisibility',
  n.props->>'semanticClassificationStatus',
  n.props->>'classificationComment',
  CASE WHEN jsonb_typeof(n.props->'entraAppIds') = 'array' THEN ARRAY(SELECT jsonb_array_elements_text(n.props->'entraAppIds')) ELSE NULL::text[] END,
  (SELECT t.id FROM ea_nodes t WHERE t.id = n.props->>'accessOwnerTeamId' AND t.type = 'Team'),
  n.props->>'ssoStatus',
  n.props->>'credentialExpiryDate',
  (SELECT p.id FROM ea_nodes p WHERE p.id = n.props->>'commercialProductId' AND p.type = 'Produkt'),
  CASE WHEN n.props ? 'tempo' AND jsonb_typeof(n.props->'tempo') = 'number' THEN (n.props->>'tempo')::double precision ELSE NULL END,
  n.props->>'criticality',
  n.props->>'techDebt',
  n.props->>'architectureState',
  n.props->>'portfolioAction',
  n.props->>'operationalState',
  n.props->>'lifecycleState',
  n.props->>'workState',
  n.props->>'decisionRef',
  n.props->>'decisionId',
  CASE WHEN jsonb_typeof(n.props->'environmentScope') = 'array' THEN ARRAY(SELECT jsonb_array_elements_text(n.props->'environmentScope')) ELSE NULL::text[] END,
  CASE WHEN n.props ? 'actionManualOverride' AND jsonb_typeof(n.props->'actionManualOverride') = 'boolean' THEN (n.props->>'actionManualOverride')::boolean ELSE NULL END,
  CASE WHEN n.props ? 'stateManualOverride' AND jsonb_typeof(n.props->'stateManualOverride') = 'boolean' THEN (n.props->>'stateManualOverride')::boolean ELSE NULL END,
  n.props->>'lifecycleOverrideReason',
  n.props->>'lifecycleOverrideBy',
  CASE WHEN NULLIF(n.props->>'lifecycleOverrideAt', '') IS NOT NULL THEN (n.props->>'lifecycleOverrideAt')::timestamptz ELSE NULL END,
  (SELECT t.id FROM ea_nodes t WHERE t.id = n.props->>'ownerTeamId' AND t.type = 'Team'),
  (SELECT t.id FROM ea_nodes t WHERE t.id = n.props->>'developedByTeamId' AND t.type = 'Team'),
  (SELECT t.id FROM ea_nodes t WHERE t.id = n.props->>'operatedByTeamId' AND t.type = 'Team'),
  (SELECT t.id FROM ea_nodes t WHERE t.id = n.props->>'securedByTeamId' AND t.type = 'Team'),
  (SELECT t.id FROM ea_nodes t WHERE t.id = n.props->>'integratedByTeamId' AND t.type = 'Team'),
  (SELECT t.id FROM ea_nodes t WHERE t.id = n.props->>'supportedByTeamId' AND t.type = 'Team')
FROM ea_nodes n WHERE n.type = 'Applikation';

INSERT INTO services (
  id, domain_id, intentionally_cross_domain, service_type, service_kind, service_tier, slo_class,
  owning_application_id, exposed_by_app_id, contract_ref, target_availability_slo,
  commercial_product_id, tempo, criticality, tech_debt, architecture_state, portfolio_action,
  operational_state, lifecycle_state, work_state, decision_ref, decision_id, environment_scope,
  action_manual_override, state_manual_override, lifecycle_override_reason, lifecycle_override_by, lifecycle_override_at,
  owner_team_id, developed_by_team_id, operated_by_team_id, secured_by_team_id, integrated_by_team_id, supported_by_team_id
)
SELECT
  n.id,
  (SELECT d.id FROM ea_nodes d WHERE d.id = n.props->>'domainId' AND d.type = 'Produktomrade'),
  CASE WHEN n.props ? 'intentionallyCrossDomain' AND jsonb_typeof(n.props->'intentionallyCrossDomain') = 'boolean' THEN (n.props->>'intentionallyCrossDomain')::boolean ELSE NULL END,
  n.props->>'serviceType',
  n.props->>'serviceKind',
  n.props->>'serviceTier',
  n.props->>'sloClass',
  (SELECT a.id FROM ea_nodes a WHERE a.id = n.props->>'owningApplicationId' AND a.type = 'Applikation'),
  (SELECT a.id FROM ea_nodes a WHERE a.id = n.props->>'exposedByAppId' AND a.type = 'Applikation'),
  n.props->>'contractRef',
  n.props->>'targetAvailabilitySlo',
  (SELECT p.id FROM ea_nodes p WHERE p.id = n.props->>'commercialProductId' AND p.type = 'Produkt'),
  CASE WHEN n.props ? 'tempo' AND jsonb_typeof(n.props->'tempo') = 'number' THEN (n.props->>'tempo')::double precision ELSE NULL END,
  n.props->>'criticality',
  n.props->>'techDebt',
  n.props->>'architectureState',
  n.props->>'portfolioAction',
  n.props->>'operationalState',
  n.props->>'lifecycleState',
  n.props->>'workState',
  n.props->>'decisionRef',
  n.props->>'decisionId',
  CASE WHEN jsonb_typeof(n.props->'environmentScope') = 'array' THEN ARRAY(SELECT jsonb_array_elements_text(n.props->'environmentScope')) ELSE NULL::text[] END,
  CASE WHEN n.props ? 'actionManualOverride' AND jsonb_typeof(n.props->'actionManualOverride') = 'boolean' THEN (n.props->>'actionManualOverride')::boolean ELSE NULL END,
  CASE WHEN n.props ? 'stateManualOverride' AND jsonb_typeof(n.props->'stateManualOverride') = 'boolean' THEN (n.props->>'stateManualOverride')::boolean ELSE NULL END,
  n.props->>'lifecycleOverrideReason',
  n.props->>'lifecycleOverrideBy',
  CASE WHEN NULLIF(n.props->>'lifecycleOverrideAt', '') IS NOT NULL THEN (n.props->>'lifecycleOverrideAt')::timestamptz ELSE NULL END,
  (SELECT t.id FROM ea_nodes t WHERE t.id = n.props->>'ownerTeamId' AND t.type = 'Team'),
  (SELECT t.id FROM ea_nodes t WHERE t.id = n.props->>'developedByTeamId' AND t.type = 'Team'),
  (SELECT t.id FROM ea_nodes t WHERE t.id = n.props->>'operatedByTeamId' AND t.type = 'Team'),
  (SELECT t.id FROM ea_nodes t WHERE t.id = n.props->>'securedByTeamId' AND t.type = 'Team'),
  (SELECT t.id FROM ea_nodes t WHERE t.id = n.props->>'integratedByTeamId' AND t.type = 'Team'),
  (SELECT t.id FROM ea_nodes t WHERE t.id = n.props->>'supportedByTeamId' AND t.type = 'Team')
FROM ea_nodes n WHERE n.type = 'Service';

INSERT INTO components (
  id, domain_id, intentionally_cross_domain, component_type, version, vendor_or_source,
  end_of_life_date, eol_product_slug, track_lifecycle, tech_radar_status, license_type,
  has_known_vulnerabilities, cve_severity_max, shared_consumer_count,
  commercial_product_id, tempo, criticality, tech_debt, architecture_state, portfolio_action,
  operational_state, lifecycle_state, work_state, decision_ref, decision_id, environment_scope,
  action_manual_override, state_manual_override, lifecycle_override_reason, lifecycle_override_by, lifecycle_override_at,
  owner_team_id, developed_by_team_id, operated_by_team_id, secured_by_team_id, integrated_by_team_id, supported_by_team_id
)
SELECT
  n.id,
  (SELECT d.id FROM ea_nodes d WHERE d.id = n.props->>'domainId' AND d.type = 'Produktomrade'),
  CASE WHEN n.props ? 'intentionallyCrossDomain' AND jsonb_typeof(n.props->'intentionallyCrossDomain') = 'boolean' THEN (n.props->>'intentionallyCrossDomain')::boolean ELSE NULL END,
  n.props->>'componentType',
  n.props->>'version',
  n.props->>'vendorOrSource',
  n.props->>'endOfLifeDate',
  n.props->>'eolProductSlug',
  CASE WHEN n.props ? 'trackLifecycle' AND jsonb_typeof(n.props->'trackLifecycle') = 'boolean' THEN (n.props->>'trackLifecycle')::boolean ELSE NULL END,
  n.props->>'techRadarStatus',
  n.props->>'licenseType',
  CASE WHEN n.props ? 'hasKnownVulnerabilities' AND jsonb_typeof(n.props->'hasKnownVulnerabilities') = 'boolean' THEN (n.props->>'hasKnownVulnerabilities')::boolean ELSE NULL END,
  n.props->>'cveSeverityMax',
  CASE WHEN n.props ? 'sharedConsumerCount' AND jsonb_typeof(n.props->'sharedConsumerCount') = 'number' THEN (n.props->>'sharedConsumerCount')::integer ELSE NULL END,
  (SELECT p.id FROM ea_nodes p WHERE p.id = n.props->>'commercialProductId' AND p.type = 'Produkt'),
  CASE WHEN n.props ? 'tempo' AND jsonb_typeof(n.props->'tempo') = 'number' THEN (n.props->>'tempo')::double precision ELSE NULL END,
  n.props->>'criticality',
  n.props->>'techDebt',
  n.props->>'architectureState',
  n.props->>'portfolioAction',
  n.props->>'operationalState',
  n.props->>'lifecycleState',
  n.props->>'workState',
  n.props->>'decisionRef',
  n.props->>'decisionId',
  CASE WHEN jsonb_typeof(n.props->'environmentScope') = 'array' THEN ARRAY(SELECT jsonb_array_elements_text(n.props->'environmentScope')) ELSE NULL::text[] END,
  CASE WHEN n.props ? 'actionManualOverride' AND jsonb_typeof(n.props->'actionManualOverride') = 'boolean' THEN (n.props->>'actionManualOverride')::boolean ELSE NULL END,
  CASE WHEN n.props ? 'stateManualOverride' AND jsonb_typeof(n.props->'stateManualOverride') = 'boolean' THEN (n.props->>'stateManualOverride')::boolean ELSE NULL END,
  n.props->>'lifecycleOverrideReason',
  n.props->>'lifecycleOverrideBy',
  CASE WHEN NULLIF(n.props->>'lifecycleOverrideAt', '') IS NOT NULL THEN (n.props->>'lifecycleOverrideAt')::timestamptz ELSE NULL END,
  (SELECT t.id FROM ea_nodes t WHERE t.id = n.props->>'ownerTeamId' AND t.type = 'Team'),
  (SELECT t.id FROM ea_nodes t WHERE t.id = n.props->>'developedByTeamId' AND t.type = 'Team'),
  (SELECT t.id FROM ea_nodes t WHERE t.id = n.props->>'operatedByTeamId' AND t.type = 'Team'),
  (SELECT t.id FROM ea_nodes t WHERE t.id = n.props->>'securedByTeamId' AND t.type = 'Team'),
  (SELECT t.id FROM ea_nodes t WHERE t.id = n.props->>'integratedByTeamId' AND t.type = 'Team'),
  (SELECT t.id FROM ea_nodes t WHERE t.id = n.props->>'supportedByTeamId' AND t.type = 'Team')
FROM ea_nodes n WHERE n.type = 'Komponent';

INSERT INTO integrations (
  id, domain_id, protocol, integration_type, integration_pattern, data_format, version,
  has_breaking_changes, coupling_factor, network_exposure, auth_method, avg_throughput_rps,
  peak_throughput_rps, initiation, implemented_in,
  commercial_product_id, tempo, criticality, tech_debt, architecture_state, portfolio_action,
  operational_state, lifecycle_state, work_state, decision_ref, decision_id, environment_scope,
  action_manual_override, state_manual_override, lifecycle_override_reason, lifecycle_override_by, lifecycle_override_at,
  owner_team_id, developed_by_team_id, operated_by_team_id, secured_by_team_id, integrated_by_team_id, supported_by_team_id
)
SELECT
  n.id,
  (SELECT d.id FROM ea_nodes d WHERE d.id = n.props->>'domainId' AND d.type = 'Produktomrade'),
  n.props->>'protocol',
  n.props->>'integrationType',
  n.props->>'integrationPattern',
  n.props->>'dataFormat',
  n.props->>'version',
  CASE WHEN n.props ? 'hasBreakingChanges' AND jsonb_typeof(n.props->'hasBreakingChanges') = 'boolean' THEN (n.props->>'hasBreakingChanges')::boolean ELSE NULL END,
  CASE WHEN n.props ? 'couplingFactor' AND jsonb_typeof(n.props->'couplingFactor') = 'number' THEN (n.props->>'couplingFactor')::double precision ELSE NULL END,
  n.props->>'networkExposure',
  n.props->>'authMethod',
  CASE WHEN n.props ? 'avgThroughputRps' AND jsonb_typeof(n.props->'avgThroughputRps') = 'number' THEN (n.props->>'avgThroughputRps')::double precision ELSE NULL END,
  CASE WHEN n.props ? 'peakThroughputRps' AND jsonb_typeof(n.props->'peakThroughputRps') = 'number' THEN (n.props->>'peakThroughputRps')::double precision ELSE NULL END,
  n.props->>'initiation',
  n.props->>'implementedIn',
  (SELECT p.id FROM ea_nodes p WHERE p.id = n.props->>'commercialProductId' AND p.type = 'Produkt'),
  CASE WHEN n.props ? 'tempo' AND jsonb_typeof(n.props->'tempo') = 'number' THEN (n.props->>'tempo')::double precision ELSE NULL END,
  n.props->>'criticality',
  n.props->>'techDebt',
  n.props->>'architectureState',
  n.props->>'portfolioAction',
  n.props->>'operationalState',
  n.props->>'lifecycleState',
  n.props->>'workState',
  n.props->>'decisionRef',
  n.props->>'decisionId',
  CASE WHEN jsonb_typeof(n.props->'environmentScope') = 'array' THEN ARRAY(SELECT jsonb_array_elements_text(n.props->'environmentScope')) ELSE NULL::text[] END,
  CASE WHEN n.props ? 'actionManualOverride' AND jsonb_typeof(n.props->'actionManualOverride') = 'boolean' THEN (n.props->>'actionManualOverride')::boolean ELSE NULL END,
  CASE WHEN n.props ? 'stateManualOverride' AND jsonb_typeof(n.props->'stateManualOverride') = 'boolean' THEN (n.props->>'stateManualOverride')::boolean ELSE NULL END,
  n.props->>'lifecycleOverrideReason',
  n.props->>'lifecycleOverrideBy',
  CASE WHEN NULLIF(n.props->>'lifecycleOverrideAt', '') IS NOT NULL THEN (n.props->>'lifecycleOverrideAt')::timestamptz ELSE NULL END,
  (SELECT t.id FROM ea_nodes t WHERE t.id = n.props->>'ownerTeamId' AND t.type = 'Team'),
  (SELECT t.id FROM ea_nodes t WHERE t.id = n.props->>'developedByTeamId' AND t.type = 'Team'),
  (SELECT t.id FROM ea_nodes t WHERE t.id = n.props->>'operatedByTeamId' AND t.type = 'Team'),
  (SELECT t.id FROM ea_nodes t WHERE t.id = n.props->>'securedByTeamId' AND t.type = 'Team'),
  (SELECT t.id FROM ea_nodes t WHERE t.id = n.props->>'integratedByTeamId' AND t.type = 'Team'),
  (SELECT t.id FROM ea_nodes t WHERE t.id = n.props->>'supportedByTeamId' AND t.type = 'Team')
FROM ea_nodes n WHERE n.type = 'Integration';

-- Child collections from ea_nodes.props
INSERT INTO object_external_ids (object_id, object_type, system_key, external_value)
SELECT n.id, n.type, kv.key, kv.value
FROM ea_nodes n
CROSS JOIN LATERAL jsonb_each_text(n.props->'externalIds') AS kv
WHERE n.type IN ('Produktomrade', 'Team')
  AND jsonb_typeof(n.props->'externalIds') = 'object'
ON CONFLICT DO NOTHING;

INSERT INTO integration_via_components (integration_id, component_id, sort_order)
SELECT n.id, comp.id, (arr.ord - 1)::integer
FROM ea_nodes n
CROSS JOIN LATERAL jsonb_array_elements_text(n.props->'viaComponentIds') WITH ORDINALITY AS arr(cid, ord)
JOIN ea_nodes comp ON comp.id = arr.cid AND comp.type = 'Komponent'
WHERE n.type = 'Integration'
  AND jsonb_typeof(n.props->'viaComponentIds') = 'array'
ON CONFLICT DO NOTHING;

INSERT INTO product_service_vendors (id, product_id, vendor_id, sort_order)
SELECT 'edge-' || n.id || '-sv-' || v.id, n.id, v.id, (arr.ord - 1)::integer
FROM ea_nodes n
CROSS JOIN LATERAL jsonb_array_elements_text(n.props->'serviceVendorIds') WITH ORDINALITY AS arr(vid, ord)
JOIN ea_nodes v ON v.id = arr.vid AND v.type = 'Leverantor'
WHERE n.type = 'Produkt'
  AND jsonb_typeof(n.props->'serviceVendorIds') = 'array'
ON CONFLICT DO NOTHING;

INSERT INTO exception_affected_objects (id, exception_id, object_id, object_type, sort_order)
SELECT 'edge-' || n.id || '-applies-' || tgt.id, n.id, tgt.id, tgt.type, (arr.ord - 1)::integer
FROM ea_nodes n
CROSS JOIN LATERAL jsonb_array_elements_text(n.props->'affectedObjectIds') WITH ORDINALITY AS arr(oid, ord)
JOIN ea_nodes tgt ON tgt.id = arr.oid
WHERE n.type = 'Avvikelse'
  AND jsonb_typeof(n.props->'affectedObjectIds') = 'array'
ON CONFLICT DO NOTHING;

-- Populate object_team_roles from scalar team FK columns
INSERT INTO object_team_roles (id, object_id, object_type, team_id, role, direction)
SELECT 'edge-' || src.id || '-owned-' || src.team_id, src.id, src.object_type, src.team_id, src.role, 'object_to_team'
FROM (
  SELECT id, object_type, owner_team_id AS team_id, 'OWNED_BY' AS role FROM applications WHERE owner_team_id IS NOT NULL
  UNION ALL SELECT id, object_type, developed_by_team_id, 'DEVELOPED_BY' FROM applications WHERE developed_by_team_id IS NOT NULL
  UNION ALL SELECT id, object_type, operated_by_team_id, 'OPERATED_BY' FROM applications WHERE operated_by_team_id IS NOT NULL
  UNION ALL SELECT id, object_type, secured_by_team_id, 'SECURED_BY' FROM applications WHERE secured_by_team_id IS NOT NULL
  UNION ALL SELECT id, object_type, integrated_by_team_id, 'INTEGRATED_BY' FROM applications WHERE integrated_by_team_id IS NOT NULL
  UNION ALL SELECT id, object_type, supported_by_team_id, 'SUPPORTED_BY' FROM applications WHERE supported_by_team_id IS NOT NULL
  UNION ALL SELECT id, object_type, owner_team_id, 'OWNED_BY' FROM services WHERE owner_team_id IS NOT NULL
  UNION ALL SELECT id, object_type, developed_by_team_id, 'DEVELOPED_BY' FROM services WHERE developed_by_team_id IS NOT NULL
  UNION ALL SELECT id, object_type, operated_by_team_id, 'OPERATED_BY' FROM services WHERE operated_by_team_id IS NOT NULL
  UNION ALL SELECT id, object_type, secured_by_team_id, 'SECURED_BY' FROM services WHERE secured_by_team_id IS NOT NULL
  UNION ALL SELECT id, object_type, integrated_by_team_id, 'INTEGRATED_BY' FROM services WHERE integrated_by_team_id IS NOT NULL
  UNION ALL SELECT id, object_type, supported_by_team_id, 'SUPPORTED_BY' FROM services WHERE supported_by_team_id IS NOT NULL
  UNION ALL SELECT id, object_type, owner_team_id, 'OWNED_BY' FROM components WHERE owner_team_id IS NOT NULL
  UNION ALL SELECT id, object_type, developed_by_team_id, 'DEVELOPED_BY' FROM components WHERE developed_by_team_id IS NOT NULL
  UNION ALL SELECT id, object_type, operated_by_team_id, 'OPERATED_BY' FROM components WHERE operated_by_team_id IS NOT NULL
  UNION ALL SELECT id, object_type, secured_by_team_id, 'SECURED_BY' FROM components WHERE secured_by_team_id IS NOT NULL
  UNION ALL SELECT id, object_type, integrated_by_team_id, 'INTEGRATED_BY' FROM components WHERE integrated_by_team_id IS NOT NULL
  UNION ALL SELECT id, object_type, supported_by_team_id, 'SUPPORTED_BY' FROM components WHERE supported_by_team_id IS NOT NULL
  UNION ALL SELECT id, object_type, owner_team_id, 'OWNED_BY' FROM integrations WHERE owner_team_id IS NOT NULL
  UNION ALL SELECT id, object_type, developed_by_team_id, 'DEVELOPED_BY' FROM integrations WHERE developed_by_team_id IS NOT NULL
  UNION ALL SELECT id, object_type, operated_by_team_id, 'OPERATED_BY' FROM integrations WHERE operated_by_team_id IS NOT NULL
  UNION ALL SELECT id, object_type, secured_by_team_id, 'SECURED_BY' FROM integrations WHERE secured_by_team_id IS NOT NULL
  UNION ALL SELECT id, object_type, integrated_by_team_id, 'INTEGRATED_BY' FROM integrations WHERE integrated_by_team_id IS NOT NULL
  UNION ALL SELECT id, object_type, supported_by_team_id, 'SUPPORTED_BY' FROM integrations WHERE supported_by_team_id IS NOT NULL
  UNION ALL SELECT id, object_type, owner_team_id, 'OWNED_BY' FROM capabilities WHERE owner_team_id IS NOT NULL
  UNION ALL SELECT id, object_type, supported_by_team_id, 'SUPPORTED_BY' FROM capabilities WHERE supported_by_team_id IS NOT NULL
  UNION ALL SELECT id, object_type, owner_team_id, 'OWNED_BY' FROM products WHERE owner_team_id IS NOT NULL
  UNION ALL SELECT id, object_type, owner_team_id, 'OWNED_BY' FROM product_domains WHERE owner_team_id IS NOT NULL
  UNION ALL SELECT id, object_type, owner_team_id, 'OWNED_BY' FROM architecture_exceptions WHERE owner_team_id IS NOT NULL
) AS src
ON CONFLICT (object_id, team_id, role, direction) DO NOTHING;

-- ============================================================================
-- 5. Lossless migration from ea_edges -> scalar FKs & discrete relation tables
-- ============================================================================

-- 5a. BELONGS_TO_DOMAIN scalar projection on the 7 domain-scoped tables
UPDATE applications a SET domain_id = e.target_id, domain_edge_id = e.id
FROM ea_edges e JOIN ea_nodes t ON t.id = e.target_id AND t.type = 'Produktomrade'
WHERE e.source_id = a.id AND e.type = 'BELONGS_TO_DOMAIN' AND (a.domain_id IS NULL OR a.domain_id = e.target_id)
  AND e.coupling IS NULL AND e.contract IS NULL AND e.move IS NULL;

UPDATE services s SET domain_id = e.target_id, domain_edge_id = e.id
FROM ea_edges e JOIN ea_nodes t ON t.id = e.target_id AND t.type = 'Produktomrade'
WHERE e.source_id = s.id AND e.type = 'BELONGS_TO_DOMAIN' AND (s.domain_id IS NULL OR s.domain_id = e.target_id)
  AND e.coupling IS NULL AND e.contract IS NULL AND e.move IS NULL;

UPDATE components c SET domain_id = e.target_id, domain_edge_id = e.id
FROM ea_edges e JOIN ea_nodes t ON t.id = e.target_id AND t.type = 'Produktomrade'
WHERE e.source_id = c.id AND e.type = 'BELONGS_TO_DOMAIN' AND (c.domain_id IS NULL OR c.domain_id = e.target_id)
  AND e.coupling IS NULL AND e.contract IS NULL AND e.move IS NULL;

UPDATE integrations i SET domain_id = e.target_id, domain_edge_id = e.id
FROM ea_edges e JOIN ea_nodes t ON t.id = e.target_id AND t.type = 'Produktomrade'
WHERE e.source_id = i.id AND e.type = 'BELONGS_TO_DOMAIN' AND (i.domain_id IS NULL OR i.domain_id = e.target_id)
  AND e.coupling IS NULL AND e.contract IS NULL AND e.move IS NULL;

UPDATE capabilities cap SET domain_id = e.target_id, domain_edge_id = e.id
FROM ea_edges e JOIN ea_nodes t ON t.id = e.target_id AND t.type = 'Produktomrade'
WHERE e.source_id = cap.id AND e.type = 'BELONGS_TO_DOMAIN' AND (cap.domain_id IS NULL OR cap.domain_id = e.target_id)
  AND e.coupling IS NULL AND e.contract IS NULL AND e.move IS NULL;

UPDATE processes p SET domain_id = e.target_id, domain_edge_id = e.id
FROM ea_edges e JOIN ea_nodes t ON t.id = e.target_id AND t.type = 'Produktomrade'
WHERE e.source_id = p.id AND e.type = 'BELONGS_TO_DOMAIN' AND (p.domain_id IS NULL OR p.domain_id = e.target_id)
  AND e.coupling IS NULL AND e.contract IS NULL AND e.move IS NULL;

UPDATE teams tm SET domain_id = e.target_id, domain_edge_id = e.id
FROM ea_edges e JOIN ea_nodes t ON t.id = e.target_id AND t.type = 'Produktomrade'
WHERE e.source_id = tm.id AND e.type = 'BELONGS_TO_DOMAIN' AND (tm.domain_id IS NULL OR tm.domain_id = e.target_id)
  AND e.coupling IS NULL AND e.contract IS NULL AND e.move IS NULL;

-- 5b. CHILD_OF same-type hierarchy scalar projections
UPDATE product_domains d SET parent_domain_id = e.target_id, parent_edge_id = e.id
FROM ea_edges e JOIN ea_nodes t ON t.id = e.target_id AND t.type = 'Produktomrade'
WHERE e.source_id = d.id AND e.type = 'CHILD_OF' AND (d.parent_domain_id IS NULL OR d.parent_domain_id = e.target_id)
  AND e.coupling IS NULL AND e.contract IS NULL AND e.move IS NULL;

UPDATE capabilities c SET parent_id = e.target_id, parent_edge_id = e.id
FROM ea_edges e JOIN ea_nodes t ON t.id = e.target_id AND t.type = 'Formaga'
WHERE e.source_id = c.id AND e.type = 'CHILD_OF' AND (c.parent_id IS NULL OR c.parent_id = e.target_id)
  AND e.coupling IS NULL AND e.contract IS NULL AND e.move IS NULL;

UPDATE processes p SET parent_process_id = e.target_id, parent_edge_id = e.id
FROM ea_edges e JOIN ea_nodes t ON t.id = e.target_id AND t.type = 'Process'
WHERE e.source_id = p.id AND e.type = 'CHILD_OF' AND (p.parent_process_id IS NULL OR p.parent_process_id = e.target_id)
  AND e.coupling IS NULL AND e.contract IS NULL AND e.move IS NULL;

UPDATE information_assets inf SET parent_information_id = e.target_id, parent_edge_id = e.id
FROM ea_edges e JOIN ea_nodes t ON t.id = e.target_id AND t.type = 'Information'
WHERE e.source_id = inf.id AND e.type = 'CHILD_OF' AND (inf.parent_information_id IS NULL OR inf.parent_information_id = e.target_id)
  AND e.coupling IS NULL AND e.contract IS NULL AND e.move IS NULL;

UPDATE vendors v SET parent_vendor_id = e.target_id, parent_edge_id = e.id
FROM ea_edges e JOIN ea_nodes t ON t.id = e.target_id AND t.type = 'Leverantor'
WHERE e.source_id = v.id AND e.type = 'CHILD_OF' AND (v.parent_vendor_id IS NULL OR v.parent_vendor_id = e.target_id)
  AND e.coupling IS NULL AND e.contract IS NULL AND e.move IS NULL;

-- 5c. COMMERCIALIZED_AS and SUPPLIED_BY scalar projections
UPDATE applications a SET commercial_product_id = e.target_id, commercial_product_edge_id = e.id
FROM ea_edges e JOIN ea_nodes t ON t.id = e.target_id AND t.type = 'Produkt'
WHERE e.source_id = a.id AND e.type = 'COMMERCIALIZED_AS' AND (a.commercial_product_id IS NULL OR a.commercial_product_id = e.target_id)
  AND e.coupling IS NULL AND e.contract IS NULL AND e.move IS NULL;

UPDATE services s SET commercial_product_id = e.target_id, commercial_product_edge_id = e.id
FROM ea_edges e JOIN ea_nodes t ON t.id = e.target_id AND t.type = 'Produkt'
WHERE e.source_id = s.id AND e.type = 'COMMERCIALIZED_AS' AND (s.commercial_product_id IS NULL OR s.commercial_product_id = e.target_id)
  AND e.coupling IS NULL AND e.contract IS NULL AND e.move IS NULL;

UPDATE components c SET commercial_product_id = e.target_id, commercial_product_edge_id = e.id
FROM ea_edges e JOIN ea_nodes t ON t.id = e.target_id AND t.type = 'Produkt'
WHERE e.source_id = c.id AND e.type = 'COMMERCIALIZED_AS' AND (c.commercial_product_id IS NULL OR c.commercial_product_id = e.target_id)
  AND e.coupling IS NULL AND e.contract IS NULL AND e.move IS NULL;

UPDATE integrations i SET commercial_product_id = e.target_id, commercial_product_edge_id = e.id
FROM ea_edges e JOIN ea_nodes t ON t.id = e.target_id AND t.type = 'Produkt'
WHERE e.source_id = i.id AND e.type = 'COMMERCIALIZED_AS' AND (i.commercial_product_id IS NULL OR i.commercial_product_id = e.target_id)
  AND e.coupling IS NULL AND e.contract IS NULL AND e.move IS NULL;

UPDATE products pr SET vendor_id = e.target_id, vendor_edge_id = e.id
FROM ea_edges e JOIN ea_nodes t ON t.id = e.target_id AND t.type = 'Leverantor'
WHERE e.source_id = pr.id AND e.type = 'SUPPLIED_BY' AND (pr.vendor_id IS NULL OR pr.vendor_id = e.target_id)
  AND e.coupling IS NULL AND e.contract IS NULL AND e.move IS NULL;

-- 5d. product_service_vendors & exception_affected_objects from ea_edges
INSERT INTO product_service_vendors (id, product_id, vendor_id, coupling, contract, move, revision, created_at, updated_at)
SELECT e.id, e.source_id, e.target_id, e.coupling, e.contract, e.move, e.revision, e.created_at, e.updated_at
FROM ea_edges e
JOIN ea_nodes src ON src.id = e.source_id AND src.type = 'Produkt'
JOIN ea_nodes dst ON dst.id = e.target_id AND dst.type = 'Leverantor'
WHERE e.type = 'SERVICE_VENDOR'
ON CONFLICT (product_id, vendor_id) DO UPDATE SET
  id = EXCLUDED.id,
  coupling = COALESCE(EXCLUDED.coupling, product_service_vendors.coupling),
  contract = COALESCE(EXCLUDED.contract, product_service_vendors.contract),
  move = COALESCE(EXCLUDED.move, product_service_vendors.move);

INSERT INTO exception_affected_objects (id, exception_id, object_id, object_type, coupling, contract, move, revision, created_at, updated_at)
SELECT e.id, e.source_id, e.target_id, dst.type, e.coupling, e.contract, e.move, e.revision, e.created_at, e.updated_at
FROM ea_edges e
JOIN ea_nodes src ON src.id = e.source_id AND src.type = 'Avvikelse'
JOIN ea_nodes dst ON dst.id = e.target_id
WHERE e.type = 'APPLIES_TO'
ON CONFLICT (exception_id, object_id) DO UPDATE SET
  id = EXCLUDED.id,
  coupling = COALESCE(EXCLUDED.coupling, exception_affected_objects.coupling),
  contract = COALESCE(EXCLUDED.contract, exception_affected_objects.contract),
  move = COALESCE(EXCLUDED.move, exception_affected_objects.move);

-- 5e. capability_realisations
INSERT INTO capability_realisations (id, capability_id, realiser_id, realiser_type, coupling, contract, move, revision, created_at, updated_at)
SELECT e.id, e.target_id, e.source_id, src.type, e.coupling, e.contract, e.move, e.revision, e.created_at, e.updated_at
FROM ea_edges e
JOIN ea_nodes src ON src.id = e.source_id AND src.type IN ('Applikation', 'Service', 'Komponent', 'Produkt')
JOIN ea_nodes dst ON dst.id = e.target_id AND dst.type = 'Formaga'
WHERE e.type = 'REALISES'
ON CONFLICT (capability_id, realiser_id) WHERE realiser_id IS NOT NULL DO NOTHING;

-- 5f. process_links
INSERT INTO process_links (id, process_id, target_id, target_type, relation_kind, coupling, contract, move, creates, reads, updates, revision, created_at, updated_at)
SELECT e.id, e.source_id, e.target_id, dst.type, e.type, e.coupling, e.contract, e.move, e.creates, e.reads, e.updates, e.revision, e.created_at, e.updated_at
FROM ea_edges e
JOIN ea_nodes src ON src.id = e.source_id AND src.type = 'Process'
JOIN ea_nodes dst ON dst.id = e.target_id AND dst.type IN ('Formaga', 'Information', 'Applikation', 'Service', 'Integration')
WHERE e.type IN ('SUPPORTS_CAPABILITY', 'USES_INFORMATION', 'SUPPORTED_BY_TECH')
ON CONFLICT (process_id, target_id, relation_kind) DO NOTHING;

-- 5g. information_handlings + via_components
INSERT INTO information_handlings (
  id, actor_id, actor_type, information_id, relation_type, direction,
  coupling, contract, move, creates, reads, updates, revision, created_at, updated_at
)
SELECT
  e.id, src.id, src.type, dst.id, e.type, 'actor_to_info',
  e.coupling, e.contract, e.move, e.creates, e.reads, e.updates, e.revision, e.created_at, e.updated_at
FROM ea_edges e
JOIN ea_nodes src ON src.id = e.source_id AND src.type IN ('Applikation', 'Service', 'Komponent', 'Integration')
JOIN ea_nodes dst ON dst.id = e.target_id AND dst.type = 'Information'
WHERE e.type IN ('MASTER_OF', 'READS', 'WRITES', 'ACCESSES', 'PERSISTS', 'BACKS_UP', 'TRANSPORTS')
ON CONFLICT (actor_id, information_id, relation_type, direction) DO NOTHING;

INSERT INTO information_handlings (
  id, actor_id, actor_type, information_id, relation_type, direction,
  coupling, contract, move, creates, reads, updates, revision, created_at, updated_at
)
SELECT
  e.id, dst.id, dst.type, src.id, e.type, 'info_to_actor',
  e.coupling, e.contract, e.move, e.creates, e.reads, e.updates, e.revision, e.created_at, e.updated_at
FROM ea_edges e
JOIN ea_nodes src ON src.id = e.source_id AND src.type = 'Information'
JOIN ea_nodes dst ON dst.id = e.target_id AND dst.type IN ('Applikation', 'Service', 'Komponent', 'Integration')
WHERE e.type = 'MASTERED_BY'
ON CONFLICT (actor_id, information_id, relation_type, direction) DO NOTHING;

INSERT INTO information_handling_via_components (handling_id, component_id, sort_order)
SELECT ih.id, comp.id, (arr.ord - 1)::integer
FROM ea_edges e
JOIN information_handlings ih ON ih.id = e.id
CROSS JOIN LATERAL jsonb_array_elements_text(e.via_component_ids) WITH ORDINALITY AS arr(cid, ord)
JOIN ea_nodes comp ON comp.id = arr.cid AND comp.type = 'Komponent'
WHERE jsonb_typeof(e.via_component_ids) = 'array'
ON CONFLICT DO NOTHING;

-- 5h. object_team_roles (preserve edge IDs from ea_edges)
INSERT INTO object_team_roles (id, object_id, object_type, team_id, role, direction, coupling, contract, move, revision, created_at, updated_at)
SELECT e.id, src.id, src.type, dst.id, e.type, 'object_to_team', e.coupling, e.contract, e.move, e.revision, e.created_at, e.updated_at
FROM ea_edges e
JOIN ea_nodes src ON src.id = e.source_id
JOIN ea_nodes dst ON dst.id = e.target_id AND dst.type = 'Team'
WHERE e.type IN ('OWNED_BY', 'DEVELOPED_BY', 'OPERATED_BY', 'SECURED_BY', 'INTEGRATED_BY', 'SUPPORTED_BY')
ON CONFLICT (object_id, team_id, role, direction) DO UPDATE SET
  id = EXCLUDED.id,
  coupling = COALESCE(EXCLUDED.coupling, object_team_roles.coupling),
  contract = COALESCE(EXCLUDED.contract, object_team_roles.contract),
  move = COALESCE(EXCLUDED.move, object_team_roles.move),
  revision = EXCLUDED.revision;

INSERT INTO object_team_roles (id, object_id, object_type, team_id, role, direction, coupling, contract, move, revision, created_at, updated_at)
SELECT e.id, dst.id, dst.type, src.id, e.type, 'team_to_object', e.coupling, e.contract, e.move, e.revision, e.created_at, e.updated_at
FROM ea_edges e
JOIN ea_nodes src ON src.id = e.source_id AND src.type = 'Team'
JOIN ea_nodes dst ON dst.id = e.target_id
WHERE e.type IN ('OWNS', 'OPERATES', 'DEVELOPS', 'SECURES', 'SUPPORTS')
ON CONFLICT (object_id, team_id, role, direction) DO UPDATE SET
  id = EXCLUDED.id,
  coupling = COALESCE(EXCLUDED.coupling, object_team_roles.coupling),
  contract = COALESCE(EXCLUDED.contract, object_team_roles.contract),
  move = COALESCE(EXCLUDED.move, object_team_roles.move),
  revision = EXCLUDED.revision;

-- 5i. team_memberships
INSERT INTO team_memberships (id, person_id, team_id, relation_type, role_label, coupling, contract, move, revision, created_at, updated_at)
SELECT e.id, src.id, dst.id, e.type, e.props->>'roleLabel', e.coupling, e.contract, e.move, e.revision, e.created_at, e.updated_at
FROM ea_edges e
JOIN ea_nodes src ON src.id = e.source_id AND src.type = 'Person'
JOIN ea_nodes dst ON dst.id = e.target_id AND dst.type = 'Team'
WHERE e.type IN ('MEMBER_OF', 'HOLDS_ROLE')
ON CONFLICT (person_id, team_id, relation_type) DO NOTHING;

-- 5j. All remaining edges -> architecture_relations + architecture_relation_via_components
INSERT INTO architecture_relations (
  id, source_id, source_type, target_id, target_type, relation_type,
  coupling, contract, move, creates, reads, updates, revision, created_at, updated_at
)
SELECT
  e.id, src.id, src.type, dst.id, dst.type, e.type,
  e.coupling, e.contract, e.move, e.creates, e.reads, e.updates, e.revision, e.created_at, e.updated_at
FROM ea_edges e
JOIN ea_nodes src ON src.id = e.source_id
JOIN ea_nodes dst ON dst.id = e.target_id
WHERE NOT EXISTS (SELECT 1 FROM capability_realisations cr WHERE cr.id = e.id)
  AND NOT EXISTS (SELECT 1 FROM process_links pl WHERE pl.id = e.id)
  AND NOT EXISTS (SELECT 1 FROM information_handlings ih WHERE ih.id = e.id)
  AND NOT EXISTS (SELECT 1 FROM object_team_roles otr WHERE otr.id = e.id)
  AND NOT EXISTS (SELECT 1 FROM team_memberships tm WHERE tm.id = e.id)
  AND NOT EXISTS (SELECT 1 FROM product_service_vendors psv WHERE psv.id = e.id)
  AND NOT EXISTS (SELECT 1 FROM exception_affected_objects eao WHERE eao.id = e.id)
  AND NOT EXISTS (SELECT 1 FROM applications a WHERE a.domain_edge_id = e.id OR a.commercial_product_edge_id = e.id)
  AND NOT EXISTS (SELECT 1 FROM services s WHERE s.domain_edge_id = e.id OR s.commercial_product_edge_id = e.id)
  AND NOT EXISTS (SELECT 1 FROM components c WHERE c.domain_edge_id = e.id OR c.commercial_product_edge_id = e.id)
  AND NOT EXISTS (SELECT 1 FROM integrations i WHERE i.domain_edge_id = e.id OR i.commercial_product_edge_id = e.id)
  AND NOT EXISTS (SELECT 1 FROM capabilities cap WHERE cap.domain_edge_id = e.id OR cap.parent_edge_id = e.id)
  AND NOT EXISTS (SELECT 1 FROM processes pr WHERE pr.domain_edge_id = e.id OR pr.parent_edge_id = e.id)
  AND NOT EXISTS (SELECT 1 FROM teams tm2 WHERE tm2.domain_edge_id = e.id)
  AND NOT EXISTS (SELECT 1 FROM product_domains pd WHERE pd.parent_edge_id = e.id)
  AND NOT EXISTS (SELECT 1 FROM information_assets ia WHERE ia.parent_edge_id = e.id)
  AND NOT EXISTS (SELECT 1 FROM vendors v WHERE v.parent_edge_id = e.id)
  AND NOT EXISTS (SELECT 1 FROM products prd WHERE prd.vendor_edge_id = e.id)
ON CONFLICT (id) DO NOTHING;

INSERT INTO architecture_relation_via_components (relation_id, component_id, sort_order)
SELECT ar.id, comp.id, (arr.ord - 1)::integer
FROM ea_edges e
JOIN architecture_relations ar ON ar.id = e.id
CROSS JOIN LATERAL jsonb_array_elements_text(e.via_component_ids) WITH ORDINALITY AS arr(cid, ord)
JOIN ea_nodes comp ON comp.id = arr.cid AND comp.type = 'Komponent'
WHERE jsonb_typeof(e.via_component_ids) = 'array'
ON CONFLICT DO NOTHING;

-- ============================================================================
-- 6. Migrate portfolio tables & normalize JSONB out of portfolio_obsolescence / horizon_signals
-- ============================================================================

INSERT INTO object_component_versions (
  id, object_id, object_type, component_id, version_id, replacement_target_id, notes, updated_at
)
SELECT
  r.id,
  obj.id,
  obj.object_type,
  comp.id,
  r.version_id,
  r.replacement_target_id,
  r.notes,
  r.updated_at
FROM replacements r
JOIN ea_objects obj ON obj.id = r.app_id AND obj.object_type IN ('Applikation', 'Service')
JOIN components comp ON comp.id = r.component_id;

INSERT INTO replacement_analyses (
  id, target_object_id, name, domain, current_cost_sek, tech_debt_years, criticality,
  replacement_object_id, replacement_system_name, target_cost_sek, status, rationale, updated_at
)
SELECT
  prc.id,
  (SELECT obj.id FROM ea_objects obj WHERE obj.id = COALESCE(NULLIF(prc.payload->>'targetId', ''), prc.target_id)),
  prc.name,
  prc.payload->>'domain',
  CASE WHEN prc.payload ? 'currentCost' AND jsonb_typeof(prc.payload->'currentCost') = 'number' THEN (prc.payload->>'currentCost')::double precision ELSE NULL END,
  CASE WHEN prc.payload ? 'techDebtYears' AND jsonb_typeof(prc.payload->'techDebtYears') = 'number' THEN (prc.payload->>'techDebtYears')::double precision ELSE NULL END,
  prc.payload->>'criticality',
  (SELECT obj.id FROM ea_objects obj WHERE obj.id = NULLIF(prc.payload->>'replacementSystemId', '')),
  prc.payload->>'replacementSystemName',
  CASE WHEN prc.payload ? 'targetCost' AND jsonb_typeof(prc.payload->'targetCost') = 'number' THEN (prc.payload->>'targetCost')::double precision ELSE NULL END,
  COALESCE(NULLIF(prc.payload->>'status', ''), prc.status),
  prc.payload->>'rationale',
  prc.updated_at
FROM portfolio_replacement_candidates prc;

ALTER TABLE portfolio_obsolescence ADD COLUMN suggested_upgrade TEXT;
UPDATE portfolio_obsolescence
SET suggested_upgrade = payload->>'suggestedUpgrade'
WHERE payload ? 'suggestedUpgrade';

INSERT INTO obsolescence_affected_objects (obsolescence_id, sort_order, system_id, system_name)
SELECT
  po.id,
  (arr.ord - 1)::integer,
  COALESCE(NULLIF(arr.elem->>'id', ''), arr.elem->>'name', 'unknown-' || arr.ord::text),
  COALESCE(arr.elem->>'name', arr.elem->>'id', '')
FROM portfolio_obsolescence po
CROSS JOIN LATERAL jsonb_array_elements(po.payload->'affectedSystems') WITH ORDINALITY AS arr(elem, ord)
WHERE jsonb_typeof(po.payload->'affectedSystems') = 'array'
ON CONFLICT DO NOTHING;

ALTER TABLE portfolio_obsolescence DROP COLUMN payload;

ALTER TABLE horizon_signals
  ADD COLUMN target_keywords_arr TEXT[] NOT NULL DEFAULT '{}'::text[];
UPDATE horizon_signals
SET target_keywords_arr = ARRAY(SELECT jsonb_array_elements_text(target_keywords))
WHERE jsonb_typeof(target_keywords) = 'array';
ALTER TABLE horizon_signals DROP COLUMN target_keywords;
ALTER TABLE horizon_signals RENAME COLUMN target_keywords_arr TO target_keywords;

-- ============================================================================
-- 7. Repoint governance FKs to ea_objects and DROP retired pre-v4 tables
-- ============================================================================

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'quality_seals'::regclass
      AND confrelid = 'ea_nodes'::regclass
      AND contype = 'f'
  LOOP
    EXECUTE format('ALTER TABLE quality_seals DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;

  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'technical_relation_reviews'::regclass
      AND confrelid = 'ea_nodes'::regclass
      AND contype = 'f'
  LOOP
    EXECUTE format('ALTER TABLE technical_relation_reviews DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE quality_seals
  ADD CONSTRAINT fk_quality_seals_object
  FOREIGN KEY (node_id) REFERENCES ea_objects(id) ON DELETE CASCADE;

ALTER TABLE technical_relation_reviews
  ADD CONSTRAINT fk_technical_relation_reviews_object
  FOREIGN KEY (object_id, object_type) REFERENCES ea_objects(id, object_type) ON DELETE CASCADE;

DROP TABLE ea_edges;
DROP TABLE ea_nodes;
DROP TABLE replacements;
DROP TABLE portfolio_replacement_candidates;

-- ============================================================================
-- 8. Read-only canonical SQL views (v_ea_objects, v_ea_edges)
-- ============================================================================

CREATE VIEW v_ea_objects AS
SELECT
  id,
  object_type,
  name,
  description,
  external_key,
  source_of_truth,
  source_ref,
  last_verified_at,
  evidence_level,
  confidence,
  confirmed_at,
  confirmed_by,
  needs_review,
  needs_review_reason,
  flagged_by,
  flagged_at,
  revision,
  created_at,
  updated_at
FROM ea_objects;

CREATE VIEW v_ea_edges AS
  -- 1. Scalar domain_id projections (BELONGS_TO_DOMAIN)
  SELECT COALESCE(a.domain_edge_id, 'edge-' || a.id || '-dom-' || a.domain_id) AS id,
         a.id AS source_id, a.domain_id AS target_id, 'BELONGS_TO_DOMAIN'::text AS type,
         NULL::double precision AS coupling, NULL::text AS contract, NULL::text AS move,
         NULL::boolean AS creates, NULL::boolean AS reads, NULL::boolean AS updates,
         '{}'::text[] AS via_component_ids,
         o.revision, o.created_at, o.updated_at, 'scalar_domain'::text AS origin_table
  FROM applications a JOIN ea_objects o ON o.id = a.id WHERE a.domain_id IS NOT NULL
  UNION ALL
  SELECT COALESCE(s.domain_edge_id, 'edge-' || s.id || '-dom-' || s.domain_id),
         s.id, s.domain_id, 'BELONGS_TO_DOMAIN'::text,
         NULL::double precision, NULL::text, NULL::text, NULL::boolean, NULL::boolean, NULL::boolean, '{}'::text[],
         o.revision, o.created_at, o.updated_at, 'scalar_domain'::text
  FROM services s JOIN ea_objects o ON o.id = s.id WHERE s.domain_id IS NOT NULL
  UNION ALL
  SELECT COALESCE(c.domain_edge_id, 'edge-' || c.id || '-dom-' || c.domain_id),
         c.id, c.domain_id, 'BELONGS_TO_DOMAIN'::text,
         NULL::double precision, NULL::text, NULL::text, NULL::boolean, NULL::boolean, NULL::boolean, '{}'::text[],
         o.revision, o.created_at, o.updated_at, 'scalar_domain'::text
  FROM components c JOIN ea_objects o ON o.id = c.id WHERE c.domain_id IS NOT NULL
  UNION ALL
  SELECT COALESCE(i.domain_edge_id, 'edge-' || i.id || '-dom-' || i.domain_id),
         i.id, i.domain_id, 'BELONGS_TO_DOMAIN'::text,
         NULL::double precision, NULL::text, NULL::text, NULL::boolean, NULL::boolean, NULL::boolean, '{}'::text[],
         o.revision, o.created_at, o.updated_at, 'scalar_domain'::text
  FROM integrations i JOIN ea_objects o ON o.id = i.id WHERE i.domain_id IS NOT NULL
  UNION ALL
  SELECT COALESCE(cap.domain_edge_id, 'edge-' || cap.id || '-dom-' || cap.domain_id),
         cap.id, cap.domain_id, 'BELONGS_TO_DOMAIN'::text,
         NULL::double precision, NULL::text, NULL::text, NULL::boolean, NULL::boolean, NULL::boolean, '{}'::text[],
         o.revision, o.created_at, o.updated_at, 'scalar_domain'::text
  FROM capabilities cap JOIN ea_objects o ON o.id = cap.id WHERE cap.domain_id IS NOT NULL
  UNION ALL
  SELECT COALESCE(pr.domain_edge_id, 'edge-' || pr.id || '-dom-' || pr.domain_id),
         pr.id, pr.domain_id, 'BELONGS_TO_DOMAIN'::text,
         NULL::double precision, NULL::text, NULL::text, NULL::boolean, NULL::boolean, NULL::boolean, '{}'::text[],
         o.revision, o.created_at, o.updated_at, 'scalar_domain'::text
  FROM processes pr JOIN ea_objects o ON o.id = pr.id WHERE pr.domain_id IS NOT NULL
  UNION ALL
  SELECT COALESCE(tm.domain_edge_id, 'edge-' || tm.id || '-dom-' || tm.domain_id),
         tm.id, tm.domain_id, 'BELONGS_TO_DOMAIN'::text,
         NULL::double precision, NULL::text, NULL::text, NULL::boolean, NULL::boolean, NULL::boolean, '{}'::text[],
         o.revision, o.created_at, o.updated_at, 'scalar_domain'::text
  FROM teams tm JOIN ea_objects o ON o.id = tm.id WHERE tm.domain_id IS NOT NULL

  -- 2. Scalar parent projections (CHILD_OF)
  UNION ALL
  SELECT COALESCE(pd.parent_edge_id, 'edge-' || pd.id || '-child-' || pd.parent_domain_id),
         pd.id, pd.parent_domain_id, 'CHILD_OF'::text,
         NULL::double precision, NULL::text, NULL::text, NULL::boolean, NULL::boolean, NULL::boolean, '{}'::text[],
         o.revision, o.created_at, o.updated_at, 'scalar_parent'::text
  FROM product_domains pd JOIN ea_objects o ON o.id = pd.id WHERE pd.parent_domain_id IS NOT NULL
  UNION ALL
  SELECT COALESCE(cap.parent_edge_id, 'edge-' || cap.id || '-child-' || cap.parent_id),
         cap.id, cap.parent_id, 'CHILD_OF'::text,
         NULL::double precision, NULL::text, NULL::text, NULL::boolean, NULL::boolean, NULL::boolean, '{}'::text[],
         o.revision, o.created_at, o.updated_at, 'scalar_parent'::text
  FROM capabilities cap JOIN ea_objects o ON o.id = cap.id WHERE cap.parent_id IS NOT NULL
  UNION ALL
  SELECT COALESCE(pr.parent_edge_id, 'edge-' || pr.id || '-child-' || pr.parent_process_id),
         pr.id, pr.parent_process_id, 'CHILD_OF'::text,
         NULL::double precision, NULL::text, NULL::text, NULL::boolean, NULL::boolean, NULL::boolean, '{}'::text[],
         o.revision, o.created_at, o.updated_at, 'scalar_parent'::text
  FROM processes pr JOIN ea_objects o ON o.id = pr.id WHERE pr.parent_process_id IS NOT NULL
  UNION ALL
  SELECT COALESCE(ia.parent_edge_id, 'edge-' || ia.id || '-child-' || ia.parent_information_id),
         ia.id, ia.parent_information_id, 'CHILD_OF'::text,
         NULL::double precision, NULL::text, NULL::text, NULL::boolean, NULL::boolean, NULL::boolean, '{}'::text[],
         o.revision, o.created_at, o.updated_at, 'scalar_parent'::text
  FROM information_assets ia JOIN ea_objects o ON o.id = ia.id WHERE ia.parent_information_id IS NOT NULL
  UNION ALL
  SELECT COALESCE(v.parent_edge_id, 'edge-' || v.id || '-child-' || v.parent_vendor_id),
         v.id, v.parent_vendor_id, 'CHILD_OF'::text,
         NULL::double precision, NULL::text, NULL::text, NULL::boolean, NULL::boolean, NULL::boolean, '{}'::text[],
         o.revision, o.created_at, o.updated_at, 'scalar_parent'::text
  FROM vendors v JOIN ea_objects o ON o.id = v.id WHERE v.parent_vendor_id IS NOT NULL

  -- 3. Scalar commercial_product_id & vendor_id projections
  UNION ALL
  SELECT COALESCE(a.commercial_product_edge_id, 'edge-' || a.id || '-comm-' || a.commercial_product_id),
         a.id, a.commercial_product_id, 'COMMERCIALIZED_AS'::text,
         NULL::double precision, NULL::text, NULL::text, NULL::boolean, NULL::boolean, NULL::boolean, '{}'::text[],
         o.revision, o.created_at, o.updated_at, 'scalar_commercial'::text
  FROM applications a JOIN ea_objects o ON o.id = a.id WHERE a.commercial_product_id IS NOT NULL
  UNION ALL
  SELECT COALESCE(s.commercial_product_edge_id, 'edge-' || s.id || '-comm-' || s.commercial_product_id),
         s.id, s.commercial_product_id, 'COMMERCIALIZED_AS'::text,
         NULL::double precision, NULL::text, NULL::text, NULL::boolean, NULL::boolean, NULL::boolean, '{}'::text[],
         o.revision, o.created_at, o.updated_at, 'scalar_commercial'::text
  FROM services s JOIN ea_objects o ON o.id = s.id WHERE s.commercial_product_id IS NOT NULL
  UNION ALL
  SELECT COALESCE(c.commercial_product_edge_id, 'edge-' || c.id || '-comm-' || c.commercial_product_id),
         c.id, c.commercial_product_id, 'COMMERCIALIZED_AS'::text,
         NULL::double precision, NULL::text, NULL::text, NULL::boolean, NULL::boolean, NULL::boolean, '{}'::text[],
         o.revision, o.created_at, o.updated_at, 'scalar_commercial'::text
  FROM components c JOIN ea_objects o ON o.id = c.id WHERE c.commercial_product_id IS NOT NULL
  UNION ALL
  SELECT COALESCE(i.commercial_product_edge_id, 'edge-' || i.id || '-comm-' || i.commercial_product_id),
         i.id, i.commercial_product_id, 'COMMERCIALIZED_AS'::text,
         NULL::double precision, NULL::text, NULL::text, NULL::boolean, NULL::boolean, NULL::boolean, '{}'::text[],
         o.revision, o.created_at, o.updated_at, 'scalar_commercial'::text
  FROM integrations i JOIN ea_objects o ON o.id = i.id WHERE i.commercial_product_id IS NOT NULL
  UNION ALL
  SELECT COALESCE(prd.vendor_edge_id, 'edge-' || prd.id || '-sup-' || prd.vendor_id),
         prd.id, prd.vendor_id, 'SUPPLIED_BY'::text,
         NULL::double precision, NULL::text, NULL::text, NULL::boolean, NULL::boolean, NULL::boolean, '{}'::text[],
         o.revision, o.created_at, o.updated_at, 'scalar_vendor'::text
  FROM products prd JOIN ea_objects o ON o.id = prd.id WHERE prd.vendor_id IS NOT NULL

  -- 4. Discrete relation tables
  UNION ALL
  SELECT cr.id, cr.realiser_id, cr.capability_id, 'REALISES'::text,
         cr.coupling, cr.contract, cr.move, NULL::boolean, NULL::boolean, NULL::boolean, '{}'::text[],
         cr.revision, cr.created_at, cr.updated_at, 'capability_realisations'::text
  FROM capability_realisations cr WHERE cr.realiser_id IS NOT NULL
  UNION ALL
  SELECT pl.id, pl.process_id, pl.target_id, pl.relation_kind,
         pl.coupling, pl.contract, pl.move, pl.creates, pl.reads, pl.updates, '{}'::text[],
         pl.revision, pl.created_at, pl.updated_at, 'process_links'::text
  FROM process_links pl
  UNION ALL
  SELECT ih.id,
         CASE WHEN ih.direction = 'info_to_actor' THEN ih.information_id ELSE ih.actor_id END,
         CASE WHEN ih.direction = 'info_to_actor' THEN ih.actor_id ELSE ih.information_id END,
         ih.relation_type,
         ih.coupling, ih.contract, ih.move, ih.creates, ih.reads, ih.updates,
         ARRAY(
           SELECT ihvc.component_id
           FROM information_handling_via_components ihvc
           WHERE ihvc.handling_id = ih.id
           ORDER BY ihvc.sort_order ASC, ihvc.component_id ASC
         ),
         ih.revision, ih.created_at, ih.updated_at, 'information_handlings'::text
  FROM information_handlings ih
  UNION ALL
  SELECT otr.id,
         CASE WHEN otr.direction = 'team_to_object' THEN otr.team_id ELSE otr.object_id END,
         CASE WHEN otr.direction = 'team_to_object' THEN otr.object_id ELSE otr.team_id END,
         otr.role,
         otr.coupling, otr.contract, otr.move, NULL::boolean, NULL::boolean, NULL::boolean, '{}'::text[],
         otr.revision, otr.created_at, otr.updated_at, 'object_team_roles'::text
  FROM object_team_roles otr
  UNION ALL
  SELECT tm.id, tm.person_id, tm.team_id, tm.relation_type,
         tm.coupling, tm.contract, tm.move, NULL::boolean, NULL::boolean, NULL::boolean, '{}'::text[],
         tm.revision, tm.created_at, tm.updated_at, 'team_memberships'::text
  FROM team_memberships tm
  UNION ALL
  SELECT psv.id, psv.product_id, psv.vendor_id, 'SERVICE_VENDOR'::text,
         psv.coupling, psv.contract, psv.move, NULL::boolean, NULL::boolean, NULL::boolean, '{}'::text[],
         psv.revision, psv.created_at, psv.updated_at, 'product_service_vendors'::text
  FROM product_service_vendors psv
  UNION ALL
  SELECT eao.id, eao.exception_id, eao.object_id, 'APPLIES_TO'::text,
         eao.coupling, eao.contract, eao.move, NULL::boolean, NULL::boolean, NULL::boolean, '{}'::text[],
         eao.revision, eao.created_at, eao.updated_at, 'exception_affected_objects'::text
  FROM exception_affected_objects eao
  UNION ALL
  SELECT ar.id, ar.source_id, ar.target_id, ar.relation_type,
         ar.coupling, ar.contract, ar.move, ar.creates, ar.reads, ar.updates,
         ARRAY(
           SELECT arvc.component_id
           FROM architecture_relation_via_components arvc
           WHERE arvc.relation_id = ar.id
           ORDER BY arvc.sort_order ASC, arvc.component_id ASC
         ),
         ar.revision, ar.created_at, ar.updated_at, 'architecture_relations'::text
  FROM architecture_relations ar;

INSERT INTO system_metadata (key, value, updated_at)
VALUES ('metamodel_version', '4', NOW())
ON CONFLICT (key) DO UPDATE SET value = '4', updated_at = NOW();
