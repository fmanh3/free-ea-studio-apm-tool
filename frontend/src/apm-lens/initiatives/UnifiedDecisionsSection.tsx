import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { getApiUrl } from "../apiClient";
import { DocumentLinksPanel } from "./DocumentLinksPanel";
import {
  DELIVERY_FORMS,
  type DecisionOptionObjectLink,
  type DecisionScope,
  type DeliveryForm,
  type EAObjectType,
  type EnrichedDecisionItem,
  type GraphNodeSummary
} from "./zone4UiTypes";

interface DraftOption {
  tempId: string;
  name: string;
  deliveryForm: DeliveryForm;
  isRecommended: boolean;
  objectLinks: DecisionOptionObjectLink[];
}

interface UnifiedDecisionsSectionProps {
  initiativeId?: string;
  defaultScope?: DecisionScope;
  nodes?: GraphNodeSummary[];
  onDecisionChanged?: () => void;
}

export function UnifiedDecisionsSection({
  initiativeId,
  defaultScope = "Architecture",
  nodes = [],
  onDecisionChanged
}: UnifiedDecisionsSectionProps) {
  const [items, setItems] = useState<EnrichedDecisionItem[]>([]);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [title, setTitle] = useState("");
  const [question, setQuestion] = useState("");
  const [scope, setScope] = useState<DecisionScope>(defaultScope);
  const [draftOptions, setDraftOptions] = useState<DraftOption[]>([
    { tempId: "opt-draft-1", name: "", deliveryForm: "SaaS", isRecommended: true, objectLinks: [] },
    { tempId: "opt-draft-2", name: "Avvakta (Nuläge / 0-alternativ)", deliveryForm: "Egen drift", isRecommended: false, objectLinks: [] }
  ]);
  const [pendingObjSelection, setPendingObjSelection] = useState<Record<string, string>>({});
  const [pendingRoleNote, setPendingRoleNote] = useState<Record<string, string>>({});

  const nodeById = useMemo(() => new Map(nodes.map(n => [n.id, n])), [nodes]);

  const loadDecisions = useCallback(async () => {
    const token = localStorage.getItem("labb_token") || "";
    const q = initiativeId ? `?initiativeId=${encodeURIComponent(initiativeId)}` : "";
    const res = await fetch(getApiUrl(`/api/decisions${q}`), {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (res.ok) {
      const data = (await res.json()) as { items?: EnrichedDecisionItem[] };
      setItems(Array.isArray(data.items) ? data.items : []);
    }
  }, [initiativeId]);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const token = localStorage.getItem("labb_token") || "";
        const q = initiativeId ? `?initiativeId=${encodeURIComponent(initiativeId)}` : "";
        const res = await fetch(getApiUrl(`/api/decisions${q}`), {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.ok && !cancelled) {
          const data = (await res.json()) as { items?: EnrichedDecisionItem[] };
          setItems(Array.isArray(data.items) ? data.items : []);
        }
      } catch (err) {
        console.error("[UnifiedDecisionsSection] Kunde inte hämta beslut:", err);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [initiativeId]);

  const handleAddObjectLinkToDraft = (tempId: string) => {
    const objId = pendingObjSelection[tempId];
    if (!objId) return;
    const node = nodeById.get(objId);
    if (!node) return;
    const note = (pendingRoleNote[tempId] || "").trim();
    setDraftOptions(prev =>
      prev.map(opt => {
        if (opt.tempId !== tempId) return opt;
        if (opt.objectLinks.some(l => l.objectId === objId)) return opt;
        const link: DecisionOptionObjectLink = {
          objectId: objId,
          objectType: node.type as EAObjectType,
          ...(note ? { roleNote: note } : {})
        };
        return { ...opt, objectLinks: [...opt.objectLinks, link] };
      })
    );
    setPendingObjSelection(prev => ({ ...prev, [tempId]: "" }));
    setPendingRoleNote(prev => ({ ...prev, [tempId]: "" }));
  };

  const handleCreateDecision = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!title.trim()) {
      setFeedback({ ok: false, text: "Ange en titel för beslutet." });
      return;
    }
    const validOptions = draftOptions
      .filter(o => o.name.trim().length > 0)
      .map(o => ({
        name: o.name.trim(),
        deliveryForm: o.deliveryForm,
        isRecommended: o.isRecommended,
        objectLinks: o.objectLinks
      }));
    if (validOptions.length === 0) {
      setFeedback({ ok: false, text: "Ange minst ett beslutsalternativ." });
      return;
    }

    const token = localStorage.getItem("labb_token") || "";
    const res = await fetch(getApiUrl("/api/decisions"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({
        title: title.trim(),
        question: question.trim() || title.trim(),
        decisionScope: scope,
        ...(initiativeId ? { initiativeIds: [initiativeId] } : {}),
        options: validOptions
      })
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setFeedback({ ok: false, text: body.error || `Kunde inte skapa beslut (HTTP ${res.status}).` });
      return;
    }
    setTitle("");
    setQuestion("");
    setDraftOptions([
      { tempId: "opt-draft-1", name: "", deliveryForm: "SaaS", isRecommended: true, objectLinks: [] },
      { tempId: "opt-draft-2", name: "Avvakta (Nuläge / 0-alternativ)", deliveryForm: "Egen drift", isRecommended: false, objectLinks: [] }
    ]);
    setFeedback({ ok: true, text: "Nytt enhetligt beslut skapat." });
    await loadDecisions();
    onDecisionChanged?.();
  };

  const handleDecideOrReopen = async (decisionId: string, payload: { optionId?: string; reopen?: boolean; status?: "Utredning" }) => {
    setFeedback(null);
    const token = localStorage.getItem("labb_token") || "";
    const res = await fetch(getApiUrl(`/api/decisions/${encodeURIComponent(decisionId)}/decide`), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify(payload)
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setFeedback({ ok: false, text: body.error || `Beslutsåtgärd misslyckades (HTTP ${res.status}).` });
      return;
    }
    setFeedback({
      ok: true,
      text: payload.reopen
        ? "Beslut återöppnat till Utredning (villkorad påverkan återställd till Villkorad)."
        : "Beslut fattat och vägval fastställt."
    });
    await loadDecisions();
    onDecisionChanged?.();
  };

  return (
    <div className="space-y-5 text-xs">
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
          <div>
            <h3 className="text-sm font-bold text-white">
              Enhetlig Beslutsarbetsyta ({items.length} beslut)
            </h3>
            <p className="text-[11px] text-slate-400">
              Skiljer tydligt på rådgivande Rekommenderad och formellt Beslutat vägval. Varje alternativ stöder 0..N polymorfa grafobjekt.
            </p>
          </div>
        </div>

        {feedback && (
          <div
            className={`p-3 rounded-lg border text-[11px] ${
              feedback.ok
                ? "bg-emerald-950/40 border-emerald-500/40 text-emerald-200"
                : "bg-rose-950/50 border-rose-500/50 text-rose-200"
            }`}
          >
            {feedback.text}
          </div>
        )}

        <div className="space-y-4">
          {items.map(item => {
            const dec = item.decision;
            return (
              <div
                key={dec.id}
                className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-purple-950 text-purple-300 border border-purple-500/40 font-mono text-[10px] font-bold">
                        {dec.decisionScope}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          dec.status === "Beslutat"
                            ? "bg-emerald-950 text-emerald-300 border-emerald-500/50"
                            : "bg-amber-950 text-amber-300 border-amber-500/50"
                        }`}
                      >
                        {dec.status}
                      </span>
                    </div>
                    <h4 className="text-sm font-extrabold text-white mt-1">{dec.title}</h4>
                    <p className="text-[11px] text-slate-400">{dec.question}</p>
                  </div>

                  {dec.status !== "Utredning" && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleDecideOrReopen(dec.id, { reopen: true, status: "Utredning" })
                      }
                      className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold cursor-pointer"
                    >
                      ↺ Återöppna till Utredning
                    </button>
                  )}
                </div>

                {item.concentrationWarnings.length > 0 && (
                  <div className="p-2.5 rounded-lg bg-rose-950/40 border border-rose-500/50 text-rose-200 space-y-1">
                    {item.concentrationWarnings.map((w, idx) => (
                      <div key={idx}>
                        ⚠ <strong>[{w.kind}]</strong> {w.sharedEntityName}: {w.warningText}
                      </div>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {dec.options.map(opt => {
                    const isDecided = dec.status === "Beslutat" && dec.decidedOptionId === opt.id;
                    const links = opt.objectLinks || [];
                    return (
                      <div
                        key={opt.id}
                        className={`p-3 rounded-lg border space-y-2 ${
                          isDecided
                            ? "bg-emerald-950/25 border-emerald-500/60"
                            : "bg-slate-900/90 border-slate-800"
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-white">{opt.name}</span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {opt.isRecommended && (
                              <span className="px-1.5 py-0.5 rounded bg-purple-950 text-purple-300 border border-purple-500/40 text-[10px] font-bold">
                                ★ Rekommenderad (Rådgivande)
                              </span>
                            )}
                            {isDecided && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-extrabold">
                                ✓ BESLUTAT VÄGVAL
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="space-y-1">
                          <span className="text-[10px] uppercase font-bold text-slate-400">
                            Länkade objekt ({links.length}):
                          </span>
                          {links.length === 0 ? (
                            <span className="ml-1.5 text-[10px] text-slate-500 italic">0 objektpekare (0-alternativ)</span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {links.map(l => {
                                const obj = nodeById.get(l.objectId);
                                return (
                                  <span
                                    key={`${l.objectId}-${l.roleNote || ""}`}
                                    className="px-2 py-0.5 rounded bg-slate-950 border border-slate-700 text-slate-200 text-[10px] font-mono"
                                  >
                                    {obj ? obj.name : l.objectId} ({l.objectType}
                                    {l.roleNote ? ` · ${l.roleNote}` : ""})
                                  </span>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        {dec.status !== "Beslutat" && (
                          <button
                            type="button"
                            aria-label={`Besluta alternativ ${opt.name}`}
                            onClick={() => void handleDecideOrReopen(dec.id, { optionId: opt.id })}
                            className="w-full py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                          >
                            Besluta detta alternativ
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                <DocumentLinksPanel
                  decisionId={dec.id}
                  title={`Dokumentlänkar för ${dec.title}`}
                />
              </div>
            );
          })}
        </div>

        <form onSubmit={e => void handleCreateDecision(e)} className="pt-4 border-t border-slate-800 space-y-3">
          <h4 className="font-bold text-slate-200">+ Skapa nytt beslut med 0..N objektpekare per alternativ</h4>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <input
              type="text"
              aria-label="Nytt beslut titel"
              placeholder="Beslutstitel..."
              value={title}
              onChange={e => setTitle(e.target.value)}
              className="bg-slate-950 border border-slate-800 rounded p-2 text-white"
            />
            <input
              type="text"
              aria-label="Beslutsfråga"
              placeholder="Beslutsfråga..."
              value={question}
              onChange={e => setQuestion(e.target.value)}
              className="bg-slate-950 border border-slate-800 rounded p-2 text-white"
            />
            <select
              aria-label="Beslutsomfång"
              value={scope}
              onChange={e => setScope(e.target.value as DecisionScope)}
              className="bg-slate-950 border border-slate-800 rounded p-2 text-white"
            >
              <option value="Architecture">Architecture</option>
              <option value="Scenario">Scenario</option>
              <option value="Initiative">Initiative</option>
            </select>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {draftOptions.map((opt, idx) => (
              <div key={opt.tempId} className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <input
                    type="text"
                    aria-label={`Alternativ ${idx + 1} namn`}
                    placeholder={`Alternativ ${idx + 1} namn...`}
                    value={opt.name}
                    onChange={e =>
                      setDraftOptions(prev =>
                        prev.map(o => (o.tempId === opt.tempId ? { ...o, name: e.target.value } : o))
                      )
                    }
                    className="flex-1 bg-slate-900 border border-slate-700 rounded p-1.5 text-white font-bold"
                  />
                  <select
                    aria-label={`Leveransform för Alternativ ${idx + 1}`}
                    value={opt.deliveryForm}
                    onChange={e =>
                      setDraftOptions(prev =>
                        prev.map(o =>
                          o.tempId === opt.tempId ? { ...o, deliveryForm: e.target.value as DeliveryForm } : o
                        )
                      )
                    }
                    className="bg-slate-900 border border-slate-700 rounded p-1.5 text-slate-200"
                  >
                    {DELIVERY_FORMS.map(df => (
                      <option key={df} value={df}>
                        {df}
                      </option>
                    ))}
                  </select>
                </div>

                <label className="inline-flex items-center gap-1.5 text-[11px] text-purple-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={opt.isRecommended}
                    onChange={e =>
                      setDraftOptions(prev =>
                        prev.map(o => (o.tempId === opt.tempId ? { ...o, isRecommended: e.target.checked } : o))
                      )
                    }
                    className="accent-purple-500"
                  />
                  <span>Markera som rådgivande Rekommenderad</span>
                </label>

                <div className="flex flex-wrap gap-1">
                  {opt.objectLinks.map(l => (
                    <span
                      key={l.objectId}
                      className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-[10px] text-sky-300 font-mono"
                    >
                      {nodeById.get(l.objectId)?.name || l.objectId} ({l.objectType})
                    </span>
                  ))}
                </div>

                <div className="flex items-center gap-1.5">
                  <select
                    aria-label={`Lägg till objektlänk för Alternativ ${idx + 1}`}
                    value={pendingObjSelection[opt.tempId] || ""}
                    onChange={e =>
                      setPendingObjSelection(prev => ({ ...prev, [opt.tempId]: e.target.value }))
                    }
                    className="flex-1 bg-slate-900 border border-slate-700 rounded p-1.5 text-white text-[11px]"
                  >
                    <option value="">-- Välj grafobjekt ({opt.objectLinks.length} valda) --</option>
                    {nodes.map(n => (
                      <option key={n.id} value={n.id}>
                        {n.name} ({n.type})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    aria-label={`Lägg till objektlänk för Alternativ ${idx + 1}`}
                    onClick={() => handleAddObjectLinkToDraft(opt.tempId)}
                    className="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-white font-bold text-[11px] cursor-pointer"
                  >
                    + Länka
                  </button>
                </div>
              </div>
            ))}
          </div>

          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-bold cursor-pointer"
          >
            + Skapa beslut
          </button>
        </form>
      </div>
    </div>
  );
}
