import { useMemo, useState } from "react";
import { OBJECT_TYPE_LABELS } from "../apmCoreTypes";
import type { DataQualityReportDto, PriorityActionDto } from "../sharedDtoTypes";
import type { ExplorerDeepLinkFilter } from "../useApmGraph";
import { qualityCategoryBadgeClass } from "./qualityTypes";

type KpiCategoryFilter = "ALL" | "Kontraktsbrott" | "Beslutsunderlag" | "TillitIntetsagande";

interface KnownGapsDashboardTabProps {
  report: DataQualityReportDto;
  onInspectQuestion: (questionId: string) => void;
  onJumpToExplorer: (filter: ExplorerDeepLinkFilter) => void;
}

export function KnownGapsDashboardTab({
  report,
  onInspectQuestion,
  onJumpToExplorer
}: KnownGapsDashboardTabProps) {
  const [categoryFilter, setCategoryFilter] = useState<KpiCategoryFilter>("ALL");

  const filteredActions = useMemo(() => {
    const actions = report.priorityActions ?? [];
    if (categoryFilter === "ALL") return actions;
    if (categoryFilter === "TillitIntetsagande") {
      return actions.filter(a => a.category === "Tillit" || a.category === "Intetsägande");
    }
    return actions.filter(a => a.category === categoryFilter);
  }, [report.priorityActions, categoryFilter]);

  const trustAndMeaninglessCount =
    (report.trustGapsCount ?? 0) + (report.meaninglessFieldsCount ?? 0);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => setCategoryFilter("ALL")}
          className={`text-left p-4 rounded-2xl border transition-colors cursor-pointer ${
            categoryFilter === "ALL"
              ? "bg-cyan-950/30 border-cyan-500/70"
              : "bg-slate-900 border-slate-800 hover:border-slate-700"
          }`}
        >
          <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">
            Totalt antal objekt
          </div>
          <div className="text-2xl font-black text-white font-mono mt-1">
            {report.totalObjectsCount}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            Visa alla aktiva brister ({report.priorityActions.length} st)
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            setCategoryFilter(prev => (prev === "Kontraktsbrott" ? "ALL" : "Kontraktsbrott"))
          }
          className={`text-left p-4 rounded-2xl border transition-colors cursor-pointer ${
            categoryFilter === "Kontraktsbrott"
              ? "bg-rose-950/50 border-rose-500/70"
              : "bg-slate-900 border-rose-500/30 hover:border-rose-500/60"
          }`}
        >
          <div className="text-[10px] uppercase tracking-wider text-rose-300 font-bold">
            Kontraktsbrott (MUST)
          </div>
          <div className="text-2xl font-black text-rose-200 font-mono mt-1">
            {report.contractViolationsCount}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            Obligatoriska fält med kontextregel
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            setCategoryFilter(prev => (prev === "Beslutsunderlag" ? "ALL" : "Beslutsunderlag"))
          }
          className={`text-left p-4 rounded-2xl border transition-colors cursor-pointer ${
            categoryFilter === "Beslutsunderlag"
              ? "bg-amber-950/50 border-amber-500/70"
              : "bg-slate-900 border-amber-500/30 hover:border-amber-500/60"
          }`}
        >
          <div className="text-[10px] uppercase tracking-wider text-amber-300 font-bold">
            Beslutsunderlag (vy-/frågegap)
          </div>
          <div className="text-2xl font-black text-amber-200 font-mono mt-1">
            {report.decisionGapsCount}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            Blockerar eller försvagar frågor (&lt; 50 %)
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            setCategoryFilter(prev =>
              prev === "TillitIntetsagande" ? "ALL" : "TillitIntetsagande"
            )
          }
          className={`text-left p-4 rounded-2xl border transition-colors cursor-pointer ${
            categoryFilter === "TillitIntetsagande"
              ? "bg-purple-950/50 border-purple-500/70"
              : "bg-slate-900 border-purple-500/30 hover:border-purple-500/60"
          }`}
        >
          <div className="text-[10px] uppercase tracking-wider text-purple-300 font-bold">
            Tillit / Intetsägande
          </div>
          <div className="text-2xl font-black text-purple-200 font-mono mt-1">
            {trustAndMeaninglessCount}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            Proveniensgap ({report.trustGapsCount}) · 1 värde ({report.meaninglessFieldsCount})
          </div>
        </button>
      </div>

      <div className="rounded-2xl bg-slate-900 border border-slate-800 overflow-hidden shadow-md">
        <div className="px-5 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-white">
              Mest värda luckor att åtgärda
            </h3>
            <p className="text-xs text-slate-400">
              Objektiv rangordning: Kontraktsbrott → Utsvultna vyer (0 %) → Partiella beslutsunderlag → Tillit → Intetsägande, sorterat på upplåsta frågor.
            </p>
          </div>
          {categoryFilter !== "ALL" && (
            <button
              type="button"
              onClick={() => setCategoryFilter("ALL")}
              className="text-xs font-semibold text-cyan-300 hover:underline cursor-pointer"
            >
              Visa alla kategorier
            </button>
          )}
        </div>

        {filteredActions.length === 0 ? (
          <div className="p-8 text-center text-xs text-emerald-300">
            Inga aktiva luckor i vald kategori.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-950/80 border-b border-slate-800 text-[10px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="py-2.5 px-3">#</th>
                  <th className="py-2.5 px-3">Kategori</th>
                  <th className="py-2.5 px-3">Objekttyp</th>
                  <th className="py-2.5 px-3">Fält</th>
                  <th className="py-2.5 px-3">Berörda / Totalt</th>
                  <th className="py-2.5 px-3">Upplåsta frågor</th>
                  <th className="py-2.5 px-3 text-right">Åtgärd i Explorer</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filteredActions.map((row: PriorityActionDto) => {
                  const isMeaningless = row.explorerCondition === "equals";
                  const ctaLabel = isMeaningless
                    ? `Granska ${row.totalEligible} objekt i Explorer →`
                    : `Visa ${row.missingCount} saknade i Explorer →`;

                  return (
                    <tr
                      key={`${row.objectType}:${row.fieldName}`}
                      className="hover:bg-slate-800/35 transition-colors"
                    >
                      <td className="py-3 px-3 font-mono font-bold text-slate-400">
                        #{row.rank}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full border text-[10px] font-bold ${qualityCategoryBadgeClass(
                            row.category
                          )}`}
                        >
                          {row.category}
                        </span>
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          {row.priorityClassLabel}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-slate-200 font-semibold">
                        {OBJECT_TYPE_LABELS[row.objectType] || row.objectType}
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-bold text-white">{row.label}</div>
                        <code className="text-[10px] text-slate-500">{row.fieldName}</code>
                      </td>
                      <td className="py-3 px-3 font-mono">
                        {isMeaningless ? (
                          <span className="text-sky-300">
                            {row.totalEligible} / {row.totalEligible} (1 värde: {row.dominantValue || "—"})
                          </span>
                        ) : (
                          <span>
                            <span className="text-rose-300 font-bold">{row.missingCount}</span> /{" "}
                            {row.totalEligible} ({row.coveragePct}%)
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        {row.unlockedQuestions.length === 0 ? (
                          <span className="text-slate-500">—</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {row.unlockedQuestions.map(q => (
                              <button
                                key={q.id}
                                type="button"
                                title={q.text}
                                onClick={() => onInspectQuestion(q.id)}
                                className="px-2 py-0.5 rounded bg-emerald-950/60 border border-emerald-500/40 text-emerald-200 font-mono text-[10px] font-bold hover:bg-emerald-900/50 cursor-pointer"
                              >
                                {q.id}
                              </button>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            onJumpToExplorer({
                              type: row.objectType,
                              field: row.fieldName,
                              condition: row.explorerCondition,
                              value: isMeaningless ? row.dominantValue : undefined
                            })
                          }
                          className="px-3 py-1.5 rounded-lg bg-cyan-600/20 hover:bg-cyan-600/35 border border-cyan-500/50 text-cyan-200 font-bold text-xs cursor-pointer whitespace-nowrap"
                        >
                          {ctaLabel}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-extrabold text-white">
              Komponentnedbrytnings-hygien (Kontextmedveten)
            </span>
            <span className="text-[11px] font-mono text-slate-400">
              {report.componentHygiene.exemptSaasOrReviewedCount} undantagna (SaaS/Granskade)
            </span>
          </div>
          {report.componentHygiene.missingBreakdownNames.length === 0 ? (
            <div className="text-emerald-300">
              Samtliga kontrollerade applikationer har komponentnedbrytning eller aktiv granskning.
            </div>
          ) : (
            <div className="text-amber-200">
              Saknar kopplad komponent och relationsgranskning ({report.componentHygiene.missingBreakdownIds.length} st):{" "}
              <span className="text-slate-300">
                {report.componentHygiene.missingBreakdownNames.slice(0, 6).join(", ")}
              </span>
            </div>
          )}
        </div>

        <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-2 text-xs">
          <div className="font-extrabold text-white">
            Platshållarägardetektering — {report.placeholderAnomalies.length} fynd
          </div>
          {report.placeholderAnomalies.length === 0 ? (
            <div className="text-emerald-300">
              Inga skenägare (t.ex. TBD, Okänt eller platshållarteam) i aktivt bestånd.
            </div>
          ) : (
            <div className="space-y-2">
              {report.placeholderAnomalies.map((anom, idx) => (
                <div
                  key={`${anom.objectId}:${anom.fieldName}:${idx}`}
                  className="p-2.5 rounded-lg bg-rose-950/30 border border-rose-500/40 flex flex-wrap items-center justify-between gap-2 text-rose-200"
                >
                  <div>
                    <strong>{anom.objectName}</strong> ({anom.fieldName}): {anom.reason}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onJumpToExplorer({
                        type: anom.objectType,
                        field: anom.fieldName,
                        condition: "equals",
                        value: anom.rawValue
                      })
                    }
                    className="text-[11px] font-semibold text-cyan-300 hover:underline cursor-pointer"
                  >
                    Öppna i Explorer →
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
