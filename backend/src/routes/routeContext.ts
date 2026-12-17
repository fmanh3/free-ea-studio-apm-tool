import type { DbRepositories, SqlDatabase } from "../db";
import { EAEdge, EANode, GraphStoreAdapter } from "../types/coreTypes";
import type { CreateFieldProposalInput, FieldProposalRecord } from "../services/proposalsEngine";

export interface DomainRouteContext {
  sqlDb?: SqlDatabase;
  requireDb: () => SqlDatabase;
  getRepos: () => DbRepositories;
  getActiveGraphData: () => Promise<{ nodes: EANode[]; edges: EAEdge[] }>;
  graphStoreAdapter: GraphStoreAdapter;
  nodeEnv?: string;
  createProposalRecord: (input: CreateFieldProposalInput) => Promise<FieldProposalRecord>;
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
