import { useMemo, useState } from "react";
import { OBJECT_TYPE_LABELS, type EAObjectType } from "../apmCoreTypes";
import type {
  DataQualityReportDto,
  FieldLeverageEntryDto,
  TrustProfileDto
} from "../sharedDtoTypes";
import type { ExplorerDeepLinkFilter } from "../useApmGraph";
import { qualityCategoryBadgeClass } from "./qualityTypes";

interface TrustAndCoverageSectionProps {
  report: DataQualityReportDto;
  onJumpToExplorer: (filter: ExplorerDeepLinkFilter) => void;
}

export function TrustAndCoverageSection({
  report,
  onJumpToExplorer
}: TrustAndCoverageSectionProps) {
  const coverageObjectTypes = useMemo(() => {
    const seen = new Set<EAObjectType>();
    for (const m of report.allFieldMeasurements) {
      seen.add(m.objectType);
    }
    return Array.from(seen);
  }, [report.allFieldMeasurements]);

  const [selectedCovType, setSelectedCovType] = useState<EAObjectType>("Applikation");
  const activeCovType = coverageObjectTypes.includes(selectedCovType)
    ? selectedCovType
    : coverageObjectTypes[0] || "Applikation";

  const typeMeasurements = useMemo(
    () => report.allFieldMeasurements.filter(m => m.objectType === activeCovType),
    [report.allFieldMeasurements, activeCovType]
  );

  const renderTrustJumpCell = (
    count: number,
    objectType: EAObjectType,
    fieldName: string,
    highlightRose = false
  ) => {
    if (count === 0) {
      return <span className="text-slate-500 font-mono">0</span>;
    }
    return (
      <button
        type="button"
        onClick={() =>
          onJumpToExplorer({ type: objectType, field: fieldName, condition: "empty" })
        }
        className={`font-mono font-bold hover:underline cursor-pointer ${
          highlightRose ? "text-rose-300" : "text-amber-300"
        }`}
        title={`Visa saknade ${fieldName} för ${objectType} i Explorer`}
      >
        {count}
      </button>
    );
  };

  return (
    <div className="space-y-5">
      {/* 1. Tillits- & Proveniensmatris */}
      <div className="rounded-2xl bg-slate-900 border border-slate-800 overflow-hidden shadow-md">
        <div className="px-5 py-3.5 border-b border-slate-800">
          <h3 className="text-sm font-extrabold text-white">
            Tillits- &amp; Proveniensmatris per objekttyp
          </h3>
          <p className="text-xs text-slate-400">
            Visar proveniensluckor, föråldrad verifiering (&gt;180 dagar), låg tillit (&lt;50), härledda värden och platshållarägare.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-slate-950/80 border-b border-slate-800 text-[10px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="py-2.5 px-3">Objekttyp</th>
                <th className="py-2.5 px-3">Totalt</th>
                <th className="py-2.5 px-3">Saknar SourceOfTruth</th>
                <th className="py-2.5 px-3">Saknar SourceRef</th>
                <th className="py-2.5 px-3">Saknar LastVerifiedAt</th>
                <th className="py-2.5 px-3">Föråldrad (&gt;180d)</th>
                <th className="py-2.5 px-3">Låg Confidence (&lt;50)</th>
                <th className="py-2.5 px-3">Saknar Confidence</th>
                <th className="py-2.5 px-3">Härledda (Inferred)</th>
                <th className="py-2.5 px-3">Platshållarägare</th>
                <th className="py-2.5 px-3">Saknar ägare</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {report.trustProfile.map((row: TrustProfileDto) => {
                const ownerField =
                  row.objectType === "Information" ? "dataOwnerPersonId" : "ownerTeamId";
                return (
                  <tr key={row.objectType} className="hover:bg-slate-800/35">
                    <td className="py-2.5 px-3 font-bold text-white">
                      {row.displayName || OBJECT_TYPE_LABELS[row.objectType]}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-300">{row.total}</td>
                    <td className="py-2.5 px-3">
                      {renderTrustJumpCell(row.missingSourceOfTruth, row.objectType, "sourceOfTruth")}
                    </td>
                    <td className="py-2.5 px-3">
                      {renderTrustJumpCell(row.missingSourceRef, row.objectType, "sourceRef")}
                    </td>
                    <td className="py-2.5 px-3">
                      {renderTrustJumpCell(row.missingLastVerifiedAt, row.objectType, "lastVerifiedAt")}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-amber-300">
                      {row.staleVerificationCount}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-rose-300">
                      {row.lowConfidenceCount}
                    </td>
                    <td className="py-2.5 px-3">
                      {renderTrustJumpCell(row.missingConfidenceCount, row.objectType, "confidence")}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-sky-300">{row.inferredCount}</td>
                    <td className="py-2.5 px-3 font-mono text-rose-300">
                      {row.placeholderOwnerCount}
                    </td>
                    <td className="py-2.5 px-3">
                      {renderTrustJumpCell(row.noOwnerCount, row.objectType, ownerField, true)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* 2. Täckning per objekttyp med Okänt & Distinkta */}
      <div className="rounded-2xl bg-slate-900 border border-slate-800 overflow-hidden shadow-md">
        <div className="px-5 py-3.5 border-b border-slate-800 space-y-3">
          <div>
            <h3 className="text-sm font-extrabold text-white">
              Fälttäckning per objekttyp — med Distinkta &amp; Okänt
            </h3>
            <p className="text-xs text-slate-400">
              Ärligt angivet Okänt/Undefined redovisas separat utan att straffas. Fält med 100 % täckning men endast 1 distinkt värde varnas som Intetsägande.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {coverageObjectTypes.map(objType => (
              <button
                key={objType}
                type="button"
                onClick={() => setSelectedCovType(objType)}
                className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border cursor-pointer ${
                  activeCovType === objType
                    ? "bg-cyan-600/25 text-cyan-200 border-cyan-500/60"
                    : "bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200"
                }`}
              >
                {OBJECT_TYPE_LABELS[objType] || objType}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-slate-950/80 border-b border-slate-800 text-[10px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="py-2.5 px-3">Fält</th>
                <th className="py-2.5 px-3">Täckning</th>
                <th className="py-2.5 px-3">Ifyllt</th>
                <th className="py-2.5 px-3">Okänt</th>
                <th className="py-2.5 px-3">Distinkta</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3 text-right">Explorer</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {typeMeasurements.map((m: FieldLeverageEntryDto) => {
                const unknownCnt = m.unknownCount ?? 0;
                const distinctCnt = m.distinctValuesCount ?? 0;
                const isMeaningless = m.category === "Intetsägande";

                return (
                  <tr key={`${m.objectType}:${m.fieldName}`} className="hover:bg-slate-800/35">
                    <td className="py-2.5 px-3">
                      <span className="font-bold text-white">{m.label}</span>{" "}
                      <code className="text-[10px] text-slate-500">{m.fieldName}</code>
                      {m.isMust && (
                        <span className="ml-1.5 text-[9px] font-bold px-1.5 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-500/40">
                          MUST
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 w-44">
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-2 bg-slate-950 rounded-full overflow-hidden border border-slate-800">
                          <div
                            className={`h-full ${
                              m.coveragePct >= 80
                                ? "bg-emerald-500"
                                : m.coveragePct >= 50
                                  ? "bg-amber-500"
                                  : "bg-rose-500"
                            }`}
                            style={{ width: `${Math.min(100, Math.max(0, m.coveragePct))}%` }}
                          />
                        </div>
                        <span className="font-mono text-[11px] text-slate-300 w-11 text-right">
                          {m.coveragePct}%
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-300">
                      {m.filledValid}/{m.totalEligible}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-sky-300">{unknownCnt}</td>
                    <td className="py-2.5 px-3 font-mono">
                      <span className={isMeaningless ? "text-sky-200 font-bold" : "text-slate-300"}>
                        {distinctCnt}
                      </span>
                      {isMeaningless && (
                        <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-sky-950 border border-sky-500/50 text-sky-200">
                          1 värde ({m.dominantValue || "—"})
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full border text-[10px] font-bold ${qualityCategoryBadgeClass(
                          m.category
                        )}`}
                      >
                        {m.category}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      {m.missingCount > 0 && m.category !== "Kända undantag" ? (
                        <button
                          type="button"
                          onClick={() =>
                            onJumpToExplorer({
                              type: m.objectType,
                              field: m.fieldName,
                              condition: "empty"
                            })
                          }
                          className="text-cyan-300 hover:underline font-semibold cursor-pointer"
                        >
                          Visa {m.missingCount} saknade i Explorer →
                        </button>
                      ) : isMeaningless ? (
                        <button
                          type="button"
                          onClick={() =>
                            onJumpToExplorer({
                              type: m.objectType,
                              field: m.fieldName,
                              condition: "equals",
                              value: m.dominantValue
                            })
                          }
                          className="text-sky-300 hover:underline font-semibold cursor-pointer"
                        >
                          Granska i Explorer →
                        </button>
                      ) : (
                        <span className="text-slate-600">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* 3. Kända & accepterade undantag */}
      <div className="rounded-2xl bg-slate-900 border border-slate-800 p-5 space-y-3">
        <div>
          <h3 className="text-sm font-extrabold text-white">Kända &amp; accepterade undantag</h3>
          <p className="text-xs text-slate-400">
            Dokumenterade avgränsningar som redovisas transparent utan att blandas in i åtgärdslistan.
          </p>
        </div>

        {report.knownExceptions.length === 0 ? (
          <div className="text-xs text-slate-500">Inga dokumenterade undantag med avvikelser.</div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {report.knownExceptions.map(exc => (
              <div
                key={exc.id}
                className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-white">
                    {OBJECT_TYPE_LABELS[exc.objectType] || exc.objectType} · {exc.label} (
                    <code className="text-slate-400">{exc.fieldName}</code>)
                  </span>
                  <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300">
                    {exc.affectedCount} / {exc.totalEligible}
                  </span>
                </div>
                <p className="text-slate-300">{exc.reason}</p>
                <div className="text-[11px] text-slate-500">
                  Omfattning: {exc.scopeDescription} · Beslut: {exc.acceptedBy} ({exc.acceptedAt})
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
