import { useState, useEffect, useCallback, useMemo, type FormEvent } from "react";
import { ProcurementWorkspacePanel } from "./ProcurementWorkspacePanel";
import { DecisionComparisonMatrixView } from "./DecisionComparisonMatrixView";
import { getApiUrl } from "./apiClient";
import {
  HotspotsAndLibrarySection,
  type CapabilityOverlapItem,
  type IntersectionHotspotItem,
  type RequirementLibraryData,
  type RequirementLibraryMeta,
  type RequirementVersionDiff
} from "./initiatives/HotspotsAndLibrarySection";
import {
  BaselineAndP25Section,
  type BaselineDeliveryForm,
  type BaselinePreviewData
} from "./initiatives/BaselineAndP25Section";
import { DocumentLinksPanel } from "./initiatives/DocumentLinksPanel";
import { InitiativeGovernanceCard } from "./initiatives/InitiativeGovernanceCard";
import { InitiativeStepsSection } from "./initiatives/InitiativeStepsSection";
import { InitiativeImpactsTable } from "./initiatives/InitiativeImpactsTable";
import { UnifiedDecisionsSection } from "./initiatives/UnifiedDecisionsSection";
import type {
  CustomRequirementStatus,
  DerivedImpactBfsResult,
  EnrichedInitiativeDetail,
  GraphNodeSummary,
  InitiativeRecord,
  RequirementPlanDependency,
  RequirementSharpness
} from "./initiatives/zone4UiTypes";

type SubTab =
  | "initiatives"
  | "decisions"
  | "hotspots"
  | "library"
  | "baseline_p25"
  | "procurement"
  | "comparison_matrix";

