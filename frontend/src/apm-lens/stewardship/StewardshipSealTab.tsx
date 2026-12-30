import type { Dispatch, SetStateAction } from "react";
import { StewardshipDispensationsSection } from "./StewardshipDispensationsSection";
import {
  getSealBadgeClasses,
  type StewardshipLeverageItem,
  type StewardshipSummaryData
} from "./stewardshipTypes";

export interface StewardshipSealTabProps {
  stewardship: StewardshipSummaryData | null;
  loadingStewardship: boolean;
  stewardshipError: string | null;
  topLeverageItems: StewardshipLeverageItem[];
  teamId: string;
  onTeamIdChange: Dispatch<SetStateAction<string>>;
  busyNodeId: string | null;
  flaggingNodeId: string | null;
  onFlaggingNodeIdChange: (nodeId: string | null) => void;
  flagReasonText: string;
  onFlagReasonTextChange: (reason: string) => void;
  onConfirmSeal: (nodeId: string) => void;
  onFlagNode: (nodeId: string, reason: string) => void;
}

/** Flik A: Min förvaltning, kvalitetssigill, ägarlösa objekt och teamfärskhet (#91). */
export function StewardshipSealTab({
  stewardship,
  loadingStewardship,
  stewardshipError,
  topLeverageItems,
  teamId,
  onTeamIdChange,
  busyNodeId,
  flaggingNodeId,
  onFlaggingNodeIdChange,
  flagReasonText,
  onFlagReasonTextChange,
  onConfirmSeal,
  onFlagNode
}: StewardshipSealTabProps) {
  return (
    <div className="space-y-6">
      {stewardshipError && (
        <div className="p-4 rounded-2xl bg-rose-950/50 border border-rose-500/60 text-rose-200 text-xs">
          <strong>Fel:</strong> {stewardshipError}
        </div>
      )}

      {loadingStewardship && !stewardship ? (
        <div className="p-12 text-center text-slate-400 text-xs bg-slate-900/60 border border-slate-800 rounded-2xl">
          Läser in kvalitetssigill och förvaltningsarbetslista...
        </div>
      ) : stewardship ? (
        <>
          {topLeverageItems.length > 0 && (
            <div className="p-4 rounded-2xl bg-purple-950/25 border border-purple-500/50 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div>
                <div className="font-extrabold text-purple-200">
                  ⚡ Högst Frågehävstång just nu (#115–#116)
                </div>
                <div className="text-slate-300 mt-0.5">
                  {topLeverageItems
                    .map(
                      it =>
                        `${it.objectType}.${it.fieldName} (${it.coveragePct}% → låser upp ${it.unlockedQuestionsCount} frågor)`
                    )
                    .join(" • ")}
                </div>
              </div>
              <span className="text-[10px] font-mono text-purple-300">
                Se fliken &apos;Frågeregister &amp; Hävstång&apos; för direktåtgärd
              </span>
            </div>
          )}

          {/* 4 Sammanfattningsbrickor */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 bg-slate-900/80 border border-emerald-500/30 rounded-2xl">
              <span className="text-[10px] uppercase font-bold text-emerald-400 block mb-1">
                Bekräftad
              </span>
              <div className="text-2xl font-black text-emerald-300 font-mono">
                {stewardship.confirmedCount} st
              </div>
              <span className="text-[10px] text-slate-400">
                Aktivt sigill (&le; 180 dagar, ej brutet)
              </span>
            </div>

            <div className="p-4 bg-slate-900/80 border border-rose-500/40 rounded-2xl">
              <span className="text-[10px] uppercase font-bold text-rose-400 block mb-1">
                Behöver kontroll
              </span>
              <div className="text-2xl font-black text-rose-300 font-mono">
                {stewardship.needsReviewCount} st
              </div>
              <span className="text-[10px] text-slate-400">
                Sigillvakt utlöst, EOL eller manuell flagga
              </span>
            </div>

            <div className="p-4 bg-slate-900/80 border border-amber-500/30 rounded-2xl">
              <span className="text-[10px] uppercase font-bold text-amber-400 block mb-1">
                Ej bekräftad
              </span>
              <div className="text-2xl font-black text-amber-300 font-mono">
                {stewardship.unconfirmedCount} st
              </div>
              <span className="text-[10px] text-slate-400">
                Saknar bekräftelse eller äldre än 180 dagar
              </span>
            </div>

            <div className="p-4 bg-slate-900/80 border border-purple-500/30 rounded-2xl">
              <span className="text-[10px] uppercase font-bold text-purple-400 block mb-1">
                Ägarlösa objekt
              </span>
              <div className="text-2xl font-black text-purple-300 font-mono">
                {stewardship.orphanObjects.length} st
              </div>
              <span className="text-[10px] text-slate-400">
                Kärnobjekt utan utpekat ägarteam
              </span>
            </div>
          </div>

          {/* Ägarlösa objekt-varning (om > 0) */}
          {stewardship.orphanObjects.length > 0 && (
            <div className="p-4 rounded-2xl bg-amber-950/25 border border-amber-500/50">
              <h3 className="text-xs font-extrabold text-amber-300 uppercase tracking-wider font-mono mb-2">
                ⚠️ Ägarlösa arkitekturobjekt som saknar ownerTeamId ({stewardship.orphanObjects.length})
              </h3>
              <div className="flex flex-wrap gap-2">
                {stewardship.orphanObjects.map(orb => (
                  <span
                    key={orb.id}
                    className="px-2.5 py-1 rounded-lg bg-slate-950 border border-amber-500/40 text-xs text-amber-200 font-medium"
                  >
                    <strong>{orb.name}</strong>{" "}
                    <span className="text-[10px] text-slate-400 font-mono">({orb.type})</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Färskhetskort per Team (byTeam) */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                <span>👥</span>
                <span>Färskhetsgrad per Förvaltande Team</span>
              </h3>

              <div className="flex items-center gap-2">
                <label htmlFor="stewardship-team-select" className="text-xs font-bold text-slate-400">
                  Filtrera arbetslista på team:
                </label>
                <select
                  id="stewardship-team-select"
                  value={teamId}
                  onChange={e => onTeamIdChange(e.target.value)}
                  className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white outline-none focus:border-purple-500 font-medium"
                >
                  <option value="ALL">Alla team ({stewardship.totalTracked} objekt)</option>
                  {stewardship.byTeam.map(t => (
                    <option key={t.teamId} value={t.teamId}>
                      {t.teamName} ({t.freshnessPct}% bekräftad)
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {stewardship.byTeam.map(team => {
                const isSelected = teamId === team.teamId;
                const barColor =
                  team.freshnessPct >= 80
                    ? "bg-emerald-500"
                    : team.freshnessPct >= 40
                    ? "bg-amber-500"
                    : "bg-rose-500";

                return (
                  <button
                    key={team.teamId}
                    type="button"
                    onClick={() =>
                      onTeamIdChange(prev => (prev === team.teamId ? "ALL" : team.teamId))
                    }
                    className={`text-left p-3.5 rounded-2xl border transition-all cursor-pointer ${
                      isSelected
                        ? "bg-purple-950/40 border-purple-500 shadow-md"
                        : "bg-slate-900/80 hover:bg-slate-900 border-slate-800"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-xs font-extrabold text-white leading-snug">
                        {team.teamName}
                      </div>
                      <span className="text-sm font-black font-mono text-purple-300">
                        {team.freshnessPct}%
                      </span>
                    </div>

                    <div className="w-full h-1.5 bg-slate-950 rounded-full overflow-hidden mt-2.5 mb-2 border border-slate-800">
                      <div
                        className={`h-full ${barColor} transition-all`}
                        style={{ width: `${Math.min(100, Math.max(0, team.freshnessPct))}%` }}
                      />
                    </div>

                    <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                      <span>
                        ✓ {team.confirmed}/{team.total} bekräftade
                      </span>
                      {team.needsReview > 0 && (
                        <span className="text-rose-400 font-bold">
                          ⚑ {team.needsReview} kontroll
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Tidsbegränsade Dispenser & Avvikelser */}
          <StewardshipDispensationsSection
            dispensations={stewardship.dispensations}
            expiringCount={stewardship.expiringOrExpiredDispensationsCount}
          />

          {/* Arbetslistan (worklist) */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
            <div className="p-4 border-b border-slate-800 bg-slate-950/60 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                  <span>📋</span>
                  <span>Förvaltningsarbetslista & Kvalitetssigill ({stewardship.worklist.length})</span>
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Sorterad med brutna/flaggade sigill överst. Ändras kärnattribut bryter Sigillvakten sigillet automatiskt.
                </p>
              </div>
              {teamId !== "ALL" && (
                <button
                  type="button"
                  onClick={() => onTeamIdChange("ALL")}
                  className="text-xs text-purple-400 hover:text-purple-300 font-bold cursor-pointer"
                >
                  Visa alla team ✕
                </button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 bg-slate-950/40 text-slate-400 text-[10px] uppercase tracking-wider">
                    <th className="p-3 font-bold">Arkitekturobjekt</th>
                    <th className="p-3 font-bold">Ägarteam</th>
                    <th className="p-3 font-bold">Sigillstatus</th>
                    <th className="p-3 font-bold">Orsak & Spårbarhet</th>
                    <th className="p-3 font-bold text-right">Åtgärder</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {stewardship.worklist.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-8 text-center text-slate-400">
                        Inga objekt i arbetslistan för valt teamfilter.
                      </td>
                    </tr>
                  ) : (
                    stewardship.worklist.map(item => {
                      const isBusy = busyNodeId === item.nodeId;
                      const isFlagOpen = flaggingNodeId === item.nodeId;

                      return (
                        <tr
                          key={item.nodeId}
                          className="hover:bg-slate-800/30 transition-colors align-top"
                        >
                          <td className="p-3">
                            <div className="font-bold text-white text-xs">{item.nodeName}</div>
                            <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                              {item.nodeType} • {item.nodeId}
                            </div>
                          </td>

                          <td className="p-3">
                            {item.ownerTeamName ? (
                              <span className="text-slate-300 font-medium">
                                {item.ownerTeamName}
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded bg-amber-950/80 text-amber-300 border border-amber-500/50 text-[10px] font-bold">
                                Ägarlös
                              </span>
                            )}
                          </td>

                          <td className="p-3">
                            <span
                              className={`inline-block px-2.5 py-0.5 rounded-full border text-[10px] font-extrabold font-mono ${getSealBadgeClasses(
                                item.status
                              )}`}
                            >
                              {item.status}
                            </span>
                            {item.lifecycleRisk &&
                              item.lifecycleRisk !== "Aktivt stöd" &&
                              item.lifecycleRisk !== "Ej spårad" && (
                                <div className="mt-1">
                                  <span className="px-1.5 py-0.5 rounded bg-slate-950 text-rose-300 border border-rose-500/40 text-[9px] font-mono">
                                    Livscykel: {item.lifecycleRisk}
                                  </span>
                                </div>
                              )}
                          </td>

                          <td className="p-3 max-w-md">
                            <div className="text-[11px] text-slate-200 leading-relaxed">
                              {item.reason}
                            </div>
                            {item.confirmedAt && (
                              <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                                Senast bekräftad {item.confirmedAt.slice(0, 10)}
                                {item.confirmedBy ? ` av ${item.confirmedBy}` : ""}
                              </div>
                            )}

                            {isFlagOpen && (
                              <div className="mt-2.5 p-2.5 rounded-xl bg-slate-950 border border-amber-500/50 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                                <input
                                  type="text"
                                  value={flagReasonText}
                                  onChange={e => onFlagReasonTextChange(e.target.value)}
                                  placeholder="Kort orsak för kontroll..."
                                  className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1 text-xs text-white outline-none focus:border-amber-400"
                                />
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => onFlagNode(item.nodeId, flagReasonText)}
                                    className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-slate-950 font-extrabold text-[11px] cursor-pointer"
                                  >
                                    Spara flagga
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onFlaggingNodeIdChange(null)}
                                    className="px-2 py-1 rounded-lg bg-slate-800 text-slate-300 text-[11px] cursor-pointer"
                                  >
                                    Avbryt
                                  </button>
                                </div>
                              </div>
                            )}
                          </td>

                          <td className="p-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => onConfirmSeal(item.nodeId)}
                                className="px-2.5 py-1.5 rounded-lg bg-emerald-950/90 hover:bg-emerald-900 disabled:opacity-50 border border-emerald-500/60 text-emerald-200 text-[11px] font-extrabold transition-colors cursor-pointer"
                              >
                                ✓ Bekräfta sigill
                              </button>

                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => {
                                  if (isFlagOpen) {
                                    onFlaggingNodeIdChange(null);
                                  } else {
                                    onFlaggingNodeIdChange(item.nodeId);
                                  }
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-slate-950 hover:bg-amber-950/60 disabled:opacity-50 border border-amber-500/50 text-amber-300 text-[11px] font-bold transition-colors cursor-pointer"
                              >
                                ⚑ Flagga kontroll
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
