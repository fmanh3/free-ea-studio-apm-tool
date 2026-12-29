import { AlertTriangle, Columns, Play } from "../ApmIcons";
import { isLifecycleEANode } from "../apmCoreTypes";
import type { EANodeByType } from "../apmCoreTypes";
import type { ArchitectureState, EANode } from "../apmQuestionsCatalog";
import { TechnicalObjectPortfolioView } from "../explorer/TechnicalObjectPortfolioView";

interface LifecyclePortfolioTabProps {
  nodes: EANode[];
  selectedQuestion: string;
  timeFilter: string;
  onChangeTimeFilter: (val: string) => void;
  lifecycleViewMode: "board" | "timeline";
  onChangeLifecycleViewMode: (mode: "board" | "timeline") => void;
  currentYear: number;
  onChangeCurrentYear: (year: number) => void;
  isPlaying: boolean;
  onTogglePlaying: () => void;
  onPausePlaying: () => void;
}

const BOARD_COLUMNS: Array<{
  state: ArchitectureState | "UNASSESSED";
  label: string;
  dotClass: string;
  matchNode: (n: EANode) => boolean;
}> = [
  {
    state: "AsIs",
    label: "As-Is (Befintligt Bestånd)",
    dotClass: "bg-blue-500 animate-pulse",
    matchNode: n => isLifecycleEANode(n) && n.architectureState === "AsIs"
  },
  {
    state: "Transition",
    label: "Transition (Övergångsfas)",
    dotClass: "bg-amber-500 animate-pulse",
    matchNode: n => isLifecycleEANode(n) && n.architectureState === "Transition"
  },
  {
    state: "Target",
    label: "Target (Målarkitektur)",
    dotClass: "bg-emerald-500 animate-pulse",
    matchNode: n => isLifecycleEANode(n) && n.architectureState === "Target"
  },
  {
    state: "UNASSESSED",
    label: "– (Ej bedömt)",
    dotClass: "bg-slate-500",
    matchNode: n => !isLifecycleEANode(n) || !n.architectureState
  }
];

