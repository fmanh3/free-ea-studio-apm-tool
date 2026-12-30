import { getBadgeClasses, type CrossMatrixResult, type MatrixCell } from "./matrixTypes";

interface MatrixGridTableProps {
  matrix: CrossMatrixResult | null;
  loading: boolean;
  rowAxisTitle: string;
  colAxisTitle: string;
  cellLookup: Map<string, MatrixCell[]>;
}

export function MatrixGridTable({
  matrix,
  loading,
  rowAxisTitle,
  colAxisTitle,
  cellLookup
}: MatrixGridTableProps) {
  return (
    <>
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        <div className="p-4 border-b border-slate-800 bg-slate-950/60 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
            <span>📊</span>
            <span>
              {rowAxisTitle} × {colAxisTitle}
            </span>
            {matrix?.transposed && (
              <span className="px-2 py-0.5 rounded-full bg-purple-950 text-purple-300 border border-purple-500/50 text-[10px] font-mono">
                Transponerad vy
              </span>
            )}
          </h3>
          <div className="flex items-center gap-3 text-[10px] text-slate-400">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-xs bg-amber-500/30 border border-amber-500/70 inline-block" />
              Utan koppling (hasGap)
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-xs bg-rose-500/30 border border-rose-500/70 inline-block" />
              Konflikt / Kritisk brist
            </span>
          </div>
        </div>

        {loading ? (
          <div className="p-10 text-center text-slate-400 text-xs">
            Beräknar korsmatris och luckanalys...
          </div>
        ) : !matrix || (matrix.rows.length === 0 && matrix.cols.length === 0) ? (
          <div className="p-10 text-center text-slate-400 text-xs">
            Inga arkitekturobjekt matchade det valda filtret.
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[640px]">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="sticky top-0 z-20 bg-slate-950">
                <tr className="border-b border-slate-800">
                  <th className="sticky left-0 z-30 bg-slate-950 p-3 min-w-[230px] border-r border-slate-800 align-bottom">
                    <div className="text-[10px] uppercase tracking-wider text-purple-400 font-mono">
                      {rowAxisTitle} ↓ \ {colAxisTitle} →
                    </div>
                    <div className="text-[10px] text-slate-500 font-normal mt-0.5">
                      Håll muspekaren över en cell för detaljer
                    </div>
                  </th>
                  {matrix.cols.map(col => (
                    <th
                      key={col.id}
                      className={`p-2.5 min-w-[140px] max-w-[190px] border-r border-slate-800/70 align-top ${
                        col.anomalyWarning
                          ? "bg-rose-950/35"
                          : col.hasGap
                          ? "bg-amber-950/25"
                          : "bg-slate-950"
                      }`}
                    >
                      <div className="font-extrabold text-white text-[11px] leading-snug break-words">
                        {col.name}
                      </div>
                      {col.subtitle && (
                        <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                          {col.subtitle}
                        </div>
                      )}
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {col.hasGap && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-950/90 text-amber-300 border border-amber-500/60 text-[9px] font-extrabold uppercase tracking-tight">
                            Utan koppling
                          </span>
                        )}
                        {col.anomalyWarning && (
                          <span
                            className="px-1.5 py-0.5 rounded bg-rose-950/90 text-rose-300 border border-rose-500/60 text-[9px] font-bold"
                            title={col.anomalyWarning}
                          >
                            ⚠ {col.anomalyWarning}
                          </span>
                        )}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {matrix.rows.map(row => (
                  <tr
                    key={row.id}
                    className={`transition-colors ${
                      row.hasGap
                        ? "bg-amber-950/10 hover:bg-amber-950/20"
                        : "hover:bg-slate-800/30"
                    }`}
                  >
                    <td
                      className={`sticky left-0 z-10 p-3 border-r border-slate-800 ${
                        row.hasGap ? "bg-slate-950" : "bg-slate-900"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-white text-xs">{row.name}</div>
                          {row.subtitle && (
                            <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                              {row.subtitle}
                            </div>
                          )}
                        </div>
                        {row.hasGap && (
                          <span className="shrink-0 px-1.5 py-0.5 rounded bg-amber-950/90 text-amber-300 border border-amber-500/60 text-[9px] font-extrabold uppercase tracking-tight">
                            Utan koppling
                          </span>
                        )}
                      </div>
                      {row.anomalyWarning && (
                        <div className="mt-1 text-[10px] text-rose-300 font-semibold">
                          ⚠ {row.anomalyWarning}
                        </div>
                      )}
                    </td>

                    {matrix.cols.map(col => {
                      const matches = cellLookup.get(`${row.id}::${col.id}`) || [];
                      const isGapIntersection = row.hasGap || col.hasGap;
                      return (
                        <td
                          key={col.id}
                          className={`p-2 text-center align-middle border-r border-slate-800/50 ${
                            matches.some(m => m.isConflict)
                              ? "bg-rose-950/25"
                              : isGapIntersection && matches.length === 0
                              ? "bg-amber-950/10"
                              : ""
                          }`}
                        >
                          {matches.length === 0 ? (
                            <span className="text-slate-700 text-[10px] font-mono select-none">
                              ·
                            </span>
                          ) : (
                            <div className="flex flex-col items-center justify-center gap-1">
                              {matches.map((cell, cIdx) => (
                                <span
                                  key={cIdx}
                                  title={cell.detail || cell.value}
                                  className={`inline-block px-2 py-0.5 rounded-md border text-[10px] font-bold font-mono leading-tight ${getBadgeClasses(
                                    cell.badgeTone,
                                    cell.isConflict,
                                    cell.isInherited
                                  )}`}
                                >
                                  {cell.value}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {matrix && (matrix.raderUtanKoppling.length > 0 || matrix.kolumnerUtanKoppling.length > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-4 bg-slate-900/80 border border-slate-800 rounded-2xl">
            <h4 className="text-xs font-extrabold text-amber-300 uppercase tracking-wider font-mono mb-2">
              Rader utan koppling ({matrix.raderUtanKoppling.length})
            </h4>
            {matrix.raderUtanKoppling.length === 0 ? (
              <p className="text-xs text-emerald-400">Alla rader har minst en aktiv koppling.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {matrix.raderUtanKoppling.map(r => (
                  <span
                    key={r.id}
                    className="px-2 py-1 rounded-lg bg-slate-950 border border-amber-500/40 text-amber-200 text-[11px] font-medium"
                  >
                    {r.name}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="p-4 bg-slate-900/80 border border-slate-800 rounded-2xl">
            <h4 className="text-xs font-extrabold text-amber-300 uppercase tracking-wider font-mono mb-2">
              Kolumner utan koppling ({matrix.kolumnerUtanKoppling.length})
            </h4>
            {matrix.kolumnerUtanKoppling.length === 0 ? (
              <p className="text-xs text-emerald-400">Alla kolumner har minst en aktiv koppling.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {matrix.kolumnerUtanKoppling.map(c => (
                  <span
                    key={c.id}
                    className="px-2 py-1 rounded-lg bg-slate-950 border border-amber-500/40 text-amber-200 text-[11px] font-medium"
                  >
                    {c.name}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
