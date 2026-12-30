import { useState, useEffect, useMemo } from "react";
import { resolveCanvasNodeApmObjectId } from "@shared";
import type { Node, Edge } from "reactflow";
import { getApiUrl, notifyIfUnauthorized } from "../apm-lens/apiClient";

export interface ApmCompareModalProps {
  isOpen: boolean;
  onClose: () => void;
  nodes: Node[];
  edges: Edge[];
  onAddMissingRelation: (sourceId: string, targetId: string, relationType: string) => void;
}

interface CanonicalRelationRow {
  sourceApmId: string;
  targetApmId: string;
  type: string;
  label: string;
}

export function ApmCompareModal({
  isOpen,
  onClose,
  nodes,
  edges,
  onAddMissingRelation
}: ApmCompareModalProps) {
  const [canonicalRelations, setCanonicalRelations] = useState<CanonicalRelationRow[]>([]);
  const [isLoadingCanonical, setIsLoadingCanonical] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const loadLiveRelations = async () => {
      setIsLoadingCanonical(true);
      setCompareError(null);
      try {
        const token = localStorage.getItem("labb_token") || "";
        const [edgesRes, nodesRes] = await Promise.all([
          fetch(getApiUrl("/api/graph/edges"), { headers: { Authorization: `Bearer ${token}` } }),
          fetch(getApiUrl("/api/graph/nodes"), { headers: { Authorization: `Bearer ${token}` } })
        ]);
        if (notifyIfUnauthorized(edgesRes) || notifyIfUnauthorized(nodesRes)) return;
        if (!edgesRes.ok || !nodesRes.ok) {
          setCanonicalRelations([]);
          setCompareError("Kunde inte hämta kanoniska relationer från APM-grafen.");
          return;
        }

        const edgeData = (await edgesRes.json()) as Array<{
          sourceId?: string;
          source?: string;
          targetId?: string;
          target?: string;
          type?: string;
          kontrakt?: string;
        }>;
        const nodesData = (await nodesRes.json()) as Array<{ id: string; name: string }>;
        const nodeNameMap = new Map<string, string>();
        nodesData.forEach(n => nodeNameMap.set(n.id, n.name));

        const mapped = (Array.isArray(edgeData) ? edgeData : [])
          .map(e => {
            const srcId = e.sourceId || e.source || "";
            const tgtId = e.targetId || e.target || "";
            const srcName = nodeNameMap.get(srcId) || srcId;
            const tgtName = nodeNameMap.get(tgtId) || tgtId;
            return {
              sourceApmId: srcId,
              targetApmId: tgtId,
              type: e.type || "dependsOn",
              label: e.kontrakt || `${srcName} -> ${tgtName}`
            };
          })
          .filter(m => m.sourceApmId && m.targetApmId);
        setCanonicalRelations(mapped);
      } catch (err) {
        console.warn("[APM COMPARE] Kunde inte hämta live-kanter från graf:", err);
        setCanonicalRelations([]);
        setCompareError("Kunde inte nå APM-grafen för kanonisk jämförelse.");
      } finally {
        setIsLoadingCanonical(false);
      }
    };
    void loadLiveRelations();
  }, [isOpen]);

  // Compute comparison between canvas and APM truth
  const comparison = useMemo(() => {
    const apmIdToNodeMap = new Map<string, Node>();
    const unlinkedNodes: Node[] = [];

    nodes.forEach(n => {
      const ref = resolveCanvasNodeApmObjectId(n);
      if (ref) {
        apmIdToNodeMap.set(ref, n);
      } else if (["application", "appNode", "process", "processNode", "capability", "capabilityNode"].includes(n.type || "")) {
        unlinkedNodes.push(n);
      }
    });

    const matching: { sourceName: string; targetName: string; type: string }[] = [];
    const onlyOnPage: { sourceName: string; targetName: string; type: string }[] = [];
    const missingOnPage: {
      sourceName: string;
      targetName: string;
      sourceNodeId: string;
      targetNodeId: string;
      type: string;
    }[] = [];

    // Check canvas edges
    const drawnPairs = new Set<string>();
    edges.forEach(e => {
      const srcNode = nodes.find(n => n.id === e.source);
      const tgtNode = nodes.find(n => n.id === e.target);
      const srcRef = resolveCanvasNodeApmObjectId(srcNode);
      const tgtRef = resolveCanvasNodeApmObjectId(tgtNode);

      if (srcRef && tgtRef) {
        const pairKey = `${srcRef}->${tgtRef}`;
        drawnPairs.add(pairKey);

        const isCanonical = canonicalRelations.some(
          r => r.sourceApmId === srcRef && r.targetApmId === tgtRef
        );

        if (isCanonical) {
          matching.push({
            sourceName: srcNode?.data?.label || srcRef,
            targetName: tgtNode?.data?.label || tgtRef,
            type: e.data?.relationType || "association"
          });
        } else {
          onlyOnPage.push({
            sourceName: srcNode?.data?.label || srcRef,
            targetName: tgtNode?.data?.label || tgtRef,
            type: e.data?.relationType || "skiss"
          });
        }
      }
    });

    // Check canonical relations where both nodes exist on canvas
    canonicalRelations.forEach(rel => {
      const srcNode = apmIdToNodeMap.get(rel.sourceApmId);
      const tgtNode = apmIdToNodeMap.get(rel.targetApmId);

      if (srcNode && tgtNode) {
        const pairKey = `${rel.sourceApmId}->${rel.targetApmId}`;
        if (!drawnPairs.has(pairKey)) {
          missingOnPage.push({
            sourceName: srcNode.data?.label || rel.sourceApmId,
            targetName: tgtNode.data?.label || rel.targetApmId,
            sourceNodeId: srcNode.id,
            targetNodeId: tgtNode.id,
            type: rel.type
          });
        }
      }
    });

    return {
      matching,
      onlyOnPage,
      missingOnPage,
      unlinkedNodes
    };
  }, [nodes, edges, canonicalRelations]);

  if (!isOpen) return null;

  const hasDiscrepancy = comparison.missingOnPage.length > 0 || comparison.onlyOnPage.length > 0;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-3xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden font-sans">
        {/* Header */}
        <div className="p-4 border-b border-slate-800 flex items-center justify-between bg-slate-950">
          <div>
            <span className="text-[10px] font-extrabold uppercase tracking-widest text-purple-400 font-mono">
              APM Sanningsjämförelse (Issue #16)
            </span>
            <h2 className="text-base font-extrabold text-white flex items-center gap-2">
              ⚖️ Jämför ritytan med APM-registret
              {isLoadingCanonical && (
                <span className="text-[10px] text-purple-400 font-mono font-normal animate-pulse">
                  (Läser in live-data...)
                </span>
              )}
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
          {/* Explanation banner */}
          <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-xl text-slate-400 leading-relaxed text-[11px]">
            <strong className="text-purple-300">APM Lens är sanningen, ritytan är idén:</strong> Denna vy jämför ritade kopplingar mot registerdata i realtid. Avvikelser kan synkroniseras in med ett klick så att arkitekturskisser alltid reflekterar verkliga beroenden.
          </div>

          {compareError && (
            <div role="alert" className="p-3 bg-rose-950/70 border border-rose-500/50 rounded-xl text-rose-200 text-xs font-semibold">
              ⚠️ {compareError}
            </div>
          )}

          {/* Status summary pill */}
          <div
            className={`p-3 rounded-xl border flex items-center justify-between font-bold text-xs ${
              hasDiscrepancy
                ? "bg-amber-950/40 border-amber-500/50 text-amber-200"
                : comparison.matching.length > 0
                ? "bg-emerald-950/40 border-emerald-500/50 text-emerald-200"
                : "bg-slate-950 border-slate-800 text-slate-400"
            }`}
          >
            <span>
              {hasDiscrepancy
                ? `⚠️ Ritytan avviker från APM: ${comparison.missingOnPage.length} saknas på tavlan, ${comparison.onlyOnPage.length} är lokala skissrelationer.`
                : comparison.matching.length > 0
                ? `✓ Ritytan stämmer helt med APM-registret (${comparison.matching.length} verifierade relationer).`
                : "Inga relationer mellan APM-knutna objekt att jämföra på denna vy ännu."}
            </span>
            <span className="font-mono text-[10px]">
              {comparison.matching.length} match / {comparison.missingOnPage.length} saknas
            </span>
          </div>

          {/* Missing on Page (In APM but not drawn) */}
          {comparison.missingOnPage.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-black uppercase tracking-wider text-rose-400 flex items-center justify-between">
                <span>🔴 Finns i APM men är inte ritat ({comparison.missingOnPage.length})</span>
                <span className="text-[9px] text-slate-500 font-normal">Dolda beroenden</span>
              </h3>
              <div className="space-y-1.5">
                {comparison.missingOnPage.map((item, idx) => (
                  <div
                    key={idx}
                    className="p-2.5 bg-rose-950/20 border border-rose-500/30 rounded-lg flex items-center justify-between text-slate-200"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-bold">{item.sourceName}</span>
                      <span className="text-slate-500 font-mono text-[10px]">&rarr;</span>
                      <span className="font-bold">{item.targetName}</span>
                      <span className="px-1.5 py-0.2 bg-slate-900 border border-slate-850 rounded text-[8px] font-mono text-purple-400 uppercase">
                        {item.type}
                      </span>
                    </div>
                    <button
                      onClick={() =>
                        onAddMissingRelation(item.sourceNodeId, item.targetNodeId, item.type)
                      }
                      className="px-2.5 py-1 bg-purple-600 hover:bg-purple-500 text-white rounded text-[10px] font-extrabold transition-colors shadow-sm"
                    >
                      + Rita koppling på canvas
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Only on Page (Skiss-relationer) */}
          {comparison.onlyOnPage.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-black uppercase tracking-wider text-amber-400 flex items-center justify-between">
                <span>🟡 Ritat på tavlan men finns inte i APM ({comparison.onlyOnPage.length})</span>
                <span className="text-[9px] text-slate-500 font-normal">Lokala hypoteser</span>
              </h3>
              <div className="space-y-1.5">
                {comparison.onlyOnPage.map((item, idx) => (
                  <div
                    key={idx}
                    className="p-2 bg-slate-950/70 border border-slate-800 rounded-lg flex items-center justify-between text-slate-300"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-bold">{item.sourceName}</span>
                      <span className="text-slate-500 font-mono text-[10px]">&rarr;</span>
                      <span className="font-bold">{item.targetName}</span>
                    </div>
                    <span className="text-[9px] text-slate-500 italic">Skissrelation</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Matching (Stämmer med APM) */}
          {comparison.matching.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-black uppercase tracking-wider text-emerald-400">
                🟢 Stämmer med APM-registret ({comparison.matching.length})
              </h3>
              <div className="space-y-1.5">
                {comparison.matching.map((item, idx) => (
                  <div
                    key={idx}
                    className="p-2 bg-emerald-950/15 border border-emerald-500/20 rounded-lg flex items-center justify-between text-slate-300 text-[11px]"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-white">{item.sourceName}</span>
                      <span className="text-emerald-500 font-mono">&harr;</span>
                      <span className="font-bold text-white">{item.targetName}</span>
                    </div>
                    <span className="text-[9px] font-mono text-emerald-400">Verifierat</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Unlinked elements on canvas */}
          {comparison.unlinkedNodes.length > 0 && (
            <div className="p-3 bg-slate-950/50 border border-slate-850 rounded-xl space-y-1.5 text-slate-400">
              <span className="font-bold text-slate-300 block text-[10px] uppercase tracking-wider">
                Ej knutna till APM ({comparison.unlinkedNodes.length})
              </span>
              <p className="text-[10px]">
                Dessa noder är lokala skisser och jämförs inte med registret förrän de knyts till ett registerobjekt.
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-slate-800 bg-slate-950 flex items-center justify-between">
          <span className="text-[10px] text-slate-500">
            Jämförelsen utförs utan att skriva över befintliga ritade skisser.
          </span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-lg text-xs font-bold transition-colors"
          >
            Stäng
          </button>
        </div>
      </div>
    </div>
  );
}
