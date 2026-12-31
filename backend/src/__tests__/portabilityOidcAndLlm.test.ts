import { describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";
import http from "http";
import type { AddressInfo } from "net";
import { PGlite } from "@electric-sql/pglite";
import { createAppBundle } from "../app";
import { createLlmProvider } from "../adapters/llmProvider";
import { createOidcJwksVerifier } from "../adapters/oidcJwksVerifier";
import { createPgliteDatabase } from "../db/database";
import { runPendingMigrations } from "../db/migrator";
import { syncSystemIamDefaultsInDb, updateIamAccessPolicyInDb } from "../services/iamEngine";

function signJwt(
  header: Record<string, unknown>,
  payload: Record<string, unknown>,
  privateKey: crypto.KeyObject | null,
  alg: "RS256" | "ES256" | "none"
): string {
  const encodedHeader = Buffer.from(JSON.stringify(header), "utf8").toString("base64url");
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  if (alg === "none" || !privateKey) {
    return `${signingInput}.`;
  }
  if (alg === "RS256") {
    const sig = crypto.sign("RSA-SHA256", Buffer.from(signingInput, "utf8"), privateKey);
    return `${signingInput}.${sig.toString("base64url")}`;
  }
  const sig = crypto.sign(
    "sha256",
    Buffer.from(signingInput, "utf8"),
    { key: privateKey, dsaEncoding: "ieee-p1363" }
  );
  return `${signingInput}.${sig.toString("base64url")}`;
}

describe("Epic 5 (#179): Portable OIDC JWKS Verification & LlmProvider Adapter (ADR 0012)", () => {
  it("verifies RS256 & ES256 ID tokens via JWKS discovery, handles key rotation, enforces claims/domain guards, and supports all 3 LlmProvider modes", async () => {
    const rsaKeys = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
    const ecKeys = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });

    const rsaJwk = {
      ...(rsaKeys.publicKey.export({ format: "jwk" }) as Record<string, unknown>),
      kid: "rsa-k1",
      use: "sig",
      alg: "RS256"
    };
    const ecJwk = {
      ...(ecKeys.publicKey.export({ format: "jwk" }) as Record<string, unknown>),
      kid: "ec-k1",
      use: "sig",
      alg: "ES256"
    };

    let includeRotatedEcKey = false;
    let jwksFetchCount = 0;
    let forceOpenAiError = false;
    let openAiCalls: Array<{ auth?: string; model?: string; messagesCount: number }> = [];

    const mockMockServer = http.createServer(async (req, res) => {
      const reqUrl = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);
      if (reqUrl.pathname === "/.well-known/openid-configuration" && req.method === "GET") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            issuer: `http://127.0.0.1:${(mockMockServer.address() as AddressInfo).port}`,
            jwks_uri: `http://127.0.0.1:${(mockMockServer.address() as AddressInfo).port}/jwks`
          })
        );
        return;
      }

      if (reqUrl.pathname === "/jwks" && req.method === "GET") {
        jwksFetchCount += 1;
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            keys: includeRotatedEcKey ? [rsaJwk, ecJwk] : [rsaJwk]
          })
        );
        return;
      }

      if (reqUrl.pathname === "/v1/chat/completions" && req.method === "POST") {
        const chunks: Buffer[] = [];
        for await (const chunk of req) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
          model?: string;
          messages?: Array<{ role: string; content: string }>;
        };
        openAiCalls.push({
          auth: req.headers.authorization,
          model: parsed.model,
          messagesCount: Array.isArray(parsed.messages) ? parsed.messages.length : 0
        });

        if (forceOpenAiError) {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Upstream unavailable" }));
          return;
        }

        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: "AURA-PORTABLE: Skjuvningen mellan frontends och kärna bör isoleras via API-kontrakt."
                }
              }
            ]
          })
        );
        return;
      }

      res.writeHead(404);
      res.end();
    });

    await new Promise<void>(resolve => mockMockServer.listen(0, "127.0.0.1", () => resolve()));
    const idpBaseUrl = `http://127.0.0.1:${(mockMockServer.address() as AddressInfo).port}`;

    const db = createPgliteDatabase(new PGlite());
    await runPendingMigrations(db);
    await syncSystemIamDefaultsInDb(db);
    await updateIamAccessPolicyInDb(db, {
      accessMode: "domain_open",
      defaultGroupId: "sys-grp-readers",
      actorEmail: "system@example.org"
    });

    const bundleDisabled = createAppBundle({
      nodeEnv: "test",
      sessionSecret: "0123456789abcdef0123456789abcdef",
      sharedPassword: null,
      allowedDomains: ["example.org"],
      oidcIssuer: idpBaseUrl,
      oidcAudience: "ea-studio-client-1",
      llmProviderMode: "disabled",
      sqlDb: db
    });

    const appServer = await new Promise<http.Server>(resolve => {
      const s = bundleDisabled.app.listen(0, "127.0.0.1", () => resolve(s));
    });
    const appBaseUrl = `http://127.0.0.1:${(appServer.address() as AddressInfo).port}`;

    try {
      // 1. Verify /api/config exposes OIDC & LLM provider metadata
      const cfgRes = await fetch(`${appBaseUrl}/api/config`);
      assert.equal(cfgRes.status, 200);
      const cfg = (await cfgRes.json()) as { oidcIssuer: string; oidcClientId: string; llmProvider: string };
      assert.equal(cfg.oidcIssuer, idpBaseUrl);
      assert.equal(cfg.oidcClientId, "ea-studio-client-1");
      assert.equal(cfg.llmProvider, "disabled");

      const nowSec = Math.floor(Date.now() / 1000);
      const baseClaims = {
        iss: idpBaseUrl,
        aud: "ea-studio-client-1",
        sub: "user-123",
        email: "arkitekt@example.org",
        email_verified: true,
        name: "Test Arkitekt",
        exp: nowSec + 300,
        nbf: nowSec - 10
      };

      // 2. Valid RS256 token via discovery -> JWKS on /api/auth/oidc
      const validRsaToken = signJwt({ alg: "RS256", typ: "JWT", kid: "rsa-k1" }, baseClaims, rsaKeys.privateKey, "RS256");
      const okRes = await fetch(`${appBaseUrl}/api/auth/oidc`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken: validRsaToken })
      });
      assert.equal(okRes.status, 200);
      const okBody = (await okRes.json()) as { success: boolean; token: string; user: { authMethod: string; email: string } };
      assert.equal(okBody.success, true);
      assert.equal(okBody.user.authMethod, "oidc");
      assert.equal(okBody.user.email, "arkitekt@example.org");
      assert.equal(jwksFetchCount, 1);

      const graphRes = await fetch(`${appBaseUrl}/api/capabilities/coverage`, {
        headers: { Authorization: `Bearer ${okBody.token}` }
      });
      assert.equal(graphRes.status, 200);

      // 3. Reject tampered payload
      const parts = validRsaToken.split(".");
      const tamperedPayload = Buffer.from(JSON.stringify({ ...baseClaims, email: "admin@example.org" }), "utf8").toString("base64url");
      const tamperedRes = await fetch(`${appBaseUrl}/api/auth/oidc`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken: `${parts[0]}.${tamperedPayload}.${parts[2]}` })
      });
      assert.equal(tamperedRes.status, 401);

      // 4. Reject wrong aud, wrong iss, expired, alg=none, email_verified=false
      const invalidCases: Array<{ label: string; token: string }> = [
        {
          label: "wrong audience",
          token: signJwt({ alg: "RS256", kid: "rsa-k1" }, { ...baseClaims, aud: "wrong-client" }, rsaKeys.privateKey, "RS256")
        },
        {
          label: "wrong issuer",
          token: signJwt({ alg: "RS256", kid: "rsa-k1" }, { ...baseClaims, iss: "https://evil-idp.example" }, rsaKeys.privateKey, "RS256")
        },
        {
          label: "expired token",
          token: signJwt({ alg: "RS256", kid: "rsa-k1" }, { ...baseClaims, exp: nowSec - 120 }, rsaKeys.privateKey, "RS256")
        },
        {
          label: "alg=none downgrade",
          token: signJwt({ alg: "none" }, baseClaims, null, "none")
        },
        {
          label: "email_verified=false",
          token: signJwt({ alg: "RS256", kid: "rsa-k1" }, { ...baseClaims, email_verified: false }, rsaKeys.privateKey, "RS256")
        }
      ];

      for (const tc of invalidCases) {
        const res = await fetch(`${appBaseUrl}/api/auth/oidc`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ idToken: tc.token })
        });
        assert.equal(res.status, 401, `Expected 401 for ${tc.label}, got ${res.status}`);
      }

      // 5. Disallowed email domain -> 403
      const blockedDomainToken = signJwt(
        { alg: "RS256", kid: "rsa-k1" },
        { ...baseClaims, email: "outsider@unauthorized.example" },
        rsaKeys.privateKey,
        "RS256"
      );
      const blockedRes = await fetch(`${appBaseUrl}/api/auth/oidc`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken: blockedDomainToken })
      });
      assert.equal(blockedRes.status, 403);

      // 6. Key rotation on same verifier (kid miss refreshes JWKS) & ES256 IEEE-P1363 via /api/auth/google alias
      const rotationVerifier = createOidcJwksVerifier({
        issuer: idpBaseUrl,
        audience: "ea-studio-client-1",
        refreshCooldownMs: 0
      });
      const initialFetchCount = jwksFetchCount;
      const firstClaims = await rotationVerifier.verifyIdToken(validRsaToken);
      assert.equal(firstClaims.email, "arkitekt@example.org");
      assert.equal(jwksFetchCount, initialFetchCount + 1);

      includeRotatedEcKey = true;
      const rotatedToken = signJwt(
        { alg: "ES256", typ: "JWT", kid: "ec-k1" },
        { ...baseClaims, email: "ec.user@example.org" },
        ecKeys.privateKey,
        "ES256"
      );
      const rotatedClaims = await rotationVerifier.verifyIdToken(rotatedToken);
      assert.equal(rotatedClaims.email, "ec.user@example.org");
      assert.equal(jwksFetchCount, initialFetchCount + 2);

      const bundleRotated = createAppBundle({
        nodeEnv: "test",
        sessionSecret: "0123456789abcdef0123456789abcdef",
        sharedPassword: null,
        allowedDomains: ["example.org"],
        oidcIssuer: idpBaseUrl,
        oidcAudience: "ea-studio-client-1",
        llmProviderMode: "openai-compatible",
        openAiBaseUrl: `${idpBaseUrl}/v1`,
        openAiApiKey: "test-openai-key",
        openAiModel: "gpt-test-model",
        sqlDb: db
      });
      const rotatedServer = await new Promise<http.Server>(resolve => {
        const s = bundleRotated.app.listen(0, "127.0.0.1", () => resolve(s));
      });
      const rotatedBaseUrl = `http://127.0.0.1:${(rotatedServer.address() as AddressInfo).port}`;

      try {
        const ecLoginRes = await fetch(`${rotatedBaseUrl}/api/auth/google`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id_token: rotatedToken })
        });
        assert.equal(ecLoginRes.status, 200);
        const ecBody = (await ecLoginRes.json()) as { token: string; user: { authMethod: string } };
        assert.equal(ecBody.user.authMethod, "oidc");

        // 7. LlmProvider mode="disabled" returns deterministic fallback with 0 HTTP calls
        const disabledChatRes = await fetch(`${appBaseUrl}/api/copilot/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${okBody.token}` },
          body: JSON.stringify({ message: "Hur hanterar vi skjuvning?" })
        });
        assert.equal(disabledChatRes.status, 200);
        const disabledChat = (await disabledChatRes.json()) as { response: string };
        assert.ok(disabledChat.response.includes("AURA:"));
        assert.equal(openAiCalls.length, 0);

        // 8. LlmProvider mode="openai-compatible" routes to OpenAI endpoint with Bearer key
        const openAiChatRes = await fetch(`${rotatedBaseUrl}/api/copilot/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${ecBody.token}` },
          body: JSON.stringify({ message: "Analysera skjuvning" })
        });
        assert.equal(openAiChatRes.status, 200);
        const openAiChat = (await openAiChatRes.json()) as { response: string };
        assert.equal(
          openAiChat.response,
          "AURA-PORTABLE: Skjuvningen mellan frontends och kärna bör isoleras via API-kontrakt."
        );
        assert.equal(openAiCalls.length, 1);
        assert.equal(openAiCalls[0].auth, "Bearer test-openai-key");
        assert.equal(openAiCalls[0].model, "gpt-test-model");
        assert.equal(openAiCalls[0].messagesCount, 2);

        // 9. OpenAI HTTP 500 falls back cleanly to local deterministic AURA simulation
        forceOpenAiError = true;
        const fallbackChatRes = await fetch(`${rotatedBaseUrl}/api/copilot/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${ecBody.token}` },
          body: JSON.stringify({ message: "Hur ser blast radius ut?" })
        });
        assert.equal(fallbackChatRes.status, 200);
        const fallbackChat = (await fallbackChatRes.json()) as { response: string };
        assert.ok(fallbackChat.response.includes("AURA:"));
      } finally {
        await new Promise<void>(resolve => rotatedServer.close(() => resolve()));
      }

      // 10. LlmProvider mode="vertex" invokes injected Vertex generator and falls back safely on error
      const vertexOk = createLlmProvider({
        mode: "vertex",
        googleCloudProject: "proj-test",
        vertexGenerateFn: async ({ modelName }) => `Gemini (${modelName}) svar`
      });
      assert.equal(vertexOk.mode, "vertex");
      assert.equal(
        await vertexOk.generateArchitectureReply({ systemInstructions: "sys", prompt: "fråga" }),
        "Gemini (gemini-2.5-flash) svar"
      );

      const vertexFail = createLlmProvider({
        mode: "vertex",
        googleCloudProject: "proj-test",
        vertexGenerateFn: async () => {
          throw new Error("Simulated quota error");
        }
      });
      assert.equal(
        await vertexFail.generateArchitectureReply({ systemInstructions: "sys", prompt: "fråga" }),
        null
      );
    } finally {
      await new Promise<void>(resolve => appServer.close(() => resolve()));
      await db.close();
      await new Promise<void>(resolve => mockMockServer.close(() => resolve()));
    }
  });
});
