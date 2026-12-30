import { useState, useMemo, useEffect } from "react";
import { getApiUrl } from "./apiClient";

export type ObsolescenceStatus = "EOL_PASSED" | "EOL_APPROACHING" | "SUPPORTED" | "UNKNOWN";

export interface ComponentLifecycleItem {
  id: string;
  name: string;
  category: "Runtime" | "Databas" | "Ramverk" | "Operativsystem";
  version: string;
  eolDate: string; // YYYY-MM-DD eller Okänd
  status: ObsolescenceStatus;
  affectedSystems: { id: string; name: string; type?: "Applikation" | "Service" }[];
  suggestedUpgrade: string;
}

function getStatusSelectClasses(status: ObsolescenceStatus): string {
  if (status === "EOL_PASSED") return "bg-rose-950 text-rose-300 border-rose-600";
  if (status === "EOL_APPROACHING") return "bg-amber-950 text-amber-300 border-amber-600";
  if (status === "UNKNOWN") return "bg-amber-950/70 text-amber-200 border-amber-500 border-dashed";
  return "bg-emerald-950 text-emerald-300 border-emerald-600";
}

export function ComponentObsolescenceView() {
  const [components, setComponents] = useState<ComponentLifecycleItem[]>([]);
  const [filterCategory, setFilterCategory] = useState<string>("ALL");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadObsolescence = async () => {
      try {
        const token = localStorage.getItem("labb_token") || "";
        const res = await fetch(getApiUrl("/api/portfolio/obsolescence"), {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.ok) {
          setComponents((await res.json()) as ComponentLifecycleItem[]);
        }
      } catch (err: unknown) {
        console.error("Kunde inte ladda EOL-komponenter:", err);
      } finally {
        setLoading(false);
      }
    };
    void loadObsolescence();
  }, []);

  const handleStatusChange = async (comp: ComponentLifecycleItem, status: ObsolescenceStatus) => {
    const updated = { ...comp, status };
    setComponents(prev => prev.map(c => (c.id === comp.id ? updated : c)));
    try {
      const token = localStorage.getItem("labb_token") || "";
      await fetch(getApiUrl("/api/portfolio/obsolescence"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(updated)
      });
    } catch (err: unknown) {
      console.error("Kunde inte uppdatera EOL-status:", err);
    }
  };

  const filtered = useMemo(() => {
    if (filterCategory === "ALL") return components;
    return components.filter(c => c.category === filterCategory);
  }, [components, filterCategory]);

  const stats = useMemo(() => {
    const eolPassed = components.filter(c => c.status === "EOL_PASSED").length;
    const eolApproaching = components.filter(c => c.status === "EOL_APPROACHING").length;
    const unknown = components.filter(c => c.status === "UNKNOWN").length;
    const supported = components.filter(c => c.status === "SUPPORTED").length;
    return { eolPassed, eolApproaching, unknown, supported };
  }, [components]);

  return (
    <div className="space-y-6 animate-fadeIn font-sans">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-rose-400 font-mono">
            Teknisk Livscykel &amp; Föråldring (Issue #25, #10 &amp; #347)
          </span>
          <h2 className="text-xl font-extrabold text-white flex items-center gap-2">
            ⚠️ Teknisk Föråldringsrisk (Obsolescence Risk, Okänd &amp; EOL)
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Kartläggning av End-of-Life-datum samt okända körda versioner för Applikation och Service.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-slate-400">Kategori:</span>
          <select
            aria-label="Filtrera komponentkategori"
            value={filterCategory}
            onChange={e => setFilterCategory(e.target.value)}
            className="bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white outline-none focus:border-rose-500 font-medium"
          >
            <option value="ALL">Alla kategorier</option>
            <option value="Runtime">Runtime</option>
            <option value="Databas">Databas</option>
            <option value="Ramverk">Ramverk</option>
            <option value="Operativsystem">Operativsystem</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="p-4 bg-slate-900/80 border border-rose-500/40 bg-rose-950/10 rounded-2xl shadow-sm">
          <span className="text-[10px] uppercase font-bold text-rose-400 block mb-1">Passerat EOL (Kritisk Risk)</span>
          <div className="text-2xl font-black text-rose-400 font-mono">{stats.eolPassed} komponenter</div>
          <span className="text-[10px] text-rose-500/80">Saknar säkerhetsuppdateringar och support</span>
        </div>

        <div className="p-4 bg-slate-900/80 border border-amber-500/40 bg-amber-950/10 rounded-2xl shadow-sm">
          <span className="text-[10px] uppercase font-bold text-amber-400 block mb-1">Närmar sig EOL (Inom 12 mån)</span>
          <div className="text-2xl font-black text-amber-400 font-mono">{stats.eolApproaching} komponenter</div>
          <span className="text-[10px] text-amber-500/80">Bör planeras för uppgradering i nästa omställningsbudget</span>
        </div>

        <div className="p-4 bg-slate-900/80 border border-amber-500/50 border-dashed bg-amber-950/15 rounded-2xl shadow-sm">
          <span className="text-[10px] uppercase font-bold text-amber-300 block mb-1">Okänd version / livscykel</span>
          <div className="text-2xl font-black text-amber-200 font-mono">{stats.unknown} komponenter</div>
          <span className="text-[10px] text-amber-300/80">Verifiering av körd version krävs (ej grön OK)</span>
        </div>

        <div className="p-4 bg-slate-900/80 border border-emerald-500/40 bg-emerald-950/10 rounded-2xl shadow-sm">
          <span className="text-[10px] uppercase font-bold text-emerald-400 block mb-1">Modern &amp; Understödd</span>
          <div className="text-2xl font-black text-emerald-400 font-mono">{stats.supported} komponenter</div>
          <span className="text-[10px] text-emerald-500/80">Följer gällande teknikstandarder</span>
        </div>
      </div>

      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        <div className="p-4 border-b border-slate-800 bg-slate-950/60 flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
            📦 Komponenter &amp; Drabbade System ({filtered.length})
          </h3>
          <span className="text-[10px] text-slate-500 font-mono">EOL- och Okänd-analys uppdateras kontinuerligt</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-950/40 text-slate-400 text-[10px] uppercase tracking-wider">
                <th className="p-3 font-bold">Komponent &amp; Version</th>
                <th className="p-3 font-bold">Kategori</th>
                <th className="p-3 font-bold">EOL-Datum</th>
                <th className="p-3 font-bold">Livscykelstatus</th>
                <th className="p-3 font-bold">Drabbade Objekt (App / Service)</th>
                <th className="p-3 font-bold">Rekommenderad Åtgärd</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {loading ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-400">Läser in livscykeldata...</td>
                </tr>
              ) : filtered.map(comp => (
                <tr key={comp.id} className="hover:bg-slate-800/30 transition-colors">
                  <td className="p-3">
                    <div className="font-bold text-white text-xs">{comp.name}</div>
                    <div className="text-[10px] font-mono text-purple-400 mt-0.5">
                      {comp.version === "Okänd" ? "Okänd version" : `v${comp.version}`}
                    </div>
                  </td>
                  <td className="p-3 text-slate-400 font-medium">{comp.category}</td>
                  <td className="p-3 font-mono font-bold text-slate-300">{comp.eolDate || "Okänd"}</td>
                  <td className="p-3">
                    <select
                      aria-label={`Livscykelstatus för ${comp.name}`}
                      value={comp.status}
                      onChange={e => void handleStatusChange(comp, e.target.value as ObsolescenceStatus)}
                      className={`px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase font-mono tracking-wider border cursor-pointer outline-none ${getStatusSelectClasses(
                        comp.status
                      )}`}
                    >
                      <option value="EOL_PASSED">Passerat EOL</option>
                      <option value="EOL_APPROACHING">Närmar sig EOL</option>
                      <option value="UNKNOWN">Okänd</option>
                      <option value="SUPPORTED">Aktiv Support</option>
                    </select>
                  </td>
                  <td className="p-3">
                    <div className="flex flex-col gap-1">
                      {comp.affectedSystems.map(sys => (
                        <span key={sys.id} className="font-bold text-white text-[11px] flex items-center gap-1.5">
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              comp.status === "UNKNOWN" ? "bg-amber-400" : "bg-rose-500"
                            }`}
                          />
                          {sys.type && (
                            <span className="px-1 py-0.2 rounded bg-slate-950 text-slate-300 border border-slate-700 font-mono text-[9px]">
                              {sys.type}
                            </span>
                          )}
                          <span>{sys.name}</span>
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="p-3 text-slate-300 text-[11px] leading-relaxed">
                    {comp.suggestedUpgrade}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
