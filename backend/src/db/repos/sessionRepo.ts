import crypto from "crypto";
import { WS_TICKET_TTL_MS } from "../../../../shared";
import type { SessionAuthMethod, UserSession } from "../../services/securityEngine";
import type { SqlDatabase } from "../database";

/**
 * Derives a non-reversible lookup digest for persistent session indexing
 * via HKDF-SHA256 so raw bearer tokens are never stored in user_sessions.
 */
export function deriveSessionTokenHash(rawToken: string): string {
  const derived = crypto.hkdfSync(
    "sha256",
    Buffer.from(rawToken, "utf8"),
    Buffer.from("free-apm-session-token-v1", "utf8"),
    Buffer.from("session-lookup-id", "utf8"),
    32
  );
  return Buffer.from(derived).toString("hex");
}

/**
 * Derives a non-reversible lookup digest for single-use WebSocket tickets.
 */
export function deriveWsTicketHash(rawTicket: string): string {
  const derived = crypto.hkdfSync(
    "sha256",
    Buffer.from(rawTicket, "utf8"),
    Buffer.from("free-apm-ws-ticket-v1", "utf8"),
    Buffer.from("ws-ticket-lookup-id", "utf8"),
    32
  );
  return Buffer.from(derived).toString("hex");
}

/**
 * Derives a non-reversible lookup digest for single-use SSO broker nonces (jti).
 */
export function deriveBrokerNonceHash(rawJti: string): string {
  const derived = crypto.hkdfSync(
    "sha256",
    Buffer.from(rawJti, "utf8"),
    Buffer.from("free-apm-broker-nonce-v1", "utf8"),
    Buffer.from("broker-nonce-lookup-id", "utf8"),
    32
  );
  return Buffer.from(derived).toString("hex");
}

interface RawSessionRow extends Record<string, unknown> {
  token_hash: string;
  email: string;
  name: string;
  auth_method: SessionAuthMethod;
  picture: string | null;
  expires_at: unknown;
}

