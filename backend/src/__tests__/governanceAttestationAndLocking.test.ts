import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createApp } from "../app";
import {
  authorizeHumanGovernanceDecision,
  createSignedSessionToken,
  isValidMcpApiKeyHeader,
  verifySignedSessionToken
} from "../services/securityEngine";
import {
  decideStructuralBatch,
  decideStructuralProposal,
  submitStructuralProposalsBatch
} from "../services/proposalsEngine";
import type { EAEdge, EANode, GraphStoreAdapter } from "../types/coreTypes";

function createInMemoryGraphStore(): { store: GraphStoreAdapter; edges: EAEdge[] } {
  const nodes: EANode[] = [
    { id: "app-0", type: "Applikation", name: "App 0", description: "Seed" },
    { id: "app-1", type: "Applikation", name: "App 1", description: "Seed" }
  ];
  const edges: EAEdge[] = [];
  const store: GraphStoreAdapter = {
    async getGraph() {
      return { nodes, edges };
    },
    async upsertNode(n) {
      const idx = nodes.findIndex(x => x.id === n.id);
      if (idx !== -1) nodes[idx] = n;
      else nodes.push(n);
      return n;
    },
    async deleteNode(id) {
      const idx = nodes.findIndex(x => x.id === id);
      if (idx !== -1) nodes.splice(idx, 1);
    },
    async upsertEdge(e) {
      const idx = edges.findIndex(x => x.id === e.id);
      if (idx !== -1) edges[idx] = e;
      else edges.push(e);
      return e;
    },
    async deleteEdge(id) {
      const idx = edges.findIndex(x => x.id === id);
      if (idx !== -1) edges.splice(idx, 1);
    }
  };
  return { store, edges };
}

