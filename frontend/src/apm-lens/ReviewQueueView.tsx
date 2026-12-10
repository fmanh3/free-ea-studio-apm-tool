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
}

export function ReviewQueueView({ onProposalAccepted }: { onProposalAccepted?: () => void }) {
  const [proposals, setProposals] = useState<AgentProposalItem[]>([]);
  const [filterStatus, setFilterStatus] = useState<"ALL" | "pending" | "accepted" | "rejected">("pending");
  const [loading, setLoading] = useState(true);

  const loadProposals = useCallback(async () => {
    try {
      const token = localStorage.getItem("labb_token") || "";
      const res = await fetch(getApiUrl("/api/proposals"), {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setProposals(data);
      }
    } catch (err) {
      console.error("Kunde inte hämta förslagskön:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProposals();
  }, [loadProposals]);

  const filtered = useMemo(() => {
    if (filterStatus === "ALL") return proposals;
    return proposals.filter(p => p.status === filterStatus);
  }, [proposals, filterStatus]);

  const pendingCount = useMemo(() => proposals.filter(p => p.status === "pending").length, [proposals]);

  const handleDecision = async (id: string, decision: "accepted" | "rejected") => {
    setProposals(prev => prev.map(p => (p.id === id ? { ...p, status: decision } : p)));
    try {
      const token = localStorage.getItem("labb_token") || "";
      const userRaw = localStorage.getItem("labb_user");
      const reviewerName = userRaw ? JSON.parse(userRaw).name : "Arkitekt";
      const res = await fetch(getApiUrl(`/api/proposals/${id}/decide`), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ decision, reviewerName })
      });
      if (res.ok) {
        const data = await res.json();
        if (data.proposal) {
          setProposals(prev => prev.map(p => (p.id === id ? data.proposal : p)));
        }
        if (decision === "accepted" && onProposalAccepted) {
          onProposalAccepted();
        }
      }
    } catch (err) {
      console.error("Kunde inte spara beslut för förslag:", err);
    }
  };

  return (
    <div className="space-y-6 animate-fadeIn font-sans">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-extrabold uppercase tracking-widest text-emerald-400 font-mono">
              Human-in-the-Loop Governance (Issue #23)
            </span>
            {pendingCount > 0 && (
              <span className="bg-amber-500 text-slate-950 font-extrabold text-[9px] px-2 py-0.5 rounded-full font-mono">
                {pendingCount} att granska
              </span>
            )}
          </div>
          <h2 className="text-xl font-extrabold text-white flex items-center gap-2 mt-1">
            🤖 Förslagsarbetsbänk & Granskningskö för AI-agenter
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Agenter upptäcker avvikelser och föreslår registerberikningar. Arkitekter fattar alltid slutgiltiga beslut innan ändringar appliceras.
          </p>
        </div>

        {/* Filter buttons */}
        <div className="flex items-center gap-1.5 bg-slate-900 p-1 rounded-xl border border-slate-800 text-xs">
          {[
            { id: "pending", label: "Väntande" },
            { id: "accepted", label: "Godkända" },
            { id: "rejected", label: "Avvisade" },
            { id: "ALL", label: "Alla" }
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setFilterStatus(tab.id as any)}
              className={`px-3 py-1.5 rounded-lg font-bold transition-all ${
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

      {/* Proposals List */}
      <div className="space-y-3.5">
        {loading ? (
          <div className="p-12 text-center bg-slate-900/40 rounded-2xl border border-slate-800 text-slate-400 text-xs">
            Läser in granskningskön från backend...
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center bg-slate-900/40 rounded-2xl border border-slate-800 text-slate-500 text-xs">
            Inga förslag matchar det valda filtret. Granskningskön är tom!
          </div>
        ) : (
          filtered.map(prop => (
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

                  <div className="flex items-center gap-2 text-xs text-slate-300">
                    <span className="text-slate-500">Objekt:</span>
                    <strong className="text-white">{prop.targetEntity}</strong>
                    <span className="text-slate-600">({prop.targetType})</span>
                    <span className="text-slate-600">•</span>
                    <span className="text-slate-500">Fält:</span>
                    <strong className="text-purple-300">{prop.field}</strong>
                  </div>

                  {/* Diff representation */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2 mt-2 font-mono text-xs">
                    <div className="p-2 rounded-lg bg-rose-950/20 border border-rose-500/30 text-rose-300">
                      <span className="text-[9px] uppercase font-bold text-rose-500 block mb-0.5">Tidigare värde</span>
                      {prop.currentValue}
                    </div>
                    <div className="p-2 rounded-lg bg-emerald-950/20 border border-emerald-500/30 text-emerald-300">
                      <span className="text-[9px] uppercase font-bold text-emerald-500 block mb-0.5">Föreslaget värde</span>
                      {prop.proposedValue}
                    </div>
                  </div>

                  <p className="text-xs text-slate-400 mt-2 leading-relaxed bg-slate-950/50 p-2.5 rounded-xl border border-slate-850">
                    <strong className="text-slate-300">Motivering:</strong> {prop.rationale}
                  </p>
                </div>

                {/* Actions and Confidence */}
                <div className="flex flex-col items-end gap-2 shrink-0 md:min-w-[140px]">
                  <div className="text-right">
                    <span className="text-[9px] text-slate-500 uppercase font-mono block">Konfidensgrad</span>
                    <span className="text-sm font-black font-mono text-emerald-400">{prop.confidence}%</span>
                  </div>

                  {prop.status === "pending" ? (
                    <div className="flex gap-2 w-full mt-2">
                      <button
                        onClick={() => handleDecision(prop.id, "rejected")}
                        className="flex-1 py-1.5 px-3 bg-slate-800 hover:bg-rose-950 hover:text-rose-300 hover:border-rose-700/60 border border-slate-700 text-slate-400 font-bold rounded-lg text-xs transition-colors"
                      >
                        Avvisa
                      </button>
                      <button
                        onClick={() => handleDecision(prop.id, "accepted")}
                        className="flex-1 py-1.5 px-3 bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold rounded-lg text-xs transition-colors shadow-md shadow-emerald-600/20"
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
          ))
        )}
      </div>
    </div>
  );
}
