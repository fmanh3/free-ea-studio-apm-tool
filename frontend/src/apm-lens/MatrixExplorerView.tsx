import { useState, useEffect, useMemo, useCallback } from "react";
import { getApiUrl } from "./apiClient";

export type MatrixPresetId =
  | "app_x_capability"
  | "app_x_information"
  | "app_x_component"
  | "team_x_app"
  | "app_x_vendor";

export type MatrixBadgeTone = "emerald" | "sky" | "amber" | "rose" | "purple" | "slate";

export interface MatrixCell {
  rowId: string;
  colId: string;
  value: string;
  badgeTone: MatrixBadgeTone;
  detail?: string;
  isInherited?: boolean;
  isConflict?: boolean;
}

export interface MatrixAxisItem {
  id: string;
  name: string;
  type: string;
  subtitle?: string;
  hasGap: boolean;
  anomalyWarning?: string;
}

export interface MatrixAnomaly {
  severity: "critical" | "warning";
  title: string;
  description: string;
  targetId: string;
}

export interface CrossMatrixResult {
  preset: MatrixPresetId | "custom";
  title: string;
  rowType: string;
  colType: string;
  transposed: boolean;
  gapsFirst: boolean;
  rows: MatrixAxisItem[];
  cols: MatrixAxisItem[];
  cells: MatrixCell[];
  unlinkedRows?: MatrixAxisItem[];
  unlinkedCols?: MatrixAxisItem[];
  raderUtanKoppling: MatrixAxisItem[];
  kolumnerUtanKoppling: MatrixAxisItem[];
  anomalies: MatrixAnomaly[];
}

const PRESET_OPTIONS: Array<{
  id: MatrixPresetId;
  shortLabel: string;
  description: string;
}> = [
  {
    id: "app_x_capability",
    shortLabel: "Applikation × Förmåga",
    description: "Direkt & uppåthärledd realisering (L3 → L2 → L1) samt förmågeluckor"
  },
  {
    id: "app_x_information",
    shortLabel: "Applikation × Information",
    description: "S/L/Ä-åtkomst (Skapar/Läser/Ändrar) & automatisk Master/SoR-konfliktdetektering"
  },
  {
    id: "app_x_component",
    shortLabel: "Applikation × Komponent",
    description: "EOL-värmekarta, styrande komponentversioner & TIME-avvikelser"
  },
  {
    id: "team_x_app",
    shortLabel: "Team × Applikation",
    description: "Multi-team ansvarsroller (Ägare, Utv, Drift, Säk, Integ, Support)"
  },
  {
    id: "app_x_vendor",
    shortLabel: "Applikation × Leverantör",
    description: "Produktlicenser, motparter & externa integrationsflöden"
  }
];

const VALID_PRESETS = new Set<string>(PRESET_OPTIONS.map(p => p.id));

const TYPE_LABELS_SV: Record<string, string> = {
  Applikation: "Applikation",
  Formaga: "Förmåga",
  Information: "Information",
  Komponent: "Komponent",
  Team: "Team",
  Leverantor: "Leverantör / Motpart",
  Produktomrade: "Produktområde"
};

function readInitialQueryState(): {
  preset: MatrixPresetId;
  transpose: boolean;
  gapsFirst: boolean;
  domainId: string;
} {
  if (typeof window === "undefined") {
    return {
      preset: "app_x_capability",
      transpose: false,
      gapsFirst: true,
      domainId: "ALL"
    };
  }
  const params = new URLSearchParams(window.location.search);
  const rawPreset = params.get("matrixPreset") || "";
  const preset: MatrixPresetId = VALID_PRESETS.has(rawPreset)
    ? (rawPreset as MatrixPresetId)
    : "app_x_capability";
  const transpose = params.get("matrixTranspose") === "true";
  const rawGaps = params.get("matrixGapsFirst");
  const gapsFirst = rawGaps !== null ? rawGaps !== "false" : true;
  const domainId = params.get("matrixDomain") || "ALL";

  return { preset, transpose, gapsFirst, domainId };
}

