import { useState, useEffect, useCallback, useMemo } from "react";
import { getApiUrl } from "./apiClient";

type DomainSubTab = "portfolio" | "cross_seams" | "hygiene";

export function ProductDomainView({ onGraphUpdated }: { onGraphUpdated?: () => void }) {
  const [subTab, setSubTab] = useState<DomainSubTab>("portfolio");
  const [portfolioData, setPortfolioData] = useState<any | null>(null);
  const [crossData, setCrossData] = useState<any | null>(null);
  const [selectedDomainId, setSelectedDomainId] = useState<string>("dom-1");
  const [includeDescendants, setIncludeDescendants] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(true);
  const [selectedAssignMap, setSelectedAssignMap] = useState<Record<string, string>>({});
  const [assignBusy, setAssignBusy] = useState<boolean>(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const headers = { Authorization: `Bearer ${token}` };
      const [pRes, cRes] = await Promise.all([
        fetch(getApiUrl(`/api/product-domains?includeDescendants=${includeDescendants}`), { headers }),
        fetch(getApiUrl("/api/product-domains/cross-seams"), { headers })
      ]);
      if (pRes.ok) {
        const pJson = await pRes.json();
        setPortfolioData(pJson);
        const initAssign: Record<string, string> = {};
        for (const u of pJson.unassignedObjects || []) {
          if (u.suggestedDomainId) initAssign[u.objectId] = u.suggestedDomainId;
        }
        setSelectedAssignMap(initAssign);
      }
      if (cRes.ok) {
        setCrossData(await cRes.json());
      }
    } catch (err) {
      console.error("Kunde inte ladda produktområdesdata:", err);
    } finally {
      setLoading(false);
    }
  }, [includeDescendants]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const domains: any[] = useMemo(() => portfolioData?.domains || [], [portfolioData?.domains]);
  const rootDomains = useMemo(() => domains.filter(d => !d.parentDomainId), [domains]);
  const selectedDomain = useMemo(
    () => domains.find(d => d.id === selectedDomainId) || domains[0] || null,
    [domains, selectedDomainId]
  );

  const domainDeviations = useMemo(() => {
    if (!portfolioData?.deviations || !selectedDomain) return [];
    const scope = includeDescendants
      ? new Set([selectedDomain.id, ...(selectedDomain.childDomainIds || [])])
      : new Set([selectedDomain.id]);
    return portfolioData.deviations.filter((dev: any) => scope.has(dev.domainId));
  }, [portfolioData, selectedDomain, includeDescendants]);

  const handleBulkAssignSuggested = async () => {
    const entries = Object.entries(selectedAssignMap).filter(([, domId]) => Boolean(domId));
    if (entries.length === 0) return;
    setAssignBusy(true);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const res = await fetch(getApiUrl("/api/product-domains/assign"), {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          assignments: entries.map(([objectId, domainId]) => ({ objectId, domainId }))
        })
      });
      if (res.ok) {
        await loadAll();
        onGraphUpdated?.();
      }
    } finally {
      setAssignBusy(false);
    }
  };

  const handleMarkCrossDomain = async (objectId: string, crossDomain: boolean) => {
    setAssignBusy(true);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const res = await fetch(getApiUrl("/api/product-domains/assign"), {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          assignments: [{ objectId, intentionallyCrossDomain: crossDomain }]
        })
      });
      if (res.ok) {
        await loadAll();
        onGraphUpdated?.();
      }
    } finally {
      setAssignBusy(false);
    }
  };

  return (
    <div className="space-y-6 animate-fadeIn font-sans">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-sky-400 font-mono">
            Area Architect Workspace &amp; Cross-Domain Seams (A8-01..08 • #117 &amp; #118)
          </span>
          <h2 className="text-xl font-extrabold text-white flex items-center gap-2 mt-0.5">
            <span>🏢</span>
            <span>Produktområden, Ansvarstriangel &amp; Tvärdomän-sömmar</span>
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Hierarkisk domänstyrning, Transition/Target-spårning, gränsöverskridande skjuvningsanalys och smart hygienkö.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 bg-slate-950 p-1.5 rounded-xl border border-slate-800">
          <button
            type="button"
            onClick={() => setSubTab("portfolio")}
            className={`px-3.5 py-2 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${
              subTab === "portfolio"
                ? "bg-sky-950/90 text-sky-200 border border-sky-500/70"
                : "text-slate-400 hover:text-white border border-transparent"
            }`}
          >
            🏛️ Områdesportfölj &amp; Hierarki (A8-01..03, 06, 07)
          </button>
          <button
            type="button"
            onClick={() => setSubTab("cross_seams")}
            className={`px-3.5 py-2 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${
              subTab === "cross_seams"
                ? "bg-purple-950/90 text-purple-200 border border-purple-500/70"
                : "text-slate-400 hover:text-white border border-transparent"
            }`}
          >
            ⇄ Tvärdomän-sömmar &amp; Överlapp (A8-04, 05)
            {crossData?.budgetExceededCount > 0 && (
              <span className="ml-2 px-1.5 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/50 text-[10px] font-mono">
                {crossData.budgetExceededCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSubTab("hygiene")}
            className={`px-3.5 py-2 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${
              subTab === "hygiene"
                ? "bg-emerald-950/90 text-emerald-200 border border-emerald-500/70"
                : "text-slate-400 hover:text-white border border-transparent"
            }`}
          >
            🧹 Hygienkö &amp; Områdeslösa (A8-08)
            {portfolioData?.unassignedCount > 0 && (
              <span className="ml-2 px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/50 text-[10px] font-mono">
                {portfolioData.unassignedCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {loading && !portfolioData ? (
        <div className="p-10 text-center text-xs text-slate-400 bg-slate-900/60 border border-slate-800 rounded-2xl">
          Läser in produktområden och tvärdomän-sömmar...
        </div>
      ) : null}

      {subTab === "portfolio" && selectedDomain && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Hierarkiträd (A8-02) */}
          <div className="lg:col-span-4 space-y-3 bg-slate-900/90 border border-slate-800 rounded-2xl p-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
              <span className="text-xs font-extrabold text-white">Hierarkiträd (A8-02)</span>
              <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeDescendants}
                  onChange={e => setIncludeDescendants(e.target.checked)}
                  className="accent-sky-500 rounded"
                />
                <span>Rulla upp underområden</span>
              </label>
            </div>

            <div className="space-y-2">
              {rootDomains.map(root => {
                const children = domains.filter(c => c.parentDomainId === root.id);
                return (
                  <div key={root.id} className="space-y-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedDomainId(root.id)}
                      className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer ${
                        selectedDomain.id === root.id
                          ? "bg-sky-950/70 border-sky-500/70 text-white"
                          : "bg-slate-950/70 border-slate-800 text-slate-300 hover:border-slate-700"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-extrabold">{root.name}</span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-900 border border-slate-700">
                          {root.rolledUpObjectCount} obj
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400 font-mono mt-1">
                        {root.cloudDomainTag} • {(root.rolledUpAnnualTcoSek / 1000).toLocaleString("sv-SE")} tkr/år
                      </div>
                    </button>

                    {children.map(child => (
                      <button
                        key={child.id}
                        type="button"
                        onClick={() => setSelectedDomainId(child.id)}
                        className={`w-[calc(100%-1.25rem)] ml-5 text-left p-2.5 rounded-xl border transition-all cursor-pointer ${
                          selectedDomain.id === child.id
                            ? "bg-sky-950/70 border-sky-500/70 text-white"
                            : "bg-slate-950/50 border-slate-800/80 text-slate-300 hover:border-slate-700"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold">↳ {child.name}</span>
                          <span className="text-[10px] font-mono text-sky-300">{child.rolledUpObjectCount} obj</span>
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono">{child.cloudDomainTag}</div>
                      </button>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Vald områdesdetalj */}
          <div className="lg:col-span-8 space-y-4">
            {/* Ansvarstriangel (A8-03) & KPI */}
            <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-extrabold text-white">{selectedDomain.name}</h3>
                  <p className="text-xs text-slate-400">{selectedDomain.description}</p>
                </div>
                <div className="flex items-center gap-2 text-[10px] font-mono">
                  <span className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-sky-300">
                    Klassning: {selectedDomain.highestConfidentiality || "– (Ej bedömt)"}{selectedDomain.highestSecurity ? ` (${selectedDomain.highestSecurity})` : ""} {selectedDomain.handlesGdpr ? "• GDPR" : ""}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-emerald-300">
                    TCO: {(selectedDomain.rolledUpAnnualTcoSek / 1000).toLocaleString("sv-SE")} tkr/år
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                  <div className="text-[10px] uppercase text-purple-400 font-bold">Områdesarkitekt (Målbild)</div>
                  <div className="text-xs font-extrabold text-white mt-0.5">
                    {selectedDomain.responsibility?.areaArchitectName}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                  <div className="text-[10px] uppercase text-sky-400 font-bold">Produktägare (Prioritering)</div>
                  <div className="text-xs font-extrabold text-white mt-0.5">
                    {selectedDomain.responsibility?.productOwnerName}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                  <div className="text-[10px] uppercase text-emerald-400 font-bold">Operativt Ägarteam</div>
                  <div className="text-xs font-extrabold text-white mt-0.5">
                    {selectedDomain.responsibility?.ownerTeamName}
                  </div>
                </div>
              </div>
            </div>

            {/* Områdesportfölj & Transition/Target (A8-01, A8-06) */}
            <div className="rounded-2xl bg-slate-900/90 border border-slate-800 overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-800 text-xs font-extrabold text-white flex items-center justify-between">
                <span>Applikationer, Servicar, Komponenter &amp; Processer i området (A8-01, A8-06)</span>
                <span className="text-[10px] font-mono text-slate-400">
                  Transition/Target: {selectedDomain.transitionOrTargetCount} st
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-950/80 text-[10px] uppercase text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5">Objekt</th>
                      <th className="px-4 py-2.5">Läge / TIME</th>
                      <th className="px-4 py-2.5">Skuld / Kritikalitet</th>
                      <th className="px-4 py-2.5">Härledd Klassning</th>
                      <th className="px-4 py-2.5">Initiativ &amp; Måldatum (A8-06)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80">
                    {(selectedDomain.objects || []).map((obj: any) => (
                      <tr key={obj.id} className="hover:bg-slate-800/30">
                        <td className="px-4 py-2.5">
                          <div className="font-bold text-white">{obj.name}</div>
                          <div className="text-[10px] text-slate-400 font-mono">
                            {obj.type} • {obj.domainName}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px]">
                          <span className={obj.architectureState ? "text-sky-300 font-bold" : "text-slate-500"}>
                            {obj.architectureState || "– (Ej bedömt)"}
                          </span>{" "}
                          • {obj.portfolioAction || "– (Ej bedömt)"}
                        </td>
                        <td className="px-4 py-2.5 text-[11px]">
                          Skuld: <strong className={obj.techDebt === "Critical" || obj.techDebt === "High" ? "text-rose-300" : obj.techDebt ? "text-slate-200" : "text-slate-500"}>{obj.techDebt || "Ej bedömt"}</strong> • {obj.criticality || "Ej bedömt"}
                        </td>
                        <td className="px-4 py-2.5 text-[11px]">
                          <div className="font-mono">
                            {obj.derivedSecurity
                              ? `${obj.derivedSecurity}${obj.derivedConfidentiality ? ` (${obj.derivedConfidentiality})` : ""}`
                              : <span className="text-slate-500">– (Ej bedömt)</span>}{" "}
                            {obj.handlesGdpr ? <span className="text-amber-300 font-bold">• GDPR</span> : ""}
                          </div>
                          {Array.isArray(obj.linkedInformationNames) && obj.linkedInformationNames.length > 0 && (
                            <div className="text-[9px] text-slate-500 truncate max-w-[200px]" title={obj.linkedInformationNames.join(", ")}>
                              Ärvd från: {obj.linkedInformationNames.join(", ")}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-[11px]">
                          {obj.replacementInitiative ? (
                            <div>
                              <span className="font-bold text-purple-300">{obj.replacementInitiative.changeType}</span> i{" "}
                              <span className="text-slate-200">{obj.replacementInitiative.initiativeName}</span>
                              {obj.replacementInitiative.targetQuarter && (
                                <span className="ml-1 font-mono text-[10px] text-emerald-300">
                                  ({obj.replacementInitiative.targetQuarter})
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-500">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Avvikelser i produktområdet (A8-07) */}
            <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-4 space-y-2.5">
              <div className="text-xs font-extrabold text-white">
                Arkitektur- &amp; Förvaltningsavvikelser i området (A8-07) — {domainDeviations.length} st
              </div>
              {domainDeviations.length === 0 ? (
                <div className="text-xs text-emerald-300">✓ Inga öppna avvikelser i valt produktområde.</div>
              ) : (
                <div className="space-y-2">
                  {domainDeviations.map((dev: any, idx: number) => (
                    <div key={idx} className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div>
                        <span className="px-2 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-500/50 text-[10px] font-mono font-bold mr-2">
                          {dev.category}
                        </span>
                        <strong className="text-white">{dev.objectName}</strong>:{" "}
                        <span className="text-slate-300">{dev.description}</span>
                      </div>
                      <span className="text-[10px] font-mono text-sky-300">
                        Åtgärdsägare: {dev.actionOwnerTeamName}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {subTab === "cross_seams" && crossData && (
        <div className="space-y-5">
          {/* A8-04 Gränsöverskridande integrationer med skjuvningskraft */}
          <div className="rounded-2xl bg-slate-900/90 border border-slate-800 overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-extrabold text-white">
                  Gränsöverskridande Integrationer &amp; Domänskjuvning (A8-04)
                </h3>
                <p className="text-xs text-slate-400">
                  Alla beroenden som korsar en produktområdesgräns, berikade med skjuvningskraft S = K · |log10(τa) − log10(τb)| och mönstervarningar.
                </p>
              </div>
              <span className="px-3 py-1 rounded-full bg-purple-950 text-purple-200 border border-purple-500/50 text-xs font-mono font-bold">
                {crossData.crossDomainSeamsCount} tvärdomän-kanter
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-950/80 text-[10px] uppercase text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5">Från Objekt (Område)</th>
                    <th className="px-4 py-2.5">Till Objekt (Område)</th>
                    <th className="px-4 py-2.5">Kontrakt / Typ</th>
                    <th className="px-4 py-2.5">Skjuvning (S)</th>
                    <th className="px-4 py-2.5">Gränsvarning / GDPR</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {(crossData.crossDomainSeams || []).map((cs: any) => (
                    <tr key={cs.id} className="hover:bg-slate-800/30">
                      <td className="px-4 py-2.5">
                        <div className="font-bold text-white">{cs.sourceObjectName}</div>
                        <div className="text-[10px] text-sky-300 font-mono">{cs.sourceDomainName}</div>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-bold text-white">{cs.targetObjectName}</div>
                        <div className="text-[10px] text-emerald-300 font-mono">{cs.targetDomainName}</div>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-slate-300">{cs.protocolOrContract}</td>
                      <td className="px-4 py-2.5 font-mono">
                        <span className={cs.exceedsBudget ? "text-rose-400 font-extrabold" : "text-emerald-300 font-bold"}>
                          S = {cs.shear}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-[11px]">
                        {cs.patternWarning && <div className="text-rose-300 font-bold">⚠ {cs.patternWarning}</div>}
                        {cs.transportsGdpr && <span className="text-amber-300 font-mono text-[10px]">GDPR / Personuppgifter</span>}
                        {!cs.patternWarning && !cs.transportsGdpr && <span className="text-slate-500">Stabil gränssöm</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* A8-05 Delade Förmågor & Informationsdomäner över områdesgräns */}
          <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-white">
              Delade Förmågor &amp; Informationsdomäner över Produktområdesgräns (A8-05 — Conway-indikatorer)
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {(crossData.sharedBoundaries || []).map((sb: any) => (
                <div
                  key={sb.sharedObjectId}
                  className={`p-4 rounded-xl border space-y-2 ${
                    sb.dualMasterConflict
                      ? "bg-rose-950/25 border-rose-500/60"
                      : "bg-slate-950 border-slate-800"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-white text-xs">
                      {sb.sharedObjectName} ({sb.sharedObjectType})
                    </span>
                    {sb.dualMasterConflict && (
                      <span className="px-2 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-500/60 text-[10px] font-bold">
                        ⚠ Dubbelmaster över områdesgräns
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-amber-200/90">{sb.conwayWarning}</p>
                  <div className="space-y-1 pt-1">
                    {sb.domains.map((d: any) => (
                      <div key={d.domainId} className="text-[11px] text-slate-300">
                        <strong className="text-sky-300">{d.domainName}:</strong>{" "}
                        {d.objects.map((o: any) => `${o.name} (${o.role})`).join(", ")}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {subTab === "hygiene" && portfolioData && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8 rounded-2xl bg-slate-900/90 border border-slate-800 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-extrabold text-white">
                  Arbetskö: Objekt utan kopplat Produktområde (A8-08)
                </h3>
                <p className="text-xs text-slate-400">
                  Systemet föreslår automatiskt produktområde utifrån exponerande applikation eller ägarteamets primära hemvist.
                </p>
              </div>
              <button
                type="button"
                disabled={assignBusy || (portfolioData.unassignedObjects || []).length === 0}
                onClick={handleBulkAssignSuggested}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-extrabold cursor-pointer"
              >
                ✓ Tilldela valda områden ({Object.keys(selectedAssignMap).length})
              </button>
            </div>

            {(portfolioData.unassignedObjects || []).length === 0 ? (
              <div className="p-6 rounded-xl bg-slate-950 border border-emerald-500/40 text-emerald-300 text-xs">
                ✓ Alla tekniska objekt har antingen ett produktområde eller är markerade som gemensam plattform!
              </div>
            ) : (
              <div className="space-y-2.5">
                {(portfolioData.unassignedObjects || []).map((u: any) => (
                  <div key={u.objectId} className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="font-bold text-white">
                        {u.objectName} <span className="text-[10px] font-mono text-slate-400">({u.objectType})</span>
                      </div>
                      {u.suggestionReason && (
                        <div className="text-[11px] text-emerald-300 mt-0.5">💡 Förslag: {u.suggestionReason}</div>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        value={selectedAssignMap[u.objectId] || ""}
                        onChange={e => setSelectedAssignMap(prev => ({ ...prev, [u.objectId]: e.target.value }))}
                        className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                      >
                        <option value="">-- Välj produktområde --</option>
                        {domains.map(d => (
                          <option key={d.id} value={d.id}>
                            {d.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => handleMarkCrossDomain(u.objectId, true)}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-purple-200 text-[10px] font-bold cursor-pointer"
                      >
                        Markera gemensam plattform
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-4 rounded-2xl bg-slate-900/90 border border-slate-800 p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-white">
              Medvetet områdesoberoende ({portfolioData.intentionallyCrossDomainCount})
            </h3>
            <p className="text-xs text-slate-400">
              Delade plattformskomponenter och koncernstandarder som betjänar flera produktområden och därför inte räknas som kvalitetsluckor.
            </p>
            <div className="space-y-2">
              {(portfolioData.intentionallyCrossDomainObjects || []).map((obj: any) => (
                <div key={obj.id} className="p-3 rounded-xl bg-slate-950 border border-purple-500/30 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-bold text-purple-200">{obj.name}</div>
                    <div className="text-[10px] text-slate-400 font-mono">{obj.type} • {obj.ownerTeamName || "Plattform"}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleMarkCrossDomain(obj.id, false)}
                    className="text-[10px] text-slate-400 hover:text-white cursor-pointer"
                  >
                    Återför
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