export function InitiativesHubView({
  nodes = [],
  onDataChanged
}: {
  nodes?: GraphNodeSummary[];
  onDataChanged?: () => void;
}) {
  const [subTab, setSubTab] = useState<SubTab>("initiatives");
  const [initiatives, setInitiatives] = useState<InitiativeRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string>("init-slag-1");
  const [inspectOptionId, setInspectOptionId] = useState<string>("");
  const [detail, setDetail] = useState<EnrichedInitiativeDetail | null>(null);
  const [derivedBfs, setDerivedBfs] = useState<DerivedImpactBfsResult | null>(null);
  const [maxHops, setMaxHops] = useState<number>(2);

  // Hotspots & Overlap
  const [intersections, setIntersections] = useState<IntersectionHotspotItem[]>([]);
  const [overlap, setOverlap] = useState<CapabilityOverlapItem[]>([]);

  // Requirement Library
  const [libMeta, setLibMeta] = useState<RequirementLibraryMeta | null>(null);
  const [selectedVer, setSelectedVer] = useState<number>(2);
  const [deliveryFilter, setDeliveryFilter] = useState<string>("ALL");
  const [libReqs, setLibReqs] = useState<RequirementLibraryData>({ requirements: [], customRequirements: [] });
  const [verDiff, setVerDiff] = useState<RequirementVersionDiff | null>(null);
  const [customTitle, setCustomTitle] = useState("");
  const [customText, setCustomText] = useState("");
  const [customArea, setCustomArea] = useState("Verksamhetsspecifikt");
  const [customSharpness, setCustomSharpness] = useState<RequirementSharpness>("Skall");
  const [customWeight, setCustomWeight] = useState<number>(3);
  const [customPlanDependency, setCustomPlanDependency] = useState<RequirementPlanDependency>("Unknown");

  // Baseline & P25
  const [baselineDelivery, setBaselineDelivery] = useState<BaselineDeliveryForm>("Egen drift");
  const [baselinePreview, setBaselinePreview] = useState<BaselinePreviewData | null>(null);
  const [p25ReviewerId, setP25ReviewerId] = useState<string>("person-1");
  const [p25Comment, setP25Comment] = useState<string>("");
  const [p25ResultMsg, setP25ResultMsg] = useState<{ ok: boolean; text: string } | null>(null);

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
        const list = (await res.json()) as InitiativeRecord[];
        setInitiatives(Array.isArray(list) ? list : []);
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
        fetch(getApiUrl(`/api/initiatives/${encodeURIComponent(selectedId)}${q}`), { headers }),
        fetch(
          getApiUrl(
            `/api/initiatives/${encodeURIComponent(selectedId)}/derived-impact?maxHops=${maxHops}${
              inspectOptionId ? `&optionId=${encodeURIComponent(inspectOptionId)}` : ""
            }`
          ),
          { headers }
        )
      ]);
      if (detRes.ok) setDetail((await detRes.json()) as EnrichedInitiativeDetail);
      if (bfsRes.ok) setDerivedBfs((await bfsRes.json()) as DerivedImpactBfsResult);
    } catch (err) {
      console.error("Kunde inte ladda initiativdetalj:", err);
    }
  }, [selectedId, inspectOptionId, maxHops, headers]);

  const loadHotspotsAndOverlap = useCallback(async () => {
    try {
      const [intRes, ovRes] = await Promise.all([
        fetch(getApiUrl("/api/initiatives/hotspots"), { headers }),
        fetch(getApiUrl("/api/initiatives-overlap"), { headers })
      ]);
      if (intRes.ok) {
        const d = (await intRes.json()) as {
          hotspots?: IntersectionHotspotItem[];
          intersections?: IntersectionHotspotItem[];
        };
        setIntersections(d.hotspots || d.intersections || []);
      }
      if (ovRes.ok) {
        const d = (await ovRes.json()) as { overlap?: CapabilityOverlapItem[] };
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
      if (metaRes.ok) setLibMeta((await metaRes.json()) as RequirementLibraryMeta);
      if (reqRes.ok) setLibReqs((await reqRes.json()) as RequirementLibraryData);
      if (diffRes.ok) setVerDiff((await diffRes.json()) as RequirementVersionDiff);
    } catch (err) {
      console.error("Kunde inte ladda kravbibliotek:", err);
    }
  }, [selectedVer, deliveryFilter, selectedId, headers]);

  const loadBaselinePreview = useCallback(async () => {
    if (!selectedId) return;
    try {
      const res = await fetch(getApiUrl(`/api/initiatives/${encodeURIComponent(selectedId)}/baseline`), {
        method: "POST",
        headers,
        body: JSON.stringify({ deliveryForm: baselineDelivery, freeze: false })
      });
      if (res.ok) {
        const d = (await res.json()) as { preview?: BaselinePreviewData };
        setBaselinePreview(d.preview ?? null);
      }
    } catch (err) {
      console.error("Kunde inte förhandsgranska kravbild:", err);
    }
  }, [selectedId, baselineDelivery, headers]);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (!cancelled) await loadInitiatives();
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [loadInitiatives]);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (!cancelled) await loadSelectedDetail();
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [loadSelectedDetail]);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (cancelled) return;
      if (subTab === "hotspots") await loadHotspotsAndOverlap();
      if (subTab === "library") await loadLibrary();
      if (subTab === "baseline_p25") await loadBaselinePreview();
    };
    void run();
    return () => {
      cancelled = true;
    };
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

  const handleCreateCustomReq = async (e: FormEvent) => {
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
        mustOrShould: customSharpness,
        weight: customWeight,
        planDependency: customPlanDependency,
        leveransformer: ["SaaS", "Egen drift", "On-prem"]
      })
    });
    setCustomTitle("");
    setCustomText("");
    await loadLibrary();
  };

  const handleTransitionCustomReqLifecycle = async (
    reqId: string,
    targetStatus: CustomRequirementStatus,
    publishToLibrary = false
  ) => {
    await fetch(getApiUrl(`/api/requirement-libraries/custom/${encodeURIComponent(reqId)}/lifecycle`), {
      method: "POST",
      headers,
      body: JSON.stringify({ targetStatus, publishToLibrary })
    });
    await loadLibrary();
  };

  const handleFreezeBaseline = async () => {
    const res = await fetch(getApiUrl(`/api/initiatives/${encodeURIComponent(selectedId)}/baseline`), {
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
    const res = await fetch(getApiUrl(`/api/initiatives/${encodeURIComponent(selectedId)}/p25-review`), {
      method: "POST",
      headers,
      body: JSON.stringify({
        reviewerPersonId: p25ReviewerId,
        reviewerName: person?.name || p25ReviewerId,
        decision,
        comment: p25Comment
      })
    });
    const data = (await res.json()) as { error?: string };
    if (res.status === 409) {
      setP25ResultMsg({ ok: false, text: data.error || "Jävsspärr aktiverad." });
    } else if (res.ok) {
      setP25ResultMsg({
        ok: true,
        text: `Oberoende P25-beslut '${decision}' registrerat av ${person?.name || p25ReviewerId}!`
      });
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
          { id: "person-0", type: "Person", name: "Alex Exempel", roleTitle: "CISO (Oberoende)" },
          { id: "person-1", type: "Person", name: "Kim Exempel", roleTitle: "Lösningsarkitekt" },
          { id: "person-3", type: "Person", name: "Sam Exempel", roleTitle: "Initiativägare" }
        ];
  }, [nodes]);

  const refreshInitiativeAndGraph = useCallback(async () => {
    await loadInitiatives();
    await loadSelectedDetail();
    onDataChanged?.();
  }, [loadInitiatives, loadSelectedDetail, onDataChanged]);

  return (
    <div className="space-y-6 animate-fadeIn font-sans">
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-purple-400 font-mono">
            Zon 4: Initiativ-, Besluts-, Påverkans- &amp; Upphandlingsmotor
          </span>
          <h2 className="text-lg font-extrabold text-white mt-0.5">
            Kampanjer, Steg, Enhetliga Beslut, Hotspots &amp; Kravbild
          </h2>
        </div>
        <div className="flex flex-wrap gap-1.5 bg-slate-950 p-1.5 rounded-xl border border-slate-800">
          {[
            { id: "initiatives", label: "1. Initiativ, Steg & Påverkan" },
            { id: "decisions", label: "2. Beslut & Vägval" },
            { id: "hotspots", label: "3. Skärningspunkter & Överlapp" },
            { id: "library", label: "4. Kravbibliotek & Egna krav" },
            { id: "baseline_p25", label: "5. Fryst Kravbild & Jäv (P25)" },
            { id: "procurement", label: "6. Upphandling & Intern prövning" },
            { id: "comparison_matrix", label: "7. Jämförelsematris & RFI .xlsx" }
          ].map(t => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id as SubTab)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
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
          <span className="text-xs font-bold text-slate-400">Aktivt Initiativ (Kampanj &rsaquo; Slag):</span>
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
                [{init.level}] {init.name} (
                {init.startQuarter ? `${init.startQuarter}–${init.endQuarter}` : "Okänd tid"})
              </option>
            ))}
          </select>
        </div>
        {detail && detail.options.length > 0 && (
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-slate-400">Inspektera/besluta alternativ:</span>
            <select
              value={inspectOptionId || detail.selectedOptionId || ""}
              onChange={e => void handleSelectWinningOption(e.target.value || undefined)}
              className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-emerald-300 font-bold"
            >
              <option value="">-- Ännu ej valt (visar Villkorad) --</option>
              {detail.options.map(o => (
                <option key={o.id} value={o.id}>
                  {o.name} ({o.deliveryForm})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* SUBTAB 1: INITIATIV, STYRNING, STEG, PÅVERKAN & DOKUMENTLÄNKAR */}
      {subTab === "initiatives" && detail && (
        <div className="space-y-6">
          <InitiativeGovernanceCard
            detail={detail}
            nodes={nodes}
            headers={headers}
            onSaved={refreshInitiativeAndGraph}
          />

          <InitiativeStepsSection
            initiativeId={selectedId}
            steps={detail.steps || []}
            headers={headers}
            onStepsChanged={refreshInitiativeAndGraph}
          />

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <InitiativeImpactsTable
              initiativeId={selectedId}
              detail={detail}
              nodes={nodes}
              headers={headers}
              onImpactsChanged={refreshInitiativeAndGraph}
            />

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
                      <span className="font-mono font-bold text-purple-300">
                        {derivedBfs.graphStrength?.scorePct}% bekräftad
                      </span>
                    </div>
                    {derivedBfs.graphStrength?.blindSpots && derivedBfs.graphStrength.blindSpots.length > 0 && (
                      <div className="text-[10px] text-amber-400 pt-1">
                        Kunskapsluckor ({derivedBfs.graphStrength.blindSpots.length}):{" "}
                        {derivedBfs.graphStrength.blindSpots[0]}
                      </div>
                    )}
                  </div>
                  <div className="max-h-[260px] overflow-y-auto space-y-1.5">
                    {(derivedBfs.derivedCandidates || []).map(cand => (
                      <div
                        key={cand.nodeId}
                        className="bg-slate-950 p-2.5 rounded border border-slate-800 flex justify-between items-center text-xs"
                      >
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

          {detail.options.length > 0 && (
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-white">Alternativmatris (Jämför påverkan per beslutsalternativ)</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th className="py-2 px-3">Berört objekt</th>
                      {detail.options.map(opt => (
                        <th key={opt.id} className="py-2 px-3">
                          {opt.name} ({opt.deliveryForm} &bull; {(opt.estimatedTcoSekPerYear / 1000).toFixed(0)} kSEK/år)
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/50">
                    {(detail.optionMatrix || []).map(row => (
                      <tr key={row.objectId}>
                        <td className="py-2 px-3 font-bold text-white">
                          {row.objectName}{" "}
                          <span className="text-[10px] text-slate-500 font-mono">({row.objectType})</span>
                        </td>
                        {detail.options.map(opt => {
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

          <DocumentLinksPanel
            initiativeId={selectedId}
            title={`Dokumentlänkar för ${detail.name}`}
            onChanged={() => {
              void loadSelectedDetail();
            }}
          />
        </div>
      )}

      {subTab === "decisions" && (
        <UnifiedDecisionsSection
          initiativeId={selectedId}
          defaultScope="Initiative"
          nodes={nodes}
          onDecisionChanged={() => {
            void refreshInitiativeAndGraph();
          }}
        />
      )}

      {(subTab === "hotspots" || subTab === "library") && (
        <HotspotsAndLibrarySection
          mode={subTab}
          intersections={intersections}
          overlap={overlap}
          libMeta={libMeta}
          selectedVer={selectedVer}
          onSelectVer={setSelectedVer}
          deliveryFilter={deliveryFilter}
          onDeliveryFilterChange={setDeliveryFilter}
          verDiff={verDiff}
          libReqs={libReqs}
          customArea={customArea}
          onCustomAreaChange={setCustomArea}
          customTitle={customTitle}
          onCustomTitleChange={setCustomTitle}
          customText={customText}
          onCustomTextChange={setCustomText}
          customSharpness={customSharpness}
          onCustomSharpnessChange={setCustomSharpness}
          customWeight={customWeight}
          onCustomWeightChange={setCustomWeight}
          customPlanDependency={customPlanDependency}
          onCustomPlanDependencyChange={setCustomPlanDependency}
          onCreateCustomReq={e => void handleCreateCustomReq(e)}
          onTransitionCustomReqLifecycle={handleTransitionCustomReqLifecycle}
        />
      )}

      {subTab === "baseline_p25" && detail && (
        <BaselineAndP25Section
          detail={detail}
          baselineDelivery={baselineDelivery}
          onBaselineDeliveryChange={setBaselineDelivery}
          onFreezeBaseline={() => void handleFreezeBaseline()}
          baselinePreview={baselinePreview}
          p25ReviewerId={p25ReviewerId}
          onP25ReviewerChange={setP25ReviewerId}
          peopleNodes={peopleNodes}
          p25Comment={p25Comment}
          onP25CommentChange={setP25Comment}
          onSubmitP25={dec => void handleSubmitP25(dec)}
          p25ResultMsg={p25ResultMsg}
        />
      )}

      {subTab === "procurement" && (
        <ProcurementWorkspacePanel
          initiativeId={selectedId}
          peopleNodes={peopleNodes}
          nodes={nodes}
          onDataChanged={onDataChanged}
        />
      )}

      {subTab === "comparison_matrix" && (
        <DecisionComparisonMatrixView initiativeId={selectedId} />
      )}
    </div>
  );
}
