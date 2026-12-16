import { EAEdge, EANode, GraphStoreAdapter } from "../types/coreTypes";

export interface DomainRouteContext {
  getActiveGraphData: () => Promise<{ nodes: EANode[]; edges: EAEdge[] }>;
  graphStoreAdapter: GraphStoreAdapter;
  nodeEnv?: string;
}
