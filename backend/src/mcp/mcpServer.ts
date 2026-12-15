import { AGENT_GUIDE, MODEL_GUIDE } from "./guides";
import { MCP_TOOLS } from "./toolDefinitions";
import { SpecBuilder, type CanvasSpec } from "./specBuilder";
import { LayoutValidator } from "./layoutValidator";
import { generateCanvasSvg } from "../canvasRenderer";
import { generateDecoupledLandscape } from "../services/seedLandscape";
import { buildCrossMatrix, MatrixPresetId } from "../services/matrixEngine";
import { buildStewardshipAndQualitySummary } from "../services/sealEngine";
import { buildLifecycleHorizonReport, syncEndOfLifeProducts } from "../services/lifecycleEngine";
import { analyzeIntegrationsAndExternalFlows } from "../services/integrationAnalysis";
import {
  listInitiatives,
  detectPortfolioIntersections,
  getInitiativeCapabilityOverlap,
  getDerivedImpactBfs,
  findOtherInitiativesTouchingObject
} from "../services/initiativesEngine";
import {
  listRequirementLibraryVersions,
  getRequirementsForVersion,
  compareRequirementVersions,
  DeliveryForm
} from "../services/requirementsEngine";
import {
  listStructuralProposals,
  submitStructuralProposalsBatch
} from "../services/proposalsEngine";
import { evaluatePageLens, LensId } from "../services/lensesEngine";
import {
  compareBoardPages,
  listPageVersions,
  savePageVersion,
  restorePageVersion,
  diffTwoNodeEdgeSets,
  deletePageItems
} from "../services/eaWorkspaceEngine";
import { runEcosystemHorizonScan } from "../services/horizonEngine";
import {
  buildEntraSsoOverview,
  ingestEntraApplications,
  SAMPLE_ENTRA_APP_DUMP
} from "../services/entraIngestEngine";
import { scanAndIngestVersions } from "../services/versionDiscoveryEngine";
import {
  buildProductDomainPortfolio,
  buildCrossDomainSeamsAndOverlap
} from "../services/productDomainEngine";
import {
  listProcurements,
  getProcurementDetail,
  proposeRequirementsWithChecks,
  proposeProcurementReviewsForRoleChanges,
  proposeMarketCandidate
} from "../services/procurementEngine";
import {
  buildDecisionComparisonMatrix,
  submitDecisionAssessments
} from "../services/assessmentEngine";
import {
  listObjectContractTemplates,
  getObjectContractTemplate
} from "../services/dataQualityEngine";
import {
  buildQuestionRegistryReport,
  getQuestionDetailById,
  buildDataQualityAndLeverageReport
} from "../services/questionRegistryEngine";
import { resolveEdgeContract, type EAEdge, type EANode, type GraphStoreAdapter } from "../types/coreTypes";

export interface McpContext {
  boardsDb: any[];
  db?: any;
  getGraph?: () => Promise<{ nodes: any[]; edges: any[] }>;
  graphStoreAdapter?: GraphStoreAdapter;
  createProposal?: (proposal: {
    objectId: string;
    fieldName: string;
    proposedValue: string;
    source?: string;
    rationale?: string;
    confidence?: number;
    agentSource?: string;
  }) => Promise<any>;
  onPageUpdated?: (boardId: string, pageId: string, nodes: any[], edges: any[]) => void;
}

export { MCP_TOOLS };

async function resolveMcpGraph(context: McpContext): Promise<{ nodes: EANode[]; edges: EAEdge[] }> {
  if (context.getGraph) {
    return await context.getGraph();
  }
  return generateDecoupledLandscape();
}

async function getActiveBoards(context: McpContext): Promise<any[]> {
  if (context.db) {
    try {
      const snapshot = await context.db.collection("boards").get();
      if (!snapshot.empty) {
        const firestoreBoards = snapshot.docs.map((doc: any) => ({ id: doc.id, ...doc.data() }));
        // Keep context.boardsDb synchronized with Firestore
        context.boardsDb.length = 0;
        context.boardsDb.push(...firestoreBoards);
        return context.boardsDb;
      }
    } catch (err) {
      console.warn("[MCP] Firestore board read failed, falling back to in-memory boardsDb:", err);
    }
  }
  return context.boardsDb;
}

