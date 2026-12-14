import React from "react";

export type LensId =
  | "standard"
  | "time"
  | "lifecycle"
  | "tempo"
  | "seal"
  | "dataclass"
  | "deviation"
  | "domain"
  | "initiative";

export interface LensBucket {
  key: string;
  label: string;
  bg: string;
  border: string;
  text: string;
  count: number;
}

export interface NodeLensStyle {
  nodeId: string;
  bucketKey: string;
  bucketLabel: string;
  bg: string;
  border: string;
  text: string;
  isDerived: boolean;
  detail?: string;
}

export interface LensEvaluationResult {
  lensId: LensId;
  lensName: string;
  scaleType: "ordered" | "categorical" | "none";
  parameterId?: string;
  optionId?: string;
  isDerivedLens: boolean;
  buckets: LensBucket[];
  nodeStyles: Record<string, NodeLensStyle>;
  availableInitiatives: Array<{
    id: string;
    name: string;
    options: Array<{ id: string; name: string }>;
  }>;
}

export const LENS_OPTIONS: Array<{ id: LensId; label: string }> = [
  { id: "standard", label: "🎨 Standard (ArchiMate)" },
  { id: "time", label: "⏱️ TIME-portföljlins" },
  { id: "lifecycle", label: "⚠️ Teknisk livscykellins (EOL • Härledd)" },
  { id: "tempo", label: "⚡ Skjuvnings- & Tempolins (τ)" },
  { id: "seal", label: "🛡️ Kvalitetssigill-lins" },
  { id: "dataclass", label: "🔐 Dataklassningslins (K-R-T • Härledd)" },
  { id: "deviation", label: "🔍 Avvikelselins (Canvas vs APM)" },
  { id: "domain", label: "🏢 Produktområdeslins (Domängränser)" },
  { id: "initiative", label: "🎯 Initiativlins (Parametriserad)" }
];

interface LensLegendPanelProps {
  evaluation: LensEvaluationResult | null;
  activeBucketKey: string | null;
  onToggleBucket: (bucketKey: string | null) => void;
  onChangeLens: (lensId: LensId, parameterId?: string, optionId?: string) => void;
  selectedNodeDetail?: NodeLensStyle;
}

export const LensLegendPanel: React.FC<LensLegendPanelProps> = ({
  evaluation,
  activeBucketKey,
  onToggleBucket,
  onChangeLens,
  selectedNodeDetail
}) => {
  if (!evaluation || evaluation.lensId === "standard") return null;

  const chosenInit = evaluation.availableInitiatives.find(i => i.id === evaluation.parameterId);

  return (
    <div className="absolute bottom-4 right-4 z-30 bg-slate-900/95 border border-slate-700/90 rounded-2xl p-3 shadow-2xl backdrop-blur w-72 select-none space-y-2.5 text-xs">
      <div className="flex items-center justify-between border-b border-slate-800 pb-2 gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-[9px] font-mono uppercase tracking-wider font-extrabold text-purple-400">
              Aktiv Lins
            </span>
            {evaluation.isDerivedLens && (
              <span
                className="px-1.5 py-0.2 rounded text-[8px] font-mono font-bold bg-purple-950 text-purple-300 border border-purple-500/40"
                title="Färgen härleds automatiskt via underliggande relationer i APM-grafen"
              >
                HÄRLEDD
              </span>
            )}
          </div>
          <div className="font-extrabold text-white text-[11px] truncate" title={evaluation.lensName}>
            {evaluation.lensName}
          </div>
        </div>
        <button
          onClick={() => {
            onToggleBucket(null);
            onChangeLens("standard");
          }}
          className="text-slate-400 hover:text-white px-1.5 py-0.5 rounded hover:bg-slate-800 text-[10px] font-bold"
          title="Återställ till standardvy"
        >
          ✕
        </button>
      </div>

      {/* Parameterized Initiative & Option Picker */}
      {evaluation.lensId === "initiative" && evaluation.availableInitiatives.length > 0 && (
        <div className="space-y-1.5 bg-slate-950/80 p-2 rounded-xl border border-slate-800">
          <label className="text-[9px] uppercase font-bold text-slate-400 block">Välj Initiativ</label>
          <select
            value={evaluation.parameterId || ""}
            onChange={e => onChangeLens("initiative", e.target.value, undefined)}
            className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-[10px] font-bold text-white outline-none focus:border-purple-500"
          >
            {evaluation.availableInitiatives.map(init => (
              <option key={init.id} value={init.id}>
                {init.name}
              </option>
            ))}
          </select>

          {chosenInit && chosenInit.options.length > 0 && (
            <>
              <label className="text-[9px] uppercase font-bold text-slate-400 block pt-1">Beslutsalternativ</label>
              <select
                value={evaluation.optionId || ""}
                onChange={e => onChangeLens("initiative", evaluation.parameterId, e.target.value || undefined)}
                className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-[10px] font-bold text-sky-300 outline-none focus:border-sky-500"
              >
                <option value="">Alla / Rekommenderat läge</option>
                {chosenInit.options.map(opt => (
                  <option key={opt.id} value={opt.id}>
                    {opt.name}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>
      )}

      {/* Clickable Buckets (Spotlight filter) */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[9px] text-slate-400 font-semibold">
          <span>Klicka på en klass för att filtrera duken:</span>
          {activeBucketKey && (
            <button
              onClick={() => onToggleBucket(null)}
              className="text-purple-400 hover:text-purple-300 underline font-bold"
            >
              Visa alla
            </button>
          )}
        </div>

        <div className="space-y-1 max-h-44 overflow-y-auto pr-0.5">
          {evaluation.buckets.map(b => {
            const isSelected = activeBucketKey === b.key;
            const isDimmed = activeBucketKey !== null && !isSelected;
            return (
              <button
                key={b.key}
                type="button"
                onClick={() => onToggleBucket(isSelected ? null : b.key)}
                className={`w-full flex items-center justify-between px-2 py-1 rounded-lg border text-left transition-all ${
                  isSelected
                    ? "bg-slate-800 border-purple-400 ring-1 ring-purple-500/40"
                    : isDimmed
                    ? "bg-slate-950/40 border-slate-800/50 opacity-45 hover:opacity-80"
                    : "bg-slate-950/70 border-slate-800 hover:border-slate-600"
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-3 h-3 rounded shrink-0 border"
                    style={{ backgroundColor: b.bg, borderColor: b.border }}
                  />
                  <span className="text-[10px] font-semibold text-slate-200 truncate">{b.label}</span>
                </span>
                <span className="text-[10px] font-mono font-bold text-slate-400 ml-2">{b.count}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Node Derived Explanation */}
      {selectedNodeDetail?.detail && (
        <div className="p-2 rounded-xl bg-slate-950 border border-purple-500/30 text-[10px] text-slate-300 leading-snug">
          <span className="text-[8px] font-mono uppercase text-purple-400 font-bold block mb-0.5">
            Härledningsdetalj (vald nod)
          </span>
          {selectedNodeDetail.detail}
        </div>
      )}
    </div>
  );
};
