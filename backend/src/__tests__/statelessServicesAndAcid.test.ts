import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "fs/promises";
import { existsSync } from "fs";
import path from "path";
import type { AddressInfo } from "node:net";
import { WebSocket } from "ws";
import { PGlite } from "@electric-sql/pglite";
import { createPgliteDatabase, createRepositories, runPendingMigrations, seedDatabase } from "../db";
import { startServer } from "../server";
import {
  decideFieldProposalTransactional,
  decideStructuralProposalTransactional,
  submitStructuralProposalsBatchInDb
} from "../services/proposalsEngine";

async function createSeededTestDb() {
  const sqlDb = createPgliteDatabase(new PGlite());
  await runPendingMigrations(sqlDb);
  await seedDatabase(sqlDb);
  return sqlDb;
}

describe("Epic 4 Del 1 (#174): Stateless Services, Session Revocation & ACID Transactions", () => {
  it("contains zero statePersistence imports and zero module-global mutable stores/caches/hooks across backend/src/services/*.ts", async () => {
    const servicesDir = path.resolve(__dirname, "../../src/services");
    const files = (await fs.readdir(servicesDir)).filter(f => f.endsWith(".ts"));

    assert.equal(existsSync(path.join(servicesDir, "statePersistence.ts")), false);
    assert.equal(existsSync(path.join(servicesDir, "neo4jEdgeMapper.ts")), false);
    assert.equal(existsSync(path.resolve(__dirname, "../../src/deploy_to_prod.ts")), false);

    assert.ok(files.length >= 10, "Expected refactored service modules in backend/src/services");

    const forbiddenStorePattern =
      /^(export\s+)?(let|const)\s+[A-Za-z0-9_]*(Store|Map|Cache|Hook|Db|Sessions|Counter)\b|^(export\s+)?let\s+/m;

    for (const file of files) {
      const src = await fs.readFile(path.join(servicesDir, file), "utf8");
      assert.equal(
        src.includes("statePersistence"),
        false,
        `${file} must not import statePersistence`
      );
      assert.equal(
        forbiddenStorePattern.test(src),
        false,
        `${file} must not declare module-level mutable stores, caches, hooks, or let variables`
      );
    }
  });

  it("persists sessions in PostgreSQL and rejects revoked tokens with 401 on HTTP & WebSocket after /api/auth/logout", async () => {
    const sqlDb = await createSeededTestDb();
    process.env.APP_SHARED_PASSWORD = "acid-test-password-2026";
    process.env.SESSION_SECRET = "acid-session-secret-0123456789abcdef";
    const started = await startServer({
      port: 0,
      sqlDb,
      requireDatabase: true,
      runMigrations: false
    });

    try {
      const addr = started.server.address() as AddressInfo;
      const baseUrl = `http://127.0.0.1:${addr.port}`;
      const wsBase = `ws://127.0.0.1:${addr.port}`;

      // 1. Login -> 200 + token
      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: "acid-test-password-2026" })
      });
      assert.equal(loginRes.status, 200);
      const { token } = (await loginRes.json()) as { token: string };
      assert.ok(token);

      // 2. Authenticated API call succeeds -> 200
      const graphOk = await fetch(`${baseUrl}/api/graph/nodes`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(graphOk.status, 200);

      // 3. Authenticated WS upgrade succeeds -> opens and closes cleanly
      await new Promise<void>((resolve, reject) => {
        const ws = new WebSocket(`${wsBase}/ws/board-1-page-1?token=${encodeURIComponent(token)}`);
        ws.on("open", () => {
          ws.once("close", () => resolve());
          ws.close();
        });
        ws.on("error", reject);
      });

      // 4. Logout -> 200
      const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(logoutRes.status, 200);

      // 5. Same token revoked -> 401 on HTTP
      const graphRevoked = await fetch(`${baseUrl}/api/graph/nodes`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(graphRevoked.status, 401);

      // 6. Same token revoked -> HTTP 401 rejection on WS upgrade
      const wsStatus = await new Promise<number>(resolve => {
        const ws = new WebSocket(`${wsBase}/ws/board-1-page-1?token=${encodeURIComponent(token)}`);
        ws.on("unexpected-response", (_req, res) => {
          resolve(res.statusCode ?? 0);
        });
        ws.on("open", () => {
          ws.close();
          resolve(101);
        });
        ws.on("error", () => {
          // Handled via unexpected-response above when status != 101
        });
      });
      assert.equal(wsStatus, 401);
    } finally {
      delete process.env.APP_SHARED_PASSWORD;
      delete process.env.SESSION_SECRET;
      await started.shutdown("TEST");
    }
  });

  it("rolls back the entire transaction when a failure occurs after writes (field & structural ACID verification)", async () => {
    const sqlDb = await createSeededTestDb();
    try {
      const repos = createRepositories(sqlDb);

      // A. Field proposal ACID rollback & commit
      const beforeNode = (await repos.graph.getNodeById("app-0"))!.node;
      const beforeSlo = beforeNode.targetAvailabilitySlo;
      const initialAuditCount = (await repos.governance.listAuditEvents()).length;

      await assert.rejects(
        () =>
          decideFieldProposalTransactional(sqlDb, {
            proposalId: "prop-1",
            decision: "accepted",
            reviewerName: "Alex Exempel",
            reviewerEmail: "alex.ciso@example.org",
            authMethod: "oidc",
            comment: "Rollback verification",
            beforeCommitHook: () => {
              throw new Error("Simulated late DB failure before COMMIT");
            }
          }),
        /Simulated late DB failure/
      );

      // Verify full ROLLBACK: proposal still pending, node unchanged, audit_events count unchanged
      const afterRollbackProp = await repos.governance.getProposalById("prop-1");
      assert.equal(afterRollbackProp?.record.status, "pending");
      const afterRollbackNode = (await repos.graph.getNodeById("app-0"))!.node;
      assert.equal(afterRollbackNode.targetAvailabilitySlo, beforeSlo);
      const afterRollbackAuditCount = (await repos.governance.listAuditEvents()).length;
      assert.equal(afterRollbackAuditCount, initialAuditCount);

      // Now commit cleanly
      const committedField = await decideFieldProposalTransactional(sqlDb, {
        proposalId: "prop-1",
        decision: "accepted",
        reviewerName: "Alex Exempel",
        reviewerEmail: "alex.ciso@example.org",
        authMethod: "oidc",
        comment: "Approved cleanly"
      });
      assert.equal(committedField.status, "accepted");
      const committedNode = (await repos.graph.getNodeById("app-0"))!.node;
      assert.equal(committedNode.targetAvailabilitySlo, "99.99%");
      const committedSeal = await repos.governance.getQualitySeal("app-0");
      assert.equal(committedSeal?.status, "Bekräftad");
      assert.equal((await repos.governance.listAuditEvents()).length, initialAuditCount + 1);

      // B. Structural proposal ACID rollback & commit
      const batch = await submitStructuralProposalsBatchInDb(sqlDb, {
        batchTitle: "ACID Rollback Structural Test",
        dryRun: false,
        items: [
          {
            proposalKind: "NyRelation",
            rationale: "Skapa ny edge i ACID-transaktion",
            edgePayload: { id: "edge-acid-test", sourceId: "app-0", targetId: "app-1", type: "INTEGRATES" }
          }
        ]
      });
      const structPropId = batch.proposals[0].id;
      const preStructAuditCount = (await repos.governance.listAuditEvents()).length;

      await assert.rejects(
        () =>
          decideStructuralProposalTransactional(sqlDb, {
            proposalId: structPropId,
            decision: "accepted",
            reviewerName: "Kim Exempel",
            reviewerEmail: "kim@example.org",
            beforeCommitHook: () => {
              throw new Error("Simulated structural failure before COMMIT");
            }
          }),
        /Simulated structural failure/
      );

      assert.equal((await repos.governance.getProposalById(structPropId))?.record.status, "pending");
      assert.equal(await repos.graph.getEdgeById("edge-acid-test"), null);
      assert.equal((await repos.governance.listAuditEvents()).length, preStructAuditCount);

      const committedStruct = await decideStructuralProposalTransactional(sqlDb, {
        proposalId: structPropId,
        decision: "accepted",
        reviewerName: "Kim Exempel",
        reviewerEmail: "kim@example.org"
      });
      assert.equal(committedStruct.status, "accepted");
      assert.ok(await repos.graph.getEdgeById("edge-acid-test"));
      assert.equal((await repos.governance.listAuditEvents()).length, preStructAuditCount + 1);
    } finally {
      await sqlDb.close();
    }
  });
});
