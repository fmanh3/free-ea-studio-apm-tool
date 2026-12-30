import { useState, useEffect, useMemo, useCallback } from "react";
import { getApiUrl } from "./apiClient";
import { MatrixGridTable } from "./matrices/MatrixGridTable";
import {
  PRESET_OPTIONS,
  TYPE_LABELS_SV,
  readInitialQueryState,
  type CrossMatrixResult,
  type MatrixAxisItem,
  type MatrixAnomaly,
  type MatrixBadgeTone,
  type MatrixCell,
  type MatrixPresetId
} from "./matrices/matrixTypes";

export type {
  CrossMatrixResult,
  MatrixAnomaly,
  MatrixAxisItem,
  MatrixBadgeTone,
  MatrixCell,
  MatrixPresetId
};

export function MatrixExplorerView({
  nodes = [],
  onRefreshGraph
}: {
  nodes?: Array<{ id: string; name?: string; type?: string }>;
  onRefreshGraph?: () => void;
}) {
  const initial = useMemo(() => readInitialQueryState(), []);

  const [preset, setPreset] = useState<MatrixPresetId>(initial.preset);
  const [transpose, setTranspose] = useState<boolean>(initial.transpose);
  const [gapsFirst, setGapsFirst] = useState<boolean>(initial.gapsFirst);
  const [domainId, setDomainId] = useState<string>(initial.domainId);

  const [matrix, setMatrix] = useState<CrossMatrixResult | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [showAnomalies, setShowAnomalies] = useState<boolean>(true);

  const productDomains = useMemo(() => {
    return nodes
      .filter(n => n && n.type === "Produktomrade")
      .sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), "sv"));
  }, [nodes]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    url.searchParams.set("matrixPreset", preset);
    url.searchParams.set("matrixTranspose", String(transpose));
    url.searchParams.set("matrixGapsFirst", String(gapsFirst));
    url.searchParams.set("matrixDomain", domainId);
    window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
  }, [preset, transpose, gapsFirst, domainId]);

  const fetchMatrix = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const query = new URLSearchParams({
        preset,
        transpose: String(transpose),
        gapsFirst: String(gapsFirst),
        domainId
      }).toString();

      const res = await fetch(getApiUrl(`/api/matrix?${query}`), {
        headers: {
          Authorization: `Bearer ${token}`
        }
      });

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || `Kunde inte hämta korsmatris (HTTP ${res.status})`);
      }

      const data: CrossMatrixResult = await res.json();
      setMatrix(data);
    } catch (err: unknown) {
      console.error("Fel vid hämtning av korsmatris:", err);
      setError(err instanceof Error ? err.message : "Kunde inte ladda korsmatrisen.");
    } finally {
      setLoading(false);
    }
  }, [preset, transpose, gapsFirst, domainId]);

  useEffect(() => {
    fetchMatrix();
  }, [fetchMatrix]);

  const cellLookup = useMemo(() => {
    const map = new Map<string, MatrixCell[]>();
    if (!matrix) return map;
    for (const c of matrix.cells) {
      const key = `${c.rowId}::${c.colId}`;
      const existing = map.get(key);
      if (existing) {
        existing.push(c);
      } else {
        map.set(key, [c]);
      }
    }
    return map;
  }, [matrix]);

  const handleCopyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2500);
    } catch (err) {
      console.error("Kunde inte kopiera delningslänk:", err);
    }
  };

  const handleManualRefresh = () => {
    onRefreshGraph?.();
    fetchMatrix();
  };

  const handleExportOds = async () => {
    if (!matrix) return;

    const { downloadOdsWorkbook } = await import("./spreadsheetCodec");
    const rowLabelHeader = TYPE_LABELS_SV[matrix.rowType] || matrix.rowType;

    const matrixRows = matrix.rows.map(r => {
      const rowObj: Record<string, string> = {
        [rowLabelHeader]: r.name,
        Undertitel: r.subtitle || "-",
        Kopplingsstatus: r.hasGap ? "Utan koppling (Lucka)" : "Kopplad"
      };
      for (const col of matrix.cols) {
        const matches = cellLookup.get(`${r.id}::${col.id}`) || [];
        rowObj[col.name] = matches.map(m => m.value).join(" | ");
      }
      return rowObj;
    });

    const gapAndAnomalyRows: Array<Record<string, string>> = [
      ...matrix.anomalies.map(a => ({
        Kategori: a.severity === "critical" ? "Kritisk avvikelse" : "Varning",
        Objekt_ID: a.targetId,
        Rubrik: a.title,
        Beskrivning: a.description
      })),
      ...(matrix.unlinkedRows ?? matrix.raderUtanKoppling).map(r => ({
        Kategori: `Rad utan koppling (${TYPE_LABELS_SV[r.type] || r.type})`,
        Objekt_ID: r.id,
        Rubrik: r.name,
        Beskrivning: "Saknar koppling i vald matrisvy"
      })),
      ...(matrix.unlinkedCols ?? matrix.kolumnerUtanKoppling).map(c => ({
        Kategori: `Kolumn utan koppling (${TYPE_LABELS_SV[c.type] || c.type})`,
        Objekt_ID: c.id,
        Rubrik: c.name,
        Beskrivning: c.anomalyWarning || "Saknar koppling i vald matrisvy"
      }))
    ];

    const domainSuffix = domainId !== "ALL" ? `_${domainId}` : "";
    await downloadOdsWorkbook(`ea_matris_${preset}${domainSuffix}.ods`, [
      { name: "Korsmatris", rows: matrixRows },
      ...(gapAndAnomalyRows.length > 0 ? [{ name: "Avvikelser & Luckor", rows: gapAndAnomalyRows }] : [])
    ]);
  };

  const activePresetMeta = PRESET_OPTIONS.find(p => p.id === preset) || PRESET_OPTIONS[0];
  const rowAxisTitle = matrix ? TYPE_LABELS_SV[matrix.rowType] || matrix.rowType : "Rad";
  const colAxisTitle = matrix ? TYPE_LABELS_SV[matrix.colType] || matrix.colType : "Kolumn";

  return (
    <div className="space-y-6 animate-fadeIn font-sans">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-purple-400 font-mono">
            EA Cross-Matrix &amp; Gap Explorer (#90, #343)
          </span>
          <h2 className="text-xl font-extrabold text-white flex items-center gap-2 mt-0.5">
            <span>⊞</span>
            <span>{matrix?.title || "Generell Matrisutforskare"}</span>
          </h2>
          <p className="text-xs text-slate-400 mt-1">{activePresetMeta.description}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCopyShareLink}
            className={`px-3 py-1.5 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
              copiedLink
                ? "bg-emerald-950/90 border-emerald-500/70 text-emerald-300"
                : "bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-200"
            }`}
          >
            {copiedLink ? "✓ Länk kopierad!" : "🔗 Kopiera delningslänk"}
          </button>

          <button
            type="button"
            onClick={handleExportOds}
            disabled={!matrix || loading}
            className="px-3 py-1.5 rounded-lg bg-purple-950/80 hover:bg-purple-900/80 disabled:opacity-50 border border-purple-500/60 text-purple-200 text-xs font-bold transition-colors cursor-pointer"
          >
            📥 Exportera ODS
          </button>

          <button
            type="button"
            onClick={handleManualRefresh}
            className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 text-xs font-bold transition-colors cursor-pointer"
            title="Läs om korsmatrisen från grafen"
          >
            ↻ Uppdatera
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        {PRESET_OPTIONS.map(opt => {
          const isSelected = preset === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => setPreset(opt.id)}
              className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                isSelected
                  ? "bg-purple-950/50 border-purple-500 text-white shadow-md"
                  : "bg-slate-900/80 hover:bg-slate-900 border-slate-800 text-slate-300"
              }`}
            >
              <div className="text-xs font-extrabold flex items-center justify-between gap-1">
                <span>{opt.shortLabel}</span>
                {isSelected && <span className="text-[10px] text-purple-400 font-mono">AKTIV</span>}
              </div>
              <div className="text-[10px] text-slate-400 mt-1 line-clamp-2 leading-snug">
                {opt.description}
              </div>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-950/80 p-3.5 rounded-2xl border border-slate-800">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <label htmlFor="matrix-domain-select" className="text-xs font-bold text-slate-400">
              Produktområde:
            </label>
            <select
              id="matrix-domain-select"
              value={domainId}
              onChange={e => setDomainId(e.target.value)}
              className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white outline-none focus:border-purple-500 font-medium"
            >
              <option value="ALL">Alla produktområden</option>
              {productDomains.map(dom => (
                <option key={dom.id} value={dom.id}>
                  {dom.name}
                </option>
              ))}
              {domainId !== "ALL" && !productDomains.some(d => d.id === domainId) && (
                <option value={domainId}>{domainId}</option>
              )}
            </select>
          </div>

          <button
            type="button"
            onClick={() => setTranspose(prev => !prev)}
            className={`px-3 py-1.5 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
              transpose
                ? "bg-purple-950/80 border-purple-500 text-purple-200"
                : "bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-300"
            }`}
          >
            Transponera axlar ⇄
          </button>

          <label className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs font-bold text-slate-200 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={gapsFirst}
              onChange={e => setGapsFirst(e.target.checked)}
              className="accent-purple-500 rounded cursor-pointer"
            />
            <span>Luckor överst/vänster</span>
          </label>
        </div>

        {matrix && (
          <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono">
            <span className="text-slate-400">
              Rader ({rowAxisTitle}): <strong className="text-white">{matrix.rows.length}</strong>
            </span>
            <span className="text-slate-600">•</span>
            <span className="text-slate-400">
              Kolumner ({colAxisTitle}): <strong className="text-white">{matrix.cols.length}</strong>
            </span>
            <span className="text-slate-600">•</span>
            <span className="text-amber-300">
              Utan koppling:{" "}
              <strong>
                {(matrix.unlinkedRows ?? matrix.raderUtanKoppling).length} rader /{" "}
                {(matrix.unlinkedCols ?? matrix.kolumnerUtanKoppling).length} kol
              </strong>
            </span>
          </div>
        )}
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-rose-950/50 border border-rose-500/60 text-rose-200 text-xs">
          <strong>Kunde inte läsa korsmatris:</strong> {error}
        </div>
      )}

      {matrix && matrix.anomalies.length > 0 && (
        <div className="bg-slate-900/90 border border-rose-500/40 rounded-2xl overflow-hidden shadow-lg">
          <div className="px-4 py-3 bg-rose-950/40 border-b border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-sm font-extrabold text-rose-300">
                ⚠️ Identifierade Matrisavvikelser &amp; Arkitekturkonflikter ({matrix.anomalies.length})
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowAnomalies(prev => !prev)}
              className="text-[11px] font-bold text-slate-300 hover:text-white cursor-pointer"
            >
              {showAnomalies ? "Dölj kort ▲" : "Visa kort ▼"}
            </button>
          </div>

          {showAnomalies && (
            <div className="p-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {matrix.anomalies.map((anom, idx) => {
                const isCrit = anom.severity === "critical";
                return (
                  <div
                    key={`${anom.targetId}-${idx}`}
                    className={`p-3 rounded-xl border ${
                      isCrit
                        ? "bg-rose-950/35 border-rose-500/50"
                        : "bg-amber-950/30 border-amber-500/40"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider font-mono border ${
                          isCrit
                            ? "bg-rose-950 text-rose-300 border-rose-500/60"
                            : "bg-amber-950 text-amber-300 border-amber-500/60"
                        }`}
                      >
                        {isCrit ? "KRITISK KONFLIKT" : "VARNING"}
                      </span>
                      <span className="text-[10px] text-slate-500 font-mono">{anom.targetId}</span>
                    </div>
                    <div className="text-xs font-extrabold text-white">{anom.title}</div>
                    <p className="text-[11px] text-slate-300 mt-1 leading-relaxed">
                      {anom.description}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <MatrixGridTable
        matrix={matrix}
        loading={loading}
        rowAxisTitle={rowAxisTitle}
        colAxisTitle={colAxisTitle}
        cellLookup={cellLookup}
      />
    </div>
  );
}