describe("Governance Attestation, 403 Guards & Optimistic Locking (#169)", () => {
  it("preserves authMethod across signed session tokens", () => {
    const secret = "test-signing-secret-0123456789abcdef";
    const oidcToken = createSignedSessionToken(
      { name: "Alex Exempel", email: "alex.ciso@example.org", authMethod: "oidc" },
      secret
    );
    const demoToken = createSignedSessionToken(
      { name: "Team Medlem", email: "dev@example.org", authMethod: "dev_password" },
      secret
    );

    const oidcVerified = verifySignedSessionToken(oidcToken, secret);
    const demoVerified = verifySignedSessionToken(demoToken, secret);
    assert.equal(oidcVerified?.authMethod, "oidc");
    assert.equal(demoVerified?.authMethod, "dev_password");
  });

  it("matches MCP_API_KEY via Bearer or x-mcp-api-key headers safely", () => {
    assert.equal(
      isValidMcpApiKeyHeader({
        authorizationHeader: "Bearer mcp-secret-key",
        configuredMcpApiKey: "mcp-secret-key"
      }),
      true
    );
    assert.equal(
      isValidMcpApiKeyHeader({
        mcpApiKeyHeader: "mcp-secret-key",
        configuredMcpApiKey: "mcp-secret-key"
      }),
      true
    );
    assert.equal(
      isValidMcpApiKeyHeader({
        authorizationHeader: "Bearer wrong-key",
        configuredMcpApiKey: "mcp-secret-key"
      }),
      false
    );
    assert.equal(
      isValidMcpApiKeyHeader({
        authorizationHeader: "Bearer any",
        configuredMcpApiKey: ""
      }),
      false
    );
  });

  it("blocks MCP keys and dev_password accounts in production with 403 while attesting verified OIDC sessions", () => {
    const mcpDenied = authorizeHumanGovernanceDecision({
      isMcpKeyAuth: true,
      nodeEnv: "production"
    });
    assert.equal(mcpDenied.allowed, false);
    assert.equal(mcpDenied.statusCode, 403);

    const unauthDenied = authorizeHumanGovernanceDecision({
      user: null,
      nodeEnv: "production"
    });
    assert.equal(unauthDenied.allowed, false);
    assert.equal(unauthDenied.statusCode, 401);

    const demoProdDenied = authorizeHumanGovernanceDecision({
      user: { name: "Team Medlem", email: "dev@example.org", authMethod: "dev_password" },
      nodeEnv: "production"
    });
    assert.equal(demoProdDenied.allowed, false);
    assert.equal(demoProdDenied.statusCode, 403);

    const demoDevAllowed = authorizeHumanGovernanceDecision({
      user: { name: "Team Medlem", email: "dev@example.org", authMethod: "dev_password" },
      nodeEnv: "development"
    });
    assert.equal(demoDevAllowed.allowed, true);
    if (demoDevAllowed.allowed) {
      assert.equal(demoDevAllowed.reviewerEmail, "dev@example.org");
    }

    const oidcAllowed = authorizeHumanGovernanceDecision({
      user: { name: "Alex Exempel", email: "alex.ciso@example.org", authMethod: "oidc" },
      nodeEnv: "production"
    });
    assert.equal(oidcAllowed.allowed, true);
    if (oidcAllowed.allowed) {
      assert.equal(oidcAllowed.reviewerName, "Alex Exempel");
      assert.equal(oidcAllowed.reviewerEmail, "alex.ciso@example.org");
      assert.equal(oidcAllowed.authMethod, "oidc");
    }
  });

  it("enforces optimistic locking (409 Conflict) on single and batch structural proposal decisions", async () => {
    const { store, edges } = createInMemoryGraphStore();

    const batch1 = submitStructuralProposalsBatch({
      batchTitle: "Locking test single",
      dryRun: false,
      forceOverrideIgnoreList: true,
      items: [
        {
          proposalKind: "NyRelation",
          rationale: "Verifiera optimistisk låsning",
          edgePayload: { id: "edge-lock-single", sourceId: "app-0", targetId: "app-1", type: "INTEGRATES" }
        }
      ]
    });
    const singleId = batch1.proposals[0].id;

    const first = await decideStructuralProposal(
      singleId,
      "accepted",
      "Alex Exempel",
      "Godkänd i test",
      store,
      undefined,
      "alex.ciso@example.org"
    );
    assert.equal(first.status, "accepted");
    assert.equal(first.reviewedBy, "Alex Exempel");
    assert.equal(first.reviewedByEmail, "alex.ciso@example.org");
    assert.equal(edges.some(e => e.id === "edge-lock-single"), true);

    await assert.rejects(
      () => decideStructuralProposal(singleId, "rejected", "Annan Granskare", undefined, store),
      (err: unknown) => (err as { statusCode?: number }).statusCode === 409
    );

    const batch2 = submitStructuralProposalsBatch({
      batchTitle: "Locking test batch",
      dryRun: false,
      forceOverrideIgnoreList: true,
      items: [
        {
          proposalKind: "NyRelation",
          rationale: "Verifiera batch-låsning",
          edgePayload: { id: "edge-lock-batch", sourceId: "app-1", targetId: "app-0", type: "INTEGRATES" }
        }
      ]
    });
    const decidedBatch = await decideStructuralBatch(
      batch2.batchId,
      "accepted",
      "Kim Exempel",
      "Batch godkänd",
      store,
      undefined,
      "kim.architect@example.org"
    );
    assert.equal(decidedBatch.length, 1);
    assert.equal(decidedBatch[0].reviewedByEmail, "kim.architect@example.org");

    await assert.rejects(
      () => decideStructuralBatch(batch2.batchId, "accepted", "Kim Exempel", undefined, store),
      (err: unknown) => (err as { statusCode?: number }).statusCode === 409
    );
  });

  it("serves real HTTP requests via createApp() enforcing 401, 403, 200 session attestation and 409 locking (#170)", async () => {
    const secret = "test-secret-0123456789abcdef0123456789";
    const mcpKey = "mcp-machine-key-123";
    const app = createApp({
      nodeEnv: "production",
      sessionSecret: secret,
      sharedPassword: "demo-shared-password",
      mcpApiKey: mcpKey,
      serveStatic: false
    });

    const server = await new Promise<import("node:http").Server>(resolve => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });

    try {
      const addr = server.address() as AddressInfo;
      const baseUrl = `http://127.0.0.1:${addr.port}`;

      // 1. Healthcheck returns 200 and strips x-powered-by
      const healthRes = await fetch(`${baseUrl}/healthz`);
      assert.equal(healthRes.status, 200);
      assert.equal(healthRes.headers.get("x-powered-by"), null);

      // 2. Unauthenticated requests return 401
      const unauthGet = await fetch(`${baseUrl}/api/proposals`);
      assert.equal(unauthGet.status, 401);
      const unauthDecide = await fetch(`${baseUrl}/api/proposals/prop-1/decide`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision: "accepted" })
      });
      assert.equal(unauthDecide.status, 401);

      // 3. MCP_API_KEY cannot invoke governance decision routes (403 Forbidden)
      const mcpFieldRes = await fetch(`${baseUrl}/api/proposals/prop-1/decide`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${mcpKey}` },
        body: JSON.stringify({ decision: "accepted" })
      });
      assert.equal(mcpFieldRes.status, 403);

      const mcpStructRes = await fetch(`${baseUrl}/api/structural-proposals/sprop-seed-1/decide`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-mcp-api-key": mcpKey },
        body: JSON.stringify({ decision: "accepted" })
      });
      assert.equal(mcpStructRes.status, 403);

      const mcpBatchRes = await fetch(`${baseUrl}/api/structural-proposals/batch/batch-seed-netpol/decide`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${mcpKey}` },
        body: JSON.stringify({ decision: "accepted" })
      });
      assert.equal(mcpBatchRes.status, 403);

      // 4. Shared demo password login succeeds with dev_password, but cannot decide in production (403)
      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: "demo-shared-password" })
      });
      assert.equal(loginRes.status, 200);
      const loginBody = (await loginRes.json()) as { token: string; user: { authMethod: string } };
      assert.equal(loginBody.user.authMethod, "dev_password");

      const demoFieldDecide = await fetch(`${baseUrl}/api/proposals/prop-1/decide`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${loginBody.token}` },
        body: JSON.stringify({ decision: "accepted" })
      });
      assert.equal(demoFieldDecide.status, 403);

      const demoStructDecide = await fetch(`${baseUrl}/api/structural-proposals/sprop-seed-1/decide`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${loginBody.token}` },
        body: JSON.stringify({ decision: "accepted" })
      });
      assert.equal(demoStructDecide.status, 403);

      // 5. Verified OIDC session attests identity (ignores spoofed reviewerName) and enforces 409 on repeat
      const oidcToken = createSignedSessionToken(
        { name: "Alex Exempel", email: "alex.ciso@example.org", authMethod: "oidc" },
        secret
      );

      const fieldDecideOk = await fetch(`${baseUrl}/api/proposals/prop-1/decide`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${oidcToken}` },
        body: JSON.stringify({
          decision: "accepted",
          comment: "Granskad",
          reviewerName: "Förfalskad Granskare"
        })
      });
      assert.equal(fieldDecideOk.status, 200);
      const fieldBody = (await fieldDecideOk.json()) as { proposal: { reviewedBy: string; reviewedByEmail: string } };
      assert.equal(fieldBody.proposal.reviewedBy, "Alex Exempel");
      assert.equal(fieldBody.proposal.reviewedByEmail, "alex.ciso@example.org");

      const fieldDecideRepeat = await fetch(`${baseUrl}/api/proposals/prop-1/decide`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${oidcToken}` },
        body: JSON.stringify({ decision: "rejected" })
      });
      assert.equal(fieldDecideRepeat.status, 409);

      const batchRes = await fetch(`${baseUrl}/api/structural-proposals`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${oidcToken}` },
        body: JSON.stringify({
          batchTitle: "HTTP Integration Batch #170",
          dryRun: false,
          forceOverrideIgnoreList: true,
          items: [
            {
              proposalKind: "NyRelation",
              rationale: "HTTP test proposal",
              edgePayload: { id: "edge-http-170", sourceId: "app-0", targetId: "app-1", type: "INTEGRATES" }
            }
          ]
        })
      });
      assert.equal(batchRes.status, 200);
      const batchJson = (await batchRes.json()) as { proposals: Array<{ id: string }> };
      const structId = batchJson.proposals[0].id;

      const structDecideOk = await fetch(`${baseUrl}/api/structural-proposals/${structId}/decide`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${oidcToken}` },
        body: JSON.stringify({
          decision: "rejected",
          comment: "Ej aktuell",
          reviewerName: "Förfalskad Granskare"
        })
      });
      assert.equal(structDecideOk.status, 200);
      const structBody = (await structDecideOk.json()) as {
        proposal: { reviewedBy: string; reviewedByEmail: string };
      };
      assert.equal(structBody.proposal.reviewedBy, "Alex Exempel");
      assert.equal(structBody.proposal.reviewedByEmail, "alex.ciso@example.org");

      const structDecideRepeat = await fetch(`${baseUrl}/api/structural-proposals/${structId}/decide`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${oidcToken}` },
        body: JSON.stringify({ decision: "accepted" })
      });
      assert.equal(structDecideRepeat.status, 409);

      // 6. Transformation router (Modul 4) is mounted
      const initRes = await fetch(`${baseUrl}/api/initiatives`, {
        headers: { Authorization: `Bearer ${oidcToken}` }
      });
      assert.equal(initRes.status, 200);
    } finally {
      await new Promise<void>((resolve, reject) => server.close(err => (err ? reject(err) : resolve())));
    }
  });
});
