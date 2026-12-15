import crypto from "crypto";

export interface UserSession {
  name: string;
  email: string;
  picture?: string;
  exp?: number;
}

const DEFAULT_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const FORBIDDEN_NODE_UPDATE_FIELDS = new Set([
  "__proto__",
  "constructor",
  "prototype",
  "id",
  "type"
]);

/**
 * Konstant-tidsjämförelse av hemligheter (lösenord, API-nycklar) via SHA-256-digest
 * så att varken innehåll eller längd läcker via exekveringstid.
 */
export function timingSafeSecretEquals(
  candidate: string | undefined | null,
  expectedSecret: string | undefined | null
): boolean {
  if (typeof candidate !== "string" || typeof expectedSecret !== "string") return false;
  if (candidate.length === 0 || expectedSecret.length === 0) return false;
  const digestA = crypto.createHash("sha256").update(candidate, "utf8").digest();
  const digestB = crypto.createHash("sha256").update(expectedSecret, "utf8").digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

/**
 * Frikopplar SESSION_SECRET helt från APP_SHARED_PASSWORD.
 * Om ingen giltig miljövariabel (minst 16 tecken) finns genereras en kryptografiskt säker
 * slumpmässig nyckel per processinstans istället för en förutsägbar härledning.
 */
export function resolveSessionSecret(envSecret?: string): { secret: string; isEphemeral: boolean } {
  const trimmed = typeof envSecret === "string" ? envSecret.trim() : "";
  if (trimmed.length >= 16) {
    return { secret: trimmed, isEphemeral: false };
  }
  return {
    secret: crypto.randomBytes(32).toString("hex"),
    isEphemeral: true
  };
}

/**
 * Returnerar konfigurerat delat lösenord utan hårdkodade produktionshemligheter i källkod.
 * I lokal utvecklingsmiljö (ej production) genereras vid behov ett engångslösenord för sessionen.
 */
export function resolveSharedPassword(
  envPassword?: string,
  nodeEnv?: string
): { password: string | null; isGeneratedDevPassword: boolean } {
  const trimmed = typeof envPassword === "string" ? envPassword.trim() : "";
  if (trimmed.length > 0) {
    return { password: trimmed, isGeneratedDevPassword: false };
  }
  if (nodeEnv === "production") {
    return { password: null, isGeneratedDevPassword: false };
  }
  return {
    password: `dev-${crypto.randomBytes(6).toString("hex")}`,
    isGeneratedDevPassword: true
  };
}

export function createSignedSessionToken(
  session: UserSession,
  secret: string,
  ttlMs: number = DEFAULT_SESSION_TTL_MS
): string {
  const payload: UserSession = {
    name: session.name,
    email: session.email,
    picture: session.picture,
    exp: Date.now() + ttlMs
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sigB64 = crypto.createHmac("sha256", secret).update(payloadB64).digest("base64url");
  return `${payloadB64}.${sigB64}`;
}

export function verifySignedSessionToken(
  token: string | undefined | null,
  secret: string,
  activeSessions?: ReadonlyMap<string, UserSession>
): UserSession | null {
  if (!token || typeof token !== "string") return null;

  const cached = activeSessions?.get(token);
  if (cached) {
    if (!cached.exp || cached.exp > Date.now()) {
      return cached;
    }
  }

  const parts = token.split(".");
  if (parts.length !== 2) return null;

  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto.createHmac("sha256", secret).update(payloadB64).digest("base64url");
  try {
    const a = Buffer.from(sigB64, "utf8");
    const b = Buffer.from(expectedSig, "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }
    const parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as UserSession;
    if (!parsed || typeof parsed.email !== "string" || typeof parsed.name !== "string") {
      return null;
    }
    if (typeof parsed.exp === "number" && parsed.exp <= Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Skyddar dynamiska fältuppdateringar (t.ex. accepterade ändringsförslag) mot prototype pollution
 * och mot överskrivning av nodens identitet (`id`, `type`).
 */
export function isSafeUpdatableNodeField(fieldName: string): boolean {
  if (!fieldName || typeof fieldName !== "string") return false;
  if (FORBIDDEN_NODE_UPDATE_FIELDS.has(fieldName)) return false;
  return /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(fieldName);
}

export function buildStandardSecurityHeaders(): Record<string, string> {
  return {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "SAMEORIGIN",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()"
  };
}

/**
 * Kontrollerar om en inkommande CORS-Origin är tillåten.
 * - Anrop utan Origin-header (same-origin GET, curl, MCP-klienter) tillåts alltid.
 * - Same-origin mot aktuell Host-header (t.ex. Cloud Run-instansens egen domän) tillåts alltid.
 * - Explicit konfigurerade domäner i ALLOWED_ORIGINS tillåts.
 * - Localhost/127.0.0.1 tillåts utanför produktion (Vite dev-server).
 */
export function isAllowedCorsOrigin(params: {
  origin?: string;
  requestHost?: string;
  allowedOriginsEnv?: string;
  nodeEnv?: string;
}): boolean {
  const { origin, requestHost, allowedOriginsEnv, nodeEnv } = params;
  if (!origin) return true;

  const normalizedOrigin = origin.trim().toLowerCase().replace(/\/+$/, "");

  if (requestHost) {
    const cleanHost = requestHost.trim().toLowerCase();
    if (normalizedOrigin === `https://${cleanHost}` || normalizedOrigin === `http://${cleanHost}`) {
      return true;
    }
  }

  if (allowedOriginsEnv) {
    const configured = allowedOriginsEnv
      .split(",")
      .map(o => o.trim().toLowerCase().replace(/\/+$/, ""))
      .filter(Boolean);
    if (configured.includes("*") || configured.includes(normalizedOrigin)) {
      return true;
    }
  }

  if (nodeEnv !== "production") {
    if (
      normalizedOrigin.startsWith("http://localhost:") ||
      normalizedOrigin === "http://localhost" ||
      normalizedOrigin.startsWith("http://127.0.0.1:") ||
      normalizedOrigin === "http://127.0.0.1"
    ) {
      return true;
    }
  }

  return false;
}

export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * Lättviktig in-memory rate-limiter med automatisk rensning av utgångna tidsfönster
 * för att skydda autentiseringsendpoints mot brute-force-anrop.
 */
export function createFixedWindowRateLimiter(options?: {
  windowMs?: number;
  maxAttempts?: number;
  maxTrackedKeys?: number;
}) {
  const windowMs = options?.windowMs ?? 60_000;
  const maxAttempts = options?.maxAttempts ?? 15;
  const maxTrackedKeys = options?.maxTrackedKeys ?? 5_000;
  const buckets = new Map<string, { count: number; resetAt: number }>();

  function pruneExpired(now: number): void {
    for (const [key, entry] of buckets.entries()) {
      if (entry.resetAt <= now) {
        buckets.delete(key);
      }
    }
  }

  return {
    consume(rawKey: string, now: number = Date.now()): RateLimitDecision {
      const key = (rawKey || "unknown").trim() || "unknown";
      if (buckets.size >= maxTrackedKeys) {
        pruneExpired(now);
      }
      const existing = buckets.get(key);
      if (!existing || existing.resetAt <= now) {
        buckets.set(key, { count: 1, resetAt: now + windowMs });
        return {
          allowed: true,
          remaining: Math.max(0, maxAttempts - 1),
          retryAfterSeconds: Math.ceil(windowMs / 1000)
        };
      }

      existing.count += 1;
      const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      if (existing.count > maxAttempts) {
        return {
          allowed: false,
          remaining: 0,
          retryAfterSeconds
        };
      }

      return {
        allowed: true,
        remaining: Math.max(0, maxAttempts - existing.count),
        retryAfterSeconds
      };
    },
    reset(rawKey?: string): void {
      if (rawKey) buckets.delete(rawKey);
      else buckets.clear();
    }
  };
}
