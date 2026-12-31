import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import type { InitiativeRecord } from "@shared";
import { getApiUrl } from "../apm-lens/apiClient";
import { useAuthPermissions } from "../auth/authPermissionsHook";
import { objectTypes, paletteGroups } from "./architectureModel";
import {
  DownloadCloud,
  PanelLeftOpen,
  PanelRightOpen,
  Plus,
  Save,
  Sparkles,
  StencilIcon,
  UploadCloud
} from "./eaStudioIconsAndStencils";
import {
  normalizePageReviewStatus,
  normalizeStudioArchitectureState,
  type ArchitectureState,
  type ReviewStatus,
  type ToolbarTab
} from "./eaStudioTypes";
import { LENS_OPTIONS, type LensId } from "./lensTypes";
import { useEaStudio } from "./useEaStudio";

export interface EaStudioRibbonAndTabsProps {
  isLeftSidebarOpen: boolean;
  toggleLeftSidebar: () => void;
  isInspectorOpen: boolean;
  toggleInspector: () => void;
  showPalette: boolean;
  setShowPalette: Dispatch<SetStateAction<boolean>>;
  setShowMatrixModal: Dispatch<SetStateAction<boolean>>;
  setShowCompareModal: Dispatch<SetStateAction<boolean>>;
  setShowPageCompareModal: Dispatch<SetStateAction<boolean>>;
  setShowProposeImpactsModal: Dispatch<SetStateAction<boolean>>;
  setWorkspaceModalTab: Dispatch<SetStateAction<"catalog" | "versions" | null>>;
  setShowGuideModal: Dispatch<SetStateAction<boolean>>;
}

