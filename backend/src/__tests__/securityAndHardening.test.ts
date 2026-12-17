import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import dotenv from "dotenv";
import { PGlite } from "@electric-sql/pglite";
import { createAppBundle } from "../app";
import { createPgliteDatabase, runPendingMigrations, seedDatabase } from "../db";
import {
  buildStandardSecurityHeaders,
  createFixedWindowRateLimiter,
  createSignedSessionToken,
  isAllowedCorsOrigin,
  isSafeUpdatableNodeField,
  resolveSessionSecret,
  resolveSharedPassword,
  timingSafeSecretEquals,
  verifySignedSessionToken
} from "../services/securityEngine";
import { generateCanvasSvg } from "../canvasRenderer";

test("timingSafeSecretEquals compares secrets safely across different lengths and empty inputs", () => {
  assert.equal(timingSafeSecretEquals("super-secret-value", "super-secret-value"), true);
  assert.equal(timingSafeSecretEquals("super-secret-value", "super-secret-valuX"), false);
  assert.equal(timingSafeSecretEquals("short", "much-longer-secret-string"), false);
  assert.equal(timingSafeSecretEquals("", "non-empty"), false);
  assert.equal(timingSafeSecretEquals("", ""), false);
  assert.equal(timingSafeSecretEquals(null, "non-empty"), false);
  assert.equal(timingSafeSecretEquals(undefined, undefined), false);
});

test("resolveSessionSecret and resolveSharedPassword decouple session signing from passwords and disallow prod fallback", () => {
  const configured = resolveSessionSecret("0123456789abcdef0123456789abcdef");
  assert.equal(configured.isEphemeral, false);
  assert.equal(configured.secret, "0123456789abcdef0123456789abcdef");

  const ephemeralA = resolveSessionSecret("");
  const ephemeralB = resolveSessionSecret(undefined);
  assert.equal(ephemeralA.isEphemeral, true);
  assert.equal(ephemeralA.secret.length, 64);
  assert.notEqual(ephemeralA.secret, ephemeralB.secret);

  const prodMissing = resolveSharedPassword("", "production");
  assert.equal(prodMissing.password, null);
  assert.equal(prodMissing.isGeneratedDevPassword, false);

  const prodConfigured = resolveSharedPassword("configured-secret", "production");
  assert.equal(prodConfigured.password, "configured-secret");
  assert.equal(prodConfigured.isGeneratedDevPassword, false);

  const devGenerated = resolveSharedPassword(undefined, "development");
  assert.ok(devGenerated.password?.startsWith("dev-"));
  assert.equal(devGenerated.isGeneratedDevPassword, true);
});

test("HMAC session tokens verify valid payloads and reject tampering or expiration", () => {
  const secret = "a1b2c3d4e5f60123456789abcdef0123456789abcdef";
  const token = createSignedSessionToken(
    { name: "Alex Arkitekt", email: "alex@example.org" },
    secret,
    60_000
  );

  const verified = verifySignedSessionToken(token, secret);
  assert.ok(verified);
  assert.equal(verified.email, "alex@example.org");
  assert.equal(verified.name, "Alex Arkitekt");

  // Wrong signing key must fail
  assert.equal(verifySignedSessionToken(token, "wrong-secret-key-0123456789abcdef"), null);

  // Tampered payload must fail
  const [, sig] = token.split(".");
  const forgedPayload = Buffer.from(
    JSON.stringify({ name: "Hacker", email: "hacker@example.org", exp: Date.now() + 60_000 }),
    "utf8"
  ).toString("base64url");
  assert.equal(verifySignedSessionToken(`${forgedPayload}.${sig}`, secret), null);

  // Expired token must fail
  const expiredToken = createSignedSessionToken(
    { name: "Alex Arkitekt", email: "alex@example.org" },
    secret,
    -1_000
  );
  assert.equal(verifySignedSessionToken(expiredToken, secret), null);
});

test("isSafeUpdatableNodeField prevents prototype pollution and identity overwrites", () => {
  assert.equal(isSafeUpdatableNodeField("__proto__"), false);
  assert.equal(isSafeUpdatableNodeField("constructor"), false);
  assert.equal(isSafeUpdatableNodeField("prototype"), false);
  assert.equal(isSafeUpdatableNodeField("id"), false);
  assert.equal(isSafeUpdatableNodeField("type"), false);
  assert.equal(isSafeUpdatableNodeField("bad-field-name"), false);
  assert.equal(isSafeUpdatableNodeField(""), false);

  assert.equal(isSafeUpdatableNodeField("targetAvailabilitySlo"), true);
  assert.equal(isSafeUpdatableNodeField("techDebt"), true);
  assert.equal(isSafeUpdatableNodeField("tempo"), true);
  assert.equal(isSafeUpdatableNodeField("gdpr"), true);
});

