import { useCallback, useEffect, useMemo, useState } from "react";
import type { Dispatch, ReactNode, SetStateAction } from "react";
import { getApiUrl } from "./apiClient";
import { calculateClientPolymorphicSeams, generateDecoupledLandscape } from "./apmCoreTypes";
import {
  FALLBACK_SCENARIOS,
  type ApmLensTabId,
  type CopilotMessage,
  type EAEdge,
  type EANode,
  type ScenarioRecord
} from "./apmQuestionsCatalog";
import { ApmGraphContext, type ApmGraphContextValue, type ExplorerDeepLinkFilter, type ExplorerNavigationRequest } from "./useApmGraph";

const { nodes: SEEDED_NODES, edges: SEEDED_EDGES } = generateDecoupledLandscape();

const INITIAL_COPILOT_HISTORY: CopilotMessage[] = [
  {
    sender: "ai",
    text: "Hej! Välkommen till det uppgraderade free-apm-lens. Datamodellen är nu helt dekopplad och rymmer 11 objekttyper, typade kanter och en fullskalig CRUD Asset-katalog! Jag ritar och kalkylerar även skjuvning och spridningsrisk direkt i grafen."
  }
];

export function ApmGraphProvider({ children }: { children: ReactNode }) {
  const initialUrlParams = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
  const [activeTab, setActiveTab] = useState<ApmLensTabId>(() => {
    if (initialUrlParams?.get("question")) return "data_quality";
    if (initialUrlParams?.has("matrixPreset")) return "matrices";
    if (initialUrlParams?.get("tab") === "capabilities") return "capabilities";
    if (
      initialUrlParams?.get("tab") === "explorer" ||
      initialUrlParams?.has("type") ||
      initialUrlParams?.has("q") ||
      initialUrlParams?.has("field") ||
      initialUrlParams?.has("condition")
    ) {
      return "explorer";
    }
    return "seams";
  });
  const [selectedQuestion, setSelectedQuestion] = useState<string>(() =>
    initialUrlParams?.get("tab") === "capabilities" ? "A4-01" : "SÖM-01"
  );
  const [chatHistory, setChatHistory] = useState<CopilotMessage[]>(INITIAL_COPILOT_HISTORY);
  const [copilotQuery, setCopilotQuery] = useState("");

  const [scenariosList, setScenariosList] = useState<ScenarioRecord[]>(FALLBACK_SCENARIOS);
  const [selectedScenarioId, setSelectedScenarioId] = useState<string>("sc-1");
  const [activeScenario, setActiveScenario] = useState<ScenarioRecord>(FALLBACK_SCENARIOS[0]);

  const [nodes, setNodes] = useState<EANode[]>(SEEDED_NODES);
  const [edges, setEdges] = useState<EAEdge[]>(SEEDED_EDGES);

  const [selectedSeamId, setSelectedSeamId] = useState("edge-integ-0");
  const [shearFilter, setShearFilter] = useState<"all" | "critical" | "stable">("all");
  const [seamCategoryFilter, setSeamCategoryFilter] = useState<string>("ALL");
  const [pendingRelationSourceId, setPendingRelationSourceId] = useState<string | null>(null);
  const [explorerNavigationRequest, setExplorerNavigationRequest] = useState<ExplorerNavigationRequest | null>(null);

  const openInExplorer = useCallback((filter?: ExplorerDeepLinkFilter) => {
    if (filter) {
      setExplorerNavigationRequest(prev => ({
        nonce: (prev?.nonce ?? 0) + 1,
        filter
      }));
    }
    setActiveTab("explorer");
  }, []);

  const appendCopilotMessages = useCallback((...messages: CopilotMessage[]) => {
    setChatHistory(prev => [...prev, ...messages]);
  }, []);

  const requestRelationFromNode = useCallback((nodeId: string) => {
    setPendingRelationSourceId(nodeId);
    setActiveTab("catalog");
  }, []);

  const consumePendingRelationSource = useCallback(() => {
    setPendingRelationSourceId(null);
  }, []);

  useEffect(() => {
    const loadScenarios = async () => {
      try {
        const token = localStorage.getItem("labb_token") || "";
        const res = await fetch(getApiUrl("/api/scenarios"), {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.ok) {
          const list = (await res.json()) as ScenarioRecord[];
          setScenariosList(list);
          if (list.length > 0) setActiveScenario(list[0]);
        }
      } catch (err) {
        console.error("Failed to load scenarios from backend, using local fallback", err);
      }
    };
    void loadScenarios();
  }, []);

  const handleSelectScenario = useCallback<Dispatch<SetStateAction<string>>>(
    next => {
      setSelectedScenarioId(prev => {
        const resolved = typeof next === "function" ? next(prev) : next;
        const found = scenariosList.find(s => s.id === resolved);
        if (found) setActiveScenario(found);
        return resolved;
      });
    },
    [scenariosList]
  );

  const loadGraphData = useCallback(async () => {
    try {
      const token = localStorage.getItem("labb_token") || "";
      const headers = { Authorization: `Bearer ${token}` };
      const [resNodes, resEdges] = await Promise.all([
        fetch(getApiUrl("/api/graph/nodes"), { headers }),
        fetch(getApiUrl("/api/graph/edges"), { headers })
      ]);
      if (resNodes.ok && resEdges.ok) {
        const fetchedNodes = (await resNodes.json()) as EANode[];
        const fetchedEdges = (await resEdges.json()) as EAEdge[];
        if (fetchedNodes.length > 0) setNodes(fetchedNodes);
        if (fetchedEdges.length > 0) setEdges(fetchedEdges);
      }
    } catch (err) {
      console.error("Failed to load graph data from backend, using local seeder fallback", err);
    }
  }, []);

  useEffect(() => {
    void loadGraphData();
  }, [loadGraphData]);

  const handleCommitDecision = useCallback(
    async (altId: string) => {
      if (!activeScenario) return;
      const decision = activeScenario.decisions[0];
      const alternative = decision.alternatives.find(a => a.id === altId);
      if (!alternative) return;

      setActiveScenario(prev => ({
        ...prev,
        status: "Beslutat",
        decisions: [
          {
            ...prev.decisions[0],
            status: "Beslutat",
            alternatives: prev.decisions[0].alternatives.map(alt => ({
              ...alt,
              isApproved: alt.id === altId
            }))
          }
        ]
      }));

      appendCopilotMessages(
        { sender: "user", text: `Fatta beslut: Jag väljer ${alternative.name}.` },
        {
          sender: "ai",
          text: `Beslut fattat! Alternativet "${alternative.name}" har sparats som valt vägval i databasen och tidslinje/skjuvning uppdateras därefter.`
        }
      );

      try {
        const token = localStorage.getItem("labb_token") || "";
        const currentUserName = localStorage.getItem("labb_user_name") || "Chefsarkitekt";
        await fetch(getApiUrl(`/api/scenarios/${activeScenario.id}/decide`), {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({
            decisionId: decision.id,
            alternativeId: altId,
            deciderName: currentUserName
          })
        });
      } catch (err) {
        console.error("Failed to persist decision to backend", err);
      }
    },
    [activeScenario, appendCopilotMessages]
  );

  const calculatedSeams = useMemo(() => calculateClientPolymorphicSeams(nodes, edges), [edges, nodes]);

  const filteredSeams = useMemo(() => {
    return calculatedSeams.filter(s => {
      if (seamCategoryFilter !== "ALL" && s.seamCategory !== seamCategoryFilter) return false;
      if (shearFilter === "critical") return s.shear > 0.35;
      if (shearFilter === "stable") return s.shear <= 0.35;
      return true;
    });
  }, [calculatedSeams, shearFilter, seamCategoryFilter]);

  const activeCalculatedSeam = useMemo(
    () => calculatedSeams.find(s => s.id === selectedSeamId) || calculatedSeams[0],
    [selectedSeamId, calculatedSeams]
  );

  const handleApplySeamMove = useCallback(
    async (edgeId: string, actionType: "Isolera" | "Synkronisera" | "Klyva" | "Sammanfoga") => {
      const edge = edges.find(e => e.id === edgeId);
      if (!edge) return;
      const src = nodes.find(n => n.id === edge.sourceId);
      const tgt = nodes.find(n => n.id === edge.targetId);
      if (!src || !tgt) return;

      const token = localStorage.getItem("labb_token") || "";
      try {
        const res = await fetch(getApiUrl(`/api/seams/${edgeId}/action`), {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({ action: actionType })
        });
        if (res.ok) {
          const data = (await res.json()) as {
            nodes?: EANode[];
            edges?: EAEdge[];
            seams?: Array<{ id: string }>;
          };
          if (Array.isArray(data.nodes)) setNodes(data.nodes);
          if (Array.isArray(data.edges)) setEdges(data.edges);
          if (
            Array.isArray(data.seams) &&
            data.seams.length > 0 &&
            actionType !== "Isolera" &&
            actionType !== "Synkronisera"
          ) {
            setSelectedSeamId(data.seams[0].id);
          }
        }
      } catch (err) {
        console.error("Kunde inte persistera söms-åtgärd mot skarp graf:", err);
      }

      appendCopilotMessages(
        {
          sender: "user",
          text: `Utför drag: ${actionType.toUpperCase()} på sömmen ${src.name} (${src.type}) -> ${tgt.name} (${tgt.type}).`
        },
        {
          sender: "ai",
          text: `Arkitekturdraget ${actionType.toUpperCase()} är genomfört direkt i den skarpa grafen mellan ${src.name} (${src.type}) och ${tgt.name} (${tgt.type})!`
        }
      );
    },
    [appendCopilotMessages, edges, nodes]
  );

  const handlePresetQuery = useCallback(
    async (prompt: string, queryStr: string) => {
      appendCopilotMessages({ sender: "user", text: prompt });
      try {
        const token = localStorage.getItem("labb_token") || "";
        const res = await fetch(getApiUrl("/api/copilot/chat"), {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({ message: prompt, query: queryStr })
        });
        if (res.ok) {
          const data = (await res.json()) as { response: string };
          appendCopilotMessages({ sender: "ai", text: data.response, query: queryStr });
        } else {
          appendCopilotMessages({
            sender: "ai",
            text: "Kunde tyvärr inte ansluta till Gemini-motorn på backenden för tillfället. Kör i lokalt hybrid-läge.",
            query: queryStr
          });
        }
      } catch (err) {
        console.error("Copilot chat request failed", err);
        appendCopilotMessages({
          sender: "ai",
          text: "Ett nätverksfel uppstod vid kommunikation med din AI-Copilot.",
          query: queryStr
        });
      }
    },
    [appendCopilotMessages]
  );

  const statsSummary = useMemo(
    () => ({
      totalNodes: nodes.length,
      totalEdges: edges.length,
      criticalSeamsCount: calculatedSeams.filter(s => s.shear > 0.35).length
    }),
    [nodes.length, edges.length, calculatedSeams]
  );

  const value = useMemo<ApmGraphContextValue>(
    () => ({
      activeTab,
      setActiveTab,
      selectedQuestion,
      setSelectedQuestion,
      nodes,
      setNodes,
      edges,
      setEdges,
      loadGraphData,
      statsSummary,
      scenariosList,
      selectedScenarioId,
      setSelectedScenarioId: handleSelectScenario,
      activeScenario,
      handleCommitDecision,
      chatHistory,
      setChatHistory,
      appendCopilotMessages,
      copilotQuery,
      setCopilotQuery,
      handlePresetQuery,
      filteredSeams,
      selectedSeamId,
      setSelectedSeamId,
      shearFilter,
      setShearFilter,
      seamCategoryFilter,
      setSeamCategoryFilter,
      activeCalculatedSeam,
      handleApplySeamMove,
      pendingRelationSourceId,
      requestRelationFromNode,
      consumePendingRelationSource,
      explorerNavigationRequest,
      openInExplorer
    }),
    [
      activeTab,
      selectedQuestion,
      nodes,
      edges,
      loadGraphData,
      statsSummary,
      scenariosList,
      selectedScenarioId,
      handleSelectScenario,
      activeScenario,
      handleCommitDecision,
      chatHistory,
      appendCopilotMessages,
      copilotQuery,
      handlePresetQuery,
      filteredSeams,
      selectedSeamId,
      shearFilter,
      seamCategoryFilter,
      activeCalculatedSeam,
      handleApplySeamMove,
      pendingRelationSourceId,
      requestRelationFromNode,
      consumePendingRelationSource,
      explorerNavigationRequest,
      openInExplorer
    ]
  );

  return <ApmGraphContext.Provider value={value}>{children}</ApmGraphContext.Provider>;
}
