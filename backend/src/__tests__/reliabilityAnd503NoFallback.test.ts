import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "fs/promises";
import path from "path";
import type { AddressInfo } from "node:net";
import { PGlite } from "@electric-sql/pglite";
import { createAppBundle } from "../app";
import { createPgliteDatabase, runPendingMigrations, seedDatabase } from "../db";
import { startServer } from "../server";

async function collectTsFiles(dir: string): Promise<string[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectTsFiles(full)));
    } else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
      files.push(full);
    }
  }
  return files;
}

describe("Epic 4 Del 2 (#175): No Empty Catch Blocks, Explicit 503 Fail-Closed & Explicit db:seed", () => {
  it("contains zero empty or comment-only catch blocks across backend/src and frontend/src", async () => {
    const repoRoot = path.resolve(__dirname, "../../..");
    const backendFiles = await collectTsFiles(path.join(repoRoot, "backend/src"));
    const frontendFiles = await collectTsFiles(path.join(repoRoot, "frontend/src"));
    const catchBlockRegex = /\bcatch(?:\s*\([^)]*\))?\s*\{([^}]*)\}/g;

    for (const filePath of [...backendFiles, ...frontendFiles]) {
      const content = await fs.readFile(filePath, "utf8");
      const emptyMatches = [...content.matchAll(catchBlockRegex)].filter(
        m => m[1].replace(/\/\/[^\n]*/g, "").trim().length === 0
      );
      assert.equal(
        emptyMatches.length,
        0,
        `Forbidden empty or comment-only catch block found in ${path.relative(repoRoot, filePath)}`
      );
    }
  });

  it("returns HTTP 503 across REST and MCP endpoints when PostgreSQL is unavailable without silent fallback", async () => {
    const sqlDb = createPgliteDatabase(new PGlite());
    await runPendingMigrations(sqlDb);
    await seedDatabase(sqlDb);

    const bundle = createAppBundle({
      sqlDb,
      requireDatabase: true,
      sharedPassword: "reliability-test-password",
      sessionSecret: "reliability-session-secret-0123456789abcdef",
      mcpApiKey: "mcp-reliability-key-123456"
    });

    const server = await new Promise<import("http").Server>(resolve => {
      const s = bundle.app.listen(0, () => resolve(s));
    });

    try {
      const addr = server.address() as AddressInfo;
      const baseUrl = `http://127.0.0.1:${addr.port}`;

      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: "reliability-test-password" })
      });
      assert.equal(loginRes.status, 200);
      const { token } = (await loginRes.json()) as { token: string };
      assert.ok(token);

      const healthyRes = await fetch(`${baseUrl}/api/boards`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(healthyRes.status, 200);

      // Simulate database outage
      await sqlDb.close();

      // REST calls requiring PostgreSQL must fail closed with HTTP 503 (session verification hits DB too -> 503)
      const restChecks = [
        fetch(`${baseUrl}/api/boards`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${baseUrl}/api/boards`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ name: "Should Fail 503" })
        }),
        fetch(`${baseUrl}/api/graph/nodes`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${baseUrl}/api/proposals`, { headers: { Authorization: `Bearer ${token}` } })
      ];
      const restResponses = await Promise.all(restChecks);
      for (const res of restResponses) {
        assert.equal(res.status, 503, `Expected HTTP 503 on ${res.url} when DB is closed, got ${res.status}`);
      }

      // Authenticated MCP calls using MCP_API_KEY bypass DB session check and hit MCP handlers -> must return HTTP 503 + -32000
      const mcpToolsToCheck = [
        { name: "list_boards", args: {} },
        { name: "save_version", args: { boardId: "board-1", pageId: "page-1", label: "vFail" } },
        { name: "restore_version", args: { boardId: "board-1", pageId: "page-1", versionNumber: 1 } },
        { name: "delete_items", args: { boardId: "board-1", pageId: "page-1", nodeIds: ["n1"] } }
      ];

      for (const tool of mcpToolsToCheck) {
        const mcpRes = await fetch(`${baseUrl}/api/mcp`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-mcp-api-key": "mcp-reliability-key-123456"
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: `req-${tool.name}`,
            method: "tools/call",
            params: { name: tool.name, arguments: tool.args }
          })
        });
        assert.equal(mcpRes.status, 503, `Expected HTTP 503 from MCP '${tool.name}' when DB is closed`);
        const body = (await mcpRes.json()) as {
          error?: { code?: number; data?: { statusCode?: number } };
        };
        assert.equal(body.error?.code, -32000);
        assert.equal(body.error?.data?.statusCode, 503);
      }
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  });

  it("rejects server startup fail-fast when DATABASE_URL is missing under default requireDatabase", async () => {
    const prevDatabaseUrl = process.env.DATABASE_URL;
    const prevRequireDatabase = process.env.REQUIRE_DATABASE;
    // Empty string prevents dotenv.config() inside startServer from overriding with local .env
    process.env.DATABASE_URL = "";
    delete process.env.REQUIRE_DATABASE;

    try {
      await assert.rejects(
        () => startServer({ port: 0, databaseUrl: "" }),
        /Databasanslutning saknas/
      );
    } finally {
      if (prevDatabaseUrl === undefined) {
        delete process.env.DATABASE_URL;
      } else {
        process.env.DATABASE_URL = prevDatabaseUrl;
      }
      if (prevRequireDatabase === undefined) {
        delete process.env.REQUIRE_DATABASE;
      } else {
        process.env.REQUIRE_DATABASE = prevRequireDatabase;
      }
    }
  });

  it("populates baseline data idempotently via explicit seedDatabase without duplicating rows", async () => {
    const sqlDb = createPgliteDatabase(new PGlite());
    await runPendingMigrations(sqlDb);

    const beforeNodes = await sqlDb.query<{ count: string }>("SELECT COUNT(*)::text AS count FROM ea_nodes");
    assert.equal(Number(beforeNodes.rows[0].count), 0, "Freshly migrated DB should start empty without implicit seeding");

    await seedDatabase(sqlDb);
    const tables = [
      "ea_nodes",
      "ea_edges",
      "proposals",
      "initiatives",
      "procurements",
      "boards",
      "folders"
    ];

    const firstCounts: Record<string, number> = {};
    for (const table of tables) {
      const res = await sqlDb.query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM ${table}`);
      firstCounts[table] = Number(res.rows[0].count);
      assert.ok(firstCounts[table] > 0, `Expected seeded rows in '${table}'`);
    }

    // Second explicit seed run must remain idempotent
    await seedDatabase(sqlDb);
    for (const table of tables) {
      const res = await sqlDb.query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM ${table}`);
      assert.equal(
        Number(res.rows[0].count),
        firstCounts[table],
        `Second seedDatabase call must preserve exact row count in '${table}'`
      );
    }

    await sqlDb.close();
  });
});
