import { useState, useMemo } from "react";
import { deriveTechnicalObjectSecurity } from "./apmCoreTypes";
import type { EAEdge, EANode } from "./apmCoreTypes";

export type SecurityLevel = "Public" | "Internal" | "Confidential" | "Restricted";

export interface GraphNodeRef {
  id: string;
  type: string;
  name: string;
  description?: string;
  security?: string;
  gdpr?: boolean | null;
  ownerTeamId?: string;
}

export interface GraphEdgeRef {
  id: string;
  sourceId: string;
  targetId: string;
  type: string;
}

function normalizeSecurityLevel(raw?: string, gdpr?: boolean | null): SecurityLevel | null {
  if (gdpr && (!raw || raw.toLowerCase().includes("restricted"))) return "Restricted";
  const lower = (raw || "").toLowerCase();
  if (lower.includes("restricted") || lower === "c4" || lower === "c3" || lower === "k4") return "Restricted";
  if (lower.includes("confidential") || lower === "c2" || lower === "k3") return "Confidential";
  if (lower.includes("internal") || lower === "k2") return "Internal";
  if (lower.includes("public") || lower === "k1") return "Public";
  return gdpr ? "Confidential" : null;
}

export function DataClassificationView({
  nodes = [],
  edges = [],
  onUpdateNode
}: {
  nodes?: GraphNodeRef[];
  edges?: GraphEdgeRef[];
  onUpdateNode?: (node: GraphNodeRef) => void;
}) {
  const [selectedDomain, setSelectedDomain] = useState<string>("ALL");

  const infoObjects = useMemo(() => {
    return nodes
      .filter(n => n.type === "Information")
      .map(n => {
        const ownerNode = nodes.find(o => o.id === n.ownerTeamId);
        const level = normalizeSecurityLevel(n.security, n.gdpr);
        const isArticle9 = (n.security || "").toLowerCase().includes("art") || (n.description || "").toLowerCase().includes("artikel 9") || level === "Restricted";
        const hasPii = Boolean(n.gdpr);
        const domain = n.description?.includes("Ekonomi") || n.name.toLowerCase().includes("transaction")
          ? "Ekonomi"
          : n.name.toLowerCase().includes("customer") || n.name.toLowerCase().includes("kund")
          ? "Kunddata"
          : "Allmän Information";
        return {
          raw: n,
          id: n.id,
          name: n.name,
          domain,
          level,
          hasPii,
          hasSsn: hasPii,
          isArticle9,
          owner: ownerNode?.name || "Informationsägare"
        };
      });
  }, [nodes]);

  // Dynamically derive security level across Applikation, Service and Komponent using shared high-water-mark
  const derivedSystemClassifications = useMemo(() => {
    const typedNodes = nodes as unknown as EANode[];
    const typedEdges = edges as unknown as EAEdge[];
    return nodes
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
            ? `Härledd till Restricted (Artikel 9) från: ${handledNames}`
            : `Härledd till ${derived.derivedSecurity || "Ej bedömt"}${derived.derivedConfidentiality ? ` (${derived.derivedConfidentiality})` : ""} från ${handledCount} kopplade informationsobjekt (${handledNames}).`
        };
      });
  }, [nodes, edges]);

  const availableDomains = useMemo(() => {
    return Array.from(new Set(infoObjects.map(i => i.domain)));
  }, [infoObjects]);

  const filteredInfo = useMemo(() => {
    if (selectedDomain === "ALL") return infoObjects;
    return infoObjects.filter(i => i.domain === selectedDomain);
  }, [infoObjects, selectedDomain]);

  return (
    <div className="space-y-6 animate-fadeIn font-sans">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-sky-400 font-mono">
            Information Security & GDPR (Issue #21)
          </span>
          <h2 className="text-xl font-extrabold text-white flex items-center gap-2">
            🛡️ Dataklassning & Härledd Säkerhetsnivå
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Informationsobjektet är master för klassningen. Systemets skyddsnivå härleds automatiskt utifrån den mest känsliga information det hanterar.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-slate-400">Domän:</span>
          <select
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

      {/* 4 Core Principles Banner */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3 bg-slate-950/80 p-3.5 rounded-2xl border border-slate-800 text-xs text-slate-300">
        <div>
          <strong className="text-purple-400 block mb-0.5">1. Informationen är master</strong>
          Klassningen beslutas för informationen, aldrig för systemet.
        </div>
        <div>
          <strong className="text-sky-400 block mb-0.5">2. Härledd systemnivå</strong>
          Ett system får automatiskt MAX-nivån av den information det hanterar.
        </div>
        <div>
          <strong className="text-rose-400 block mb-0.5">3. Artikel 9 = Restricted</strong>
          Känsliga personuppgifter (hälsa, fack) ger alltid högsta skyddsklass.
        </div>
        <div>
          <strong className="text-amber-400 block mb-0.5">4. Saknad info = Okunskap</strong>
          Ett system utan kopplad information är &ldquo;Ej bedömt&rdquo;, inte Public.
        </div>
      </div>

      {/* Table 1: Derived System Classifications (Master view) */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        <div className="p-4 border-b border-slate-800 bg-slate-950/60 flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
            🖥️ Systemens Härledda Säkerhetsnivåer ({derivedSystemClassifications.length})
          </h3>
          <span className="text-[10px] text-slate-500 font-mono">Dynamiskt beräknad säkerhetsnivå</span>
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

      {/* Table 2: Information Objects Catalog (Master Source) */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        <div className="p-4 border-b border-slate-800 bg-slate-950/60 flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
            📄 Informationsobjekt (Master för klassning) ({filteredInfo.length})
          </h3>
          <span className="text-[10px] text-slate-500 font-mono">Beslutas av informationsägare</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-950/40 text-slate-400 text-[10px] uppercase tracking-wider">
                <th className="p-3 font-bold">Informationsobjekt</th>
                <th className="p-3 font-bold">Domän</th>
                <th className="p-3 font-bold">Beslutad Skyddsklass</th>
                <th className="p-3 font-bold">Personuppgifter</th>
                <th className="p-3 font-bold">Personnummer</th>
                <th className="p-3 font-bold">Artikel 9 (Känslig)</th>
                <th className="p-3 font-bold">Ansvarig Ägare</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {filteredInfo.map(info => (
                <tr key={info.id} className="hover:bg-slate-800/30 transition-colors">
                  <td className="p-3 font-bold text-white text-xs">{info.name}</td>
                  <td className="p-3 text-slate-400">{info.domain}</td>
                  <td className="p-3 font-mono font-bold">
                    {onUpdateNode ? (
                      <select
                        value={info.level || ""}
                        onChange={e => onUpdateNode({ ...info.raw, security: e.target.value || undefined })}
                        className="bg-slate-950 border border-slate-700 rounded px-2 py-0.5 text-[10px] text-white outline-none focus:border-sky-500"
                      >
                        <option value="">– (Ej bedömt)</option>
                        <option value="Public">Public</option>
                        <option value="Internal">Internal</option>
                        <option value="Confidential">Confidential</option>
                        <option value="Restricted">Restricted</option>
                      </select>
                    ) : (
                      <span className={`px-2 py-0.5 rounded text-[10px] border ${
                        info.level === "Restricted" ? "bg-rose-950 text-rose-300 border-rose-800" :
                        info.level === "Confidential" ? "bg-amber-950 text-amber-300 border-amber-800" :
                        info.level === "Internal" ? "bg-sky-950 text-sky-300 border-sky-800" :
                        info.level === "Public" ? "bg-emerald-950 text-emerald-300 border-emerald-800" :
                        "bg-slate-950 text-slate-400 border-slate-700"
                      }`}>
                        {info.level || "Ej bedömt"}
                      </span>
                    )}
                  </td>
                  <td className="p-3 text-slate-300">
                    {onUpdateNode ? (
                      <button
                        type="button"
                        onClick={() => onUpdateNode({ ...info.raw, gdpr: !info.hasPii })}
                        className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                          info.hasPii
                            ? "bg-amber-950/60 text-amber-300 border-amber-700"
                            : "bg-slate-950 text-slate-500 border-slate-800"
                        }`}
                      >
                        {info.hasPii ? "Ja (GDPR)" : "Nej"}
                      </button>
                    ) : (
                      info.hasPii ? "Ja" : "Nej"
                    )}
                  </td>
                  <td className="p-3 text-slate-300">{info.hasSsn ? "Ja" : "Nej"}</td>
                  <td className="p-3">
                    {info.isArticle9 ? (
                      <span className="text-rose-400 font-bold flex items-center gap-1">⚠️ Ja (Restricted)</span>
                    ) : (
                      <span className="text-slate-500">Nej</span>
                    )}
                  </td>
                  <td className="p-3 text-slate-300 font-medium">{info.owner}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
