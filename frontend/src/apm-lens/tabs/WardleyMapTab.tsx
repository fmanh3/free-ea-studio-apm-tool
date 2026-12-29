import { useCallback, useMemo, useState } from "react";
import type { PointerEvent } from "react";
import { getApiUrl } from "../apiClient";
import { useApmGraph } from "../useApmGraph";
import { MapIcon, Search } from "../ApmIcons";
import { isTechnicalEANode } from "../apmCoreTypes";
import type { EANode, EAObjectType } from "../apmQuestionsCatalog";

const WARDLEY_TYPES = ["ALL", "Formaga", "Applikation", "Service", "Information", "Komponent"] as const;
const WARDLEY_ALLOWED_SET = new Set<string>(["Formaga", "Applikation", "Service", "Information", "Komponent"]);

export function WardleyMapTab() {
  const { nodes, setNodes, edges, appendCopilotMessages, requestRelationFromNode } = useApmGraph();

  const [selectedWardleyNodeId, setSelectedWardleyNodeId] = useState<string | null>(null);
  const [wardleyTypeFilter, setWardleyTypeFilter] = useState<string>("ALL");
  const [wardleySearch, setWardleySearch] = useState<string>("");
  const [wardleyShowOnlyRisks, setWardleyShowOnlyRisks] = useState<boolean>(false);
  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null);
  const [dragOverrides, setDragOverrides] = useState<Record<string, { x: number; y: number }>>({});

  const filteredWardleyNodes = useMemo(() => {
    return nodes
      .filter(n => WARDLEY_ALLOWED_SET.has(n.type))
      .filter(node => {
        if (wardleyTypeFilter !== "ALL" && node.type !== wardleyTypeFilter) return false;
        if (wardleySearch && !node.name.toLowerCase().includes(wardleySearch.toLowerCase())) return false;
        if (wardleyShowOnlyRisks) {
          const connectedEdges = edges.filter(e => e.sourceId === node.id || e.targetId === node.id);
          const hasRisk = connectedEdges.some(edge => {
            const src = nodes.find(n => n.id === edge.sourceId);
            const tgt = nodes.find(n => n.id === edge.targetId);
            if (!src || !tgt) return false;
            const srcTempo = isTechnicalEANode(src) && src.tempo ? src.tempo : 12;
            const tgtTempo = isTechnicalEANode(tgt) && tgt.tempo ? tgt.tempo : 12;
            const delta = Math.abs(Math.log10(srcTempo) - Math.log10(tgtTempo));
            return (edge.coupling || 0.25) * delta > 0.35;
          });
          if (!hasRisk) return false;
        }
        return true;
      });
  }, [nodes, edges, wardleyTypeFilter, wardleySearch, wardleyShowOnlyRisks]);

  const getNodePosition = useCallback(
    (node: EANode) => {
      if (dragOverrides[node.id]) return dragOverrides[node.id];
      const tempo = isTechnicalEANode(node) && node.tempo ? node.tempo : 12;
      const xStage = tempo <= 3 ? "Genesis" : tempo <= 12 ? "Product" : "Commodity";
      const sameBucket = filteredWardleyNodes.filter(n => {
        const t = isTechnicalEANode(n) && n.tempo ? n.tempo : 12;
        const xs = t <= 3 ? "Genesis" : t <= 12 ? "Product" : "Commodity";
        return xs === xStage && n.type === node.type;
      });
      const indexInBucket = sameBucket.findIndex(n => n.id === node.id);
      const baseX = xStage === "Product" ? 55 : xStage === "Commodity" ? 85 : 20;
      const baseY =
        node.type === "Applikation"
          ? 40
          : node.type === "Service" || node.type === "Information"
            ? 62
            : node.type === "Komponent"
              ? 82
              : 18;
      return {
        x: baseX + ((indexInBucket % 3) * 11 - 11),
        y: baseY + (Math.floor(indexInBucket / 3) * 7 - 5)
      };
    },
    [dragOverrides, filteredWardleyNodes]
  );

  const handlePointerDown = useCallback((nodeId: string, e: PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    setDraggingNodeId(nodeId);
    setSelectedWardleyNodeId(nodeId);
    e.currentTarget.setPointerCapture(e.pointerId);
  }, []);

  const handlePointerMove = useCallback(
    (nodeId: string, e: PointerEvent<HTMLButtonElement>) => {
      if (draggingNodeId !== nodeId) return;
      const canvas = document.getElementById("wardley-canvas-container");
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const xPercent = Math.max(5, Math.min(95, ((e.clientX - rect.left) / rect.width) * 100));
      const yPercent = Math.max(5, Math.min(95, ((e.clientY - rect.top) / rect.height) * 100));
      setDragOverrides(prev => ({
        ...prev,
        [nodeId]: { x: Number(xPercent.toFixed(1)), y: Number(yPercent.toFixed(1)) }
      }));
    },
    [draggingNodeId]
  );

  const handlePointerUp = useCallback(
    (nodeId: string, e: PointerEvent<HTMLButtonElement>) => {
      if (draggingNodeId !== nodeId) return;
      setDraggingNodeId(null);
      e.currentTarget.releasePointerCapture(e.pointerId);
      const override = dragOverrides[nodeId];
      if (!override) return;

      const newTempo = override.x < 35 ? 1 : override.x >= 70 ? 60 : 12;
      const originalNode = nodes.find(n => n.id === nodeId);
      const originalType = originalNode?.type || "Applikation";
      const newType: EAObjectType =
        override.y < 30
          ? "Formaga"
          : override.y < 50
            ? "Applikation"
            : override.y < 75
              ? originalType === "Information"
                ? "Information"
                : "Service"
              : "Komponent";

      setNodes(prev => prev.map(n => (n.id === nodeId ? { ...n, tempo: newTempo, type: newType } : n)));
      if (originalNode) {
        const token = localStorage.getItem("labb_token") || "";
        fetch(getApiUrl("/api/graph/nodes"), {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ ...originalNode, tempo: newTempo, type: newType })
        }).catch(err => console.error("Kunde inte spara nodens uppdaterade tempo till backend:", err));
      }
      setDragOverrides(prev => {
        const copy = { ...prev };
        delete copy[nodeId];
        return copy;
      });
      appendCopilotMessages({
        sender: "ai",
        text: `Blixtsnabb arkitektur-migrering! Du drog "${originalNode?.name}" till ett nytt mognadsstadium (X: ${override.x}%, Y: ${override.y}%). Jag har uppdaterat dess tempo till ${newTempo} månader och dess objekttyp till ${newType}. Alla spänningslinjer har räknats om reaktivt!`
      });
    },
    [appendCopilotMessages, draggingNodeId, dragOverrides, nodes, setNodes]
  );

  return (
    <div className="space-y-4">
      <div className="bg-slate-900 border border-slate-800 p-4 rounded-xl flex flex-wrap gap-4 items-center justify-between shadow-md">
        <div className="flex gap-1.5 flex-wrap">
          {WARDLEY_TYPES.map(typeKey => (
            <button
              key={typeKey}
              onClick={() => setWardleyTypeFilter(typeKey)}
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
              onChange={e => setWardleyShowOnlyRisks(e.target.checked)}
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
              onChange={e => setWardleySearch(e.target.value)}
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
                  onPointerDown={e => handlePointerDown(node.id, e)}
                  onPointerMove={e => handlePointerMove(node.id, e)}
                  onPointerUp={e => handlePointerUp(node.id, e)}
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
                      <span className="font-mono text-purple-400 font-bold">
                        &tau; = {(isTechnicalEANode(node) && node.tempo) || 12} m&aring;nader
                      </span>
                    </div>
                    {(isTechnicalEANode(node) || node.type === "Formaga" || node.type === "Produkt") && node.criticality && (
                      <div className="flex justify-between">
                        <span>Verksamhetskritikalitet:</span>
                        <span className="font-bold text-white">{node.criticality}</span>
                      </div>
                    )}
                    {isTechnicalEANode(node) && node.techDebt && (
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
                          const srcTempo = isTechnicalEANode(src) && src.tempo ? src.tempo : 12;
                          const tgtTempo = isTechnicalEANode(tgt) && tgt.tempo ? tgt.tempo : 12;
                          const delta = Math.abs(Math.log10(srcTempo) - Math.log10(tgtTempo));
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
                  onClick={() => requestRelationFromNode(node.id)}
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