function getBadgeClasses(tone: MatrixBadgeTone, isConflict?: boolean, isInherited?: boolean): string {
  if (isConflict || tone === "rose") {
    return "bg-rose-950/90 text-rose-200 border-rose-500/70";
  }
  if (tone === "purple") {
    return "bg-purple-950/90 text-purple-200 border-purple-500/70";
  }
  if (tone === "emerald") {
    return "bg-emerald-950/80 text-emerald-300 border-emerald-500/60";
  }
  if (tone === "amber") {
    return "bg-amber-950/80 text-amber-300 border-amber-500/60";
  }
  if (tone === "sky") {
    return isInherited
      ? "bg-sky-950/60 text-sky-300 border-sky-500/40 border-dashed"
      : "bg-sky-950/80 text-sky-300 border-sky-500/60";
  }
  return "bg-slate-900 text-slate-300 border-slate-700";
}

export function MatrixExplorerView({
  nodes = [],
  onRefreshGraph
}: {
  nodes?: any[];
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

  // Synka matrisens tillstånd till URL query-parametrar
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
    } catch (err: any) {
      console.error("Fel vid hämtning av korsmatris:", err);
      setError(err?.message || "Kunde inte ladda korsmatrisen.");
    } finally {
      setLoading(false);
    }
  }, [preset, transpose, gapsFirst, domainId]);

  useEffect(() => {
    fetchMatrix();
  }, [fetchMatrix]);

  // Snabb uppslagskarta (rowId::colId -> MatrixCell[])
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

    const XLSX = await import("xlsx");
    const wb = XLSX.utils.book_new();
    const rowLabelHeader = TYPE_LABELS_SV[matrix.rowType] || matrix.rowType;

    // Blad 1: Själva korsmatrisen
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

    const wsMatrix = XLSX.utils.json_to_sheet(matrixRows);
    XLSX.utils.book_append_sheet(wb, wsMatrix, "Korsmatris");

    // Blad 2: Avvikelser & Luckanalys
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

    if (gapAndAnomalyRows.length > 0) {
      const wsGaps = XLSX.utils.json_to_sheet(gapAndAnomalyRows);
      XLSX.utils.book_append_sheet(wb, wsGaps, "Avvikelser & Luckor");
    }

    const domainSuffix = domainId !== "ALL" ? `_${domainId}` : "";
    XLSX.writeFile(wb, `ea_matris_${preset}${domainSuffix}.ods`, { bookType: "ods" });
  };

  const activePresetMeta = PRESET_OPTIONS.find(p => p.id === preset) || PRESET_OPTIONS[0];
  const rowAxisTitle = matrix ? TYPE_LABELS_SV[matrix.rowType] || matrix.rowType : "Rad";
  const colAxisTitle = matrix ? TYPE_LABELS_SV[matrix.colType] || matrix.colType : "Kolumn";

  return (
    <div className="space-y-6 animate-fadeIn font-sans">
      {/* Sidhuvud & Delnings-/Exportknappar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-purple-400 font-mono">
            EA Cross-Matrix & Gap Explorer (Issue #90)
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

      {/* Preset-flikar (Alla 5 förval) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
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

      {/* Styrpanel: Produktområde, Transponering & Lucksortering */}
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
                {(matrix.unlinkedRows ?? matrix.raderUtanKoppling).length} rader / {(matrix.unlinkedCols ?? matrix.kolumnerUtanKoppling).length} kol
              </strong>
            </span>
          </div>
        )}
      </div>

      {/* Felmeddelande */}
      {error && (
        <div className="p-4 rounded-2xl bg-rose-950/50 border border-rose-500/60 text-rose-200 text-xs">
          <strong>Kunde inte läsa korsmatris:</strong> {error}
        </div>
      )}

      {/* Varningskort för Anomalier (Masterkonflikt S/L/Ä, Förmågeluckor, TIME att se över) */}
      {matrix && matrix.anomalies.length > 0 && (
        <div className="bg-slate-900/90 border border-rose-500/40 rounded-2xl overflow-hidden shadow-lg">
          <div className="px-4 py-3 bg-rose-950/40 border-b border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-sm font-extrabold text-rose-300">
                ⚠️ Identifierade Matrisavvikelser & Arkitekturkonflikter ({matrix.anomalies.length})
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

      {/* Korsmatris-tabell */}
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

      {/* Sammanfattningskort för Rader & Kolumner utan koppling */}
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
    </div>
  );
}
