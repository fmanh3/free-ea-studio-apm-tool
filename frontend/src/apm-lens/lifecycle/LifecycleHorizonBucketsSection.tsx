import {
  type ExpiringVersionEntry,
  type LifecycleQuarterBucket,
  getTimeBadgeClasses
} from "./lifecycleTypes";

interface LifecycleHorizonBucketsSectionProps {
  generatedAt: string;
  alreadyExpired: ExpiringVersionEntry[];
  quarters: LifecycleQuarterBucket[];
}

export function LifecycleHorizonBucketsSection({
  generatedAt,
  alreadyExpired,
  quarters
}: LifecycleHorizonBucketsSectionProps) {
  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
      <div className="p-4 border-b border-slate-800 bg-slate-950/60 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
            <span>🗓️</span>
            <span>24-månaders Kvartalshorisont (Redan utgångna + Q1–Q8)</span>
          </h3>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Visar vilka komponentversioner som löper ut per kvartal samt påverkade applikationer och deras TIME-status.
          </p>
        </div>
        <span className="text-[10px] text-slate-500 font-mono">
          Beräknad: {generatedAt.slice(0, 10)}
        </span>
      </div>

      <div className="p-4 space-y-4">
        {/* Redan utgångna (alreadyExpired) */}
        <div className="p-4 rounded-xl bg-rose-950/25 border border-rose-500/50">
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="text-xs font-extrabold uppercase tracking-wider text-rose-300 font-mono">
              ⛔ Redan utgångna före innevarande kvartal ({alreadyExpired.length})
            </span>
          </div>

          {alreadyExpired.length === 0 ? (
            <p className="text-xs text-emerald-400">
              Inga registrerade versioner har passerat EOL före kvartalshorisontens start.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {alreadyExpired.map(item => (
                <div
                  key={item.versionId}
                  className="p-3 rounded-xl bg-slate-950/90 border border-rose-500/40 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-extrabold text-white">{item.componentName}</div>
                      <div className="text-[11px] font-mono text-rose-300">
                        v{item.fullVersion} • EOL {item.eolDate}
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-600/60 text-[9px] font-extrabold font-mono">
                      UTGÅNGEN
                    </span>
                  </div>

                  <div className="pt-1 border-t border-slate-800/80">
                    <div className="text-[10px] text-slate-400 mb-1">
                      Påverkade applikationer ({item.affectedApps.length}):
                    </div>
                    {item.affectedApps.length === 0 ? (
                      <span className="text-[10px] text-slate-500 italic">
                        Inga bundna applikationer
                      </span>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {item.affectedApps.map(app => (
                          <span
                            key={app.id}
                            className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${getTimeBadgeClasses(
                              app.action
                            )}`}
                          >
                            {app.name} ({app.action})
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 8 Kvartal (Q1..Q8) */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
          {quarters.map((q, idx) => {
            const hasExpiring = q.expiringVersions.length > 0;
            const isNearTerm = idx < 2 && hasExpiring;
            return (
              <div
                key={q.key}
                className={`p-3.5 rounded-xl border flex flex-col justify-between ${
                  isNearTerm
                    ? "bg-amber-950/20 border-amber-500/50"
                    : hasExpiring
                    ? "bg-slate-950/90 border-purple-500/50"
                    : "bg-slate-950/60 border-slate-800"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 border-b border-slate-800/80 pb-2 mb-2.5">
                    <div>
                      <span className="text-[10px] font-mono font-extrabold text-purple-400 mr-1.5">
                        Horisont Q{idx + 1}
                      </span>
                      <span className="text-xs font-extrabold text-white">{q.key}</span>
                    </div>
                    <span className="text-[9px] text-slate-500 font-mono">
                      {q.startDate.slice(5)} → {q.endDate.slice(5)}
                    </span>
                  </div>

                  {q.expiringVersions.length === 0 ? (
                    <div className="py-4 text-center text-[11px] text-slate-500">
                      Inga utgående versioner
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {q.expiringVersions.map(ver => (
                        <div
                          key={ver.versionId}
                          className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-xs font-bold text-white">
                              {ver.componentName}
                            </span>
                            <span className="text-[10px] font-mono text-amber-300 font-bold">
                              {ver.eolDate}
                            </span>
                          </div>
                          <div className="text-[10px] font-mono text-purple-300">
                            Version: {ver.fullVersion}
                          </div>
                          {ver.affectedApps.length > 0 ? (
                            <div className="flex flex-wrap gap-1 pt-1">
                              {ver.affectedApps.map(app => (
                                <span
                                  key={app.id}
                                  className={`px-1.5 py-0.5 rounded border text-[9px] font-bold ${getTimeBadgeClasses(
                                    app.action
                                  )}`}
                                >
                                  {app.name} • {app.action}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <div className="text-[10px] text-slate-500 italic">0 bundna appar</div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
