import type { Request, Response } from "express";
import type { LlmProvider } from "../adapters/llmProvider";
import type { DbRepositories, SqlDatabase } from "../db";
import type { EAEdge, EANode, GraphStoreAdapter } from "../types/coreTypes";
import type { CreateFieldProposalInput, FieldProposalRecord } from "../services/proposalsEngine";
import type { UserSession } from "../services/securityEngine";

export interface AuthenticatedRequest extends Request {
  user?: UserSession;
}

export interface CanvasNodeRecord {
  id: string;
  type?: string;
  name?: string;
  position?: { x: number; y: number };
  width?: number;
  height?: number;
  style?: Record<string, unknown>;
  data?: Record<string, unknown>;
}

export interface CanvasEdgeRecord {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
  type?: string;
  label?: string;
  markerEnd?: Record<string, unknown>;
  style?: Record<string, unknown>;
  data?: Record<string, unknown>;
}

export interface BoardPageRecord {
  id: string;
  name: string;
  description?: string;
  architectureState?: string;
  reviewStatus?: string;
  revision?: number;
  defaultLens?: string;
  defaultLensParameterId?: string;
  defaultLensOptionId?: string;
  nodes?: CanvasNodeRecord[];
  edges?: CanvasEdgeRecord[];
}

export type PushPageUpdateToYjs = (
  boardId: string,
  pageId: string,
  nodes: CanvasNodeRecord[],
  edges: CanvasEdgeRecord[]
) => void;

export interface DomainRouteContext {
  sqlDb?: SqlDatabase;
  requireDb: () => SqlDatabase;
  getRepos: () => DbRepositories;
  getActiveGraphData: () => Promise<{ nodes: EANode[]; edges: EAEdge[] }>;
  graphStoreAdapter: GraphStoreAdapter;
  upsertGraphNode?: (rawNode: EANode) => Promise<EANode>;
  nodeEnv?: string;
  createProposalRecord: (input: CreateFieldProposalInput) => Promise<FieldProposalRecord>;
  pushPageUpdateToYjs?: PushPageUpdateToYjs;
  llmProvider: LlmProvider;
}

export function resolveRouteErrorStatus(err: unknown, fallback = 500): number {
  if (
    err &&
    typeof err === "object" &&
    "statusCode" in err &&
    typeof (err as { statusCode?: unknown }).statusCode === "number"
  ) {
    return (err as { statusCode: number }).statusCode;
  }
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes("hittades inte")) return 404;
  return fallback;
}

export function sendRouteError(res: Response, err: unknown, label?: string, fallback = 500): void {
  const status = resolveRouteErrorStatus(err, fallback);
  if (status >= 500 && label) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    console.error(`[${label}] Error: ${rawMsg.replace(/[\r\n]/g, " ")}`);
  }
  res.status(status).json({
    error: err instanceof Error ? err.message : String(err)
  });
}
