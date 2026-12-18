import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { PGlite } from "@electric-sql/pglite";
import WebSocket from "ws";
import { startServer } from "../server";
import { createPgliteDatabase, runPendingMigrations, seedDatabase } from "../db";

async function expectWsCloseCode(wsUrl: string): Promise<number> {
  return await new Promise<number>((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let settled = false;
    ws.on("unexpected-response", (_req, res) => {
      if (settled) return;
      settled = true;
      resolve(-(res.statusCode ?? 0));
    });
    ws.on("close", (code: number) => {
      if (settled) return;
      settled = true;
      resolve(code);
    });
    ws.on("open", () => {
      // Wait briefly to see whether server immediately closes with 4401/4503
      setTimeout(() => {
        if (!settled) {
          settled = true;
          ws.close();
          reject(new Error("Expected server to close WebSocket, but it stayed open"));
        }
      }, 400);
    });
    ws.on("error", () => {
      // close or unexpected-response resolves deterministically
    });
  });
}

describe("WebSocket engångsbiljetter och stängningskod 4401 (#240, #242)", () => {
  it("issues short-lived single-use WS tickets, rejects replay/raw token/revoked sessions with WS close 4401", async () => {
    process.env.APP_SHARED_PASSWORD = "ws-ticket-test-password-2026";
    process.env.SESSION_SECRET = "ws-ticket-test-secret-0123456789abcdef";
    process.env.MCP_API_KEY = "ws-ticket-mcp-secret-key";

    const sqlDb = createPgliteDatabase(new PGlite());
    await runPendingMigrations(sqlDb);
    await seedDatabase(sqlDb);
    const started = await startServer({
      port: 0,
      sqlDb,
      requireDatabase: true,
      runMigrations: false
    });

    try {
      const port = (started.server.address() as AddressInfo).port;
      const baseUrl = `http://127.0.0.1:${port}`;
      const wsBase = `ws://127.0.0.1:${port}`;

      // 1. Unauthenticated /api/auth/ws-ticket -> 401
      const unauthRes = await fetch(`${baseUrl}/api/auth/ws-ticket`, { method: "POST" });
      assert.equal(unauthRes.status, 401);

      // 2. MCP_API_KEY on /api/auth/ws-ticket -> 403 (ADR 0009)
      const mcpRes = await fetch(`${baseUrl}/api/auth/ws-ticket`, {
        method: "POST",
        headers: { Authorization: "Bearer ws-ticket-mcp-secret-key" }
      });
      assert.equal(mcpRes.status, 403);

      // 3. Valid human session issues single-use ticket
      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: "ws-ticket-test-password-2026" })
      });
      assert.equal(loginRes.status, 200);
      const { token } = (await loginRes.json()) as { token: string };

      const ticketRes = await fetch(`${baseUrl}/api/auth/ws-ticket`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(ticketRes.status, 200);
      const ticketBody = (await ticketRes.json()) as { ticket?: string; expiresInMs?: number };
      assert.equal(typeof ticketBody.ticket, "string");
      assert.ok((ticketBody.ticket ?? "").length >= 20);
      assert.equal(ticketBody.expiresInMs, 60_000);

      // 4. Missing ticket & raw ?token= in URL both close cleanly with WS 4401
      assert.equal(await expectWsCloseCode(`${wsBase}/ws/board-1-page-1`), 4401);
      assert.equal(
        await expectWsCloseCode(`${wsBase}/ws/board-1-page-1?token=${encodeURIComponent(token)}`),
        4401
      );

      // 5. Valid ticket succeeds once
      await new Promise<void>((resolve, reject) => {
        const ws = new WebSocket(`${wsBase}/ws/board-1-page-1?ticket=${encodeURIComponent(ticketBody.ticket!)}`);
        ws.once("open", () => {
          ws.once("close", () => resolve());
          ws.close();
        });
        ws.once("error", reject);
      });

      // 6. Replaying the exact same ticket fails immediately with WS close 4401
      assert.equal(
        await expectWsCloseCode(`${wsBase}/ws/board-1-page-1?ticket=${encodeURIComponent(ticketBody.ticket!)}`),
        4401
      );

      // 7. Revoking session invalidates even an unconsumed ticket -> WS close 4401
      const ticketRes2 = await fetch(`${baseUrl}/api/auth/ws-ticket`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(ticketRes2.status, 200);
      const { ticket: secondTicket } = (await ticketRes2.json()) as { ticket: string };

      const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(logoutRes.status, 200);

      assert.equal(
        await expectWsCloseCode(`${wsBase}/ws/board-1-page-1?ticket=${encodeURIComponent(secondTicket)}`),
        4401
      );
    } finally {
      delete process.env.APP_SHARED_PASSWORD;
      delete process.env.SESSION_SECRET;
      delete process.env.MCP_API_KEY;
      await started.shutdown("TEST");
      await sqlDb.close();
    }
  });
});
