import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { AiExecutiveSummaryModal } from "./AiExecutiveSummaryModal";
import { ChevronRight, Network } from "./ApmIcons";
import { ApmLensSidebar } from "./ApmLensSidebar";
import { CrowdsourceEnrichmentModal } from "./CrowdsourceEnrichmentModal";
import { QUESTIONS, type ApmLensTabId, type EAEdge, type EANode, type EAObjectType } from "./apmQuestionsCatalog";
import { ApmLensCopilotSidebar } from "./tabs/ApmLensCopilotSidebar";
import { AssetCatalogConnectionsPanel } from "./tabs/AssetCatalogConnectionsPanel";
import { AssetCatalogObjectsPanel } from "./tabs/AssetCatalogObjectsPanel";
import { LifecyclePortfolioTab } from "./tabs/LifecyclePortfolioTab";
import { ScenariosComparisonTab } from "./tabs/ScenariosComparisonTab";
import { SeamsWorkspaceTab } from "./tabs/SeamsWorkspaceTab";
import { WardleyMapTab } from "./tabs/WardleyMapTab";
import { useApmLensData } from "./useApmLensData";

const ReplacementAnalysisView = lazy(() =>
  import("./ReplacementAnalysisView").then(m => ({ default: m.ReplacementAnalysisView }))
);
const DataClassificationView = lazy(() =>
  import("./DataClassificationView").then(m => ({ default: m.DataClassificationView }))
);
const ReviewQueueView = lazy(() =>
  import("./ReviewQueueView").then(m => ({ default: m.ReviewQueueView }))
);
const MatrixExplorerView = lazy(() =>
  import("./MatrixExplorerView").then(m => ({ default: m.MatrixExplorerView }))
);
const LifecycleHorizonView = lazy(() =>
  import("./LifecycleHorizonView").then(m => ({ default: m.LifecycleHorizonView }))
);
const MyStewardshipView = lazy(() =>
  import("./MyStewardshipView").then(m => ({ default: m.MyStewardshipView }))
);
const InitiativesHubView = lazy(() =>
  import("./InitiativesHubView").then(m => ({ default: m.InitiativesHubView }))
);
const ProductDomainView = lazy(() =>
  import("./ProductDomainView").then(m => ({ default: m.ProductDomainView }))
);
const DataQualityView = lazy(() =>
  import("./DataQualityView").then(m => ({ default: m.DataQualityView }))
);

export type { EAObjectType, EANode, EAEdge };

