import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { createPgliteDatabase, createRepositories, runPendingMigrations, seedDatabase } from "../db";
import { handleMcpJsonRpc, MCP_TOOLS, type McpJsonRpcResponse } from "../mcp/mcpServer";
import { AGENT_GUIDE, MODEL_GUIDE } from "../mcp/guides";
import { generateDecoupledLandscape } from "../services/seedLandscape";
import { placeEdgeLabels, routeCanvasEdges } from "../services/canvasRouting";

function parseToolJson<T = Record<string, unknown>>(res: McpJsonRpcResponse): T {
  const text = res.result?.content?.[0]?.text;
  assert.ok(text, "Expected JSON-RPC tool result text");
  return JSON.parse(text) as T;
}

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
    assert.equal(initRes.result?.serverInfo?.name, "free-ea-studio-mcp");

    const listRes = await handleMcpJsonRpc(
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
      { boardsDb, getGraph: async () => graph }
    );
    assert.equal(listRes.result?.tools?.length, MCP_TOOLS.length);

    const qRes = await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "list_questions", arguments: { persona: "A8" } }
      },
      { boardsDb, getGraph: async () => graph }
    );
    const parsed = parseToolJson<{ totalCount: number }>(qRes);
    assert.ok(parsed.totalCount >= 5);
  });

  it("enforces English MCP tool naming (propose_market_sounding) while preserving propose_sondering alias & bilingual DTO keys (#129)", async () => {
    assert.ok(MCP_TOOLS.some(t => t.name === "propose_market_sounding"));
    assert.equal(MCP_TOOLS.some(t => t.name === "propose_sondering"), false);

    // Standalone context without getGraph uses canonical generateDecoupledLandscape() (>50 nodes)
    const findRes = await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 10,
        method: "tools/call",
        params: { name: "find_apm", arguments: { query: "" } }
      },
      { boardsDb: [] }
    );
    const allNodes = parseToolJson<unknown[]>(findRes);
    assert.ok(allNodes.length >= 45, "Fallback MCP graph must use full canonical seed landscape");

    const soundingArgs = {
      procurementId: "proc-billing-1",
      optionName: "Adyen Enterprise",
      vendorName: "Adyen N.V.",
      vendorDomain: "adyen.com",
      dryRun: true,
      assessments: [{ reqKey: "IAM-001", varde: "Uppfyllt", kalla: "Adyen Docs" }]
    };

    const canonicalCall = await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 11,
        method: "tools/call",
        params: { name: "propose_market_sounding", arguments: soundingArgs }
      },
      { boardsDb: [] }
    );
    const aliasCall = await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 12,
        method: "tools/call",
        params: { name: "propose_sondering", arguments: soundingArgs }
      },
      { boardsDb: [] }
    );
    assert.equal(parseToolJson<{ createdCount: number }>(canonicalCall).createdCount, 1);
    assert.equal(parseToolJson<{ createdCount: number }>(aliasCall).createdCount, 1);

    const matrixRes = await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 13,
        method: "tools/call",
        params: { name: "get_decision_assessment", arguments: { decisionOrProcId: "proc-billing-1" } }
      },
      { boardsDb: [] }
    );
    const matrix = parseToolJson<{
      referenceOptionId: string;
      observations: unknown[];
      alternatives: Array<{ summary: { fulfilled: unknown } }>;
      rows: Array<{
        requirementType: unknown;
        cells: Array<{ value: unknown; varde: unknown; status: unknown; lage: unknown; sourceClasses: unknown; kallklasser: unknown }>;
      }>;
    }>(matrixRes);
    assert.ok("referenceOptionId" in matrix);
    assert.ok(Array.isArray(matrix.observations));
    assert.ok("summary" in matrix.alternatives[0]);
    assert.ok("fulfilled" in matrix.alternatives[0].summary);
    assert.ok("requirementType" in matrix.rows[0]);
    const sampleCell = matrix.rows[0].cells[0];
    assert.equal(sampleCell.value, sampleCell.varde);
    assert.equal(sampleCell.status, sampleCell.lage);
    assert.deepEqual(sampleCell.sourceClasses, sampleCell.kallklasser);

    // Pure English market sounding & requirement lookup (#135)
    const engSounding = await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 14,
        method: "tools/call",
        params: {
          name: "propose_market_sounding",
          arguments: {
            procurementId: "proc-billing-1",
            optionName: "Mollie Payments",
            vendorName: "Mollie B.V.",
            vendorDomain: "mollie.com",
            dryRun: true,
            assessments: [{ reqKey: "IAM-001", value: "Uppfyllt", source: "Mollie Docs", sourceClass: "Oberoende" }]
          }
        }
      },
      { boardsDb: [] }
    );
    assert.equal(parseToolJson<{ createdCount: number }>(engSounding).createdCount, 1);

    const engReqs = await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 15,
        method: "tools/call",
        params: { name: "get_requirements", arguments: { deliveryForm: "SaaS" } }
      },
      { boardsDb: [] }
    );
    const reqList = parseToolJson<{ requirements: Array<{ deliveryForms: unknown[] }> }>(engReqs);
    assert.ok(Array.isArray(reqList.requirements[0].deliveryForms));

    const engCrossMatrix = await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 16,
        method: "tools/call",
        params: { name: "get_matrix", arguments: { preset: "app_x_information" } }
      },
      { boardsDb: [] }
    );
    const crossM = parseToolJson<{ unlinkedRows: unknown[]; unlinkedCols: unknown[] }>(engCrossMatrix);
    assert.ok(Array.isArray(crossM.unlinkedRows));
    assert.ok(Array.isArray(crossM.unlinkedCols));

    const engEntra = await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 17,
        method: "tools/call",
        params: { name: "get_entra_sso_compliance", arguments: {} }
      },
      { boardsDb: [] }
    );
    const entraOverview = parseToolJson<{ rows: Array<{ saasIam001Evidence: Record<string, unknown> }> }>(engEntra);
    assert.ok("sourceClass" in entraOverview.rows[0].saasIam001Evidence);
    assert.ok("value" in entraOverview.rows[0].saasIam001Evidence);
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

  it("serves synchronized v2.0 guides & metamodel contract via MCP JSON-RPC get_agent_guide and get_model_guide (#130, #177)", async () => {
    assert.ok(MODEL_GUIDE.includes("vendorDomain"), "MODEL_GUIDE must document Leverantor.vendorDomain disambiguation");

    const agentRes = await handleMcpJsonRpc(
      { jsonrpc: "2.0", id: "guide-agent", method: "tools/call", params: { name: "get_agent_guide", arguments: {} } },
      { boardsDb: [] }
    );
    const agentText = String(agentRes.result?.content?.[0]?.text ?? "");
    const modelRes = await handleMcpJsonRpc(
      { jsonrpc: "2.0", id: "guide-model", method: "tools/call", params: { name: "get_model_guide", arguments: {} } },
      { boardsDb: [] }
    );
    const modelText = String(modelRes.result?.content?.[0]?.text ?? "");

    assert.ok(modelText.includes("vendorDomain"), "get_model_guide runtime output must include vendorDomain");

    const requiredDocumentedTools = [
      "apply_spec",
      "set_lens",
      "get_product_domain_portfolio",
      "ingest_entra_applications",
      "scan_repo_versions",
      "propose_requirements",
      "propose_market_sounding",
      "get_decision_assessment",
      "get_data_quality_leverage",
      "get_contract_template"
    ];
    for (const toolName of requiredDocumentedTools) {
      assert.ok(MCP_TOOLS.some(t => t.name === toolName), `Tool ${toolName} missing from MCP_TOOLS`);
      assert.ok(AGENT_GUIDE.includes(toolName) && agentText.includes(toolName), `Tool ${toolName} missing from runtime get_agent_guide output`);
    }
  });

  it("exposes neutral classification guide, resources, get_proposable_fields and enforces propose_field_value guards (#315)", async () => {
    const sqlDb = createPgliteDatabase(new PGlite());
    await runPendingMigrations(sqlDb);
    await seedDatabase(sqlDb);
    const context = { sqlDb, requireDatabase: true, boardsDb: [] };

    try {
      // 1. Model & Classification Guides synchronized with Metamodel v2 (no legacy >=2 component threshold)
      assert.ok(MCP_TOOLS.some(t => t.name === "get_classification_guide"), "Expected get_classification_guide tool");
      assert.ok(MCP_TOOLS.some(t => t.name === "get_proposable_fields"), "Expected get_proposable_fields tool");

      const classGuideRes = await handleMcpJsonRpc(
        { jsonrpc: "2.0", id: "cls-guide", method: "tools/call", params: { name: "get_classification_guide", arguments: {} } },
        context
      );
      const classGuideText = String(classGuideRes.result?.content?.[0]?.text ?? "");
      for (const marker of [
        "Applikation",
        "Service",
        "Komponent",
        "COMPOSED_OF",
        "DEPENDS_ON",
        "COMMERCIALIZED_AS",
        "technicalControl",
        "Fynd"
      ]) {
        assert.ok(classGuideText.includes(marker), `Classification guide must document '${marker}'`);
      }
      assert.equal(classGuideText.includes("≥ 2"), false);
      assert.equal(classGuideText.includes(">= 2"), false);

      assert.ok(MODEL_GUIDE.includes("architectureState"), "MODEL_GUIDE must use v2 architectureState");
      assert.ok(MODEL_GUIDE.includes("COMPOSED_OF"), "MODEL_GUIDE must document COMPOSED_OF");
      assert.ok(MODEL_GUIDE.includes("deriveTechnicalObjectSecurity"), "MODEL_GUIDE must document derived security");
      assert.equal(MODEL_GUIDE.includes("konsumenter"), false, "MODEL_GUIDE must not require >=2 consumers on Komponent");

      // 2. MCP resources & prompts
      const initRes = await handleMcpJsonRpc({ jsonrpc: "2.0", id: "init", method: "initialize" }, context);
      assert.ok(initRes.result?.capabilities && "resources" in initRes.result.capabilities, "initialize must advertise resources");

      const resList = (await handleMcpJsonRpc(
        { jsonrpc: "2.0", id: "res-list", method: "resources/list" },
        context
      )) as McpJsonRpcResponse & { result?: { resources?: Array<{ uri: string }> } };
      const uris = (resList.result?.resources ?? []).map(r => r.uri);
      assert.ok(uris.includes("apm://guides/classification"));
      assert.ok(uris.includes("apm://guides/model"));
      assert.ok(uris.includes("apm://guides/agent"));

      const resRead = (await handleMcpJsonRpc(
        { jsonrpc: "2.0", id: "res-read", method: "resources/read", params: { uri: "apm://guides/classification" } },
        context
      )) as McpJsonRpcResponse & { result?: { contents?: Array<{ uri: string; text: string }> } };
      assert.ok((resRead.result?.contents?.[0]?.text ?? "").includes("COMPOSED_OF"));

      const promptGet = await handleMcpJsonRpc(
        { jsonrpc: "2.0", id: "prompt-cls", method: "prompts/get", params: { name: "classification-guide" } },
        context
      );
      assert.ok((promptGet.result?.messages?.[0]?.content?.text ?? "").includes("Fynd"));

      // 3. get_proposable_fields exact @shared options, derived security & technicalControl=None awareness
      const appFieldsRes = await handleMcpJsonRpc(
        {
          jsonrpc: "2.0",
          id: "pf-app",
          method: "tools/call",
          params: { name: "get_proposable_fields", arguments: { objectType: "Applikation" } }
        },
        context
      );
      const appCatalog = parseToolJson<{
        metamodelVersion: number;
        objectType: string;
        proposableFields: Array<{ fieldName: string; options?: string[] }>;
        derivedReadOnlyFields: string[];
        retiredCmdbFields: string[];
      }>(appFieldsRes);
      assert.equal(appCatalog.metamodelVersion, 4);
      assert.equal(appCatalog.objectType, "Applikation");
      assert.ok(appCatalog.derivedReadOnlyFields.includes("security"));
      assert.ok(appCatalog.retiredCmdbFields.includes("gitRepoUrl"));
      assert.ok(appCatalog.retiredCmdbFields.includes("primaryLanguage"));
      const archField = appCatalog.proposableFields.find(f => f.fieldName === "architectureState");
      assert.deepEqual(archField?.options, ["AsIs", "Transition", "Target"]);
      const actionField = appCatalog.proposableFields.find(f => f.fieldName === "portfolioAction");
      assert.deepEqual(actionField?.options, ["Tolerate", "Invest", "Migrate", "Eliminate"]);

      const infoFieldsRes = await handleMcpJsonRpc(
        {
          jsonrpc: "2.0",
          id: "pf-info",
          method: "tools/call",
          params: { name: "get_proposable_fields", arguments: { objectType: "Information" } }
        },
        context
      );
      const infoCatalog = parseToolJson<{ proposableFields: Array<{ fieldName: string }> }>(infoFieldsRes);
      assert.ok(infoCatalog.proposableFields.some(f => f.fieldName === "security"));
      assert.ok(infoCatalog.proposableFields.some(f => f.fieldName === "confidentiality"));

      const saasFieldsRes = await handleMcpJsonRpc(
        {
          jsonrpc: "2.0",
          id: "pf-app8",
          method: "tools/call",
          params: { name: "get_proposable_fields", arguments: { objectId: "app-8" } }
        },
        context
      );
      const saasCatalog = parseToolJson<{ blockedByTechnicalControl: string[] }>(saasFieldsRes);
      assert.ok(saasCatalog.blockedByTechnicalControl.includes("techDebt"));
      assert.ok(saasCatalog.blockedByTechnicalControl.includes("developedByTeamId"));
      assert.ok(saasCatalog.blockedByTechnicalControl.includes("operatedByTeamId"));

      // 4. propose_field_value dryRun default + persistence + Metamodel v2 / technicalControl guards
      const repos = createRepositories(sqlDb);
      const beforeCount = (await repos.governance.listProposals({ category: "field" })).length;

      const dryProposalRes = await handleMcpJsonRpc(
        {
          jsonrpc: "2.0",
          id: "prop-dry",
          method: "tools/call",
          params: {
            name: "propose_field_value",
            arguments: {
              objectId: "app-8",
              fieldName: "portfolioAction",
              proposedValue: "Tolerate",
              rationale: "SaaS utan intern ändringskontroll behålls tillsvidare."
            }
          }
        },
        context
      );
      assert.equal(dryProposalRes.error, undefined);
      const dryOut = parseToolJson<{ dryRun: boolean; proposal: { field: string; proposedValue: string } }>(dryProposalRes);
      assert.equal(dryOut.dryRun, true);
      assert.equal(dryOut.proposal.field, "portfolioAction");
      assert.equal(dryOut.proposal.proposedValue, "Tolerate");
      assert.equal((await repos.governance.listProposals({ category: "field" })).length, beforeCount);

      const liveProposalRes = await handleMcpJsonRpc(
        {
          jsonrpc: "2.0",
          id: "prop-live",
          method: "tools/call",
          params: {
            name: "propose_field_value",
            arguments: {
              objectId: "app-8",
              fieldName: "classificationComment",
              proposedValue: "Extern SaaS-tjänst bekräftad från avtalsregister.",
              dryRun: false
            }
          }
        },
        context
      );
      assert.equal(liveProposalRes.error, undefined);
      const liveOut = parseToolJson<{ dryRun: boolean; proposal: { id: string } }>(liveProposalRes);
      assert.equal(liveOut.dryRun, false);
      assert.ok(liveOut.proposal.id);
      assert.equal((await repos.governance.listProposals({ category: "field" })).length, beforeCount + 1);

      // Guard A: Derived security on Applikation blocked
      const badSec = await handleMcpJsonRpc(
        {
          jsonrpc: "2.0",
          id: "prop-bad-sec",
          method: "tools/call",
          params: {
            name: "propose_field_value",
            arguments: { objectId: "app-0", fieldName: "security", proposedValue: "Public", dryRun: false }
          }
        },
        context
      );
      assert.ok(badSec.error, "Proposing derived 'security' on Applikation must be rejected");

      // Guard B: Retired CMDB field blocked
      const badCmdb = await handleMcpJsonRpc(
        {
          jsonrpc: "2.0",
          id: "prop-bad-cmdb",
          method: "tools/call",
          params: {
            name: "propose_field_value",
            arguments: {
              objectId: "app-0",
              fieldName: "gitRepoUrl",
              proposedValue: "https://git.example.org/org/repo",
              dryRun: false
            }
          }
        },
        context
      );
      assert.ok(badCmdb.error, "Proposing retired CMDB field gitRepoUrl must be rejected");

      // Guard C: Invalid closed enum value blocked
      const badEnum = await handleMcpJsonRpc(
        {
          jsonrpc: "2.0",
          id: "prop-bad-enum",
          method: "tools/call",
          params: {
            name: "propose_field_value",
            arguments: { objectId: "app-0", fieldName: "portfolioAction", proposedValue: "KeepForever", dryRun: false }
          }
        },
        context
      );
      assert.ok(badEnum.error, "Invalid portfolioAction enum value must be rejected");

      // Guard D: technicalControl === None blocks internal techDebt
      const badControl = await handleMcpJsonRpc(
        {
          jsonrpc: "2.0",
          id: "prop-bad-ctrl",
          method: "tools/call",
          params: {
            name: "propose_field_value",
            arguments: { objectId: "app-8", fieldName: "techDebt", proposedValue: "Low", dryRun: false }
          }
        },
        context
      );
      assert.ok(badControl.error, "Proposing internal techDebt when technicalControl=None must be rejected");

      // Guard E: security on Information IS allowed
      const okInfoSec = await handleMcpJsonRpc(
        {
          jsonrpc: "2.0",
          id: "prop-ok-infosec",
          method: "tools/call",
          params: {
            name: "propose_field_value",
            arguments: { objectId: "info-0", fieldName: "security", proposedValue: "Confidential", dryRun: true }
          }
        },
        context
      );
      assert.equal(okInfoSec.error, undefined, "Proposing security on Information must succeed");
    } finally {
      await sqlDb.close();
    }
  });
});
