-- ADR 0005: Multi-instans Yjs-rumssynkronisering och tillståndspersistens via PostgreSQL

CREATE TABLE IF NOT EXISTS yjs_room_updates (
  seq BIGSERIAL PRIMARY KEY,
  room_key TEXT NOT NULL,
  instance_id TEXT NOT NULL,
  update_bytes BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_yjs_room_updates_room_seq
  ON yjs_room_updates (room_key, seq ASC);
