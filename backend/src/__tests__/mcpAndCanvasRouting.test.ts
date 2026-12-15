import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { handleMcpJsonRpc, MCP_TOOLS } from "../mcp/mcpServer";
import { generateDecoupledLandscape } from "../services/seedLandscape";
import { placeEdgeLabels, routeCanvasEdges } from "../services/canvasRouting";

describe("MCP JSON-RPC Server Contract and A* Orthogonal Router + Label Placement", () => {
  it("exposes >= 52 MCP tools and executes JSON-RPC initialize, tools/list, and domain tool calls", async () => {
    assert.ok(MCP_TOOLS.length >= 52, `Expected >=52 MCP tools, got ${MCP_TOOLS.length}`);

    const graph = generateDecoupledLandscape();
    const boardsDb = [
      {
        id: "board-test",
        name: "Testtavla",
        pages: [{ id: "page-1", name: "Flik 1", nodes: [], edges: [] }]
      }
    ];

    const initRes = await handleMcpJsonRpc(
      { jsonrpc: "2.0", id: 1, method: "initialize" },
      { boardsDb, getGraph: async () => graph }
    );
    assert.equal(initRes.result.serverInfo.name, "free-ea-studio-mcp");

    const listRes = await handleMcpJsonRpc(
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
      { boardsDb, getGraph: async () => graph }
    );
    assert.equal(listRes.result.tools.length, MCP_TOOLS.length);

    const qRes = await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "list_questions", arguments: { persona: "A8" } }
      },
      { boardsDb, getGraph: async () => graph }
    );
    const parsed = JSON.parse(qRes.result.content[0].text);
    assert.ok(parsed.totalCount >= 5);
  });

  it("routes orthogonal edges around obstacle nodes and places non-overlapping edge labels", () => {
    const nodes = [
      { id: "src", type: "appNode", position: { x: 100, y: 100 }, width: 180, height: 80 },
      { id: "obstacle", type: "appNode", position: { x: 100, y: 260 }, width: 180, height: 80 },
      { id: "tgt", type: "appNode", position: { x: 100, y: 440 }, width: 180, height: 80 }
    ];
    const edges = [
      { id: "e1", source: "src", target: "tgt", label: "REST API Kontrakt v2" },
      { id: "e2", source: "src", target: "obstacle", label: "Intern Händelse" }
    ];

    const routed = routeCanvasEdges(nodes, edges);
    assert.equal(routed.size, 2);
    const g1 = routed.get("e1")!;
    assert.ok(g1.points.length >= 2);
    assert.ok(g1.pathD.startsWith("M "));

    const labels = placeEdgeLabels(nodes, edges, routed);
    assert.equal(labels.size, 2);
    const l1 = labels.get("e1")!;
    const l2 = labels.get("e2")!;
    const overlapX = Math.abs(l1.x - l2.x) < (l1.width + l2.width) / 2;
    const overlapY = Math.abs(l1.y - l2.y) < (l1.height + l2.height) / 2;
    assert.equal(overlapX && overlapY, false, "Placed edge labels must not overlap each other");
  });
});
