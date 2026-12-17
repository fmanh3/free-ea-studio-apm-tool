-- Initial baseline schema for PostgreSQL standardization (ADR 0003, ADR 0004, ADR 0016).
-- Schema migrations (schema_migrations) and domain metamodel version (system_metadata)
-- are maintained independently so non-metamodel migrations do not alter metamodel_version.

CREATE TABLE IF NOT EXISTS system_metadata (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO system_metadata (key, value)
VALUES ('metamodel_version', '1')
ON CONFLICT (key) DO NOTHING;

-- ============================================================================
-- Modul 1: Kanonisk EA-graf (ADR 0003, closed 11 node types & 38 edge types)
-- ============================================================================

CREATE TABLE IF NOT EXISTS ea_nodes (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN (
    'Produktomrade',
    'Formaga',
    'Applikation',
    'Service',
    'Komponent',
    'Integration',
    'Produkt',
    'Information',
    'Team',
    'Leverantor',
    'Person'
  )),
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  props JSONB NOT NULL DEFAULT '{}'::jsonb,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ea_nodes_type ON ea_nodes (type);
CREATE INDEX IF NOT EXISTS idx_ea_nodes_props_gin ON ea_nodes USING GIN (props);

CREATE TABLE IF NOT EXISTS ea_edges (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES ea_nodes(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL REFERENCES ea_nodes(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN (
    'REALISES',
    'BELONGS_TO_DOMAIN',
    'BELONGS_TO',
    'EXPOSES_SERVICE',
    'CONSUMES_SERVICE',
    'COMMERCIALIZED_AS',
    'INTEGRATES',
    'MASTERED_BY',
    'OWNED_BY',
    'OWNS',
    'OPERATES',
    'DEVELOPS',
    'SECURES',
    'SUPPORTS',
    'SUPPLIED_BY',
    'SUPPLIES',
    'MEMBER_OF',
    'EXPOSED_BY',
    'FLOWS_TO',
    'HOLDS_ROLE',
    'CHILD_OF',
    'PARENT_OF',
    'DEPENDS_ON',
    'RUNS_ON_VERSION',
    'HOSTED_ON',
    'TRANSPORTS',
    'MASTER_OF',
    'READS',
    'WRITES',
    'ACCESSES',
    'PERSISTS',
    'BACKS_UP',
    'USES_PRODUCT',
    'OPERATED_BY',
    'DEVELOPED_BY',
    'SECURED_BY',
    'INTEGRATED_BY',
    'SUPPORTED_BY'
  )),
  coupling DOUBLE PRECISION,
  contract TEXT,
  move TEXT,
  creates BOOLEAN,
  reads BOOLEAN,
  updates BOOLEAN,
  via_component_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  props JSONB NOT NULL DEFAULT '{}'::jsonb,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ea_edges_source ON ea_edges (source_id);
CREATE INDEX IF NOT EXISTS idx_ea_edges_target ON ea_edges (target_id);
CREATE INDEX IF NOT EXISTS idx_ea_edges_type ON ea_edges (type);

-- ============================================================================
-- Modul 2: Portfölj, teknisk livscykel & omvärldssignaler (portfolioRepo)
-- ============================================================================

CREATE TABLE IF NOT EXISTS lifecycle_records (
  id TEXT PRIMARY KEY,
  component_id TEXT NOT NULL,
  component_name TEXT NOT NULL,
  eol_product_slug TEXT NOT NULL,
  version_cycle TEXT NOT NULL,
  full_version TEXT NOT NULL,
  release_date TEXT,
  eol_date TEXT,
  extended_support_date TEXT,
  lts BOOLEAN,
  source TEXT NOT NULL CHECK (source IN ('endoflife.date', 'manual')),
  last_synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lifecycle_records_component ON lifecycle_records (component_id);

CREATE TABLE IF NOT EXISTS replacements (
  id TEXT PRIMARY KEY,
  app_id TEXT NOT NULL,
  component_id TEXT NOT NULL,
  version_id TEXT REFERENCES lifecycle_records(id) ON DELETE SET NULL,
  replacement_target_id TEXT,
  notes TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_replacements_app ON replacements (app_id);

CREATE TABLE IF NOT EXISTS horizon_signals (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('Critical', 'High', 'Medium', 'Low')),
  source_name TEXT NOT NULL,
  source_url TEXT,
  published_at TEXT NOT NULL,
  target_keywords JSONB NOT NULL DEFAULT '[]'::jsonb,
  summary TEXT NOT NULL,
  recommended_action TEXT NOT NULL,
  alert_status TEXT NOT NULL DEFAULT 'open' CHECK (alert_status IN ('open', 'acknowledged')),
  acknowledged_by TEXT,
  acknowledged_at TIMESTAMPTZ,
  acknowledged_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- Modul 3: Förvaltning, förslag, kvalitetssigill & append-only auditlogg
-- ============================================================================

CREATE TABLE IF NOT EXISTS proposals (
  id TEXT PRIMARY KEY,
  proposal_category TEXT NOT NULL CHECK (proposal_category IN ('field', 'structural')),
  proposal_kind TEXT,
  batch_id TEXT,
  dedup_key TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'rejected')),
  agent_source TEXT NOT NULL,
  confidence DOUBLE PRECISION NOT NULL,
  payload JSONB NOT NULL,
  reviewed_by TEXT,
  reviewed_by_email TEXT,
  reviewed_at TIMESTAMPTZ,
  review_comment TEXT,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_proposals_status ON proposals (status);
CREATE INDEX IF NOT EXISTS idx_proposals_dedup_key ON proposals (dedup_key);

CREATE TABLE IF NOT EXISTS ignored_dedup_keys (
  dedup_key TEXT PRIMARY KEY,
  ignored_by TEXT,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  actor_email TEXT,
  auth_method TEXT,
  source TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_events_entity
  ON audit_events (entity_type, entity_id, created_at DESC);

CREATE OR REPLACE FUNCTION prevent_audit_events_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit_events is append-only: % is forbidden', TG_OP;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_events_immutable ON audit_events;
CREATE TRIGGER trg_audit_events_immutable
  BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW
  EXECUTE FUNCTION prevent_audit_events_mutation();

CREATE TABLE IF NOT EXISTS quality_seals (
  node_id TEXT PRIMARY KEY REFERENCES ea_nodes(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('Bekräftad', 'Behöver kontroll', 'Ej bekräftad')),
  confirmed_by TEXT,
  confirmed_by_email TEXT,
  confirmed_at TIMESTAMPTZ,
  needs_review BOOLEAN NOT NULL DEFAULT FALSE,
  needs_review_reason TEXT,
  flagged_by TEXT,
  flagged_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- Modul 4: Transformation, scenarier, kravbibliotek & Zon 4-upphandling
-- ============================================================================

CREATE TABLE IF NOT EXISTS initiatives (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  level TEXT NOT NULL CHECK (level IN ('Kampanj', 'Slag')),
  parent_initiative_id TEXT,
  status TEXT NOT NULL,
  owner_team_id TEXT,
  payload JSONB NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS initiative_impacts (
  id TEXT PRIMARY KEY,
  initiative_id TEXT NOT NULL REFERENCES initiatives(id) ON DELETE CASCADE,
  object_id TEXT NOT NULL,
  object_name TEXT NOT NULL,
  object_type TEXT NOT NULL,
  change_type TEXT NOT NULL,
  payload JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_initiative_impacts_init ON initiative_impacts (initiative_id);
CREATE INDEX IF NOT EXISTS idx_initiative_impacts_obj ON initiative_impacts (object_id);

CREATE TABLE IF NOT EXISTS scenarios (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Utkast',
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS requirement_libraries (
  version_number INTEGER PRIMARY KEY,
  version_label TEXT NOT NULL,
  published_at TIMESTAMPTZ NOT NULL,
  published_by TEXT NOT NULL,
  change_summary TEXT NOT NULL,
  requirements JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS custom_requirements (
  id TEXT PRIMARY KEY,
  initiative_id TEXT,
  area TEXT NOT NULL,
  title TEXT NOT NULL,
  requirement_text TEXT NOT NULL,
  must_or_should TEXT NOT NULL CHECK (must_or_should IN ('Skall', 'Bör')),
  delivery_forms JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS procurements (
  id TEXT PRIMARY KEY,
  initiative_id TEXT NOT NULL,
  title TEXT NOT NULL,
  type TEXT NOT NULL,
  kravurval_state TEXT NOT NULL CHECK (kravurval_state IN ('Utkast', 'Fryst', 'Granskat')),
  library_version_number INTEGER NOT NULL,
  payload JSONB NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_procurements_initiative ON procurements (initiative_id);

CREATE TABLE IF NOT EXISTS assessments (
  id TEXT PRIMARY KEY,
  procurement_id TEXT NOT NULL REFERENCES procurements(id) ON DELETE CASCADE,
  decision_id TEXT NOT NULL,
  option_id TEXT NOT NULL,
  requirement_id TEXT NOT NULL,
  varde TEXT NOT NULL,
  lage TEXT NOT NULL CHECK (lage IN ('Föreslaget', 'Bekräftat')),
  payload JSONB NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (procurement_id, decision_id, option_id, requirement_id)
);

CREATE TABLE IF NOT EXISTS market_soundings (
  id TEXT PRIMARY KEY,
  procurement_id TEXT NOT NULL REFERENCES procurements(id) ON DELETE CASCADE,
  decision_id TEXT,
  option_name TEXT NOT NULL,
  vendor_name TEXT NOT NULL,
  vendor_domain TEXT,
  status TEXT NOT NULL DEFAULT 'recorded',
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- Modul 5: EA Studio Workspace (mappar, tavlor, Yjs-tillstånd & sidversioner)
-- ============================================================================

CREATE TABLE IF NOT EXISTS folders (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  parent_id TEXT REFERENCES folders(id) ON DELETE SET NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  props JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS boards (
  id TEXT PRIMARY KEY,
  folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  pages JSONB NOT NULL DEFAULT '[]'::jsonb,
  props JSONB NOT NULL DEFAULT '{}'::jsonb,
  yjs_state BYTEA,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS page_versions (
  id TEXT PRIMARY KEY,
  board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  page_id TEXT NOT NULL,
  version_number INTEGER NOT NULL,
  page_name TEXT NOT NULL,
  label TEXT NOT NULL,
  saved_by TEXT NOT NULL,
  saved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revision INTEGER NOT NULL,
  nodes JSONB NOT NULL DEFAULT '[]'::jsonb,
  edges JSONB NOT NULL DEFAULT '[]'::jsonb,
  UNIQUE (board_id, page_id, version_number)
);

-- ============================================================================
-- Modul 7: Säkerhet & autentiserade användarsessioner (sessionRepo)
-- ============================================================================

CREATE TABLE IF NOT EXISTS user_sessions (
  token_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  auth_method TEXT NOT NULL CHECK (auth_method IN ('oidc', 'dev_password')),
  picture TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_email ON user_sessions (email);
CREATE INDEX IF NOT EXISTS idx_user_sessions_expires_at ON user_sessions (expires_at);

CREATE TABLE IF NOT EXISTS portfolio_obsolescence (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Komponent',
  version TEXT NOT NULL DEFAULT '',
  eol_date TEXT,
  status TEXT NOT NULL DEFAULT 'EOL_APPROACHING',
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS portfolio_replacement_candidates (
  id TEXT PRIMARY KEY,
  target_id TEXT NOT NULL,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Analyseras',
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