export function LifecyclePortfolioTab({
  nodes,
  selectedQuestion,
  timeFilter,
  onChangeTimeFilter,
  lifecycleViewMode,
  onChangeLifecycleViewMode,
  currentYear,
  onChangeCurrentYear,
  isPlaying,
  onTogglePlaying,
  onPausePlaying
}: LifecyclePortfolioTabProps) {
  return (
    <div className="space-y-6 animate-fadeIn">
      {selectedQuestion === "A1-13" && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 shadow-md space-y-4">
          <div className="flex justify-between items-center bg-slate-900/40 pb-2 border-b border-slate-800/50">
            <h3 className="text-sm font-semibold text-slate-300 uppercase tracking-wider">Teknisk skuld vs. Verksamhetskritikalitet</h3>
            <span className="text-xs text-slate-500 font-mono">Metod: Heuristik</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
            <div className="bg-slate-950 rounded-xl p-4 border border-slate-800 flex flex-col justify-center">
              <span className="text-[10px] text-rose-400 font-extrabold uppercase tracking-widest block mb-4 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5" /> KRITISK OUTRETT RISKZONE
              </span>
              <div className="space-y-2 max-h-[140px] overflow-y-auto">
                {nodes
                  .filter(
                    (n): n is EANodeByType<"Applikation"> =>
                      n.type === "Applikation" && (n.techDebt === "Critical" || n.techDebt === "High")
                  )
                  .map(sys => (
                  <div key={sys.id} className="bg-slate-900 p-2.5 rounded-lg border border-rose-500/20 flex justify-between items-center">
                    <span className="text-xs font-bold text-white">{sys.name}</span>
                    <div className="flex gap-2">
                      <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${
                        sys.criticality === "Critical" ? "bg-rose-500/10 text-rose-400" : "bg-amber-500/10 text-amber-400"
                      }`}>{sys.criticality} Krit.</span>
                      <span className="text-[9px] bg-red-500/10 text-red-400 font-bold px-1.5 py-0.5 rounded">{sys.techDebt} Skuld</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="bg-slate-950/40 rounded-lg p-2.5 border border-slate-800 flex flex-col justify-between">
                <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider">TOLERATE (Hög skuld / Låg rel.)</span>
                <div className="flex flex-wrap gap-1 mt-1 max-h-[50px] overflow-y-auto">
                  {nodes.filter(n => n.type === "Applikation" && (n.techDebt === "High" || n.techDebt === "Critical") && n.criticality !== "Critical" && n.criticality !== "High").map(sys => (
                    <span key={sys.id} className="bg-slate-800 text-[9px] font-medium px-1.5 py-0.5 rounded text-slate-300">{sys.name}</span>
                  ))}
                </div>
              </div>

              <div className="bg-rose-500/5 rounded-lg p-2.5 border border-rose-500/25 flex flex-col justify-between">
                <span className="text-[10px] text-rose-400 font-bold uppercase tracking-wider">ELIMINATE / MIGRATE</span>
                <div className="flex flex-wrap gap-1 mt-1 max-h-[50px] overflow-y-auto">
                  {nodes.filter(n => n.type === "Applikation" && (n.techDebt === "High" || n.techDebt === "Critical") && (n.criticality === "Critical" || n.criticality === "High")).map(sys => (
                    <span key={sys.id} className="bg-rose-600/20 text-rose-200 text-[9px] font-medium px-1.5 py-0.5 rounded border border-rose-500/30">{sys.name}</span>
                  ))}
                </div>
              </div>

              <div className="bg-slate-950/20 rounded-lg p-2.5 border border-slate-800/50 flex flex-col justify-between">
                <span className="text-[10px] text-slate-600 font-bold uppercase tracking-wider">TOLERATE</span>
                <div className="flex flex-wrap gap-1 mt-1 max-h-[50px] overflow-y-auto">
                  {nodes.filter(n => n.type === "Applikation" && n.techDebt === "Low" && n.criticality !== "Critical" && n.criticality !== "High").map(sys => (
                    <span key={sys.id} className="bg-slate-900 text-[9px] text-slate-400 px-1.5 py-0.5 rounded">{sys.name}</span>
                  ))}
                </div>
              </div>

              <div className="bg-purple-500/5 rounded-lg p-2.5 border border-purple-500/25 flex flex-col justify-between">
                <span className="text-[10px] text-purple-400 font-bold uppercase tracking-wider">INVEST / GROW</span>
                <div className="flex flex-wrap gap-1 mt-1 max-h-[50px] overflow-y-auto">
                  {nodes.filter(n => n.type === "Applikation" && n.techDebt === "Low" && (n.criticality === "Critical" || n.criticality === "High")).map(sys => (
                    <span key={sys.id} className="bg-purple-600/20 text-purple-200 text-[9px] font-medium px-1.5 py-0.5 rounded border border-purple-500/30">{sys.name}</span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {selectedQuestion === "A1-02" && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 shadow-md space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
            <div>
              <span className="text-[10px] text-purple-400 font-bold uppercase tracking-wider block mb-1">Målarkitektur & Evolution</span>
              <h3 className="text-base font-extrabold text-white">Livscykel & Portföljåtgärder (TIME)</h3>
              <p className="text-xs text-slate-400 mt-1">Styr och visualisera livscykel-övergångar från nuvarande till framtida målarkitektur.</p>
            </div>

            <div className="flex bg-slate-950 p-1 rounded-lg border border-slate-800 select-none">
              <button
                onClick={() => onChangeLifecycleViewMode("board")}
                className={`px-3 py-1.5 rounded-md text-[11px] font-bold transition-all flex items-center gap-1.5 ${
                  lifecycleViewMode === "board"
                    ? "bg-purple-600 text-white shadow"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Columns className="w-3.5 h-3.5" />
                <span>Kanban-gruppering</span>
              </button>
              <button
                onClick={() => onChangeLifecycleViewMode("timeline")}
                className={`px-3 py-1.5 rounded-md text-[11px] font-bold transition-all flex items-center gap-1.5 ${
                  lifecycleViewMode === "timeline"
                    ? "bg-purple-600 text-white shadow"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <svg className="w-3.5 h-3.5" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                  <line x1="16" y1="2" x2="16" y2="6" />
                  <line x1="8" y1="2" x2="8" y2="6" />
                  <line x1="3" y1="10" x2="21" y2="10" />
                </svg>
                <span>TIME-Tidslinje</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 bg-slate-950 p-3 rounded-xl border border-slate-800/80">
            <span className="text-[10px] uppercase font-bold text-slate-500 mr-2 tracking-wider">Filtrera på TIME-åtgärd:</span>
            {["ALL", "Tolerate", "Invest", "Migrate", "Eliminate"].map(act => (
              <button
                key={act}
                onClick={() => onChangeTimeFilter(act)}
                className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider transition-all border ${
                  timeFilter === act
                    ? "bg-purple-500/15 border-purple-500 text-purple-200"
                    : "bg-slate-900 border-slate-800 text-slate-400 hover:border-slate-700 hover:text-slate-300"
                }`}
              >
                {act === "ALL" ? "Visa alla" : act}
              </button>
            ))}
          </div>

          {lifecycleViewMode === "board" ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              {BOARD_COLUMNS.map(col => {
                const items = nodes
                  .filter(
                    (n): n is EANodeByType<"Applikation" | "Komponent"> =>
                      n.type === "Applikation" || n.type === "Komponent"
                  )
                  .filter(n => col.matchNode(n) && (timeFilter === "ALL" || n.portfolioAction === timeFilter));
                return (
                  <div key={col.state} className="bg-slate-950/40 rounded-xl border border-slate-800/80 p-4 space-y-4">
                    <div className="flex justify-between items-center border-b border-slate-800 pb-2">
                      <div className="flex items-center gap-2">
                        <span className={`w-2 h-2 rounded-full ${col.dotClass}`}></span>
                        <span className="text-xs font-bold text-slate-300 uppercase tracking-wider">{col.label}</span>
                      </div>
                      <span className="text-[10px] bg-slate-900 text-slate-500 px-2 py-0.5 rounded font-mono font-bold">
                        {items.length}
                      </span>
                    </div>
                    <div className="space-y-2.5 max-h-[400px] overflow-y-auto pr-1">
                      {items.map(n => (
                        <div key={n.id} className="bg-slate-900/80 hover:bg-slate-900 p-3.5 rounded-lg border border-slate-800/80 hover:border-slate-700 transition-all space-y-3">
                          <div className="flex justify-between items-start gap-2">
                            <div>
                              <h5 className="text-xs font-bold text-white">{n.name}</h5>
                              <span className="text-[9px] text-slate-500 font-mono uppercase tracking-wider">{n.type}</span>
                            </div>
                            <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider border ${
                              n.portfolioAction === "Eliminate" ? "bg-rose-500/10 text-rose-400 border-rose-500/20" :
                              n.portfolioAction === "Migrate" ? "bg-amber-500/10 text-amber-400 border-amber-500/20" :
                              n.portfolioAction === "Invest" ? "bg-purple-500/10 text-purple-400 border-purple-500/20" :
                              n.portfolioAction === "Tolerate" ? "bg-sky-500/10 text-sky-400 border-sky-500/20" :
                              "bg-slate-800 text-slate-400 border-slate-700"
                            }`}>
                              {n.portfolioAction || "Ej bedömt"}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-400 leading-relaxed line-clamp-2">{n.description}</p>
                          <div className="flex flex-wrap items-center gap-1.5 text-[9px] font-semibold text-slate-500">
                            {n.criticality && (
                              <span className="bg-slate-950 px-1.5 py-0.5 rounded border border-slate-800/80 text-slate-400">Crit: {n.criticality}</span>
                            )}
                            {n.techDebt && (
                              <span className="bg-slate-950 px-1.5 py-0.5 rounded border border-slate-800/80 text-slate-400">Skuld: {n.techDebt}</span>
                            )}
                            {n.tempo && (
                              <span className="bg-slate-950 px-1.5 py-0.5 rounded border border-slate-800/80 text-slate-400 font-mono">&tau;: {n.tempo}m</span>
                            )}
                          </div>
                        </div>
                      ))}
                      {items.length === 0 && (
                        <div className="text-center py-8 text-slate-600 text-[11px] italic">Inga tillgångar i denna fas matchar filtret.</div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-4 animate-fadeIn">
              <div className="bg-slate-950 p-4 rounded-xl border border-slate-800/80 flex flex-col sm:flex-row items-center gap-4 justify-between select-none">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={onTogglePlaying}
                    className={`p-2.5 rounded-lg font-bold text-white transition-all flex items-center justify-center gap-2 ${
                      isPlaying
                        ? "bg-amber-600 hover:bg-amber-500 shadow shadow-amber-600/10"
                        : "bg-purple-600 hover:bg-purple-500 shadow shadow-purple-600/10"
                    }`}
                    title={isPlaying ? "Pausa animation" : "Spela tidslinje-roadmap"}
                  >
                    {isPlaying ? (
                      <>
                        <svg className="w-3.5 h-3.5 text-white fill-current" viewBox="0 0 24 24">
                          <rect x="5" y="4" width="4" height="16" rx="1" />
                          <rect x="15" y="4" width="4" height="16" rx="1" />
                        </svg>
                        <span className="text-[10px] uppercase font-extrabold tracking-wider hidden sm:inline">Pausa</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5 text-white" />
                        <span className="text-[10px] uppercase font-extrabold tracking-wider hidden sm:inline">Spela</span>
                      </>
                    )}
                  </button>

                  <div className="text-left">
                    <span className="text-[9px] text-slate-500 uppercase tracking-widest font-bold font-mono block">Aktivt år i Simulering</span>
                    <span className="text-sm font-black text-purple-400 font-mono tracking-wide">{currentYear}</span>
                  </div>
                </div>

                <div className="flex-1 w-full flex items-center gap-3">
                  <span className="text-[10px] font-bold text-slate-500 font-mono">2026</span>
                  <input
                    type="range"
                    min="2026"
                    max="2029"
                    step="1"
                    value={currentYear}
                    onChange={e => {
                      onChangeCurrentYear(Number(e.target.value));
                      onPausePlaying();
                    }}
                    className="w-full accent-purple-600 bg-slate-900 rounded-lg h-2 cursor-pointer focus:outline-none"
                  />
                  <span className="text-[10px] font-bold text-slate-500 font-mono">2029+</span>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onChangeCurrentYear(2026);
                    onPausePlaying();
                  }}
                  className="px-3 py-1.5 bg-slate-900 hover:bg-slate-850 text-[10px] font-bold uppercase tracking-wider text-slate-400 rounded-lg border border-slate-800 transition-colors"
                >
                  Återställ
                </button>
              </div>

              <div className="grid grid-cols-12 gap-2 text-center text-[10px] font-bold text-slate-500 uppercase tracking-wider font-mono border-b border-slate-800 pb-2 pt-2">
                <div className="col-span-4 text-left pl-3">Arkitektur-Asset (Applikation / Komponent)</div>
                <div className="col-span-2 border-l border-slate-800/50">2026</div>
                <div className="col-span-2 border-l border-slate-800/50">2027</div>
                <div className="col-span-2 border-l border-slate-800/50">2028</div>
                <div className="col-span-2 border-l border-slate-800/50">2029+</div>
              </div>

              <div className="space-y-2 max-h-[450px] overflow-y-auto pr-1">
                {nodes
                  .filter(
                    (n): n is EANodeByType<"Applikation" | "Komponent"> =>
                      n.type === "Applikation" || n.type === "Komponent"
                  )
                  .filter(n => timeFilter === "ALL" || n.portfolioAction === timeFilter)
                  .map(n => {
                    const action = n.portfolioAction || null;
                    const state = n.architectureState || null;

                    let barStyle = "";
                    let phaseLabel = "";
                    let barColorClass = "";
                    let opacityClass = "opacity-100";

                    if (state === "Target") {
                      if (currentYear === 2026) {
                        barStyle = "col-start-1 col-span-8";
                        phaseLabel = "Planerad nyetablering (Målbild)";
                        barColorClass = "bg-slate-950/20 text-slate-600 border border-slate-900/50 border-dashed italic text-center";
                        opacityClass = "opacity-30";
                      } else if (currentYear === 2027) {
                        barStyle = "col-start-3 col-span-2";
                        phaseLabel = "Implementation & Driftsättning";
                        barColorClass = "bg-amber-500/10 text-amber-300 border border-amber-500/20 animate-pulse";
                      } else {
                        barStyle = "col-start-5 col-span-4";
                        phaseLabel = "MÅLARKITEKTUR AKTIV (Säkrad med API-kontrakt)";
                        barColorClass = "bg-gradient-to-r from-emerald-600 to-teal-500 text-emerald-100 shadow shadow-emerald-950/20 border border-emerald-500/20";
                      }
                    } else if (action === "Eliminate") {
                      if (currentYear === 2026) {
                        barStyle = "col-start-1 col-span-2";
                        phaseLabel = "Aktivt driftsläge (Hög skuld)";
                        barColorClass = "bg-slate-800 text-slate-300 border border-slate-700";
                      } else if (currentYear === 2027) {
                        barStyle = "col-start-3 col-span-2";
                        phaseLabel = "Avveckling pågår (COBOL)";
                        barColorClass = "bg-rose-500/20 text-rose-300 border border-rose-500/30 animate-pulse";
                      } else {
                        barStyle = "col-start-1 col-span-8";
                        phaseLabel = "NEDSTÄNGD & AVVECKLAD (Retired)";
                        barColorClass = "bg-slate-950 text-slate-600 border border-slate-900/50 italic text-center font-normal";
                        opacityClass = "opacity-40";
                      }
                    } else if (action === "Migrate") {
                      if (currentYear === 2026) {
                        barStyle = "col-start-1 col-span-2";
                        phaseLabel = "Aktivt driftsläge (Migrering planerad)";
                        barColorClass = "bg-slate-800 text-slate-300 border border-slate-700";
                      } else if (currentYear === 2027) {
                        barStyle = "col-start-3 col-span-2";
                        phaseLabel = "Övergångsfas / Molnmigrering";
                        barColorClass = "bg-amber-600/25 text-amber-300 border border-amber-500/20 animate-pulse";
                      } else {
                        barStyle = "col-start-1 col-span-8";
                        phaseLabel = "MIGRERAD / SYSTEMET AVSTÄNGT";
                        barColorClass = "bg-slate-950 text-slate-600 border border-slate-900/50 italic text-center font-normal";
                        opacityClass = "opacity-40";
                      }
                    } else if (action === "Tolerate") {
                      barStyle = "col-start-1 col-span-8";
                      phaseLabel = "Tolererat driftsläge (Stabil förvaltning)";
                      barColorClass = "bg-slate-800/80 text-slate-300 border border-slate-700/50";
                      opacityClass = "opacity-80";
                    } else if (action === "Invest") {
                      barStyle = "col-start-1 col-span-8";
                      phaseLabel = "Strategisk Investering (Kontinuerlig leverans)";
                      barColorClass = "bg-gradient-to-r from-purple-600 to-indigo-600 text-white shadow shadow-purple-950/20 border border-purple-500/20";
                    } else {
                      barStyle = "col-start-1 col-span-8";
                      phaseLabel = "– (TIME ej bedömt än)";
                      barColorClass = "bg-slate-900/60 text-slate-400 border border-slate-800 border-dashed";
                      opacityClass = "opacity-75";
                    }

                    return (
                      <div key={n.id} className={`grid grid-cols-12 gap-2 items-center bg-slate-950/30 hover:bg-slate-900/40 p-2 rounded-lg border border-slate-800/40 hover:border-slate-800 transition-all ${opacityClass}`}>
                        <div className="col-span-4 pl-2">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-bold text-white truncate">{n.name}</span>
                            <span className="text-[8px] font-bold bg-slate-900 border border-slate-800 text-slate-500 px-1 py-0.5 rounded font-mono">{n.type.substring(0, 3)}</span>
                          </div>
                          <span className="text-[10px] text-slate-500 flex gap-2 mt-0.5">
                            <span>Skuld: {n.techDebt || "Ej bedömt"}</span>
                            <span>&bull;</span>
                            <span>{state || "Ej bedömt"}</span>
                          </span>
                        </div>

                        <div className="col-span-8 grid grid-cols-8 gap-1 h-7 relative items-center">
                          <div className="absolute inset-0 grid grid-cols-4 pointer-events-none">
                            <div className="border-r border-slate-800/40 h-full col-span-1"></div>
                            <div className="border-r border-slate-800/40 h-full col-span-1"></div>
                            <div className="border-r border-slate-800/40 h-full col-span-1"></div>
                            <div className="h-full col-span-1"></div>
                          </div>

                          <div className={`h-6 rounded-md flex items-center justify-between px-2 text-[9px] font-bold tracking-wide leading-none ${barStyle} ${barColorClass}`}>
                            <span className="truncate">{phaseLabel}</span>
                            <span className="text-[8px] opacity-75 font-mono uppercase tracking-wider">{action || "Ej bedömt"}</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                {nodes.filter(n => (n.type === "Applikation" || n.type === "Komponent") && (timeFilter === "ALL" || n.portfolioAction === timeFilter)).length === 0 && (
                  <div className="text-center py-12 text-slate-600 text-[11px] italic">Inga tillgångar matchar filtret.</div>
                )}
              </div>

              <div className="bg-slate-950/20 p-3 rounded-lg border border-slate-800/50 flex items-center gap-3 text-[11px] text-slate-400">
                <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                <span>
                  <strong>Målsättning (Target Architecture):</strong> Denna tidslinje är automatgenererad baserad på dekopplade dataegenskaper (TIME-åtgärder och Arkitektur-status). När du ändrar en tillgångs status i CRUD-katalogen uppdateras tidslinjen omedelbart!
                </span>
              </div>
            </div>
          )}
        </div>
      )}
      {selectedQuestion === "A1-TP" && <TechnicalObjectPortfolioView />}
    </div>
  );
}
