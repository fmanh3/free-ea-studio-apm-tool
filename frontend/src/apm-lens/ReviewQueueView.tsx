import { useState, useMemo, useEffect, useCallback } from "react";

const getApiUrl = (path: string) => {
  const isDev = window.location.hostname === "localhost" && window.location.port !== "8080";
  return `${isDev ? "http://localhost:8080" : ""}${path}`;
};

export interface AgentProposalItem {
  id: string;
  title: string;
  agentSource: string;
  targetId?: string;
  targetEntity: string;
  targetType: string;
  field: string;
  currentValue: string;
  proposedValue: string;
  source?: string;
  confidence: number;
  rationale: string;
  status: "pending" | "accepted" | "rejected";
  timestamp: string;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewComment?: string;
}

export type StructuralProposalKind =
  | "NyRelation"
  | "TaBortRelation"
  | "NyttObjekt"
  | "Paverkan"
  | "Krav"
  | "Provning"
  | "Kandidat"
  | "Sondering";

export interface StructuralProposalRecord {
  id: string;
  batchId: string;
  batchTitle: string;
  proposalKind: StructuralProposalKind;
  dedupKey: string;
  agentSource: string;
  confidence: number;
  rationale: string;
  sourceRef?: string;
  status: "pending" | "accepted" | "rejected";
  createdAt: string;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewComment?: string;
  edgePayload?: {
    id: string;
    sourceId: string;
    targetId: string;
    type: string;
    coupling?: number;
    kontrakt?: string;
  };
  targetEdgeId?: string;
  nodePayload?: {
    id: string;
    type: string;
    name: string;
    description?: string;
  };
  impactPayload?: {
    initiativeId: string;
    initiativeName?: string;
    objectId: string;
    objectName: string;
    objectType: string;
    changeType: "Införs" | "Förändras" | "Avvecklas" | "Tar över" | "Ej påverkad";
    changeCategories?: string[];
    optionIds?: string[];
    replacesObjectId?: string;
  };
  requirementPayload?: {
    initiativeId: string;
    procurementId?: string;
    reqKey?: string;
    title: string;
    area: string;
    typ: string;
    duplicateWarnings?: string[];
  };
  reviewPayload?: {
    initiativeId: string;
    procurementId?: string;
    objectId: string;
    objectName: string;
    objectType: string;
    triggerReason: string;
  };
  candidatePayload?: {
    procurementId?: string;
    optionName?: string;
    vendorNode?: { name: string; vendorDomain?: string; domain?: string; legalName?: string };
    productNode?: { name: string };
  };
  sonderingPayload?: {
    procurementId: string;
    optionName: string;
    vendorName: string;
    domain: string;
    assessments: any[];
  };
}

export interface IgnoredProposalKeyEntry {
  dedupKey: string;
  rejectedAt: string;
  rejectedBy: string;
  reason?: string;
}

function resolveReviewerName(): string {
  try {
    const userRaw = localStorage.getItem("labb_user");
    if (userRaw) {
      const parsed = JSON.parse(userRaw);
      if (parsed?.name) return String(parsed.name);
    }
  } catch {
    // Ignorera ogiltig JSON i localStorage
  }
  return "Arkitekt";
}

function getKindBadgeStyle(kind: StructuralProposalKind): { label: string; classes: string } {
  switch (kind) {
    case "NyRelation":
      return {
        label: "NyRelation",
        classes: "bg-sky-950/80 text-sky-300 border-sky-500/50"
      };
    case "TaBortRelation":
      return {
        label: "TaBortRelation",
        classes: "bg-rose-950/80 text-rose-300 border-rose-500/50"
      };
    case "NyttObjekt":
      return {
        label: "NyttObjekt",
        classes: "bg-emerald-950/80 text-emerald-300 border-emerald-500/50"
      };
    case "Paverkan":
      return {
        label: "Påverkan (Initiativ)",
        classes: "bg-purple-950/80 text-purple-300 border-purple-500/50"
      };
    case "Krav":
      return {
        label: "Kravförslag (#111)",
        classes: "bg-indigo-950/80 text-indigo-300 border-indigo-500/50"
      };
    case "Provning":
      return {
        label: "P24 Prövning (#112)",
        classes: "bg-amber-950/80 text-amber-300 border-amber-500/50"
      };
    case "Kandidat":
      return {
        label: "Kandidatobjekt (#112)",
        classes: "bg-teal-950/80 text-teal-300 border-teal-500/50"
      };
    case "Sondering":
      return {
        label: "Marknadssondering (#112)",
        classes: "bg-fuchsia-950/80 text-fuchsia-300 border-fuchsia-500/50"
      };
  }
}

