import { useState } from "react";

export function CrowdsourceEnrichmentModal({
  isOpen,
  onClose,
  systemName = "Kundportal (Mina Sidor)",
  systemId = "sys-1"
}: {
  isOpen: boolean;
  onClose: () => void;
  systemName?: string;
  systemId?: string;
}) {
  const [owner, setOwner] = useState("Karin Lindqvist (Produktägare)");
  const [techContact, setTechContact] = useState("Team Kundcenter (Slack: #team-kund)");
  const [docUrl, setDocUrl] = useState("https://confluence.forefront.se/display/EA/Kundportal");
  const [slo, setSlo] = useState("99.9% (Max 43 min nedtid/månad)");
  const [submitted, setSubmitted] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const shareableUrl = `${window.location.origin}/enrich?sys=${systemId}`;

  const handleCopyLink = () => {
    navigator.clipboard.writeText(shareableUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    setTimeout(() => {
      setSubmitted(false);
      onClose();
    }, 2000);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-xl flex flex-col shadow-2xl overflow-hidden font-sans">
        {/* Header */}
        <div className="p-4 border-b border-slate-800 flex items-center justify-between bg-slate-950">
          <div>
            <span className="text-[10px] font-extrabold uppercase tracking-widest text-purple-400 font-mono">
              Crowdsourced Enrichment (Issue #26)
            </span>
            <h2 className="text-base font-extrabold text-white flex items-center gap-2">
              📝 Berika registerinformation för {systemName}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors text-sm font-bold"
          >
            ✕ Stäng
          </button>
        </div>

        {/* Shareable Link Box */}
        <div className="p-4 bg-purple-950/20 border-b border-purple-500/20 flex items-center justify-between gap-3 text-xs">
          <div className="min-w-0">
            <span className="font-bold text-purple-300 block text-[10px] uppercase tracking-wider mb-0.5">
              Delbar länk till team & systemägare:
            </span>
            <div className="font-mono text-slate-300 truncate text-[11px] select-all bg-slate-950/80 px-2 py-1 rounded border border-slate-800">
              {shareableUrl}
            </div>
          </div>
          <button
            onClick={handleCopyLink}
            className="px-3 py-1.5 bg-purple-600 hover:bg-purple-500 text-white rounded-lg font-bold text-xs shrink-0 transition-colors shadow-sm"
          >
            {copied ? "✓ Kopierad!" : "Kopiera länk"}
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          {submitted ? (
            <div className="p-6 text-center bg-emerald-950/30 border border-emerald-500/40 rounded-xl space-y-2">
              <span className="text-2xl block">🎉</span>
              <h3 className="font-extrabold text-white text-sm">Tack! Berikningen har skickats in.</h3>
              <p className="text-slate-400 text-xs">
                Ändringarna har skickats till arkitektur-granskningskön och kommer att registreras i APM Lens.
              </p>
            </div>
          ) : (
            <>
              <p className="text-slate-400 leading-relaxed text-[11px]">
                Fyll i eller uppdatera informationen nedan. Ändringarna kvalitetssäkras av arkitekt innan de publiceras officiellt i APM Lens.
              </p>

              <div>
                <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">
                  Systemansvarig / Produktägare
                </label>
                <input
                  type="text"
                  value={owner}
                  onChange={e => setOwner(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2 text-white outline-none focus:border-purple-500 font-medium"
                />
              </div>

              <div>
                <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">
                  Teknisk kontakt / Förvaltningsteam
                </label>
                <input
                  type="text"
                  value={techContact}
                  onChange={e => setTechContact(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2 text-white outline-none focus:border-purple-500 font-medium"
                />
              </div>

              <div>
                <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">
                  Dokumentationslänk (Confluence / GitHub)
                </label>
                <input
                  type="url"
                  value={docUrl}
                  onChange={e => setDocUrl(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2 text-white outline-none focus:border-purple-500 font-medium font-mono text-[11px]"
                />
              </div>

              <div>
                <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">
                  Service Level Objective (SLO) / Tillgänglighetsmål
                </label>
                <input
                  type="text"
                  value={slo}
                  onChange={e => setSlo(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2 text-white outline-none focus:border-purple-500 font-medium"
                />
              </div>

              {/* Submit Buttons */}
              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg font-bold text-xs transition-colors"
                >
                  Avbryt
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-purple-600 hover:bg-purple-500 text-white font-extrabold rounded-lg text-xs transition-colors shadow shadow-purple-600/20"
                >
                  Skicka in berikning &rarr;
                </button>
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  );
}
