-- ADR 0005 & ADR 0021: Kortlivade engångsbiljetter för WebSocket-anslutning i PostgreSQL

CREATE TABLE IF NOT EXISTS ws_tickets (
  ticket_hash TEXT PRIMARY KEY,
  session_token_hash TEXT NOT NULL REFERENCES user_sessions (token_hash) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_ws_tickets_expires_at
  ON ws_tickets (expires_at);
