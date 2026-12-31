import { useEffect, useMemo, useState } from "react";
import { getApiUrl, getAuthHeaders, notifyIfUnauthorized } from "./apiClient";
import {
  deriveTechnicalObjectSecurity,
  resolveInformationTreeEffectiveSecurity,
  type EAEdge,
  type EANode
} from "./apmCoreTypes";
import {
  InformationHierarchyTable,
  type InformationGraphNodeRef,
  type InformationHierarchyRow,
  type SecurityLevel
} from "./quality/InformationHierarchyTable";
import type {
  InformationHierarchyReportDto,
  InformationTriStateFlagName,
  PlannedMastershipTransitionDto
} from "./sharedDtoTypes";

export type { InformationGraphNodeRef as GraphNodeRef, SecurityLevel };

export interface GraphEdgeRef {
  id: string;
  sourceId: string;
  targetId: string;
  type: string;
}

const TRI_STATE_FLAGS: readonly InformationTriStateFlagName[] = [
  "gdpr",
  "article9Sensitive",
  "nis2Scope",
  "hasFreeTextFields",
  "encryptionAtRest",
  "encryptionInTransit",
  "auditLoggingRequired"
];

function normalizeOwnSecurityLevel(raw?: string): SecurityLevel | null {
  const lower = (raw || "").toLowerCase();
  if (lower.includes("restricted") || lower === "c4" || lower === "c3" || lower === "k4") return "Restricted";
  if (lower.includes("confidential") || lower === "c2" || lower === "k3") return "Confidential";
  if (lower.includes("internal") || lower === "k2") return "Internal";
  if (lower.includes("public") || lower === "k1") return "Public";
  return null;
}

