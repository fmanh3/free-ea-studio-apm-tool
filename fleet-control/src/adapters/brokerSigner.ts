import crypto from "crypto";

export const DEFAULT_BROKER_ISSUER = "free-apm-control";
export const DEFAULT_BROKER_TICKET_TTL_SEC = 60;
export const MAX_BROKER_TICKET_LIFETIME_SEC = 90;

export class BrokerSigningError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode = 401) {
    super(message);
    this.name = "BrokerSigningError";
    this.statusCode = statusCode;
  }
}

export interface BrokerKeyPair {
  publicKeyPem: string;
  privateKeyPem: string;
  publicKeySpkiB64: string;
  privateKeyPkcs8B64: string;
}

export interface BrokerAssertionInput {
  iss?: string;
  aud: string;
  jti: string;
  sub: string;
  email: string;
  name?: string;
  picture?: string;
  iat: number;
  exp: number;
}

export interface VerifiedBrokerClaims {
  issuer: string;
  audience: string;
  jti: string;
  sub: string;
  email: string;
  name?: string;
  picture?: string;
  iat: number;
  exp: number;
}

export interface VerifyBrokerAssertionOptions {
  publicKey: string;
  expectedAudience: string;
  expectedIssuer?: string;
  clockToleranceSec?: number;
  maxLifetimeSec?: number;
  nowMs?: () => number;
}

/**
 * Generates an asymmetric Ed25519 key pair for the central Fleet SSO Broker.
 */
export function generateBrokerKeyPair(): BrokerKeyPair {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const publicKeyPem = publicKey.export({ format: "pem", type: "spki" }).toString();
  const privateKeyPem = privateKey.export({ format: "pem", type: "pkcs8" }).toString();
  const publicKeySpkiB64 = Buffer.from(publicKey.export({ format: "der", type: "spki" })).toString("base64");
  const privateKeyPkcs8B64 = Buffer.from(privateKey.export({ format: "der", type: "pkcs8" })).toString("base64");
  return {
    publicKeyPem,
    privateKeyPem,
    publicKeySpkiB64,
    privateKeyPkcs8B64
  };
}

function decodeBase64Der(raw: string): Buffer {
  const encoding = raw.includes("-") || raw.includes("_") ? "base64url" : "base64";
  const der = Buffer.from(raw, encoding);
  if (der.length === 0) {
    throw new BrokerSigningError("Tom eller ogiltig Ed25519-nyckel.", 500);
  }
  return der;
}

function isValidBrokerJti(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  if (raw.length < 16 || raw.length > 128) return false;
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    const isUpper = code >= 65 && code <= 90;
    const isLower = code >= 97 && code <= 122;
    const isDigit = code >= 48 && code <= 57;
    if (!isUpper && !isLower && !isDigit && code !== 45 && code !== 95) {
      return false;
    }
  }
  return true;
}

export function parseEd25519PublicKey(rawKey: string): crypto.KeyObject {
  const trimmed = String(rawKey || "").trim();
  if (!trimmed) {
    throw new BrokerSigningError("Publik Ed25519-nyckel saknas.", 500);
  }
  try {
    const keyObj = trimmed.startsWith("-----BEGIN")
      ? crypto.createPublicKey(trimmed)
      : crypto.createPublicKey({ key: decodeBase64Der(trimmed), format: "der", type: "spki" });
    if (keyObj.asymmetricKeyType !== "ed25519") {
      throw new BrokerSigningError("Endast Ed25519-nycklar accepteras.", 500);
    }
    return keyObj;
  } catch (err) {
    if (err instanceof BrokerSigningError) throw err;
    throw new BrokerSigningError("Kunde inte tolka publik Ed25519-nyckel.", 500);
  }
}

export function parseEd25519PrivateKey(rawKey: string): crypto.KeyObject {
  const trimmed = String(rawKey || "").trim();
  if (!trimmed) {
    throw new BrokerSigningError("Privat Ed25519-nyckel saknas.", 500);
  }
  try {
    const keyObj = trimmed.startsWith("-----BEGIN")
      ? crypto.createPrivateKey(trimmed)
      : crypto.createPrivateKey({ key: decodeBase64Der(trimmed), format: "der", type: "pkcs8" });
    if (keyObj.asymmetricKeyType !== "ed25519") {
      throw new BrokerSigningError("Endast Ed25519-nycklar accepteras.", 500);
    }
    return keyObj;
  } catch (err) {
    if (err instanceof BrokerSigningError) throw err;
    throw new BrokerSigningError("Kunde inte tolka privat Ed25519-nyckel.", 500);
  }
}

/**
 * Signs a short-lived Ed25519 JWS ticket targeted to a specific instanceId (aud).
 */
