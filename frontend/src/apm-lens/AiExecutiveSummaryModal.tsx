import { useState, useMemo, useCallback } from "react";
import { getApiUrl } from "./apiClient";

interface SummaryAffectedItem {
  id?: string;
  name?: string;
}

interface SummaryAlternativeItem {
  name?: string;
  description?: string;
  isApproved?: boolean;
  isRecommended?: boolean;
}

interface SummaryDecisionItem {
  title?: string;
  status?: string;
  alternatives?: SummaryAlternativeItem[];
}

interface SummaryScenarioData {
  affectedSystems?: Array<string | SummaryAffectedItem>;
  decisions?: SummaryDecisionItem[];
  background?: string;
}

interface SummaryNodeData {
  id: string;
  name?: string;
  criticality?: string;
  techDebt?: string;
}

export function AiExecutiveSummaryModal({
  isOpen,
  onClose,
  scenarioTitle = "Arkitekturscenario",
  scenario,
  nodes = [],
  edges = []
}: {
  isOpen: boolean;
  onClose: () => void;
  scenarioTitle?: string;
  scenario?: SummaryScenarioData;
  nodes?: SummaryNodeData[];
  edges?: unknown[];
}) {
  const [copied, setCopied] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [aiNarrative, setAiNarrative] = useState<string | null>(null);
  const [generatedDate] = useState(() => new Date().toLocaleDateString("sv-SE"));

  const summaryStats = useMemo(() => {
    const affectedItems = scenario?.affectedSystems || [];
    const affectedIds = new Set<string>(
      affectedItems
        .map(s => (typeof s === "string" ? s : s.id))
        .filter((id): id is string => Boolean(id))
    );
    const affectedNames = new Set<string>(
      affectedItems
        .map(s => (typeof s === "string" ? s : s.name))
        .filter((name): name is string => Boolean(name))
    );
    const affectedNodes = nodes.filter(n => affectedIds.has(n.id) || (n.name ? affectedNames.has(n.name) : false));
    const criticalCount = affectedNodes.filter(n => n.criticality === "Critical").length;
    const highDebtCount = affectedNodes.filter(n => n.techDebt === "High").length;
    const decision = scenario?.decisions?.[0];
    const approvedAlt = decision?.alternatives?.find(a => a.isApproved) || decision?.alternatives?.find(a => a.isRecommended) || decision?.alternatives?.[0];
    return {
      totalNodes: nodes.length,
      totalEdges: edges.length,
      affectedCount: affectedNodes.length || (scenario?.affectedSystems?.length || 0),
      criticalCount,
      highDebtCount,
      decisionTitle: decision?.title || "Arkitekturbeslut",
      decisionStatus: decision?.status || "Under utredning",
      chosenAltName: approvedAlt?.name || "Ej beslutat",
      chosenAltDesc: approvedAlt?.description || scenario?.background || "Ingen beskrivning tillgänglig."
    };
  }, [scenario, nodes, edges]);

  const reportMarkdown = useMemo(() => `# Arkitektur-Beslutsunderlag (Executive Decision Summary)
## Initiativ: ${scenarioTitle}
**Datum:** ${generatedDate}
**Författare:** AI Enterprise Architect & EA Governance

---

### 1. Bakgrund & Landskapspåverkan
- **Berörda system i grafen:** ${summaryStats.affectedCount} st (${summaryStats.criticalCount} kritiska, ${summaryStats.highDebtCount} med hög teknisk skuld)
- **Totalt arkitekturlandskap:** ${summaryStats.totalNodes} noder och ${summaryStats.totalEdges} relationer
- **Kontext:** ${scenario?.background || "Portföljanalys baserad på aktuell graf i APM Lens."}

### 2. Utvärderat Arkitekturbeslut (${summaryStats.decisionStatus})
- **Beslutsfråga:** ${summaryStats.decisionTitle}
- **Rekommenderat / valt vägval:** ${summaryStats.chosenAltName}
- **Beskrivning:** ${summaryStats.chosenAltDesc}

${aiNarrative ? `### 3. AI-Syntes (AURA / Vertex AI)\n${aiNarrative}\n` : ""}
`, [scenarioTitle, generatedDate, summaryStats, scenario, aiNarrative]);

  const handleCopyMarkdown = () => {
    navigator.clipboard.writeText(reportMarkdown);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleRegenerate = useCallback(async () => {
    setIsGenerating(true);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const res = await fetch(getApiUrl("/api/copilot/chat"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          message: `Sammanfatta beslutsunderlag för initiativet "${scenarioTitle}". Beslut: ${summaryStats.decisionTitle}, Vägval: ${summaryStats.chosenAltName}. Berörda system: ${summaryStats.affectedCount}. Ge en koncis ledningsrekommendation.`
        })
      });
      if (res.ok) {
        const data = await res.json();
        setAiNarrative(data.response || null);
      }
    } catch (err) {
      console.error("Kunde inte generera AI-sammanfattning:", err);
    } finally {
      setIsGenerating(false);
    }
  }, [scenarioTitle, summaryStats]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-3xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden font-sans">
        {/* Header */}
        <div className="p-4 border-b border-slate-800 flex items-center justify-between bg-slate-950">
          <div>
            <span className="text-[10px] font-extrabold uppercase tracking-widest text-purple-400 font-mono">
              AI Decision Support & Governance (Issue #27, #12, #13)
            </span>
            <h2 className="text-base font-extrabold text-white flex items-center gap-2">
              ✨ AI-Genererat Beslutsunderlag (Executive Summary)
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors text-sm font-bold"
          >
            ✕ Stäng
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs text-slate-300 leading-relaxed">
          {isGenerating ? (
            <div className="py-20 text-center space-y-3">
              <div className="w-8 h-8 rounded-full border-2 border-purple-500 border-t-transparent animate-spin mx-auto" />
              <p className="text-slate-400 text-xs">Vertex AI syntetiserar registergrafer, TCO och ADR-beslut...</p>
            </div>
          ) : (
            <>
              {/* Executive Hero */}
              <div className="p-4 bg-purple-950/20 border border-purple-500/30 rounded-xl space-y-2">
                <span className="text-[9px] uppercase font-mono font-bold text-purple-400 tracking-wider">
                  Strategiskt Initiativ
                </span>
                <h3 className="text-sm font-black text-white">{scenarioTitle}</h3>
                <p className="text-[11px] text-slate-300">
                  Syntetiserat beslutsunderlag baserat på live-grafer i APM Lens, genomförda Blast Radius-analyser och kostnadsmodeller.
                </p>
              </div>

              {/* Section 1: Graph Impact */}
              <div className="p-4 bg-slate-950/60 border border-slate-800 rounded-xl space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="font-extrabold text-white text-xs flex items-center gap-1.5">
                    🎯 Landskapspåverkan (Live från grafen)
                  </h4>
                  <span className="text-[9px] font-mono text-purple-400">{summaryStats.totalNodes} noder / {summaryStats.totalEdges} relationer</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1 text-[11px]">
                  <div className="p-2.5 bg-slate-900/80 rounded-lg border border-slate-800">
                    <span className="font-bold text-white block mb-0.5">Berörda system</span>
                    <span className="text-purple-300 font-mono font-bold">{summaryStats.affectedCount} st</span>
                  </div>
                  <div className="p-2.5 bg-slate-900/80 rounded-lg border border-slate-800">
                    <span className="font-bold text-white block mb-0.5">Kritiska noder</span>
                    <span className="text-rose-400 font-mono font-bold">{summaryStats.criticalCount} st</span>
                  </div>
                  <div className="p-2.5 bg-slate-900/80 rounded-lg border border-slate-800">
                    <span className="font-bold text-white block mb-0.5">Hög teknisk skuld</span>
                    <span className="text-amber-400 font-mono font-bold">{summaryStats.highDebtCount} st</span>
                  </div>
                </div>
              </div>

              {/* Section 2: Architecture Decision Record */}
              <div className="p-4 bg-slate-950/60 border border-slate-800 rounded-xl space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="font-extrabold text-white text-xs">
                    📜 Arkitekturbeslut ({summaryStats.decisionTitle})
                  </h4>
                  <span className="text-[9px] bg-purple-950 text-purple-300 px-2 py-0.5 rounded border border-purple-800 font-mono font-bold">
                    {summaryStats.decisionStatus}
                  </span>
                </div>
                <p className="text-[11px] text-slate-300">
                  <strong>Valt / rekommenderat vägval:</strong> {summaryStats.chosenAltName}
                </p>
                <p className="text-[10px] text-slate-400">
                  {summaryStats.chosenAltDesc}
                </p>
              </div>

              {/* Recommendation / AI Narrative */}
              <div className="p-4 bg-slate-950 border border-slate-800 rounded-xl space-y-1.5">
                <h4 className="font-extrabold text-white text-xs">💡 AI-Syntes & Rekommendation</h4>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  {aiNarrative || "Klicka på 'Generera med AURA AI' nedan för att syntetisera en färsk analys baserad på aktiv graf och scenario."}
                </p>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-800 bg-slate-950 flex items-center justify-between">
          <button
            onClick={handleRegenerate}
            disabled={isGenerating}
            className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5"
          >
            🔄 Generera med AURA AI
          </button>
          <div className="flex gap-2">
            <button
              onClick={handleCopyMarkdown}
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-lg text-xs font-bold transition-colors"
            >
              {copied ? "✓ Kopierad som Markdown!" : "Kopiera rapport"}
            </button>
            <button
              onClick={onClose}
              className="px-4 py-1.5 bg-purple-600 hover:bg-purple-500 text-white rounded-lg text-xs font-extrabold transition-colors shadow shadow-purple-600/20"
            >
              Stäng
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
