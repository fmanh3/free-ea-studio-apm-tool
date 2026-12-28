import {
  AlertTriangle,
  ClipboardList,
  Columns,
  GitBranch,
  Layers,
  MapIcon,
  Search,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Zap
} from "./ApmIcons";
import type { ApmLensTabId } from "./apmQuestionsCatalog";

interface ApmLensSidebarProps {
  activeTab: ApmLensTabId;
  onSelectTab: (tab: ApmLensTabId, defaultQuestion?: string) => void;
}

export function ApmLensSidebar({ activeTab, onSelectTab }: ApmLensSidebarProps) {
  return (
    <aside className="w-64 bg-slate-900 border-r border-slate-800 p-4 flex flex-col gap-2">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 px-2 mb-2">Frågestyrda Domäner</h2>

      <button
        onClick={() => onSelectTab("seams", "SÖM-01")}
        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
          activeTab === "seams"
            ? "bg-purple-600/20 text-purple-300 border border-purple-500/30 shadow-sm"
            : "text-slate-400 hover:bg-slate-800/50 hover:text-slate-200"
        }`}
      >
        <GitBranch className="w-4 h-4 text-purple-400" />
        <span className="flex-1 text-left font-bold text-purple-300">Sömmar & Skjuvning</span>
        <span className="bg-purple-500 text-white text-[9px] font-extrabold px-1.5 py-0.5 rounded-full uppercase tracking-wider">Söm</span>
      </button>

      <button
        onClick={() => onSelectTab("explorer")}
        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
          activeTab === "explorer"
            ? "bg-cyan-600/20 text-cyan-300 border border-cyan-500/30 shadow-sm"
            : "text-slate-400 hover:bg-slate-800/50 hover:text-slate-200"
        }`}
      >
        <Search className="w-4 h-4 text-cyan-400" />
        <span className="flex-1 text-left font-bold text-cyan-300">Objekt-Explorer</span>
        <span className="bg-cyan-500 text-slate-950 text-[9px] font-extrabold px-1.5 py-0.5 rounded-full uppercase tracking-wider">Sök</span>
      </button>

      <button
        onClick={() => onSelectTab("catalog", "CAT-01")}
        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
          activeTab === "catalog"
            ? "bg-purple-600/20 text-purple-300 border border-purple-500/30 shadow-sm"
            : "text-slate-400 hover:bg-slate-800/50 hover:text-slate-200"
        }`}
      >
        <ClipboardList className="w-4 h-4 text-purple-400" />
        <span className="flex-1 text-left font-bold text-purple-300">EA Asset Catalog</span>
        <span className="bg-purple-500 text-white text-[9px] font-extrabold px-1.5 py-0.5 rounded-full uppercase tracking-wider">CRUD</span>
      </button>

      <button
        onClick={() => onSelectTab("lifecycle", "A1-13")}
        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
          activeTab === "lifecycle"
            ? "bg-purple-600/20 text-purple-300 border border-purple-500/30 shadow-sm"
            : "text-slate-400 hover:bg-slate-800/50 hover:text-slate-200"
        }`}
      >
        <TrendingUp className="w-4 h-4" />
        <span>Livscykel & Portfölj</span>
      </button>

      <button
        onClick={() => onSelectTab("scenarios", "S1-01")}
        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
          activeTab === "scenarios"
            ? "bg-purple-600/20 text-purple-300 border border-purple-500/30 shadow-sm"
            : "text-slate-400 hover:bg-slate-800/50 hover:text-slate-200"
        }`}
      >
        <Columns className="w-4 h-4" />
        <span>Transitioner & Scenarier</span>
      </button>

      <button
        onClick={() => onSelectTab("wardley", "SÖM-01")}
        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
          activeTab === "wardley"
            ? "bg-purple-600/20 text-purple-300 border border-purple-500/30 shadow-sm"
            : "text-slate-400 hover:bg-slate-800/50 hover:text-slate-200"
        }`}
      >
        <MapIcon className="w-4 h-4 text-purple-400" />
        <span className="flex-1 text-left font-bold text-purple-300">Wardley-diagram</span>
        <span className="bg-purple-500 text-white text-[9px] font-extrabold px-1.5 py-0.5 rounded-full uppercase tracking-wider">Map</span>
      </button>

      <button
        onClick={() => onSelectTab("replacement")}
        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
          activeTab === "replacement"
            ? "bg-purple-600/20 text-purple-300 border border-purple-500/30 shadow-sm"
            : "text-slate-400 hover:bg-slate-800/50 hover:text-slate-200"
        }`}
      >
        <Columns className="w-4 h-4 text-purple-400" />
        <span className="flex-1 text-left font-bold text-purple-300">Ersättning & TCO</span>
        <span className="bg-purple-500 text-white text-[9px] font-extrabold px-1.5 py-0.5 rounded-full uppercase tracking-wider">TCO</span>
      </button>

      <button
        onClick={() => onSelectTab("classification")}
        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
          activeTab === "classification"
            ? "bg-sky-600/20 text-sky-300 border border-sky-500/30 shadow-sm"
            : "text-slate-400 hover:bg-slate-800/50 hover:text-slate-200"
        }`}
      >
        <ShieldCheck className="w-4 h-4 text-sky-400" />
        <span className="flex-1 text-left font-bold text-sky-300">Dataklassning & GDPR</span>
        <span className="bg-sky-500 text-white text-[9px] font-extrabold px-1.5 py-0.5 rounded-full uppercase tracking-wider">GDPR</span>
      </button>

      <button
        onClick={() => onSelectTab("data_quality")}
        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
          activeTab === "data_quality"
            ? "bg-emerald-600/20 text-emerald-300 border border-emerald-500/30 shadow-sm"
            : "text-slate-400 hover:bg-slate-800/50 hover:text-slate-200"
        }`}
      >
        <ClipboardList className="w-4 h-4 text-emerald-400" />
        <span className="flex-1 text-left font-bold text-emerald-300">Kända Brister &amp; Frågor</span>
        <span className="bg-emerald-500 text-slate-950 text-[9px] font-extrabold px-1.5 py-0.5 rounded-full uppercase tracking-wider">Brister</span>
      </button>

      <button
        onClick={() => onSelectTab("capabilities", "A4-01")}
        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
          activeTab === "capabilities"
            ? "bg-fuchsia-600/20 text-fuchsia-300 border border-fuchsia-500/30 shadow-sm"
            : "text-slate-400 hover:bg-slate-800/50 hover:text-slate-200"
        }`}
      >
        <Layers className="w-4 h-4 text-fuchsia-400" />
        <span className="flex-1 text-left font-bold text-fuchsia-300">Förmågekarta (A4)</span>
        <span className="bg-fuchsia-500 text-slate-950 text-[9px] font-extrabold px-1.5 py-0.5 rounded-full uppercase tracking-wider">A4</span>
      </button>

      <button
        onClick={() => onSelectTab("product_domains")}
        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
          activeTab === "product_domains"
            ? "bg-sky-600/20 text-sky-300 border border-sky-500/30 shadow-sm"
            : "text-slate-400 hover:bg-slate-800/50 hover:text-slate-200"
        }`}
      >
        <Layers className="w-4 h-4 text-sky-400" />
        <span className="flex-1 text-left font-bold text-sky-300">Produktområden (A8)</span>
        <span className="bg-sky-500 text-slate-950 text-[9px] font-extrabold px-1.5 py-0.5 rounded-full uppercase tracking-wider">Domän</span>
      </button>

      <button
        onClick={() => onSelectTab("matrices")}
        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
          activeTab === "matrices"
            ? "bg-purple-600/20 text-purple-300 border border-purple-500/30 shadow-sm"
            : "text-slate-400 hover:bg-slate-800/50 hover:text-slate-200"
        }`}
      >
        <Columns className="w-4 h-4 text-purple-400" />
        <span className="flex-1 text-left font-bold text-purple-300">Matrismotor & S/L/Ä</span>
        <span className="bg-purple-500 text-white text-[9px] font-extrabold px-1.5 py-0.5 rounded-full uppercase tracking-wider">Matris</span>
      </button>

      <button
        onClick={() => onSelectTab("obsolescence")}
        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
          activeTab === "obsolescence"
            ? "bg-amber-600/20 text-amber-300 border border-amber-500/30 shadow-sm"
            : "text-slate-400 hover:bg-slate-800/50 hover:text-slate-200"
        }`}
      >
        <AlertTriangle className="w-4 h-4 text-amber-400" />
        <span className="flex-1 text-left font-bold text-amber-300">Livscykelhorisont (EOL)</span>
        <span className="bg-amber-500 text-slate-950 text-[9px] font-extrabold px-1.5 py-0.5 rounded-full uppercase tracking-wider">24m</span>
      </button>

      <button
        onClick={() => onSelectTab("stewardship")}
        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
          activeTab === "stewardship"
            ? "bg-teal-600/20 text-teal-300 border border-teal-500/30 shadow-sm"
            : "text-slate-400 hover:bg-slate-800/50 hover:text-slate-200"
        }`}
      >
        <ShieldCheck className="w-4 h-4 text-teal-400" />
        <span className="flex-1 text-left font-bold text-teal-300">Min förvaltning & Sigill</span>
        <span className="bg-teal-500 text-slate-950 text-[9px] font-extrabold px-1.5 py-0.5 rounded-full uppercase tracking-wider">Sigill</span>
      </button>

      <button
        onClick={() => onSelectTab("initiatives_zon4")}
        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
          activeTab === "initiatives_zon4"
            ? "bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 shadow-sm"
            : "text-slate-400 hover:bg-slate-800/50 hover:text-slate-200"
        }`}
      >
        <GitBranch className="w-4 h-4 text-indigo-400" />
        <span className="flex-1 text-left font-bold text-indigo-300">Initiativ &amp; Krav (Zon 4)</span>
        <span className="bg-indigo-500 text-white text-[9px] font-extrabold px-1.5 py-0.5 rounded-full uppercase tracking-wider">P25</span>
      </button>

      <button
        onClick={() => onSelectTab("review_queue")}
        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
          activeTab === "review_queue"
            ? "bg-emerald-600/20 text-emerald-300 border border-emerald-500/30 shadow-sm"
            : "text-slate-400 hover:bg-slate-800/50 hover:text-slate-200"
        }`}
      >
        <Sparkles className="w-4 h-4 text-emerald-400" />
        <span className="flex-1 text-left font-bold text-emerald-300">Granskningskö</span>
        <span className="bg-amber-500 text-slate-950 text-[9px] font-extrabold px-1.5 py-0.5 rounded-full uppercase tracking-wider font-mono">Agent</span>
      </button>

      <div className="mt-auto border-t border-slate-800 pt-4 px-2">
        <div className="bg-slate-950 p-3 rounded-lg border border-slate-800 text-[11px] text-slate-400">
          <span className="font-bold text-slate-200 block mb-1 flex items-center gap-1">
            <Zap className="w-3.5 h-3.5 text-yellow-400" />
            Renodlad Metamodell (1A/1B)
          </span>
          • 11 Maskinspårbara Objekttyper<br />
          • Polymorf Skjuvning &amp; Glidlager<br />
          • Kvalitetssigill &amp; Uppåthärledning
        </div>
      </div>
    </aside>
  );
}
