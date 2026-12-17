import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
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

test("backend index.ts, app.ts and server.ts enforce /livez + /readyz probes, SIGTERM shutdown, and zero legacy drivers or hardcoded passwords", () => {
  const entrypointSrc = [
    fs.readFileSync(path.resolve(__dirname, "../../src/index.ts"), "utf8"),
    fs.readFileSync(path.resolve(__dirname, "../../src/app.ts"), "utf8"),
    fs.readFileSync(path.resolve(__dirname, "../../src/server.ts"), "utf8")
  ].join("\n");
  assert.equal(entrypointSrc.includes("labb-ea-"), false);
  assert.equal(entrypointSrc.includes("neo4j-driver"), false);
  assert.equal(entrypointSrc.includes("@google-cloud/firestore"), false);
  assert.ok(entrypointSrc.includes('app.get("/livez"'));
  assert.ok(entrypointSrc.includes('app.get("/readyz"'));
  assert.ok(entrypointSrc.includes("checkDatabaseReadiness"));
  assert.ok(entrypointSrc.includes('process.on("SIGTERM"'));
  assert.ok(entrypointSrc.includes('app.disable("x-powered-by")'));
});

test("Dockerfile, Terraform and CI/CD pipeline adhere to non-root, immutable-tag and secret-free best practices (#140)", () => {
  const repoRoot = path.resolve(__dirname, "../../..");

  const dockerfile = fs.readFileSync(path.join(repoRoot, "Dockerfile"), "utf8");
  assert.ok(dockerfile.includes("USER node"), "Production container must run as non-root USER node");
  assert.ok(dockerfile.includes("npm ci --omit=dev"), "Production runner must use deterministic npm ci --omit=dev");
  assert.ok(dockerfile.includes("HEALTHCHECK"), "Dockerfile must define a HEALTHCHECK");
  assert.ok(dockerfile.includes("/livez"), "Dockerfile HEALTHCHECK must probe /livez");
  assert.equal(fs.existsSync(path.join(repoRoot, "backend/Dockerfile")), false, "Obsolete backend/Dockerfile must be removed");

  const dockerignore = fs.readFileSync(path.join(repoRoot, ".dockerignore"), "utf8");
  assert.ok(dockerignore.includes("**/.env"), ".dockerignore must exclude .env files from build context");

  const mainTf = fs.readFileSync(path.join(repoRoot, "terraform/main.tf"), "utf8");
  assert.equal(mainTf.includes("labb-ea-"), false, "terraform/main.tf must contain zero plaintext passwords");
  assert.ok(mainTf.includes("autoscaling.knative.dev/maxScale"), "Cloud Run must set maxScale cost protection");
  assert.ok(mainTf.includes("startup_probe"), "Cloud Run must configure startup_probe");
  assert.ok(mainTf.includes('path = "/readyz"'), "Cloud Run startup_probe must probe /readyz");
  assert.ok(mainTf.includes("liveness_probe"), "Cloud Run must configure liveness_probe");
  assert.ok(mainTf.includes('path = "/livez"'), "Cloud Run liveness_probe must probe /livez");
  assert.equal(mainTf.includes("google_firestore_database"), false, "Terraform must no longer declare Firestore database");
  assert.ok(mainTf.includes('name  = "SESSION_SECRET"'), "Cloud Run must inject SESSION_SECRET");

  const deployYml = fs.readFileSync(path.join(repoRoot, ".github/workflows/deploy.yml"), "utf8");
  assert.match(deployYml, /npm(?:\s+--prefix\s+\S+)?\s+ci\b/, "CI must use deterministic npm ci");
  assert.ok(deployYml.includes("${{ github.sha }}"), "CI must tag and deploy immutable commit SHA images");
  assert.ok(deployYml.includes("terraform validate"), "CI must validate Terraform schema on pull requests");

  const backendLock = fs.readFileSync(path.join(repoRoot, "backend/package-lock.json"), "utf8");
  const frontendLock = fs.readFileSync(path.join(repoRoot, "frontend/package-lock.json"), "utf8");
  assert.equal(backendLock.includes("CloudStorage"), false, "backend/package-lock.json must be OS/symlink-portable");
  assert.equal(frontendLock.includes("CloudStorage"), false, "frontend/package-lock.json must be OS/symlink-portable");
});

test("DevSecOps workflows enforce SHA-pinned actions, CodeQL, Trivy, Gitleaks, Zizmor, and zero vulnerable deps (#145, #146)", () => {
  const repoRoot = path.resolve(__dirname, "../../..");

  const backendPkg = JSON.parse(fs.readFileSync(path.join(repoRoot, "backend/package.json"), "utf8"));
  const frontendPkg = JSON.parse(fs.readFileSync(path.join(repoRoot, "frontend/package.json"), "utf8"));
  assert.equal(Boolean(frontendPkg.dependencies?.xlsx), false, "xlsx must remain removed (#145)");
  assert.equal(Boolean(backendPkg.devDependencies?.["ts-node-dev"]), false, "ts-node-dev must remain replaced by tsx (#145)");
  assert.equal(Boolean(backendPkg.dependencies?.["neo4j-driver"]), false, "neo4j-driver must remain removed (#176)");
  assert.equal(Boolean(backendPkg.dependencies?.["@google-cloud/firestore"]), false, "@google-cloud/firestore must remain removed (#176)");

  const deployYml = fs.readFileSync(path.join(repoRoot, ".github/workflows/deploy.yml"), "utf8");
  const codeqlYml = fs.readFileSync(path.join(repoRoot, ".github/workflows/codeql.yml"), "utf8");

  for (const [label, src] of [
    ["deploy.yml", deployYml],
    ["codeql.yml", codeqlYml]
  ]) {
    assert.ok(src.includes("permissions: {}"), `${label} must set top-level permissions: {}`);
    const usesMatches = [...src.matchAll(/uses:\s*([^\s#]+)/g)].map(m => m[1]);
    assert.ok(usesMatches.length > 0, `${label} must contain GitHub Actions uses references`);
    for (const ref of usesMatches) {
      assert.match(ref, /@[0-9a-f]{40}$/, `${label} action '${ref}' must be pinned to a 40-char commit SHA`);
    }
    for (const stepChunk of src.split(/\n\s*-\s+name:/).slice(1)) {
      const runIdx = stepChunk.search(/\n\s+run:\s*/);
      if (runIdx !== -1) {
        const runSection = stepChunk.slice(runIdx);
        assert.equal(
          runSection.includes("${{ secrets."),
          false,
          `${label} must pass secrets via env:, not inline in run:`
        );
      }
    }
  }

  for (const requiredToken of ["security-gate", "trivy-action", "hadolint-action", "zizmor-action", "gitleaks", "dependency-review-action"]) {
    assert.ok(deployYml.includes(requiredToken), `deploy.yml must include '${requiredToken}'`);
  }

  const dependabotYml = fs.readFileSync(path.join(repoRoot, ".github/dependabot.yml"), "utf8");
  for (const eco of ["npm", "docker", "terraform", "github-actions"]) {
    assert.ok(dependabotYml.includes(`package-ecosystem: "${eco}"`), `dependabot.yml must monitor '${eco}'`);
  }
});
