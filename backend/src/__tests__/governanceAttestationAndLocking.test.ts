import { describe, it } from "node:test";
import assert from "node:assert/strict";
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
});
