import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { AccessMode, AppPermission, PlannedMastershipTransitionDto } from "../../../shared";
import type { LlmProvider } from "../adapters/llmProvider";
import type { SqlDatabase } from "../db/database";
import type {
  CanvasEdgeRecord,
  CanvasNodeRecord,
  EAEdge,
  EANode,
  GraphStoreAdapter
} from "../types/coreTypes";
import type {
  ApplyDomainProposalInTx,
  CreateFieldProposalInput,
  FieldProposalRecord,
  SubmitStructuralBatchInput
} from "../services/proposalsEngine";
import type { UserSession } from "../services/securityEngine";

export type { CanvasEdgeRecord, CanvasNodeRecord };

export interface RequestAuthzContext {
  permissions: ReadonlySet<AppPermission>;
  permissionsList: AppPermission[];
  isRoot: boolean;
  accessMode: AccessMode;
}

export interface AuthenticatedRequest<P = Record<string, string>> extends Request<P> {
  user?: UserSession;
  authz?: RequestAuthzContext;
}

export function requirePermission<P = Record<string, string>>(permission: AppPermission): RequestHandler<P> {
  return (req: Request<P>, res: Response, next: NextFunction): void => {
    const authReq = req as unknown as AuthenticatedRequest<P>;
    if (!authReq.user) {
      res.status(401).json({ error: "Oauktoriserad. Vänligen logga in." });
      return;
    }
    if (authReq.authz?.isRoot || authReq.authz?.permissions.has(permission)) {
      next();
      return;
    }
    res.status(403).json({
      error: `Åtkomst nekad: behörigheten '${permission}' krävs för denna åtgärd.`,
      requiredPermission: permission
    });
  };
}

export function requireAnyPermission<P = Record<string, string>>(permissions: readonly AppPermission[]): RequestHandler<P> {
  return (req: Request<P>, res: Response, next: NextFunction): void => {
    const authReq = req as unknown as AuthenticatedRequest<P>;
    if (!authReq.user) {
      res.status(401).json({ error: "Oauktoriserad. Vänligen logga in." });
      return;
    }
    if (
      authReq.authz?.isRoot ||
      permissions.some(perm => authReq.authz?.permissions.has(perm))
    ) {
      next();
      return;
    }
    res.status(403).json({
      error: `Åtkomst nekad: någon av behörigheterna [${permissions.join(", ")}] krävs.`,
      requiredPermission: permissions[0]
    });
  };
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
  getActiveGraphData: () => Promise<{ nodes: EANode[]; edges: EAEdge[] }>;
  graphStoreAdapter: GraphStoreAdapter;
  upsertGraphNode?: (rawNode: EANode) => Promise<EANode>;
  nodeEnv?: string;
  createProposalRecord: (input: CreateFieldProposalInput) => Promise<FieldProposalRecord>;
  resolveAlsoAffectedLookup?: SubmitStructuralBatchInput["resolveAlsoAffectedLookup"];
  applyDomainProposalInTx?: ApplyDomainProposalInTx;
  getPlannedMastershipTransitions?: () => Promise<PlannedMastershipTransitionDto[]>;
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
  if (
    err &&
    typeof err === "object" &&
    "code" in err &&
    ((err as { code?: unknown }).code === "23505" ||
      (err as { code?: unknown }).code === "23503" ||
      (err as { code?: unknown }).code === "23001")
  ) {
    return 409;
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
  const conflictExtras =
    status === 409 &&
    err &&
    typeof err === "object" &&
    "expectedRevision" in err &&
    "actualRevision" in err
      ? {
          code: "OPTIMISTIC_LOCK_CONFLICT",
          expectedRevision: (err as { expectedRevision: number }).expectedRevision,
          actualRevision: (err as { actualRevision: number | null }).actualRevision
        }
      : {};
  res.status(status).json({
    error: err instanceof Error ? err.message : String(err),
    ...conflictExtras
  });
}
