import { Check, Columns, Play, Star } from "../ApmIcons";
import type { ScenarioRecord } from "../apmQuestionsCatalog";
import { UnifiedDecisionsSection } from "../initiatives/UnifiedDecisionsSection";
import type { GraphNodeSummary } from "../initiatives/zone4UiTypes";

interface ScenariosComparisonTabProps {
  scenariosList: ScenarioRecord[];
  selectedScenarioId: string;
  onChangeSelectedScenarioId: (id: string) => void;
  activeScenario: ScenarioRecord;
  onOpenAiSummary: () => void;
  onCommitDecision: (altId: string) => Promise<void>;
  nodes?: GraphNodeSummary[];
  onRefreshData?: () => void;
}

export function ScenariosComparisonTab({
  scenariosList,
  selectedScenarioId,
  onChangeSelectedScenarioId,
  activeScenario,
  onOpenAiSummary,
  onCommitDecision,
  nodes = [],
  onRefreshData
}: ScenariosComparisonTabProps) {
  return (
    <div className="space-y-6 animate-fadeIn">
      {scenariosList.length > 0 && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-md">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-400">Välj utrednings-scenario:</span>
            <select
              value={selectedScenarioId}
              onChange={e => onChangeSelectedScenarioId(e.target.value)}
              className="bg-slate-950 border border-slate-800 rounded p-1.5 text-xs text-white outline-none focus:border-purple-500 font-bold"
            >
              {scenariosList.map(sc => (
                <option key={sc.id} value={sc.id}>{sc.name}</option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-[10px] text-slate-500 font-mono hidden md:inline">Totalt {scenariosList.length} utredningsscenarier</span>
            <button
              onClick={onOpenAiSummary}
              className="bg-purple-600 hover:bg-purple-500 text-white font-extrabold px-3.5 py-1.5 rounded-lg text-xs transition-colors flex items-center gap-1.5 shadow shadow-purple-600/20"
              title="Generera AI-syntetiserat beslutsunderlag"
            >
              ✨ AI-Beslutsunderlag
            </button>
          </div>
        </div>
      )}

      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-md">
        <div className="flex justify-between items-start mb-3">
          <div>
            <span className="text-[10px] text-purple-400 font-bold uppercase tracking-wider block mb-1">Aktivt Planeringsutrymme (Scenario)</span>
            <h3 className="text-base font-extrabold text-white">{activeScenario.name}</h3>
          </div>
          <span className={`px-2.5 py-1 rounded-full text-xs font-bold border ${
            activeScenario.status === "Beslutat"
              ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/30"
              : "bg-amber-500/10 text-amber-400 border-amber-500/30 animate-pulse"
          }`}>
            {activeScenario.status}
          </span>
        </div>
        <p className="text-xs text-slate-400 leading-relaxed mb-4">{activeScenario.background}</p>
        <div className="flex items-center gap-2 text-xs text-slate-500 font-mono">
          <span>Berörda system i beståndet:</span>
          {activeScenario.affectedSystems.map(sys => (
            <span key={sys} className="bg-slate-950 px-2 py-0.5 rounded border border-slate-800 text-slate-300 font-sans">{sys}</span>
          ))}
        </div>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-md space-y-4">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <Columns className="w-5 h-5 text-purple-400" />
            <h4 className="text-sm font-semibold text-slate-200">Parallell Jämförelsematris (Kandidater på bordet)</h4>
          </div>
          <span className="text-[10px] text-slate-500 font-mono">Visningsparadigmer: Grenar på ett träd (S2)</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[700px]">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                <th className="py-3 px-3 w-1/4">Beslutskriterier (Kravbild)</th>
                {activeScenario.decisions[0].alternatives.map(alt => (
                  <th key={alt.id} className="py-3 px-4 w-1/4 relative bg-slate-950/20">
                    <div className="flex flex-col gap-1">
                      <span className="text-xs font-extrabold text-white">{alt.name.split(":")[0]}</span>
                      <span className="text-[10px] font-normal text-slate-400 line-clamp-1">{alt.name.split(":")[1]}</span>
                      <div className="flex gap-2.5 items-center mt-1">
                        {alt.isRecommended && (
                          <span className="bg-purple-500/10 text-purple-400 text-[9px] px-1.5 py-0.5 rounded border border-purple-500/20 font-sans">Rekommenderad</span>
                        )}
                        {alt.isApproved && (
                          <span className="bg-emerald-500/10 text-emerald-400 text-[9px] px-1.5 py-0.5 rounded border border-emerald-500/20 font-sans flex items-center gap-0.5 font-bold">
                            <Check className="w-3 h-3" /> BESLUTAT & INSTÄLLT
                          </span>
                        )}
                      </div>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="text-xs divide-y divide-slate-800">
              {activeScenario.decisions[0].criteria.map(crit => (
                <tr key={crit.key} className="hover:bg-slate-800/10 transition-colors">
                  <td className="py-4 px-3 font-semibold text-slate-300">{crit.name}</td>
                  {activeScenario.decisions[0].alternatives.map(alt => {
                    const bedomning = alt.bedomningar.find(b => b.criterionKey === crit.key);
                    return (
                      <td key={alt.id} className="py-4 px-4 bg-slate-950/10 group relative">
                        <div className="flex flex-col gap-1.5">
                          <div className="flex items-center gap-1">
                            {[1, 2, 3, 4, 5].map(star => (
                              <Star
                                key={star}
                                className={`w-3.5 h-3.5 ${
                                  star <= (bedomning?.score || 0)
                                    ? "fill-current text-yellow-500"
                                    : "text-slate-700"
                                }`}
                              />
                            ))}
                            <span className="ml-1 text-[10px] text-slate-500 font-mono">({bedomning?.score || 0}/5)</span>
                          </div>
                          <p className="text-[11px] text-slate-400 italic leading-relaxed">{bedomning?.motivering}</p>
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}

              {activeScenario.status !== "Beslutat" && (
                <tr className="bg-slate-950/30">
                  <td className="py-4 px-3 text-slate-400 font-mono">Vägvalsåtgärd</td>
                  {activeScenario.decisions[0].alternatives.map(alt => (
                    <td key={alt.id} className="py-4 px-4 bg-slate-950/20">
                      <button
                        onClick={() => void onCommitDecision(alt.id)}
                        className={`w-full py-2 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                          alt.isRecommended
                            ? "bg-purple-600 hover:bg-purple-500 text-white shadow-lg shadow-purple-600/15"
                            : "bg-slate-800 hover:bg-slate-700 text-slate-300"
                        }`}
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>Besluta denna väg</span>
                      </button>
                    </td>
                  ))}
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <UnifiedDecisionsSection
        defaultScope="Scenario"
        nodes={nodes}
        onDecisionChanged={onRefreshData}
      />
    </div>
  );
}
