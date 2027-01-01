import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { useAuthPermissions } from "../auth/authPermissionsHook";
import { AiExecutiveSummaryModal } from "./AiExecutiveSummaryModal";
import { ApmGraphProvider } from "./ApmGraphContext";
import { useApmGraph } from "./useApmGraph";
import { ChevronRight, Network, Sparkles } from "./ApmIcons";
import { ApmLensSidebar } from "./ApmLensSidebar";
import { CrowdsourceEnrichmentModal } from "./CrowdsourceEnrichmentModal";
import { QUESTIONS, type ApmLensTabId, type EAEdge, type EANode, type EAObjectType } from "./apmQuestionsCatalog";
import { ApmLensCopilotSidebar } from "./tabs/ApmLensCopilotSidebar";
import { AssetCatalogTab } from "./tabs/AssetCatalogTab";
import { LifecyclePortfolioTab } from "./tabs/LifecyclePortfolioTab";
import { ScenariosComparisonTab } from "./tabs/ScenariosComparisonTab";
import { SeamsWorkspaceTab } from "./tabs/SeamsWorkspaceTab";
import { WardleyMapTab } from "./tabs/WardleyMapTab";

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
const ObjectExplorerView = lazy(() =>
  import("./explorer/ObjectExplorerView").then(m => ({ default: m.ObjectExplorerView }))
);
const CapabilityMapView = lazy(() =>
  import("./capabilities/CapabilityMapView").then(m => ({ default: m.CapabilityMapView }))
);

export type { EAObjectType, EANode, EAEdge };

