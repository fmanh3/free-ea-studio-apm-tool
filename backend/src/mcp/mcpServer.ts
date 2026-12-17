import { AGENT_GUIDE, MODEL_GUIDE } from "./guides";
import { MCP_TOOLS } from "./toolDefinitions";
import { SpecBuilder, type CanvasSpec } from "./specBuilder";
import { LayoutValidator } from "./layoutValidator";
import { generateCanvasSvg } from "../canvasRenderer";
import {
  DatabaseUnavailableError,
  createRepositories,
  createSqlGraphStoreAdapter,
  type SqlDatabase
} from "../db";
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
  createDefaultInitiatives,
  findOtherInitiativesTouchingObject
} from "../services/initiativesEngine";
import {
  listRequirementLibraryVersions,
  getRequirementsForVersion,
  compareRequirementVersions,
  DeliveryForm
} from "../services/requirementsEngine";
import {
  buildStructuralProposalsBatch,
  createDefaultStructuralProposals,
  submitStructuralProposalsBatchInDb
} from "../services/proposalsEngine";
import { evaluatePageLens, LensId } from "../services/lensesEngine";
import {
  compareBoardPages,
  buildPageVersionSnapshot,
  applyPageVersionSnapshotToPage,
  diffTwoNodeEdgeSets,
  deletePageItems,
  type WorkspaceBoardInput,
  type WorkspaceBoardPage,
  type WorkspaceCanvasEdge,
  type WorkspaceCanvasNode
} from "../services/eaWorkspaceEngine";
import {
  runEcosystemHorizonScanInDb,
  type HorizonSeverity,
  type RawEcosystemSignal
} from "../services/horizonEngine";
import {
  buildEntraSsoOverview,
  ingestEntraApplications,
  SAMPLE_ENTRA_APP_DUMP,
  type EntraAppDumpEntry
} from "../services/entraIngestEngine";
import {
  scanAndIngestVersions,
  type CloudRuntimeSpecInput,
  type ManifestArtifactInput
} from "../services/versionDiscoveryEngine";
import {
  buildProductDomainPortfolio,
  buildCrossDomainSeamsAndOverlap
} from "../services/productDomainEngine";
import {
  listProcurements,
  getProcurementDetail,
  prepareRequirementProposalInput,
  proposeRequirementsWithChecksInDb,
  proposeProcurementReviewsForRoleChangesInDb,
  buildMarketCandidateProposalInput,
  proposeMarketCandidateInDb
} from "../services/procurementEngine";
import {
  buildDecisionComparisonMatrix,
  createDefaultAssessments,
  applyDecisionAssessmentsSubmission,
  findProcurementAndDecision,
  submitDecisionAssessmentsInDb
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

export type McpBoardRecord = WorkspaceBoardInput & {
  folderId?: string | null;
  description?: string;
  revision?: number;
};

export interface McpJsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: {
    name?: string;
    arguments?: McpToolArgs;
    [key: string]: unknown;
  };
}

export interface McpJsonRpcResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: {
    protocolVersion?: string;
    capabilities?: Record<string, unknown>;
    serverInfo?: { name: string; version: string };
    tools?: typeof MCP_TOOLS;
    prompts?: Array<{ name: string; description: string }>;
    messages?: Array<{ role: string; content: { type: string; text: string } }>;
    content?: Array<{ type: string; text: string }>;
    [key: string]: unknown;
  };
  error?: { code: number; message: string; data?: { statusCode: number } };
}

export interface McpToolArgs {
  action?: string;
  actor?: string;
  againstPageId?: string;
  againstVersion?: number | string;
  agentSource?: string;
  applyGovernanceEffects?: boolean;
  area?: string;
  artifacts?: unknown[];
  assessments?: unknown[];
  baseRevision?: number;
  batchId?: string;
  batchTitle?: string;
  boardId?: string;
  changeId?: string;
  cloudRuntime?: unknown;
  colType?: string;
  confidence?: number;
  contract?: string;
  coupling?: number;
  customSignals?: unknown[];
  decisionOrProcId?: string;
  deliveryForm?: string;
  description?: string;
  direction?: "TB" | "BT" | "LR" | "RL";
  domain?: string;
  domainId?: string;
  dryRun?: boolean;
  edgeIds?: string[];
  edgeType?: string;
  entries?: unknown[];
  fieldName?: string;
  fromVersion?: string;
  gapsFirst?: boolean;
  impacts?: Array<Record<string, unknown>>;
  includeDescendants?: boolean;
  infraOwnerId?: string;
  initiativeId?: string;
  items?: unknown[];
  kontrakt?: string;
  label?: string;
  layerSpacing?: number;
  legalName?: string;
  lensId?: string;
  leveransform?: string;
  maxHops?: number;
  minSeverity?: "Critical" | "High" | "Medium" | "Low";
  name?: string;
  nodeIds?: string[];
  nodeSpacing?: number;
  objectId?: string;
  objectType?: string;
  onlyDifferences?: boolean;
  optionId?: string;
  optionName?: string;
  pageId?: string;
  pageIds?: string[];
  parameterId?: string;
  parentVendorId?: string;
  persona?: string;
  preset?: string;
  procurementId?: string;
  productName?: string;
  proposedValue?: string;
  query?: string;
  questionId?: string;
  rationale?: string;
  rows?: unknown[];
  rowType?: string;
  savedBy?: string;
  slug?: string;
  source?: string;
  sourceId?: string;
  spec?: CanvasSpec;
  status?: string;
  targetEdgeId?: string;
  targetId?: string;
  targetObjectId?: string;
  teamId?: string;
  themeId?: string;
  toVersion?: string;
  transpose?: boolean;
  type?: string;
  vendorDomain?: string;
  vendorName?: string;
  versionNumber?: number | string;
  [key: string]: unknown;
}

