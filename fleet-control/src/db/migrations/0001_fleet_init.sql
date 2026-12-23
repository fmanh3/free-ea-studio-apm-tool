-- ADR 0024: Fleet Control Plane katalog, kanaler och oföränderliga livscykelkvitton

CREATE TABLE IF NOT EXISTS fleet_instances (
  instance_id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('ephemeral', 'customer')),
  display_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('provisioning', 'active', 'suspended', 'failed', 'decommissioned', 'expired_cleaned')),
  app_env TEXT NOT NULL CHECK (app_env IN ('staging', 'production')),
  release_channel TEXT NOT NULL CHECK (release_channel IN ('pinned', 'canary', 'stable')),
  current_release_sha TEXT NOT NULL,
  previous_release_sha TEXT,
  service_url TEXT,
  allowed_domains JSONB NOT NULL DEFAULT '[]'::jsonb,
  db_driver TEXT NOT NULL CHECK (db_driver IN ('neon-project', 'postgres-logical-db')),
  db_provider_meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  expires_at TIMESTAMPTZ,
  archive_gcs_uri TEXT,
  archive_sha256 TEXT,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fleet_instances_kind_status
  ON fleet_instances (kind, status);

CREATE INDEX IF NOT EXISTS idx_fleet_instances_expires_at
  ON fleet_instances (expires_at)
  WHERE expires_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS fleet_release_channels (
  channel TEXT PRIMARY KEY CHECK (channel IN ('canary', 'stable')),
  target_release_sha TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS fleet_audit_events (
  id TEXT PRIMARY KEY,
  instance_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fleet_audit_events_instance_created
  ON fleet_audit_events (instance_id, created_at DESC);