export function DataClassificationView({
  nodes = [],
  edges = [],
  onUpdateNode,
  onDataMutated
}: {
  nodes?: InformationGraphNodeRef[];
  edges?: GraphEdgeRef[];
  onUpdateNode?: (node: InformationGraphNodeRef) => void;
  onDataMutated?: () => Promise<void> | void;
}) {
  const [selectedDomain, setSelectedDomain] = useState<string>("ALL");
  const [optimisticNodes, setOptimisticNodes] = useState<Record<string, InformationGraphNodeRef>>({});
  const [savingNodeId, setSavingNodeId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [transitionsByInfoId, setTransitionsByInfoId] = useState<
    Record<string, PlannedMastershipTransitionDto[]>
  >({});

  useEffect(() => {
    let cancelled = false;
    const loadHierarchyTransitions = async () => {
      try {
        const res = await fetch(getApiUrl("/api/information/hierarchy"), {
          headers: getAuthHeaders()
        });
        if (!res.ok || cancelled) return;
        const report = (await res.json()) as Partial<InformationHierarchyReportDto>;
        const map: Record<string, PlannedMastershipTransitionDto[]> = {};
        for (const node of report.flatNodes || []) {
          if (node.plannedMastershipTransitions && node.plannedMastershipTransitions.length > 0) {
            map[node.id] = node.plannedMastershipTransitions;
          }
        }
        if (!cancelled) {
          setTransitionsByInfoId(map);
        }
      } catch (err) {
        console.error("[DataClassificationView] Kunde inte hämta masterskapsövergångar:", err);
      }
    };
    void loadHierarchyTransitions();
    return () => {
      cancelled = true;
    };
  }, [nodes.length]);

  const effectiveNodes = useMemo(
    () => nodes.map(n => optimisticNodes[n.id] ?? n),
    [nodes, optimisticNodes]
  );

  const infoHierarchyRows = useMemo<InformationHierarchyRow[]>(() => {
    const typedNodes = effectiveNodes as unknown as EANode[];
    const typedEdges = edges as unknown as EAEdge[];
    const infoNodes = effectiveNodes.filter(n => n.type === "Information");
    const infoById = new Map(infoNodes.map(n => [n.id, n]));

    const parentById = new Map<string, string>();
    const registerParent = (childId: string, parentId: string | null | undefined) => {
      if (!parentId || childId === parentId || !infoById.has(childId) || !infoById.has(parentId)) return;
      if (!parentById.has(childId)) parentById.set(childId, parentId);
    };

    for (const inf of infoNodes) registerParent(inf.id, inf.parentInformationId);
    for (const e of edges) {
      if (e.type === "CHILD_OF") registerParent(e.sourceId, e.targetId);
      else if (e.type === "PARENT_OF") registerParent(e.targetId, e.sourceId);
    }

    const rowById = new Map<string, InformationHierarchyRow>();
    const childrenById = new Map<string, string[]>();

    for (const n of infoNodes) {
      let level = 1;
      let currParent = parentById.get(n.id);
      const visited = new Set<string>([n.id]);
      while (currParent && !visited.has(currParent) && infoById.has(currParent)) {
        visited.add(currParent);
        level += 1;
        currParent = parentById.get(currParent);
      }

      const ownerNode =
        effectiveNodes.find(o => o.id === n.dataOwnerPersonId) ??
        effectiveNodes.find(o => o.id === n.ownerTeamId);
      const treeSecurity = resolveInformationTreeEffectiveSecurity(n.id, typedNodes, typedEdges);
      const nRec = n as unknown as Record<string, unknown>;
      const triStateFlags = {} as Record<InformationTriStateFlagName, boolean | null>;
      for (const flag of TRI_STATE_FLAGS) {
        const rawVal = nRec[flag];
        triStateFlags[flag] = typeof rawVal === "boolean" ? rawVal : null;
      }

      const resolvedParent = parentById.get(n.id) ?? null;
      if (resolvedParent) {
        const list = childrenById.get(resolvedParent) ?? [];
        list.push(n.id);
        childrenById.set(resolvedParent, list);
      }

      const domain = n.domain || (n.description?.includes("Ekonomi") ? "Ekonomi" : "Allmän Information");

      rowById.set(n.id, {
        raw: n,
        id: n.id,
        name: n.name,
        domain,
        parentInformationId: resolvedParent,
        level,
        ownLevel: normalizeOwnSecurityLevel(n.security),
        effectiveLevel: treeSecurity.effectiveSecurity as SecurityLevel | null,
        effectiveConfidentiality: treeSecurity.effectiveConfidentiality,
        owner: ownerNode?.name || "Informationsägare",
        triStateFlags,
        plannedMastershipTransitions: transitionsByInfoId[n.id] || []
      });
    }

    // Preorder DFS sort for tree display (L1 followed immediately by L2, L3, ...)
    const roots = Array.from(rowById.values())
      .filter(r => !r.parentInformationId)
      .sort((a, b) => a.name.localeCompare(b.name, "sv"));
    const ordered: InformationHierarchyRow[] = [];
    const visitedOut = new Set<string>();

    const appendSubtree = (row: InformationHierarchyRow) => {
      if (visitedOut.has(row.id)) return;
      visitedOut.add(row.id);
      ordered.push(row);
      const childRows = (childrenById.get(row.id) ?? [])
        .map(cid => rowById.get(cid))
        .filter((r): r is InformationHierarchyRow => Boolean(r))
        .sort((a, b) => a.name.localeCompare(b.name, "sv"));
      for (const ch of childRows) appendSubtree(ch);
    };

    for (const root of roots) appendSubtree(root);
    for (const r of rowById.values()) {
      if (!visitedOut.has(r.id)) appendSubtree(r);
    }
    return ordered;
  }, [effectiveNodes, edges, transitionsByInfoId]);

  const derivedSystemClassifications = useMemo(() => {
    const typedNodes = effectiveNodes as unknown as EANode[];
    const typedEdges = edges as unknown as EAEdge[];
    return effectiveNodes
      .filter(n => n.type === "Applikation" || n.type === "Service" || n.type === "Komponent")
      .map(obj => {
        const derived = deriveTechnicalObjectSecurity(obj.id, typedNodes, typedEdges);
        const handledCount = derived.linkedInformationIds.length;
        const handledNames = derived.linkedInformationNames.join(", ");
        if (!derived.derivedSecurity && handledCount === 0) {
          return {
            systemId: obj.id,
            systemName: obj.name,
            objectType: obj.type,
            derivedLevel: null as SecurityLevel | null,
            derivedConfidentiality: null as string | null,
            hasPii: false,
            hasArticle9: false,
            handledCount: 0,
            handledNames: "",
            reason: "Okunskap: Inga informationsobjekt har knutits till detta objekt i grafen. Klassas som 'Ej bedömt'."
          };
        }
        return {
          systemId: obj.id,
          systemName: obj.name,
          objectType: obj.type,
          derivedLevel: derived.derivedSecurity as SecurityLevel | null,
          derivedConfidentiality: derived.derivedConfidentiality,
          hasPii: derived.handlesGdpr,
          hasArticle9: derived.hasArticle9,
          handledCount,
          handledNames,
          reason: derived.hasArticle9
            ? `Härledd till Restricted (Artikel 9) från Information-trädet: ${handledNames}`
            : `Härledd till ${derived.derivedSecurity || "Ej bedömt"}${derived.derivedConfidentiality ? ` (${derived.derivedConfidentiality})` : ""} från ${handledCount} kopplade informationsobjekt (${handledNames}).`
        };
      });
  }, [effectiveNodes, edges]);

  const availableDomains = useMemo(
    () => Array.from(new Set(infoHierarchyRows.map(i => i.domain))),
    [infoHierarchyRows]
  );

  const filteredInfo = useMemo(() => {
    if (selectedDomain === "ALL") return infoHierarchyRows;
    return infoHierarchyRows.filter(i => i.domain === selectedDomain);
  }, [infoHierarchyRows, selectedDomain]);

  const handleUpdateInformationNode = async (updated: InformationGraphNodeRef) => {
    setSaveError(null);
    setOptimisticNodes(prev => ({ ...prev, [updated.id]: updated }));

    if (onUpdateNode) {
      onUpdateNode(updated);
      return;
    }

    setSavingNodeId(updated.id);
    try {
      const res = await fetch(getApiUrl("/api/graph/nodes"), {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify(updated)
      });
      if (notifyIfUnauthorized(res)) return;
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || `Kunde inte spara informationsobjekt (HTTP ${res.status})`);
      }
      await onDataMutated?.();
    } catch (err: unknown) {
      setSaveError(err instanceof Error ? err.message : "Kunde inte spara informationsändring.");
    } finally {
      setSavingNodeId(null);
    }
  };

  return (
    <div className="space-y-6 animate-fadeIn font-sans">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-sky-400 font-mono">
            Information Security &amp; GDPR (Issue #21 &amp; #347)
          </span>
          <h2 className="text-xl font-extrabold text-white flex items-center gap-2">
            🛡️ Dataklassning, Informationshierarki &amp; Trevärdesstyrning
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Informationsobjektet är master. Effektiv skyddsklass ärvs längs Information-trädet och okända flaggor visas ärligt som Ej bedömt (null).
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-slate-400">Domän:</span>
          <select
            aria-label="Filtrera informationsdomän"
            value={selectedDomain}
            onChange={e => setSelectedDomain(e.target.value)}
            className="bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white outline-none focus:border-sky-500 font-medium"
          >
            <option value="ALL">Alla informationsdomäner</option>
            {availableDomains.map(dom => (
              <option key={dom} value={dom}>{dom}</option>
            ))}
          </select>
        </div>
      </div>

      {saveError && (
        <div className="rounded-xl border border-rose-500/50 bg-rose-950/40 p-3 text-xs text-rose-200">
          <strong>Fel:</strong> {saveError}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-4 gap-3 bg-slate-950/80 p-3.5 rounded-2xl border border-slate-800 text-xs text-slate-300">
        <div>
          <strong className="text-purple-400 block mb-0.5">1. Trädbaserad master</strong>
          Informationsdomän → Informationsmängd ärver effektiv high-water-mark.
        </div>
        <div>
          <strong className="text-sky-400 block mb-0.5">2. Härledd systemnivå</strong>
          Applikation, Service &amp; Komponent ärver MAX-nivån från hanterat Information-träd.
        </div>
        <div>
          <strong className="text-rose-400 block mb-0.5">3. Artikel 9 = Restricted</strong>
          Känsliga personuppgifter (hälsa, fack) ger alltid högsta skyddsklass.
        </div>
        <div>
          <strong className="text-amber-400 block mb-0.5">4. Trevärde (null ≠ Nej)</strong>
          Obedömda flaggor visas som &ldquo;Ej bedömt&rdquo; och blandas aldrig ihop med &ldquo;Nej&rdquo;.
        </div>
      </div>

      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        <div className="p-4 border-b border-slate-800 bg-slate-950/60 flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
            🖥️ Systemens Härledda Säkerhetsnivåer ({derivedSystemClassifications.length})
          </h3>
          <span className="text-[10px] text-slate-500 font-mono">Dynamiskt beräknad från Information-träd</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-950/40 text-slate-400 text-[10px] uppercase tracking-wider">
                <th className="p-3 font-bold">Systemnamn</th>
                <th className="p-3 font-bold">Härledd Säkerhetsnivå</th>
                <th className="p-3 font-bold">GDPR-flaggor</th>
                <th className="p-3 font-bold">Kopplad Information</th>
                <th className="p-3 font-bold">Härledningsmotivering</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {derivedSystemClassifications.map(sys => {
                const badgeColor =
                  sys.derivedLevel === "Restricted"
                    ? "bg-rose-950/80 text-rose-300 border-rose-500/60"
                    : sys.derivedLevel === "Confidential"
                    ? "bg-amber-950/80 text-amber-300 border-amber-500/60"
                    : sys.derivedLevel === "Internal"
                    ? "bg-sky-950/80 text-sky-300 border-sky-500/60"
                    : sys.derivedLevel === "Public"
                    ? "bg-emerald-950/80 text-emerald-300 border-emerald-500/60"
                    : "bg-slate-950 text-slate-400 border-slate-700";

                return (
                  <tr key={sys.systemId} className="hover:bg-slate-800/30 transition-colors">
                    <td className="p-3 font-bold text-white text-xs">
                      <div>{sys.systemName}</div>
                      <span className="text-[9px] font-mono text-slate-400">{sys.objectType}</span>
                    </td>
                    <td className="p-3">
                      <span className={`px-2.5 py-1 rounded-full border text-[10px] font-extrabold uppercase tracking-wider font-mono shadow-xs ${badgeColor}`}>
                        {sys.derivedLevel ? `${sys.derivedLevel}${sys.derivedConfidentiality ? ` (${sys.derivedConfidentiality})` : ""}` : "⚠️ Ej bedömt"}
                      </span>
                    </td>
                    <td className="p-3">
                      <div className="flex gap-1.5 flex-wrap">
                        {sys.hasArticle9 && (
                          <span className="px-1.5 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-800 text-[8px] font-bold">
                            Artikel 9
                          </span>
                        )}
                        {sys.hasPii && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-800 text-[8px] font-bold">
                            Personuppgifter
                          </span>
                        )}
                        {!sys.hasPii && !sys.hasArticle9 && (
                          <span className="text-[10px] text-slate-500">-</span>
                        )}
                      </div>
                    </td>
                    <td className="p-3 text-slate-300 text-[11px]">
                      {sys.handledCount > 0 ? (
                        <span>{sys.handledNames} ({sys.handledCount} st)</span>
                      ) : (
                        <span className="text-amber-400 italic font-medium">Ingen information kopplad</span>
                      )}
                    </td>
                    <td className="p-3 text-[10.5px] text-slate-400 leading-relaxed">{sys.reason}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <InformationHierarchyTable
        rows={filteredInfo}
        allInfoRows={infoHierarchyRows}
        savingNodeId={savingNodeId}
        onChangeNode={updated => void handleUpdateInformationNode(updated)}
      />
    </div>
  );
}