export async function handleMcpJsonRpc(
  body: any,
  context: McpContext
): Promise<any> {
  const { jsonrpc, id, method, params } = body;

  if (jsonrpc !== "2.0") {
    return {
      jsonrpc: "2.0",
      id: id || null,
      error: { code: -32600, message: "Ogiltigt format: jsonrpc måste vara '2.0'." }
    };
  }

  try {
    // 1. initialize
    if (method === "initialize") {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2024-11-05",
          capabilities: {
            tools: { listChanged: false },
            prompts: { listChanged: false }
          },
          serverInfo: {
            name: "free-ea-studio-mcp",
            version: "1.0.0"
          }
        }
      };
    }

    // 2. tools/list
    if (method === "tools/list") {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          tools: MCP_TOOLS
        }
      };
    }

    // 3. prompts/list
    if (method === "prompts/list") {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          prompts: [
            {
              name: "agent-guide",
              description: "Instruktioner för autonoma arkitekturagenter i EA-Studio."
            },
            {
              name: "model-guide",
              description: "Metamodellregler och klassificeringsguide."
            }
          ]
        }
      };
    }

    // 4. prompts/get
    if (method === "prompts/get") {
      const promptName = params?.name;
      const text = promptName === "model-guide" ? MODEL_GUIDE : AGENT_GUIDE;
      return {
        jsonrpc: "2.0",
        id,
        result: {
          messages: [
            {
              role: "user",
              content: { type: "text", text }
            }
          ]
        }
      };
    }

    // 5. tools/call
    if (method === "tools/call") {
      const toolName = params?.name;
      const args = params?.arguments || {};

      let resultText = "";

      switch (toolName) {
        case "get_agent_guide": {
          resultText = AGENT_GUIDE;
          break;
        }

        case "get_model_guide": {
          resultText = MODEL_GUIDE;
          break;
        }

        case "get_vocabulary": {
          resultText = JSON.stringify({
            objectTypes: [
              { kind: "process", label: "Process", layer: "business" },
              { kind: "actor", label: "Aktör", layer: "business" },
              { kind: "team", label: "Team", layer: "business" },
              { kind: "person", label: "Person", layer: "business" },
              { kind: "vendor", label: "Leverantör", layer: "business" },
              { kind: "role", label: "Roll", layer: "business" },
              { kind: "service", label: "Verksamhetstjänst", layer: "business" },
              { kind: "application", label: "Applikation", layer: "application" },
              { kind: "integration", label: "Integration", layer: "application" },
              { kind: "applicationService", label: "Applikationstjänst", layer: "application" },
              { kind: "component", label: "Komponent", layer: "application" },
              { kind: "information", label: "Informationsobjekt", layer: "business" },
              { kind: "technology", label: "Tekniknod", layer: "technology" },
              { kind: "productArea", label: "Produktområde (Domän)", layer: "strategy" },
              { kind: "capability", label: "Förmåga", layer: "strategy" },
              { kind: "goal", label: "Mål", layer: "strategy" },
              { kind: "outcome", label: "Utfall", layer: "strategy" }
            ],
            relationTypes: [
              { kind: "precedes", label: "Kommer före" },
              { kind: "serves", label: "Betjänar" },
              { kind: "realizes", label: "Realiserar" },
              { kind: "supports", label: "Stödjer" },
              { kind: "dependsOn", label: "Kritiskt beroende (Blast Radius)" },
              { kind: "dataFlow", label: "Dataflöde / Integration" },
              { kind: "composition", label: "Består av" },
              { kind: "replaces", label: "Ersätts av (Generationsväxling)" },
              { kind: "association", label: "Relaterar till" }
            ]
          }, null, 2);
          break;
        }

        case "list_boards": {
          const activeBoards = await getActiveBoards(context);
          const boards = activeBoards.map(b => ({
            id: b.id,
            name: b.name,
            pages: (b.pages || []).map((p: any) => ({
              id: p.id,
              name: p.name,
              architectureState: p.architectureState || "target",
              reviewStatus: p.reviewStatus || "draft",
              nodesCount: p.nodes?.length || 0,
              edgesCount: p.edges?.length || 0
            }))
          }));
          resultText = JSON.stringify(boards, null, 2);
          break;
        }

        case "get_page": {
          const activeBoards = await getActiveBoards(context);
          const board = activeBoards.find(
            b => b.id === args.boardId || b.name.toLowerCase() === String(args.boardId).toLowerCase()
          );
          if (!board) throw new Error(`Board '${args.boardId}' hittades inte.`);
          const page = args.pageId
            ? board.pages.find((p: any) => p.id === args.pageId || p.name.toLowerCase() === String(args.pageId).toLowerCase())
            : board.pages[0];
          if (!page) throw new Error(`Fliken hittades inte på tavlan '${board.name}'.`);
          resultText = JSON.stringify({ boardId: board.id, boardName: board.name, ...page }, null, 2);
          break;
        }

        case "describe_page": {
          const activeBoards = await getActiveBoards(context);
          const board = activeBoards.find(
            b => b.id === args.boardId || b.name.toLowerCase() === String(args.boardId).toLowerCase()
          );
          if (!board) throw new Error(`Board '${args.boardId}' hittades inte.`);
          const page = args.pageId
            ? board.pages.find((p: any) => p.id === args.pageId || p.name.toLowerCase() === String(args.pageId).toLowerCase())
            : board.pages[0];
          if (!page) throw new Error(`Fliken hittades inte på tavlan '${board.name}'.`);

          const nodeSummary = (page.nodes || [])
            .map((n: any) => `• [${n.type || "node"}] ${n.data?.label || "Namnlös"} ${n.data?.reference ? "(APM-knuten: " + n.data.reference + ")" : ""}`)
            .join("\n");
          const edgeSummary = (page.edges || [])
            .map((e: any) => `• ${e.source} -> ${e.target} (${e.data?.relationType || "association"}${e.data?.label ? ": " + e.data.label : ""})`)
            .join("\n");

          resultText = `Flik: ${page.name} (Status: ${page.architectureState || "target"} / ${page.reviewStatus || "draft"})\nTavla: ${board.name}\n\nElement (${page.nodes?.length || 0}):\n${nodeSummary || "Inga element"}\n\nKopplingar (${page.edges?.length || 0}):\n${edgeSummary || "Inga kopplingar"}`;
          break;
        }

        case "apply_spec": {
          await getActiveBoards(context);
          const graphData = await resolveMcpGraph(context);
          const spec: CanvasSpec = args.spec || args;
          const specResult = await SpecBuilder.applySpec(spec, context.boardsDb, context.db, {
            apmNodes: graphData.nodes,
            onPageUpdated: context.onPageUpdated
          });
          resultText = JSON.stringify(specResult, null, 2);
          break;
        }

        case "find_apm": {
          const graphData = await resolveMcpGraph(context);
          const q = String(args.query || "").toLowerCase();
          const typeFilter = args.type ? String(args.type).trim().toLowerCase() : "";

          const normalizeType = (t: string) => {
            const lower = t.toLowerCase();
            if (lower === "tjänst" || lower === "tjanst") return "service";
            if (lower === "förmåga" || lower === "formaga") return "capability";
            return lower;
          };

          const matches = (graphData.nodes || []).filter((item: any) => {
            const itemName = String(item.name || "").toLowerCase();
            const itemId = String(item.id || "").toLowerCase();
            const itemDesc = String(item.description || item.desc || "").toLowerCase();
            const itemType = String(item.type || "").toLowerCase();

            const queryMatch = !q || itemName.includes(q) || itemId.includes(q) || itemDesc.includes(q);
            const typeMatch = !typeFilter || normalizeType(itemType) === normalizeType(typeFilter) || itemType.includes(typeFilter);
            return queryMatch && typeMatch;
          });
          resultText = JSON.stringify(matches, null, 2);
          break;
        }

        case "compare_apm": {
          const activeBoards = await getActiveBoards(context);
          const board = activeBoards.find(
            b => b.id === args.boardId || b.name.toLowerCase() === String(args.boardId).toLowerCase()
          );
          if (!board) throw new Error(`Board '${args.boardId}' hittades inte.`);
          const page = args.pageId
            ? board.pages.find((p: any) => p.id === args.pageId || p.name.toLowerCase() === String(args.pageId).toLowerCase())
            : board.pages[0];
          if (!page) throw new Error("Flik hittades inte.");

          const graphData = await resolveMcpGraph(context);

          const apmIdToNodeMap = new Map<string, any>();
          (page.nodes || []).forEach((n: any) => {
            const ref = n.data?.reference || n.data?.apmId;
            if (ref) apmIdToNodeMap.set(ref, n);
          });

          const drawnPairs = new Set<string>();
          (page.edges || []).forEach((e: any) => {
            const src = page.nodes.find((n: any) => n.id === e.source);
            const tgt = page.nodes.find((n: any) => n.id === e.target);
            const srcRef = src?.data?.reference || src?.data?.apmId;
            const tgtRef = tgt?.data?.reference || tgt?.data?.apmId;
            if (srcRef && tgtRef) drawnPairs.add(`${srcRef}->${tgtRef}`);
          });

          const missing: any[] = [];
          const canonicalPairs = new Set<string>();
          (graphData.edges || []).forEach((r: any) => {
            canonicalPairs.add(`${r.sourceId}->${r.targetId}`);
            if (apmIdToNodeMap.has(r.sourceId) && apmIdToNodeMap.has(r.targetId)) {
              if (!drawnPairs.has(`${r.sourceId}->${r.targetId}`)) {
                const srcName = graphData.nodes.find((n: any) => n.id === r.sourceId)?.name || r.sourceId;
                const tgtName = graphData.nodes.find((n: any) => n.id === r.targetId)?.name || r.targetId;
                missing.push({
                  sourceApmId: r.sourceId,
                  targetApmId: r.targetId,
                  type: r.type,
                  label: resolveEdgeContract(r) || `${srcName} -> ${tgtName}`
                });
              }
            }
          });

          const sketchOnly = Array.from(drawnPairs).filter(pair => !canonicalPairs.has(pair));

          resultText = JSON.stringify({
            verifiedConnections: drawnPairs.size - sketchOnly.length,
            missingCanonicalRelations: missing,
            sketchOnlyRelations: sketchOnly,
            diffCount: missing.length + sketchOnly.length
          }, null, 2);
          break;
        }

        case "undo": {
          await getActiveBoards(context);
          const undoResult = await SpecBuilder.undo(args.changeId, context.boardsDb, context.db, {
            onPageUpdated: context.onPageUpdated
          });
          resultText = JSON.stringify(undoResult, null, 2);
          break;
        }

        case "propose_field_value": {
          if (!context.createProposal) {
            throw new Error("Förslags-API (createProposal) är inte aktiverat i denna MCP-kontext.");
          }
          const created = await context.createProposal({
            objectId: String(args.objectId),
            fieldName: String(args.fieldName),
            proposedValue: String(args.proposedValue),
            source: args.source ? String(args.source) : "MCP Agent",
            rationale: args.rationale ? String(args.rationale) : "Föreslaget via MCP propose_field_value",
            confidence: typeof args.confidence === "number" ? args.confidence : 85,
            agentSource: "MCP Agent (propose_field_value)"
          });
          resultText = JSON.stringify(created, null, 2);
          break;
        }

        case "validate_canvas_layout": {
          if (args.spec) {
            const validation = LayoutValidator.validate(args.spec);
            resultText = JSON.stringify(validation, null, 2);
            break;
          }
          const activeBoards = await getActiveBoards(context);
          const board = activeBoards.find(
            b => b.id === args.boardId || b.name.toLowerCase() === String(args.boardId).toLowerCase()
          );
          if (!board) throw new Error(`Board '${args.boardId}' hittades inte.`);
          const page = args.pageId
            ? board.pages.find((p: any) => p.id === args.pageId || p.name.toLowerCase() === String(args.pageId).toLowerCase())
            : board.pages[0];
          if (!page) throw new Error(`Flik '${args.pageId}' hittades inte.`);

          const isContainer = (type?: string) =>
            type === "groupNode" || type === "swimlaneNode" || type === "group" || type === "swimlane" || type === "stickyNode";
          const specFromPage: CanvasSpec = {
            board: board.name,
            page: { name: page.name },
            nodes: (page.nodes || [])
              .filter((n: any) => !isContainer(n.type))
              .map((n: any) => ({
                key: n.id,
                kind: n.type,
                name: n.data?.label || n.id,
                x: n.position?.x ?? 0,
                y: n.position?.y ?? 0,
                width: n.width || n.style?.width || 200,
                height: n.height || n.style?.height || 80
              })),
            edges: (page.edges || []).map((e: any) => ({
              from: e.source,
              to: e.target,
              kind: e.data?.relationType || e.kind || "association",
              label: e.data?.label || e.label || "",
              routing: e.data?.routing || "orthogonal",
              waypoints: e.data?.waypoints,
              anchors: [e.sourceHandle || "bottom", e.targetHandle || "top"]
            })) as any
          };

          const validation = LayoutValidator.validate(specFromPage);
          resultText = JSON.stringify(validation, null, 2);
          break;
        }

        case "auto_layout_canvas": {
          const activeBoards = await getActiveBoards(context);
          const board = activeBoards.find(
            b => b.id === args.boardId || b.name.toLowerCase() === String(args.boardId).toLowerCase()
          );
          if (!board) throw new Error(`Board '${args.boardId}' hittades inte.`);
          const page = args.pageId
            ? board.pages.find((p: any) => p.id === args.pageId || p.name.toLowerCase() === String(args.pageId).toLowerCase())
            : board.pages[0];
          if (!page) throw new Error(`Flik '${args.pageId}' hittades inte.`);

          const specToLayout: CanvasSpec = {
            board: board.name,
            boardId: board.id,
            folderId: board.folderId,
            page: {
              id: page.id,
              name: page.name,
              architectureState: page.architectureState,
              reviewStatus: page.reviewStatus
            },
            autoLayout: true,
            layoutDirection: args.direction || "TB",
            layoutOptions: {
              direction: args.direction || "TB",
              nodeSpacing: args.nodeSpacing,
              layerSpacing: args.layerSpacing
            },
            nodes: (page.nodes || []).map((n: any) => ({
              key: n.id,
              kind: n.type,
              name: n.data?.label || n.id,
              description: n.data?.description,
              apm: n.data?.reference,
              color: n.data?.color,
              width: n.width || n.style?.width,
              height: n.height || n.style?.height
            })),
            edges: (page.edges || []).map((e: any) => ({
              from: e.source,
              to: e.target,
              kind: e.data?.relationType || e.kind || "association",
              label: e.data?.label || e.label || ""
            }))
          };

          const graphData = await resolveMcpGraph(context);
          const specResult = await SpecBuilder.applySpec(specToLayout, context.boardsDb, context.db, {
            apmNodes: graphData.nodes,
            onPageUpdated: context.onPageUpdated
          });
          resultText = JSON.stringify(specResult, null, 2);
          break;
        }

        case "get_canvas_preview": {
          const activeBoards = await getActiveBoards(context);
          const board = activeBoards.find(
            b => b.id === args.boardId || b.name.toLowerCase() === String(args.boardId).toLowerCase()
          );
          if (!board) throw new Error(`Board '${args.boardId}' hittades inte.`);
          const page = args.pageId
            ? board.pages.find((p: any) => p.id === args.pageId || p.name.toLowerCase() === String(args.pageId).toLowerCase())
            : board.pages[0];
          if (!page) throw new Error(`Flik '${args.pageId}' hittades inte.`);

          const activeLensId = (args.lensId || page.defaultLens || "standard") as LensId;
          let lensEvaluation = undefined;
          if (activeLensId && activeLensId !== "standard") {
            const graph = await resolveMcpGraph(context);
            lensEvaluation = evaluatePageLens(page.nodes || [], page.edges || [], graph.nodes, graph.edges, {
              lensId: activeLensId,
              parameterId: args.parameterId || page.defaultLensParameterId,
              optionId: page.defaultLensOptionId
            });
          }

          const svg = generateCanvasSvg(page.nodes || [], page.edges || [], page.name || "Canvas Preview", {
            lensEvaluation
          });
          resultText = JSON.stringify({
            boardId: board.id,
            boardName: board.name,
            pageId: page.id,
            pageName: page.name,
            activeLens: activeLensId,
            nodesCount: page.nodes?.length || 0,
            edgesCount: page.edges?.length || 0,
            svgLength: svg.length,
            svg
          }, null, 2);
          break;
        }

        case "get_matrix": {
          const graph = await resolveMcpGraph(context);
          const matrix = buildCrossMatrix(graph.nodes, graph.edges, {
            preset: (args.preset || "app_x_capability") as MatrixPresetId,
            rowType: args.rowType,
            colType: args.colType,
            transpose: Boolean(args.transpose),
            gapsFirst: args.gapsFirst !== false,
            domainId: args.domainId
          });
          resultText = JSON.stringify(matrix, null, 2);
          break;
        }

        case "get_data_quality": {
          const graph = await resolveMcpGraph(context);
          const stewardship = buildStewardshipAndQualitySummary(graph.nodes, graph.edges, args.teamId);
          const lifecycle = buildLifecycleHorizonReport(graph.nodes, graph.edges);
          const infoMatrix = buildCrossMatrix(graph.nodes, graph.edges, { preset: "app_x_information" });
          const integrations = analyzeIntegrationsAndExternalFlows(graph.nodes, graph.edges);

          resultText = JSON.stringify({
            stewardship: {
              totalTracked: stewardship.totalTracked,
              confirmedCount: stewardship.confirmedCount,
              needsReviewCount: stewardship.needsReviewCount,
              unconfirmedCount: stewardship.unconfirmedCount,
              orphanObjects: stewardship.orphanObjects,
              byTeam: stewardship.byTeam
            },
            lifecycleGaps: {
              unknownVersionGaps: lifecycle.unknownVersionGaps,
              timeToReview: lifecycle.timeToReview.map(t => ({
                appId: t.appId,
                appName: t.appName,
                timeAction: t.timeAction,
                riskLevel: t.riskLevel,
                governingComponent: t.governingComponent
              })),
              alreadyExpiredCount: lifecycle.alreadyExpired.length
            },
            informationMasterAnomalies: infoMatrix.anomalies,
            externalPersonalDataFlows: integrations.externalPersonalDataFlows.map(f => ({
              id: f.id,
              name: f.name,
              counterpartOrgType: f.counterpartOrgType,
              dpaMissingWarning: f.dpaMissingWarning
            }))
          }, null, 2);
          break;
        }

        case "sync_component_eol": {
          const graph = await resolveMcpGraph(context);
          const synced = await syncEndOfLifeProducts(graph.nodes, args.slug);
          resultText = JSON.stringify(synced, null, 2);
          break;
        }

        case "list_initiatives": {
          resultText = JSON.stringify(listInitiatives(), null, 2);
          break;
        }

        case "list_intersections": {
          const graph = await resolveMcpGraph(context);
          resultText = JSON.stringify({ intersections: detectPortfolioIntersections(graph.nodes, graph.edges) }, null, 2);
          break;
        }

        case "get_initiative_overlap": {
          const graph = await resolveMcpGraph(context);
          resultText = JSON.stringify({ overlap: getInitiativeCapabilityOverlap(graph.nodes, graph.edges) }, null, 2);
          break;
        }

        case "get_derived_impact": {
          const graph = await resolveMcpGraph(context);
          const derived = getDerivedImpactBfs(args.initiativeId, graph.nodes, graph.edges, {
            maxHops: args.maxHops,
            optionId: args.optionId
          });
          resultText = JSON.stringify(derived, null, 2);
          break;
        }

        case "list_requirement_libraries": {
          resultText = JSON.stringify(listRequirementLibraryVersions(), null, 2);
          break;
        }

        case "get_requirements": {
          resultText = JSON.stringify(
            getRequirementsForVersion({
              versionNumber: args.versionNumber,
              area: args.area,
              deliveryForm: (args.deliveryForm ?? args.leveransform) as DeliveryForm | undefined,
              initiativeId: args.initiativeId
            }),
            null,
            2
          );
          break;
        }

        case "compare_requirement_versions": {
          resultText = JSON.stringify(compareRequirementVersions(Number(args.fromVersion), Number(args.toVersion)), null, 2);
          break;
        }

        case "list_proposals": {
          resultText = JSON.stringify(listStructuralProposals(args.status, args.batchId), null, 2);
          break;
        }

        case "propose_relation": {
          const kind = args.action === "TaBortRelation" ? "TaBortRelation" : "NyRelation";
          const res = submitStructuralProposalsBatch({
            batchId: args.batchId,
            batchTitle: args.batchTitle || "MCP Relationsförslag",
            agentSource: "MCP Agent",
            dryRun: Boolean(args.dryRun),
            items: [
              {
                proposalKind: kind,
                confidence: args.confidence ?? 85,
                rationale: args.rationale,
                targetEdgeId: args.targetEdgeId,
                edgePayload: kind === "NyRelation"
                  ? {
                      id: `edge-mcp-${Date.now()}`,
                      sourceId: args.sourceId,
                      targetId: args.targetId,
                      type: args.edgeType || "INTEGRATES",
                      coupling: args.coupling,
                      contract: args.contract ?? args.kontrakt,
                      kontrakt: args.contract ?? args.kontrakt
                    }
                  : undefined
              }
            ]
          });
          resultText = JSON.stringify(res, null, 2);
          break;
        }

        case "propose_object": {
          const res = submitStructuralProposalsBatch({
            batchId: args.batchId,
            batchTitle: args.batchTitle || "MCP Objektförslag",
            agentSource: "MCP Agent",
            dryRun: Boolean(args.dryRun),
            items: [
              {
                proposalKind: "NyttObjekt",
                confidence: args.confidence ?? 85,
                rationale: args.rationale,
                nodePayload: {
                  id: `node-mcp-${Date.now()}`,
                  type: args.type,
                  name: args.name,
                  description: args.description || ""
                }
              }
            ]
          });
          resultText = JSON.stringify(res, null, 2);
          break;
        }

        case "propose_impacts": {
          const res = submitStructuralProposalsBatch({
            batchId: args.batchId,
            batchTitle: args.batchTitle || `Påverkansförslag för ${args.initiativeId}`,
            agentSource: "MCP Impact Agent",
            dryRun: Boolean(args.dryRun),
            alsoAffectedLookup: findOtherInitiativesTouchingObject,
            items: (args.impacts || []).map((imp: any) => ({
              proposalKind: "Paverkan" as const,
              confidence: 88,
              rationale: imp.rationale || `Föreslagen påverkan (${imp.changeType})`,
              impactPayload: {
                initiativeId: args.initiativeId,
                objectId: imp.objectId,
                objectName: imp.objectName,
                objectType: imp.objectType || "Applikation",
                changeType: imp.changeType,
                changeCategories: imp.changeCategories,
                optionIds: imp.optionIds,
                replacesObjectId: imp.replacesObjectId
              }
            }))
          });
          resultText = JSON.stringify(res, null, 2);
          break;
        }

        case "set_lens": {
          const activeBoards = await getActiveBoards(context);
          const board = activeBoards.find(
            b => b.id === args.boardId || b.name.toLowerCase() === String(args.boardId).toLowerCase()
          );
          if (!board) throw new Error(`Board '${args.boardId}' hittades inte.`);
          const page = args.pageId
            ? board.pages.find((p: any) => p.id === args.pageId || p.name.toLowerCase() === String(args.pageId).toLowerCase())
            : board.pages[0];
          if (!page) throw new Error("Flik hittades inte.");

          page.defaultLens = args.lensId;
          page.defaultLensParameterId = args.parameterId || undefined;
          page.defaultLensOptionId = args.optionId || undefined;

          if (context.db) {
            try {
              await context.db.collection("boards").doc(board.id).set(JSON.parse(JSON.stringify(board)), { merge: true });
            } catch (e) {
              console.warn("[MCP set_lens] Firestore sync warning:", e);
            }
          }

          const graph = await resolveMcpGraph(context);
          const evalRes = evaluatePageLens(page.nodes || [], page.edges || [], graph.nodes, graph.edges, {
            lensId: args.lensId as LensId,
            parameterId: args.parameterId,
            optionId: args.optionId
          });
          resultText = JSON.stringify(evalRes, null, 2);
          break;
        }

        case "compare_pages": {
          const activeBoards = await getActiveBoards(context);
          const board = activeBoards.find(
            b => b.id === args.boardId || b.name.toLowerCase() === String(args.boardId).toLowerCase()
          );
          if (!board) throw new Error(`Board '${args.boardId}' hittades inte.`);
          const cmp = compareBoardPages(board, args.pageIds, Boolean(args.onlyDifferences));
          resultText = JSON.stringify(cmp, null, 2);
          break;
        }

        case "list_versions": {
          const activeBoards = await getActiveBoards(context);
          const board = activeBoards.find(
            b => b.id === args.boardId || b.name.toLowerCase() === String(args.boardId).toLowerCase()
          );
          if (!board) throw new Error(`Board '${args.boardId}' hittades inte.`);
          const page = args.pageId
            ? board.pages.find((p: any) => p.id === args.pageId || p.name.toLowerCase() === String(args.pageId).toLowerCase())
            : board.pages[0];
          if (!page) throw new Error("Flik hittades inte.");
          resultText = JSON.stringify({ versions: listPageVersions(board.id, page.id) }, null, 2);
          break;
        }

        case "save_version": {
          const activeBoards = await getActiveBoards(context);
          const board = activeBoards.find(
            b => b.id === args.boardId || b.name.toLowerCase() === String(args.boardId).toLowerCase()
          );
          if (!board) throw new Error(`Board '${args.boardId}' hittades inte.`);
          const page = args.pageId
            ? board.pages.find((p: any) => p.id === args.pageId || p.name.toLowerCase() === String(args.pageId).toLowerCase())
            : board.pages[0];
          if (!page) throw new Error("Flik hittades inte.");
          const snap = savePageVersion(board, page, { label: args.label, savedBy: args.savedBy || "MCP Agent" });
          resultText = JSON.stringify(snap, null, 2);
          break;
        }

        case "restore_version": {
          const activeBoards = await getActiveBoards(context);
          const board = activeBoards.find(
            b => b.id === args.boardId || b.name.toLowerCase() === String(args.boardId).toLowerCase()
          );
          if (!board) throw new Error(`Board '${args.boardId}' hittades inte.`);
          const page = args.pageId
            ? board.pages.find((p: any) => p.id === args.pageId || p.name.toLowerCase() === String(args.pageId).toLowerCase())
            : board.pages[0];
          if (!page) throw new Error("Flik hittades inte.");
          const snap = restorePageVersion(board, page, Number(args.versionNumber));
          if (context.db) {
            try {
              await context.db.collection("boards").doc(board.id).set(JSON.parse(JSON.stringify(board)), { merge: true });
            } catch {}
          }
          if (context.onPageUpdated) {
            context.onPageUpdated(board.id, page.id, page.nodes, page.edges);
          }
          resultText = JSON.stringify({ restored: true, versionNumber: snap.versionNumber, revision: page.revision }, null, 2);
          break;
        }

        case "diff_page": {
          const activeBoards = await getActiveBoards(context);
          const board = activeBoards.find(
            b => b.id === args.boardId || b.name.toLowerCase() === String(args.boardId).toLowerCase()
          );
          if (!board) throw new Error(`Board '${args.boardId}' hittades inte.`);
          const page = args.pageId
            ? board.pages.find((p: any) => p.id === args.pageId || p.name.toLowerCase() === String(args.pageId).toLowerCase())
            : board.pages[0];
          if (!page) throw new Error("Flik hittades inte.");

          let baseNodes: any[] = [];
          let baseEdges: any[] = [];
          let baseLabel = "Tom baslinje";

          if (args.againstVersion !== undefined) {
            const vers = listPageVersions(board.id, page.id);
            const v = vers.find(x => x.versionNumber === Number(args.againstVersion));
            if (!v) throw new Error(`Version v${args.againstVersion} hittades inte.`);
            baseNodes = v.nodes;
            baseEdges = v.edges;
            baseLabel = v.label;
          } else if (args.againstPageId) {
            const other = board.pages.find(
              (p: any) => p.id === args.againstPageId || p.name.toLowerCase() === String(args.againstPageId).toLowerCase()
            );
            if (!other) throw new Error(`Jämförelseflik '${args.againstPageId}' hittades inte.`);
            baseNodes = other.nodes || [];
            baseEdges = other.edges || [];
            baseLabel = other.name;
          } else {
            const vers = listPageVersions(board.id, page.id);
            if (vers.length > 0) {
              baseNodes = vers[0].nodes;
              baseEdges = vers[0].edges;
              baseLabel = vers[0].label;
            }
          }

          const diff = diffTwoNodeEdgeSets(
            board.id,
            page.id,
            baseLabel,
            baseNodes,
            baseEdges,
            page.name,
            page.nodes || [],
            page.edges || []
          );
          resultText = JSON.stringify(diff, null, 2);
          break;
        }

        case "delete_items": {
          const activeBoards = await getActiveBoards(context);
          const board = activeBoards.find(
            b => b.id === args.boardId || b.name.toLowerCase() === String(args.boardId).toLowerCase()
          );
          if (!board) throw new Error(`Board '${args.boardId}' hittades inte.`);
          const page = args.pageId
            ? board.pages.find((p: any) => p.id === args.pageId || p.name.toLowerCase() === String(args.pageId).toLowerCase())
            : board.pages[0];
          if (!page) throw new Error("Flik hittades inte.");
          if (page.reviewStatus === "reviewed") {
            throw new Error(`Fliken '${page.name}' är fastställd/låst och kan inte ändras.`);
          }
          if (args.baseRevision !== undefined && typeof page.revision === "number" && page.revision !== args.baseRevision) {
            throw new Error(`Revisionskonflikt: förväntade ${args.baseRevision}, men flikens revision är ${page.revision}.`);
          }
          const delRes = deletePageItems(page, { nodeIds: args.nodeIds, edgeIds: args.edgeIds });
          if (context.db) {
            try {
              await context.db.collection("boards").doc(board.id).set(JSON.parse(JSON.stringify(board)), { merge: true });
            } catch {}
          }
          if (context.onPageUpdated) {
            context.onPageUpdated(board.id, page.id, page.nodes, page.edges);
          }
          resultText = JSON.stringify({ success: true, ...delRes }, null, 2);
          break;
        }

        case "scan_ecosystem_horizon_changes": {
          const fallbackGraph = await resolveMcpGraph(context);
          const adapter: GraphStoreAdapter = context.graphStoreAdapter || {
            getGraph: async () => fallbackGraph,
            upsertNode: async n => n,
            deleteNode: async () => {},
            upsertEdge: async e => e,
            deleteEdge: async () => {}
          };
          const scanReport = await runEcosystemHorizonScan(adapter, {
            minSeverity: args.minSeverity,
            applyGovernanceEffects: args.applyGovernanceEffects !== false,
            customSignals: args.customSignals
          });
          resultText = JSON.stringify(scanReport, null, 2);
          break;
        }

        case "get_entra_sso_compliance": {
          const graph = await resolveMcpGraph(context);
          resultText = JSON.stringify(buildEntraSsoOverview(graph.nodes), null, 2);
          break;
        }

        case "ingest_entra_applications": {
          const fallbackGraph = await resolveMcpGraph(context);
          const adapter: GraphStoreAdapter = context.graphStoreAdapter || {
            getGraph: async () => fallbackGraph,
            upsertNode: async n => n,
            deleteNode: async () => {},
            upsertEdge: async e => e,
            deleteEdge: async () => {}
          };
          const entries = Array.isArray(args.entries) && args.entries.length > 0 ? args.entries : SAMPLE_ENTRA_APP_DUMP;
          const dryRun = args.dryRun !== undefined ? Boolean(args.dryRun) : true;
          const res = await ingestEntraApplications(adapter, entries, {
            dryRun,
            agentSource: args.agentSource || "MCP Entra Ingest"
          });
          resultText = JSON.stringify(res, null, 2);
          break;
        }

        case "scan_repo_versions": {
          const fallbackGraph = await resolveMcpGraph(context);
          const adapter: GraphStoreAdapter = context.graphStoreAdapter || {
            getGraph: async () => fallbackGraph,
            upsertNode: async n => n,
            deleteNode: async () => {},
            upsertEdge: async e => e,
            deleteEdge: async () => {}
          };
          const dryRun = args.dryRun !== undefined ? Boolean(args.dryRun) : true;
          const res = await scanAndIngestVersions(adapter, {
            targetObjectId: String(args.targetObjectId),
            artifacts: args.artifacts,
            cloudRuntime: args.cloudRuntime,
            dryRun
          });
          resultText = JSON.stringify(res, null, 2);
          break;
        }

        case "get_product_domain_portfolio": {
          const graph = await resolveMcpGraph(context);
          const res = buildProductDomainPortfolio(graph.nodes, graph.edges, {
            domainId: args.domainId ? String(args.domainId) : undefined,
            includeDescendants: args.includeDescendants !== false
          });
          resultText = JSON.stringify(res, null, 2);
          break;
        }

        case "get_cross_domain_seams": {
          const graph = await resolveMcpGraph(context);
          const res = buildCrossDomainSeamsAndOverlap(
            graph.nodes,
            graph.edges,
            args.domainId ? String(args.domainId) : undefined
          );
          resultText = JSON.stringify(res, null, 2);
          break;
        }

        case "get_procurement": {
          const graph = await resolveMcpGraph(context);
          if (args.procurementId) {
            resultText = JSON.stringify(getProcurementDetail(String(args.procurementId), graph.nodes), null, 2);
          } else {
            resultText = JSON.stringify(
              { procurements: listProcurements(args.initiativeId ? String(args.initiativeId) : undefined, graph.nodes) },
              null,
              2
            );
          }
          break;
        }

        case "propose_requirements": {
          const res = proposeRequirementsWithChecks({
            initiativeId: String(args.initiativeId),
            procurementId: args.procurementId ? String(args.procurementId) : undefined,
            dryRun: args.dryRun !== undefined ? Boolean(args.dryRun) : true,
            items: Array.isArray(args.items) ? args.items : []
          });
          resultText = JSON.stringify(res, null, 2);
          break;
        }

        case "propose_procurement_reviews": {
          const res = proposeProcurementReviewsForRoleChanges(String(args.initiativeId), {
            procurementId: args.procurementId ? String(args.procurementId) : undefined,
            dryRun: args.dryRun !== undefined ? Boolean(args.dryRun) : true
          });
          resultText = JSON.stringify(res, null, 2);
          break;
        }

        case "propose_candidate": {
          const res = proposeMarketCandidate({
            procurementId: String(args.procurementId),
            optionName: String(args.optionName),
            vendorName: String(args.vendorName),
            legalName: args.legalName ? String(args.legalName) : undefined,
            domain: String(args.vendorDomain ?? args.domain ?? ""),
            parentVendorId: args.parentVendorId ? String(args.parentVendorId) : undefined,
            infraOwnerId: args.infraOwnerId ? String(args.infraOwnerId) : undefined,
            productName: args.productName ? String(args.productName) : undefined,
            dryRun: args.dryRun !== undefined ? Boolean(args.dryRun) : true
          });
          resultText = JSON.stringify(res, null, 2);
          break;
        }

        case "propose_market_sounding":
        case "propose_sondering": {
          const res = proposeMarketCandidate({
            procurementId: String(args.procurementId),
            optionName: String(args.optionName),
            vendorName: String(args.vendorName),
            legalName: args.legalName ? String(args.legalName) : undefined,
            domain: String(args.vendorDomain ?? args.domain ?? ""),
            parentVendorId: args.parentVendorId ? String(args.parentVendorId) : undefined,
            infraOwnerId: args.infraOwnerId ? String(args.infraOwnerId) : undefined,
            assessments: Array.isArray(args.assessments) ? args.assessments : [],
            dryRun: args.dryRun !== undefined ? Boolean(args.dryRun) : true
          });
          resultText = JSON.stringify(res, null, 2);
          break;
        }

        case "get_decision_assessment": {
          const graph = await resolveMcpGraph(context);
          const matrix = buildDecisionComparisonMatrix(
            String(args.decisionOrProcId),
            graph.nodes,
            args.procurementId ? String(args.procurementId) : undefined
          );
          resultText = JSON.stringify(matrix, null, 2);
          break;
        }

        case "submit_decision_assessment": {
          const out = submitDecisionAssessments({
            decisionOrProcId: String(args.decisionOrProcId),
            optionId: String(args.optionId),
            actor: args.actor ? String(args.actor) : "MCP Bedömningsagent",
            dryRun: args.dryRun !== undefined ? Boolean(args.dryRun) : true,
            rows: Array.isArray(args.rows) ? args.rows : []
          });
          resultText = JSON.stringify(out, null, 2);
          break;
        }

        case "list_questions": {
          const graph = await resolveMcpGraph(context);
          const report = buildQuestionRegistryReport(graph.nodes, graph.edges, {
            personas: args.persona ? [String(args.persona)] : undefined,
            themeId: args.themeId ? String(args.themeId) : undefined
          });
          resultText = JSON.stringify(report, null, 2);
          break;
        }

        case "get_question_readiness": {
          const graph = await resolveMcpGraph(context);
          const det = getQuestionDetailById(String(args.questionId), graph.nodes, graph.edges);
          if (!det) throw new Error(`Fråga '${args.questionId}' hittades inte.`);
          resultText = JSON.stringify(det, null, 2);
          break;
        }

        case "get_data_quality_leverage": {
          const graph = await resolveMcpGraph(context);
          resultText = JSON.stringify(buildDataQualityAndLeverageReport(graph.nodes, graph.edges), null, 2);
          break;
        }

        case "get_contract_template": {
          if (args.objectType) {
            const tpl = getObjectContractTemplate(String(args.objectType));
            if (!tpl) throw new Error(`Okänd objekttyp '${args.objectType}'.`);
            resultText = JSON.stringify(tpl, null, 2);
          } else {
            resultText = JSON.stringify({ templates: listObjectContractTemplates() }, null, 2);
          }
          break;
        }

        default:
          return {
            jsonrpc: "2.0",
            id,
            error: { code: -32601, message: `Okänt MCP-verktyg: '${toolName}'.` }
          };
      }

      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [
            {
              type: "text",
              text: resultText
            }
          ]
        }
      };
    }

    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Okänd JSON-RPC metod: '${method}'.` }
    };
  } catch (err: any) {
    return {
      jsonrpc: "2.0",
      id,
      error: {
        code: -32000,
        message: err.message || "Ett internt serverfel inträffade vid MCP-körning."
      }
    };
  }
}