export function EaStudioRibbonAndTabs({
  isLeftSidebarOpen,
  toggleLeftSidebar,
  isInspectorOpen,
  toggleInspector,
  showPalette,
  setShowPalette,
  setShowMatrixModal,
  setShowCompareModal,
  setShowPageCompareModal,
  setShowProposeImpactsModal,
  setWorkspaceModalTab,
  setShowGuideModal
}: EaStudioRibbonAndTabsProps) {
  const [toolbarTab, setToolbarTab] = useState<ToolbarTab>("start");
  const [activePaletteGroup, setActivePaletteGroup] = useState<string>("business");
  const [showShortcuts, setShowShortcuts] = useState<boolean>(false);
  const [stepByPageId, setStepByPageId] = useState<
    Record<string, { stepTitle: string; status: string; initiativeName: string }>
  >({});

  useEffect(() => {
    let cancelled = false;
    const loadInitiativeSteps = async () => {
      try {
        const token = localStorage.getItem("labb_token") || "";
        const res = await fetch(getApiUrl("/api/initiatives"), {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (!res.ok || cancelled) return;
        const list = (await res.json()) as InitiativeRecord[] | { initiatives?: InitiativeRecord[] };
        const arr = Array.isArray(list) ? list : list.initiatives || [];
        const map: Record<string, { stepTitle: string; status: string; initiativeName: string }> = {};
        for (const init of arr) {
          for (const step of init.steps || []) {
            if (step.eaBoardPageId) {
              map[step.eaBoardPageId] = {
                stepTitle: step.title,
                status: step.status,
                initiativeName: init.name
              };
            }
          }
        }
        if (!cancelled) {
          setStepByPageId(map);
        }
      } catch (err) {
        console.error("[EaStudioRibbonAndTabs] Kunde inte hämta initiativsteg:", err);
      }
    };
    void loadInitiativeSteps();
    return () => {
      cancelled = true;
    };
  }, []);
  const { canWriteStudio, canWriteApm } = useAuthPermissions();
  const { core, collab, storage, lenses, editing } = useEaStudio();
  const { selectedNodeId, selectedEdgeId, pages, activePageId, activeBoardName, nodes } = core;
  const nodesCount = nodes.length;
  const { collabStatus, handleRetryCollabConnection: onRetryCollab } = collab;
  const { handleCreateNextStatePage, handleSaveBoard, handleDeleteActiveBoard } = storage;
  const { activeLensId, handleSelectLens, handlePrepareBatchPublish } = lenses;
  const {
    editingPageId,
    setEditingPageId,
    editingPageName,
    setEditingPageName,
    handleSwitchPage,
    handleStartRenamePage,
    handleSavePageName,
    handleDeletePage,
    handleAddPage,
    handleUpdatePageArchitectureState,
    handleUpdatePageReviewStatus,
    handleQuickSpawnNode,
    handleExportSvg,
    handleAutoLayout,
    handleRunOrthogonalAutoRoute
  } = editing;
  return (
    <>
      {/* ==================== 1. DOCUMENT TABS (Vyer / Canvas Pages) ==================== */}
      <div className="bg-slate-900/90 border-b border-slate-800 px-4 py-1.5 flex flex-wrap items-center justify-between z-10 select-none gap-2 min-w-0">
        {/* Left: Page Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto overflow-y-hidden min-w-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {!isLeftSidebarOpen && (
            <button
              onClick={toggleLeftSidebar}
              title="Visa katalogpanel (Kortkommando: B)"
              className="bg-slate-950 hover:bg-slate-800 text-purple-400 hover:text-purple-300 border border-slate-800 hover:border-purple-500/50 px-2.5 py-1 rounded-lg transition-all font-bold text-xs flex items-center gap-1.5 mr-1 shrink-0 shadow-sm"
            >
              <PanelLeftOpen />
              <span className="text-[10px] uppercase tracking-wider font-extrabold hidden md:inline">Katalog</span>
              <kbd className="text-[9px] px-1 bg-slate-900 border border-slate-800 rounded text-slate-500 font-mono">B</kbd>
            </button>
          )}

          {pages.map(page => (
            <div
              key={page.id}
              onClick={() => handleSwitchPage(page.id)}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border font-bold text-xs cursor-pointer transition-all shrink-0 ${
                activePageId === page.id
                  ? "bg-purple-950/40 border-purple-500 text-purple-200 shadow"
                  : "bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700"
              }`}
            >
              {/* Architecture State Badge (Issue #18) */}
              {(() => {
                const archState = normalizeStudioArchitectureState(page.architectureState);
                return (
                  <span
                    className={`px-1.5 py-0.2 rounded text-[7px] font-mono font-extrabold uppercase tracking-wider border ${
                      archState === "AsIs"
                        ? "bg-sky-950 text-sky-400 border-sky-700/60"
                        : archState === "Transition"
                          ? "bg-amber-950 text-amber-400 border-amber-700/60"
                          : "bg-emerald-950 text-emerald-400 border-emerald-700/60"
                    }`}
                  >
                    {archState === "AsIs" ? "Nuläge" : archState === "Transition" ? "Omställning" : "Målbild"}
                  </span>
                );
              })()}

              {normalizePageReviewStatus(page.reviewStatus) === "Approved" && (
                <span className="text-[9px] text-purple-400" title="Granskad / Fastställd vy (Låst)">🔒</span>
              )}

              {stepByPageId[page.id] && (
                <span
                  className="px-1.5 py-0.5 rounded bg-purple-950/90 border border-purple-500/40 text-purple-200 text-[9px] font-mono"
                  title={`${stepByPageId[page.id].initiativeName} (${stepByPageId[page.id].status})`}
                >
                  🎯 {stepByPageId[page.id].stepTitle}
                </span>
              )}

              {editingPageId === page.id ? (
                <input
                  type="text"
                  autoFocus
                  value={editingPageName}
                  onChange={e => setEditingPageName(e.target.value)}
                  onBlur={() => handleSavePageName(page.id)}
                  onKeyDown={e => {
                    if (e.key === "Enter") handleSavePageName(page.id);
                    if (e.key === "Escape") setEditingPageId(null);
                  }}
                  onClick={e => e.stopPropagation()}
                  className="bg-slate-900 text-white outline-none border border-purple-500 px-1 py-0.5 rounded text-xs w-32 font-bold"
                />
              ) : (
                <span
                  onDoubleClick={(e) => {
                    if (canWriteStudio) handleStartRenamePage(page.id, page.name, e);
                  }}
                  title={canWriteStudio ? "Dubbelklicka för att byta namn" : "Skrivskyddat läsläge"}
                >
                  {page.name}
                </span>
              )}

              {/* Delete cross */}
              <button
                type="button"
                disabled={!canWriteStudio}
                onClick={(e) => handleDeletePage(page.id, e)}
                className="text-slate-500 hover:text-rose-400 disabled:opacity-40 disabled:cursor-not-allowed text-[10px] ml-1 p-0.5 rounded hover:bg-slate-800"
                title={canWriteStudio ? "Ta bort denna vy" : "Kräver skrivrättighet i EA Studio (studio.write)"}
              >
                &times;
              </button>
            </div>
          ))}

          {/* New page button */}
          <button
            type="button"
            disabled={!canWriteStudio}
            onClick={handleAddPage}
            className="bg-slate-950 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed text-slate-400 hover:text-white border border-slate-800 px-2 py-1.5 rounded-lg transition-colors font-bold text-xs flex items-center justify-center gap-1 shrink-0"
            title={canWriteStudio ? "Skapa ny tom vy" : "Kräver skrivrättighet i EA Studio (studio.write)"}
          >
            <Plus /> Ny vy
          </button>

          <button
            type="button"
            disabled={!canWriteStudio}
            onClick={handleCreateNextStatePage}
            className="bg-slate-950 hover:bg-purple-950/60 disabled:opacity-40 disabled:cursor-not-allowed text-purple-300 hover:text-white border border-purple-500/30 px-2.5 py-1.5 rounded-lg transition-colors font-bold text-[11px] flex items-center justify-center gap-1 shrink-0"
            title={
              canWriteStudio
                ? "Klona aktiv flik till nästa arkitekturläge (Nuläge → Omställning → Målbild) med bibehållna APM-IDn"
                : "Kräver skrivrättighet i EA Studio (studio.write)"
            }
          >
            ⏭️ Skapa nästa läge
          </button>
        </div>

        {/* Right: Board Status & Title */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 bg-slate-950/80 border border-slate-800 rounded-lg p-0.5 select-none">
            <select
              disabled={!canWriteStudio}
              value={normalizeStudioArchitectureState(pages.find(p => p.id === activePageId)?.architectureState)}
              onChange={e => handleUpdatePageArchitectureState(activePageId, e.target.value as ArchitectureState)}
              className="bg-transparent text-[10px] font-bold text-slate-300 outline-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed py-0.5 px-1.5 rounded hover:bg-slate-800"
              title="Arkitekturstatus: Nuläge, Omställning eller Målbild"
            >
              <option value="Target">🎯 Målbild</option>
              <option value="Transition">🔄 Omställning</option>
              <option value="AsIs">📍 Nuläge</option>
            </select>

            <span className="text-slate-700">|</span>

            <select
              disabled={!canWriteStudio}
              value={normalizePageReviewStatus(pages.find(p => p.id === activePageId)?.reviewStatus)}
              onChange={e => handleUpdatePageReviewStatus(activePageId, e.target.value as ReviewStatus)}
              className="bg-transparent text-[10px] font-bold text-slate-300 outline-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed py-0.5 px-1.5 rounded hover:bg-slate-800"
              title="Granskningsstatus: Utkast, Granskning eller Fastställd"
            >
              <option value="Draft">✏️ Utkast</option>
              <option value="InReview">👀 Under granskning</option>
              <option value="Approved">🔒 Fastställd (Låst)</option>
            </select>
          </div>

          <button
            type="button"
            onClick={collabStatus === "synced" ? undefined : onRetryCollab}
            title={
              collabStatus === "synced"
                ? "Realtidssynk (Yjs) är ansluten och synkroniserad"
                : "Klicka för att återansluta realtidssynk (Yjs)"
            }
            className={`flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[10px] font-bold transition-colors ${
              collabStatus === "synced"
                ? "bg-emerald-950/30 border-emerald-500/30 text-emerald-300 cursor-default"
                : collabStatus === "connecting" || collabStatus === "disconnected"
                  ? "bg-amber-950/30 border-amber-500/40 text-amber-300 hover:bg-amber-900/40 cursor-pointer"
                  : "bg-rose-950/40 border-rose-500/40 text-rose-300 hover:bg-rose-900/40 cursor-pointer"
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                collabStatus === "synced"
                  ? "bg-emerald-400"
                  : collabStatus === "connecting" || collabStatus === "disconnected"
                    ? "bg-amber-400 animate-pulse"
                    : "bg-rose-400"
              }`}
            />
            <span>
              {collabStatus === "synced"
                ? "Yjs Live"
                : collabStatus === "connecting"
                  ? "Yjs Ansluter…"
                  : collabStatus === "disconnected"
                    ? "Yjs Frånkopplad"
                    : collabStatus === "unavailable"
                      ? "Yjs 503"
                      : "Yjs 4401"}
            </span>
          </button>

          <span className="text-[10px] font-extrabold font-mono text-purple-400 bg-purple-950/20 px-2 py-1 rounded-lg border border-purple-500/25 select-text truncate max-w-[240px]">
            {activeBoardName}
          </span>
        </div>
      </div>

      {/* ==================== 2. RIBBON TOOLBAR TABS (Word-stil) ==================== */}
      <div className="bg-slate-950/90 border-b border-slate-800/80 px-4 py-1.5 flex flex-wrap items-center justify-between z-10 select-none gap-2 min-w-0">
        <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
          {/* Word-style Category Tabs */}
          <div className="flex flex-wrap items-center gap-1 border-r border-slate-800 pr-3 shrink-0">
            <button
              onClick={() => setToolbarTab("start")}
              className={`px-2.5 py-1 rounded-md text-[10px] font-extrabold uppercase tracking-wider transition-all ${
                toolbarTab === "start"
                  ? "bg-purple-600 text-white shadow-xs"
                  : "text-slate-400 hover:text-slate-200 hover:bg-slate-900"
              }`}
            >
              Start & Åtgärder
            </button>
            <button
              onClick={() => setToolbarTab("analysis")}
              className={`px-2.5 py-1 rounded-md text-[10px] font-extrabold uppercase tracking-wider transition-all ${
                toolbarTab === "analysis"
                  ? "bg-purple-600 text-white shadow-xs"
                  : "text-slate-400 hover:text-slate-200 hover:bg-slate-900"
              }`}
            >
              Analys & Matriser
            </button>
            <button
              onClick={() => setToolbarTab("view")}
              className={`px-2.5 py-1 rounded-md text-[10px] font-extrabold uppercase tracking-wider transition-all ${
                toolbarTab === "view"
                  ? "bg-purple-600 text-white shadow-xs"
                  : "text-slate-400 hover:text-slate-200 hover:bg-slate-900"
              }`}
            >
              Vy & Hjälp
            </button>
          </div>

          {/* TAB CONTENT: START */}
          {toolbarTab === "start" && (
            <div className="flex flex-wrap items-center gap-2 min-w-0 animate-in fade-in duration-150">
              <button
                type="button"
                disabled={!canWriteStudio}
                onClick={() => setShowPalette(prev => !prev)}
                className={`font-bold px-2.5 py-1 rounded-lg text-[10px] uppercase tracking-wider transition-colors flex items-center gap-1.5 border shadow-xs disabled:opacity-40 disabled:cursor-not-allowed ${
                  showPalette
                    ? "bg-purple-950 border-purple-400 text-purple-200 ring-2 ring-purple-500/30"
                    : "bg-slate-900 hover:bg-slate-800 text-slate-200 border-slate-700"
                }`}
                title={canWriteStudio ? "Öppna/stäng TOGAF-verktygslådan för noder (Kortkommando: P)" : "Kräver skrivrättighet i EA Studio (studio.write)"}
              >
                🎨 Palett <kbd className="text-[8px] px-1 bg-slate-950 border border-slate-700 rounded text-slate-400 font-mono">P</kbd>
              </button>

              <button
                type="button"
                disabled={!canWriteStudio}
                onClick={handleSaveBoard}
                className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-extrabold px-3 py-1 rounded-lg text-[10px] uppercase tracking-wider transition-colors flex items-center gap-1 shadow-xs"
                title={canWriteStudio ? "Spara board till PostgreSQL" : "Kräver skrivrättighet i EA Studio (studio.write)"}
              >
                <Save /> Spara tavla
              </button>

              <button
                type="button"
                onClick={handleExportSvg}
                className="bg-sky-600 hover:bg-sky-500 text-white font-extrabold px-2.5 py-1 rounded-lg text-[10px] uppercase tracking-wider transition-colors flex items-center gap-1 shadow-xs"
                title="Exportera aktiv flik som vektoriserad SVG-grafik"
              >
                <DownloadCloud /> SVG
              </button>

              <button
                type="button"
                disabled={!canWriteStudio}
                onClick={() => handleAutoLayout("TB")}
                className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-extrabold px-2.5 py-1 rounded-lg text-[10px] uppercase tracking-wider transition-colors flex items-center gap-1 shadow-xs"
                title={canWriteStudio ? "Organisera canvas-noder automatiskt med korsningsfri hierarkisk layout (Dagre)" : "Kräver skrivrättighet i EA Studio (studio.write)"}
              >
                <Sparkles /> Auto-Layout
              </button>

              <button
                type="button"
                disabled={!canWriteStudio}
                onClick={handleRunOrthogonalAutoRoute}
                className="bg-slate-900 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed text-sky-300 border border-sky-500/40 font-extrabold px-2.5 py-1 rounded-lg text-[10px] uppercase tracking-wider transition-colors flex items-center gap-1 shadow-xs"
                title={canWriteStudio ? "Kör A* ortogonal auto-router, portseparering och kollisionsfri etikettplacering utan att flytta noder" : "Kräver skrivrättighet i EA Studio (studio.write)"}
              >
                🔀 Auto-routa (A*)
              </button>

              <button
                type="button"
                disabled={!canWriteStudio || !canWriteApm}
                onClick={handlePrepareBatchPublish}
                className="bg-purple-700 hover:bg-purple-600 disabled:opacity-40 disabled:cursor-not-allowed text-white font-extrabold px-3 py-1 rounded-lg text-[10px] uppercase tracking-wider transition-colors flex items-center gap-1.5 border border-purple-500/30 shadow-xs"
                title={
                  canWriteStudio && canWriteApm
                    ? "Verifiera och publicera skissade noder till officiella APM-registret"
                    : "Kräver studio.write och apm.write"
                }
              >
                <UploadCloud /> Publicera till APM
              </button>

              <button
                type="button"
                disabled={!canWriteStudio}
                onClick={handleDeleteActiveBoard}
                className="bg-rose-950/80 hover:bg-rose-900 disabled:opacity-40 disabled:cursor-not-allowed border border-rose-500/30 text-rose-300 font-bold px-2 py-1 rounded-lg text-[10px] transition-colors"
                title={canWriteStudio ? "Radera board permanent" : "Kräver skrivrättighet i EA Studio (studio.write)"}
              >
                Radera
              </button>
            </div>
          )}

          {/* TAB CONTENT: ANALYS & MATRISER */}
          {toolbarTab === "analysis" && (
            <div className="flex flex-wrap items-center gap-2 min-w-0 animate-in fade-in duration-150">
              <button
                onClick={() => setShowMatrixModal(true)}
                className="bg-slate-900 hover:bg-slate-800 text-purple-300 font-bold px-2.5 py-1 rounded-lg text-[10px] uppercase tracking-wider transition-colors flex items-center gap-1.5 border border-purple-500/30 shadow-xs"
                title="Öppna Spårbarhets- och CRUD-matris"
              >
                📊 Spårbarhetsmatris
              </button>

              <button
                onClick={() => setShowCompareModal(true)}
                className="bg-slate-900 hover:bg-slate-800 text-purple-300 font-bold px-2.5 py-1 rounded-lg text-[10px] uppercase tracking-wider transition-colors flex items-center gap-1.5 border border-purple-500/30 shadow-xs"
                title="Jämför flik med APM Sanningsregister"
              >
                ⚖️ Jämför mot APM
              </button>

              <button
                onClick={() => setShowPageCompareModal(true)}
                className="bg-slate-900 hover:bg-slate-800 text-sky-300 font-bold px-2.5 py-1 rounded-lg text-[10px] uppercase tracking-wider transition-colors flex items-center gap-1 border border-sky-500/30 shadow-xs"
                title="Jämför 2–10 flikar sida vid sida (Nuläge / Omställning / Målbild)"
              >
                📑 Jämför flikar
              </button>

              <button
                type="button"
                disabled={!canWriteApm}
                onClick={() => setShowProposeImpactsModal(true)}
                className="bg-slate-900 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed text-emerald-300 font-bold px-2.5 py-1 rounded-lg text-[10px] uppercase tracking-wider transition-colors flex items-center gap-1 border border-emerald-500/30 shadow-xs"
                title={
                  canWriteApm
                    ? "Skicka markerad förändringsstatus & Ersätts av-relationer som påverkansförslag till ett Initiativ i APM Lens"
                    : "Kräver skrivrättighet i APM Lens (apm.write)"
                }
              >
                📤 Föreslå påverkan
              </button>

              <div className="flex items-center gap-1.5 bg-slate-900 border border-purple-500/40 rounded-lg px-2 py-0.5 select-none">
                <span className="text-[9px] font-bold text-purple-300">Lins:</span>
                <select
                  value={activeLensId}
                  onChange={e => handleSelectLens(e.target.value as LensId)}
                  className="bg-transparent text-[10px] font-bold text-slate-200 outline-none cursor-pointer py-0.5 rounded"
                  title="Aktivera datadriven lins med interaktiv teckenförklaring"
                >
                  {LENS_OPTIONS.map(opt => (
                    <option key={opt.id} value={opt.id} className="bg-slate-900 text-white">
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {/* TAB CONTENT: VY & HJÄLP */}
          {toolbarTab === "view" && (
            <div className="flex flex-wrap items-center gap-2 min-w-0 animate-in fade-in duration-150">
              <button
                onClick={() => setWorkspaceModalTab("catalog")}
                className="bg-slate-900 hover:bg-slate-800 text-purple-300 font-bold px-2.5 py-1 rounded-lg text-[10px] uppercase tracking-wider transition-colors flex items-center gap-1 border border-purple-500/30"
                title="Öppna arbetsyteövergripande modellkatalog över alla rittavlor"
              >
                🗂️ Modellkatalog
              </button>

              <button
                onClick={() => setWorkspaceModalTab("versions")}
                className="bg-slate-900 hover:bg-slate-800 text-sky-300 font-bold px-2.5 py-1 rounded-lg text-[10px] uppercase tracking-wider transition-colors flex items-center gap-1 border border-sky-500/30"
                title="Visa versionshistorik, spara ögonblicksbild och jämför diff för aktiv flik"
              >
                🕒 Versioner & Diff
              </button>
              <button
                onClick={() => setShowShortcuts(prev => !prev)}
                className={`font-bold px-2.5 py-1 rounded-lg text-[10px] uppercase tracking-wider transition-colors flex items-center gap-1 border shadow-xs ${
                  showShortcuts
                    ? "bg-amber-950 border-amber-400 text-amber-200"
                    : "bg-slate-900 hover:bg-slate-800 text-slate-300 border-slate-700"
                }`}
                title="Visa/dölj interaktiva genvägar"
              >
                💡 Interaktiva Tips
              </button>

              <button
                onClick={() => setShowGuideModal(true)}
                className="bg-slate-900 hover:bg-slate-800 text-slate-300 font-bold px-2.5 py-1 rounded-lg text-[10px] uppercase tracking-wider transition-colors flex items-center gap-1 border border-slate-700/50"
                title="Visa Användarguide & Struktur"
              >
                ❓ Användarguide
              </button>

              <div className="text-[10px] text-slate-500 font-mono tracking-wider px-2 border-l border-slate-800">
                {pages.length} vyer • {nodesCount} noder
              </div>
            </div>
          )}
        </div>

        {/* Right: Inspector Toggle (Always Accessible) */}
        <div className="flex items-center gap-2">
          {!isInspectorOpen && (
            <button
              onClick={toggleInspector}
              title="Visa inspektör (Kortkommando: I)"
              className={`bg-slate-900 hover:bg-slate-800 text-purple-400 hover:text-purple-300 border px-2.5 py-1 rounded-lg transition-all font-bold text-xs flex items-center gap-1.5 shrink-0 shadow-sm ${
                selectedNodeId || selectedEdgeId
                  ? "border-purple-500 ring-2 ring-purple-500/30"
                  : "border-slate-800 hover:border-purple-500/50"
              }`}
            >
              <PanelRightOpen />
              <span className="text-[10px] uppercase tracking-wider font-extrabold hidden md:inline">Inspektör</span>
              {(selectedNodeId || selectedEdgeId) && (
                <span className="w-1.5 h-1.5 rounded-full bg-purple-400 animate-pulse" />
              )}
              <kbd className="text-[9px] px-1 bg-slate-950 border border-slate-800 rounded text-slate-500 font-mono">I</kbd>
            </button>
          )}
        </div>
      </div>

      {/* ==================== ARCHIMATE STENCIL TOOLBOX (Collapsible - Toggle with 'P' or Toolbar) ==================== */}
      {showPalette && (
        <div className="absolute top-4 left-4 z-30 bg-slate-900/95 border border-slate-700 rounded-2xl p-3 shadow-2xl backdrop-blur flex flex-col gap-2.5 w-80">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2 select-none">
            <div className="flex items-center gap-2">
              <span className="text-sm">🎨</span>
              <div>
                <div className="text-xs font-black text-white tracking-wider uppercase">TOGAF Stencilpalett</div>
                <div className="text-[8px] text-slate-400 font-medium">Klicka för att placera på canvasen</div>
              </div>
            </div>
            <button
              onClick={() => setShowPalette(false)}
              className="text-slate-400 hover:text-white text-xs font-bold w-6 h-6 flex items-center justify-center rounded-lg hover:bg-slate-800 transition-colors"
              title="Stäng palett (Kortkommando: P)"
            >
              ✕
            </button>
          </div>

          <div className="flex items-center gap-1 border-b border-slate-800 pb-2 select-none overflow-x-auto">
            {paletteGroups.map(grp => (
              <button
                key={grp.id}
                onClick={() => setActivePaletteGroup(grp.id)}
                className={`px-2 py-1 rounded-lg text-[9px] font-black uppercase tracking-wider transition-all border shrink-0 ${
                  activePaletteGroup === grp.id
                    ? "bg-slate-800 text-white shadow-sm ring-1 ring-white/20"
                    : "bg-slate-950/60 text-slate-400 border-slate-800/80 hover:text-slate-200"
                }`}
                style={{
                  borderLeftColor: grp.color,
                  borderLeftWidth: "3px"
                }}
                title={grp.label}
              >
                {grp.badge}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-1.5 max-h-[360px] overflow-y-auto pr-1">
            {objectTypes.filter(o => o.group === activePaletteGroup).map(obj => (
              <button
                key={obj.kind}
                onClick={() => handleQuickSpawnNode(obj.kind, `Ny ${obj.label}`, obj.label.toLowerCase())}
                className="flex items-center gap-2 p-1.5 rounded-xl border border-slate-800 bg-slate-950/70 hover:bg-slate-800/90 hover:border-slate-600 transition-all text-left group"
                title={`${obj.label}: ${obj.hint}`}
              >
                <span
                  className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border shadow-xs transition-transform group-hover:scale-105"
                  style={{ backgroundColor: `${obj.color}25`, borderColor: `${obj.color}80` }}
                >
                  <StencilIcon icon={obj.icon} kind={obj.kind} color={obj.color} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] font-bold text-slate-200 truncate group-hover:text-white">{obj.label}</div>
                  <div className="text-[7.5px] text-slate-400 truncate">{obj.hint}</div>
                </div>
              </button>
            ))}
            {activePaletteGroup === "workshop" && (
              <>
                <button
                  onClick={() => handleQuickSpawnNode("stickyNode", "Skriv anteckning...", "skiss")}
                  className="flex items-center gap-2 p-1.5 rounded-xl border border-slate-800 bg-slate-950/70 hover:bg-slate-800/90 hover:border-slate-600 transition-all text-left group"
                  title="Skapa Sticky Note / Post-it lapp"
                >
                  <span className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border bg-amber-100 border-amber-300 text-amber-800 text-xs font-black shadow-xs">
                    📝
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[10px] font-bold text-slate-200 truncate">Post-it</div>
                    <div className="text-[7.5px] text-slate-400 truncate">Workshop-anteckning</div>
                  </div>
                </button>
                <button
                  onClick={() => handleQuickSpawnNode("groupNode", "Ny Grupp", "grupp")}
                  className="flex items-center gap-2 p-1.5 rounded-xl border border-slate-800 bg-slate-950/70 hover:bg-slate-800/90 hover:border-slate-600 transition-all text-left group"
                  title="Skapa Group Element"
                >
                  <span className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border border-dashed border-slate-500 bg-slate-800 text-slate-300 text-xs font-black shadow-xs">
                    ▢
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[10px] font-bold text-slate-200 truncate">Grupp</div>
                    <div className="text-[7.5px] text-slate-400 truncate">Visuell container</div>
                  </div>
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* ==================== INTERAKTIVA GENVÄGAR (Collapsible Popover) ==================== */}
      {showShortcuts && (
        <div className="absolute bottom-6 left-4 z-30 bg-slate-900/95 border border-slate-700 backdrop-blur p-3.5 rounded-2xl shadow-2xl text-[10px] text-slate-300 space-y-1.5 select-none w-80 border-l-4 border-l-purple-500 animate-in fade-in slide-in-from-bottom-2">
          <div className="flex items-center justify-between pb-1 border-b border-slate-800">
            <span className="font-extrabold text-white flex items-center gap-1.5">
              <span>💡</span>
              <span>Interaktiva Genvägar</span>
            </span>
            <button
              onClick={() => setShowShortcuts(false)}
              className="text-slate-400 hover:text-white text-xs px-1 rounded hover:bg-slate-800 transition-colors"
            >
              ✕
            </button>
          </div>
          <div>• <strong className="text-purple-300">Skriv på noden:</strong> Klicka direkt i textfältet för att namnge.</div>
          <div>• <strong className="text-amber-300">Dubbelklicka flik:</strong> Byt namn på flikarna längst upp.</div>
          <div>• <strong className="text-emerald-300">Dra pilar:</strong> Dra mellan anslutningspunkter för att skapa relationer.</div>
          <div>• <strong className="text-sky-300">Kortkommandon:</strong> <kbd className="px-1 bg-slate-800 rounded font-mono text-[9px] text-purple-300 border border-slate-700">P</kbd> för Palett, <kbd className="px-1 bg-slate-800 rounded font-mono text-[9px] text-purple-300 border border-slate-700">I</kbd> för Inspektör, <kbd className="px-1 bg-slate-800 rounded font-mono text-[9px] text-purple-300 border border-slate-700">B</kbd> för Sidomeny.</div>
        </div>
      )}
    </>
  );
}
