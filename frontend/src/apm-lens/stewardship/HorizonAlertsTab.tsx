import type { HorizonReport } from "./stewardshipTypes";

export interface HorizonAlertsTabProps {
  horizonReport: HorizonReport | null;
  scanningHorizon: boolean;
  customSigTitle: string;
  onCustomSigTitleChange: (value: string) => void;
  customSigKeyword: string;
  onCustomSigKeywordChange: (value: string) => void;
  customSigCategory: string;
  onCustomSigCategoryChange: (value: string) => void;
  customSigSeverity: string;
  onCustomSigSeverityChange: (value: string) => void;
  onRunHorizonScan: (withCustom?: boolean) => void;
  onAcknowledgeAlert: (alertId: string) => void;
}

/** Flik C: AI-Horizon Scanning & Ecosystem Intelligence Alerts (#70). */
export function HorizonAlertsTab({
  horizonReport,
  scanningHorizon,
  customSigTitle,
  onCustomSigTitleChange,
  customSigKeyword,
  onCustomSigKeywordChange,
  customSigCategory,
  onCustomSigCategoryChange,
  customSigSeverity,
  onCustomSigSeverityChange,
  onRunHorizonScan,
  onAcknowledgeAlert
}: HorizonAlertsTabProps) {
  return (
    <div className="space-y-6">
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
            <span>📡</span>
            <span>Proaktiv Omvärldsbevakning (M&A, Licensskiften, Konkursrisk, EOL & CERT-SE/CISA KEV)</span>
          </h3>
          <p className="text-xs text-slate-400 mt-1">
            Korrelerar externa ekosystemhändelser mot portföljens Leverantörer, Produkter och Komponentversioner, beräknar exponerade Förmågor i SEK/h, bryter Kvalitetssigill vid kritisk risk och köar granskningsbara påverkansförslag.
          </p>
        </div>
        <button
          type="button"
          disabled={scanningHorizon}
          onClick={() => onRunHorizonScan(false)}
          className="px-4 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white font-extrabold text-xs shrink-0 cursor-pointer shadow"
        >
          {scanningHorizon ? "Scannar ekosystem..." : "⚡ Kör AI-Horizon Scan & Uppdatera Sigill/Förslag"}
        </button>
      </div>

      {/* Lägg in egen omvärldssignal */}
      <div className="bg-slate-900/70 border border-slate-800 rounded-2xl p-4 grid grid-cols-1 md:grid-cols-5 gap-3 items-end text-xs">
        <div className="md:col-span-2">
          <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">Ny omvärldssignal / bulletin</label>
          <input
            type="text"
            value={customSigTitle}
            onChange={e => onCustomSigTitleChange(e.target.value)}
            placeholder="t.ex. Ny licensmodell för Confluent / Kafka..."
            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-white outline-none focus:border-purple-500"
          />
        </div>
        <div>
          <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">Nyckelord i grafen</label>
          <input
            type="text"
            value={customSigKeyword}
            onChange={e => onCustomSigKeywordChange(e.target.value)}
            placeholder="kafka, sap, postgres"
            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-white outline-none focus:border-purple-500 font-mono"
          />
        </div>
        <div>
          <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">Kategori / Allvar</label>
          <div className="flex gap-1.5">
            <select
              value={customSigCategory}
              onChange={e => onCustomSigCategoryChange(e.target.value)}
              className="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-white text-[11px]"
            >
              <option value="Licens- & Prisskifte">Licensskifte</option>
              <option value="M&A / Förvärv">M&A / Förvärv</option>
              <option value="Konkurs / Finansiell obeståndsrisk">Konkursrisk</option>
              <option value="EOL / Roadmap-avbrott">EOL / Roadmap</option>
              <option value="Säkerhetsbulletin (CERT-SE / CISA KEV)">CERT-SE / CVE</option>
            </select>
            <select
              value={customSigSeverity}
              onChange={e => onCustomSigSeverityChange(e.target.value)}
              className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-white text-[11px]"
            >
              <option value="Critical">Critical</option>
              <option value="High">High</option>
              <option value="Medium">Medium</option>
            </select>
          </div>
        </div>
        <button
          type="button"
          disabled={!customSigTitle.trim() || scanningHorizon}
          onClick={() => onRunHorizonScan(true)}
          className="py-1.5 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-extrabold text-xs cursor-pointer"
        >
          + Testa & Korrelera
        </button>
      </div>

      {/* Ecosystem Intelligence Alerts */}
      <div className="space-y-3">
        {(horizonReport?.alerts || []).map(al => (
          <div
            key={al.id}
            className={`p-4 rounded-2xl border transition-all space-y-2.5 ${
              al.status === "acknowledged"
                ? "bg-slate-950/50 border-slate-800 opacity-70"
                : al.severity === "Critical"
                ? "bg-rose-950/25 border-rose-500/50"
                : al.severity === "High"
                ? "bg-amber-950/25 border-amber-500/50"
                : "bg-slate-900/90 border-slate-700"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-mono font-extrabold border ${
                    al.severity === "Critical"
                      ? "bg-rose-950 text-rose-300 border-rose-500/60"
                      : al.severity === "High"
                      ? "bg-amber-950 text-amber-300 border-amber-500/60"
                      : "bg-sky-950 text-sky-300 border-sky-500/60"
                  }`}
                >
                  {al.severity}
                </span>
                <span className="px-2 py-0.5 rounded bg-slate-800 text-purple-300 text-[10px] font-mono">
                  {al.category}
                </span>
                <span className="text-[10px] text-slate-400 font-mono">
                  {al.publishedAt} • {al.sourceName}
                </span>
              </div>

              {al.status === "open" ? (
                <button
                  type="button"
                  onClick={() => onAcknowledgeAlert(al.id)}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-bold cursor-pointer"
                >
                  ✓ Kvittera varning
                </button>
              ) : (
                <span className="text-[10px] text-emerald-400 font-mono">
                  ✓ Kvitterad av {al.acknowledgedBy}
                </span>
              )}
            </div>

            <div className="font-extrabold text-white text-sm">{al.title}</div>
            <p className="text-xs text-slate-300 leading-relaxed">{al.summary}</p>

            <div className="flex flex-wrap items-center gap-2 pt-1 text-[10px]">
              <span className="text-slate-400 font-bold">Träff i graf:</span>
              {(al.matchedTargets || []).map(t => (
                <span key={t.id} className="px-2 py-0.5 rounded bg-slate-950 border border-slate-700 text-slate-200 font-mono">
                  {t.name} ({t.type})
                </span>
              ))}

              {(al.affectedApplications || []).length > 0 && (
                <>
                  <span className="text-slate-400 font-bold ml-2">Påverkade appar:</span>
                  {(al.affectedApplications || []).map(app => (
                    <span key={app.id} className="px-2 py-0.5 rounded bg-sky-950/60 border border-sky-500/40 text-sky-200 font-mono">
                      {app.name}
                    </span>
                  ))}
                </>
              )}

              {al.totalDowntimeExposureSekPerHour > 0 && (
                <span className="ml-auto px-2.5 py-0.5 rounded bg-rose-950/80 border border-rose-500/50 text-rose-200 font-mono font-bold">
                  Exponerade förmågor: {al.totalDowntimeExposureSekPerHour.toLocaleString("sv-SE")} SEK/h
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
