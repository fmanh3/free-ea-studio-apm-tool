import { MapIcon, Search } from "../ApmIcons";
import type { EAEdge, EANode } from "../apmQuestionsCatalog";

const WARDLEY_TYPES = ["ALL", "Formaga", "Applikation", "Service", "Information", "Komponent"] as const;

interface WardleyMapTabProps {
  nodes: EANode[];
  edges: EAEdge[];
  filteredWardleyNodes: EANode[];
  wardleyTypeFilter: string;
  onChangeWardleyTypeFilter: (t: string) => void;
  wardleySearch: string;
  onChangeWardleySearch: (s: string) => void;
  wardleyShowOnlyRisks: boolean;
  onChangeWardleyShowOnlyRisks: (v: boolean) => void;
  selectedWardleyNodeId: string | null;
  draggingNodeId: string | null;
  getNodePosition: (node: EANode) => { x: number; y: number };
  onPointerDown: (nodeId: string, e: React.PointerEvent<HTMLButtonElement>) => void;
  onPointerMove: (nodeId: string, e: React.PointerEvent<HTMLButtonElement>) => void;
  onPointerUp: (nodeId: string, e: React.PointerEvent<HTMLButtonElement>) => void;
  onCreateRelationForNode: (nodeId: string) => void;
}

export function WardleyMapTab({
  nodes,
  edges,
  filteredWardleyNodes,
  wardleyTypeFilter,
  onChangeWardleyTypeFilter,
  wardleySearch,
  onChangeWardleySearch,
  wardleyShowOnlyRisks,
  onChangeWardleyShowOnlyRisks,
  selectedWardleyNodeId,
  draggingNodeId,
  getNodePosition,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onCreateRelationForNode
}: WardleyMapTabProps) {
  return (
    <div className="space-y-4">
      <div className="bg-slate-900 border border-slate-800 p-4 rounded-xl flex flex-wrap gap-4 items-center justify-between shadow-md">
        <div className="flex gap-1.5 flex-wrap">
          {WARDLEY_TYPES.map(typeKey => (
            <button
              key={typeKey}
              onClick={() => onChangeWardleyTypeFilter(typeKey)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                wardleyTypeFilter === typeKey
                  ? "bg-purple-600 text-white"
                  : "bg-slate-950 text-slate-400 border border-slate-800/80 hover:text-slate-200"
              }`}
            >
              {typeKey === "ALL" ? "Visa Alla" : typeKey}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 bg-slate-950 px-3 py-1.5 rounded-lg border border-slate-800/80 text-xs">
            <input
              type="checkbox"
              id="wardley-risk-toggle"
              checked={wardleyShowOnlyRisks}
              onChange={e => onChangeWardleyShowOnlyRisks(e.target.checked)}
              className="w-4 h-4 rounded text-purple-600 bg-slate-900 border-slate-800"
            />
            <label htmlFor="wardley-risk-toggle" className="text-rose-400 font-bold select-none cursor-pointer">
              Visa endast risksömmar (S &gt; 0.35)
            </label>
          </div>

          <div className="flex items-center gap-2 bg-slate-950 px-3 py-1.5 rounded-lg border border-slate-800/80">
            <Search className="w-4 h-4 text-slate-500" />
            <input
              type="text"
              placeholder="Sök i diagrammet..."
              value={wardleySearch}
              onChange={e => onChangeWardleySearch(e.target.value)}
              className="bg-transparent text-xs text-white placeholder-slate-500 outline-none w-40"
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 animate-fadeIn">
        {/* Left: Wardley Canvas */}
        <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-xl p-6 h-[480px] relative overflow-hidden flex flex-col justify-between shadow-md">
          <h4 className="text-xs font-semibold uppercase text-slate-400 tracking-wider">Evolutionär Värdekedja (Wardley Map)</h4>
          <div id="wardley-canvas-container" className="flex-1 relative bg-slate-950 rounded-lg border border-slate-800/80 my-3 overflow-hidden select-none">
            {filteredWardleyNodes.map(node => {
              const pos = getNodePosition(node);
              const isSelected = selectedWardleyNodeId === node.id;
              const isDragging = draggingNodeId === node.id;
              return (
                <button
                  key={node.id}
                  onPointerDown={e => onPointerDown(node.id, e)}
                  onPointerMove={e => onPointerMove(node.id, e)}
                  onPointerUp={e => onPointerUp(node.id, e)}
                  style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 px-2 py-1 rounded-lg text-[9px] font-black shadow-lg transition-all select-none ${
                    isDragging
                      ? "bg-purple-500 text-white border-2 border-yellow-400 cursor-grabbing z-50 scale-110 shadow-2xl shadow-purple-500/30"
                      : isSelected
                        ? "bg-purple-600 text-white border-2 border-purple-400 cursor-grab z-20 scale-105"
                        : "bg-slate-900 text-slate-300 border border-slate-800/80 cursor-grab hover:border-slate-500 z-10"
                  }`}
                >
                  <div className="flex flex-col items-center">
                    <span>{node.name}</span>
                    <span className="text-[7.5px] text-slate-500 font-normal uppercase font-mono mt-0.5">{node.type}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Selected Node Metadata drawer */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-md flex flex-col justify-between h-[480px]">
          {selectedWardleyNodeId ? (() => {
            const node = nodes.find(n => n.id === selectedWardleyNodeId);
            if (!node) return null;
            const nodeEdges = edges.filter(e => e.sourceId === node.id || e.targetId === node.id);

            return (
              <div className="space-y-4 flex flex-col h-full justify-between font-sans">
                <div className="space-y-3">
                  <div className="border-b border-slate-800 pb-2">
                    <span className="text-[9px] text-purple-400 font-extrabold uppercase tracking-widest block">{node.type}</span>
                    <h4 className="text-sm font-bold text-white">{node.name}</h4>
                    <p className="text-[11px] text-slate-400 leading-relaxed mt-1">{node.description}</p>
                  </div>

                  <div className="bg-slate-950 p-3 rounded-lg border border-slate-800 text-[11px] space-y-1.5 text-slate-400">
                    <div className="flex justify-between">
                      <span>Evolutionstakt (Tempo):</span>
                      <span className="font-mono text-purple-400 font-bold">&tau; = {node.tempo || 12} m&aring;nader</span>
                    </div>
                    {node.criticality && (
                      <div className="flex justify-between">
                        <span>Verksamhetskritikalitet:</span>
                        <span className="font-bold text-white">{node.criticality}</span>
                      </div>
                    )}
                    {node.techDebt && (
                      <div className="flex justify-between">
                        <span>Teknisk Skuld:</span>
                        <span className="font-bold text-slate-300">{node.techDebt}</span>
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <span className="text-[10px] uppercase font-bold text-slate-500 block">Kopplingar & Skjuvning i grafen</span>
                    <div className="max-h-[140px] overflow-y-auto space-y-1">
                      {nodeEdges.length === 0 ? (
                        <div className="text-[11px] text-slate-500 text-center py-4">Inga aktiva relationer i grafen</div>
                      ) : (
                        nodeEdges.map(edge => {
                          const isSource = edge.sourceId === node.id;
                          const partnerId = isSource ? edge.targetId : edge.sourceId;
                          const partner = nodes.find(n => n.id === partnerId);
                          if (!partner) return null;

                          const src = isSource ? node : partner;
                          const tgt = isSource ? partner : node;
                          const delta = Math.abs(Math.log10(src.tempo || 12) - Math.log10(tgt.tempo || 12));
                          const shear = Number(((edge.coupling || 0.1) * delta).toFixed(2));
                          const isCritical = shear > 0.35;

                          return (
                            <div key={edge.id} className="bg-slate-950 p-2 rounded border border-slate-800 flex justify-between items-center text-[10px]">
                              <div className="flex flex-col">
                                <span className="font-semibold text-slate-300">{partner.name}</span>
                                <span className="text-[9px] text-slate-500 uppercase font-mono">{edge.type}</span>
                              </div>
                              <div className="text-right flex flex-col">
                                <span className={`font-mono font-bold ${isCritical ? "text-rose-400" : "text-emerald-400"}`}>S = {shear}</span>
                                <span className="text-[8px] text-slate-500 font-mono">K = {edge.coupling || 0.1}</span>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                </div>

                <button
                  onClick={() => onCreateRelationForNode(node.id)}
                  className="w-full py-2 bg-purple-600 hover:bg-purple-500 text-white font-bold rounded text-xs transition-colors"
                >
                  Skapa relation för denna nod
                </button>
              </div>
            );
          })() : (
            <div className="text-center py-12 text-slate-500 flex flex-col items-center justify-center gap-3 h-full">
              <MapIcon className="w-10 h-10 text-slate-700" />
              <div>
                <p className="text-xs font-bold text-slate-400">Ingen tillgång vald</p>
                <p className="text-[10px] text-slate-600 mt-1 max-w-[180px] mx-auto">Klicka på en komponent i diagrammet för att inspektera dess evolutionära klyftor, relationer och eventuella skjuvningstryck.</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
