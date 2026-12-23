import crypto from "crypto";

const ALLOWED_JWS_ALGORITHMS = ["RS256", "RS384", "RS512", "ES256", "ES384"] as const;
type AllowedJwsAlgorithm = (typeof ALLOWED_JWS_ALGORITHMS)[number];

const GOOGLE_DEFAULT_JWKS_URI = "https://www.googleapis.com/oauth2/v3/certs";
const GOOGLE_ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);

interface JwkPublicKey {
  kid?: string;
  kty?: string;
  alg?: string;
  use?: string;
  n?: string;
  e?: string;
  crv?: string;
  x?: string;
  y?: string;
  [key: string]: unknown;
}

interface JwksDocument {
  keys?: JwkPublicKey[];
}

interface OidcDiscoveryDocument {
  issuer?: string;
  jwks_uri?: string;
}

interface JwtHeader {
  alg?: unknown;
  kid?: unknown;
  typ?: unknown;
}

interface JwtClaims {
  iss?: unknown;
  aud?: unknown;
  sub?: unknown;
  email?: unknown;
  email_verified?: unknown;
  name?: unknown;
  picture?: unknown;
  exp?: unknown;
  nbf?: unknown;
}

export interface VerifiedOidcClaims {
  sub: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  picture?: string;
  issuer: string;
  audience: string | string[];
}

export interface OidcVerifierOptions {
  issuer?: string;
  audience?: string;
  jwksUri?: string;
  cacheTtlMs?: number;
  refreshCooldownMs?: number;
  clockToleranceSec?: number;
  fetchImpl?: typeof fetch;
  nowMs?: () => number;
}

export interface OidcTokenVerifier {
  readonly issuer: string;
  readonly audience: string;
  readonly configured: boolean;
  verifyIdToken: (idToken: string) => Promise<VerifiedOidcClaims>;
}

export class OidcVerificationError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode = 401) {
    super(message);
    this.name = "OidcVerificationError";
    this.statusCode = statusCode;
  }
}

function validateHttpUrl(rawUrl: string, label: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new OidcVerificationError(`Ogiltig ${label}-URL konfigurerad.`, 500);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new OidcVerificationError(`${label} måste använda http eller https.`, 500);
  }
  return parsed.toString();
}

function normalizeIssuer(rawIssuer: string): string {
  const trimmed = rawIssuer.trim();
  let end = trimmed.length;
  while (end > 0 && trimmed.charCodeAt(end - 1) === 47) {
    end -= 1;
  }
  return trimmed.slice(0, end);
}

function decodeBase64UrlJson<T>(segment: string, partName: string): T {
  try {
    const json = Buffer.from(segment, "base64url").toString("utf8");
    const parsed = JSON.parse(json) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Expected JSON object");
    }
    return parsed as T;
  } catch {
    throw new OidcVerificationError(`Ogiltig OIDC-token (${partName} kunde inte avkodas).`);
  }
}

function isAllowedAlgorithm(alg: unknown): alg is AllowedJwsAlgorithm {
  return typeof alg === "string" && (ALLOWED_JWS_ALGORITHMS as readonly string[]).includes(alg);
}

function verifySignatureWithKey(
  alg: AllowedJwsAlgorithm,
  signingInput: string,
  signatureBytes: Buffer,
  publicKey: crypto.KeyObject
): boolean {
  const inputBuffer = Buffer.from(signingInput, "utf8");
  switch (alg) {
    case "RS256":
      return crypto.verify("RSA-SHA256", inputBuffer, publicKey, signatureBytes);
    case "RS384":
      return crypto.verify("RSA-SHA384", inputBuffer, publicKey, signatureBytes);
    case "RS512":
      return crypto.verify("RSA-SHA512", inputBuffer, publicKey, signatureBytes);
    case "ES256":
      return crypto.verify("sha256", inputBuffer, { key: publicKey, dsaEncoding: "ieee-p1363" }, signatureBytes);
    case "ES384":
      return crypto.verify("sha384", inputBuffer, { key: publicKey, dsaEncoding: "ieee-p1363" }, signatureBytes);
  }
}

function matchesAudience(claimAud: unknown, expectedAud: string): claimAud is string | string[] {
  if (!expectedAud) return false;
  if (typeof claimAud === "string") {
    return claimAud === expectedAud;
  }
  if (Array.isArray(claimAud)) {
    return claimAud.some(item => typeof item === "string" && item === expectedAud);
  }
  return false;
}

/**
 * Verifies Google / OIDC ID tokens cryptographically against the IdP's JWKS without external JWT packages.
 */
