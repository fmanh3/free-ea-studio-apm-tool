import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { PGlite } from "@electric-sql/pglite";
import { createAppBundle } from "../app";
import {
  BrokerVerificationError,
  DEFAULT_BROKER_ISSUER,
  generateBrokerKeyPair,
  signBrokerAssertion,
  verifyBrokerAssertion
} from "../adapters/brokerTicketVerifier";
import { exportPortableSnapshot } from "../db/portableSnapshot";
import { createPgliteDatabase } from "../db/database";
import { runPendingMigrations } from "../db/migrator";
import { syncSystemIamDefaultsInDb, updateIamAccessPolicyInDb } from "../services/iamEngine";

describe("Del 1 (#280): Ed25519 SSO Broker Verification & Replay Guard (ADR 0024)", () => {
  it("verifies Ed25519 assertions across PEM and base64 DER formats and rejects wrong audience, expiry, lifetime, and jti", () => {
    const keys = generateBrokerKeyPair();
    const otherKeys = generateBrokerKeyPair();
    const nowSec = Math.floor(Date.now() / 1000);

    const tokenFromPem = signBrokerAssertion(
      {
        iss: DEFAULT_BROKER_ISSUER,
        aud: "ephem-alpha",
        jti: "nonce_0123456789abcdef",
        sub: "user-123",
        email: "architect@example.org",
        name: "Anna Arkitekt",
        iat: nowSec,
        exp: nowSec + 60
      },
      keys.privateKeyPem
    );

    const verifiedPem = verifyBrokerAssertion(tokenFromPem, {
      publicKey: keys.publicKeySpkiB64,
      expectedAudience: "ephem-alpha",
      nowMs: () => nowSec * 1000
    });
    assert.equal(verifiedPem.email, "architect@example.org");
    assert.equal(verifiedPem.audience, "ephem-alpha");
    assert.equal(verifiedPem.jti, "nonce_0123456789abcdef");

    const tokenFromB64 = signBrokerAssertion(
      {
        aud: "cust-nord",
        jti: "nonce_fedcba9876543210",
        sub: "user-456",
        email: "cust.user@example.org",
        iat: nowSec,
        exp: nowSec + 45
      },
      keys.privateKeyPkcs8B64
    );

    const verifiedB64 = verifyBrokerAssertion(tokenFromB64, {
      publicKey: keys.publicKeyPem,
      expectedAudience: "cust-nord",
      nowMs: () => nowSec * 1000
    });
    assert.equal(verifiedB64.email, "cust.user@example.org");
    assert.equal(verifiedB64.issuer, DEFAULT_BROKER_ISSUER);

    assert.throws(
      () =>
        verifyBrokerAssertion(tokenFromB64, {
          publicKey: otherKeys.publicKeyPem,
          expectedAudience: "cust-nord",
          nowMs: () => nowSec * 1000
        }),
      BrokerVerificationError
    );

    assert.throws(
      () =>
        verifyBrokerAssertion(tokenFromB64, {
          publicKey: keys.publicKeyPem,
          expectedAudience: "ephem-other",
          nowMs: () => nowSec * 1000
        }),
      BrokerVerificationError
    );

    assert.throws(
      () =>
        verifyBrokerAssertion(tokenFromB64, {
          publicKey: keys.publicKeyPem,
          expectedAudience: "cust-nord",
          nowMs: () => (nowSec + 120) * 1000
        }),
      BrokerVerificationError
    );

    const longLived = signBrokerAssertion(
      {
        aud: "cust-nord",
        jti: "nonce_toolong_lifetime01",
        sub: "user-789",
        email: "cust.user@example.org",
        iat: nowSec,
        exp: nowSec + 600
      },
      keys.privateKeyPem
    );
    assert.throws(
      () =>
        verifyBrokerAssertion(longLived, {
          publicKey: keys.publicKeyPem,
          expectedAudience: "cust-nord",
          nowMs: () => nowSec * 1000
        }),
      BrokerVerificationError
    );

    const shortJti = signBrokerAssertion(
      {
        aud: "cust-nord",
        jti: "short",
        sub: "user-000",
        email: "cust.user@example.org",
        iat: nowSec,
        exp: nowSec + 30
      },
      keys.privateKeyPem
    );
    assert.throws(
      () =>
        verifyBrokerAssertion(shortJti, {
          publicKey: keys.publicKeyPem,
          expectedAudience: "cust-nord",
          nowMs: () => nowSec * 1000
        }),
      BrokerVerificationError
    );
  });

  it("handles POST /api/auth/broker-exchange with atomic nonce replay guard, cross-instance audience check, domain filter, and /api/config visibility", async () => {
    const keys = generateBrokerKeyPair();
    const sqlDb = createPgliteDatabase(new PGlite());
    await runPendingMigrations(sqlDb);
    await syncSystemIamDefaultsInDb(sqlDb);
    await updateIamAccessPolicyInDb(sqlDb, {
      accessMode: "domain_open",
      defaultGroupId: "sys-grp-readers",
      actorEmail: "system@example.org"
    });

    const sessionSecret = "broker-http-test-secret-0123456789abcdef";
    const prodBundle = createAppBundle({
      sqlDb,
      requireDatabase: true,
      nodeEnv: "production",
      appEnv: "production",
      instanceId: "cust-nord",
      releaseSha: "abcdef1234567890",
      sharedPassword: null,
      sessionSecret,
      allowedDomains: ["example.org"],
      authBrokerUrl: "https://control.example.org/",
      authBrokerPublicKey: keys.publicKeySpkiB64
    });

    const server = await new Promise<import("http").Server>(resolve => {
      const s = prodBundle.app.listen(0, () => resolve(s));
    });

    try {
      const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

      // 1. /api/config exposes passwordLoginEnabled=false and normalized authBrokerUrl
      const cfgRes = await fetch(`${baseUrl}/api/config`);
      assert.equal(cfgRes.status, 200);
      const cfg = (await cfgRes.json()) as {
        passwordLoginEnabled?: boolean;
        authBrokerUrl?: string | null;
        instanceId?: string;
      };
      assert.equal(cfg.passwordLoginEnabled, false);
      assert.equal(cfg.authBrokerUrl, "https://control.example.org");
      assert.equal(cfg.instanceId, "cust-nord");

      // 2. Valid broker ticket mints PostgreSQL session and authorizes API & WS ticket requests
      const nowSec = Math.floor(Date.now() / 1000);
      const validTicket = signBrokerAssertion(
        {
          aud: "cust-nord",
          jti: "jti_valid_ticket_0123456789",
          sub: "google-sub-1",
          email: "architect@example.org",
          name: "Broker Arkitekt",
          iat: nowSec,
          exp: nowSec + 60
        },
        keys.privateKeyPkcs8B64
      );

      const exchRes = await fetch(`${baseUrl}/api/auth/broker-exchange`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticket: validTicket })
      });
      assert.equal(exchRes.status, 200);
      const exchBody = (await exchRes.json()) as {
        success: boolean;
        token: string;
        user: { email: string; name: string; authMethod: string };
      };
      assert.equal(exchBody.success, true);
      assert.ok(exchBody.token);
      assert.equal(exchBody.user.email, "architect@example.org");
      assert.equal(exchBody.user.authMethod, "oidc");

      const nodesRes = await fetch(`${baseUrl}/api/graph/nodes`, {
        headers: { Authorization: `Bearer ${exchBody.token}` }
      });
      assert.equal(nodesRes.status, 200);

      // 3. Replaying the exact same ticket must fail with 401
      const replayRes = await fetch(`${baseUrl}/api/auth/broker-exchange`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticket: validTicket })
      });
      assert.equal(replayRes.status, 401);

      // 4. Ticket minted for another instanceId must fail with 401
      const wrongAudTicket = signBrokerAssertion(
        {
          aud: "ephem-other",
          jti: "jti_wrong_aud_0123456789abc",
          sub: "google-sub-1",
          email: "architect@example.org",
          iat: nowSec,
          exp: nowSec + 60
        },
        keys.privateKeyPem
      );
      const wrongAudRes = await fetch(`${baseUrl}/api/auth/broker-exchange`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticket: wrongAudTicket })
      });
      assert.equal(wrongAudRes.status, 401);

      // 5. Disallowed email domain must fail with 403 and create no session
      const disallowedTicket = signBrokerAssertion(
        {
          aud: "cust-nord",
          jti: "jti_disallowed_domain_012345",
          sub: "google-sub-2",
          email: "outsider@other.org",
          iat: nowSec,
          exp: nowSec + 60
        },
        keys.privateKeyPem
      );
      const disallowedRes = await fetch(`${baseUrl}/api/auth/broker-exchange`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticket: disallowedTicket })
      });
      assert.equal(disallowedRes.status, 403);

      // 6. Portable snapshot export must exclude broker_ticket_nonces
      const snapshot = await exportPortableSnapshot(sqlDb, { sourceInstanceId: "cust-nord" });
      assert.equal(Object.hasOwn(snapshot.tables, "broker_ticket_nonces"), false);
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()));
      await prodBundle.closeResources();
      await sqlDb.close();
    }
  });

  it("reports passwordLoginEnabled=true and authBrokerUrl=null when sharedPassword is set without broker", async () => {
    const sqlDb = createPgliteDatabase(new PGlite());
    await runPendingMigrations(sqlDb);
    await syncSystemIamDefaultsInDb(sqlDb);
    await updateIamAccessPolicyInDb(sqlDb, {
      accessMode: "domain_open",
      defaultGroupId: "sys-grp-readers",
      actorEmail: "system@example.org"
    });
    const bundle = createAppBundle({
      sqlDb,
      requireDatabase: true,
      nodeEnv: "production",
      appEnv: "staging",
      instanceId: "ephem-smoke",
      sharedPassword: "temp-ephem-password",
      sessionSecret: "ephem-secret-0123456789abcdef0123"
    });
    const server = await new Promise<import("http").Server>(resolve => {
      const s = bundle.app.listen(0, () => resolve(s));
    });
    try {
      const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const cfgRes = await fetch(`${baseUrl}/api/config`);
      assert.equal(cfgRes.status, 200);
      const cfg = (await cfgRes.json()) as {
        passwordLoginEnabled?: boolean;
        authBrokerUrl?: string | null;
      };
      assert.equal(cfg.passwordLoginEnabled, true);
      assert.equal(cfg.authBrokerUrl, null);
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()));
      await bundle.closeResources();
      await sqlDb.close();
    }
  });
});
