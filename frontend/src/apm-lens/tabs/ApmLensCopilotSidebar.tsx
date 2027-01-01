import { GitBranch, Layers, Play, Sparkles, Zap } from "../ApmIcons";
import type { CopilotMessage } from "../apmQuestionsCatalog";

interface ApmLensCopilotSidebarProps {
  chatHistory: CopilotMessage[];
  copilotQuery: string;
  onChangeCopilotQuery: (val: string) => void;
  onPresetQuery: (prompt: string, queryStr: string) => Promise<void>;
  onClose?: () => void;
}

export function ApmLensCopilotSidebar({
  chatHistory,
  copilotQuery,
  onChangeCopilotQuery,
  onPresetQuery,
  onClose
}: ApmLensCopilotSidebarProps) {
  return (
    <aside data-testid="apm-copilot-sidebar" className="w-80 shrink-0 bg-slate-900 border-l border-slate-800 flex flex-col">
      <div className="p-4 border-b border-slate-800 bg-slate-950 flex items-center justify-between shadow-sm gap-2">
        <span className="text-sm font-bold text-white flex items-center gap-1.5">
          <Sparkles className="w-4 h-4 text-purple-400" />
          Arkitektur-Copilot
        </span>
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] bg-purple-500/10 border border-purple-500/20 text-purple-400 px-2 py-0.5 rounded-full font-mono flex items-center gap-1">
            <Zap className="w-2.5 h-2.5 text-yellow-400" /> Hybrid Mode
          </span>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Stäng Arkitektur-Copilot"
              className="px-1.5 py-0.5 rounded text-xs text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            >
              ✕
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 p-4 overflow-y-auto space-y-4 text-xs">
        {chatHistory.map((chat, idx) => (
          <div
            key={idx}
            className={`p-3 rounded-lg border ${
              chat.sender === "user"
                ? "bg-slate-950 border-slate-800 ml-6 text-slate-200"
                : "bg-purple-950/15 border-purple-500/20 mr-6 text-slate-300"
            }`}
          >
            <div className="font-bold mb-1 text-[10px] text-slate-500">
              {chat.sender === "user" ? "Du" : "AURA AI AGENT"}
            </div>
            <div className="leading-relaxed">{chat.text}</div>
            {chat.query && (
              <pre className="mt-2 p-2 bg-slate-950/90 rounded border border-slate-800 font-mono text-[9px] text-emerald-400 overflow-x-auto">
                {chat.query}
              </pre>
            )}
          </div>
        ))}
      </div>

      <div className="p-3 bg-slate-950 border-t border-slate-800 space-y-1.5">
        <div className="text-[9px] font-bold text-slate-500 uppercase tracking-wider mb-1 px-1">Snabbfrågor till AI-Agenten</div>

        <button
          onClick={() =>
            void onPresetQuery(
              "Identifiera rödskjuvade sömmar (S > S_max).",
              "MATCH (a:Applikation)-[r:INTEGRATES]->(b:Applikation)\nWITH a, b, r, abs(log10(a.tempo) - log10(b.tempo)) AS delta\nWITH a, b, r, delta, r.coupling * delta AS shear\nWHERE shear > 0.35\nRETURN a.name, b.name, delta, r.coupling, shear"
            )
          }
          className="w-full text-left bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white p-2 rounded text-[10px] font-medium border border-slate-800 transition-colors flex items-center gap-1.5"
        >
          <GitBranch className="w-3.5 h-3.5 text-purple-400" />
          <span>Sök efter kritiska skjuvsömmar?</span>
        </button>

        <button
          onClick={() =>
            void onPresetQuery(
              "Sök efter dolda bimodala system (Klyvningskandidater).",
              "MATCH (a:Applikation) WHERE a.name CONTAINS 'Billing' RETURN a.name, 'Bimodal (vecka vs årsvisa ändringar) -> Rekommenderat: Klyv nod'"
            )
          }
          className="w-full text-left bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white p-2 rounded text-[10px] font-medium border border-slate-800 transition-colors flex items-center gap-1.5"
        >
          <Layers className="w-3.5 h-3.5 text-purple-400" />
          <span>Sök efter klyvningskandidater?</span>
        </button>
      </div>

      <form
        onSubmit={e => {
          e.preventDefault();
          if (!copilotQuery.trim()) return;
          void onPresetQuery(copilotQuery, `MATCH (n) WHERE n.name CONTAINS "${copilotQuery}" RETURN n LIMIT 10`);
          onChangeCopilotQuery("");
        }}
        className="p-3 border-t border-slate-800 bg-slate-950 flex gap-2"
      >
        <input
          type="text"
          placeholder="Skriv din fråga..."
          value={copilotQuery}
          onChange={e => onChangeCopilotQuery(e.target.value)}
          className="flex-1 bg-slate-900 border border-slate-800 text-xs text-slate-200 rounded-lg p-2 outline-none focus:border-purple-500 placeholder-slate-500"
        />
        <button
          type="submit"
          className="bg-purple-600 hover:bg-purple-500 text-white p-2 rounded-lg transition-colors flex items-center justify-center shadow-md shadow-purple-600/15"
        >
          <Play className="w-3 h-3 fill-current text-white" />
        </button>
      </form>
    </aside>
  );
}
