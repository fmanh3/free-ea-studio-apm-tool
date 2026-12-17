import crypto from "crypto";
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
      const result = await db.query(
        "DELETE FROM user_sessions WHERE expires_at <= $1::timestamptz OR revoked_at IS NOT NULL",
        [now.toISOString()]
      );
      return result.rowCount ?? 0;
    }
  };
}

export type SessionRepo = ReturnType<typeof createSessionRepo>;
