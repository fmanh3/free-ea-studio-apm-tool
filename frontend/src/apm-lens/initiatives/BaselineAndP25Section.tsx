export type BaselineDeliveryForm = "SaaS" | "Egen drift" | "On-prem";

export interface BaselineDetailInfo {
  frozenBaselines?: Array<{
    baselineVersion: number | string;
    deliveryForm: string;
    sha256Hash: string;
  }>;
  p25Review?: {
    status?: string;
    reviewerName?: string;
  };
  roles?: Array<{
    id: string;
    personName: string;
    role: string;
  }>;
  conflictWarnings?: string[];
}

export interface BaselinePreviewData {
  items?: Array<{
    reqId: string;
    sourceType: string;
    rationaleOrOrigin: string;
    title: string;
    requirementText: string;
  }>;
}

export interface InitiativePersonOption {
  id: string;
  name: string;
  roleTitle?: string;
}

interface BaselineAndP25SectionProps {
  detail: BaselineDetailInfo;
  baselineDelivery: BaselineDeliveryForm;
  onBaselineDeliveryChange: (delivery: BaselineDeliveryForm) => void;
  onFreezeBaseline: () => void;
  baselinePreview: BaselinePreviewData | null;
  p25ReviewerId: string;
  onP25ReviewerChange: (reviewerId: string) => void;
  peopleNodes: InitiativePersonOption[];
  p25Comment: string;
  onP25CommentChange: (comment: string) => void;
  onSubmitP25: (decision: "Godkänd" | "Återremitterad") => void;
  p25ResultMsg: { ok: boolean; text: string } | null;
}

export function BaselineAndP25Section({
  detail,
  baselineDelivery,
  onBaselineDeliveryChange,
  onFreezeBaseline,
  baselinePreview,
  p25ReviewerId,
  onP25ReviewerChange,
  peopleNodes,
  p25Comment,
  onP25CommentChange,
  onSubmitP25,
  p25ResultMsg
}: BaselineAndP25SectionProps) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap justify-between items-center gap-3 border-b border-slate-800 pb-3">
          <div>
            <h3 className="text-sm font-bold text-white">
              Sammansatt Kravbild ur Tre Källor (Härledd + Bibliotek + Manuell)
            </h3>
            <p className="text-[11px] text-slate-400">
              Motsvarigheter växlas automatiskt vid byte mellan SaaS och Egen drift (t.ex. SEC-001-DRIFT &harr; SEC-001).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={baselineDelivery}
              onChange={e => onBaselineDeliveryChange(e.target.value as BaselineDeliveryForm)}
              className="bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-xs font-bold text-white"
            >
              <option value="Egen drift">Egen drift</option>
              <option value="SaaS">SaaS</option>
              <option value="On-prem">On-prem</option>
            </select>
            <button
              onClick={onFreezeBaseline}
              className="bg-purple-600 hover:bg-purple-500 text-white text-xs font-extrabold px-3 py-1.5 rounded-lg"
            >
              ❄ Frys Kravbildsbaslinje
            </button>
          </div>
        </div>

        {detail.frozenBaselines && detail.frozenBaselines.length > 0 && (
          <div className="bg-emerald-950/30 border border-emerald-500/40 rounded-lg p-3 text-xs text-emerald-200 font-mono">
            Frysta baslinjer:{" "}
            {detail.frozenBaselines
              .map(b => `v${b.baselineVersion} (${b.deliveryForm}, SHA-256: ${b.sha256Hash})`)
              .join(" | ")}
          </div>
        )}

        <div className="space-y-2 max-h-[360px] overflow-y-auto">
          {(baselinePreview?.items || []).map(item => (
            <div
              key={item.reqId}
              className="bg-slate-950 p-3 rounded-lg border border-slate-800 space-y-1"
            >
              <div className="flex justify-between items-center text-[10px] font-mono">
                <span
                  className={`px-2 py-0.5 rounded font-bold ${
                    item.sourceType === "Härledd"
                      ? "bg-sky-950 text-sky-300"
                      : item.sourceType === "Bibliotek"
                        ? "bg-purple-950 text-purple-300"
                        : "bg-amber-950 text-amber-300"
                  }`}
                >
                  [{item.sourceType}] {item.reqId}
                </span>
                <span className="text-slate-500">{item.rationaleOrOrigin}</span>
              </div>
              <div className="text-xs font-bold text-white">{item.title}</div>
              <div className="text-[11px] text-slate-400">{item.requirementText}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Independent P25 Review & Conflict-of-Interest Guard */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
        <div className="border-b border-slate-800 pb-2">
          <h3 className="text-sm font-bold text-white">Roller, Jävsdeklaration &amp; P25-prövning</h3>
          <span className="text-[10px] text-slate-400 font-mono">
            Status: {detail.p25Review?.status || "Ej prövad"}
            {detail.p25Review?.reviewerName ? ` (${detail.p25Review.reviewerName})` : ""}
          </span>
        </div>

        <div className="space-y-1.5 text-xs">
          <div className="text-[10px] uppercase font-bold text-slate-500">
            Registrerade initiativroller:
          </div>
          {(detail.roles || []).map(r => (
            <div
              key={r.id}
              className="bg-slate-950 p-2 rounded border border-slate-800 flex justify-between"
            >
              <span className="text-white font-semibold">{r.personName}</span>
              <span className="text-purple-300 font-mono text-[10px]">{r.role}</span>
            </div>
          ))}
        </div>

        {detail.conflictWarnings && detail.conflictWarnings.length > 0 && (
          <div className="bg-rose-950/40 border border-rose-500/40 p-3 rounded-lg text-xs text-rose-200">
            {detail.conflictWarnings.map((w, idx) => (
              <div key={idx}>⚠ {w}</div>
            ))}
          </div>
        )}

        <div className="pt-2 border-t border-slate-800 space-y-3 text-xs">
          <label className="block text-[10px] uppercase font-bold text-slate-400">
            Utför Oberoende P25-prövning (testa jävsspärr 409):
          </label>
          <select
            value={p25ReviewerId}
            onChange={e => onP25ReviewerChange(e.target.value)}
            className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
          >
            {peopleNodes.map(p => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.roleTitle || p.id})
              </option>
            ))}
          </select>
          <input
            type="text"
            placeholder="Granskningskommentar..."
            value={p25Comment}
            onChange={e => onP25CommentChange(e.target.value)}
            className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
          />
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => onSubmitP25("Godkänd")}
              className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-2 rounded"
            >
              ✓ Godkänn (P25)
            </button>
            <button
              onClick={() => onSubmitP25("Återremitterad")}
              className="bg-amber-600 hover:bg-amber-500 text-white font-bold py-2 rounded"
            >
              ↺ Återremittera
            </button>
          </div>
          {p25ResultMsg && (
            <div
              className={`p-3 rounded-lg border text-xs font-medium ${
                p25ResultMsg.ok
                  ? "bg-emerald-950/40 border-emerald-500/40 text-emerald-200"
                  : "bg-rose-950/50 border-rose-500/50 text-rose-200"
              }`}
            >
              {p25ResultMsg.text}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