export function ReviewQueueView({ onProposalAccepted }: { onProposalAccepted?: () => void }) {
  const [proposals, setProposals] = useState<AgentProposalItem[]>([]);
  const [structuralProposals, setStructuralProposals] = useState<StructuralProposalRecord[]>([]);
  const [ignoredKeys, setIgnoredKeys] = useState<IgnoredProposalKeyEntry[]>([]);
  const [filterStatus, setFilterStatus] = useState<"ALL" | "pending" | "accepted" | "rejected">("pending");
  const [sectionFilter, setSectionFilter] = useState<"ALL" | "structural" | "field" | "ignored">("ALL");
  const [reviewComment, setReviewComment] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(true);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadAllProposals = useCallback(async () => {
    setErrorMsg(null);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const headers = { Authorization: `Bearer ${token}` };

      const [fieldRes, structRes] = await Promise.all([
        fetch(getApiUrl("/api/proposals"), { headers }),
        fetch(getApiUrl("/api/structural-proposals"), { headers })
      ]);

      if (fieldRes.ok) {
        const fieldData = await fieldRes.json();
        setProposals(Array.isArray(fieldData) ? fieldData : fieldData.proposals || []);
      }

      if (structRes.ok) {
        const structData = await structRes.json();
        if (Array.isArray(structData)) {
          setStructuralProposals(structData);
        } else {
          setStructuralProposals(structData.proposals || []);
          setIgnoredKeys(structData.ignoredKeys || []);
        }
      }
    } catch (err: any) {
      console.error("Kunde inte hämta förslagskön:", err);
      setErrorMsg(err?.message || "Kunde inte ansluta till förslagskön.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAllProposals();
  }, [loadAllProposals]);

  const filteredFieldProposals = useMemo(() => {
    if (filterStatus === "ALL") return proposals;
    return proposals.filter(p => p.status === filterStatus);
  }, [proposals, filterStatus]);

  const filteredStructuralProposals = useMemo(() => {
    if (filterStatus === "ALL") return structuralProposals;
    return structuralProposals.filter(p => p.status === filterStatus);
  }, [structuralProposals, filterStatus]);

  // Gruppera strukturförslag per batchId
  const structuralBatches = useMemo(() => {
    const map = new Map<
      string,
      {
        batchId: string;
        batchTitle: string;
        items: StructuralProposalRecord[];
        pendingCountInBatch: number;
        totalInStore: number;
      }
    >();

    for (const item of filteredStructuralProposals) {
      if (!map.has(item.batchId)) {
        const allForBatch = structuralProposals.filter(p => p.batchId === item.batchId);
        const pendingCountInBatch = allForBatch.filter(p => p.status === "pending").length;
        map.set(item.batchId, {
          batchId: item.batchId,
          batchTitle: item.batchTitle || item.batchId,
          items: [],
          pendingCountInBatch,
          totalInStore: allForBatch.length
        });
      }
      map.get(item.batchId)!.items.push(item);
    }

    return Array.from(map.values());
  }, [filteredStructuralProposals, structuralProposals]);

  const pendingFieldCount = useMemo(
    () => proposals.filter(p => p.status === "pending").length,
    [proposals]
  );
  const pendingStructCount = useMemo(
    () => structuralProposals.filter(p => p.status === "pending").length,
    [structuralProposals]
  );
  const totalPendingCount = pendingFieldCount + pendingStructCount;

  // Beslut på fältförslag (/api/proposals/:id/decide)
  const handleFieldDecision = async (id: string, decision: "accepted" | "rejected") => {
    setBusyActionId(id);
    setErrorMsg(null);
    setProposals(prev => prev.map(p => (p.id === id ? { ...p, status: decision } : p)));
    try {
      const token = localStorage.getItem("labb_token") || "";
      const reviewerName = resolveReviewerName();
      const comment = reviewComment.trim() || undefined;
      const res = await fetch(getApiUrl(`/api/proposals/${encodeURIComponent(id)}/decide`), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ decision, comment, reviewerName })
      });
      if (res.ok) {
        const data = await res.json();
        if (data.proposal) {
          setProposals(prev => prev.map(p => (p.id === id ? data.proposal : p)));
        }
        if (decision === "accepted" && onProposalAccepted) {
          onProposalAccepted();
        }
      } else {
        await loadAllProposals();
      }
    } catch (err: any) {
      console.error("Kunde inte spara beslut för fältförslag:", err);
      setErrorMsg(err?.message || "Kunde inte spara beslut.");
      await loadAllProposals();
    } finally {
      setBusyActionId(null);
    }
  };

  // Beslut på enskilt strukturförslag (/api/structural-proposals/:id/decide)
  const handleStructuralDecision = async (id: string, decision: "accepted" | "rejected") => {
    setBusyActionId(id);
    setErrorMsg(null);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const reviewerName = resolveReviewerName();
      const comment = reviewComment.trim() || undefined;
      const res = await fetch(getApiUrl(`/api/structural-proposals/${encodeURIComponent(id)}/decide`), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ decision, comment, reviewerName })
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Beslut misslyckades (HTTP ${res.status})`);
      }
      await loadAllProposals();
      if (decision === "accepted" && onProposalAccepted) {
        onProposalAccepted();
      }
    } catch (err: any) {
      console.error("Kunde inte spara beslut för strukturförslag:", err);
      setErrorMsg(err?.message || "Kunde inte spara beslut för strukturförslag.");
    } finally {
      setBusyActionId(null);
    }
  };

  // Beslut på hel omgång/batch (/api/structural-proposals/batch/:batchId/decide)
  const handleBatchDecision = async (batchId: string, decision: "accepted" | "rejected") => {
    setBusyActionId(`batch-${batchId}`);
    setErrorMsg(null);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const reviewerName = resolveReviewerName();
      const comment =
        reviewComment.trim() ||
        (decision === "accepted"
          ? "Godkänd som sammanhållen omgång vid arkitekturgranskning"
          : "Avslagen som omgång – tillagd i ignoreringslistan");
      const res = await fetch(
        getApiUrl(`/api/structural-proposals/batch/${encodeURIComponent(batchId)}/decide`),
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({ decision, comment, reviewerName })
        }
      );
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Omgångsbeslut misslyckades (HTTP ${res.status})`);
      }
      await loadAllProposals();
      if (decision === "accepted" && onProposalAccepted) {
        onProposalAccepted();
      }
    } catch (err: any) {
      console.error("Kunde inte besluta omgång:", err);
      setErrorMsg(err?.message || "Kunde inte besluta omgången.");
    } finally {
      setBusyActionId(null);
    }
  };

  // Återställ avslagen nyckel ur ignoreringslistan (DELETE /api/structural-proposals/ignored/:dedupKey)
  const handleRestoreIgnoredKey = async (dedupKey: string) => {
    setBusyActionId(`ignore-${dedupKey}`);
    setErrorMsg(null);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const res = await fetch(
        getApiUrl(`/api/structural-proposals/ignored/${encodeURIComponent(dedupKey)}`),
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` }
        }
      );
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Kunde inte återställa nyckel (HTTP ${res.status})`);
      }
      await loadAllProposals();
    } catch (err: any) {
      console.error("Kunde inte återställa nyckel ur ignoreringslistan:", err);
      setErrorMsg(err?.message || "Kunde inte återställa nyckeln.");
    } finally {
      setBusyActionId(null);
    }
  };

  return (
    <div className="space-y-6 animate-fadeIn font-sans">
      {/* Sidhuvud */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[10px] font-extrabold uppercase tracking-widest text-purple-400 font-mono">
              Human-in-the-Loop Governance & Strukturförslag (Issues #23 & #88)
            </span>
            {totalPendingCount > 0 && (
              <span className="bg-amber-500 text-slate-950 font-extrabold text-[10px] px-2.5 py-0.5 rounded-full font-mono">
                {totalPendingCount} att granska ({pendingStructCount} struktur • {pendingFieldCount} fält)
              </span>
            )}
          </div>
          <h2 className="text-xl font-extrabold text-white flex items-center gap-2 mt-1">
            <span>🤖</span>
            <span>Förslagsarbetsbänk: Fältförslag, Strukturomgångar & Ignoreringslista</span>
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            AI-agenter föreslår både fältberikningar och strukturella graf-/påverkansändringar i sammanhållna omgångar. Avslagna strukturförslag sparas i ignoreringslistan så agenter inte upprepar dem.
          </p>
        </div>

        {/* Statusfilter */}
        <div className="flex items-center gap-1.5 bg-slate-900 p-1 rounded-xl border border-slate-800 text-xs self-start lg:self-auto">
          {[
            { id: "pending", label: "Väntande" },
            { id: "accepted", label: "Godkända" },
            { id: "rejected", label: "Avslagna" },
            { id: "ALL", label: "Alla" }
          ].map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterStatus(tab.id as "ALL" | "pending" | "accepted" | "rejected")}
              className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                filterStatus === tab.id
                  ? "bg-purple-600 text-white shadow-sm"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Sektionsväljare + valfri granskningskommentar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-slate-900/80 p-3 rounded-2xl border border-slate-800">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {[
            { id: "ALL", label: "Alla sektioner" },
            { id: "structural", label: `Strukturförslag i omgångar (${filteredStructuralProposals.length})` },
            { id: "field", label: `Fältförslag (${filteredFieldProposals.length})` },
            { id: "ignored", label: `Ignoreringslista (${ignoredKeys.length})` }
          ].map(sec => (
            <button
              key={sec.id}
              type="button"
              onClick={() => setSectionFilter(sec.id as "ALL" | "structural" | "field" | "ignored")}
              className={`px-3 py-1.5 rounded-lg font-extrabold transition-all cursor-pointer ${
                sectionFilter === sec.id
                  ? "bg-slate-950 text-purple-300 border border-purple-500/60"
                  : "text-slate-400 hover:text-white border border-transparent"
              }`}
            >
              {sec.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 flex-1 lg:max-w-md">
          <label htmlFor="review-comment-input" className="text-[10px] uppercase font-bold text-slate-400 whitespace-nowrap font-mono">
            Beslutskommentar:
          </label>
          <input
            id="review-comment-input"
            type="text"
            value={reviewComment}
            onChange={e => setReviewComment(e.target.value)}
            placeholder="Valfri notering vid godkännande eller avslag..."
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white placeholder-slate-600 outline-none focus:border-purple-500"
          />
        </div>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-950/60 border border-rose-500/60 text-rose-200 text-xs">
          <strong>Fel:</strong> {errorMsg}
        </div>
      )}

      {loading ? (
        <div className="p-12 text-center bg-slate-900/40 rounded-2xl border border-slate-800 text-slate-400 text-xs">
          Läser in fältförslag, strukturomgångar och ignoreringslista från backend...
        </div>
      ) : (
        <>
          {/* ===================================================================== */}
          {/* SEKTION 1: STRUKTURFÖRSLAG I OMGÅNGAR / BATCHAR (#88)                 */}
          {/* ===================================================================== */}
          {(sectionFilter === "ALL" || sectionFilter === "structural") && (
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                    <span className="text-purple-400">❖</span>
                    <span>Strukturförslag i omgångar / batchar</span>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700 text-slate-300">
                      {structuralBatches.length} omgångar • {filteredStructuralProposals.length} förslag
                    </span>
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Omfattar <code className="text-purple-300">NyRelation</code>,{" "}
                    <code className="text-purple-300">TaBortRelation</code>,{" "}
                    <code className="text-purple-300">NyttObjekt</code> och{" "}
                    <code className="text-purple-300">Paverkan</code> grupperade per analysomgång (<code className="text-slate-300">batchId</code>).
                  </p>
                </div>
              </div>

              {structuralBatches.length === 0 ? (
                <div className="p-8 text-center bg-slate-900/40 rounded-2xl border border-slate-800 text-slate-500 text-xs">
                  Inga strukturförslag matchar statusfiltret ({filterStatus}).
                </div>
              ) : (
                <div className="space-y-4">
                  {structuralBatches.map(batch => {
                    const isBatchBusy = busyActionId === `batch-${batch.batchId}`;
                    return (
                      <div
                        key={batch.batchId}
                        className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl"
                      >
                        {/* Batch Header */}
                        <div className="p-4 bg-slate-950/80 border-b border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3">
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded bg-purple-950/90 text-purple-300 border border-purple-500/40 font-bold">
                                Omgång: {batch.batchId}
                              </span>
                              {batch.pendingCountInBatch > 0 ? (
                                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 font-bold">
                                  {batch.pendingCountInBatch} väntande i omgången
                                </span>
                              ) : (
                                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 font-bold">
                                  Färdigbehandlad omgång
                                </span>
                              )}
                            </div>
                            <h4 className="text-sm font-extrabold text-white mt-1.5">
                              {batch.batchTitle}
                            </h4>
                          </div>

                          {batch.pendingCountInBatch > 0 && (
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                disabled={isBatchBusy}
                                onClick={() => handleBatchDecision(batch.batchId, "rejected")}
                                className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-rose-950/80 disabled:opacity-50 border border-rose-500/40 text-rose-300 text-xs font-extrabold transition-colors cursor-pointer"
                              >
                                ✕ Avslå omgång
                              </button>
                              <button
                                type="button"
                                disabled={isBatchBusy}
                                onClick={() => handleBatchDecision(batch.batchId, "accepted")}
                                className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-extrabold shadow-md shadow-emerald-600/20 transition-colors cursor-pointer"
                              >
                                ✓ Godkänn hela omgången
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Förslagsrader i batchen */}
                        <div className="divide-y divide-slate-800/70">
                          {batch.items.map(sprop => {
                            const kindMeta = getKindBadgeStyle(sprop.proposalKind);
                            const isBusy = busyActionId === sprop.id || isBatchBusy;

                            return (
                              <div
                                key={sprop.id}
                                className={`p-4 transition-colors ${
                                  sprop.status === "accepted"
                                    ? "bg-emerald-950/15"
                                    : sprop.status === "rejected"
                                    ? "bg-slate-950/50 opacity-70"
                                    : "hover:bg-slate-800/25"
                                }`}
                              >
                                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                                  <div className="space-y-2 flex-1">
                                    {/* Badges & Metadata */}
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <span
                                        className={`px-2.5 py-0.5 rounded-full border text-[10px] font-extrabold font-mono ${kindMeta.classes}`}
                                      >
                                        {kindMeta.label}
                                      </span>
                                      <span className="px-2 py-0.5 rounded-full bg-slate-950 border border-slate-700 text-purple-300 font-mono text-[10px] font-bold">
                                        {sprop.agentSource}
                                      </span>
                                      {sprop.sourceRef && (
                                        <span className="text-[10px] font-mono text-slate-400 bg-slate-950/80 px-2 py-0.5 rounded border border-slate-800">
                                          Källa: {sprop.sourceRef}
                                        </span>
                                      )}
                                      <span className="text-[10px] font-mono text-slate-500">
                                        Nyckel: {sprop.dedupKey}
                                      </span>
                                    </div>

                                    {/* Payload-detalj beroende på proposalKind */}
                                    {sprop.proposalKind === "NyRelation" && sprop.edgePayload && (
                                      <div className="p-3 rounded-xl bg-slate-950/90 border border-sky-500/30 font-mono text-xs flex flex-wrap items-center gap-2">
                                        <span className="text-white font-bold">{sprop.edgePayload.sourceId}</span>
                                        <span className="px-2 py-0.5 rounded bg-sky-950 text-sky-300 border border-sky-500/40 text-[10px] font-extrabold">
                                          —[{sprop.edgePayload.type}]→
                                        </span>
                                        <span className="text-white font-bold">{sprop.edgePayload.targetId}</span>
                                        {sprop.edgePayload.coupling !== undefined && (
                                          <span className="text-[10px] text-slate-400 ml-2">
                                            Koppling K={sprop.edgePayload.coupling}
                                          </span>
                                        )}
                                        {sprop.edgePayload.kontrakt && (
                                          <span className="text-[10px] text-emerald-300 bg-emerald-950/40 px-2 py-0.5 rounded border border-emerald-500/30">
                                            Kontrakt: {sprop.edgePayload.kontrakt}
                                          </span>
                                        )}
                                      </div>
                                    )}

                                    {sprop.proposalKind === "TaBortRelation" && (
                                      <div className="p-3 rounded-xl bg-rose-950/25 border border-rose-500/30 font-mono text-xs text-rose-200">
                                        Ta bort relation / kant-ID:{" "}
                                        <strong className="text-white">{sprop.targetEdgeId || "Okänd kant"}</strong>
                                      </div>
                                    )}

                                    {sprop.proposalKind === "NyttObjekt" && sprop.nodePayload && (
                                      <div className="p-3 rounded-xl bg-emerald-950/20 border border-emerald-500/30 text-xs space-y-1">
                                        <div className="flex items-center gap-2 font-mono">
                                          <span className="text-emerald-300 font-extrabold">+ Nytt objekt:</span>
                                          <strong className="text-white">{sprop.nodePayload.name}</strong>
                                          <span className="px-1.5 py-0.5 rounded bg-slate-950 text-slate-300 text-[10px]">
                                            {sprop.nodePayload.type} • {sprop.nodePayload.id}
                                          </span>
                                        </div>
                                        {sprop.nodePayload.description && (
                                          <p className="text-slate-300 text-[11px]">{sprop.nodePayload.description}</p>
                                        )}
                                      </div>
                                    )}

                                    {sprop.proposalKind === "Paverkan" && sprop.impactPayload && (
                                      <div className="p-3 rounded-xl bg-purple-950/20 border border-purple-500/30 text-xs space-y-1.5">
                                        <div className="flex flex-wrap items-center gap-2">
                                          <span className="text-[10px] uppercase font-mono text-purple-300 font-bold">
                                            Initiativpåverkan:
                                          </span>
                                          <strong className="text-white">
                                            {sprop.impactPayload.initiativeName || sprop.impactPayload.initiativeId}
                                          </strong>
                                          <span className="text-slate-500">→</span>
                                          <strong className="text-amber-200">
                                            {sprop.impactPayload.objectName}
                                          </strong>
                                          <span className="text-[10px] font-mono text-slate-400">
                                            ({sprop.impactPayload.objectType} • {sprop.impactPayload.objectId})
                                          </span>
                                          <span className="px-2 py-0.5 rounded bg-amber-950/80 border border-amber-500/50 text-amber-300 text-[10px] font-extrabold font-mono">
                                            {sprop.impactPayload.changeType}
                                          </span>
                                        </div>
                                        {sprop.impactPayload.changeCategories &&
                                          sprop.impactPayload.changeCategories.length > 0 && (
                                            <div className="flex flex-wrap gap-1.5">
                                              {sprop.impactPayload.changeCategories.map(cat => (
                                                <span
                                                  key={cat}
                                                  className="px-2 py-0.5 rounded bg-slate-950 border border-slate-700 text-slate-300 text-[10px] font-mono"
                                                >
                                                  {cat}
                                                </span>
                                              ))}
                                            </div>
                                          )}
                                      </div>
                                    )}

                                    {sprop.proposalKind === "Krav" && sprop.requirementPayload && (
                                      <div className="p-3 rounded-xl bg-indigo-950/25 border border-indigo-500/40 text-xs space-y-1">
                                        <div className="font-bold text-white">
                                          {sprop.requirementPayload.reqKey ? `[${sprop.requirementPayload.reqKey}] ` : ""}
                                          {sprop.requirementPayload.title}{" "}
                                          <span className="font-mono text-indigo-300">({sprop.requirementPayload.typ})</span>
                                        </div>
                                        {(sprop.requirementPayload.duplicateWarnings || []).length > 0 && (
                                          <div className="text-[11px] text-amber-300">
                                            ⚠ Möjlig dubblett: {sprop.requirementPayload.duplicateWarnings?.join(" • ")}
                                          </div>
                                        )}
                                      </div>
                                    )}

                                    {sprop.proposalKind === "Provning" && sprop.reviewPayload && (
                                      <div className="p-3 rounded-xl bg-amber-950/25 border border-amber-500/40 text-xs">
                                        <strong className="text-amber-200">{sprop.reviewPayload.objectName}</strong>{" "}
                                        ({sprop.reviewPayload.objectType}) — {sprop.reviewPayload.triggerReason}
                                      </div>
                                    )}

                                    {sprop.proposalKind === "Kandidat" && sprop.candidatePayload && (
                                      <div className="p-3 rounded-xl bg-teal-950/25 border border-teal-500/40 text-xs">
                                        Kandidat: <strong className="text-white">{sprop.candidatePayload.optionName}</strong> •{" "}
                                        {sprop.candidatePayload.vendorNode?.legalName || sprop.candidatePayload.vendorNode?.name} (
                                        <span className="font-mono text-teal-300">{sprop.candidatePayload.vendorNode?.vendorDomain || sprop.candidatePayload.vendorNode?.domain}</span>)
                                      </div>
                                    )}

                                    {sprop.proposalKind === "Sondering" && sprop.sonderingPayload && (
                                      <div className="p-3 rounded-xl bg-fuchsia-950/25 border border-fuchsia-500/40 text-xs">
                                        Sondering: <strong className="text-white">{sprop.sonderingPayload.optionName}</strong> (
                                        <span className="font-mono text-fuchsia-300">{sprop.sonderingPayload.domain}</span>) •{" "}
                                        {sprop.sonderingPayload.assessments?.length || 0} beläggsbedömningar
                                      </div>
                                    )}

                                    {/* Motivering */}
                                    <p className="text-xs text-slate-300 leading-relaxed bg-slate-950/60 p-2.5 rounded-xl border border-slate-800/80">
                                      <strong className="text-slate-200">Motivering:</strong> {sprop.rationale}
                                    </p>

                                    {sprop.reviewedBy && (
                                      <div className="text-[10px] font-mono text-slate-400">
                                        Granskad av <strong className="text-slate-200">{sprop.reviewedBy}</strong>
                                        {sprop.reviewedAt ? ` (${sprop.reviewedAt.slice(0, 16).replace("T", " ")})` : ""}
                                        {sprop.reviewComment ? ` — "${sprop.reviewComment}"` : ""}
                                      </div>
                                    )}
                                  </div>

                                  {/* Konfidens & Individuella knappar */}
                                  <div className="flex flex-col items-end gap-2 shrink-0 lg:min-w-[165px]">
                                    <div className="text-right">
                                      <span className="text-[9px] text-slate-500 uppercase font-mono block">
                                        Konfidensgrad
                                      </span>
                                      <span className="text-sm font-black font-mono text-emerald-400">
                                        {sprop.confidence}%
                                      </span>
                                    </div>

                                    {sprop.status === "pending" ? (
                                      <div className="flex gap-2 w-full mt-1">
                                        <button
                                          type="button"
                                          disabled={isBusy}
                                          onClick={() => handleStructuralDecision(sprop.id, "rejected")}
                                          className="flex-1 py-1.5 px-3 bg-slate-800 hover:bg-rose-950 hover:text-rose-300 hover:border-rose-700/60 disabled:opacity-50 border border-slate-700 text-slate-300 font-bold rounded-lg text-xs transition-colors cursor-pointer"
                                        >
                                          Avslå
                                        </button>
                                        <button
                                          type="button"
                                          disabled={isBusy}
                                          onClick={() => handleStructuralDecision(sprop.id, "accepted")}
                                          className="flex-1 py-1.5 px-3 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-extrabold rounded-lg text-xs transition-colors shadow-md shadow-emerald-600/20 cursor-pointer"
                                        >
                                          Godkänn
                                        </button>
                                      </div>
                                    ) : sprop.status === "accepted" ? (
                                      <span className="text-xs font-bold text-emerald-400 flex items-center gap-1 mt-1">
                                        ✓ Godkänt & Infört
                                      </span>
                                    ) : (
                                      <span className="text-xs font-bold text-rose-400 flex items-center gap-1 mt-1">
                                        ✕ Avslaget (Ignoreras)
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* ===================================================================== */}
          {/* SEKTION 2: FÄLTFÖRSLAG PÅ BEFINTLIGA OBJEKT (/api/proposals)          */}
          {/* ===================================================================== */}
          {(sectionFilter === "ALL" || sectionFilter === "field") && (
            <section className="space-y-3.5">
              <div>
                <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                  <span className="text-emerald-400">✎</span>
                  <span>Fältförslag & Egenskapsberikning</span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700 text-slate-300">
                    {filteredFieldProposals.length} förslag
                  </span>
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Föreslagna metadatauppdateringar (SLO, teknisk skuld, TIME-åtgärd, GDPR m.m.) på existerande katalogobjekt.
                </p>
              </div>

              {filteredFieldProposals.length === 0 ? (
                <div className="p-8 text-center bg-slate-900/40 rounded-2xl border border-slate-800 text-slate-500 text-xs">
                  Inga fältförslag matchar det valda filtret.
                </div>
              ) : (
                filteredFieldProposals.map(prop => {
                  const isBusy = busyActionId === prop.id;
                  return (
                    <div
                      key={prop.id}
                      className={`p-4 rounded-2xl border transition-all ${
                        prop.status === "accepted"
                          ? "bg-emerald-950/20 border-emerald-500/30"
                          : prop.status === "rejected"
                          ? "bg-slate-950/40 border-slate-800 opacity-60"
                          : "bg-slate-900/90 border-slate-800 shadow-md hover:border-slate-700"
                      }`}
                    >
                      <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                        <div className="space-y-1.5 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-extrabold text-white text-sm">{prop.title}</span>
                            <span className="px-2 py-0.5 rounded-full bg-purple-950/80 border border-purple-500/40 text-purple-300 font-mono text-[9px] font-bold">
                              {prop.agentSource}
                            </span>
                            <span className="text-[10px] text-slate-500 font-mono">{prop.timestamp}</span>
                          </div>

                          <div className="flex items-center gap-2 text-xs text-slate-300 flex-wrap">
                            <span className="text-slate-500">Objekt:</span>
                            <strong className="text-white">{prop.targetEntity}</strong>
                            <span className="text-slate-500">({prop.targetType})</span>
                            <span className="text-slate-600">•</span>
                            <span className="text-slate-500">Fält:</span>
                            <strong className="text-purple-300 font-mono">{prop.field}</strong>
                            {prop.source && (
                              <>
                                <span className="text-slate-600">•</span>
                                <span className="text-[11px] text-slate-400 font-mono">Källa: {prop.source}</span>
                              </>
                            )}
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 mt-2 font-mono text-xs">
                            <div className="p-2 rounded-lg bg-rose-950/20 border border-rose-500/30 text-rose-300">
                              <span className="text-[9px] uppercase font-bold text-rose-500 block mb-0.5">
                                Tidigare värde
                              </span>
                              {prop.currentValue}
                            </div>
                            <div className="p-2 rounded-lg bg-emerald-950/20 border border-emerald-500/30 text-emerald-300">
                              <span className="text-[9px] uppercase font-bold text-emerald-500 block mb-0.5">
                                Föreslaget värde
                              </span>
                              {prop.proposedValue}
                            </div>
                          </div>

                          <p className="text-xs text-slate-400 mt-2 leading-relaxed bg-slate-950/50 p-2.5 rounded-xl border border-slate-800/80">
                            <strong className="text-slate-300">Motivering:</strong> {prop.rationale}
                          </p>
                        </div>

                        <div className="flex flex-col items-end gap-2 shrink-0 md:min-w-[155px]">
                          <div className="text-right">
                            <span className="text-[9px] text-slate-500 uppercase font-mono block">
                              Konfidensgrad
                            </span>
                            <span className="text-sm font-black font-mono text-emerald-400">
                              {prop.confidence}%
                            </span>
                          </div>

                          {prop.status === "pending" ? (
                            <div className="flex gap-2 w-full mt-2">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleFieldDecision(prop.id, "rejected")}
                                className="flex-1 py-1.5 px-3 bg-slate-800 hover:bg-rose-950 hover:text-rose-300 hover:border-rose-700/60 disabled:opacity-50 border border-slate-700 text-slate-300 font-bold rounded-lg text-xs transition-colors cursor-pointer"
                              >
                                Avvisa
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleFieldDecision(prop.id, "accepted")}
                                className="flex-1 py-1.5 px-3 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-extrabold rounded-lg text-xs transition-colors shadow-md shadow-emerald-600/20 cursor-pointer"
                              >
                                Godkänn
                              </button>
                            </div>
                          ) : prop.status === "accepted" ? (
                            <span className="text-xs font-bold text-emerald-400 flex items-center gap-1 mt-2">
                              ✓ Godkänt & Tillämpat
                            </span>
                          ) : (
                            <span className="text-xs font-bold text-slate-500 flex items-center gap-1 mt-2">
                              ✕ Avvisat
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </section>
          )}

          {/* ===================================================================== */}
          {/* SEKTION 3: IGNORERINGSLISTAN (AVSLAGNA FÖRSLAG / DEDUP-NYCKLAR)       */}
          {/* ===================================================================== */}
          {(sectionFilter === "ALL" || sectionFilter === "ignored") && (
            <section className="bg-slate-900/85 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
              <div className="p-4 bg-slate-950/70 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                    <span className="text-amber-400">⊘</span>
                    <span>Ignoreringslistan (Avslagna förslag)</span>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700 text-amber-300">
                      {ignoredKeys.length} blockerade nycklar
                    </span>
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    När ett strukturförslag avslås blockeras dess dedup-nyckel permanent så agenter inte skapar brus genom att föreslå samma sak på nytt. Du kan när som helst återställa en nyckel.
                  </p>
                </div>
              </div>

              <div className="p-4">
                {ignoredKeys.length === 0 ? (
                  <div className="p-6 text-center rounded-xl bg-slate-950/60 border border-slate-800 text-xs text-slate-500">
                    Ignoreringslistan är tom. Om du avslår ett strukturförslag eller en omgång läggs dess nyckel till här.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-800/70 border border-slate-800 rounded-xl overflow-hidden bg-slate-950/60">
                    {ignoredKeys.map(entry => {
                      const isBusy = busyActionId === `ignore-${entry.dedupKey}`;
                      return (
                        <div
                          key={entry.dedupKey}
                          className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-900/60 transition-colors"
                        >
                          <div className="space-y-1">
                            <div className="font-mono text-xs font-bold text-amber-300 break-all">
                              {entry.dedupKey}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              Avslagen av <strong className="text-slate-200">{entry.rejectedBy}</strong>{" "}
                              <span className="font-mono text-[10px] text-slate-500">
                                ({entry.rejectedAt ? entry.rejectedAt.slice(0, 16).replace("T", " ") : "okänd tid"})
                              </span>
                              {entry.reason && (
                                <span className="text-slate-300"> — {entry.reason}</span>
                              )}
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleRestoreIgnoredKey(entry.dedupKey)}
                            className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-purple-950/80 disabled:opacity-50 border border-purple-500/50 text-purple-300 text-xs font-extrabold transition-colors shrink-0 cursor-pointer"
                          >
                            ↺ Återställ ur ignoreringslista
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
