import {
  type AppLifecycleEvaluation,
  type ComponentVersionRecord,
  type LifecycleTargetObjectType,
  type UnknownVersionGap,
  getRiskBadgeClasses,
  getTimeBadgeClasses,
  resolveLifecycleObject
} from "./lifecycleTypes";

interface LifecycleAlertsAndGapsSectionProps {
  timeToReview: AppLifecycleEvaluation[];
  unknownVersionGaps: UnknownVersionGap[];
  versions: ComponentVersionRecord[];
  bindingBusyKey: string | null;
  onBindVersion: (
    objectId: string,
    componentId: string,
    versionId: string,
    objectType: LifecycleTargetObjectType
  ) => void;
}

export function LifecycleAlertsAndGapsSection({
  timeToReview,
  unknownVersionGaps,
  versions,
  bindingBusyKey,
  onBindVersion
}: LifecycleAlertsAndGapsSectionProps) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      {/* A1: TIME att se över */}
      <div className="bg-slate-900/90 border border-rose-500/40 rounded-2xl overflow-hidden shadow-xl">
        <div className="p-4 border-b border-slate-800 bg-rose-950/35 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
              <span>🚨</span>
              <span>TIME att se över ({timeToReview.length})</span>
            </h3>
            <p className="text-[11px] text-rose-200/80 mt-0.5">
              Applikationer och Services med TIME = Invest eller Tolerate där styrande komponent är utgången, &lt;6 mån EOL eller har okänd version.
            </p>
          </div>
        </div>

        <div className="p-4 space-y-3">
          {timeToReview.length === 0 ? (
            <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 text-xs text-emerald-400">
              ✓ Inga applikationer eller services med Invest/Tolerate ligger på akuta livscykelrisker.
            </div>
          ) : (
            timeToReview.map(ev => {
              const obj = resolveLifecycleObject(ev);
              return (
                <div
                  key={obj.id}
                  className="p-3.5 rounded-xl bg-slate-950/80 border border-rose-500/40 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-slate-900 text-slate-300 border border-slate-700">
                        {obj.type}
                      </span>
                      <span className="font-extrabold text-white text-xs">{obj.name}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`px-2 py-0.5 rounded-full border text-[10px] font-extrabold font-mono ${getTimeBadgeClasses(
                          ev.timeAction
                        )}`}
                      >
                        TIME: {ev.timeAction}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full border text-[10px] font-extrabold font-mono ${getRiskBadgeClasses(
                          ev.riskLevel
                        )}`}
                      >
                        {ev.riskLevel}
                      </span>
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-300">
                    Styrande komponent:{" "}
                    <strong className="text-rose-300">{ev.governingComponent || "-"}</strong>{" "}
                    <span className="font-mono text-slate-400">
                      ({ev.governingVersion || "?"}
                      {ev.governingEolDate ? `, EOL ${ev.governingEolDate}` : ""})
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-400">
                    Kritikalitet: <strong className="text-slate-200">{ev.criticality}</strong> —
                    Verifiera eller uppgradera komponentversionen eller ompröva TIME-beslutet till Migrate/Eliminate.
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* A2: Okänd version (Luckor) med direktbindning för både Applikation och Service */}
      <div className="bg-slate-900/90 border border-amber-500/40 rounded-2xl overflow-hidden shadow-xl">
        <div className="p-4 border-b border-slate-800 bg-amber-950/30 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
              <span>🔍</span>
              <span>Okänd version (Luckor) ({unknownVersionGaps.length})</span>
            </h3>
            <p className="text-[11px] text-amber-200/80 mt-0.5">
              Välj faktisk Komponentversion för Applikation eller Service för att stänga okänd livscykelrisk.
            </p>
          </div>
        </div>

        <div className="p-4 space-y-3">
          {unknownVersionGaps.length === 0 ? (
            <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 text-xs text-emerald-400">
              ✓ Alla livscykelspårade komponentkopplingar har en fastställd version!
            </div>
          ) : (
            unknownVersionGaps.map(gap => {
              const obj = resolveLifecycleObject(gap);
              const key = `${obj.id}::${gap.componentId}`;
              const matchingVersions = versions.filter(v => v.componentId === gap.componentId);
              const dropdownVersions = matchingVersions.length > 0 ? matchingVersions : versions;
              const isBusy = bindingBusyKey === key;

              return (
                <div
                  key={key}
                  className="p-3.5 rounded-xl bg-slate-950/80 border border-amber-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-slate-900 text-slate-300 border border-slate-700">
                        {obj.type}
                      </span>
                      <span className="text-xs font-extrabold text-white">{obj.name}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full border text-[10px] font-extrabold font-mono ${getRiskBadgeClasses(
                          "Okänd"
                        )}`}
                      >
                        Okänd
                      </span>
                    </div>
                    <div className="text-[11px] text-amber-300 mt-1">
                      Komponent: <strong>{gap.componentName}</strong>{" "}
                      <span className="text-slate-500 font-mono">({gap.componentId})</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <select
                      aria-label={`Välj version för ${obj.name} på ${gap.componentName}`}
                      defaultValue=""
                      disabled={isBusy}
                      onChange={e => onBindVersion(obj.id, gap.componentId, e.target.value, obj.type)}
                      className="bg-slate-900 border border-amber-500/60 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-purple-400 font-medium min-w-[210px]"
                    >
                      <option value="" disabled>
                        {isBusy ? "Sparar bindning..." : "Välj Komponentversion..."}
                      </option>
                      {dropdownVersions.map(v => (
                        <option key={v.id} value={v.id}>
                          {v.componentName} — {v.fullVersion}
                          {v.eolDate ? ` (EOL ${v.eolDate})` : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