test("CORS origin validation and security headers enforce production least privilege", () => {
  const headers = buildStandardSecurityHeaders();
  assert.equal(headers["X-Content-Type-Options"], "nosniff");
  assert.equal(headers["X-Frame-Options"], "SAMEORIGIN");

  // Same-origin / server-to-server (no Origin header)
  assert.equal(isAllowedCorsOrigin({ origin: undefined, nodeEnv: "production" }), true);

  // Same-origin matching Host header on Cloud Run
  assert.equal(
    isAllowedCorsOrigin({
      origin: "https://free-apm-app-w7fsmra4yq-ew.a.run.app",
      requestHost: "free-apm-app-w7fsmra4yq-ew.a.run.app",
      nodeEnv: "production"
    }),
    true
  );

  // Arbitrary external site blocked in production
  assert.equal(
    isAllowedCorsOrigin({
      origin: "https://evil.example.com",
      requestHost: "free-apm-app-w7fsmra4yq-ew.a.run.app",
      nodeEnv: "production"
    }),
    false
  );

  // Localhost allowed in development, blocked in production unless explicitly listed
  assert.equal(isAllowedCorsOrigin({ origin: "http://localhost:5173", nodeEnv: "development" }), true);
  assert.equal(isAllowedCorsOrigin({ origin: "http://localhost:5173", nodeEnv: "production" }), false);
  assert.equal(
    isAllowedCorsOrigin({
      origin: "https://portal.example.org",
      allowedOriginsEnv: "https://portal.example.org, https://ea.example.org",
      nodeEnv: "production"
    }),
    true
  );
});

test("createFixedWindowRateLimiter throttles repeated login attempts and recovers after reset/expiry", () => {
  const limiter = createFixedWindowRateLimiter({ windowMs: 10_000, maxAttempts: 3 });
  const t0 = 1_000_000;

  assert.equal(limiter.consume("10.0.0.1", t0).allowed, true);
  assert.equal(limiter.consume("10.0.0.1", t0 + 100).allowed, true);
  assert.equal(limiter.consume("10.0.0.1", t0 + 200).allowed, true);

  const blocked = limiter.consume("10.0.0.1", t0 + 300);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.ok(blocked.retryAfterSeconds >= 9);

  // Window expiration allows requests again
  assert.equal(limiter.consume("10.0.0.1", t0 + 10_001).allowed, true);

  // Explicit reset clears counter immediately
  limiter.consume("10.0.0.2", t0);
  limiter.consume("10.0.0.2", t0);
  limiter.consume("10.0.0.2", t0);
  assert.equal(limiter.consume("10.0.0.2", t0).allowed, false);
  limiter.reset("10.0.0.2");
  assert.equal(limiter.consume("10.0.0.2", t0).allowed, true);
});

test("generateCanvasSvg escapes special XML characters without splitting XML entities on truncation", () => {
  const svg = generateCanvasSvg(
    [
      {
        id: "n-1",
        type: "custom<Badge>Node",
        position: { x: 40, y: 40 },
        data: {
          label: "Kassa & Betalning <Core>",
          // Place '&' right around index 30 so naive escape-before-slice would corrupt '&amp;'
          description: "012345678901234567890123456789&more text here"
        }
      }
    ],
    [],
    "Säkerhetsflik"
  );

  assert.ok(svg.includes("custom&lt;Badge&gt;"));
  assert.ok(svg.includes("012345678901234567890123456789&amp;..."));
  assert.equal(/&(?!(?:amp|lt|gt|apos|quot);)/.test(svg), false);
});

