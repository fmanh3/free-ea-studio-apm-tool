import { useState, useEffect, useCallback, useMemo } from "react";
import { ProcurementWorkspacePanel } from "./ProcurementWorkspacePanel";
import { DecisionComparisonMatrixView } from "./DecisionComparisonMatrixView";

const getApiUrl = (path: string) => {
  const isDev = window.location.hostname === "localhost" && window.location.port !== "8080";
  return `${isDev ? "http://localhost:8080" : ""}${path}`;
};

type SubTab = "initiatives" | "hotspots" | "library" | "baseline_p25" | "procurement" | "comparison_matrix";

export function InitiativesHubView({
  nodes = [],
  onDataChanged
}: {
  nodes?: any[];
  onDataChanged?: () => void;
}) {
  const [subTab, setSubTab] = useState<SubTab>("initiatives");
  const [initiatives, setInitiatives] = useState<any[]>([]);
  const [selectedId, setSelectedId] = useState<string>("init-slag-1");
  const [inspectOptionId, setInspectOptionId] = useState<string>("");
  const [detail, setDetail] = useState<any>(null);
  const [derivedBfs, setDerivedBfs] = useState<any>(null);
  const [maxHops, setMaxHops] = useState<number>(2);

  // Hotspots & Overlap
  const [intersections, setIntersections] = useState<any[]>([]);
  const [overlap, setOverlap] = useState<any[]>([]);

  // Requirement Library
  const [libMeta, setLibMeta] = useState<any>(null);
  const [selectedVer, setSelectedVer] = useState<number>(2);
  const [deliveryFilter, setDeliveryFilter] = useState<string>("ALL");
  const [libReqs, setLibReqs] = useState<any>({ requirements: [], customRequirements: [] });
  const [verDiff, setVerDiff] = useState<any>(null);
  const [customTitle, setCustomTitle] = useState("");
  const [customText, setCustomText] = useState("");
  const [customArea, setCustomArea] = useState("Verksamhetsspecifikt");

  // Baseline & P25
  const [baselineDelivery, setBaselineDelivery] = useState<"SaaS" | "Egen drift" | "On-prem">("Egen drift");
  const [baselinePreview, setBaselinePreview] = useState<any>(null);
  const [p25ReviewerId, setP25ReviewerId] = useState<string>("person-1");
  const [p25Comment, setP25Comment] = useState<string>("");
  const [p25ResultMsg, setP25ResultMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Add Impact Form
  const [newImpObjId, setNewImpObjId] = useState<string>("");
  const [newImpType, setNewImpType] = useState<string>("Förändras");
  const [newImpRationale, setNewImpRationale] = useState<string>("");

  const headers = useMemo(() => {
    const token = localStorage.getItem("labb_token") || "";
    return {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`
    };
  }, []);

  const loadInitiatives = useCallback(async () => {
    try {
      const res = await fetch(getApiUrl("/api/initiatives"), { headers });
      if (res.ok) {
        const list = await res.json();
        setInitiatives(list);
      }
    } catch (err) {
      console.error("Kunde inte hämta initiativ:", err);
    }
  }, [headers]);

  const loadSelectedDetail = useCallback(async () => {
    if (!selectedId) return;
    try {
      const q = inspectOptionId ? `?optionId=${encodeURIComponent(inspectOptionId)}` : "";
      const [detRes, bfsRes] = await Promise.all([
        fetch(getApiUrl(`/api/initiatives/${selectedId}${q}`), { headers }),
        fetch(
          getApiUrl(
            `/api/initiatives/${selectedId}/derived-impact?maxHops=${maxHops}${
              inspectOptionId ? `&optionId=${encodeURIComponent(inspectOptionId)}` : ""
            }`
          ),
          { headers }
        )
      ]);
      if (detRes.ok) setDetail(await detRes.json());
      if (bfsRes.ok) setDerivedBfs(await bfsRes.json());
    } catch (err) {
      console.error("Kunde inte ladda initiativdetalj:", err);
    }
  }, [selectedId, inspectOptionId, maxHops, headers]);

  const loadHotspotsAndOverlap = useCallback(async () => {
    try {
      const [intRes, ovRes] = await Promise.all([
        fetch(getApiUrl("/api/intersections"), { headers }),
        fetch(getApiUrl("/api/initiatives-overlap"), { headers })
      ]);
      if (intRes.ok) {
        const d = await intRes.json();
        setIntersections(d.intersections || []);
      }
      if (ovRes.ok) {
        const d = await ovRes.json();
        setOverlap(d.overlap || []);
      }
    } catch (err) {
      console.error("Kunde inte hämta skärningspunkter:", err);
    }
  }, [headers]);

  const loadLibrary = useCallback(async () => {
    try {
      const q = new URLSearchParams({ versionNumber: String(selectedVer) });
      if (deliveryFilter !== "ALL") q.set("leveransform", deliveryFilter);
      if (selectedId) q.set("initiativeId", selectedId);

      const [metaRes, reqRes, diffRes] = await Promise.all([
        fetch(getApiUrl("/api/requirement-libraries"), { headers }),
        fetch(getApiUrl(`/api/requirement-libraries/requirements?${q.toString()}`), { headers }),
        fetch(getApiUrl("/api/requirement-libraries/compare?from=1&to=2"), { headers })
      ]);
      if (metaRes.ok) setLibMeta(await metaRes.json());
      if (reqRes.ok) setLibReqs(await reqRes.json());
      if (diffRes.ok) setVerDiff(await diffRes.json());
    } catch (err) {
      console.error("Kunde inte ladda kravbibliotek:", err);
    }
  }, [selectedVer, deliveryFilter, selectedId, headers]);

  const loadBaselinePreview = useCallback(async () => {
    if (!selectedId) return;
    try {
      const res = await fetch(getApiUrl(`/api/initiatives/${selectedId}/baseline`), {
        method: "POST",
        headers,
        body: JSON.stringify({ deliveryForm: baselineDelivery, freeze: false })
      });
      if (res.ok) {
        const d = await res.json();
        setBaselinePreview(d.preview);
      }
    } catch (err) {
      console.error("Kunde inte förhandsgranska kravbild:", err);
    }
  }, [selectedId, baselineDelivery, headers]);

  useEffect(() => {
    loadInitiatives();
  }, [loadInitiatives]);

  useEffect(() => {
    loadSelectedDetail();
  }, [loadSelectedDetail]);

  useEffect(() => {
    if (subTab === "hotspots") loadHotspotsAndOverlap();
    if (subTab === "library") loadLibrary();
    if (subTab === "baseline_p25") loadBaselinePreview();
  }, [subTab, loadHotspotsAndOverlap, loadLibrary, loadBaselinePreview]);

  const handleSelectWinningOption = async (optionId: string | undefined) => {
    if (!detail) return;
    await fetch(getApiUrl("/api/initiatives"), {
      method: "POST",
      headers,
      body: JSON.stringify({ id: detail.id, name: detail.name, selectedOptionId: optionId })
    });
    setInspectOptionId(optionId || "");
    await loadInitiatives();
    await loadSelectedDetail();
  };

  const handleAddImpact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newImpObjId || !selectedId) return;
    const obj = nodes.find(n => n.id === newImpObjId);
    if (!obj) return;
    await fetch(getApiUrl(`/api/initiatives/${selectedId}/impacts`), {
      method: "POST",
      headers,
      body: JSON.stringify({
        objectId: obj.id,
        objectName: obj.name,
        objectType: obj.type,
        changeType: newImpType,
        changeCategories: ["Integration"],
        rationale: newImpRationale || "Registrerad via Initiativ-hubben"
      })
    });
    setNewImpObjId("");
    setNewImpRationale("");
    await loadSelectedDetail();
    onDataChanged?.();
  };

  const handleCreateCustomReq = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customTitle.trim() || !customText.trim()) return;
    await fetch(getApiUrl("/api/requirement-libraries/custom"), {
      method: "POST",
      headers,
      body: JSON.stringify({
        initiativeId: selectedId,
        area: customArea,
        title: customTitle.trim(),
        requirementText: customText.trim(),
        mustOrShould: "Skall",
        leveransformer: ["SaaS", "Egen drift", "On-prem"]
      })
    });
    setCustomTitle("");
    setCustomText("");
    await loadLibrary();
  };

  const handleFreezeBaseline = async () => {
    const res = await fetch(getApiUrl(`/api/initiatives/${selectedId}/baseline`), {
      method: "POST",
      headers,
      body: JSON.stringify({ deliveryForm: baselineDelivery, freeze: true })
    });
    if (res.ok) {
      await loadSelectedDetail();
      await loadBaselinePreview();
    }
  };

  const handleSubmitP25 = async (decision: "Godkänd" | "Återremitterad") => {
    setP25ResultMsg(null);
    const person = nodes.find(n => n.id === p25ReviewerId);
    const res = await fetch(getApiUrl(`/api/initiatives/${selectedId}/p25-review`), {
      method: "POST",
      headers,
      body: JSON.stringify({
        reviewerPersonId: p25ReviewerId,
        reviewerName: person?.name || p25ReviewerId,
        decision,
        comment: p25Comment
      })
    });
    const data = await res.json();
    if (res.status === 409) {
      setP25ResultMsg({ ok: false, text: data.error });
    } else if (res.ok) {
      setP25ResultMsg({ ok: true, text: `Oberoende P25-beslut '${decision}' registrerat av ${person?.name || p25ReviewerId}!` });
      await loadSelectedDetail();
    } else {
      setP25ResultMsg({ ok: false, text: data.error || "Fel vid P25-prövning." });
    }
  };

  const peopleNodes = useMemo(() => {
    const list = nodes.filter(n => n.type === "Person");
    return list.length > 0
      ? list
      : [
          { id: "person-0", name: "Anna Lindqvist", roleTitle: "CISO (Oberoende)" },
          { id: "person-1", name: "Erik Bergström", roleTitle: "Lösningsarkitekt" },
          { id: "person-3", name: "Mikael Ek", roleTitle: "Initiativägare" }
        ];
  }, [nodes]);

  return (
    <div className="space-y-6 animate-fadeIn font-sans">
      {/* Header & Sub-navigation */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-purple-400 font-mono">
            Zon 4: Initiativ-, Påverkans- &amp; Upphandlingsmotor (Issues #83–#88)
          </span>
          <h2 className="text-lg font-extrabold text-white mt-0.5">
            Kampanjer, Hotspots, Kravbibliotek &amp; Fryst Kravbild (P25)
          </h2>
        </div>
        <div className="flex flex-wrap gap-1.5 bg-slate-950 p-1.5 rounded-xl border border-slate-800">
          {[
            { id: "initiatives", label: "1. Initiativ & Alternativmatris" },
            { id: "hotspots", label: "2. Skärningspunkter & Överlapp" },
            { id: "library", label: "3. Kravbibliotek & Egna krav" },
            { id: "baseline_p25", label: "4. Fryst Kravbild & Jäv (P25)" },
            { id: "procurement", label: "5. Upphandling & Kandidater (#111–#112)" },
            { id: "comparison_matrix", label: "6. Jämförelsematris & RFI .xlsx (#113–#114)" }
          ].map(t => (
            <button
              key={t.id}
              onClick={() => setSubTab(t.id as SubTab)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                subTab === t.id ? "bg-purple-600 text-white shadow" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Initiative Selector Bar */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <span className="text-xs font-bold text-slate-400">Aktivt Initiativ (Kampanj › Slag):</span>
          <select
            value={selectedId}
            onChange={e => {
              setSelectedId(e.target.value);
              setInspectOptionId("");
              setP25ResultMsg(null);
            }}
            className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs font-bold text-purple-300 outline-none"
          >
            {initiatives.map(init => (
              <option key={init.id} value={init.id}>
                {init.level === "Slag" && init.parentInitiativeId ? "↳ " : ""}
                [{init.level}] {init.name} ({init.startQuarter ? `${init.startQuarter}–${init.endQuarter}` : "Okänd tid"})
              </option>
            ))}
          </select>
        </div>
        {detail?.options?.length > 0 && (
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-slate-400">Inspektera/besluta alternativ:</span>
            <select
              value={inspectOptionId || detail.selectedOptionId || ""}
              onChange={e => handleSelectWinningOption(e.target.value || undefined)}
              className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-emerald-300 font-bold"
            >
              <option value="">-- Ännu ej valt (visar Villkorad) --</option>
              {detail.options.map((o: any) => (
                <option key={o.id} value={o.id}>
                  {o.name} ({o.deliveryForm})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* SUBTAB 1: INITIATIV, VILLKORAD PÅVERKAN, ALTERNATIVMATRIS & BFS 1-3 LED */}
      {subTab === "initiatives" && detail && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Impacts Table */}
            <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex justify-between items-center border-b border-slate-800 pb-2">
                <h3 className="text-sm font-bold text-white">Påverkansrader ({detail.impacts?.length || 0} objekt)</h3>
                <span className="text-[10px] font-mono text-slate-400">Dynamiskt läge: Gäller / Villkorad / Bortvald</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-500 uppercase text-[10px]">
                      <th className="py-2 px-2">Objekt</th>
                      <th className="py-2 px-2">Förändring</th>
                      <th className="py-2 px-2">Förändringsslag</th>
                      <th className="py-2 px-2">Läge</th>
                      <th className="py-2 px-2">Motivering</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/50">
                    {(detail.impacts || []).map((imp: any) => (
                      <tr key={imp.id} className={imp.lage === "Bortvald" ? "opacity-45" : ""}>
                        <td className="py-2.5 px-2">
                          <div className="font-bold text-white">{imp.objectName}</div>
                          <div className="text-[10px] text-slate-500 font-mono">{imp.objectType}</div>
                        </td>
                        <td className="py-2.5 px-2">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                              imp.changeType === "Avvecklas"
                                ? "bg-rose-950 text-rose-300 border-rose-500/40"
                                : imp.changeType === "Införs"
                                  ? "bg-emerald-950 text-emerald-300 border-emerald-500/40"
                                  : imp.changeType === "Ej påverkad"
                                    ? "bg-slate-800 text-slate-400 border-slate-700"
                                    : "bg-amber-950 text-amber-300 border-amber-500/40"
                            }`}
                          >
                            {imp.changeType}
                          </span>
                        </td>
                        <td className="py-2.5 px-2 text-[10px] text-slate-300 font-mono">
                          {(imp.changeCategories || []).join(", ") || "—"}
                        </td>
                        <td className="py-2.5 px-2">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              imp.lage === "Gäller"
                                ? "bg-emerald-500/15 text-emerald-300"
                                : imp.lage === "Villkorad"
                                  ? "bg-amber-500/15 text-amber-300"
                                  : "bg-slate-800 text-slate-500 line-through"
                            }`}
                          >
                            {imp.lage}
                          </span>
                        </td>
                        <td className="py-2.5 px-2 text-[11px] text-slate-400">{imp.rationale || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Add Impact Form */}
              <form onSubmit={handleAddImpact} className="pt-3 border-t border-slate-800 grid grid-cols-1 md:grid-cols-4 gap-2 text-xs">
                <select
                  value={newImpObjId}
                  onChange={e => setNewImpObjId(e.target.value)}
                  className="bg-slate-950 border border-slate-800 rounded p-2 text-white"
                >
                  <option value="">-- Välj objekt i grafen --</option>
                  {nodes.map(n => (
                    <option key={n.id} value={n.id}>
                      {n.name} ({n.type})
                    </option>
                  ))}
                </select>
                <select
                  value={newImpType}
                  onChange={e => setNewImpType(e.target.value)}
                  className="bg-slate-950 border border-slate-800 rounded p-2 text-white"
                >
                  <option value="Förändras">Förändras</option>
                  <option value="Införs">Införs</option>
                  <option value="Avvecklas">Avvecklas</option>
                  <option value="Tar över">Tar över</option>
                  <option value="Ej påverkad">Ej påverkad (Avgränsad)</option>
                </select>
                <input
                  type="text"
                  placeholder="Kort motivering..."
                  value={newImpRationale}
                  onChange={e => setNewImpRationale(e.target.value)}
                  className="bg-slate-950 border border-slate-800 rounded p-2 text-white"
                />
                <button type="submit" className="bg-purple-600 hover:bg-purple-500 text-white font-bold rounded p-2">
                  + Registrera påverkan
                </button>
              </form>
            </div>

            {/* Derived Impact BFS 1-3 Hops */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
              <div className="flex justify-between items-center border-b border-slate-800 pb-2">
                <h3 className="text-sm font-bold text-white">Härledd påverkan (BFS)</h3>
                <select
                  value={maxHops}
                  onChange={e => setMaxHops(Number(e.target.value))}
                  className="bg-slate-950 border border-slate-800 rounded px-2 py-1 text-[10px] font-mono text-purple-300"
                >
                  <option value={1}>1 led</option>
                  <option value={2}>2 led</option>
                  <option value={3}>3 led</option>
                </select>
              </div>
              {derivedBfs && (
                <>
                  <div className="bg-slate-950 p-3 rounded-lg border border-slate-800 text-xs space-y-1">
                    <div className="flex justify-between">
                      <span className="text-slate-400">Grafstyrka i berörd radie:</span>
                      <span className="font-mono font-bold text-purple-300">{derivedBfs.graphStrength?.scorePct}% bekräftad</span>
                    </div>
                    {derivedBfs.graphStrength?.blindSpots?.length > 0 && (
                      <div className="text-[10px] text-amber-400 pt-1">
                        Kunskapsluckor ({derivedBfs.graphStrength.blindSpots.length}): {derivedBfs.graphStrength.blindSpots[0]}
                      </div>
                    )}
                  </div>
                  <div className="max-h-[260px] overflow-y-auto space-y-1.5">
                    {(derivedBfs.derivedCandidates || []).map((cand: any) => (
                      <div key={cand.nodeId} className="bg-slate-950 p-2.5 rounded border border-slate-800 flex justify-between items-center text-xs">
                        <div>
                          <div className="font-bold text-slate-200">{cand.name}</div>
                          <div className="text-[10px] text-slate-500">
                            {cand.type} &bull; via {cand.viaNodeName} ({cand.viaRelation})
                          </div>
                        </div>
                        <span className="px-2 py-0.5 rounded bg-purple-950 text-purple-300 font-mono text-[10px] font-bold">
                          {cand.hop} led
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Option Comparison Matrix (Alternativmatris) */}
          {detail.options?.length > 0 && (
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-white">Alternativmatris (Jämför påverkan per beslutsalternativ)</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th className="py-2 px-3">Berört objekt</th>
                      {detail.options.map((opt: any) => (
                        <th key={opt.id} className="py-2 px-3">
                          {opt.name} ({opt.deliveryForm} &bull; {(opt.estimatedTcoSekPerYear / 1000).toFixed(0)} kSEK/år)
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/50">
                    {(detail.optionMatrix || []).map((row: any) => (
                      <tr key={row.objectId}>
                        <td className="py-2 px-3 font-bold text-white">
                          {row.objectName} <span className="text-[10px] text-slate-500 font-mono">({row.objectType})</span>
                        </td>
                        {detail.options.map((opt: any) => {
                          const cell = row.perOption?.[opt.id];
                          return (
                            <td key={opt.id} className="py-2 px-3 font-mono">
                              <span className={cell?.applies ? "text-emerald-300 font-bold" : "text-slate-600"}>
                                {cell?.changeType || "—"}
                              </span>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 2: HOTSPOTS & ÖVERLAPPSVY */}
      {subTab === "hotspots" && (
        <div className="space-y-6">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-white">
              Automatiskt detekterade Skärningspunkter / Hotspots ({intersections.length} st)
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {intersections.map(h => (
                <div
                  key={h.id}
                  className={`p-4 rounded-xl border space-y-1.5 ${
                    h.category === "Konflikt"
                      ? "bg-rose-950/30 border-rose-500/40"
                      : h.category === "Samordning" || h.category === "Okänd tid"
                        ? "bg-amber-950/25 border-amber-500/40"
                        : "bg-slate-950 border-slate-800"
                  }`}
                >
                  <div className="flex justify-between items-center">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded bg-slate-900 text-purple-300 border border-slate-700">
                      {h.category}
                    </span>
                    <span className="text-xs font-bold text-white">{h.objectName} ({h.objectType})</span>
                  </div>
                  <p className="text-xs text-slate-300">{h.explanation}</p>
                  <div className="text-[10px] font-mono text-slate-400">
                    • {h.initiativeA.name} [{h.initiativeA.period}] &harr; {h.initiativeB.name} [{h.initiativeB.period}]
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-white">Överlappsvy inför Make-vs-Buy (Förmåga × Befintligt stöd &amp; Initiativ)</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-500 uppercase text-[10px]">
                    <th className="py-2 px-2">Förmåga</th>
                    <th className="py-2 px-2">Mognad</th>
                    <th className="py-2 px-2">Befintliga Realiserare</th>
                    <th className="py-2 px-2">Pågående Initiativ</th>
                    <th className="py-2 px-2">Make-vs-Buy-indikation</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/50">
                  {overlap.map(ov => (
                    <tr key={ov.capabilityId}>
                      <td className="py-2.5 px-2 font-bold text-white">L{ov.level} {ov.capabilityName}</td>
                      <td className="py-2.5 px-2 font-mono text-slate-300">{ov.maturityNow}/5 &rarr; {ov.maturityTarget}/5</td>
                      <td className="py-2.5 px-2 text-slate-300">
                        {ov.existingRealisers?.map((r: any) => r.nodeName).join(", ") || "Saknas"}
                      </td>
                      <td className="py-2.5 px-2 text-purple-300">
                        {ov.touchingInitiatives?.map((i: any) => i.name).join(", ") || "Inga"}
                      </td>
                      <td className="py-2.5 px-2 text-[11px] text-amber-300">{ov.makeVsBuyHint}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 3: KRAVBIBLIOTEK & EGNA KRAV */}
      {subTab === "library" && (
        <div className="space-y-6">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap justify-between items-center gap-3 border-b border-slate-800 pb-3">
              <div className="flex items-center gap-3">
                <h3 className="text-sm font-bold text-white">Versionerat Kravbibliotek</h3>
                <select
                  value={selectedVer}
                  onChange={e => setSelectedVer(Number(e.target.value))}
                  className="bg-slate-950 border border-slate-800 rounded px-2.5 py-1 text-xs font-bold text-purple-300"
                >
                  {(libMeta?.versions || []).map((v: any) => (
                    <option key={v.versionNumber} value={v.versionNumber}>
                      {v.versionLabel} ({v.requirementsCount} krav)
                    </option>
                  ))}
                </select>
                <select
                  value={deliveryFilter}
                  onChange={e => setDeliveryFilter(e.target.value)}
                  className="bg-slate-950 border border-slate-800 rounded px-2.5 py-1 text-xs text-slate-300"
                >
                  <option value="ALL">Alla leveransformer</option>
                  <option value="SaaS">SaaS</option>
                  <option value="Egen drift">Egen drift</option>
                  <option value="On-prem">On-prem</option>
                </select>
              </div>
              {verDiff && (
                <span className="text-[11px] font-mono text-emerald-400">
                  Diff v1&rarr;v2: +{verDiff.added?.length || 0} nya ({verDiff.added?.map((a: any) => a.id).join(", ")}), {verDiff.modified?.length || 0} ändrade
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {(libReqs.requirements || []).map((r: any) => (
                <div key={r.id} className="bg-slate-950 p-4 rounded-xl border border-slate-800 space-y-1.5">
                  <div className="flex justify-between items-center">
                    <span className="font-mono text-xs font-extrabold text-purple-300">{r.id} &bull; {r.area}</span>
                    <span className="text-[10px] font-mono text-slate-400">{(r.leveransformer || []).join(" / ")}</span>
                  </div>
                  <div className="text-xs font-bold text-white">{r.title}</div>
                  <p className="text-[11px] text-slate-400">{r.requirementText}</p>
                  <div className="text-[10px] text-sky-300 font-mono pt-1">
                    AI-bevis: {r.verificationEvidence}
                    {r.motsvarigheter?.length > 0 && ` | Motsvarighet: ${r.motsvarigheter.join(", ")}`}
                  </div>
                </div>
              ))}
            </div>

            {/* Egna krav (EGEN-serien) */}
            <div className="pt-4 border-t border-slate-800 space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Lokala Egna Krav ({libReqs.customRequirements?.length || 0} i EGEN-serien)
              </h4>
              {(libReqs.customRequirements || []).map((c: any) => (
                <div key={c.id} className="bg-slate-950 p-3 rounded-lg border border-slate-800 text-xs">
                  <span className="font-mono font-bold text-amber-300">{c.id}: {c.title}</span> — <span className="text-slate-300">{c.requirementText}</span>
                </div>
              ))}
              <form onSubmit={handleCreateCustomReq} className="grid grid-cols-1 md:grid-cols-4 gap-2 text-xs">
                <input
                  type="text"
                  placeholder="Område (t.ex. Ekonomi)"
                  value={customArea}
                  onChange={e => setCustomArea(e.target.value)}
                  className="bg-slate-950 border border-slate-800 rounded p-2 text-white"
                />
                <input
                  type="text"
                  placeholder="Kravrubrik..."
                  value={customTitle}
                  onChange={e => setCustomTitle(e.target.value)}
                  className="bg-slate-950 border border-slate-800 rounded p-2 text-white"
                />
                <input
                  type="text"
                  placeholder="Skall-kravformulering..."
                  value={customText}
                  onChange={e => setCustomText(e.target.value)}
                  className="bg-slate-950 border border-slate-800 rounded p-2 text-white"
                />
                <button type="submit" className="bg-purple-600 hover:bg-purple-500 text-white font-bold rounded p-2">
                  + Skapa EGEN-krav
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 4: FRYST KRAVBILD UR 3 KÄLLOR & OBEROENDE P25-JÄVSPRÖVNING */}
      {subTab === "baseline_p25" && detail && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap justify-between items-center gap-3 border-b border-slate-800 pb-3">
              <div>
                <h3 className="text-sm font-bold text-white">Sammansatt Kravbild ur Tre Källor (Härledd + Bibliotek + Manuell)</h3>
                <p className="text-[11px] text-slate-400">
                  Motsvarigheter växlas automatiskt vid byte mellan SaaS och Egen drift (t.ex. SEC-001-DRIFT &harr; SEC-001).
                </p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={baselineDelivery}
                  onChange={e => setBaselineDelivery(e.target.value as any)}
                  className="bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-xs font-bold text-white"
                >
                  <option value="Egen drift">Egen drift</option>
                  <option value="SaaS">SaaS</option>
                  <option value="On-prem">On-prem</option>
                </select>
                <button
                  onClick={handleFreezeBaseline}
                  className="bg-purple-600 hover:bg-purple-500 text-white text-xs font-extrabold px-3 py-1.5 rounded-lg"
                >
                  ❄ Frys Kravbildsbaslinje
                </button>
              </div>
            </div>

            {detail.frozenBaselines?.length > 0 && (
              <div className="bg-emerald-950/30 border border-emerald-500/40 rounded-lg p-3 text-xs text-emerald-200 font-mono">
                Frysta baslinjer: {detail.frozenBaselines.map((b: any) => `v${b.baselineVersion} (${b.deliveryForm}, SHA-256: ${b.sha256Hash})`).join(" | ")}
              </div>
            )}

            <div className="space-y-2 max-h-[360px] overflow-y-auto">
              {(baselinePreview?.items || []).map((item: any) => (
                <div key={item.reqId} className="bg-slate-950 p-3 rounded-lg border border-slate-800 space-y-1">
                  <div className="flex justify-between items-center text-[10px] font-mono">
                    <span
                      className={`px-2 py-0.5 rounded font-bold ${
                        item.sourceType === "Härledd"
                          ? "bg-sky-950 text-sky-300"
                          : item.sourceType === "Bibliotek"
                            ? "bg-purple-950 text-purple-300"
                            : "bg-amber-950 text-amber-300"
                      }`}
                    >
                      [{item.sourceType}] {item.reqId}
                    </span>
                    <span className="text-slate-500">{item.rationaleOrOrigin}</span>
                  </div>
                  <div className="text-xs font-bold text-white">{item.title}</div>
                  <div className="text-[11px] text-slate-400">{item.requirementText}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Independent P25 Review & Conflict-of-Interest Guard */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
            <div className="border-b border-slate-800 pb-2">
              <h3 className="text-sm font-bold text-white">Roller, Jävsdeklaration &amp; P25-prövning</h3>
              <span className="text-[10px] text-slate-400 font-mono">
                Status: {detail.p25Review?.status || "Ej prövad"}
                {detail.p25Review?.reviewerName ? ` (${detail.p25Review.reviewerName})` : ""}
              </span>
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="text-[10px] uppercase font-bold text-slate-500">Registrerade initiativroller:</div>
              {(detail.roles || []).map((r: any) => (
                <div key={r.id} className="bg-slate-950 p-2 rounded border border-slate-800 flex justify-between">
                  <span className="text-white font-semibold">{r.personName}</span>
                  <span className="text-purple-300 font-mono text-[10px]">{r.role}</span>
                </div>
              ))}
            </div>

            {detail.conflictWarnings?.length > 0 && (
              <div className="bg-rose-950/40 border border-rose-500/40 p-3 rounded-lg text-xs text-rose-200">
                {detail.conflictWarnings.map((w: string, idx: number) => (
                  <div key={idx}>⚠ {w}</div>
                ))}
              </div>
            )}

            <div className="pt-2 border-t border-slate-800 space-y-3 text-xs">
              <label className="block text-[10px] uppercase font-bold text-slate-400">
                Utför Oberoende P25-prövning (testa jävsspärr 409):
              </label>
              <select
                value={p25ReviewerId}
                onChange={e => setP25ReviewerId(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
              >
                {peopleNodes.map((p: any) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.roleTitle || p.id})
                  </option>
                ))}
              </select>
              <input
                type="text"
                placeholder="Granskningskommentar..."
                value={p25Comment}
                onChange={e => setP25Comment(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
              />
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => handleSubmitP25("Godkänd")}
                  className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-2 rounded"
                >
                  ✓ Godkänn (P25)
                </button>
                <button
                  onClick={() => handleSubmitP25("Återremitterad")}
                  className="bg-amber-600 hover:bg-amber-500 text-white font-bold py-2 rounded"
                >
                  ↺ Återremittera
                </button>
              </div>
              {p25ResultMsg && (
                <div
                  className={`p-3 rounded-lg border text-xs font-medium ${
                    p25ResultMsg.ok
                      ? "bg-emerald-950/40 border-emerald-500/40 text-emerald-200"
                      : "bg-rose-950/50 border-rose-500/50 text-rose-200"
                  }`}
                >
                  {p25ResultMsg.text}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {subTab === "procurement" && (
        <ProcurementWorkspacePanel
          initiativeId={selectedId}
          peopleNodes={peopleNodes}
          onDataChanged={onDataChanged}
        />
      )}

      {subTab === "comparison_matrix" && (
        <DecisionComparisonMatrixView initiativeId={selectedId} />
      )}
    </div>
  );
}
