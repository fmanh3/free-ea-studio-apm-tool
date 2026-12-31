import type { AppPermission } from "../../../shared";
import { MCP_TOOLS } from "./toolDefinitions";
import type { CanvasSpec } from "./specBuilder";
import { DatabaseUnavailableError, createRepositories, type SqlDatabase } from "../db";
import { generateDecoupledLandscape } from "../services/seedLandscape";
import type { WorkspaceBoardInput, WorkspaceBoardPage, WorkspaceCanvasEdge, WorkspaceCanvasNode } from "../services/eaWorkspaceEngine";
import type { EAEdge, EANode, GraphStoreAdapter } from "../types/coreTypes";

export { MCP_TOOLS };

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
    uri?: string;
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
    resources?: Array<{ uri: string; name: string; description: string; mimeType: string }>;
    contents?: Array<{ uri: string; mimeType: string; text: string }>;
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
  architectureState?: string;
  area?: string;
  artifacts?: unknown[];
  assessments?: unknown[];
  baseRevision?: number;
  expectedRevision?: number;
  batchId?: string;
  batchTitle?: string;
  boardId?: string;
  capabilityCategory?: string;
  changeId?: string;
  cloudRuntime?: unknown;
  colType?: string;
  confidence?: number;
  contract?: string;
  coupling?: number;
  coverageStatus?: string;
  customSignals?: unknown[];
  decisionOrProcId?: string;
  deliveryForm?: string;
  description?: string;
  direction?: "TB" | "BT" | "LR" | "RL";
  domain?: string;
  domainId?: string;
  dryRun?: boolean;
  edgeIds?: string[];
  edges?: unknown[];
  edgeType?: string;
  entries?: unknown[];
  evidenceLevel?: string;
  fieldName?: string;
  fromVersion?: string;
  gapsFirst?: boolean;
  impacts?: Array<Record<string, unknown>>;
  includeDescendants?: boolean;
  infraOwnerId?: string;
  initiativeId?: string;
  isDraft?: boolean;
  items?: unknown[];
  kontrakt?: string;
  label?: string;
  layerSpacing?: number;
  legalName?: string;
  lensId?: string;
  level?: number;
  leveransform?: string;
  maxHops?: number;
  minSeverity?: "Critical" | "High" | "Medium" | "Low";
  name?: string;
  nodeIds?: string[];
  nodes?: unknown[];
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
  perspective?: string;
  preset?: string;
  procurementId?: string;
  productName?: string;
  proposedValue?: string;
  q?: string;
  query?: string;
  questionId?: string;
  rationale?: string;
  reviewStatus?: string;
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
    evidenceLevel?: string;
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
  grantedPermissions?: ReadonlySet<AppPermission>;
}

export type McpToolHandler = (args: McpToolArgs, context: McpContext) => Promise<string>;

export function requireMcpSqlDb(context: McpContext): SqlDatabase {
  if (!context.sqlDb) {
    throw new DatabaseUnavailableError("PostgreSQL-databas är inte tillgänglig för MCP-verktyg (ADR 0004).");
  }
  return context.sqlDb;
}

export async function resolveMcpGraph(context: McpContext): Promise<{ nodes: EANode[]; edges: EAEdge[] }> {
  if (context.sqlDb || context.requireDatabase) {
    return createRepositories(requireMcpSqlDb(context)).graph.getGraph();
  }
  if (context.getGraph) {
    return await context.getGraph();
  }
  return generateDecoupledLandscape();
}

export async function getActiveBoards(context: McpContext): Promise<McpBoardRecord[]> {
  if (context.sqlDb || context.requireDatabase) {
    return createRepositories(requireMcpSqlDb(context)).workspace.listBoards();
  }
  return context.boardsDb || [];
}

export async function persistBoardRecord(context: McpContext, board: McpBoardRecord): Promise<void> {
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

export async function persistPageRecord(
  context: McpContext,
  boardId: string,
  page: WorkspaceBoardPage,
  options?: { expectedRevision?: number }
): Promise<WorkspaceBoardPage> {
  if (context.sqlDb || context.requireDatabase) {
    const pageExtras = page as WorkspaceBoardPage & {
      sortOrder?: number;
      description?: string;
      defaultLensParameterId?: string;
      defaultLensOptionId?: string;
      viewport?: { x: number; y: number; zoom: number };
    };
    const saved = await createRepositories(requireMcpSqlDb(context)).workspace.upsertBoardPage(
      {
        id: page.id,
        boardId,
        sortOrder: pageExtras.sortOrder,
        name: page.name,
        description: pageExtras.description,
        architectureState: page.architectureState,
        reviewStatus: page.reviewStatus,
        defaultLens: page.defaultLens,
        defaultLensParameterId: pageExtras.defaultLensParameterId,
        defaultLensOptionId: pageExtras.defaultLensOptionId,
        viewport: pageExtras.viewport,
        nodes: page.nodes,
        edges: page.edges
      },
      options
    );
    page.revision = saved.revision;
    return saved as unknown as WorkspaceBoardPage;
  }
  page.revision = (typeof page.revision === "number" ? page.revision : 0) + 1;
  return page;
}

export function getBoardPages(board: McpBoardRecord): WorkspaceBoardPage[] {
  return (Array.isArray(board.pages) ? board.pages : []) as WorkspaceBoardPage[];
}

export function resolveBoardAndPage(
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
