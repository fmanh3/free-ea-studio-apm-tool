import { createContext, useContext } from "react";
import type { Dispatch, SetStateAction } from "react";
import type { ClientCalculatedSeam } from "./apmCoreTypes";
import type {
  ApmLensTabId,
  CopilotMessage,
  EAEdge,
  EANode,
  ScenarioRecord
} from "./apmQuestionsCatalog";

export interface ApmGraphContextValue {
  activeTab: ApmLensTabId;
  setActiveTab: Dispatch<SetStateAction<ApmLensTabId>>;
  selectedQuestion: string;
  setSelectedQuestion: Dispatch<SetStateAction<string>>;
  nodes: EANode[];
  setNodes: Dispatch<SetStateAction<EANode[]>>;
  edges: EAEdge[];
  setEdges: Dispatch<SetStateAction<EAEdge[]>>;
  loadGraphData: () => Promise<void>;
  statsSummary: {
    totalNodes: number;
    totalEdges: number;
    criticalSeamsCount: number;
  };
  scenariosList: ScenarioRecord[];
  selectedScenarioId: string;
  setSelectedScenarioId: Dispatch<SetStateAction<string>>;
  activeScenario: ScenarioRecord;
  handleCommitDecision: (altId: string) => Promise<void>;
  chatHistory: CopilotMessage[];
  setChatHistory: Dispatch<SetStateAction<CopilotMessage[]>>;
  appendCopilotMessages: (...messages: CopilotMessage[]) => void;
  copilotQuery: string;
  setCopilotQuery: Dispatch<SetStateAction<string>>;
  handlePresetQuery: (prompt: string, queryStr: string) => Promise<void>;
  filteredSeams: ClientCalculatedSeam[];
  selectedSeamId: string;
  setSelectedSeamId: Dispatch<SetStateAction<string>>;
  shearFilter: "all" | "critical" | "stable";
  setShearFilter: Dispatch<SetStateAction<"all" | "critical" | "stable">>;
  seamCategoryFilter: string;
  setSeamCategoryFilter: Dispatch<SetStateAction<string>>;
  activeCalculatedSeam: ClientCalculatedSeam | undefined;
  handleApplySeamMove: (
    edgeId: string,
    actionType: "Isolera" | "Synkronisera" | "Klyva" | "Sammanfoga"
  ) => Promise<void>;
  pendingRelationSourceId: string | null;
  requestRelationFromNode: (nodeId: string) => void;
  consumePendingRelationSource: () => void;
}

export const ApmGraphContext = createContext<ApmGraphContextValue | null>(null);

export function useApmGraph(): ApmGraphContextValue {
  const ctx = useContext(ApmGraphContext);
  if (!ctx) {
    throw new Error("useApmGraph måste användas inom ApmGraphProvider.");
  }
  return ctx;
}
