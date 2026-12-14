import { useState, useMemo } from "react";

const getApiUrl = (path: string) => {
  const isDev = window.location.hostname === "localhost" && window.location.port !== "8080";
  return `${isDev ? "http://localhost:8080" : ""}${path}`;
};

export interface EnrichableNode {
  id: string;
  name: string;
  type: string;
  description?: string;
  slaAvailability?: string;
  contractUrl?: string;
}

export function CrowdsourceEnrichmentModal({
  isOpen,
  onClose,
  nodes = [],
  initialSystemId,
  onSubmitted
}: {
  isOpen: boolean;
  onClose: () => void;
  nodes?: EnrichableNode[];
  initialSystemId?: string;
  onSubmitted?: () => void;
}) {
  const selectableSystems = useMemo(() => {
    const filtered = nodes.filter(n => n.type === "Applikation" || n.type === "Service" || n.type === "Komponent" || n.type === "Produkt");
    return filtered.length > 0 ? filtered : [{ id: "app-0", name: "Customer Web Portal", type: "Applikation" }];
  }, [nodes]);

  const [selectedId, setSelectedId] = useState<string>(initialSystemId || selectableSystems[0]?.id || "app-0");
  const selectedNode = useMemo(
    () => selectableSystems.find(s => s.id === selectedId) || selectableSystems[0],
    [selectableSystems, selectedId]
  );

  const [owner, setOwner] = useState("");
  const [docUrl, setDocUrl] = useState("");
  const [slo, setSlo] = useState("");
  const [rationale, setRationale] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const systemId = selectedNode?.id || "app-0";
  const systemName = selectedNode?.name || "Applikation";
  const shareableUrl = `${window.location.origin}/enrich?sys=${systemId}`;

  const handleCopyLink = () => {
    navigator.clipboard.writeText(shareableUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const proposalsToSend: Array<{ fieldName: string; proposedValue: string }> = [];
    if (slo.trim()) proposalsToSend.push({ fieldName: "slaAvailability", proposedValue: slo.trim() });
    if (docUrl.trim()) proposalsToSend.push({ fieldName: "contractUrl", proposedValue: docUrl.trim() });
    if (owner.trim()) proposalsToSend.push({ fieldName: "description", proposedValue: `${selectedNode?.description ? selectedNode.description + " | " : ""}Ansvarig: ${owner.trim()}` });

    if (proposalsToSend.length === 0) return;

    setSubmitting(true);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const userRaw = localStorage.getItem("labb_user");
      const senderName = userRaw ? JSON.parse(userRaw).name : "Systemägare";
      for (const item of proposalsToSend) {
        await fetch(getApiUrl("/api/proposals"), {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({
            objectId: systemId,
            fieldName: item.fieldName,
            proposedValue: item.proposedValue,
            source: "Crowdsource-formulär",
            rationale: rationale.trim() || `Inskickat av ${senderName} via berikningsformulär.`,
            confidence: 90,
            agentSource: `Crowdsource (${senderName})`
          })
        });
      }
      setSubmitted(true);
      onSubmitted?.();
      setTimeout(() => {
        setSubmitted(false);
        setOwner("");
        setDocUrl("");
        setSlo("");
        setRationale("");
        onClose();
      }, 1500);
    } catch (err) {
      console.error("Kunde inte skicka in berikning:", err);
    } finally {
      setSubmitting(false);
    }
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
                  Välj tillgång i katalogen
                </label>
                <select
                  value={systemId}
                  onChange={e => setSelectedId(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2 text-white outline-none focus:border-purple-500 font-medium"
                >
                  {selectableSystems.map(sys => (
                    <option key={sys.id} value={sys.id}>
                      {sys.name} ({sys.type})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">
                  Systemansvarig / Produktägare
                </label>
                <input
                  type="text"
                  placeholder="T.ex. Produktteam / Systemägare"
                  value={owner}
                  onChange={e => setOwner(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2 text-white outline-none focus:border-purple-500 font-medium"
                />
              </div>

              <div>
                <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">
                  Dokumentationslänk (Confluence / GitHub)
                </label>
                <input
                  type="url"
                  placeholder={selectedNode?.contractUrl || "https://..."}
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
                  placeholder={selectedNode?.slaAvailability || "T.ex. 99.95%"}
                  value={slo}
                  onChange={e => setSlo(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2 text-white outline-none focus:border-purple-500 font-medium"
                />
              </div>

              <div>
                <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">
                  Motivering / kommentar till arkitekt
                </label>
                <input
                  type="text"
                  placeholder="Valfri motivering för granskningskön..."
                  value={rationale}
                  onChange={e => setRationale(e.target.value)}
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
                  disabled={submitting || (!owner.trim() && !docUrl.trim() && !slo.trim())}
                  className="px-4 py-1.5 bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white font-extrabold rounded-lg text-xs transition-colors shadow shadow-purple-600/20"
                >
                  {submitting ? "Skickar..." : "Skicka in berikning →"}
                </button>
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  );
}