export interface McpContext {
  sqlDb?: SqlDatabase;
  requireDatabase?: boolean;
  boardsDb?: McpBoardRecord[];
  db?: unknown;
  getGraph?: () => Promise<{ nodes: EANode[]; edges: EAEdge[] }>;
  graphStoreAdapter?: GraphStoreAdapter;
  createProposal?: (proposal: {
    objectId: string;
    fieldName: string;
    proposedValue: string;
    source?: string;
    rationale?: string;
    confidence?: number;
    agentSource?: string;
  }) => Promise<unknown>;
  onPageUpdated?: (
    boardId: string,
    pageId: string,
    nodes: WorkspaceCanvasNode[],
    edges: WorkspaceCanvasEdge[]
  ) => void;
}

export { MCP_TOOLS };

function requireMcpSqlDb(context: McpContext): SqlDatabase {
  if (!context.sqlDb) {
    throw new DatabaseUnavailableError("PostgreSQL-databas är inte tillgänglig för MCP-verktyg (ADR 0004).");
  }
  return context.sqlDb;
}

async function resolveMcpGraph(context: McpContext): Promise<{ nodes: EANode[]; edges: EAEdge[] }> {
  if (context.sqlDb || context.requireDatabase) {
    return createRepositories(requireMcpSqlDb(context)).graph.getGraph();
  }
  if (context.getGraph) {
    return await context.getGraph();
  }
  return generateDecoupledLandscape();
}

async function getActiveBoards(context: McpContext): Promise<McpBoardRecord[]> {
  if (context.sqlDb || context.requireDatabase) {
    return createRepositories(requireMcpSqlDb(context)).workspace.listBoards();
  }
  return context.boardsDb || [];
}

async function persistBoardRecord(context: McpContext, board: McpBoardRecord): Promise<void> {
  if (context.sqlDb || context.requireDatabase) {
    const saved = await createRepositories(requireMcpSqlDb(context)).workspace.upsertBoard({
      id: board.id,
      folderId: board.folderId ?? undefined,
      name: board.name,
      description: board.description ?? "",
      pages: Array.isArray(board.pages) ? board.pages : []
    });
    board.revision = saved.revision;
  }
}

function getBoardPages(board: McpBoardRecord): WorkspaceBoardPage[] {
  return (Array.isArray(board.pages) ? board.pages : []) as WorkspaceBoardPage[];
}

function resolveBoardAndPage(
  boards: McpBoardRecord[],
  boardIdOrName: unknown,
  pageIdOrName?: unknown
): { board: McpBoardRecord; page: WorkspaceBoardPage } {
  const boardQuery = String(boardIdOrName ?? "");
  const board = boards.find(
    b => b.id === boardQuery || b.name.toLowerCase() === boardQuery.toLowerCase()
  );
  if (!board) throw new Error(`Board '${boardQuery}' hittades inte.`);
  const pages = getBoardPages(board);
  const page = pageIdOrName
    ? pages.find(
        p => p.id === String(pageIdOrName) || p.name.toLowerCase() === String(pageIdOrName).toLowerCase()
      )
    : pages[0];
  if (!page) throw new Error(`Flik '${String(pageIdOrName ?? "")}' hittades inte på tavlan '${board.name}'.`);
  return { board, page };
}