export function signBrokerAssertion(claims: BrokerAssertionInput, privateKeyRaw: string): string {
  const privateKey = parseEd25519PrivateKey(privateKeyRaw);
  const headerSegment = Buffer.from(JSON.stringify({ alg: "EdDSA", typ: "JWT" }), "utf8").toString("base64url");
  const payload = {
    iss: claims.iss?.trim() || DEFAULT_BROKER_ISSUER,
    aud: claims.aud.trim(),
    jti: claims.jti.trim(),
    sub: claims.sub.trim(),
    email: claims.email.trim(),
    ...(claims.name?.trim() ? { name: claims.name.trim() } : {}),
    ...(claims.picture?.trim() ? { picture: claims.picture.trim() } : {}),
    iat: claims.iat,
    exp: claims.exp
  };
  const payloadSegment = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signingInput = `${headerSegment}.${payloadSegment}`;
  const signature = crypto.sign(null, Buffer.from(signingInput, "utf8"), privateKey);
  return `${signingInput}.${signature.toString("base64url")}`;
}

function decodeBase64UrlObject<T>(segment: string, label: string): T {
  try {
    const parsed = JSON.parse(Buffer.from(segment, "base64url").toString("utf8")) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Expected JSON object");
    }
    return parsed as T;
  } catch {
    throw new BrokerSigningError(`Ogiltig SSO-biljett (${label} kunde inte avkodas).`);
  }
}

/**
 * Verifies a compact Ed25519 SSO broker assertion for a target instance.
 */
export function verifyBrokerAssertion(
  rawToken: string,
  options: VerifyBrokerAssertionOptions
): VerifiedBrokerClaims {
  const token = String(rawToken || "").trim();
  const parts = token.split(".");
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    throw new BrokerSigningError("Ogiltigt format på SSO-biljett.");
  }

  const [encodedHeader, encodedPayload, encodedSignature] = parts;
  const header = decodeBase64UrlObject<{ alg?: unknown }>(encodedHeader, "header");
  if (header.alg !== "EdDSA") {
    throw new BrokerSigningError("Endast EdDSA accepteras för SSO-biljetter.");
  }

  const publicKey = parseEd25519PublicKey(options.publicKey);
  let signatureBytes: Buffer;
  try {
    signatureBytes = Buffer.from(encodedSignature, "base64url");
  } catch {
    throw new BrokerSigningError("Ogiltig signaturkodning i SSO-biljett.");
  }

  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const validSignature = crypto.verify(null, Buffer.from(signingInput, "utf8"), publicKey, signatureBytes);
  if (!validSignature) {
    throw new BrokerSigningError("Ogiltig kryptografisk signatur i SSO-biljett.");
  }

  const claims = decodeBase64UrlObject<Record<string, unknown>>(encodedPayload, "payload");
  const expectedIssuer = (options.expectedIssuer || DEFAULT_BROKER_ISSUER).trim();
  const expectedAudience = String(options.expectedAudience || "").trim();
  const clockToleranceSec = options.clockToleranceSec ?? 30;
  const maxLifetimeSec = options.maxLifetimeSec ?? MAX_BROKER_TICKET_LIFETIME_SEC;
  const nowSec = (options.nowMs ?? (() => Date.now()))() / 1000;

  if (typeof claims.iss !== "string" || claims.iss.trim() !== expectedIssuer) {
    throw new BrokerSigningError("Ogiltig utfärdare i SSO-biljett.");
  }
  if (!expectedAudience || typeof claims.aud !== "string" || claims.aud.trim() !== expectedAudience) {
    throw new BrokerSigningError("SSO-biljetten är utfärdad för en annan instans.");
  }
  if (!isValidBrokerJti(claims.jti)) {
    throw new BrokerSigningError("SSO-biljett saknar giltig engångs-nonce (jti).");
  }
  if (typeof claims.iat !== "number" || !Number.isFinite(claims.iat) || claims.iat - clockToleranceSec > nowSec) {
    throw new BrokerSigningError("SSO-biljett har ogiltig utfärdandetid (iat).");
  }
  if (typeof claims.exp !== "number" || !Number.isFinite(claims.exp) || claims.exp + clockToleranceSec <= nowSec) {
    throw new BrokerSigningError("SSO-biljetten har gått ut (expired).");
  }
  if (claims.exp - claims.iat <= 0 || claims.exp - claims.iat > maxLifetimeSec) {
    throw new BrokerSigningError("SSO-biljettens giltighetstid överskrider tillåtet maximum.");
  }
  if (typeof claims.email !== "string" || !claims.email.includes("@")) {
    throw new BrokerSigningError("SSO-biljett saknar giltig e-postadress.");
  }

  const email = claims.email.trim();
  const sub = typeof claims.sub === "string" && claims.sub.trim() ? claims.sub.trim() : email;

  return {
    issuer: claims.iss.trim(),
    audience: claims.aud.trim(),
    jti: claims.jti,
    sub,
    email,
    name: typeof claims.name === "string" && claims.name.trim() ? claims.name.trim() : undefined,
    picture: typeof claims.picture === "string" && claims.picture.trim() ? claims.picture.trim() : undefined,
    iat: claims.iat,
    exp: claims.exp
  };
}

/**
 * Constant-time secret comparison via length-padded Buffers without hashing.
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
