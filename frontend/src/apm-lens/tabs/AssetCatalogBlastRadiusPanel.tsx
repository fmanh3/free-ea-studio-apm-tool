import { Activity } from "../ApmIcons";
import type { BlastRadiusReport } from "../apmQuestionsCatalog";

interface AssetCatalogBlastRadiusPanelProps {
  blastRadiusData: BlastRadiusReport | null;
  loadingBlastRadius: boolean;
  onCloseBlastRadius: () => void;
  onDiscussBlastRadius: (name: string | undefined, count: number, score: number) => void;
}

export function AssetCatalogBlastRadiusPanel({
  blastRadiusData,
  loadingBlastRadius,
  onCloseBlastRadius,
  onDiscussBlastRadius
}: AssetCatalogBlastRadiusPanelProps) {
  return (
    <div className="space-y-4 animate-fadeIn font-sans h-full flex flex-col justify-between">
      <div className="space-y-4">
        <div className="border-b border-slate-800 pb-3 flex justify-between items-start">
          <div>
            <span className="text-[9px] bg-purple-500/10 text-purple-400 font-extrabold uppercase tracking-widest px-2 py-0.5 rounded border border-purple-500/20 mb-1 inline-block">
              Blast Radius Analys
            </span>
            <h4 className="text-sm font-extrabold text-white">
              {blastRadiusData?.startNode?.name || "Laddar..."}
            </h4>
            <span className="text-[9px] text-slate-500 font-mono font-bold block mt-0.5">
              TYP: {blastRadiusData?.startNode?.type || "Laddar..."}
            </span>
          </div>
          <button
            onClick={onCloseBlastRadius}
            className="text-slate-500 hover:text-slate-300 font-bold text-xs"
            title="Stäng analys"
          >
            &times; Stäng
          </button>
        </div>

        {loadingBlastRadius ? (
          <div className="py-12 text-center text-xs text-slate-500 flex flex-col items-center justify-center gap-2">
            <div className="w-6 h-6 border-2 border-purple-500 border-t-transparent rounded-full animate-spin"></div>
            <span>Beräknar graf-traversering live...</span>
          </div>
        ) : blastRadiusData ? (
          <div className="space-y-4 text-xs">
            <div className="bg-slate-950 p-3 rounded-lg border border-slate-800/80 space-y-2">
              <div className="flex justify-between items-center text-[10px]">
                <span className="uppercase tracking-wider font-bold text-slate-500">Konsekvens-Risk (Blast Index)</span>
                <span className={`font-mono font-bold text-xs ${
                  blastRadiusData.riskScore >= 15
                    ? "text-rose-400 animate-pulse"
                    : blastRadiusData.riskScore >= 5
                      ? "text-amber-400"
                      : "text-emerald-400"
                }`}>
                  {blastRadiusData.riskScore} / 100
                </span>
              </div>

              <div className="w-full bg-slate-900 rounded-full h-2 overflow-hidden border border-slate-800">
                <div
                  style={{ width: `${Math.min(100, blastRadiusData.riskScore * 4)}%` }}
                  className={`h-full rounded-full transition-all duration-500 ${
                    blastRadiusData.riskScore >= 15
                      ? "bg-gradient-to-r from-rose-500 to-red-600"
                      : blastRadiusData.riskScore >= 5
                        ? "bg-gradient-to-r from-amber-500 to-orange-500"
                        : "bg-gradient-to-r from-emerald-500 to-teal-500"
                  }`}
                ></div>
              </div>

              <p className="text-[10px] text-slate-400 italic leading-relaxed">
                {blastRadiusData.riskScore >= 15
                  ? "Kritisk risk: Avveckling/ändring slår brett i hela systemlandskapet och påverkar flera verksamhetsprodukter."
                  : blastRadiusData.riskScore >= 5
                    ? "Måttlig risk: Ändringen har måttlig spridning och bör samordnas med berörda team."
                    : "Låg risk: Ändringens effekter är starkt lokaliserade med minimal systemspridning."}
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex justify-between items-center text-[10px] text-slate-500 border-b border-slate-800/40 pb-1">
                <span className="font-bold uppercase tracking-wider">Kedjeeffekter i landskapet ({blastRadiusData.affectedNodes.length} drabbade)</span>
                <span className="font-mono">Max 3 hopp</span>
              </div>

              {blastRadiusData.affectedNodes.length === 0 ? (
                <p className="text-slate-500 italic py-4 text-center">Noden är helt isolerad och har inga konsekvenser.</p>
              ) : (
                <div className="space-y-1.5 max-h-[180px] overflow-y-auto pr-1">
                  {[...blastRadiusData.affectedNodes]
                    .sort((a, b) => a.distance - b.distance)
                    .map(item => (
                      <div key={item.id} className="flex justify-between items-center bg-slate-950/40 hover:bg-slate-950 p-2 rounded border border-slate-800/40 transition-colors">
                        <div className="flex flex-col">
                          <span className="font-bold text-slate-200">{item.name}</span>
                          <span className="text-[9px] text-slate-500">
                            {item.type} &bull; Rel: {item.impactRelation || "Kopplad"}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className={`px-1.5 py-0.5 rounded text-[8px] font-extrabold border ${
                            item.criticality === "Critical"
                              ? "bg-rose-500/10 text-rose-400 border-rose-500/20"
                              : item.criticality === "High"
                                ? "bg-orange-500/10 text-orange-400 border-orange-500/20"
                                : "bg-slate-800 text-slate-400 border-slate-700/50"
                          }`}>
                            {item.criticality || "Ej bedömt"}
                          </span>
                          <span className="bg-purple-500/10 border border-purple-500/20 text-purple-400 text-[9px] font-bold px-1.5 py-0.5 rounded font-mono">
                            {item.distance} hopp
                          </span>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="text-center py-6 text-slate-500 italic">Kunde inte beräkna spridning.</div>
        )}
      </div>

      <div className="pt-2 border-t border-slate-800">
        <button
          onClick={() =>
            onDiscussBlastRadius(
              blastRadiusData?.startNode?.name,
              blastRadiusData?.affectedNodes?.length || 0,
              blastRadiusData?.riskScore || 0
            )
          }
          className="w-full bg-purple-600 hover:bg-purple-500 text-white font-bold py-2 rounded text-xs transition-colors flex items-center justify-center gap-1.5"
        >
          <Activity className="w-3.5 h-3.5 animate-pulse" />
          <span>Diskutera med AI-Copilot</span>
        </button>
      </div>
    </div>
  );
}