export function createSessionRepo(db: SqlDatabase) {
  return {
    async createSession(
      rawToken: string,
      session: UserSession,
      expiresAt: Date | string
    ): Promise<void> {
      const tokenHash = deriveSessionTokenHash(rawToken);
      const expiresIso = expiresAt instanceof Date ? expiresAt.toISOString() : expiresAt;
      await db.query(
        `INSERT INTO user_sessions (
           token_hash, email, name, auth_method, picture, expires_at, revoked_at
         )
         VALUES ($1, $2, $3, $4, $5, $6::timestamptz, NULL)
         ON CONFLICT (token_hash) DO UPDATE SET
           email = EXCLUDED.email,
           name = EXCLUDED.name,
           auth_method = EXCLUDED.auth_method,
           picture = EXCLUDED.picture,
           expires_at = EXCLUDED.expires_at,
           revoked_at = NULL`,
        [
          tokenHash,
          session.email,
          session.name,
          session.authMethod ?? "oidc",
          session.picture ?? null,
          expiresIso
        ]
      );
    },

    async verifyActiveSession(rawToken: string, now: Date = new Date()): Promise<UserSession | null> {
      if (!rawToken) return null;
      const tokenHash = deriveSessionTokenHash(rawToken);
      const result = await db.query<RawSessionRow>(
        `SELECT token_hash, email, name, auth_method, picture, expires_at
         FROM user_sessions
         WHERE token_hash = $1
           AND revoked_at IS NULL
           AND expires_at > $2::timestamptz`,
        [tokenHash, now.toISOString()]
      );
      const row = result.rows[0];
      if (!row) return null;

      const expMs =
        row.expires_at instanceof Date
          ? row.expires_at.getTime()
          : Date.parse(String(row.expires_at));
      const userSession: UserSession = {
        email: row.email,
        name: row.name,
        authMethod: row.auth_method,
        exp: Number.isFinite(expMs) ? expMs : undefined
      };
      if (row.picture !== null) {
        userSession.picture = row.picture;
      }
      return userSession;
    },

    async revokeSession(rawToken: string): Promise<boolean> {
      if (!rawToken) return false;
      const tokenHash = deriveSessionTokenHash(rawToken);
      const result = await db.query(
        "UPDATE user_sessions SET revoked_at = NOW() WHERE token_hash = $1 AND revoked_at IS NULL",
        [tokenHash]
      );
      return (result.rowCount ?? 0) > 0;
    },

    async revokeSessionsForEmail(email: string): Promise<number> {
      const result = await db.query(
        "UPDATE user_sessions SET revoked_at = NOW() WHERE email = $1 AND revoked_at IS NULL",
        [email]
      );
      return result.rowCount ?? 0;
    },

    async purgeExpiredSessions(now: Date = new Date()): Promise<number> {
      const iso = now.toISOString();
      await db.query("DELETE FROM ws_tickets WHERE expires_at <= $1::timestamptz", [iso]);
      await db.query("DELETE FROM broker_ticket_nonces WHERE expires_at <= $1::timestamptz", [iso]);
      const result = await db.query(
        "DELETE FROM user_sessions WHERE expires_at <= $1::timestamptz OR revoked_at IS NOT NULL",
        [iso]
      );
      return result.rowCount ?? 0;
    },

    async consumeBrokerNonce(
      rawJti: string,
      expiresAt: Date | string,
      now: Date = new Date()
    ): Promise<boolean> {
      if (!rawJti) return false;
      const nowIso = now.toISOString();
      const expiresIso = expiresAt instanceof Date ? expiresAt.toISOString() : expiresAt;
      const jtiHash = deriveBrokerNonceHash(rawJti);
      await db.query("DELETE FROM broker_ticket_nonces WHERE expires_at <= $1::timestamptz", [nowIso]);
      const inserted = await db.query(
        `INSERT INTO broker_ticket_nonces (jti_hash, expires_at, consumed_at)
         VALUES ($1, $2::timestamptz, $3::timestamptz)
         ON CONFLICT (jti_hash) DO NOTHING
         RETURNING jti_hash`,
        [jtiHash, expiresIso, nowIso]
      );
      return (inserted.rowCount ?? 0) > 0;
    },

    async issueWsTicket(
      rawSessionToken: string,
      ttlMs: number = WS_TICKET_TTL_MS,
      now: Date = new Date()
    ): Promise<{ ticket: string; expiresInMs: number } | null> {
      if (!rawSessionToken) return null;
      const activeSession = await this.verifyActiveSession(rawSessionToken, now);
      if (!activeSession) return null;

      const sessionTokenHash = deriveSessionTokenHash(rawSessionToken);
      const rawTicket = crypto.randomBytes(32).toString("base64url");
      const ticketHash = deriveWsTicketHash(rawTicket);
      const expiresIso = new Date(now.getTime() + ttlMs).toISOString();

      await db.query("DELETE FROM ws_tickets WHERE expires_at <= $1::timestamptz", [now.toISOString()]);
      await db.query(
        `INSERT INTO ws_tickets (ticket_hash, session_token_hash, expires_at, consumed_at)
         VALUES ($1, $2, $3::timestamptz, NULL)`,
        [ticketHash, sessionTokenHash, expiresIso]
      );

      return { ticket: rawTicket, expiresInMs: ttlMs };
    },

    async consumeWsTicket(rawTicket: string, now: Date = new Date()): Promise<UserSession | null> {
      if (!rawTicket) return null;
      const ticketHash = deriveWsTicketHash(rawTicket);
      const nowIso = now.toISOString();
      const result = await db.query<RawSessionRow>(
        `WITH consumed AS (
           UPDATE ws_tickets
           SET consumed_at = $2::timestamptz
           WHERE ticket_hash = $1
             AND consumed_at IS NULL
             AND expires_at > $2::timestamptz
           RETURNING session_token_hash
         )
         SELECT s.token_hash, s.email, s.name, s.auth_method, s.picture, s.expires_at
         FROM consumed c
         JOIN user_sessions s ON s.token_hash = c.session_token_hash
         WHERE s.revoked_at IS NULL
           AND s.expires_at > $2::timestamptz`,
        [ticketHash, nowIso]
      );
      const row = result.rows[0];
      if (!row) return null;

      const expMs =
        row.expires_at instanceof Date
          ? row.expires_at.getTime()
          : Date.parse(String(row.expires_at));
      const userSession: UserSession = {
        email: row.email,
        name: row.name,
        authMethod: row.auth_method,
        exp: Number.isFinite(expMs) ? expMs : undefined
      };
      if (row.picture !== null) {
        userSession.picture = row.picture;
      }
      return userSession;
    }
  };
}

export type SessionRepo = ReturnType<typeof createSessionRepo>;