export default function ApmLensApp() {
  const data = useApmLensData();
  const [showEnrichModal, setShowEnrichModal] = useState(false);
  const [showAiSummaryModal, setShowAiSummaryModal] = useState(false);
  const [timeFilter, setTimeFilter] = useState<string>("ALL");
  const [lifecycleViewMode, setLifecycleViewMode] = useState<"board" | "timeline">("board");
  const [currentYear, setCurrentYear] = useState<number>(2026);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  useEffect(() => {
    if (!isPlaying) return;
    const interval = setInterval(() => {
      setCurrentYear(prev => (prev >= 2029 ? 2026 : prev + 1));
    }, 1500);
    return () => clearInterval(interval);
  }, [isPlaying]);

  const tabQuestions = useMemo(() => QUESTIONS[data.activeTab] || [], [data.activeTab]);
  const currentQ = useMemo(
    () => tabQuestions.find(q => q.id === data.selectedQuestion),
    [tabQuestions, data.selectedQuestion]
  );

  return (
    <div className="flex flex-col h-screen bg-slate-950 text-slate-100 font-sans overflow-hidden">
      <header className="bg-slate-900 border-b border-slate-800 px-6 py-4 flex justify-between items-center shadow-lg">
        <div className="flex items-center gap-3">
          <div className="bg-gradient-to-r from-purple-600 to-indigo-600 p-2.5 rounded-xl shadow-md shadow-purple-600/15">
            <Network className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight text-white">free-apm-lens</h1>
            <p className="text-xs text-slate-400 font-medium">Decoupled Enterprise Architecture & Seam/Shear Analytics</p>
          </div>
        </div>

        <div className="flex items-center gap-5 text-xs">
          <div className="hidden md:flex gap-4 border-r border-slate-800 pr-5">
            <div className="text-right">
              <span className="text-[10px] text-slate-500 uppercase block font-semibold">EA-Noder</span>
              <span className="text-white font-mono font-bold">{data.statsSummary.totalNodes} st</span>
            </div>
            <div className="text-right">
              <span className="text-[10px] text-slate-500 uppercase block font-semibold">Graf-Kanter</span>
              <span className="text-white font-mono font-bold">{data.statsSummary.totalEdges} st</span>
            </div>
            <div className="text-right">
              <span className="text-[10px] text-rose-500 uppercase block font-semibold">Kritiska Sömmar</span>
              <span className="text-rose-400 font-mono font-bold animate-pulse">{data.statsSummary.criticalSeamsCount} st</span>
            </div>
          </div>
          <div className="flex items-center gap-2 bg-slate-950 px-3 py-1.5 rounded-lg border border-slate-800">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
            <span className="text-slate-400">Sandbox:</span>
            <span className="text-white font-bold">EASANDBOX ({data.nodes.length})</span>
          </div>
        </div>
      </header>

      <div className="flex-1 flex overflow-hidden">
        <ApmLensSidebar
          activeTab={data.activeTab}
          onSelectTab={(tab, defaultQuestion) => {
            data.setActiveTab(tab);
            if (defaultQuestion) data.setSelectedQuestion(defaultQuestion);
          }}
        />

        <main className="flex-1 p-6 overflow-y-auto space-y-6 bg-slate-950">
          {tabQuestions.length > 0 && (
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-md">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-3">Välj en specifik EA-Fråga</h3>
              <div className="flex flex-col gap-2">
                {tabQuestions.map(q => (
                  <button
                    key={q.id}
                    onClick={() => data.setSelectedQuestion(q.id)}
                    className={`w-full text-left p-3 rounded-lg border transition-all text-xs flex justify-between items-center ${
                      data.selectedQuestion === q.id
                        ? "bg-purple-950/20 border-purple-500/40 text-purple-200 shadow-sm"
                        : "bg-slate-950 border-slate-800/80 text-slate-400 hover:border-slate-700 hover:text-slate-300"
                    }`}
                  >
                    <div className="flex gap-2.5 items-center">
                      <span className="font-mono font-bold bg-slate-900 border border-slate-800 px-2 py-0.5 rounded text-slate-500">{q.id}</span>
                      <span className="font-medium">{q.title}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                        q.status === "Besvaras" ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20" :
                        q.status === "Delvis" ? "bg-amber-500/10 text-amber-400 border-amber-500/20" :
                        "bg-rose-500/10 text-rose-400 border-rose-500/20"
                      }`}>{q.status}</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </div>
                  </button>
                ))}
              </div>

              {currentQ && (
                <div className="mt-4 pt-4 border-t border-slate-800 flex justify-between items-center text-xs">
                  <div className="text-slate-400">
                    <span className="font-bold text-slate-300">Kontext:</span> {currentQ.description}
                  </div>
                  <div className="text-slate-500 text-[11px] font-mono">Ställs av: {currentQ.role}</div>
                </div>
              )}
            </div>
          )}

          {data.activeTab === "seams" && (
            <SeamsWorkspaceTab
              filteredSeams={data.filteredSeams}
              selectedSeamId={data.selectedSeamId}
              onSelectSeam={data.setSelectedSeamId}
              seamCategoryFilter={data.seamCategoryFilter}
              onChangeSeamCategoryFilter={data.setSeamCategoryFilter}
              shearFilter={data.shearFilter}
              onChangeShearFilter={data.setShearFilter}
              activeCalculatedSeam={data.activeCalculatedSeam}
              onApplySeamMove={(id, act) => void data.handleApplySeamMove(id, act)}
            />
          )}

          {data.activeTab === "catalog" && (
            <div className="space-y-6">
              <div className="flex justify-between items-center flex-wrap gap-3">
                <div className="flex gap-2 bg-slate-900 p-1.5 rounded-xl border border-slate-800 max-w-md">
                  <button
                    onClick={() => data.setCatalogViewMode("nodes")}
                    className={`flex-1 py-2 px-4 rounded-lg text-xs font-bold transition-all ${
                      data.catalogViewMode === "nodes" ? "bg-purple-600 text-white shadow" : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    Hantera Noder (Assets)
                  </button>
                  <button
                    onClick={() => data.setCatalogViewMode("edges")}
                    className={`flex-1 py-2 px-4 rounded-lg text-xs font-bold transition-all ${
                      data.catalogViewMode === "edges" ? "bg-purple-600 text-white shadow" : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    Hantera Kopplingar (Kanter)
                  </button>
                </div>

                <button
                  onClick={() => setShowEnrichModal(true)}
                  className="bg-purple-600 hover:bg-purple-500 text-white font-extrabold px-3.5 py-2 rounded-xl text-xs transition-colors flex items-center gap-1.5 shadow-md shadow-purple-600/20"
                  title="Dela ett enkelt berikningsformulär med systemägare"
                >
                  📝 Dela Berikningsformulär
                </button>
              </div>

              {data.catalogViewMode === "edges" ? (
                <AssetCatalogConnectionsPanel
                  nodes={data.nodes}
                  edges={data.edges}
                  newEdgeSourceId={data.newEdgeSourceId}
                  onChangeNewEdgeSourceId={data.setNewEdgeSourceId}
                  newEdgeTargetId={data.newEdgeTargetId}
                  onChangeNewEdgeTargetId={data.setNewEdgeTargetId}
                  newEdgeType={data.newEdgeType}
                  onChangeNewEdgeType={data.setNewEdgeType}
                  newEdgeCoupling={data.newEdgeCoupling}
                  onChangeNewEdgeCoupling={data.setNewEdgeCoupling}
                  newEdgeContract={data.newEdgeContract}
                  onChangeNewEdgeContract={data.setNewEdgeContract}
                  onCreateEdge={data.handleCreateEdge}
                  onDeleteEdge={data.handleDeleteEdge}
                />
              ) : (
                <AssetCatalogObjectsPanel
                  nodes={data.nodes}
                  edges={data.edges}
                  filteredCatalogNodes={data.filteredCatalogNodes}
                  selectedCatalogType={data.selectedCatalogType}
                  onChangeCatalogType={data.setSelectedCatalogType}
                  searchTerm={data.searchTerm}
                  onChangeSearchTerm={data.setSearchTerm}
                  editingNode={data.editingNode}
                  onSelectEditNode={data.setEditingNode}
                  onSaveNode={data.handleSaveNode}
                  onDeleteNode={data.handleDeleteNode}
                  selectedBlastRadiusNodeId={data.selectedBlastRadiusNodeId}
                  onSelectBlastRadiusNode={data.setSelectedBlastRadiusNodeId}
                  blastRadiusData={data.blastRadiusData}
                  loadingBlastRadius={data.loadingBlastRadius}
                  onDiscussBlastRadius={(name, count, score) =>
                    data.setChatHistory(prev => [
                      ...prev,
                      { sender: "user", text: `Analysera Blast Radius för ${name}.` },
                      {
                        sender: "ai",
                        text: `Blast Radius-analys för "${name}" är beräknad! Denna komponent har ett Blast Index på ${score}/100. Vid en förändring drabbas totalt ${count} downstream-arkitekturkomponenter direkt eller indirekt (upp till 3 nivåers djup i grafen). Se rapporten i högerpanelen för fullständig genomgång av spridningsrisken.`
                      }
                    ])
                  }
                  exportSelections={data.exportSelections}
                  onChangeExportSelections={data.setExportSelections}
                  onExportODS={data.handleExportODS}
                  onImportODS={data.handleImportODS}
                />
              )}
            </div>
          )}

          {data.activeTab === "wardley" && (
            <WardleyMapTab
              nodes={data.nodes}
              edges={data.edges}
              filteredWardleyNodes={data.filteredWardleyNodes}
              wardleyTypeFilter={data.wardleyTypeFilter}
              onChangeWardleyTypeFilter={data.setWardleyTypeFilter}
              wardleySearch={data.wardleySearch}
              onChangeWardleySearch={data.setWardleySearch}
              wardleyShowOnlyRisks={data.wardleyShowOnlyRisks}
              onChangeWardleyShowOnlyRisks={data.setWardleyShowOnlyRisks}
              selectedWardleyNodeId={data.selectedWardleyNodeId}
              draggingNodeId={data.draggingNodeId}
              getNodePosition={data.getWardleyNodePosition}
              onPointerDown={data.handleWardleyPointerDown}
              onPointerMove={data.handleWardleyPointerMove}
              onPointerUp={data.handleWardleyPointerUp}
              onCreateRelationForNode={nodeId => {
                data.setActiveTab("catalog");
                data.setCatalogViewMode("edges");
                data.setNewEdgeSourceId(nodeId);
              }}
            />
          )}

          {data.activeTab === "lifecycle" && (
            <LifecyclePortfolioTab
              nodes={data.nodes}
              selectedQuestion={data.selectedQuestion}
              timeFilter={timeFilter}
              onChangeTimeFilter={setTimeFilter}
              lifecycleViewMode={lifecycleViewMode}
              onChangeLifecycleViewMode={setLifecycleViewMode}
              currentYear={currentYear}
              onChangeCurrentYear={setCurrentYear}
              isPlaying={isPlaying}
              onTogglePlaying={() => setIsPlaying(p => !p)}
              onPausePlaying={() => setIsPlaying(false)}
            />
          )}

          {data.activeTab === "scenarios" && data.activeScenario && (
            <ScenariosComparisonTab
              scenariosList={data.scenariosList}
              selectedScenarioId={data.selectedScenarioId}
              onChangeSelectedScenarioId={data.setSelectedScenarioId}
              activeScenario={data.activeScenario}
              onOpenAiSummary={() => setShowAiSummaryModal(true)}
              onCommitDecision={data.handleCommitDecision}
            />
          )}

          <Suspense
            fallback={
              <div className="p-10 text-center text-slate-400 text-xs font-mono">Laddar arkitekturvy...</div>
            }
          >
            {data.activeTab === "replacement" && <ReplacementAnalysisView />}
            {data.activeTab === "classification" && <DataClassificationView nodes={data.nodes} edges={data.edges} />}
            {data.activeTab === "review_queue" && <ReviewQueueView onProposalAccepted={data.loadGraphData} />}
            {data.activeTab === "matrices" && <MatrixExplorerView nodes={data.nodes} onRefreshGraph={data.loadGraphData} />}
            {data.activeTab === "stewardship" && <MyStewardshipView onGraphUpdated={data.loadGraphData} />}
            {data.activeTab === "obsolescence" && <LifecycleHorizonView onDataMutated={data.loadGraphData} />}
            {data.activeTab === "initiatives_zon4" && (
              <InitiativesHubView nodes={data.nodes} onDataChanged={data.loadGraphData} />
            )}
            {data.activeTab === "product_domains" && <ProductDomainView onGraphUpdated={data.loadGraphData} />}
            {data.activeTab === "data_quality" && (
              <DataQualityView
                nodes={data.nodes}
                onNavigateTab={t => data.setActiveTab(t as ApmLensTabId)}
                onGraphUpdated={data.loadGraphData}
              />
            )}
          </Suspense>
        </main>

        <ApmLensCopilotSidebar
          chatHistory={data.chatHistory}
          copilotQuery={data.copilotQuery}
          onChangeCopilotQuery={data.setCopilotQuery}
          onPresetQuery={data.handlePresetQuery}
        />
      </div>

      <CrowdsourceEnrichmentModal
        isOpen={showEnrichModal}
        onClose={() => setShowEnrichModal(false)}
        nodes={data.nodes}
        onSubmitted={data.loadGraphData}
      />

      <AiExecutiveSummaryModal
        isOpen={showAiSummaryModal}
        onClose={() => setShowAiSummaryModal(false)}
        scenarioTitle={data.activeScenario?.name}
        scenario={data.activeScenario}
        nodes={data.nodes}
        edges={data.edges}
      />
    </div>
  );
}
