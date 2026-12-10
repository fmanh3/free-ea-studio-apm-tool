import { useState, useMemo, useEffect } from "react";

const getApiUrl = (path: string) => {
  const isDev = window.location.hostname === "localhost" && window.location.port !== "8080";
  return `${isDev ? "http://localhost:8080" : ""}${path}`;
};

export interface SystemConsolidationCandidate {
  id: string;
  targetId?: string;
  name: string;
  domain: string;
  currentCost: number; // TCO tusen SEK / år
  techDebtYears: number; // Teknisk skuld / tempo
  criticality: "Critical" | "High" | "Medium" | "Low";
  replacementSystemId?: string;
  replacementSystemName?: string;
  targetCost: number; // TCO efter ersättning
  status: "Analyseras" | "Beslutad" | "Ersatt";
  rationale: string;
}

export function ReplacementAnalysisView() {
  const [candidates, setCandidates] = useState<SystemConsolidationCandidate[]>([]);
  const [filterDomain, setFilterDomain] = useState<string>("ALL");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadCandidates = async () => {
      try {
        const token = localStorage.getItem("labb_token") || "";
        const res = await fetch(getApiUrl("/api/portfolio/replacements"), {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.ok) {
          setCandidates(await res.json());
        }
      } catch (err) {
        console.error("Kunde inte ladda ersättningskandidater:", err);
      } finally {
        setLoading(false);
      }
    };
    loadCandidates();
  }, []);

  const filtered = useMemo(() => {
    if (filterDomain === "ALL") return candidates;
    return candidates.filter(c => c.domain === filterDomain);
  }, [candidates, filterDomain]);

  // Financial and Risk summary
  const totals = useMemo(() => {
    const currentTco = filtered.reduce((acc, c) => acc + c.currentCost, 0);
    const targetTco = filtered.reduce((acc, c) => acc + c.targetCost, 0);
    const savings = currentTco - targetTco;
    const avgDebtYears = filtered.length ? (filtered.reduce((acc, c) => acc + c.techDebtYears, 0) / filtered.length).toFixed(1) : 0;
    return { currentTco, targetTco, savings, avgDebtYears };
  }, [filtered]);

  const handleUpdateStatus = async (id: string, status: "Analyseras" | "Beslutad" | "Ersatt") => {
    const target = candidates.find(c => c.id === id);
    setCandidates(prev => prev.map(c => (c.id === id ? { ...c, status } : c)));
    if (!target) return;
    try {
      const token = localStorage.getItem("labb_token") || "";
      await fetch(getApiUrl("/api/portfolio/replacements"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ ...target, status })
      });
    } catch (err) {
      console.error("Kunde inte spara ersättningsstatus:", err);
    }
  };

  return (
    <div className="space-y-6 animate-fadeIn font-sans">
      {/* Header and Filter */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-purple-400 font-mono">
            APM Portfolio Optimization (Issue #20)
          </span>
          <h2 className="text-xl font-extrabold text-white flex items-center gap-2">
            🔄 Ersättnings- & Konsolideringsanalys (Replacement Analysis)
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Kartlägg duplicerade system och beräkna kostnadsbesparingar och riskminskning vid konsolidering till modern målbild.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-slate-400">Domän:</span>
          <select
            value={filterDomain}
            onChange={e => setFilterDomain(e.target.value)}
            className="bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white outline-none focus:border-purple-500 font-medium"
          >
            <option value="ALL">Alla domäner</option>
            <option value="Ekonomi & Bokföring">Ekonomi & Bokföring</option>
            <option value="Kund & Marknad">Kund & Marknad</option>
            <option value="Självbetjäning">Självbetjäning</option>
          </select>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="p-4 bg-slate-900/80 border border-slate-800 rounded-2xl shadow-sm">
          <span className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Nuvarande TCO</span>
          <div className="text-2xl font-black text-rose-400 font-mono">{totals.currentTco.toLocaleString("sv-SE")} kSEK</div>
          <span className="text-[10px] text-slate-500">Årlig driftkostnad före konsolidering</span>
        </div>

        <div className="p-4 bg-slate-900/80 border border-slate-800 rounded-2xl shadow-sm">
          <span className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Målarkitektur TCO</span>
          <div className="text-2xl font-black text-sky-400 font-mono">{totals.targetTco.toLocaleString("sv-SE")} kSEK</div>
          <span className="text-[10px] text-slate-500">Beräknad måldriftkostnad</span>
        </div>

        <div className="p-4 bg-slate-900/80 border border-emerald-500/30 bg-emerald-950/10 rounded-2xl shadow-sm">
          <span className="text-[10px] uppercase font-bold text-emerald-400 block mb-1">Årlig Besparing (ROI)</span>
          <div className="text-2xl font-black text-emerald-400 font-mono">+{totals.savings.toLocaleString("sv-SE")} kSEK</div>
          <span className="text-[10px] text-emerald-500/80">Frigjorda medel per år</span>
        </div>

        <div className="p-4 bg-slate-900/80 border border-slate-800 rounded-2xl shadow-sm">
          <span className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Medel Teknisk Skuld</span>
          <div className="text-2xl font-black text-amber-400 font-mono">{totals.avgDebtYears} år</div>
          <span className="text-[10px] text-slate-500">Genomsnittlig livslängd utöver EOL</span>
        </div>
      </div>

      {/* Candidates Table */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        <div className="p-4 border-b border-slate-800 bg-slate-950/60 flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
            📋 Identifierade Ersättningskandidater ({filtered.length})
          </h3>
          <span className="text-[10px] text-slate-500 font-mono">Status uppdateras i realtid</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-950/40 text-slate-400 text-[10px] uppercase tracking-wider">
                <th className="p-3 font-bold">System som utgår (Legacy)</th>
                <th className="p-3 font-bold">Ersätts av (Målbild)</th>
                <th className="p-3 font-bold">Domän</th>
                <th className="p-3 font-bold text-right">Nuvarande TCO</th>
                <th className="p-3 font-bold text-right">Mål TCO</th>
                <th className="p-3 font-bold text-right">Besparing</th>
                <th className="p-3 font-bold text-center">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {loading ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-400">Läser in konsolideringsanalys...</td>
                </tr>
              ) : filtered.map(cand => {
                const diff = cand.currentCost - cand.targetCost;
                return (
                  <tr key={cand.id} className="hover:bg-slate-800/30 transition-colors">
                    <td className="p-3">
                      <div className="font-bold text-white text-xs">{cand.name}</div>
                      <div className="text-[10px] text-slate-500 mt-0.5 line-clamp-1">{cand.rationale}</div>
                    </td>
                    <td className="p-3">
                      <div className="font-bold text-purple-300 flex items-center gap-1.5">
                        <span className="text-slate-500">&rarr;</span>
                        {cand.replacementSystemName || "Ej angivet"}
                      </div>
                    </td>
                    <td className="p-3 text-slate-400 font-medium">{cand.domain}</td>
                    <td className="p-3 text-right font-mono text-rose-400">{cand.currentCost.toLocaleString("sv-SE")} k</td>
                    <td className="p-3 text-right font-mono text-sky-400">{cand.targetCost.toLocaleString("sv-SE")} k</td>
                    <td className="p-3 text-right font-mono font-bold text-emerald-400">+{diff.toLocaleString("sv-SE")} k</td>
                    <td className="p-3 text-center">
                      <select
                        value={cand.status}
                        onChange={e => handleUpdateStatus(cand.id, e.target.value as any)}
                        className={`text-[10px] font-bold rounded px-2 py-1 border outline-none cursor-pointer ${
                          cand.status === "Ersatt"
                            ? "bg-emerald-950 text-emerald-300 border-emerald-700/60"
                            : cand.status === "Beslutad"
                            ? "bg-purple-950 text-purple-300 border-purple-700/60"
                            : "bg-amber-950 text-amber-300 border-amber-700/60"
                        }`}
                      >
                        <option value="Analyseras">Analyseras</option>
                        <option value="Beslutad">Beslutad</option>
                        <option value="Ersatt">Ersatt</option>
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
