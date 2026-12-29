import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { WebSocket } from "ws";
import { PGlite } from "@electric-sql/pglite";
import { createAppBundle } from "../app";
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
  it("isolates two concurrent createAppBundle instances backed by separate PostgreSQL databases with zero shared in-memory state (#174, #177)", async () => {
    const dbA = await createSeededTestDb();
    const dbB = await createSeededTestDb();
    const bundleA = createAppBundle({
      sqlDb: dbA,
      requireDatabase: true,
      sharedPassword: "iso-password-a",
      sessionSecret: "iso-secret-a-0123456789abcdef0123456789"
    });
    const bundleB = createAppBundle({
      sqlDb: dbB,
      requireDatabase: true,
      sharedPassword: "iso-password-b",
      sessionSecret: "iso-secret-b-0123456789abcdef0123456789"
    });

    const serverA = await new Promise<import("http").Server>(resolve => {
      const s = bundleA.app.listen(0, () => resolve(s));
    });
    const serverB = await new Promise<import("http").Server>(resolve => {
      const s = bundleB.app.listen(0, () => resolve(s));
    });

    try {
      const urlA = `http://127.0.0.1:${(serverA.address() as AddressInfo).port}`;
      const urlB = `http://127.0.0.1:${(serverB.address() as AddressInfo).port}`;

      const loginA = await fetch(`${urlA}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: "iso-password-a" })
      });
      const tokenA = ((await loginA.json()) as { token: string }).token;

      const loginB = await fetch(`${urlB}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: "iso-password-b" })
      });
      const tokenB = ((await loginB.json()) as { token: string }).token;

      // Mutate Server A across graph, proposals, initiatives and boards
      await fetch(`${urlA}/api/graph/nodes`, {
        method: "POST",
        headers: { Authorization: `Bearer ${tokenA}`, "Content-Type": "application/json" },
        body: JSON.stringify({ id: "app-only-a", type: "Applikation", name: "Instance A App", description: "Isolated" })
      });
      await fetch(`${urlA}/api/proposals`, {
        method: "POST",
        headers: { Authorization: `Bearer ${tokenA}`, "Content-Type": "application/json" },
        body: JSON.stringify({ objectId: "app-0", fieldName: "description", proposedValue: "Only in A" })
      });
      await fetch(`${urlA}/api/initiatives`, {
        method: "POST",
        headers: { Authorization: `Bearer ${tokenA}`, "Content-Type": "application/json" },
        body: JSON.stringify({ id: "init-only-a", name: "Initiative Only A" })
      });
      await fetch(`${urlA}/api/boards`, {
        method: "POST",
        headers: { Authorization: `Bearer ${tokenA}`, "Content-Type": "application/json" },
        body: JSON.stringify({ id: "board-only-a", name: "Board Only A", pages: [] })
      });

      const [nodesBRes, propsBRes, initsBRes, boardsBRes] = await Promise.all([
        fetch(`${urlB}/api/graph/nodes`, { headers: { Authorization: `Bearer ${tokenB}` } }),
        fetch(`${urlB}/api/proposals`, { headers: { Authorization: `Bearer ${tokenB}` } }),
        fetch(`${urlB}/api/initiatives`, { headers: { Authorization: `Bearer ${tokenB}` } }),
        fetch(`${urlB}/api/boards`, { headers: { Authorization: `Bearer ${tokenB}` } })
      ]);

      const nodesB = (await nodesBRes.json()) as Array<{ id: string }>;
      const propsB = (await propsBRes.json()) as Array<{ proposedValue?: string }>;
      const initsB = (await initsBRes.json()) as Array<{ id: string }>;
      const boardsB = (await boardsBRes.json()) as Array<{ id: string }>;

      assert.equal(nodesB.some(n => n.id === "app-only-a"), false);
      assert.equal(propsB.some(p => p.proposedValue === "Only in A"), false);
      assert.equal(initsB.some(i => i.id === "init-only-a"), false);
      assert.equal(boardsB.some(b => b.id === "board-only-a"), false);
    } finally {
      await new Promise<void>(resolve => serverA.close(() => resolve()));
      await new Promise<void>(resolve => serverB.close(() => resolve()));
      await bundleA.closeResources();
      await bundleB.closeResources();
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

      // 3. Authenticated single-use WS ticket upgrade succeeds -> opens and closes cleanly
      const wsTicketRes = await fetch(`${baseUrl}/api/auth/ws-ticket`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(wsTicketRes.status, 200);
      const { ticket: wsTicket1 } = (await wsTicketRes.json()) as { ticket: string };

      await new Promise<void>((resolve, reject) => {
        const ws = new WebSocket(`${wsBase}/ws/board-1-page-1?ticket=${encodeURIComponent(wsTicket1)}`);
        ws.on("open", () => {
          ws.once("close", () => resolve());
          ws.close();
        });
        ws.on("error", reject);
      });

      // Prepare second ticket BEFORE logout to prove logout also revokes outstanding WS tickets
      const wsTicketRes2 = await fetch(`${baseUrl}/api/auth/ws-ticket`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(wsTicketRes2.status, 200);
      const { ticket: wsTicket2 } = (await wsTicketRes2.json()) as { ticket: string };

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

      // 6. Revoked token / ticket after logout -> deterministic WS close 4401
      const wsCloseCode = await new Promise<number>(resolve => {
        const ws = new WebSocket(`${wsBase}/ws/board-1-page-1?ticket=${encodeURIComponent(wsTicket2)}`);
        ws.on("close", (code: number) => {
          resolve(code);
        });
        ws.on("unexpected-response", (_req, res) => {
          resolve(-(res.statusCode ?? 0));
        });
        ws.on("error", () => {
          // Handled via close / unexpected-response
        });
      });
      assert.equal(wsCloseCode, 4401);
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
      if (beforeNode.type !== "Applikation") assert.fail("Expected Applikation node");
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
      if (afterRollbackNode.type !== "Applikation") assert.fail("Expected Applikation node");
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
      if (committedNode.type !== "Applikation") assert.fail("Expected Applikation node");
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
