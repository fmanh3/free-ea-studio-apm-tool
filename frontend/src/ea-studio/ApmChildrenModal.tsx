import { useState, useMemo } from "react";
import type { Node } from "reactflow";

export interface ApmChildTemplate {
  id: string;
  label: string;
  kind: string;
  desc: string;
}

export function ApmChildrenModal({
  isOpen,
  onClose,
  rootNode,
  onImportChildren
}: {
  isOpen: boolean;
  onClose: () => void;
  rootNode: Node | null;
  onImportChildren: (parentNode: Node, children: ApmChildTemplate[]) => void;
}) {
  const rootType = rootNode?.type || "capabilityNode";
  const rootLabel = rootNode?.data?.label || "Överordnat element";

  // Generate suggested children based on the node's architectural kind
  const defaultChildren = useMemo<ApmChildTemplate[]>(() => {
    if (rootType.includes("process")) {
      return [
        { id: "c1", label: `${rootLabel} - 1. Initiering & Registrering`, kind: "processNode", desc: "Mottagande och inledande registrering av ärendet." },
        { id: "c2", label: `${rootLabel} - 2. Granskning & Validering`, kind: "processNode", desc: "Kvalitetssäkring och regeltillämpning." },
        { id: "c3", label: `${rootLabel} - 3. Beslut & Fastställande`, kind: "decisionNode", desc: "Beslutsfattande och behörig attestering." },
        { id: "c4", label: `${rootLabel} - 4. Utbetalning & Slutförande`, kind: "processNode", desc: "Verkställande av utfall och arkivering." }
      ];
    }
    if (rootType.includes("app") || rootType.includes("component")) {
      return [
        { id: "c1", label: `${rootLabel} - Frontend SPA`, kind: "componentNode", desc: "Webbklient och användargränssnitt." },
        { id: "c2", label: `${rootLabel} - REST/GraphQL API`, kind: "appServiceNode", desc: "Synkront tjänstelager för affärslogik." },
        { id: "c3", label: `${rootLabel} - Event Consumer`, kind: "componentNode", desc: "Asynkron händelsekonsument för Kafka/AMQP." },
        { id: "c4", label: `${rootLabel} - Relationsdatabas`, kind: "dataStoreNode", desc: "Persistent transaktionell lagring." }
      ];
    }
    // Capability default (Nivå 2 förmågor)
    return [
      { id: "c1", label: `${rootLabel} - Planering & Styrning`, kind: "capabilityNode", desc: "Strategisk planering och målstyrning inom förmågeområdet." },
      { id: "c2", label: `${rootLabel} - Operativ Hantering`, kind: "capabilityNode", desc: "Daglig administration och genomförande." },
      { id: "c3", label: `${rootLabel} - Analys & Uppföljning`, kind: "capabilityNode", desc: "Nyckeltalsuppföljning, rapportering och insikter." },
      { id: "c4", label: `${rootLabel} - Kvalitetssäkring & Revision`, kind: "capabilityNode", desc: "Efterlevnad, säkerhetskontroller och revision." }
    ];
  }, [rootType, rootLabel]);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () => new Set(defaultChildren.map(c => c.id))
  );

  if (!isOpen || !rootNode) return null;

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleCommit = () => {
    const selectedChildren = defaultChildren.filter(c => selectedIds.has(c.id));
    if (selectedChildren.length > 0) {
      onImportChildren(rootNode, selectedChildren);
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-2xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden font-sans">
        {/* Header */}
        <div className="p-4 border-b border-slate-800 flex items-center justify-between bg-slate-950">
          <div>
            <span className="text-[10px] font-extrabold uppercase tracking-widest text-purple-400 font-mono">
              Förmågehierarki & Delstrukturer (Issue #17)
            </span>
            <h2 className="text-base font-extrabold text-white flex items-center gap-2">
              🌳 Rita ut delstrukturer för &ldquo;{rootLabel}&rdquo;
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
        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          <p className="text-slate-400 leading-relaxed text-[11px]">
            Välj vilka underordnade element som ska ritas ut på ritytan. De placeras automatiskt under föräldern med etablerade <strong>Består av (composition)</strong>-kopplingar.
          </p>

          <div className="space-y-2">
            {defaultChildren.map(child => (
              <label
                key={child.id}
                className={`p-3 rounded-xl border flex items-start gap-3 cursor-pointer transition-all select-none ${
                  selectedIds.has(child.id)
                    ? "bg-purple-950/30 border-purple-500/60 text-purple-200 ring-1 ring-purple-500/20"
                    : "bg-slate-950/60 border-slate-800 text-slate-400 hover:border-slate-700"
                }`}
              >
                <input
                  type="checkbox"
                  checked={selectedIds.has(child.id)}
                  onChange={() => toggleSelect(child.id)}
                  className="mt-1 accent-purple-500 rounded cursor-pointer"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white text-xs">{child.label}</span>
                    <span className="text-[8px] font-mono uppercase bg-slate-900 border border-slate-800 px-1.5 py-0.5 rounded text-slate-400">
                      {child.kind}
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-500 mt-0.5 line-clamp-1">{child.desc}</p>
                </div>
              </label>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-slate-800 bg-slate-950 flex items-center justify-between">
          <span className="text-[10px] text-slate-500 font-mono">
            {selectedIds.size} av {defaultChildren.length} delar valda
          </span>
          <div className="flex gap-2">
            <button
              onClick={onClose}
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-bold transition-colors"
            >
              Avbryt
            </button>
            <button
              disabled={selectedIds.size === 0}
              onClick={handleCommit}
              className="px-4 py-1.5 bg-purple-600 hover:bg-purple-500 disabled:opacity-40 text-white rounded-lg text-xs font-extrabold transition-colors shadow shadow-purple-600/20"
            >
              Rita ut valda delar på canvas &rarr;
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
