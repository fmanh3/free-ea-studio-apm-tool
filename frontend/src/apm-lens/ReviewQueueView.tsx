import { useState, useMemo, useEffect, useCallback } from "react";
import { useAuthPermissions } from "../auth/authPermissionsHook";
import { getApiUrl } from "./apiClient";
import {
  type AgentProposalItem,
  type StructuralProposalKind,
  type StructuralProposalRecord,
  type IgnoredProposalKeyEntry,
  type StructuralProposalBatch
} from "./review/reviewTypes";
import { StructuralProposalBatchesSection } from "./review/StructuralProposalBatchesSection";
import { FieldProposalsAndIgnoredSection } from "./review/FieldProposalsAndIgnoredSection";

export type {
  AgentProposalItem,
  StructuralProposalKind,
  StructuralProposalRecord,
  IgnoredProposalKeyEntry
};

export function ReviewQueueView({ onProposalAccepted }: { onProposalAccepted?: () => void }) {
  const { canGovernApm } = useAuthPermissions();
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
    const map = new Map<string, StructuralProposalBatch>();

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
      const comment = reviewComment.trim() || undefined;
      const res = await fetch(getApiUrl(`/api/proposals/${encodeURIComponent(id)}/decide`), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ decision, comment })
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
        const body = await res.json().catch(() => ({}));
        setErrorMsg(body.error || `Beslut misslyckades (HTTP ${res.status})`);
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
      const comment = reviewComment.trim() || undefined;
      const res = await fetch(
        getApiUrl(`/api/structural-proposals/${encodeURIComponent(id)}/decide`),
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({ decision, comment })
        }
      );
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
          body: JSON.stringify({ decision, comment })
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
            {
              id: "structural",
              label: `Strukturförslag i omgångar (${filteredStructuralProposals.length})`
            },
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
          <label
            htmlFor="review-comment-input"
            className="text-[10px] uppercase font-bold text-slate-400 whitespace-nowrap font-mono"
          >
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
          {(sectionFilter === "ALL" || sectionFilter === "structural") && (
            <StructuralProposalBatchesSection
              structuralBatches={structuralBatches}
              totalFilteredCount={filteredStructuralProposals.length}
              filterStatus={filterStatus}
              busyActionId={busyActionId}
              canGovern={canGovernApm}
              onBatchDecision={handleBatchDecision}
              onStructuralDecision={handleStructuralDecision}
            />
          )}

          <FieldProposalsAndIgnoredSection
            showField={sectionFilter === "ALL" || sectionFilter === "field"}
            showIgnored={sectionFilter === "ALL" || sectionFilter === "ignored"}
            filteredFieldProposals={filteredFieldProposals}
            ignoredKeys={ignoredKeys}
            busyActionId={busyActionId}
            canGovern={canGovernApm}
            onFieldDecision={handleFieldDecision}
            onRestoreIgnoredKey={handleRestoreIgnoredKey}
          />
        </>
      )}
    </div>
  );
}
