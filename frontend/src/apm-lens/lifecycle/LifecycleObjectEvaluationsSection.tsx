import { useMemo, useState } from "react";
import {
  type AppComponentVersionBinding,
  type AppLifecycleEvaluation,
  type ComponentVersionRecord,
  type LifecycleTargetObjectType,
  getRiskBadgeClasses,
  getTimeBadgeClasses,
  resolveLifecycleObject
} from "./lifecycleTypes";

interface LifecycleObjectEvaluationsSectionProps {
  evaluations: readonly AppLifecycleEvaluation[];
  versions: readonly ComponentVersionRecord[];
  bindings: readonly AppComponentVersionBinding[];
  bindingBusyKey: string | null;
  onBindVersion: (
    objectId: string,
    componentId: string,
    versionId: string,
    objectType: LifecycleTargetObjectType
  ) => void;
  onUnbindVersion: (bindingId: string, objectId: string, componentId: string) => void;
}

export function LifecycleObjectEvaluationsSection({
  evaluations,
  versions,
  bindings,
  bindingBusyKey,
  onBindVersion,
  onUnbindVersion
}: LifecycleObjectEvaluationsSectionProps) {
  const [filterMode, setFilterMode] = useState<"ALL" | "Applikation" | "Service" | "UNKNOWN">("ALL");

  const filteredEvaluations = useMemo(() => {
    return evaluations.filter(ev => {
      const obj = resolveLifecycleObject(ev);
      if (filterMode === "UNKNOWN") return ev.riskLevel === "Okänd";
      if (filterMode === "Applikation" || filterMode === "Service") return obj.type === filterMode;
      return true;
    });
  }, [evaluations, filterMode]);

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
      <div className="p-4 border-b border-slate-800 bg-slate-950/60 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
            <span>🧩</span>
            <span>Livscykelutvärdering per Applikation &amp; Service ({filteredEvaluations.length})</span>
          </h3>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Visar styrande risknivå (inkl. Okänd) och låter dig binda eller ändra körd komponentversion per objekt.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrera objekttyp i livscykel">
          {(
            [
              { id: "ALL", label: "Alla objekt" },
              { id: "Applikation", label: "Applikationer" },
              { id: "Service", label: "Services" },
              { id: "UNKNOWN", label: "Endast Okänd risk" }
            ] as const
          ).map(btn => (
            <button
              key={btn.id}
              type="button"
              onClick={() => setFilterMode(btn.id)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                filterMode === btn.id
                  ? "bg-purple-600 text-white"
                  : "bg-slate-950 text-slate-300 border border-slate-800 hover:border-slate-700"
              }`}
            >
              {btn.label}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="border-b border-slate-800 bg-slate-950/40 text-slate-400 text-[10px] uppercase tracking-wider">
              <th className="p-3 font-bold">Objekt</th>
              <th className="p-3 font-bold">Typ</th>
              <th className="p-3 font-bold">TIME</th>
              <th className="p-3 font-bold">Styrande risk</th>
              <th className="p-3 font-bold">Komponenter &amp; körd version</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {filteredEvaluations.map(ev => {
              const obj = resolveLifecycleObject(ev);
              return (
                <tr key={obj.id} className="hover:bg-slate-800/30 transition-colors align-top">
                  <td className="p-3">
                    <div className="font-bold text-white">{obj.name}</div>
                    <div className="text-[10px] font-mono text-slate-500">{obj.id}</div>
                  </td>
                  <td className="p-3">
                    <span className="px-2 py-0.5 rounded bg-slate-950 text-slate-300 border border-slate-700 font-mono text-[10px] font-bold">
                      {obj.type}
                    </span>
                  </td>
                  <td className="p-3">
                    <span
                      className={`px-2 py-0.5 rounded-full border text-[10px] font-extrabold font-mono ${getTimeBadgeClasses(
                        ev.timeAction
                      )}`}
                    >
                      {ev.timeAction}
                    </span>
                  </td>
                  <td className="p-3">
                    <span
                      className={`px-2 py-0.5 rounded-full border text-[10px] font-extrabold font-mono ${getRiskBadgeClasses(
                        ev.riskLevel
                      )}`}
                    >
                      {ev.riskLevel}
                    </span>
                  </td>
                  <td className="p-3 space-y-2">
                    {ev.details.length === 0 ? (
                      <span className="text-[11px] text-slate-500 italic">
                        {ev.governingComponent
                          ? `${ev.governingComponent} (${ev.governingVersion || "Okänd"})`
                          : "Inga komponentdetaljer registrerade"}
                      </span>
                    ) : (
                      ev.details.map(det => {
                        const existingBinding = bindings.find(
                          b => (b.objectId || b.appId) === obj.id && b.componentId === det.componentId
                        );
                        const matchingVersions = versions.filter(v => v.componentId === det.componentId);
                        const isBusy = bindingBusyKey === `${obj.id}::${det.componentId}`;
                        return (
                          <div
                            key={`${obj.id}::${det.componentId}`}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-950/70 border border-slate-800 px-2.5 py-1.5"
                          >
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                              <strong className="text-slate-200">{det.componentName}</strong>
                              <span
                                className={`px-1.5 py-0.5 rounded border text-[9px] font-mono font-bold ${getRiskBadgeClasses(
                                  det.riskLevel
                                )}`}
                              >
                                {det.riskLevel}
                              </span>
                            </div>

                            <div className="flex items-center gap-1.5">
                              {matchingVersions.length > 0 && (
                                <select
                                  aria-label={`Redigera version för ${obj.name} på ${det.componentName}`}
                                  disabled={isBusy}
                                  value={det.versionId || ""}
                                  onChange={e => {
                                    if (e.target.value) {
                                      onBindVersion(obj.id, det.componentId, e.target.value, obj.type);
                                    }
                                  }}
                                  className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-[11px] text-white"
                                >
                                  <option value="" disabled>
                                    Okänd version...
                                  </option>
                                  {matchingVersions.map(v => (
                                    <option key={v.id} value={v.id}>
                                      {v.fullVersion}
                                      {v.eolDate ? ` (EOL ${v.eolDate})` : ""}
                                    </option>
                                  ))}
                                </select>
                              )}
                              {existingBinding && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => onUnbindVersion(existingBinding.id, obj.id, det.componentId)}
                                  className="px-2 py-1 rounded text-[10px] font-bold bg-slate-900 hover:bg-rose-950 text-rose-300 border border-slate-800"
                                >
                                  Nollställ
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
