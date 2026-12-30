import React, { useState, useEffect, useCallback } from "react";

interface PageInfo {
  id: string;
  name: string;
  architectureState?: string;
}

interface ComparedPageSummary {
  id: string;
  name: string;
  architectureState?: string;
  nodesCount: number;
}

interface CompareNodeCell {
  present: boolean;
  changeStatus?: string;
  replacesTarget?: string;
}

interface CompareNodeRow {
  canonicalKey: string;
  displayName: string;
  objectType: string;
  apmId?: string;
  hasDiff?: boolean;
  cells?: Record<string, CompareNodeCell>;
}

interface CompareEdgeCell {
  present: boolean;
  label?: string;
}

interface CompareEdgeRow {
  canonicalEdgeKey: string;
  fromName: string;
  toName: string;
  relationType: string;
  hasDiff?: boolean;
  cells?: Record<string, CompareEdgeCell>;
}

interface PageComparisonResponse {
  summary?: {
    totalUniqueNodes: number;
    diffNodeCount: number;
    totalUniqueEdges: number;
    replacesCount: number;
  };
  comparedPages?: ComparedPageSummary[];
  nodeRows?: CompareNodeRow[];
  edgeRows?: CompareEdgeRow[];
}

interface PageCompareModalProps {
  boardId: string;
  pages: PageInfo[];
  getApiUrl: (path: string) => string;
  onClose: () => void;
}