function ApmLensWorkspace() {
  const { canWriteApm, accessMode } = useAuthPermissions();
  const data = useApmGraph();
  const [showEnrichModal, setShowEnrichModal] = useState(false);
  const [showAiSummaryModal, setShowAiSummaryModal] = useState(false);
  const [timeFilter, setTimeFilter] = useState<string>("ALL");
  const [lifecycleViewMode, setLifecycleViewMode] = useState<"board" | "timeline">("board");
  const [currentYear, setCurrentYear] = useState<number>(2026);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isCopilotOpen, setIsCopilotOpen] = useState<boolean>(() => {
    try {
      return typeof window !== "undefined" && localStorage.getItem("apm_lens_copilot_open") === "true";
    } catch (err) {
      console.debug("Kunde inte läsa copilot-läge:", err);
      return false;
    }
  });

  const toggleCopilot = () => {
    setIsCopilotOpen(prev => {
      const next = !prev;
      try {
        localStorage.setItem("apm_lens_copilot_open", String(next));
      } catch (err) {
        console.debug("Kunde inte spara copilot-läge:", err);
      }
      return next;
    });
  };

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
    <div data-testid="apm-lens-root" className="flex flex-col h-full bg-slate-950 text-slate-100 font-sans overflow-hidden">
      <header className="bg-slate-900/95 border-b border-slate-800 px-4 py-2 flex justify-between items-center gap-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="bg-gradient-to-r from-purple-600 to-indigo-600 p-1.5 rounded-lg shadow-sm shadow-purple-600/15 shrink-0">
            <Network className="w-4 h-4 text-white" />
          </div>
          <div className="flex items-baseline gap-2.5 min-w-0">
            <h1 className="text-sm font-bold tracking-tight text-white shrink-0">free-apm-lens</h1>
            <p className="hidden lg:block text-[11px] text-slate-400 truncate">Enterprise Architecture &amp; Portfolio Analytics</p>
          </div>
        </div>

        <div className="flex items-center gap-4 text-xs shrink-0">
          <div className="hidden md:flex items-center gap-4 border-r border-slate-800 pr-4">
            <div className="flex items-baseline gap-1.5">
              <span className="text-[10px] text-slate-500 uppercase font-semibold">EA-Noder</span>
              <span className="text-white font-mono font-bold">{data.statsSummary.totalNodes} st</span>
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-[10px] text-slate-500 uppercase font-semibold">Graf-Kanter</span>
              <span className="text-white font-mono font-bold">{data.statsSummary.totalEdges} st</span>
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-[10px] text-rose-500 uppercase font-semibold">Kritiska Sömmar</span>
              <span className="text-rose-400 font-mono font-bold">{data.statsSummary.criticalSeamsCount} st</span>
            </div>
          </div>
          <button
            type="button"
            data-testid="toggle-apm-copilot-btn"
            aria-expanded={isCopilotOpen}
            onClick={toggleCopilot}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
              isCopilotOpen
                ? "bg-purple-600/20 border-purple-500/40 text-purple-200"
                : "bg-slate-950 border-slate-800 text-slate-300 hover:border-purple-500/40 hover:text-white"
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-purple-400" />
            <span>Arkitektur-Copilot</span>
          </button>
        </div>
      </header>

      <div className="flex-1 flex overflow-hidden">
        <ApmLensSidebar
          activeTab={data.activeTab}
          badgeCounts={{
            seams: data.statsSummary.criticalSeamsCount,
            review_queue: data.pendingProposalsCount
          }}
          onSelectTab={(tab, defaultQuestion) => {
            data.setActiveTab(tab);
            if (defaultQuestion) data.setSelectedQuestion(defaultQuestion);
          }}
        />

        <main className="flex-1 p-6 overflow-y-auto space-y-6 bg-slate-950">
          {!canWriteApm && (
            <div
              data-testid="apm-readonly-banner"
              role="status"
              className="bg-sky-950/60 border border-sky-500/40 text-sky-200 px-4 py-2.5 rounded-xl text-xs font-medium flex items-center justify-between gap-3"
            >
              <span>
                👁️ <strong>Skrivskyddat läsläge ({accessMode === "domain_open" ? "Domänöppet läge" : "Endast läsrättighet"}):</strong>{" "}
                du har <code>apm.read</code>-behörighet och kan utforska all portföljdata, medan redigering och granskningsbeslut är inaktiverade.
              </span>
            </div>
          )}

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
            <AssetCatalogTab onOpenEnrichModal={() => setShowEnrichModal(true)} />
          )}

          {data.activeTab === "wardley" && <WardleyMapTab />}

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
              nodes={data.nodes}
              onRefreshData={data.loadGraphData}
            />
          )}

          <Suspense
            fallback={
              <div className="p-10 text-center text-slate-400 text-xs font-mono">Laddar arkitekturvy...</div>
            }
          >
            {data.activeTab === "explorer" && <ObjectExplorerView />}
            {data.activeTab === "replacement" && <ReplacementAnalysisView />}
            {data.activeTab === "classification" && (
              <DataClassificationView
                nodes={data.nodes}
                edges={data.edges}
                onDataMutated={data.loadGraphData}
              />
            )}
            {data.activeTab === "review_queue" && <ReviewQueueView onProposalAccepted={data.loadGraphData} />}
            {data.activeTab === "matrices" && <MatrixExplorerView nodes={data.nodes} onRefreshGraph={data.loadGraphData} />}
            {data.activeTab === "stewardship" && <MyStewardshipView onGraphUpdated={data.loadGraphData} />}
            {data.activeTab === "obsolescence" && <LifecycleHorizonView onDataMutated={data.loadGraphData} />}
            {data.activeTab === "initiatives_zon4" && (
              <InitiativesHubView nodes={data.nodes} onDataChanged={data.loadGraphData} />
            )}
            {data.activeTab === "product_domains" && <ProductDomainView onGraphUpdated={data.loadGraphData} />}
            {data.activeTab === "capabilities" && <CapabilityMapView />}
            {data.activeTab === "data_quality" && (
              <DataQualityView
                onNavigateTab={t => {
                  const nextTab = t as ApmLensTabId;
                  const nextQuestions = QUESTIONS[nextTab];
                  if (nextQuestions && nextQuestions.length > 0) {
                    const currentUrlQ =
                      typeof window !== "undefined"
                        ? new URLSearchParams(window.location.search).get("question")
                        : null;
                    const matched = currentUrlQ && nextQuestions.find(q => q.id === currentUrlQ);
                    data.setSelectedQuestion(matched ? matched.id : nextQuestions[0].id);
                  }
                  if (typeof window !== "undefined") {
                    const url = new URL(window.location.href);
                    if (url.searchParams.has("question")) {
                      url.searchParams.delete("question");
                      window.history.replaceState({}, "", url.toString());
                    }
                  }
                  data.setActiveTab(nextTab);
                }}
              />
            )}
          </Suspense>
        </main>

        {isCopilotOpen && (
          <ApmLensCopilotSidebar
            chatHistory={data.chatHistory}
            copilotQuery={data.copilotQuery}
            onChangeCopilotQuery={data.setCopilotQuery}
            onPresetQuery={data.handlePresetQuery}
            onClose={toggleCopilot}
          />
        )}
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

export default function ApmLensApp() {
  return (
    <ApmGraphProvider>
      <ApmLensWorkspace />
    </ApmGraphProvider>
  );
}
