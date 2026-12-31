import React, { useState, useEffect, useMemo } from "react";
import { resolveCanvasNodeApmObjectId, type InitiativeStepRecord } from "@shared";
import type { Edge, Node } from "reactflow";

interface InitiativeOptionSummary {
  id: string;
  name: string;
  deliveryForm?: string;
}

interface InitiativeSummary {
  id: string;
  name: string;
  level?: string;
  options?: InitiativeOptionSummary[];
  steps?: InitiativeStepRecord[];
}

interface CrossInitiativeAlsoInEntry {
  initiativeId: string;
  initiativeName: string;
  changeType: string;
}

interface ProposeImpactsModalProps {
  pageName: string;
  activePageId?: string;
  nodes: Node[];
  edges: Edge[];
  getApiUrl: (path: string) => string;
  onClose: () => void;
}

interface CandidateImpact {
  nodeId: string;
  objectId: string;
  objectName: string;
  objectType: string;
  changeType: "Införs" | "Förändras" | "Avvecklas";
  replacesObjectId?: string;
  replacesLabel?: string;
  rationale: string;
  included: boolean;
}

export const ProposeImpactsModal: React.FC<ProposeImpactsModalProps> = ({
  pageName,
  activePageId,
  nodes,
  edges,
  getApiUrl,
  onClose
}) => {
  const [initiatives, setInitiatives] = useState<InitiativeSummary[]>([]);
  const [selectedInitiativeId, setSelectedInitiativeId] = useState<string>("");
  const [selectedOptionId, setSelectedOptionId] = useState<string>("");
  const [selectedStepId, setSelectedStepId] = useState<string>("");
  const [dryRunWarnings, setDryRunWarnings] = useState<Record<string, CrossInitiativeAlsoInEntry[]>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submittedSummary, setSubmittedSummary] = useState<string | null>(null);
  const [impactError, setImpactError] = useState<string | null>(null);

  const initialCandidates = useMemo<CandidateImpact[]>(() => {
    const nodeById = new Map(nodes.map(n => [n.id, n]));
    const replacesMap = new Map<string, { targetId: string; targetLabel: string; rationale?: string }>();

    for (const e of edges) {
      if (e.data?.relationType === "replaces") {
        const tgt = nodeById.get(e.target);
        if (tgt) {
          replacesMap.set(e.source, {
            targetId: resolveCanvasNodeApmObjectId(tgt) || tgt.id,
            targetLabel: tgt.data?.label || tgt.id,
            rationale: e.data?.rationale || e.data?.label
          });
        }
      }
    }

    const list: CandidateImpact[] = [];
    for (const n of nodes) {
      const status = n.data?.changeStatus as string | undefined;
      const rep = replacesMap.get(n.id);
      if ((status && ["Införs", "Förändras", "Avvecklas"].includes(status)) || rep) {
        const effectiveChange: "Införs" | "Förändras" | "Avvecklas" =
          status === "Införs" || status === "Förändras" || status === "Avvecklas"
            ? status
            : "Avvecklas";
        list.push({
          nodeId: n.id,
          objectId: resolveCanvasNodeApmObjectId(n) || n.id,
          objectName: n.data?.label || n.id,
          objectType: n.type === "capabilityNode" ? "Formaga" : n.type === "appServiceNode" ? "Service" : n.type === "componentNode" ? "Komponent" : "Applikation",
          changeType: effectiveChange,
          replacesObjectId: rep?.targetId,
          replacesLabel: rep?.targetLabel,
          rationale:
            rep?.rationale ||
            `Härledd från EA Studio-flik '${pageName}' (${effectiveChange}${rep ? `, ersätts av ${rep.targetLabel}` : ""})`,
          included: true
        });
      }
    }
    return list;
  }, [nodes, edges, pageName]);

  const [candidates, setCandidates] = useState<CandidateImpact[]>(initialCandidates);

  useEffect(() => {
    let cancelled = false;
    const loadInits = async () => {
      try {
        const token = localStorage.getItem("labb_token") || "";
        const res = await fetch(getApiUrl("/api/initiatives"), {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.ok && !cancelled) {
          const list = await res.json();
          const arr: InitiativeSummary[] = Array.isArray(list) ? list : list.initiatives || [];
          setInitiatives(arr);
          const matchedInit = activePageId
            ? arr.find(i => (i.steps || []).some(s => s.eaBoardPageId === activePageId))
            : undefined;
          if (matchedInit) {
            setSelectedInitiativeId(matchedInit.id);
            const matchedStep = (matchedInit.steps || []).find(s => s.eaBoardPageId === activePageId);
            if (matchedStep) setSelectedStepId(matchedStep.id);
          } else if (arr.length > 0) {
            setSelectedInitiativeId(arr[0].id);
          }
        }
      } catch (err) {
        console.error("Kunde inte hämta initiativ:", err);
      }
    };
    void loadInits();
    return () => {
      cancelled = true;
    };
  }, [getApiUrl, activePageId]);

  // Run dry-run collision check ("Även i") whenever initiative or candidates change
  useEffect(() => {
    if (!selectedInitiativeId || candidates.length === 0) return;
    const runDry = async () => {
      try {
        const token = localStorage.getItem("labb_token") || "";
        const activeItems = candidates.filter(c => c.included);
        if (activeItems.length === 0) return;
        const res = await fetch(getApiUrl("/api/structural-proposals"), {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({
            batchTitle: `Dry-run EA Studio -> ${selectedInitiativeId}`,
            agentSource: "EA Studio Canvas",
            dryRun: true,
            items: activeItems.map(c => ({
              proposalKind: "Paverkan",
              confidence: 92,
              rationale: c.rationale,
              impactPayload: {
                initiativeId: selectedInitiativeId,
                objectId: c.objectId,
                objectName: c.objectName,
                objectType: c.objectType,
                changeType: c.changeType,
                ...(selectedStepId ? { stepId: selectedStepId } : {}),
                optionIds: selectedOptionId ? [selectedOptionId] : undefined,
                replacesObjectId: c.replacesObjectId
              }
            }))
          })
        });
        if (res.ok) {
          const body = await res.json();
          const map: Record<string, CrossInitiativeAlsoInEntry[]> = {};
          for (const w of body.crossInitiativeWarnings || []) {
            if (w.objectId && Array.isArray(w.alsoIn) && w.alsoIn.length > 0) {
              map[w.objectId] = w.alsoIn;
            }
          }
          setDryRunWarnings(map);
          setImpactError(null);
        } else {
          setImpactError(`Kunde inte köra förhandskontroll av påverkansförslag (HTTP ${res.status}).`);
        }
      } catch (err) {
        console.error("[ProposeImpactsModal] Dry-run misslyckades:", err);
        setImpactError("Kunde inte kontakta servern för att kontrollera initiativpåverkan.");
      }
    };
    runDry();
  }, [selectedInitiativeId, selectedOptionId, selectedStepId, candidates, getApiUrl]);

  const activeInit = initiatives.find(i => i.id === selectedInitiativeId);

  const handleSubmit = async () => {
    const activeItems = candidates.filter(c => c.included);
    if (!selectedInitiativeId || activeItems.length === 0) return;
    setSubmitting(true);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const res = await fetch(getApiUrl("/api/structural-proposals"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          batchTitle: `Påverkansförslag från EA Studio (${pageName})`,
          agentSource: "EA Studio Arkitekt",
          dryRun: false,
          items: activeItems.map(c => ({
            proposalKind: "Paverkan",
            confidence: 95,
            rationale: c.rationale,
            impactPayload: {
              initiativeId: selectedInitiativeId,
              objectId: c.objectId,
              objectName: c.objectName,
              objectType: c.objectType,
              changeType: c.changeType,
              ...(selectedStepId ? { stepId: selectedStepId } : {}),
              optionIds: selectedOptionId ? [selectedOptionId] : undefined,
              replacesObjectId: c.replacesObjectId
            }
          }))
        })
      });
      if (res.ok) {
        const data = await res.json();
        setSubmittedSummary(
          `Skickade ${data.createdCount ?? activeItems.length} påverkansförslag till Granskningskön för '${activeInit?.name || selectedInitiativeId}'!`
        );
        setImpactError(null);
      } else {
        const body = await res.json().catch(() => ({ error: res.statusText }));
        setImpactError(body?.error || `Kunde inte skicka påverkansförslag (HTTP ${res.status}).`);
      }
    } catch (err) {
      console.error("Misslyckades skicka påverkansförslag:", err);
      setImpactError("Nätverksfel vid sändning av påverkansförslag.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-3xl w-full max-h-[86vh] flex flex-col shadow-2xl overflow-hidden text-slate-100">
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/60">
          <div>
            <span className="text-[10px] font-mono uppercase tracking-widest text-purple-400 font-bold block">
              Spår A → Spår B Brygga (`propose_impacts`)
            </span>
            <h3 className="text-base font-extrabold text-white">
              Föreslå initiativpåverkan från flik "{pageName}"
            </h3>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white px-2 py-1 rounded-lg hover:bg-slate-800 font-bold text-sm"
          >
            ✕
          </button>
        </div>
        {impactError && (
          <div role="alert" className="mx-6 mt-4 rounded-lg border border-rose-500/40 bg-rose-950/60 px-3 py-2 text-xs text-rose-200">
            ⚠️ {impactError}
          </div>
        )}

        <div className="p-6 space-y-4 overflow-y-auto flex-1 text-xs">
          {submittedSummary ? (
            <div className="p-4 rounded-xl bg-emerald-950/50 border border-emerald-500/50 text-emerald-200 space-y-2">
              <div className="font-extrabold text-sm">✓ Omgång skapad i APM Lens Granskningskö</div>
              <p>{submittedSummary}</p>
            </div>
          ) : candidates.length === 0 ? (
            <div className="p-5 rounded-xl bg-slate-950 border border-slate-800 text-slate-400 space-y-2">
              <div className="font-bold text-slate-200">Inga markerade förändringar på denna flik ännu</div>
              <p>
                Markera noder på duken med förändringsstatus (<strong>Införs</strong>, <strong>Förändras</strong> eller <strong>Avvecklas</strong>) i Inspektören, eller rita en <strong>Ersätts av</strong>-pil mellan två noder för att skicka dem som ett samlat påverkansförslag till ett initiativ.
              </p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 bg-slate-950 p-3.5 rounded-xl border border-slate-800">
                <div>
                  <label className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Målinitiativ (Zon 4)</label>
                  <select
                    value={selectedInitiativeId}
                    onChange={e => {
                      setSelectedInitiativeId(e.target.value);
                      setSelectedOptionId("");
                      const nextInit = initiatives.find(i => i.id === e.target.value);
                      const matched = activePageId
                        ? (nextInit?.steps || []).find(s => s.eaBoardPageId === activePageId)
                        : undefined;
                      setSelectedStepId(matched?.id || "");
                    }}
                    className="w-full bg-slate-900 border border-slate-700 rounded p-2 text-white font-bold outline-none focus:border-purple-500"
                  >
                    {initiatives.map(i => (
                      <option key={i.id} value={i.id}>
                        [{i.level}] {i.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-[10px] uppercase font-bold text-slate-400 block mb-1">
                    Initiativsteg (valfritt)
                  </label>
                  <select
                    aria-label="Initiativsteg för påverkansförslag"
                    value={selectedStepId}
                    onChange={e => setSelectedStepId(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded p-2 text-purple-300 font-bold outline-none focus:border-purple-500"
                  >
                    <option value="">Inget specifikt steg</option>
                    {(activeInit?.steps || []).map(st => (
                      <option key={st.id} value={st.id}>
                        #{st.sortOrder} {st.title}
                        {st.eaBoardPageId === activePageId ? " (Denna flik)" : ""}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Villkora mot beslutsalternativ (valfritt)</label>
                  <select
                    value={selectedOptionId}
                    onChange={e => setSelectedOptionId(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded p-2 text-sky-300 font-bold outline-none focus:border-sky-500"
                  >
                    <option value="">Ovillkorad (Gäller alla alternativ)</option>
                    {(activeInit?.options || []).map(opt => (
                      <option key={opt.id} value={opt.id}>
                        {opt.name} ({opt.deliveryForm})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-2">
                {candidates.map((c, idx) => {
                  const collisions = dryRunWarnings[c.objectId] || [];
                  return (
                    <div
                      key={c.nodeId}
                      className="p-3 rounded-xl bg-slate-950/90 border border-slate-800 flex flex-col gap-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <label className="flex items-center gap-2 font-bold text-slate-100 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={c.included}
                            onChange={e => {
                              const copy = [...candidates];
                              copy[idx] = { ...c, included: e.target.checked };
                              setCandidates(copy);
                            }}
                            className="accent-purple-500"
                          />
                          <span>{c.objectName}</span>
                          <span className="text-[10px] font-mono text-slate-500">({c.objectId})</span>
                        </label>

                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${
                            c.changeType === "Införs"
                              ? "bg-emerald-950 text-emerald-300 border-emerald-500/40"
                              : c.changeType === "Förändras"
                              ? "bg-amber-950 text-amber-300 border-amber-500/40"
                              : "bg-rose-950 text-rose-300 border-rose-500/40"
                          }`}
                        >
                          {c.changeType}
                        </span>
                      </div>

                      {c.replacesLabel && (
                        <div className="text-[10px] text-orange-300 font-mono pl-5">
                          ↳ Ersätts av: <strong>{c.replacesLabel}</strong> ({c.replacesObjectId})
                        </div>
                      )}

                      {collisions.length > 0 && (
                        <div className="ml-5 px-2.5 py-1 rounded-lg bg-amber-950/50 border border-amber-500/40 text-[10px] text-amber-200">
                          ⚠️ <strong>Även i:</strong>{" "}
                          {collisions.map(col => `${col.initiativeName} (${col.changeType})`).join(" • ")}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-800 flex justify-end gap-2 bg-slate-950/60">
          {!submittedSummary && candidates.some(c => c.included) && (
            <button
              type="button"
              disabled={submitting}
              onClick={handleSubmit}
              className="px-4 py-2 rounded-lg bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white font-extrabold text-xs transition-colors"
            >
              {submitting ? "Skickar omgång..." : "📤 Skicka påverkansförslag till Granskningskön"}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs"
          >
            Stäng
          </button>
        </div>
      </div>
    </div>
  );
};
