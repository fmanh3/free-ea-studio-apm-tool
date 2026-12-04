import { useState } from "react";

export function AiExecutiveSummaryModal({
  isOpen,
  onClose,
  scenarioTitle = "Konsolidering av Kundprofil-Data & Avveckling av COBOL-kärna"
}: {
  isOpen: boolean;
  onClose: () => void;
  scenarioTitle?: string;
}) {
  const [copied, setCopied] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);

  if (!isOpen) return null;

  const reportMarkdown = `# Arkitektur-Beslutsunderlag (Executive Decision Summary)
## Initiativ: ${scenarioTitle}
**Datum:** ${new Date().toLocaleDateString("sv-SE")}
**Författare:** AI Enterprise Architect & EA Governance

---

### 1. Bakgrund & Verksamhetssyfte
TRR:s befintliga transaktions- och reskontramotorer är fragmenterade över äldre stordatorlösningar (COBOL) och lokala databaser, vilket medför:
- Höga årliga licens- och driftskostnader (1 850 kSEK/år).
- Allvarlig personberoenderisk vid driftstopp (Blast Index 60/100 med 18 drabbade beroenden).
- Bristande API-stöd för moderna självbetjäningstjänster i Kundportalen.

### 2. Berörda Förmågor & Mognadsgradsanalys (Issue #12)
- **Förmåga: Utbetalning & Försäkringsersättning:** Mognadsgrad stiger från Nivå 2 (Initierad/Reaktiv) till Nivå 4 (Helt Automatiserad & Integrerad via Kafka).
- **Förmåga: Kundinsikt & Kundprofil:** Mognadsgrad stiger från Nivå 1 (Silo-data) till Nivå 4 (Kanonisk realtidssynkronisering).

### 3. Finansiell TCO- & ROI-kalkyl (Issue #20)
- **Nuvarande TCO:** 2 770 kSEK / år
- **Måldriftkostnad (Target TCO):** 730 kSEK / år
- **Beräknad Årlig Besparing:** +2 040 kSEK / år
- **Payback-tid för omställning:** 14 månader

### 4. Arkitekturbeslut (ADR-04: Val av Integrationsmönster, Issue #13)
- **Status:** Beslutad (Accepted)
- **Kontext:** Val mellan direkt REST-anrop mot gamla reskontran eller händelsedriven integration via Apache Kafka till molnbaserad mikrotjänst.
- **Beslut:** Etablera händelsedrivet publicist/prenumerant-mönster (Publisher/Subscriber) via Google Cloud Run och Kafka.
- **Konsekvens:** Frikopplar transaktioner från batchfönster och garanterar noll databortfall vid nätverksavbrott.

### 5. Strategisk Rekommendation
Godkänn Alternativ A (Molnmigrerad Betalningsmotor) och påbörja avvecklingsplan för COBOL-reskontran under Q1 2027.
`;

  const handleCopyMarkdown = () => {
    navigator.clipboard.writeText(reportMarkdown);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleRegenerate = () => {
    setIsGenerating(true);
    setTimeout(() => setIsGenerating(false), 800);
  };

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

              {/* Section 1: Capability Maturity (Issue #12) */}
              <div className="p-4 bg-slate-950/60 border border-slate-800 rounded-xl space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="font-extrabold text-white text-xs flex items-center gap-1.5">
                    🎯 Förmågepåverkan & Mognadsgradsanalys (Issue #12)
                  </h4>
                  <span className="text-[9px] font-mono text-purple-400">Nivå 1 &rarr; Nivå 4</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1 text-[11px]">
                  <div className="p-2.5 bg-slate-900/80 rounded-lg border border-slate-800">
                    <span className="font-bold text-white block mb-0.5">Utbetalning & Ersättning</span>
                    <span className="text-slate-400">Mognadsgrad ökar från Nivå 2 (Reaktiv) till Nivå 4 (Automatiserad med Kafka).</span>
                  </div>
                  <div className="p-2.5 bg-slate-900/80 rounded-lg border border-slate-800">
                    <span className="font-bold text-white block mb-0.5">Kundprofil & Självbetjäning</span>
                    <span className="text-slate-400">Mognadsgrad ökar från Nivå 1 (Silo-arkiv) till Nivå 4 (Kanonisk realtid).</span>
                  </div>
                </div>
              </div>

              {/* Section 2: Financial ROI (Issue #20) */}
              <div className="p-4 bg-emerald-950/15 border border-emerald-500/25 rounded-xl space-y-2">
                <h4 className="font-extrabold text-emerald-400 text-xs">
                  💰 Finansiell Kalkyl & TCO-Besparing (Issue #20)
                </h4>
                <div className="grid grid-cols-3 gap-2 pt-1 text-center font-mono">
                  <div className="p-2 bg-slate-950/70 rounded-lg border border-slate-800">
                    <span className="text-[9px] text-slate-500 block">Nuvarande TCO</span>
                    <span className="font-bold text-rose-400 text-xs">2 770 kSEK/år</span>
                  </div>
                  <div className="p-2 bg-slate-950/70 rounded-lg border border-slate-800">
                    <span className="text-[9px] text-slate-500 block">Mål-TCO</span>
                    <span className="font-bold text-sky-400 text-xs">730 kSEK/år</span>
                  </div>
                  <div className="p-2 bg-slate-950/70 rounded-lg border border-emerald-500/40">
                    <span className="text-[9px] text-emerald-500 block font-bold">Årlig Besparing</span>
                    <span className="font-bold text-emerald-400 text-xs">+2 040 kSEK/år</span>
                  </div>
                </div>
              </div>

              {/* Section 3: Architecture Decision Record (ADR, Issue #13) */}
              <div className="p-4 bg-slate-950/60 border border-slate-800 rounded-xl space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="font-extrabold text-white text-xs">
                    📜 Arkitekturbeslut (ADR-04: Integrationsmönster, Issue #13)
                  </h4>
                  <span className="text-[9px] bg-purple-950 text-purple-300 px-2 py-0.5 rounded border border-purple-800 font-mono font-bold">
                    Fastställt (Accepted)
                  </span>
                </div>
                <p className="text-[11px] text-slate-400">
                  <strong>Beslut:</strong> Ersätt synkrona batchkopplingar mot gamla reskontran med händelsedrivet asynkront integrationsmönster (Publisher/Subscriber via Kafka och Google Cloud Run).
                </p>
                <p className="text-[10px] text-slate-500">
                  <strong>Konsekvens:</strong> Frikopplar system och eliminerar driftstopp vid batchbearbetning.
                </p>
              </div>

              {/* Recommendation */}
              <div className="p-4 bg-slate-950 border border-slate-800 rounded-xl space-y-1.5">
                <h4 className="font-extrabold text-white text-xs">💡 Slutgiltig Rekommendation</h4>
                <p className="text-[11px] text-slate-300">
                  Godkänn Alternativ A (Molnmigrerad Betalningsmotor) och fastställ omställningsbudget. Payback-tid för projektet beräknas till 14 månader.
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
            🔄 Uppdatera kalkyl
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
