import type { AgentProposalItem, IgnoredProposalKeyEntry } from "./reviewTypes";

interface FieldProposalsAndIgnoredSectionProps {
  showField: boolean;
  showIgnored: boolean;
  filteredFieldProposals: AgentProposalItem[];
  ignoredKeys: IgnoredProposalKeyEntry[];
  busyActionId: string | null;
  canGovern?: boolean;
  onFieldDecision: (id: string, decision: "accepted" | "rejected") => void;
  onRestoreIgnoredKey: (dedupKey: string) => void;
}

export function FieldProposalsAndIgnoredSection({
  showField,
  showIgnored,
  filteredFieldProposals,
  ignoredKeys,
  busyActionId,
  canGovern = true,
  onFieldDecision,
  onRestoreIgnoredKey
}: FieldProposalsAndIgnoredSectionProps) {
  return (
    <>
      {/* ===================================================================== */}
      {/* SEKTION 2: FÄLTFÖRSLAG PÅ BEFINTLIGA OBJEKT (/api/proposals)          */}
      {/* ===================================================================== */}
      {showField && (
        <section className="space-y-3.5">
          <div>
            <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
              <span className="text-emerald-400">✎</span>
              <span>Fältförslag & Egenskapsberikning</span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700 text-slate-300">
                {filteredFieldProposals.length} förslag
              </span>
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Föreslagna metadatauppdateringar (SLO, teknisk skuld, TIME-åtgärd, GDPR m.m.) på existerande katalogobjekt.
            </p>
          </div>

          {filteredFieldProposals.length === 0 ? (
            <div className="p-8 text-center bg-slate-900/40 rounded-2xl border border-slate-800 text-slate-500 text-xs">
              Inga fältförslag matchar det valda filtret.
            </div>
          ) : (
            filteredFieldProposals.map(prop => {
              const isBusy = busyActionId === prop.id;
              return (
                <div
                  key={prop.id}
                  className={`p-4 rounded-2xl border transition-all ${
                    prop.status === "accepted"
                      ? "bg-emerald-950/20 border-emerald-500/30"
                      : prop.status === "rejected"
                      ? "bg-slate-950/40 border-slate-800 opacity-60"
                      : "bg-slate-900/90 border-slate-800 shadow-md hover:border-slate-700"
                  }`}
                >
                  <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                    <div className="space-y-1.5 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-extrabold text-white text-sm">{prop.title}</span>
                        <span className="px-2 py-0.5 rounded-full bg-purple-950/80 border border-purple-500/40 text-purple-300 font-mono text-[9px] font-bold">
                          {prop.agentSource}
                        </span>
                        <span className="text-[10px] text-slate-500 font-mono">
                          {prop.timestamp}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 text-xs text-slate-300 flex-wrap">
                        <span className="text-slate-500">Objekt:</span>
                        <strong className="text-white">{prop.targetEntity}</strong>
                        <span className="text-slate-500">({prop.targetType})</span>
                        <span className="text-slate-600">•</span>
                        <span className="text-slate-500">Fält:</span>
                        <strong className="text-purple-300 font-mono">{prop.field}</strong>
                        {prop.source && (
                          <>
                            <span className="text-slate-600">•</span>
                            <span className="text-[11px] text-slate-400 font-mono">
                              Källa: {prop.source}
                            </span>
                          </>
                        )}
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 mt-2 font-mono text-xs">
                        <div className="p-2 rounded-lg bg-rose-950/20 border border-rose-500/30 text-rose-300">
                          <span className="text-[9px] uppercase font-bold text-rose-500 block mb-0.5">
                            Tidigare värde
                          </span>
                          {prop.currentValue}
                        </div>
                        <div className="p-2 rounded-lg bg-emerald-950/20 border border-emerald-500/30 text-emerald-300">
                          <span className="text-[9px] uppercase font-bold text-emerald-500 block mb-0.5">
                            Föreslaget värde
                          </span>
                          {prop.proposedValue}
                        </div>
                      </div>

                      <p className="text-xs text-slate-400 mt-2 leading-relaxed bg-slate-950/50 p-2.5 rounded-xl border border-slate-800/80">
                        <strong className="text-slate-300">Motivering:</strong> {prop.rationale}
                      </p>
                    </div>

                    <div className="flex flex-col items-end gap-2 shrink-0 md:min-w-[155px]">
                      <div className="text-right">
                        <span className="text-[9px] text-slate-500 uppercase font-mono block">
                          Konfidensgrad
                        </span>
                        <span className="text-sm font-black font-mono text-emerald-400">
                          {prop.confidence}%
                        </span>
                      </div>

                      {prop.status === "pending" ? (
                        <div className="flex gap-2 w-full mt-2">
                          <button
                            type="button"
                            disabled={isBusy || !canGovern}
                            onClick={() => onFieldDecision(prop.id, "rejected")}
                            className="flex-1 py-1.5 px-3 bg-slate-800 hover:bg-rose-950 hover:text-rose-300 hover:border-rose-700/60 disabled:opacity-50 border border-slate-700 text-slate-300 font-bold rounded-lg text-xs transition-colors cursor-pointer"
                          >
                            Avvisa
                          </button>
                          <button
                            type="button"
                            disabled={isBusy || !canGovern}
                            onClick={() => onFieldDecision(prop.id, "accepted")}
                            className="flex-1 py-1.5 px-3 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-extrabold rounded-lg text-xs transition-colors shadow-md shadow-emerald-600/20 cursor-pointer"
                          >
                            Godkänn
                          </button>
                        </div>
                      ) : prop.status === "accepted" ? (
                        <span className="text-xs font-bold text-emerald-400 flex items-center gap-1 mt-2">
                          ✓ Godkänt & Tillämpat
                        </span>
                      ) : (
                        <span className="text-xs font-bold text-slate-500 flex items-center gap-1 mt-2">
                          ✕ Avvisat
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </section>
      )}

      {/* ===================================================================== */}
      {/* SEKTION 3: IGNORERINGSLISTAN (AVSLAGNA FÖRSLAG / DEDUP-NYCKLAR)       */}
      {/* ===================================================================== */}
      {showIgnored && (
        <section className="bg-slate-900/85 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
          <div className="p-4 bg-slate-950/70 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                <span className="text-amber-400">⊘</span>
                <span>Ignoreringslistan (Avslagna förslag)</span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700 text-amber-300">
                  {ignoredKeys.length} blockerade nycklar
                </span>
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5">
                När ett strukturförslag avslås blockeras dess dedup-nyckel permanent så agenter inte skapar brus genom att föreslå samma sak på nytt. Du kan när som helst återställa en nyckel.
              </p>
            </div>
          </div>

          <div className="p-4">
            {ignoredKeys.length === 0 ? (
              <div className="p-6 text-center rounded-xl bg-slate-950/60 border border-slate-800 text-xs text-slate-500">
                Ignoreringslistan är tom. Om du avslår ett strukturförslag eller en omgång läggs dess nyckel till här.
              </div>
            ) : (
              <div className="divide-y divide-slate-800/70 border border-slate-800 rounded-xl overflow-hidden bg-slate-950/60">
                {ignoredKeys.map(entry => {
                  const isBusy = busyActionId === `ignore-${entry.dedupKey}`;
                  return (
                    <div
                      key={entry.dedupKey}
                      className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-900/60 transition-colors"
                    >
                      <div className="space-y-1">
                        <div className="font-mono text-xs font-bold text-amber-300 break-all">
                          {entry.dedupKey}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          Avslagen av <strong className="text-slate-200">{entry.rejectedBy}</strong>{" "}
                          <span className="font-mono text-[10px] text-slate-500">
                            ({entry.rejectedAt ? entry.rejectedAt.slice(0, 16).replace("T", " ") : "okänd tid"})
                          </span>
                          {entry.reason && (
                            <span className="text-slate-300"> — {entry.reason}</span>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={isBusy || !canGovern}
                        onClick={() => onRestoreIgnoredKey(entry.dedupKey)}
                        className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-purple-950/80 disabled:opacity-50 border border-purple-500/50 text-purple-300 text-xs font-extrabold transition-colors shrink-0 cursor-pointer"
                      >
                        ↺ Återställ ur ignoreringslista
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}
    </>
  );
}
