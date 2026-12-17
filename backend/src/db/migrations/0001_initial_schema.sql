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
