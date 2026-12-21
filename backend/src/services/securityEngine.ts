import crypto from "crypto";
import { rateLimit } from "express-rate-limit";

export type SessionAuthMethod = "oidc" | "dev_password";
export type SessionScope = "full" | "mcp";

export interface UserSession {
  name: string;
  email: string;
  authMethod?: SessionAuthMethod;
  scope?: SessionScope;
  picture?: string;
  exp?: number;
}

export const DEFAULT_MCP_TOKEN_TTL_MINUTES = 60;
export const MIN_MCP_TOKEN_TTL_MINUTES = 5;
export const MAX_MCP_TOKEN_TTL_MINUTES = 120;

/**
 * Validerar och omvandlar önskad livslängd (5–120 minuter, standard 60) för kortlivade MCP-tokens.
 */
export function resolveMcpTokenTtlMs(rawMinutes?: unknown): number | null {
  if (rawMinutes === undefined) {
    return DEFAULT_MCP_TOKEN_TTL_MINUTES * 60_000;
  }
  if (
    typeof rawMinutes !== "number" ||
    !Number.isFinite(rawMinutes) ||
    rawMinutes < MIN_MCP_TOKEN_TTL_MINUTES ||
    rawMinutes > MAX_MCP_TOKEN_TTL_MINUTES
  ) {
    return null;
  }
  return Math.round(rawMinutes) * 60_000;
}

export interface GovernanceDecisionAuthResult {
  allowed: true;
  reviewerName: string;
  reviewerEmail: string;
  authMethod: SessionAuthMethod;
}

export interface GovernanceDecisionDeniedResult {
  allowed: false;
  statusCode: 401 | 403;
  error: string;
}

export function isValidMcpApiKeyHeader(params: {
  authorizationHeader?: string;
  mcpApiKeyHeader?: string;
  configuredMcpApiKey?: string;
}): boolean {
  const configured = params.configuredMcpApiKey || "";
  if (!configured) return false;

  const authHeader = params.authorizationHeader || "";
  const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  const apiKeyHeader = typeof params.mcpApiKeyHeader === "string" ? params.mcpApiKeyHeader.trim() : "";

  return (
    timingSafeSecretEquals(bearerToken, configured) ||
    timingSafeSecretEquals(apiKeyHeader, configured)
  );
}

export function authorizeHumanGovernanceDecision(params: {
  user?: UserSession | null;
  isMcpKeyAuth?: boolean;
  nodeEnv?: string;
}): GovernanceDecisionAuthResult | GovernanceDecisionDeniedResult {
  if (params.isMcpKeyAuth || params.user?.scope === "mcp") {
    return {
      allowed: false,
      statusCode: 403,
      error: "Agenter och maskinnycklar (MCP_API_KEY / scope=mcp) får inte fatta beslut i granskningskön eller utfärda kvalitetssigill (ADR 0009, ADR 0022)."
    };
  }
  if (!params.user || !params.user.email || !params.user.name) {
    return {
      allowed: false,
      statusCode: 401,
      error: "Oauktoriserad. Verifierad användarsession krävs."
    };
  }
  if (params.nodeEnv === "production" && (params.user.authMethod === "dev_password" || params.user.email === "dev@example.org")) {
    return {
      allowed: false,
      statusCode: 403,
      error: "Opersonliga delade lösenordskonton får inte fatta styrningsbeslut i produktion. Logga in med personlig SSO (ADR 0009)."
    };
  }
  return {
    allowed: true,
    reviewerName: params.user.name,
    reviewerEmail: params.user.email,
    authMethod: params.user.authMethod || "oidc"
  };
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
 * Skapar Express rate-limiting middleware för API- och styrningsroutrar.
 */
export function createApiRateLimiter(options?: { windowMs?: number; limit?: number }) {
  return rateLimit({
    windowMs: options?.windowMs ?? 60_000,
    limit: options?.limit ?? 600,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "För många API-anrop. Vänta en stund och försök igen." }
  });
}

/**
 * Konstant-tidsjämförelse av hemligheter (lösenord, API-nycklar) via längd-inbäddad
 * Buffer-padding och `crypto.timingSafeEqual` utan hashfunktioner.
 */
export function timingSafeSecretEquals(
  candidate: string | undefined | null,
  expectedSecret: string | undefined | null
): boolean {
  if (typeof candidate !== "string" || typeof expectedSecret !== "string") return false;
  if (candidate.length === 0 || expectedSecret.length === 0) return false;
  const bufA = Buffer.from(candidate, "utf8");
  const bufB = Buffer.from(expectedSecret, "utf8");
  const bodyLen = Math.max(bufA.length, bufB.length);
  const paddedA = Buffer.alloc(bodyLen + 4);
  const paddedB = Buffer.alloc(bodyLen + 4);
  bufA.copy(paddedA);
  bufB.copy(paddedB);
  paddedA.writeUInt32BE(bufA.length, bodyLen);
  paddedB.writeUInt32BE(bufB.length, bodyLen);
  return crypto.timingSafeEqual(paddedA, paddedB);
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
    authMethod: session.authMethod,
    ...(session.scope ? { scope: session.scope } : {}),
    picture: session.picture,
    exp: Date.now() + ttlMs
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sigB64 = crypto.createHmac("sha256", secret).update(payloadB64).digest("base64url");
  return `${payloadB64}.${sigB64}`;
}