export function createOidcJwksVerifier(options: OidcVerifierOptions = {}): OidcTokenVerifier {
  const rawIssuer = normalizeIssuer(
    options.issuer ??
      (process.env.OIDC_ISSUER ||
        (options.audience || process.env.GOOGLE_CLIENT_ID ? "https://accounts.google.com" : ""))
  );
  const audience = (options.audience ?? (process.env.OIDC_AUDIENCE || process.env.GOOGLE_CLIENT_ID || "")).trim();
  const explicitJwksUri = (options.jwksUri ?? process.env.OIDC_JWKS_URI ?? "").trim();
  const cacheTtlMs = options.cacheTtlMs ?? 10 * 60_000;
  const refreshCooldownMs = options.refreshCooldownMs ?? 5_000;
  const clockToleranceSec = options.clockToleranceSec ?? 30;
  const fetchFn = options.fetchImpl ?? fetch;
  const nowMs = options.nowMs ?? (() => Date.now());

  const isGoogleIssuer = GOOGLE_ISSUERS.has(rawIssuer);
  const configured = Boolean(rawIssuer || explicitJwksUri);
  const validatedStaticJwksUri = explicitJwksUri
    ? validateHttpUrl(explicitJwksUri, "OIDC_JWKS_URI")
    : isGoogleIssuer
    ? GOOGLE_DEFAULT_JWKS_URI
    : "";
  const validatedDiscoveryUri =
    !validatedStaticJwksUri && rawIssuer
      ? validateHttpUrl(`${rawIssuer}/.well-known/openid-configuration`, "OIDC discovery")
      : "";

  let resolvedJwksUri = validatedStaticJwksUri;
  let keyCache = new Map<string, crypto.KeyObject>();
  let cacheExpiresAtMs = 0;
  let lastFetchAtMs = 0;

  async function resolveJwksEndpoint(): Promise<string> {
    if (resolvedJwksUri) {
      return resolvedJwksUri;
    }
    if (!validatedDiscoveryUri) {
      throw new OidcVerificationError("OIDC-autentisering är inte konfigurerad (saknar OIDC_ISSUER/OIDC_JWKS_URI).", 401);
    }

    const discoveryRes = await fetchFn(validatedDiscoveryUri, {
      headers: { Accept: "application/json" }
    });
    if (!discoveryRes.ok) {
      throw new OidcVerificationError("Kunde inte hämta OIDC discovery-dokument från IdP.");
    }
    const discoveryDoc = (await discoveryRes.json()) as OidcDiscoveryDocument;
    if (typeof discoveryDoc.jwks_uri !== "string" || !discoveryDoc.jwks_uri.trim()) {
      throw new OidcVerificationError("OIDC discovery-dokument saknar giltig jwks_uri.");
    }
    resolvedJwksUri = validateHttpUrl(discoveryDoc.jwks_uri.trim(), "OIDC discovery jwks_uri");
    return resolvedJwksUri;
  }

  async function refreshJwksCache(): Promise<void> {
    const endpoint = await resolveJwksEndpoint();
    const res = await fetchFn(endpoint, {
      headers: { Accept: "application/json" }
    });
    if (!res.ok) {
      throw new OidcVerificationError("Kunde inte hämta JWKS-nycklar från konfigurerad IdP.");
    }
    const body = (await res.json()) as JwksDocument;
    if (!body || !Array.isArray(body.keys)) {
      throw new OidcVerificationError("Ogiltigt JWKS-svar från IdP.");
    }

    const nextKeys = new Map<string, crypto.KeyObject>();
    for (const jwk of body.keys) {
      if (!jwk || typeof jwk.kid !== "string" || !jwk.kid) continue;
      if (jwk.use && jwk.use !== "sig") continue;
      try {
        const keyObject = crypto.createPublicKey({
          key: jwk as unknown as crypto.JsonWebKey,
          format: "jwk"
        });
        nextKeys.set(jwk.kid, keyObject);
      } catch {
        // Ignore individual JWKs with unsupported key parameters
      }
    }

    keyCache = nextKeys;
    const now = nowMs();
    cacheExpiresAtMs = now + cacheTtlMs;
    lastFetchAtMs = now;
  }

  async function getSigningKey(kid?: string): Promise<crypto.KeyObject> {
    const now = nowMs();
    const cacheFresh = keyCache.size > 0 && now < cacheExpiresAtMs;

    if (cacheFresh && kid && keyCache.has(kid)) {
      return keyCache.get(kid)!;
    }

    if (!cacheFresh || (kid && !keyCache.has(kid) && now - lastFetchAtMs >= refreshCooldownMs)) {
      await refreshJwksCache();
    }

    if (kid) {
      const matched = keyCache.get(kid);
      if (!matched) {
        throw new OidcVerificationError("Okänt nyckel-ID (kid) i OIDC-token.");
      }
      return matched;
    }

    if (keyCache.size === 1) {
      return Array.from(keyCache.values())[0];
    }

    throw new OidcVerificationError("OIDC-token saknar kid och IdP exponerar flera nycklar.");
  }

  function isIssuerMatch(tokenIssuer: unknown): tokenIssuer is string {
    if (typeof tokenIssuer !== "string" || !tokenIssuer.trim()) return false;
    const normalizedTokenIssuer = normalizeIssuer(tokenIssuer);
    if (!rawIssuer) return false;
    if (isGoogleIssuer) {
      return GOOGLE_ISSUERS.has(normalizedTokenIssuer);
    }
    return normalizedTokenIssuer === rawIssuer;
  }

  async function verifyIdToken(idToken: string): Promise<VerifiedOidcClaims> {
    if (typeof idToken !== "string" || !idToken.trim()) {
      throw new OidcVerificationError("OIDC idToken saknas.", 400);
    }
    if (!configured) {
      throw new OidcVerificationError("OIDC-autentisering är inte konfigurerad på servern.", 401);
    }

    const parts = idToken.trim().split(".");
    if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
      throw new OidcVerificationError("Ogiltigt JWT-format i OIDC-token.");
    }

    const [encodedHeader, encodedPayload, encodedSignature] = parts;
    const header = decodeBase64UrlJson<JwtHeader>(encodedHeader, "header");
    if (!isAllowedAlgorithm(header.alg)) {
      throw new OidcVerificationError("Signaturalgoritm i OIDC-token accepteras inte.");
    }

    const kid = typeof header.kid === "string" && header.kid.trim() ? header.kid.trim() : undefined;
    const publicKey = await getSigningKey(kid);

    let signatureBytes: Buffer;
    try {
      signatureBytes = Buffer.from(encodedSignature, "base64url");
    } catch {
      throw new OidcVerificationError("Ogiltig signaturkodning i OIDC-token.");
    }

    const signingInput = `${encodedHeader}.${encodedPayload}`;
    let signatureValid = false;
    try {
      signatureValid = verifySignatureWithKey(header.alg, signingInput, signatureBytes, publicKey);
    } catch {
      signatureValid = false;
    }

    if (!signatureValid) {
      throw new OidcVerificationError("Ogiltig kryptografisk signatur i OIDC-token.");
    }

    const claims = decodeBase64UrlJson<JwtClaims>(encodedPayload, "payload");
    const nowSec = nowMs() / 1000;

    if (!isIssuerMatch(claims.iss)) {
      throw new OidcVerificationError("Ogiltig utfärdare (issuer mismatch) i OIDC-token.");
    }

    if (audience && !matchesAudience(claims.aud, audience)) {
      throw new OidcVerificationError("Ogiltig mottagare (audience mismatch) i OIDC-token.");
    }
    if (!audience && claims.aud === undefined) {
      throw new OidcVerificationError("OIDC-token saknar audience (aud).");
    }

    if (typeof claims.exp !== "number" || !Number.isFinite(claims.exp) || claims.exp + clockToleranceSec <= nowSec) {
      throw new OidcVerificationError("OIDC-token har gått ut (expired).");
    }

    if (claims.nbf !== undefined && (typeof claims.nbf !== "number" || claims.nbf - clockToleranceSec > nowSec)) {
      throw new OidcVerificationError("OIDC-token är ännu inte giltig (nbf).");
    }

    if (typeof claims.email !== "string" || !claims.email.trim()) {
      throw new OidcVerificationError("OIDC-token saknar e-postadress.");
    }

    const explicitVerifiedTrue = claims.email_verified === true || claims.email_verified === "true";
    const explicitVerifiedFalse = claims.email_verified === false || claims.email_verified === "false";
    if (
      explicitVerifiedFalse ||
      (isGoogleIssuer && !explicitVerifiedTrue) ||
      (claims.email_verified !== undefined && !explicitVerifiedTrue)
    ) {
      throw new OidcVerificationError("OIDC-kontots e-postadress är inte verifierad.");
    }

    const sub = typeof claims.sub === "string" && claims.sub.trim() ? claims.sub.trim() : claims.email.trim();
    const resolvedAud: string | string[] =
      typeof claims.aud === "string"
        ? claims.aud
        : Array.isArray(claims.aud)
        ? claims.aud.filter((a): a is string => typeof a === "string")
        : audience;

    return {
      sub,
      email: claims.email.trim(),
      emailVerified: explicitVerifiedTrue || !isGoogleIssuer,
      name: typeof claims.name === "string" && claims.name.trim() ? claims.name.trim() : undefined,
      picture: typeof claims.picture === "string" && claims.picture.trim() ? claims.picture.trim() : undefined,
      issuer: claims.iss,
      audience: resolvedAud
    };
  }

  return {
    issuer: rawIssuer,
    audience,
    configured,
    verifyIdToken
  };
}
