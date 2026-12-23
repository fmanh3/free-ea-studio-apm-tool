-- ADR 0024: Atomärt replay-skydd för kortlivade Ed25519 SSO-brokerbiljetter

CREATE TABLE IF NOT EXISTS broker_ticket_nonces (
  jti_hash TEXT PRIMARY KEY,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_broker_ticket_nonces_expires_at
  ON broker_ticket_nonces (expires_at);