export function verifySignedSessionToken(
  token: string | undefined | null,
  secret: string
): UserSession | null {
  if (!token || typeof token !== "string") return null;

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
    if (parsed.scope !== undefined && parsed.scope !== "full" && parsed.scope !== "mcp") {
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

/**
 * Bygger en strikt Content-Security-Policy utan `'unsafe-inline'` eller `'unsafe-eval'` i `script-src`
 * (ADR 0022), med stöd för Google Identity Services och Yjs WebSockets.
 */
export function buildContentSecurityPolicy(options?: { nodeEnv?: string }): string {
  const isProd = options?.nodeEnv === "production";
  const connectSources = isProd
    ? "'self' wss: https://accounts.google.com"
    : "'self' ws: wss: http://localhost:* http://127.0.0.1:* https://accounts.google.com";

  return [
    "default-src 'self'",
    "script-src 'self' https://accounts.google.com",
    "style-src 'self' 'unsafe-inline' https://accounts.google.com",
    "img-src 'self' data: blob: https://*.googleusercontent.com",
    `connect-src ${connectSources}`,
    "font-src 'self' data:",
    "frame-src https://accounts.google.com",
    "frame-ancestors 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'"
  ].join("; ");
}

export function buildStandardSecurityHeaders(options?: { nodeEnv?: string }): Record<string, string> {
  return {
    "Content-Security-Policy": buildContentSecurityPolicy(options),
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
function stripTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 47) {
    end -= 1;
  }
  return value.slice(0, end);
}

export function isAllowedCorsOrigin(params: {
  origin?: string;
  requestHost?: string;
  allowedOriginsEnv?: string;
  nodeEnv?: string;
}): boolean {
  const { origin, requestHost, allowedOriginsEnv, nodeEnv } = params;
  if (!origin) return true;

  const normalizedOrigin = stripTrailingSlashes(origin.trim().toLowerCase());

  if (requestHost) {
    const cleanHost = requestHost.trim().toLowerCase();
    if (normalizedOrigin === `https://${cleanHost}` || normalizedOrigin === `http://${cleanHost}`) {
      return true;
    }
  }

  if (allowedOriginsEnv) {
    const configured = allowedOriginsEnv
      .split(",")
      .map(o => stripTrailingSlashes(o.trim().toLowerCase()))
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

export type AppEnvironment = "local" | "development" | "staging" | "production";

export interface InstanceMetadata {
  appEnv: AppEnvironment;
  instanceId: string;
  releaseSha: string | null;
}

const DEFAULT_INSTANCE_BY_ENV: Record<AppEnvironment, string> = {
  local: "local",
  development: "dev",
  staging: "staging",
  production: "prod"
};

function normalizeInstanceSlug(rawValue?: string | null): string {
  const raw = String(rawValue ?? "").trim().slice(0, 128).toLowerCase();
  let out = "";
  let prevHyphen = false;
  for (let i = 0; i < raw.length && out.length < 48; i += 1) {
    const code = raw.charCodeAt(i);
    const isAlphaNum = (code >= 97 && code <= 122) || (code >= 48 && code <= 57);
    if (isAlphaNum) {
      out += raw[i];
      prevHyphen = false;
    } else if (out.length > 0 && !prevHyphen) {
      out += "-";
      prevHyphen = true;
    }
  }
  if (out.endsWith("-")) {
    out = out.slice(0, -1);
  }
  return out;
}

/**
 * Normaliserar logisk applikationsmiljö (APP_ENV), instans-ID (INSTANCE_ID) och
 * versions-SHA (APP_RELEASE_SHA) separat från NODE_ENV (ADR 0023).
 */
export function resolveInstanceMetadata(input?: {
  appEnv?: string | null;
  instanceId?: string | null;
  releaseSha?: string | null;
  nodeEnv?: string | null;
}): InstanceMetadata {
  const rawAppEnv = (input?.appEnv ?? "").trim().toLowerCase();
  const rawNodeEnv = (input?.nodeEnv ?? "").trim().toLowerCase();

  let appEnv: AppEnvironment;
  if (rawAppEnv === "production" || rawAppEnv === "prod") {
    appEnv = "production";
  } else if (rawAppEnv === "staging" || rawAppEnv === "stage") {
    appEnv = "staging";
  } else if (rawAppEnv === "development" || rawAppEnv === "dev") {
    appEnv = "development";
  } else if (rawAppEnv === "local") {
    appEnv = "local";
  } else {
    appEnv = rawNodeEnv === "production" ? "development" : "local";
  }

  const normalizedInstance = normalizeInstanceSlug(input?.instanceId);
  const instanceId = normalizedInstance || DEFAULT_INSTANCE_BY_ENV[appEnv];

  const rawSha = String(input?.releaseSha ?? "").trim();
  const releaseSha =
    rawSha.length >= 1 && rawSha.length <= 64 && /^[A-Za-z0-9._-]+$/.test(rawSha)
      ? rawSha
      : null;

  return { appEnv, instanceId, releaseSha };
}

/**
 * Skyddar skarpa instanser mot oavsiktlig körning av db:seed (ADR 0023).
 */
export function assertSeedAllowedForEnvironment(options?: {
  appEnv?: string | null;
  allowProductionSeed?: boolean | string | null;
}): void {
  const { appEnv } = resolveInstanceMetadata({ appEnv: options?.appEnv });
  const explicitOverride =
    options?.allowProductionSeed === true ||
    String(options?.allowProductionSeed ?? "").trim().toLowerCase() === "true";

  if (appEnv === "production" && !explicitOverride) {
    throw new Error(
      "db:seed är spärrad när APP_ENV=production för att skydda skarp instansdata (ADR 0023). Sätt ALLOW_PRODUCTION_SEED=true endast vid avsiktlig engångsinitiering."
    );
  }
}