test("createAppBundle enforces security headers, CORS blocking, /livez + /readyz probes, JSON syntax guard, and auth rate-limiting at runtime (#177)", async () => {
  const sqlDb = createPgliteDatabase(new PGlite());
  await runPendingMigrations(sqlDb);
  await seedDatabase(sqlDb);

  const bundle = createAppBundle({
    sqlDb,
    requireDatabase: true,
    nodeEnv: "production",
    sharedPassword: "hardening-runtime-password",
    sessionSecret: "hardening-session-secret-0123456789abcdef"
  });

  const server = await new Promise<import("http").Server>(resolve => {
    const s = bundle.app.listen(0, () => resolve(s));
  });

  try {
    const addr = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // 1. /livez & security headers + absence of x-powered-by
    const liveRes = await fetch(`${baseUrl}/livez`, {
      headers: { Origin: "https://evil.example.com" }
    });
    assert.equal(liveRes.status, 200);
    assert.equal(liveRes.headers.get("x-powered-by"), null);
    assert.equal(liveRes.headers.get("x-content-type-options"), "nosniff");
    assert.equal(liveRes.headers.get("x-frame-options"), "SAMEORIGIN");
    assert.equal(liveRes.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
    assert.equal(liveRes.headers.get("access-control-allow-origin"), null);

    // Same-host Origin matching Host is allowed
    const sameHostOrigin = `http://127.0.0.1:${addr.port}`;
    const sameOriginRes = await fetch(`${baseUrl}/livez`, {
      headers: { Origin: sameHostOrigin }
    });
    assert.equal(sameOriginRes.status, 200);
    assert.equal(sameOriginRes.headers.get("access-control-allow-origin"), sameHostOrigin);

    // 2. /readyz reports PostgreSQL & metamodel readiness
    const readyRes = await fetch(`${baseUrl}/readyz`);
    assert.equal(readyRes.status, 200);
    const readyBody = (await readyRes.json()) as { ready: boolean; metamodelVersion: number };
    assert.equal(readyBody.ready, true);
    assert.equal(readyBody.metamodelVersion, 1);

    // 3. Invalid JSON body -> 400 Bad Request
    const badJsonRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{invalid-json"
    });
    assert.equal(badJsonRes.status, 400);

    // 4. Repeated failed logins trigger 429 + Retry-After
    let throttledStatus = 0;
    let retryAfter: string | null = null;
    for (let i = 0; i < 16; i += 1) {
      const attemptRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: "wrong-password" })
      });
      throttledStatus = attemptRes.status;
      retryAfter = attemptRes.headers.get("retry-after");
    }
    assert.equal(throttledStatus, 429);
    assert.ok(retryAfter);

    // 5. Closing DB switches /readyz to 503 while /livez remains 200
    await sqlDb.close();
    const closedReady = await fetch(`${baseUrl}/readyz`);
    assert.equal(closedReady.status, 503);
    const closedLive = await fetch(`${baseUrl}/livez`);
    assert.equal(closedLive.status, 200);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test("Express 5 serveStatic wildcard routes and dotenv v18 quiet mode run cleanly (#226, #229)", async () => {
  // 1. Verify Express 5 serves SPA static fallback and /api 404 without path-to-regexp crash
  const sqlDb = createPgliteDatabase(new PGlite());
  await runPendingMigrations(sqlDb);
  await seedDatabase(sqlDb);

  const staticBundle = createAppBundle({
    sqlDb,
    requireDatabase: true,
    nodeEnv: "test",
    serveStatic: true,
    sharedPassword: "hardening-runtime-password",
    sessionSecret: "hardening-session-secret-0123456789abcdef"
  });
  const server = await new Promise<import("http").Server>(resolve => {
    const s = staticBundle.app.listen(0, () => resolve(s));
  });

  try {
    const addr = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}`;
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "hardening-runtime-password" })
    });
    assert.equal(loginRes.status, 200);
    const { token } = (await loginRes.json()) as { token: string };

    const missingApi = await fetch(`${baseUrl}/api/non-existent-express5-probe`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(missingApi.status, 404);
    const missingBody = (await missingApi.json()) as { error?: string };
    assert.equal(missingBody.error, "API-endpoint hittades inte.");
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    await sqlDb.close();
  }

  // 2. Verify dotenv@18 quiet: true suppresses stdout injection banner (required for MCP stdio)
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "free-apm-dotenv-"));
  const envFile = path.join(tmpDir, ".env");
  await fs.writeFile(envFile, "FREE_APM_DOTENV_QUIET_TEST=ok_value\n", "utf8");
  const prevVal = process.env.FREE_APM_DOTENV_QUIET_TEST;
  delete process.env.FREE_APM_DOTENV_QUIET_TEST;

  let capturedStdout = "";
  const originalWrite = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((chunk: unknown) => {
    capturedStdout += typeof chunk === "string" ? chunk : Buffer.from(chunk as Uint8Array).toString("utf8");
    return true;
  }) as typeof process.stdout.write;

  try {
    dotenv.config({ path: envFile, quiet: true });
    assert.equal(process.env.FREE_APM_DOTENV_QUIET_TEST, "ok_value");
    assert.equal(capturedStdout, "", `Expected empty stdout in quiet mode, got: ${capturedStdout}`);
  } finally {
    process.stdout.write = originalWrite;
    if (prevVal === undefined) {
      delete process.env.FREE_APM_DOTENV_QUIET_TEST;
    } else {
      process.env.FREE_APM_DOTENV_QUIET_TEST = prevVal;
    }
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