export const PageCompareModal: React.FC<PageCompareModalProps> = ({
  boardId,
  pages,
  getApiUrl,
  onClose
}) => {
  const [selectedIds, setSelectedIds] = useState<string[]>(() => pages.slice(0, 10).map(p => p.id));
  const [onlyDifferences, setOnlyDifferences] = useState<boolean>(false);
  const [data, setData] = useState<PageComparisonResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [tabMode, setTabMode] = useState<"nodes" | "edges">("nodes");

  const selectedKey = selectedIds.join(",");

  const fetchComparison = useCallback(async () => {
    if (!boardId || !selectedKey) return;
    setLoading(true);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const q = new URLSearchParams({
        pageIds: selectedKey,
        onlyDifferences: String(onlyDifferences)
      });
      const res = await fetch(getApiUrl(`/api/boards/${encodeURIComponent(boardId)}/compare?${q.toString()}`), {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        setData(await res.json());
      }
    } catch (err) {
      console.error("Flikjämförelse misslyckades:", err);
    } finally {
      setLoading(false);
    }
  }, [boardId, selectedKey, onlyDifferences, getApiUrl]);

  useEffect(() => {
    void fetchComparison();
  }, [fetchComparison]);

  const togglePage = (id: string) => {
    setSelectedIds(prev => {
      if (prev.includes(id)) {
        return prev.length > 1 ? prev.filter(x => x !== id) : prev;
      }
      if (prev.length >= 10) return prev;
      return [...prev, id];
    });
  };

  const renderStatusBadge = (status?: string) => {
    if (!status || status === "Oförändrad") {
      return <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 text-[9px] font-mono">Finns</span>;
    }
    if (status === "Införs") {
      return <span className="px-1.5 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-600/50 text-[9px] font-mono font-bold">+ Införs</span>;
    }
    if (status === "Förändras") {
      return <span className="px-1.5 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-600/50 text-[9px] font-mono font-bold">~ Förändras</span>;
    }
    return <span className="px-1.5 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-600/50 text-[9px] font-mono font-bold">− Avvecklas</span>;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-6xl w-full max-h-[88vh] flex flex-col shadow-2xl overflow-hidden text-slate-100">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/60">
          <div>
            <span className="text-[10px] font-mono uppercase tracking-widest text-purple-400 font-bold block">
              Spår A • Flerflikjämförelse (2–10 flikar)
            </span>
            <h3 className="text-base font-extrabold text-white">
              Jämför Nuläge, Omställning, Målbild & Beslutsalternativ
            </h3>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white px-2.5 py-1 rounded-lg hover:bg-slate-800 font-bold text-sm"
          >
            ✕
          </button>
        </div>

        {/* Controls */}
        <div className="px-6 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-900/90 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-bold uppercase text-slate-400 mr-1">Valda flikar ({selectedIds.length}/10):</span>
            {pages.map(p => {
              const checked = selectedIds.includes(p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => togglePage(p.id)}
                  className={`px-2.5 py-1 rounded-lg border text-[10px] font-bold transition-all ${
                    checked
                      ? "bg-purple-950/60 border-purple-500 text-purple-200"
                      : "bg-slate-950 border-slate-800 text-slate-500 hover:text-slate-300"
                  }`}
                >
                  {checked ? "✓ " : ""}{p.name}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-3">
            <label className="flex items-center gap-1.5 cursor-pointer text-[11px] font-bold text-slate-300">
              <input
                type="checkbox"
                checked={onlyDifferences}
                onChange={e => setOnlyDifferences(e.target.checked)}
                className="accent-purple-500"
              />
              Bara skillnader / förändringar
            </label>

            <div className="flex bg-slate-950 rounded-lg p-0.5 border border-slate-800">
              <button
                type="button"
                onClick={() => setTabMode("nodes")}
                className={`px-2.5 py-1 rounded-md text-[10px] font-bold ${
                  tabMode === "nodes" ? "bg-purple-600 text-white" : "text-slate-400 hover:text-white"
                }`}
              >
                Objekt ({data?.nodeRows?.length || 0})
              </button>
              <button
                type="button"
                onClick={() => setTabMode("edges")}
                className={`px-2.5 py-1 rounded-md text-[10px] font-bold ${
                  tabMode === "edges" ? "bg-purple-600 text-white" : "text-slate-400 hover:text-white"
                }`}
              >
                Relationer ({data?.edgeRows?.length || 0})
              </button>
            </div>
          </div>
        </div>

        {/* Summary KPI Strip */}
        {data?.summary && (
          <div className="px-6 py-2 bg-slate-950/50 border-b border-slate-800 flex items-center gap-6 text-[11px] text-slate-400">
            <span>Unika objekt: <strong className="text-white">{data.summary.totalUniqueNodes}</strong></span>
            <span>Objekt med diff/förändring: <strong className="text-amber-300">{data.summary.diffNodeCount}</strong></span>
            <span>Unika relationer: <strong className="text-white">{data.summary.totalUniqueEdges}</strong></span>
            <span>Ersätts av-relationer: <strong className="text-orange-400">{data.summary.replacesCount}</strong></span>
          </div>
        )}

        {/* Matrix Body */}
        <div className="flex-1 overflow-auto p-6">
          {loading ? (
            <div className="text-center py-12 text-xs text-purple-400 font-mono animate-pulse">
              Jämför flikar sida vid sida...
            </div>
          ) : !data ? (
            <div className="text-center py-12 text-xs text-slate-500">Ingen jämförelsedata tillgänglig.</div>
          ) : tabMode === "nodes" ? (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[10px] uppercase text-slate-400 font-mono">
                  <th className="py-2 pr-4">Objekt</th>
                  <th className="py-2 pr-4">Typ / APM-ID</th>
                  {(data.comparedPages || []).map(cp => (
                    <th key={cp.id} className="py-2 px-3 bg-slate-950/60 border-l border-slate-800">
                      <div className="text-slate-200 font-bold">{cp.name}</div>
                      <div className="text-[9px] text-slate-500">{cp.architectureState} • {cp.nodesCount} noder</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(data.nodeRows || []).map(row => (
                  <tr
                    key={row.canonicalKey}
                    className={`border-b border-slate-800/60 hover:bg-slate-800/30 ${
                      row.hasDiff ? "bg-amber-950/10" : ""
                    }`}
                  >
                    <td className="py-2.5 pr-4 font-bold text-slate-100">{row.displayName}</td>
                    <td className="py-2.5 pr-4 font-mono text-[10px] text-slate-400">
                      {row.objectType}
                      {row.apmId && <span className="ml-1.5 text-purple-400">({row.apmId})</span>}
                    </td>
                    {(data.comparedPages || []).map(cp => {
                      const cell = row.cells?.[cp.id];
                      return (
                        <td key={cp.id} className="py-2.5 px-3 border-l border-slate-800/60">
                          {!cell?.present ? (
                            <span className="text-slate-600 font-mono text-[10px]">— Saknas</span>
                          ) : (
                            <div className="space-y-1">
                              {renderStatusBadge(cell.changeStatus)}
                              {cell.replacesTarget && (
                                <div className="text-[9px] text-orange-300 font-mono">
                                  ↳ Ersätts av: {cell.replacesTarget}
                                </div>
                              )}
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[10px] uppercase text-slate-400 font-mono">
                  <th className="py-2 pr-4">Källa → Mål</th>
                  <th className="py-2 pr-4">Relationstyp</th>
                  {(data.comparedPages || []).map(cp => (
                    <th key={cp.id} className="py-2 px-3 bg-slate-950/60 border-l border-slate-800">
                      {cp.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(data.edgeRows || []).map(er => (
                  <tr
                    key={er.canonicalEdgeKey}
                    className={`border-b border-slate-800/60 hover:bg-slate-800/30 ${
                      er.relationType === "replaces" ? "bg-orange-950/15" : er.hasDiff ? "bg-sky-950/10" : ""
                    }`}
                  >
                    <td className="py-2 pr-4 font-semibold text-slate-200">
                      {er.fromName} <span className="text-slate-500">→</span> {er.toName}
                    </td>
                    <td className="py-2 pr-4 font-mono text-[10px]">
                      <span
                        className={
                          er.relationType === "replaces"
                            ? "px-1.5 py-0.5 rounded bg-orange-950 text-orange-300 border border-orange-500/40 font-bold"
                            : "text-purple-300"
                        }
                      >
                        {er.relationType === "replaces" ? "Ersätts av (replaces)" : er.relationType}
                      </span>
                    </td>
                    {(data.comparedPages || []).map(cp => {
                      const c = er.cells?.[cp.id];
                      return (
                        <td key={cp.id} className="py-2 px-3 border-l border-slate-800/60 text-[10px]">
                          {c?.present ? (
                            <span className="text-emerald-300 font-mono">✓ {c.label || "Ritad"}</span>
                          ) : (
                            <span className="text-slate-600 font-mono">—</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
