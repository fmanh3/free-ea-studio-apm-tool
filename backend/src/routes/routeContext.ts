import { EAEdge, EANode, GraphStoreAdapter } from "../types/coreTypes";
import type { CreateFieldProposalInput, FieldProposalRecord } from "../services/proposalsEngine";

export interface DomainRouteContext {
  getActiveGraphData: () => Promise<{ nodes: EANode[]; edges: EAEdge[] }>;
  graphStoreAdapter: GraphStoreAdapter;
  nodeEnv?: string;
  firestoreDb?: any;
  fieldProposalsStore: FieldProposalRecord[];
  createProposalRecord: (input: CreateFieldProposalInput) => Promise<FieldProposalRecord>;
}
