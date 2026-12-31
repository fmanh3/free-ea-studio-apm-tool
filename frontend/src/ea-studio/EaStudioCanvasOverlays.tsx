import type { Dispatch, SetStateAction } from "react";
import { useAuthPermissions } from "../auth/authPermissionsHook";
import { Check } from "./eaStudioIconsAndStencils";
import { LensLegendPanel } from "./LensLegendPanel";
import { useEaStudio } from "./useEaStudio";

export interface EaStudioCanvasBannersProps {
  isReviewedLocked: boolean;
  isPermissionReadOnly?: boolean;
}

export function EaStudioCanvasBanners({ isReviewedLocked, isPermissionReadOnly = false }: EaStudioCanvasBannersProps) {
  const { core, collab, storage, editing } = useEaStudio();
  const { activePageId } = core;
  const { collabError, handleRetryCollabConnection: onRetryCollab } = collab;
  const { saveError, saveConflict, setSaveError, handleSaveBoard, handleReloadActivePage } = storage;
  const { handleUpdatePageReviewStatus } = editing;
  return (
    <>
      {collabError && (
        <div
          role="alert"
          className="bg-amber-950/90 border-b border-amber-500/50 px-4 py-2 text-xs text-amber-100 flex items-center justify-between gap-3 z-20"
        >
          <span className="font-semibold">🔌 {collabError}</span>
          <button
            type="button"
            onClick={onRetryCollab}
            className="px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-500 text-white font-bold text-[10px] uppercase tracking-wider shrink-0 cursor-pointer"
          >
            Återanslut Yjs
          </button>
        </div>
      )}

      {saveError && (
        <div
          role="alert"
          className="bg-rose-950/90 border-b border-rose-500/50 px-4 py-2 text-xs text-rose-100 flex items-center justify-between gap-3 z-20"
        >
          <span className="font-semibold">⚠️ {saveError}</span>
          <div className="flex items-center gap-2 shrink-0">
            {saveConflict && (
              <button
                type="button"
                onClick={() => void handleReloadActivePage()}
                className="px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-500 text-white font-bold text-[10px] uppercase tracking-wider"
              >
                Ladda om flik
              </button>
            )}
            <button
              type="button"
              onClick={handleSaveBoard}
              className="px-2.5 py-1 rounded bg-rose-700 hover:bg-rose-600 text-white font-bold text-[10px] uppercase tracking-wider"
            >
              Försök igen
            </button>
            <button
              type="button"
              onClick={() => setSaveError(null)}
              className="text-rose-300 hover:text-white font-bold text-xs px-1.5"
              aria-label="Stäng felmeddelande"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {isPermissionReadOnly && (
        <div
          data-testid="studio-readonly-banner"
          className="bg-sky-950/70 border-b border-sky-500/40 px-4 py-1.5 text-[10px] text-sky-200 flex items-center justify-between z-10 font-medium"
        >
          <span className="flex items-center gap-1.5">
            <span>👁️</span>
            <span>Skrivskyddat läsläge (<code>studio.read</code>): du kan navigera rittavlor, linser och exportera SVG, men ändringar är inaktiverade.</span>
          </span>
        </div>
      )}

      {isReviewedLocked && (
        <div className="bg-purple-950/70 border-b border-purple-500/40 px-4 py-1.5 text-[10px] text-purple-200 flex items-center justify-between z-10 font-medium">
          <span className="flex items-center gap-1.5">
            <span>🔒</span>
            <span>Denna vy är <strong>fastställd och granskad</strong>. Innehållet är skrivskyddat för att förhindra oavsiktliga ändringar.</span>
          </span>
          {!isPermissionReadOnly && (
            <button
              onClick={() => handleUpdatePageReviewStatus(activePageId, "Draft")}
              className="text-[9px] underline font-bold text-purple-300 hover:text-white"
            >
              Lås upp för redigering
            </button>
          )}
        </div>
      )}
    </>
  );
}

export function EaStudioCanvasOverlays() {
  const { canWriteStudio } = useAuthPermissions();
  const { core, collab, lenses, editing } = useEaStudio();
  const { otherCursors } = collab;
  const { nodeContextMenu, nodes, historyNodeId, setHistoryNodeId, selectedNodeId, activeOverlay } = core;
  const {
    handleExpandFromApmGraph,
    lensEvaluation,
    activeLensBucketKey,
    setActiveLensBucketKey,
    handleSelectLens,
    handleUpdateActiveOverlay
  } = lenses;
  const { handleUpdateNodeZIndex, handleDeleteNodeById } = editing;
  return (
    <>
      {/* Real-time Collaborative Cursors */}
      {otherCursors.map(cursor => (
        <div
          key={cursor.id}
          style={{
            position: "absolute",
            left: cursor.x,
            top: cursor.y,
            pointerEvents: "none",
            zIndex: 9999,
            transition: "left 0.08s ease-out, top 0.08s ease-out"
          }}
          className="flex items-center gap-1.5 animate-fadeIn select-none"
        >
          <svg
            className="w-4 h-4 drop-shadow-md text-purple-500 fill-current"
            viewBox="0 0 24 24"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path d="M4.5 3.21a.5.5 0 0 0-.76.54l3.12 11.23a.5.5 0 0 0 .93.07l2.12-4.14 4.14-2.12a.5.5 0 0 0-.07-.93L4.5 3.21z" />
          </svg>
          <div className={`px-2 py-0.5 rounded text-[8px] font-bold uppercase tracking-wide border shadow bg-slate-950/90 whitespace-nowrap ${
            cursor.color || "text-slate-400 border-slate-800"
          }`}>
            {cursor.name}
          </div>
        </div>
      ))}

      {/* Custom Right-Click Context Menu for Elements */}
      {nodeContextMenu && (
        <div
          style={{
            position: "absolute",
            left: nodeContextMenu.x,
            top: nodeContextMenu.y,
            zIndex: 10000
          }}
          className="bg-slate-900/95 border border-slate-800 backdrop-blur rounded-xl p-1.5 shadow-2xl w-48 animate-fadeIn select-none font-sans text-xs space-y-0.5"
        >
          <div className="px-2.5 py-1 text-[9px] font-black text-slate-500 uppercase tracking-widest border-b border-slate-850/60 pb-1.5 mb-1 flex justify-between items-center">
            <span>Element</span>
            <span className="text-[8px] bg-slate-950 px-1 py-0.5 rounded font-mono border border-slate-800">
              {nodes.find(n => n.id === nodeContextMenu.id)?.type?.substring(0, 8)}
            </span>
          </div>

          <button
            onClick={() => setHistoryNodeId(nodeContextMenu.id)}
            className="w-full text-left px-2.5 py-1.5 rounded-lg text-slate-200 hover:bg-slate-800/80 font-bold flex items-center gap-2 transition-all"
          >
            <svg className="w-3.5 h-3.5 text-purple-400 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="16" x2="12" y2="12" />
              <line x1="12" y1="8" x2="12.01" y2="8" />
            </svg>
            <span>Visa skapardetaljer</span>
          </button>

          <button
            onClick={() => handleExpandFromApmGraph(nodeContextMenu.id)}
            className="w-full text-left px-2.5 py-1.5 rounded-lg text-emerald-300 hover:bg-emerald-950/50 font-bold flex items-center gap-2 transition-all"
          >
            <span>🕸️</span>
            <span>Utvidga från APM-graf</span>
          </button>

          <div className="px-2.5 py-1 text-[9px] font-black text-slate-500 uppercase tracking-widest border-t border-slate-850/60 pt-1.5 mt-1">
            Skiktning
          </div>

          <button
            disabled={!canWriteStudio}
            onClick={() => handleUpdateNodeZIndex(nodeContextMenu.id, "front")}
            className="w-full text-left px-2.5 py-1.5 rounded-lg text-slate-300 hover:bg-slate-800/80 disabled:opacity-40 font-semibold flex items-center gap-2 transition-all"
          >
            <svg className="w-3.5 h-3.5 text-purple-400 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="18 15 12 9 6 15" />
            </svg>
            <span>Flytta längst fram</span>
          </button>

          <button
            disabled={!canWriteStudio}
            onClick={() => handleUpdateNodeZIndex(nodeContextMenu.id, "forward")}
            className="w-full text-left px-2.5 py-1.5 rounded-lg text-slate-300 hover:bg-slate-800/80 disabled:opacity-40 font-semibold flex items-center gap-2 transition-all"
          >
            <svg className="w-3.5 h-3.5 text-purple-400/70 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="18 15 12 9 6 15" />
            </svg>
            <span>Flytta framåt</span>
          </button>

          <button
            disabled={!canWriteStudio}
            onClick={() => handleUpdateNodeZIndex(nodeContextMenu.id, "backward")}
            className="w-full text-left px-2.5 py-1.5 rounded-lg text-slate-300 hover:bg-slate-800/80 disabled:opacity-40 font-semibold flex items-center gap-2 transition-all"
          >
            <svg className="w-3.5 h-3.5 text-slate-500/70 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="6 9 12 15 18 9" />
            </svg>
            <span>Flytta bakåt</span>
          </button>

          <button
            disabled={!canWriteStudio}
            onClick={() => handleUpdateNodeZIndex(nodeContextMenu.id, "back")}
            className="w-full text-left px-2.5 py-1.5 rounded-lg text-slate-300 hover:bg-slate-800/80 disabled:opacity-40 font-semibold flex items-center gap-2 transition-all"
          >
            <svg className="w-3.5 h-3.5 text-slate-400 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="6 9 12 15 18 9" />
            </svg>
            <span>Skicka längst bak</span>
          </button>

          <div className="border-t border-slate-850/60 my-1"></div>

          <button
            disabled={!canWriteStudio}
            onClick={() => handleDeleteNodeById(nodeContextMenu.id)}
            className="w-full text-left px-2.5 py-1.5 rounded-lg text-rose-400 hover:bg-rose-500/10 disabled:opacity-40 font-bold flex items-center gap-2 transition-all"
          >
            <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="3 6 5 6 21 6" />
              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
              <line x1="10" y1="11" x2="10" y2="17" />
              <line x1="14" y1="11" x2="14" y2="17" />
            </svg>
            <span>Ta bort element</span>
          </button>
        </div>
      )}

      {/* Floating Creator Details Card */}
      {historyNodeId && (
        <div
          style={{
            position: "absolute",
            left: nodeContextMenu ? nodeContextMenu.x + 200 : 350,
            top: nodeContextMenu ? nodeContextMenu.y : 180,
            zIndex: 10001
          }}
          className="bg-slate-900 border border-slate-800 backdrop-blur rounded-xl p-3 shadow-2xl w-52 animate-fadeIn select-none font-sans text-xs space-y-2 border-l-4 border-l-purple-500"
        >
          <div className="flex items-center gap-1.5 border-b border-slate-800 pb-1.5 mb-1.5">
            <svg className="w-3.5 h-3.5 text-purple-400 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="16" x2="12" y2="12" />
              <line x1="12" y1="8" x2="12.01" y2="8" />
            </svg>
            <span className="font-extrabold text-white text-[11px]">Skapardetaljer</span>
          </div>
          <div className="space-y-1">
            <div className="text-[10px] text-slate-500 font-bold uppercase tracking-wider">Skapad av</div>
            <div className="text-xs text-white font-bold">{nodes.find(n => n.id === historyNodeId)?.data?.createdBy || "System-initial"}</div>
          </div>
          <div className="space-y-1">
            <div className="text-[10px] text-slate-500 font-bold uppercase tracking-wider">Tidpunkt</div>
            <div className="text-[11px] text-slate-300 font-medium font-mono">{nodes.find(n => n.id === historyNodeId)?.data?.createdAt || "2026-10-06 12:00"}</div>
          </div>
          <button
            onClick={() => setHistoryNodeId(null)}
            className="w-full text-center py-1 rounded bg-slate-950 hover:bg-slate-850 text-slate-400 hover:text-white border border-slate-850 text-[10px] font-bold mt-1.5 transition-all"
          >
            Stäng info
          </button>
        </div>
      )}

      {/* Interactive Data-Driven Lens Legend Panel (#80) */}
      <LensLegendPanel
        evaluation={lensEvaluation}
        activeBucketKey={activeLensBucketKey}
        onToggleBucket={setActiveLensBucketKey}
        onChangeLens={handleSelectLens}
        selectedNodeDetail={selectedNodeId ? lensEvaluation?.nodeStyles?.[selectedNodeId] : undefined}
      />

      {/* Floating Legend for active Overlay (Issue #24) */}
      {activeOverlay !== "standard" && (
        <div className="absolute bottom-4 right-4 z-30 bg-slate-900/95 border border-slate-800 rounded-xl p-2.5 shadow-2xl backdrop-blur flex items-center gap-3 text-[9px] font-bold select-none">
          <span className="text-purple-400 font-mono uppercase tracking-wider">
            {activeOverlay === "time" ? "TIME-Filter" : activeOverlay === "security" ? "Säkerhetsfilter" : "Livscykelfilter"}:
          </span>
          {activeOverlay === "time" && (
            <>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-500" /> Invest</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-500" /> Tolerate</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-sky-500" /> Migrate</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-rose-500" /> Eliminate</span>
            </>
          )}
          {activeOverlay === "security" && (
            <>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-500" /> Public</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-sky-500" /> Internal</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-500" /> Confidential</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-rose-500" /> Restricted</span>
            </>
          )}
          {activeOverlay === "lifecycle" && (
            <>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-500" /> Stabil</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-500" /> Varning</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-rose-500" /> EOL-Risk</span>
            </>
          )}
          <button
            onClick={() => handleUpdateActiveOverlay("standard")}
            className="ml-2 text-slate-500 hover:text-white"
            title="Återställ till standardfärger"
          >
            ✕
          </button>
        </div>
      )}
    </>
  );
}

export interface EaStudioBatchPublishAndGuideModalsProps {
  showGuideModal: boolean;
  setShowGuideModal: Dispatch<SetStateAction<boolean>>;
}

export function EaStudioBatchPublishAndGuideModals({
  showGuideModal,
  setShowGuideModal
}: EaStudioBatchPublishAndGuideModalsProps) {
  const { lenses } = useEaStudio();
  const { showPublishModal, setShowPublishModal, publishForm, setPublishForm, handleCommitBatchPublish } = lenses;
  return (
    <>
      {showPublishModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-xl max-w-2xl w-full p-6 shadow-2xl flex flex-col justify-between max-h-[90vh] overflow-y-auto">
            <div className="border-b border-slate-800 pb-3 mb-4">
              <span className="text-[10px] text-purple-400 font-bold uppercase tracking-wider block">Avlämningsmilstolpe</span>
              <h3 className="text-base font-extrabold text-white">Verifiera & Publicera till APM-Katalog</h3>
              <p className="text-xs text-slate-400 mt-1">
                Följande {publishForm.length} noder ritades som skisser. För att slå samman dem med den formella APM-katalogen, fyll i de formella attributen (Sanningen).
              </p>
            </div>

            <div className="space-y-4 flex-1 overflow-y-auto pr-1">
              {publishForm.map((field, idx) => (
                <div key={field.id} className="bg-slate-950 p-4 rounded-lg border border-slate-800/80 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                  <div className="md:col-span-1">
                    <span className="text-[9px] text-slate-500 uppercase block font-bold font-mono">Skiss-namn</span>
                    <span className="font-extrabold text-white text-sm block mt-1">{field.name}</span>
                  </div>
                  <div>
                    <label className="text-[9px] text-slate-400 uppercase block font-bold font-mono mb-1">Ägande Team</label>
                    <select
                      value={field.owner}
                      onChange={e => {
                        const copy = [...publishForm];
                        copy[idx].owner = e.target.value;
                        setPublishForm(copy);
                      }}
                      className="w-full bg-slate-900 border border-slate-800 rounded p-1 text-white text-xs outline-none"
                    >
                      <option value="Team Customer Portal">Team Customer Portal</option>
                      <option value="Team Billing Hub">Team Billing Hub</option>
                      <option value="Team Core">Team Core</option>
                    </select>
                  </div>
                  <div>
                    <div className="flex justify-between items-center mb-1">
                      <label className="text-[9px] text-slate-400 uppercase block font-bold font-mono">Faktiskt Tempo (&tau;)</label>
                      <span className="text-[10px] font-mono font-bold text-purple-400">{field.tempo}m</span>
                    </div>
                    <input
                      type="range"
                      min="1"
                      max="60"
                      value={field.tempo}
                      onChange={e => {
                        const copy = [...publishForm];
                        copy[idx].tempo = Number(e.target.value);
                        setPublishForm(copy);
                      }}
                      className="w-full accent-purple-600 bg-slate-900"
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="flex gap-3 border-t border-slate-800 pt-4 mt-6">
              <button
                onClick={handleCommitBatchPublish}
                className="flex-1 bg-purple-600 hover:bg-purple-500 text-white font-extrabold py-2.5 rounded-lg text-xs transition-colors flex items-center justify-center gap-1"
              >
                <Check /> Godkänn & Publicera till APM
              </button>
              <button
                onClick={() => setShowPublishModal(false)}
                className="flex-1 bg-slate-800 hover:bg-rose-500 text-slate-300 font-bold py-2.5 rounded-lg text-xs transition-colors"
              >
                Avbryt
              </button>
            </div>
          </div>
        </div>
      )}

      {showGuideModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-xl max-w-2xl w-full p-6 shadow-2xl flex flex-col justify-between max-h-[85vh]">
            <div className="border-b border-slate-800 pb-3 mb-4 flex justify-between items-center">
              <div>
                <span className="text-[10px] text-purple-400 font-bold uppercase tracking-wider block">Dokumentation & Användarguide</span>
                <h3 className="text-base font-extrabold text-white">Hur fungerar EA Workspace?</h3>
              </div>
              <button
                onClick={() => setShowGuideModal(false)}
                className="text-slate-400 hover:text-white font-bold text-lg p-1"
              >
                &times;
              </button>
            </div>

            <div className="space-y-4 flex-1 overflow-y-auto text-xs text-slate-300 leading-relaxed pr-1">
              <div>
                <h4 className="font-extrabold text-white text-sm mb-1.5 flex items-center gap-1.5">🗂️ 1. Det tredelade arkivsystemet</h4>
                <p className="mb-2 text-slate-400">
                  För att tillgodose behoven hos både verksamhetsarkitekter (BA) och informationsarkitekter (IA) har vi en tydlig uppdelning:
                </p>
                <div className="bg-slate-950 p-3 rounded-lg border border-slate-800/80 font-mono text-[10.5px] leading-relaxed text-slate-400">
                  <span className="text-purple-400 font-bold">A. Domänmappar:</span> Strukturera hela företagslandskapet (stöder obegränsat med undermappar).<br/>
                  <span className="text-purple-400 font-bold">B. Rittavlor (Boards):</span> En whiteboard-yta för ett specifikt initiativ eller projekt.<br/>
                  <span className="text-purple-400 font-bold">C. Flikar (Sidor):</span> Dela upp en board i olika arkitekturlager (t.ex. Strategi, System, Data).
                </div>
              </div>

              <div>
                <h4 className="font-extrabold text-white text-sm mb-1.5 flex items-center gap-1.5">🛠️ 2. Modelleringsverktyg & Ikoner</h4>
                <p className="mb-1 text-slate-400">
                  Klicka på knapparna i den flytande verktygslådan till vänster för att placera element. Skriv namn direkt i boxarna på canvasen!
                </p>
                <ul className="list-disc pl-5 space-y-1 text-slate-400">
                  <li><span className="text-purple-300 font-bold">Lila (Strategi):</span> Förmåga, Resurs, Mål, Drivkraft, Värdeström.</li>
                  <li><span className="text-amber-300 font-bold">Gula (Verksamhet):</span> Process, Aktör/Roll, Gränssnitt, Tjänst, Verksamhetsobjekt.</li>
                  <li><span className="text-sky-300 font-bold">Blå (Applikation & Data):</span> Applikationskomponent, Informationsobjekt, Databas.</li>
                </ul>
              </div>

              <div>
                <h4 className="font-extrabold text-white text-sm mb-1.5 flex items-center gap-1.5">🔌 3. Smarta Connectorer & Pilar</h4>
                <p className="text-slate-400">
                  Dra pilar genom att hålla in cirkeln i botten på en nod och släppa på en annan. Klicka på pilen för att redigera dess stil i <b>Inspektören</b>:
                </p>
                <ul className="list-disc pl-5 space-y-1 text-slate-400 mt-1">
                  <li>Skriv <b>kopplings-etikett</b> (t.ex. <i>REST API</i>) direkt på linjen.</li>
                  <li>Välj stil: <b>Heldragen</b> (synkron), <b>Streckad</b> (asynkron/kö), eller <b>Tjock</b> (batch).</li>
                  <li>Välj färg och riktning (envägs, omvänd, dubbelriktad, streck).</li>
                </ul>
              </div>

              <div>
                <h4 className="font-extrabold text-white text-sm mb-1.5 flex items-center gap-1.5">🔍 4. Semantisk Grafsökning (Smart Graph Search)</h4>
                <p className="text-slate-400">
                  Skriv namnet på en tillgång (t.ex. <i>CRM Core</i>) i den lila sökrutan i sidomenyn till vänster och klicka på Sök. Systemet filtrerar direkt fram endast de whiteboards där detta system är inritat i hela organisationen!
                </p>
              </div>
            </div>

            <div className="border-t border-slate-800 pt-4 mt-4 text-center">
              <button
                onClick={() => setShowGuideModal(false)}
                className="bg-purple-600 hover:bg-purple-500 text-white font-extrabold px-6 py-2 rounded-lg text-xs transition-colors"
              >
                Jag förstår!
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
