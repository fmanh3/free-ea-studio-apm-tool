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
