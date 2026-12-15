import { useState, useEffect, useCallback, useMemo } from "react";
import { getApiUrl } from "./apiClient";

export function ProcurementWorkspacePanel({
  initiativeId,
  peopleNodes,
  onDataChanged
}: {
  initiativeId: string;
  peopleNodes: any[];
  onDataChanged?: () => void;
}) {
  const [procurements, setProcurements] = useState<any[]>([]);
  const [selectedProcId, setSelectedProcId] = useState<string>("proc-billing-1");
  const [detail, setDetail] = useState<any | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Version migration form
  const [verRationale, setVerRationale] = useState<string>(
    "Följer med till senaste säkerhets- och kontraktskrav inför utskick."
  );

  // P23 Independent review form
  const [reviewerId, setReviewerId] = useState<string>("person-0");

  // Candidate proposal form
  const [candOptionName, setCandOptionName] = useState<string>("");
  const [candVendorName, setCandVendorName] = useState<string>("");
  const [candDomain, setCandDomain] = useState<string>("");
  const [candDryRun, setCandDryRun] = useState<boolean>(false);

  const headers = useMemo(() => {
    const token = localStorage.getItem("labb_token") || "";
    return {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`
    };
  }, []);

  const loadList = useCallback(async () => {
    try {
      const res = await fetch(getApiUrl(`/api/procurements?initiativeId=${encodeURIComponent(initiativeId)}`), {
        headers
      });
      if (res.ok) {
        const data = await res.json();
        const list = data.procurements || [];
        setProcurements(list);
        if (list.length > 0 && !list.some((p: any) => p.id === selectedProcId)) {
          setSelectedProcId(list[0].id);
        }
      }
    } catch (err) {
      console.error("Kunde inte ladda upphandlingar:", err);
    }
  }, [initiativeId, selectedProcId, headers]);

  const loadDetail = useCallback(async () => {
    if (!selectedProcId) {
      setDetail(null);
      return;
    }
    try {
      const res = await fetch(getApiUrl(`/api/procurements/${encodeURIComponent(selectedProcId)}`), { headers });
      if (res.ok) {
        setDetail(await res.json());
      } else {
        setDetail(null);
      }
    } catch (err) {
      console.error("Kunde inte ladda upphandlingsdetalj:", err);
    }
  }, [selectedProcId, headers]);

  useEffect(() => {
    loadList();
  }, [loadList]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  const handleCreateProcurement = async () => {
    const res = await fetch(getApiUrl("/api/procurements"), {
      method: "POST",
      headers,
      body: JSON.stringify({
        initiativeId,
        title: `Upphandling / Prövning (${new Date().toISOString().slice(0, 10)})`,
        type: "Hybrid utvärdering"
      })
    });
    if (res.ok) {
      const created = await res.json();
      setSelectedProcId(created.id);
      await loadList();
      await loadDetail();
    }
  };

  const handleStateAction = async (action: "freeze" | "review_approve" | "reopen") => {
    if (!detail) return;
    setFeedback(null);
    const person = peopleNodes.find(p => p.id === reviewerId);
    const res = await fetch(getApiUrl(`/api/procurements/${detail.id}/state`), {
      method: "POST",
      headers,
      body: JSON.stringify({
        action,
        actorPersonId: reviewerId,
        actorName: person?.name || reviewerId
      })
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      setFeedback({ ok: false, text: body.error || `Åtgärden nekades (HTTP ${res.status})` });
    } else {
      setFeedback({ ok: true, text: `Kravurvalsläge uppdaterat till '${body.requirementSelectionState ?? body.kravurvalState}'.` });
      await loadList();
      await loadDetail();
    }
  };

  const handleVersionChoice = async (choice: "follow" | "stay") => {
    if (!detail) return;
    setFeedback(null);
    const res = await fetch(getApiUrl(`/api/procurements/${detail.id}/version-choice`), {
      method: "POST",
      headers,
      body: JSON.stringify({ choice, rationale: verRationale })
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      setFeedback({ ok: false, text: body.error || "Versionsval misslyckades." });
    } else {
      setFeedback({
        ok: true,
        text: choice === "follow" ? "Uppgraderade kravurvalet till senaste katalogversion!" : "Valde att stanna kvar på nuvarande version."
      });
      await loadList();
      await loadDetail();
    }
  };

  const handleDecideGate = async (gateKind: "GoNoGo" | "Val", optionId: string) => {
    if (!detail) return;
    setFeedback(null);
    const res = await fetch(getApiUrl(`/api/procurements/${detail.id}/gates/${gateKind}/decide`), {
      method: "POST",
      headers,
      body: JSON.stringify({ selectedOptionId: optionId, actor: "Styrgrupp / Beslutsfattare" })
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok) {
      const promo =
        body.promotedCandidateIds?.length > 0
          ? ` (Befordrade kandidatobjekt till driftbestånd: ${body.promotedCandidateIds.join(", ")})`
          : "";
      setFeedback({ ok: true, text: `Beslut registrerat!${promo}` });
      await loadList();
      await loadDetail();
      onDataChanged?.();
    }
  };

  const handleProposeCandidate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !candOptionName.trim() || !candVendorName.trim() || !candDomain.trim()) return;
    const res = await fetch(getApiUrl(`/api/procurements/${detail.id}/candidate-proposals`), {
      method: "POST",
      headers,
      body: JSON.stringify({
        optionName: candOptionName.trim(),
        vendorName: candVendorName.trim(),
        vendorDomain: candDomain.trim(),
        dryRun: candDryRun
      })
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok) {
      setFeedback({
        ok: true,
        text: candDryRun
          ? `Torrkörning klar: ${body.createdCount} kandidatförslag validerat.`
          : `Kandidatförslag köat i Granskningskön (${body.batchTitle})!`
      });
      if (!candDryRun) {
        setCandOptionName("");
        setCandVendorName("");
        setCandDomain("");
      }
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <span className="text-xs font-bold text-slate-400">Upphandling / Prövning under initiativet:</span>
          {procurements.length > 0 ? (
            <select
              value={selectedProcId}
              onChange={e => setSelectedProcId(e.target.value)}
              className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs font-bold text-sky-300"
            >
              {procurements.map(p => (
                <option key={p.id} value={p.id}>
                  {p.title} [{p.kravurvalState} • {p.requirementsCount} krav]
                </option>
              ))}
            </select>
          ) : (
            <span className="text-xs text-slate-500 italic">Ingen upphandling skapad för detta initiativ ännu.</span>
          )}
        </div>
        <button
          type="button"
          onClick={handleCreateProcurement}
          className="px-3.5 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold cursor-pointer"
        >
          + Ny Upphandling / Prövning
        </button>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-medium ${
            feedback.ok
              ? "bg-emerald-950/50 border-emerald-500/50 text-emerald-200"
              : "bg-rose-950/50 border-rose-500/60 text-rose-200"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {detail && (
        <>
          {/* Versionsnotis (Följ med vs Stanna kvar) */}
          {detail.versionNotice && (
            <div className="p-4 rounded-xl bg-amber-950/25 border border-amber-500/50 space-y-2.5 text-xs">
              <div className="font-extrabold text-amber-300">
                📚 Kravbiblioteksversion: v{detail.versionNotice.currentVersionNumber} → v
                {detail.versionNotice.latestVersionNumber}
              </div>
              <p className="text-slate-200">{detail.versionNotice.summaryText}</p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  type="text"
                  value={verRationale}
                  onChange={e => setVerRationale(e.target.value)}
                  placeholder="Obligatorisk motivering vid versionsval..."
                  className="flex-1 min-w-[240px] bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                />
                <button
                  type="button"
                  onClick={() => handleVersionChoice("follow")}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                >
                  ↑ Följ med till v{detail.versionNotice.latestVersionNumber}
                </button>
                <button
                  type="button"
                  onClick={() => handleVersionChoice("stay")}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-200 font-bold cursor-pointer"
                >
                  ⏸ Stanna kvar på v{detail.versionNotice.currentVersionNumber}
                </button>
              </div>
            </div>
          )}

          {/* Koncern- & Infrastrukturkoncentrationsvarningar (#112) */}
          {(detail.concentrationWarnings || []).length > 0 && (
            <div className="p-4 rounded-xl bg-rose-950/25 border border-rose-500/60 space-y-2 text-xs">
              <div className="font-extrabold text-rose-300">
                ⚠ Koncern- &amp; Infrastrukturägarberoende mellan prövade alternativ (#112)
              </div>
              {detail.concentrationWarnings.map((w: any, i: number) => (
                <div key={i} className="text-rose-100/90">
                  • <strong>[{w.kind}]</strong> {w.warningText}
                </div>
              ))}
            </div>
          )}

          {/* Kravurvalsläge & P23 Självbedömningsspärr */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
                <div>
                  <span className="text-xs font-extrabold text-white">
                    Kravurval ({detail.requirements?.length || 0} krav)
                  </span>
                  <span className="ml-2 px-2 py-0.5 rounded bg-purple-950 text-purple-200 border border-purple-500/50 text-[10px] font-mono font-bold">
                    Läge: {detail.requirementSelectionState ?? detail.kravurvalState}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={reviewerId}
                    onChange={e => setReviewerId(e.target.value)}
                    className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[11px] text-white"
                  >
                    {peopleNodes.map(p => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  {(detail.requirementSelectionState ?? detail.kravurvalState) === "Utkast" && (
                    <button
                      type="button"
                      onClick={() => handleStateAction("freeze")}
                      className="px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-bold cursor-pointer"
                    >
                      ❄ Frys kravurval
                    </button>
                  )}
                  {(detail.requirementSelectionState ?? detail.kravurvalState) !== "Granskat" && (
                    <button
                      type="button"
                      onClick={() => handleStateAction("review_approve")}
                      className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold cursor-pointer"
                    >
                      ✓ Granska oberoende (Häv P23)
                    </button>
                  )}
                </div>
              </div>

              {detail.conflictGuard?.selfAssessmentBlocked && (
                <div className="p-2.5 rounded-lg bg-amber-950/40 border border-amber-500/50 text-amber-200 text-[11px]">
                  🔒 {detail.conflictGuard.warnings?.[0]}
                </div>
              )}

              <div className="space-y-2 max-h-[300px] overflow-y-auto">
                {(detail.requirements || []).map((r: any) => (
                  <div key={r.id} className="p-3 rounded-lg bg-slate-950 border border-slate-800 text-xs space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-white">
                        {r.isDriver ? "🎯 " : ""}
                        {r.key ? `[${r.key}] ` : ""}
                        {r.title}
                      </span>
                      <div className="flex items-center gap-1.5 font-mono text-[10px]">
                        <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">{r.sheet}</span>
                        <span className="px-2 py-0.5 rounded bg-purple-950 text-purple-200 border border-purple-500/40 font-bold">
                          {r.requirementType ?? r.typ}
                          {(r.typeChanged ?? r.typChanged) ? ` (ändrad från ${r.catalogType ?? r.catalogTyp})` : ""}
                        </span>
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-300">{r.requirementText}</p>
                    {(r.typeChanged ?? r.typChanged) && (r.typeOverrideRationale ?? r.typMotivering) && (
                      <div className="text-[10px] text-amber-300 italic">A14 Typmotivering: {r.typeOverrideRationale ?? r.typMotivering}</div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Tvåstegsbeslut (Go/No-Go + Val), P24 Prövade objekt & Ny kandidat */}
            <div className="lg:col-span-5 space-y-4">
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3 text-xs">
                <div className="font-extrabold text-white">
                  Tvåstegsbeslut: Beslut 1 (Go/No-Go) &amp; Beslut 2 (Val)
                </div>

                <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sky-300">{detail.goNoGoDecision?.title}</span>
                    <span className="font-mono text-[10px] text-emerald-300">{detail.goNoGoDecision?.status}</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {(detail.goNoGoDecision?.options || []).map((o: any) => (
                      <button
                        key={o.id}
                        type="button"
                        onClick={() => handleDecideGate("GoNoGo", o.id)}
                        className={`px-2.5 py-1 rounded text-[11px] font-bold cursor-pointer ${
                          detail.goNoGoDecision.selectedOptionId === o.id
                            ? "bg-emerald-600 text-white"
                            : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                        }`}
                      >
                        {o.name}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-purple-300">{detail.valDecision?.title}</span>
                    <span className="font-mono text-[10px] text-amber-300">{detail.valDecision?.status}</span>
                  </div>
                  <div className="space-y-1.5 pt-1">
                    {(detail.valDecision?.options || []).map((o: any) => (
                      <div key={o.id} className="flex items-center justify-between gap-2 p-2 rounded bg-slate-900 border border-slate-800">
                        <div>
                          <span className="font-bold text-white">{o.name}</span>
                          {o.isReference && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-sky-950 text-sky-300 text-[9px] font-mono">
                              Referenslinje
                            </span>
                          )}
                          {o.conflictAffected && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-950 text-amber-300 text-[9px] font-mono">
                              Jävsberört
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDecideGate("Val", o.id)}
                          className={`px-2 py-1 rounded text-[10px] font-bold cursor-pointer ${
                            detail.valDecision.selectedOptionId === o.id
                              ? "bg-emerald-600 text-white"
                              : "bg-slate-800 hover:bg-slate-700 text-slate-200"
                          }`}
                        >
                          {detail.valDecision.selectedOptionId === o.id ? "✓ Vald" : "Välj"}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* P24 Prövade befintliga objekt + Föreslå kandidat */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3 text-xs">
                <div className="font-extrabold text-white">
                  Prövade befintliga objekt (P24) &amp; Föreslå Kandidat (#112)
                </div>
                {(detail.reviewedObjects || []).map((ro: any) => (
                  <div key={ro.objectId} className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                    <strong className="text-emerald-300">{ro.objectName}</strong>{" "}
                    <span className="text-[10px] font-mono text-slate-400">({ro.objectType})</span>
                    <div className="text-[10px] text-slate-400 mt-0.5">{ro.triggerReason}</div>
                  </div>
                ))}

                <form onSubmit={handleProposeCandidate} className="space-y-2 pt-2 border-t border-slate-800">
                  <div className="text-[11px] font-bold text-slate-300">+ Föreslå marknadskandidat (propose_candidate)</div>
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="text"
                      placeholder="Alternativnamn"
                      value={candOptionName}
                      onChange={e => setCandOptionName(e.target.value)}
                      className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[11px] text-white"
                    />
                    <input
                      type="text"
                      placeholder="Leverantör"
                      value={candVendorName}
                      onChange={e => setCandVendorName(e.target.value)}
                      className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[11px] text-white"
                    />
                    <input
                      type="text"
                      placeholder="Domän (t.ex. adyen.com)"
                      value={candDomain}
                      onChange={e => setCandDomain(e.target.value)}
                      className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[11px] text-white font-mono"
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <label className="flex items-center gap-1.5 text-[11px] text-slate-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={candDryRun}
                        onChange={e => setCandDryRun(e.target.checked)}
                        className="accent-purple-500"
                      />
                      <span>Torrkörning</span>
                    </label>
                    <button
                      type="submit"
                      className="px-3 py-1 rounded bg-purple-600 hover:bg-purple-500 text-white text-[11px] font-bold cursor-pointer"
                    >
                      Köa kandidatförslag
                    </button>
                  </div>
                </form>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
