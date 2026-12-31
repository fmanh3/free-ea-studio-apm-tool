import { useEffect, useMemo, useState } from "react";
import { getApiUrl } from "../apiClient";
import {
  isInitiativeScopeAnchorType,
  type EnrichedInitiativeDetail,
  type GraphNodeSummary
} from "./zone4UiTypes";

interface InitiativeGovernanceCardProps {
  detail: EnrichedInitiativeDetail;
  nodes: GraphNodeSummary[];
  headers: Record<string, string>;
  onSaved: () => Promise<void>;
}

export function InitiativeGovernanceCard({
  detail,
  nodes,
  headers,
  onSaved
}: InitiativeGovernanceCardProps) {
  const [effectGoals, setEffectGoals] = useState(detail.effectGoals ?? "");
  const [scopeAnchorIds, setScopeAnchorIds] = useState<string[]>(detail.scopeAnchorIds ?? []);
  const [pendingAnchorId, setPendingAnchorId] = useState("");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (cancelled) return;
      setEffectGoals(detail.effectGoals ?? "");
      setScopeAnchorIds(detail.scopeAnchorIds ?? []);
      setPendingAnchorId("");
    });
    return () => {
      cancelled = true;
    };
  }, [detail.id, detail.effectGoals, detail.scopeAnchorIds]);

  const allowedAnchorNodes = useMemo(
    () => nodes.filter(n => isInitiativeScopeAnchorType(n.type)),
    [nodes]
  );

  const nodeById = useMemo(() => new Map(nodes.map(n => [n.id, n])), [nodes]);

  const handleAddAnchor = () => {
    if (!pendingAnchorId || scopeAnchorIds.includes(pendingAnchorId)) return;
    setScopeAnchorIds(prev => [...prev, pendingAnchorId]);
    setPendingAnchorId("");
  };

  const handleRemoveAnchor = (anchorId: string) => {
    setScopeAnchorIds(prev => prev.filter(id => id !== anchorId));
  };

  const handleSave = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch(getApiUrl(`/api/initiatives/${encodeURIComponent(detail.id)}`), {
        method: "PUT",
        headers,
        body: JSON.stringify({
          id: detail.id,
          name: detail.name,
          effectGoals,
          scopeAnchorIds
        })
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setFeedback({ ok: false, text: body.error || `Kunde inte spara styrning (HTTP ${res.status}).` });
        return;
      }
      setFeedback({ ok: true, text: "Effektmål och omfångsankare sparade." });
      await onSaved();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
        <div>
          <h3 className="text-sm font-bold text-white">Effektmål &amp; Verksamhetsomfång (Scope Anchors)</h3>
          <p className="text-[11px] text-slate-400">
            Endast affärs- och informationsankare (Förmåga, Information, Process, Produktområde). Tekniska objekt hanteras i Påverkansraderna.
          </p>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold cursor-pointer"
        >
          {saving ? "Sparar..." : "Spara styrning"}
        </button>
      </div>

      {feedback && (
        <div
          className={`p-2.5 rounded-lg border text-[11px] ${
            feedback.ok
              ? "bg-emerald-950/40 border-emerald-500/40 text-emerald-200"
              : "bg-rose-950/50 border-rose-500/50 text-rose-200"
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <label className="block text-[10px] uppercase font-bold text-slate-400" htmlFor={`effect-goals-${detail.id}`}>
            Effektmål
          </label>
          <textarea
            id={`effect-goals-${detail.id}`}
            aria-label="Effektmål"
            rows={3}
            placeholder="Beskriv förväntad affärsnytta och mätbara effektmål..."
            value={effectGoals}
            onChange={e => setEffectGoals(e.target.value)}
            className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-white outline-none focus:border-purple-500"
          />
        </div>

        <div className="space-y-2">
          <span className="block text-[10px] uppercase font-bold text-slate-400">
            Omfångsankare ({scopeAnchorIds.length})
          </span>

          {scopeAnchorIds.length === 0 ? (
            <div className="p-2.5 rounded-lg bg-slate-950 border border-dashed border-slate-700 text-[11px] text-slate-300">
              Tomt omfång (<span className="font-mono">[]</span>) innebär{" "}
              <strong>fullt omfång för initiativets påverkade tekniska objekt</strong>.
            </div>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {scopeAnchorIds.map(anchorId => {
                const node = nodeById.get(anchorId);
                return (
                  <span
                    key={anchorId}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-purple-950/60 border border-purple-500/40 text-purple-200 text-[11px]"
                  >
                    <span>{node ? `${node.name} (${node.type})` : anchorId}</span>
                    <button
                      type="button"
                      aria-label={`Ta bort omfångsankare ${anchorId}`}
                      onClick={() => handleRemoveAnchor(anchorId)}
                      className="text-purple-300 hover:text-rose-300 font-bold cursor-pointer"
                    >
                      ×
                    </button>
                  </span>
                );
              })}
            </div>
          )}

          <div className="flex items-center gap-2 pt-1">
            <select
              aria-label="Lägg till omfångsankare"
              value={pendingAnchorId}
              onChange={e => setPendingAnchorId(e.target.value)}
              className="flex-1 bg-slate-950 border border-slate-800 rounded p-2 text-white"
            >
              <option value="">-- Välj Förmåga / Information / Process / Produktområde --</option>
              {allowedAnchorNodes
                .filter(n => !scopeAnchorIds.includes(n.id))
                .map(n => (
                  <option key={n.id} value={n.id}>
                    {n.name} ({n.type})
                  </option>
                ))}
            </select>
            <button
              type="button"
              onClick={handleAddAnchor}
              className="px-3 py-2 rounded bg-slate-800 hover:bg-slate-700 text-white font-bold cursor-pointer"
            >
              + Ankare
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