export async function handleMcpJsonRpc(
  body: McpJsonRpcRequest,
  context: McpContext
): Promise<McpJsonRpcResponse> {
  const { jsonrpc, method, params } = body;
  const id = body.id ?? null;

  if (jsonrpc !== "2.0") {
    return {
      jsonrpc: "2.0",
      id,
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
      const args: McpToolArgs = params?.arguments || {};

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
            pages: getBoardPages(b).map(p => ({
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
          const { board, page } = resolveBoardAndPage(activeBoards, args.boardId, args.pageId);
          resultText = JSON.stringify({ boardId: board.id, boardName: board.name, ...page }, null, 2);
          break;
        }

        case "describe_page": {
          const activeBoards = await getActiveBoards(context);
          const { board, page } = resolveBoardAndPage(activeBoards, args.boardId, args.pageId);

          const nodeSummary = (page.nodes || [])
            .map(n => `• [${n.type || "node"}] ${n.data?.label || "Namnlös"} ${n.data?.reference ? "(APM-knuten: " + n.data.reference + ")" : ""}`)
            .join("\n");
          const edgeSummary = (page.edges || [])
            .map(e => `• ${e.source} -> ${e.target} (${e.data?.relationType || "association"}${e.data?.label ? ": " + e.data.label : ""})`)
            .join("\n");

          resultText = `Flik: ${page.name} (Status: ${page.architectureState || "target"} / ${page.reviewStatus || "draft"})\nTavla: ${board.name}\n\nElement (${page.nodes?.length || 0}):\n${nodeSummary || "Inga element"}\n\nKopplingar (${page.edges?.length || 0}):\n${edgeSummary || "Inga kopplingar"}`;
          break;
        }

        case "apply_spec": {
          const activeBoards = await getActiveBoards(context);
          const graphData = await resolveMcpGraph(context);
          const spec: CanvasSpec = args.spec || (args as unknown as CanvasSpec);
          const specResult = await SpecBuilder.applySpec(spec, activeBoards, undefined, {
            apmNodes: graphData.nodes,
            onPageUpdated: context.onPageUpdated,
            persistBoard: board => persistBoardRecord(context, board)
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

          const matches = (graphData.nodes || []).filter(item => {
            const itemName = String(item.name || "").toLowerCase();
            const itemId = String(item.id || "").toLowerCase();
            const itemDesc = String(item.description || (item as { desc?: string }).desc || "").toLowerCase();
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
          const { page } = resolveBoardAndPage(activeBoards, args.boardId, args.pageId);
          const graphData = await resolveMcpGraph(context);

          const apmIdToNodeMap = new Map<string, WorkspaceCanvasNode>();
          (page.nodes || []).forEach(n => {
            const ref = n.data?.reference || n.data?.apmId;
            if (ref) apmIdToNodeMap.set(String(ref), n);
          });

          const drawnPairs = new Set<string>();
          (page.edges || []).forEach(e => {
            const src = (page.nodes || []).find(n => n.id === e.source);
            const tgt = (page.nodes || []).find(n => n.id === e.target);
            const srcRef = src?.data?.reference || src?.data?.apmId;
            const tgtRef = tgt?.data?.reference || tgt?.data?.apmId;
            if (srcRef && tgtRef) drawnPairs.add(`${srcRef}->${tgtRef}`);
          });

          const missing: Array<{ sourceApmId: string; targetApmId: string; type: string; label: string }> = [];
          const canonicalPairs = new Set<string>();
          (graphData.edges || []).forEach(r => {
            canonicalPairs.add(`${r.sourceId}->${r.targetId}`);
            if (apmIdToNodeMap.has(r.sourceId) && apmIdToNodeMap.has(r.targetId)) {
              if (!drawnPairs.has(`${r.sourceId}->${r.targetId}`)) {
                const srcName = graphData.nodes.find(n => n.id === r.sourceId)?.name || r.sourceId;
                const tgtName = graphData.nodes.find(n => n.id === r.targetId)?.name || r.targetId;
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
          const activeBoards = await getActiveBoards(context);
          const undoResult = await SpecBuilder.undo(String(args.changeId || ""), activeBoards, undefined, {
            onPageUpdated: context.onPageUpdated,
            persistBoard: board => persistBoardRecord(context, board)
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
            const validation = LayoutValidator.validate(args.spec as CanvasSpec);
            resultText = JSON.stringify(validation, null, 2);
            break;
          }
          const activeBoards = await getActiveBoards(context);
          const { board, page } = resolveBoardAndPage(activeBoards, args.boardId, args.pageId);

          const isContainer = (type?: string) =>
            type === "groupNode" || type === "swimlaneNode" || type === "group" || type === "swimlane" || type === "stickyNode";
          const specFromPage: CanvasSpec = {
            board: board.name,
            page: { name: page.name },
            nodes: (page.nodes || [])
              .filter(n => !isContainer(n.type))
              .map(n => ({
                key: n.id,
                kind: n.type || "application",
                name: String(n.data?.label || n.id),
                x: n.position?.x ?? 0,
                y: n.position?.y ?? 0,
                width: Number(n.width || n.style?.width || 200),
                height: Number(n.height || n.style?.height || 80)
              })),
            edges: (page.edges || []).map(e => ({
              from: e.source,
              to: e.target,
              kind: String(e.data?.relationType || e.kind || "association"),
              label: String(e.data?.label || e.label || ""),
              routing: (e.data?.routing as "orthogonal" | "smooth" | "straight" | undefined) || "orthogonal",
              anchors: [e.sourceHandle || "bottom", e.targetHandle || "top"] as [string, string]
            }))
          };

          const validation = LayoutValidator.validate(specFromPage);
          resultText = JSON.stringify(validation, null, 2);
          break;
        }

        case "auto_layout_canvas": {
          const activeBoards = await getActiveBoards(context);
          const { board, page } = resolveBoardAndPage(activeBoards, args.boardId, args.pageId);

          const specToLayout: CanvasSpec = {
            board: board.name,
            boardId: board.id,
            folderId: board.folderId ?? undefined,
            page: {
              id: page.id,
              name: page.name,
              architectureState: page.architectureState as "current" | "transition" | "target" | undefined,
              reviewStatus: page.reviewStatus as "draft" | "review" | "reviewed" | undefined
            },
            autoLayout: true,
            layoutDirection: args.direction || "TB",
            layoutOptions: {
              direction: args.direction || "TB",
              nodeSpacing: args.nodeSpacing,
              layerSpacing: args.layerSpacing
            },
            nodes: (page.nodes || []).map(n => ({
              key: n.id,
              kind: n.type || "application",
              name: String(n.data?.label || n.id),
              description: typeof n.data?.description === "string" ? n.data.description : undefined,
              apm: typeof n.data?.reference === "string" ? n.data.reference : undefined,
              color: typeof n.data?.color === "string" ? n.data.color : undefined,
              width: typeof (n.width || n.style?.width) === "number" ? Number(n.width || n.style?.width) : undefined,
              height: typeof (n.height || n.style?.height) === "number" ? Number(n.height || n.style?.height) : undefined
            })),
            edges: (page.edges || []).map(e => ({
              from: e.source,
              to: e.target,
              kind: String(e.data?.relationType || e.kind || "association"),
              label: String(e.data?.label || e.label || "")
            }))
          };

          const graphData = await resolveMcpGraph(context);
          const activeBoardsList = await getActiveBoards(context);
          const specResult = await SpecBuilder.applySpec(specToLayout, activeBoardsList, undefined, {
            apmNodes: graphData.nodes,
            onPageUpdated: context.onPageUpdated,
            persistBoard: board => persistBoardRecord(context, board)
          });
          resultText = JSON.stringify(specResult, null, 2);
          break;
        }

        case "get_canvas_preview": {
          const activeBoards = await getActiveBoards(context);
          const { board, page } = resolveBoardAndPage(activeBoards, args.boardId, args.pageId);
          const pageExtras = page as WorkspaceBoardPage & {
            defaultLensParameterId?: string;
            defaultLensOptionId?: string;
          };

          const activeLensId = (args.lensId || page.defaultLens || "standard") as LensId;
          let lensEvaluation = undefined;
          if (activeLensId && activeLensId !== "standard") {
            const graph = await resolveMcpGraph(context);
            const repos = context.sqlDb ? createRepositories(context.sqlDb) : null;
            const [inits, versions, bindings] = repos
              ? await Promise.all([
                  repos.transformation.listInitiatives().then(list => list.map(i => i.record)),
                  repos.portfolio.listComponentVersions(),
                  repos.portfolio.listReplacements()
                ])
              : [undefined, undefined, undefined];
            lensEvaluation = evaluatePageLens(page.nodes || [], page.edges || [], graph.nodes, graph.edges, {
              lensId: activeLensId,
              parameterId: args.parameterId || pageExtras.defaultLensParameterId,
              optionId: pageExtras.defaultLensOptionId,
              initiatives: inits,
              versions,
              bindings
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
          const repos = context.sqlDb ? createRepositories(context.sqlDb) : null;
          const [versions, bindings] = repos
            ? await Promise.all([repos.portfolio.listComponentVersions(), repos.portfolio.listReplacements()])
            : [undefined, undefined];
          const matrix = buildCrossMatrix(graph.nodes, graph.edges, {
            preset: (args.preset || "app_x_capability") as MatrixPresetId,
            rowType: args.rowType,
            colType: args.colType,
            transpose: Boolean(args.transpose),
            gapsFirst: args.gapsFirst !== false,
            domainId: args.domainId,
            versions,
            bindings
          });
          resultText = JSON.stringify(matrix, null, 2);
          break;
        }

        case "get_data_quality": {
          const graph = await resolveMcpGraph(context);
          const repos = context.sqlDb ? createRepositories(context.sqlDb) : null;
          const [versions, bindings] = repos
            ? await Promise.all([repos.portfolio.listComponentVersions(), repos.portfolio.listReplacements()])
            : [undefined, undefined];
          const stewardship = buildStewardshipAndQualitySummary(graph.nodes, graph.edges, args.teamId, {
            versions,
            bindings
          });
          const lifecycle = buildLifecycleHorizonReport(graph.nodes, graph.edges, new Date(), versions, bindings);
          const infoMatrix = buildCrossMatrix(graph.nodes, graph.edges, {
            preset: "app_x_information",
            versions,
            bindings
          });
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
          const repos = context.sqlDb ? createRepositories(context.sqlDb) : null;
          const existingVersions = repos ? await repos.portfolio.listComponentVersions() : undefined;
          const synced = await syncEndOfLifeProducts(graph.nodes, args.slug, existingVersions);
          if (repos && synced.updatedCount > 0) {
            await repos.portfolio.upsertComponentVersionsBatch(synced.versions);
          }
          resultText = JSON.stringify(synced, null, 2);
          break;
        }

        case "list_initiatives": {
          const inits = context.sqlDb
            ? (await createRepositories(context.sqlDb).transformation.listInitiatives()).map(i => i.record)
            : undefined;
          resultText = JSON.stringify(listInitiatives(undefined, inits), null, 2);
          break;
        }

        case "list_intersections": {
          const graph = await resolveMcpGraph(context);
          const inits = context.sqlDb
            ? (await createRepositories(context.sqlDb).transformation.listInitiatives()).map(i => i.record)
            : undefined;
          resultText = JSON.stringify(
            { intersections: detectPortfolioIntersections(graph.nodes, graph.edges, inits) },
            null,
            2
          );
          break;
        }

        case "get_initiative_overlap": {
          const graph = await resolveMcpGraph(context);
          const inits = context.sqlDb
            ? (await createRepositories(context.sqlDb).transformation.listInitiatives()).map(i => i.record)
            : undefined;
          resultText = JSON.stringify(
            { overlap: getInitiativeCapabilityOverlap(graph.nodes, graph.edges, inits) },
            null,
            2
          );
          break;
        }

        case "get_derived_impact": {
          const graph = await resolveMcpGraph(context);
          const inits = context.sqlDb
            ? (await createRepositories(context.sqlDb).transformation.listInitiatives()).map(i => i.record)
            : undefined;
          const derived = getDerivedImpactBfs(
            String(args.initiativeId || ""),
            graph.nodes,
            graph.edges,
            {
              maxHops: args.maxHops !== undefined ? Number(args.maxHops) : undefined,
              optionId: args.optionId ? String(args.optionId) : undefined
            },
            inits
          );
          resultText = JSON.stringify(derived, null, 2);
          break;
        }

        case "list_requirement_libraries": {
          const versions = context.sqlDb
            ? await createRepositories(context.sqlDb).transformation.listRequirementLibraryVersions()
            : undefined;
          resultText = JSON.stringify(
            listRequirementLibraryVersions(versions && versions.length > 0 ? versions : undefined),
            null,
            2
          );
          break;
        }

        case "get_requirements": {
          const repos = context.sqlDb ? createRepositories(context.sqlDb) : null;
          const [versions, custom] = repos
            ? await Promise.all([
                repos.transformation.listRequirementLibraryVersions(),
                repos.transformation.listCustomRequirements()
              ])
            : [undefined, undefined];
          resultText = JSON.stringify(
            getRequirementsForVersion(
              {
                versionNumber: args.versionNumber !== undefined ? Number(args.versionNumber) : undefined,
                area: args.area ? String(args.area) : undefined,
                deliveryForm: (args.deliveryForm ?? args.leveransform) as DeliveryForm | undefined,
                initiativeId: args.initiativeId ? String(args.initiativeId) : undefined
              },
              versions && versions.length > 0 ? versions : undefined,
              custom
            ),
            null,
            2
          );
          break;
        }

        case "compare_requirement_versions": {
          const versions = context.sqlDb
            ? await createRepositories(context.sqlDb).transformation.listRequirementLibraryVersions()
            : undefined;
          resultText = JSON.stringify(
            compareRequirementVersions(
              Number(args.fromVersion),
              Number(args.toVersion),
              versions && versions.length > 0 ? versions : undefined
            ),
            null,
            2
          );
          break;
        }

        case "list_proposals": {
          if (context.sqlDb || context.requireDatabase) {
            const repos = createRepositories(requireMcpSqlDb(context));
            const allEntries = await repos.governance.listProposals({
              category: "structural",
              status:
                args.status === "pending" || args.status === "accepted" || args.status === "rejected"
                  ? args.status
                  : undefined
            });
            const entries = args.batchId
              ? allEntries.filter(e => e.category === "structural" && e.record.batchId === args.batchId)
              : allEntries;
            const ignored = await repos.governance.listIgnoredDedupKeys();
            resultText = JSON.stringify(
              {
                proposals: entries.map(e => e.record),
                ignoredKeys: ignored.map(dedupKey => ({ dedupKey }))
              },
              null,
              2
            );
          } else {
            resultText = JSON.stringify(
              { proposals: createDefaultStructuralProposals(), ignoredKeys: [] },
              null,
              2
            );
          }
          break;
        }

        case "propose_relation": {
          const kind = args.action === "TaBortRelation" ? "TaBortRelation" : "NyRelation";
          const batchInput = {
            batchId: args.batchId,
            batchTitle: args.batchTitle || "MCP Relationsförslag",
            agentSource: "MCP Agent",
            dryRun: Boolean(args.dryRun),
            items: [
              {
                proposalKind: kind as "NyRelation" | "TaBortRelation",
                confidence: args.confidence !== undefined ? Number(args.confidence) : 85,
                rationale: String(args.rationale || "MCP-förslag"),
                targetEdgeId: args.targetEdgeId ? String(args.targetEdgeId) : undefined,
                edgePayload:
                  kind === "NyRelation"
                    ? {
                        id: `edge-mcp-${Date.now()}`,
                        sourceId: String(args.sourceId || ""),
                        targetId: String(args.targetId || ""),
                        type: (args.edgeType ? String(args.edgeType) : "INTEGRATES") as EAEdge["type"],
                        coupling: args.coupling !== undefined ? Number(args.coupling) : undefined,
                        contract: (args.contract ?? args.kontrakt) as EAEdge["contract"],
                        kontrakt: (args.contract ?? args.kontrakt) as EAEdge["kontrakt"]
                      }
                    : undefined
              }
            ]
          };
          const res =
            context.sqlDb || context.requireDatabase
              ? await submitStructuralProposalsBatchInDb(requireMcpSqlDb(context), batchInput)
              : buildStructuralProposalsBatch(batchInput);
          resultText = JSON.stringify(res, null, 2);
          break;
        }

        case "propose_object": {
          const batchInput = {
            batchId: args.batchId,
            batchTitle: args.batchTitle || "MCP Objektförslag",
            agentSource: "MCP Agent",
            dryRun: Boolean(args.dryRun),
            items: [
              {
                proposalKind: "NyttObjekt" as const,
                confidence: args.confidence !== undefined ? Number(args.confidence) : 85,
                rationale: String(args.rationale || "MCP-förslag"),
                nodePayload: {
                  id: `node-mcp-${Date.now()}`,
                  type: (args.type ? String(args.type) : "Applikation") as EANode["type"],
                  name: String(args.name || "Namnlöst objekt"),
                  description: args.description ? String(args.description) : ""
                }
              }
            ]
          };
          const res =
            context.sqlDb || context.requireDatabase
              ? await submitStructuralProposalsBatchInDb(requireMcpSqlDb(context), batchInput)
              : buildStructuralProposalsBatch(batchInput);
          resultText = JSON.stringify(res, null, 2);
          break;
        }

        case "propose_impacts": {
          const inits =
            context.sqlDb || context.requireDatabase
              ? (await createRepositories(requireMcpSqlDb(context)).transformation.listInitiatives()).map(
                  i => i.record
                )
              : createDefaultInitiatives();
          const batchInput = {
            batchId: args.batchId,
            batchTitle: args.batchTitle || `Påverkansförslag för ${args.initiativeId}`,
            agentSource: "MCP Impact Agent",
            dryRun: Boolean(args.dryRun),
            alsoAffectedLookup: (objId: string, excludeId: string) =>
              findOtherInitiativesTouchingObject(objId, excludeId, inits),
            items: (args.impacts || []).map((imp: Record<string, unknown>) => ({
              proposalKind: "Paverkan" as const,
              confidence: 88,
              rationale: String(imp.rationale || `Föreslagen påverkan (${String(imp.changeType || "")})`),
              impactPayload: {
                initiativeId: String(args.initiativeId || ""),
                objectId: String(imp.objectId || ""),
                objectName: String(imp.objectName || ""),
                objectType: String(imp.objectType || "Applikation"),
                changeType: String(imp.changeType || "Förändras") as
                  | "Införs"
                  | "Förändras"
                  | "Avvecklas"
                  | "Tar över"
                  | "Ej påverkad",
                changeCategories: imp.changeCategories as string[] | undefined,
                optionIds: imp.optionIds as string[] | undefined,
                replacesObjectId: imp.replacesObjectId as string | undefined
              }
            }))
          };
          const res = context.sqlDb
            ? await submitStructuralProposalsBatchInDb(context.sqlDb, batchInput)
            : buildStructuralProposalsBatch(batchInput);
          resultText = JSON.stringify(res, null, 2);
          break;
        }

        case "set_lens": {
          const activeBoards = await getActiveBoards(context);
          const { board, page } = resolveBoardAndPage(activeBoards, args.boardId, args.pageId);
          const mutablePage = page as WorkspaceBoardPage & {
            defaultLensParameterId?: string;
            defaultLensOptionId?: string;
          };

          mutablePage.defaultLens = args.lensId;
          mutablePage.defaultLensParameterId = args.parameterId || undefined;
          mutablePage.defaultLensOptionId = args.optionId || undefined;

          await persistBoardRecord(context, board);

          const graph = await resolveMcpGraph(context);
          const repos = context.sqlDb ? createRepositories(context.sqlDb) : null;
          const [inits, versions, bindings] = repos
            ? await Promise.all([
                repos.transformation.listInitiatives().then(l => l.map(i => i.record)),
                repos.portfolio.listComponentVersions(),
                repos.portfolio.listReplacements()
              ])
            : [undefined, undefined, undefined];
          const evalRes = evaluatePageLens(page.nodes || [], page.edges || [], graph.nodes, graph.edges, {
            lensId: args.lensId as LensId,
            parameterId: args.parameterId,
            optionId: args.optionId,
            initiatives: inits,
            versions,
            bindings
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
          const { board, page } = resolveBoardAndPage(activeBoards, args.boardId, args.pageId);
          const versions = context.sqlDb
            ? await createRepositories(context.sqlDb).workspace.listPageVersions(board.id, page.id)
            : [];
          resultText = JSON.stringify({ versions }, null, 2);
          break;
        }

        case "save_version": {
          const activeBoards = await getActiveBoards(context);
          const { board, page } = resolveBoardAndPage(activeBoards, args.boardId, args.pageId);
          const existingVersions = context.sqlDb
            ? await createRepositories(context.sqlDb).workspace.listPageVersions(board.id, page.id)
            : [];
          const snap = buildPageVersionSnapshot(
            board,
            page,
            existingVersions,
            { label: args.label, savedBy: args.savedBy || "MCP Agent" }
          );
          if (context.sqlDb || context.requireDatabase) {
            await createRepositories(requireMcpSqlDb(context)).workspace.savePageVersionSnapshot(snap);
          }
          resultText = JSON.stringify(snap, null, 2);
          break;
        }

        case "restore_version": {
          const activeBoards = await getActiveBoards(context);
          const { board, page } = resolveBoardAndPage(activeBoards, args.boardId, args.pageId);
          const snap =
            context.sqlDb || context.requireDatabase
              ? await createRepositories(requireMcpSqlDb(context)).workspace.getPageVersion(
                  board.id,
                  page.id,
                  Number(args.versionNumber)
                )
              : null;
          if (!snap) {
            throw new Error(`Version v${args.versionNumber} hittades inte för fliken '${page.name}'.`);
          }
          applyPageVersionSnapshotToPage(page, snap);
          await persistBoardRecord(context, board);
          if (context.onPageUpdated) {
            context.onPageUpdated(board.id, page.id, page.nodes || [], page.edges || []);
          }
          resultText = JSON.stringify({ restored: true, versionNumber: snap.versionNumber, revision: page.revision }, null, 2);
          break;
        }

        case "diff_page": {
          const activeBoards = await getActiveBoards(context);
          const { board, page } = resolveBoardAndPage(activeBoards, args.boardId, args.pageId);

          let baseNodes: WorkspaceCanvasNode[] = [];
          let baseEdges: WorkspaceCanvasEdge[] = [];
          let baseLabel = "Tom baslinje";

          const vers = context.sqlDb
            ? await createRepositories(context.sqlDb).workspace.listPageVersions(board.id, page.id)
            : [];

          if (args.againstVersion !== undefined) {
            const v = vers.find(x => x.versionNumber === Number(args.againstVersion));
            if (!v) throw new Error(`Version v${args.againstVersion} hittades inte.`);
            baseNodes = v.nodes;
            baseEdges = v.edges;
            baseLabel = v.label;
          } else if (args.againstPageId) {
            const other = getBoardPages(board).find(
              p => p.id === args.againstPageId || p.name.toLowerCase() === String(args.againstPageId).toLowerCase()
            );
            if (!other) throw new Error(`Jämförelseflik '${args.againstPageId}' hittades inte.`);
            baseNodes = other.nodes || [];
            baseEdges = other.edges || [];
            baseLabel = other.name;
          } else if (vers.length > 0) {
            baseNodes = vers[0].nodes;
            baseEdges = vers[0].edges;
            baseLabel = vers[0].label;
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
          const { board, page } = resolveBoardAndPage(activeBoards, args.boardId, args.pageId);
          if (page.reviewStatus === "reviewed") {
            throw new Error(`Fliken '${page.name}' är fastställd/låst och kan inte ändras.`);
          }
          if (args.baseRevision !== undefined && typeof page.revision === "number" && page.revision !== args.baseRevision) {
            throw new Error(`Revisionskonflikt: förväntade ${args.baseRevision}, men flikens revision är ${page.revision}.`);
          }
          const delRes = deletePageItems(page, { nodeIds: args.nodeIds, edgeIds: args.edgeIds });
          await persistBoardRecord(context, board);
          if (context.onPageUpdated) {
            context.onPageUpdated(board.id, page.id, page.nodes || [], page.edges || []);
          }
          resultText = JSON.stringify({ success: true, ...delRes }, null, 2);
          break;
        }

        case "scan_ecosystem_horizon_changes": {
          const scanReport = await runEcosystemHorizonScanInDb(requireMcpSqlDb(context), {
            minSeverity: args.minSeverity as HorizonSeverity | undefined,
            applyGovernanceEffects: args.applyGovernanceEffects !== false,
            customSignals: args.customSignals as RawEcosystemSignal[] | undefined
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
          const adapter: GraphStoreAdapter =
            context.graphStoreAdapter ||
            (context.sqlDb
              ? createSqlGraphStoreAdapter(context.sqlDb)
              : {
                  getGraph: async () => fallbackGraph,
                  upsertNode: async n => n,
                  deleteNode: async () => {},
                  upsertEdge: async e => e,
                  deleteEdge: async () => {}
                });
          const entries = (Array.isArray(args.entries) && args.entries.length > 0
            ? args.entries
            : SAMPLE_ENTRA_APP_DUMP) as EntraAppDumpEntry[];
          const dryRun = args.dryRun !== undefined ? Boolean(args.dryRun) : true;
          const res = await ingestEntraApplications(adapter, entries, {
            dryRun,
            agentSource: args.agentSource || "MCP Entra Ingest",
            sqlDb: context.sqlDb
          });
          resultText = JSON.stringify(res, null, 2);
          break;
        }

        case "scan_repo_versions": {
          const fallbackGraph = await resolveMcpGraph(context);
          const adapter: GraphStoreAdapter =
            context.graphStoreAdapter ||
            (context.sqlDb
              ? createSqlGraphStoreAdapter(context.sqlDb)
              : {
                  getGraph: async () => fallbackGraph,
                  upsertNode: async n => n,
                  deleteNode: async () => {},
                  upsertEdge: async e => e,
                  deleteEdge: async () => {}
                });
          const dryRun = args.dryRun !== undefined ? Boolean(args.dryRun) : true;
          const res = await scanAndIngestVersions(adapter, {
            targetObjectId: String(args.targetObjectId),
            artifacts: args.artifacts as ManifestArtifactInput[] | undefined,
            cloudRuntime: args.cloudRuntime as CloudRuntimeSpecInput | undefined,
            dryRun,
            sqlDb: context.sqlDb
          });
          resultText = JSON.stringify(res, null, 2);
          break;
        }

        case "get_product_domain_portfolio": {
          const graph = await resolveMcpGraph(context);
          const repos = context.sqlDb ? createRepositories(context.sqlDb) : null;
          const [inits, versions, bindings] = repos
            ? await Promise.all([
                repos.transformation.listInitiatives().then(l => l.map(i => i.record)),
                repos.portfolio.listComponentVersions(),
                repos.portfolio.listReplacements()
              ])
            : [undefined, undefined, undefined];
          const res = buildProductDomainPortfolio(graph.nodes, graph.edges, {
            domainId: args.domainId ? String(args.domainId) : undefined,
            includeDescendants: args.includeDescendants !== false,
            initiatives: inits,
            versions,
            bindings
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
          const repos = context.sqlDb ? createRepositories(context.sqlDb) : null;
          const [procs, inits, versions] = repos
            ? await Promise.all([
                repos.transformation.listProcurements().then(l => l.map(p => p.record)),
                repos.transformation.listInitiatives().then(l => l.map(i => i.record)),
                repos.transformation.listRequirementLibraryVersions()
              ])
            : [undefined, undefined, undefined];
          if (args.procurementId) {
            resultText = JSON.stringify(
              getProcurementDetail(
                String(args.procurementId),
                graph.nodes,
                procs,
                inits,
                versions && versions.length > 0 ? versions : undefined
              ),
              null,
              2
            );
          } else {
            resultText = JSON.stringify(
              {
                procurements: listProcurements(
                  args.initiativeId ? String(args.initiativeId) : undefined,
                  graph.nodes,
                  procs,
                  inits,
                  versions && versions.length > 0 ? versions : undefined
                )
              },
              null,
              2
            );
          }
          break;
        }

        case "propose_requirements": {
          const input = {
            initiativeId: String(args.initiativeId),
            procurementId: args.procurementId ? String(args.procurementId) : undefined,
            dryRun: args.dryRun !== undefined ? Boolean(args.dryRun) : true,
            items: (Array.isArray(args.items) ? args.items : []) as Parameters<
              typeof proposeRequirementsWithChecksInDb
            >[1]["items"]
          };
          if (context.sqlDb || context.requireDatabase) {
            const res = await proposeRequirementsWithChecksInDb(requireMcpSqlDb(context), input);
            resultText = JSON.stringify(res, null, 2);
          } else {
            const prep = prepareRequirementProposalInput(input);
            const batch = buildStructuralProposalsBatch({
              batchTitle: `Kravförslag: ${input.procurementId || input.initiativeId}`,
              agentSource: "Kravurval Agent",
              dryRun: input.dryRun,
              items: prep.proposalItems
            });
            resultText = JSON.stringify(
              {
                dryRun: input.dryRun,
                procurementId: input.procurementId,
                duplicateWarnings: prep.duplicateWarnings,
                versionAdvice: prep.versionNotice?.summaryText || "Upphandlingen använder senaste kravbiblioteksversion.",
                conflictGuardActive: Boolean(prep.guard?.conflictDeclared),
                batch
              },
              null,
              2
            );
          }
          break;
        }

        case "propose_procurement_reviews": {
          const initiativeId = String(args.initiativeId);
          const opts = {
            procurementId: args.procurementId ? String(args.procurementId) : undefined,
            dryRun: args.dryRun !== undefined ? Boolean(args.dryRun) : true
          };
          if (context.sqlDb || context.requireDatabase) {
            const res = await proposeProcurementReviewsForRoleChangesInDb(
              requireMcpSqlDb(context),
              initiativeId,
              opts
            );
            resultText = JSON.stringify(res, null, 2);
          } else {
            resultText = JSON.stringify({ dryRun: opts.dryRun, createdCount: 0, proposals: [] }, null, 2);
          }
          break;
        }

        case "propose_candidate": {
          const input = {
            procurementId: String(args.procurementId),
            optionName: String(args.optionName),
            vendorName: String(args.vendorName),
            legalName: args.legalName ? String(args.legalName) : undefined,
            domain: String(args.vendorDomain ?? args.domain ?? ""),
            parentVendorId: args.parentVendorId ? String(args.parentVendorId) : undefined,
            infraOwnerId: args.infraOwnerId ? String(args.infraOwnerId) : undefined,
            productName: args.productName ? String(args.productName) : undefined,
            dryRun: args.dryRun !== undefined ? Boolean(args.dryRun) : true
          };
          const res =
            context.sqlDb || context.requireDatabase
              ? await proposeMarketCandidateInDb(requireMcpSqlDb(context), input)
              : buildStructuralProposalsBatch(buildMarketCandidateProposalInput(input));
          resultText = JSON.stringify(res, null, 2);
          break;
        }

        case "propose_market_sounding":
        case "propose_sondering": {
          const input = {
            procurementId: String(args.procurementId),
            optionName: String(args.optionName),
            vendorName: String(args.vendorName),
            legalName: args.legalName ? String(args.legalName) : undefined,
            domain: String(args.vendorDomain ?? args.domain ?? ""),
            parentVendorId: args.parentVendorId ? String(args.parentVendorId) : undefined,
            infraOwnerId: args.infraOwnerId ? String(args.infraOwnerId) : undefined,
            assessments: (Array.isArray(args.assessments) ? args.assessments : []) as NonNullable<
              Parameters<typeof proposeMarketCandidateInDb>[1]["assessments"]
            >,
            dryRun: args.dryRun !== undefined ? Boolean(args.dryRun) : true
          };
          const res =
            context.sqlDb || context.requireDatabase
              ? await proposeMarketCandidateInDb(requireMcpSqlDb(context), input)
              : buildStructuralProposalsBatch(buildMarketCandidateProposalInput(input));
          resultText = JSON.stringify(res, null, 2);
          break;
        }

        case "get_decision_assessment": {
          const graph = await resolveMcpGraph(context);
          const repos = context.sqlDb ? createRepositories(context.sqlDb) : null;
          let procs;
          let inits;
          let assessments;
          if (repos) {
            const [pList, iList] = await Promise.all([
              repos.transformation.listProcurements(),
              repos.transformation.listInitiatives()
            ]);
            procs = pList.map(p => p.record);
            inits = iList.map(i => i.record);
            const target = findProcurementAndDecision(
              String(args.decisionOrProcId),
              args.procurementId ? String(args.procurementId) : undefined,
              procs
            );
            assessments = (await repos.transformation.listAssessmentsForProcurement(target.proc.id)).map(
              a => a.record
            );
          }
          const matrix = buildDecisionComparisonMatrix(
            String(args.decisionOrProcId),
            graph.nodes,
            args.procurementId ? String(args.procurementId) : undefined,
            procs,
            assessments,
            inits
          );
          resultText = JSON.stringify(matrix, null, 2);
          break;
        }

        case "submit_decision_assessment": {
          const input = {
            decisionOrProcId: String(args.decisionOrProcId),
            optionId: String(args.optionId),
            actor: args.actor ? String(args.actor) : "MCP Bedömningsagent",
            dryRun: args.dryRun !== undefined ? Boolean(args.dryRun) : true,
            rows: (Array.isArray(args.rows) ? args.rows : []) as Parameters<
              typeof submitDecisionAssessmentsInDb
            >[1]["rows"]
          };
          if (context.sqlDb || context.requireDatabase) {
            const out = await submitDecisionAssessmentsInDb(requireMcpSqlDb(context), input);
            resultText = JSON.stringify(out, null, 2);
          } else {
            const { proc, decision } = findProcurementAndDecision(input.decisionOrProcId);
            const out = applyDecisionAssessmentsSubmission(
              proc,
              decision,
              createDefaultAssessments(),
              input
            ).summary;
            resultText = JSON.stringify(out, null, 2);
          }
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
  } catch (err: unknown) {
    const errObj = err as { message?: string; statusCode?: number } | undefined;
    return {
      jsonrpc: "2.0",
      id: id ?? null,
      error: {
        code: -32000,
        message: errObj?.message || "Ett internt serverfel inträffade vid MCP-körning.",
        ...(typeof errObj?.statusCode === "number" ? { data: { statusCode: errObj.statusCode } } : {})
      }
    };
  }
}
