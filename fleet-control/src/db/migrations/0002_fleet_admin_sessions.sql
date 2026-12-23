-- ADR 0024: Beständiga PostgreSQL-sessioner för administratörer i free-apm-control (HKDF-SHA256-hashad token)

CREATE TABLE IF NOT EXISTS fleet_admin_sessions (
  token_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  picture TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fleet_admin_sessions_expires_at
  ON fleet_admin_sessions (expires_at);
