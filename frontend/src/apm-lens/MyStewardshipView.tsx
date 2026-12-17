import { useState, useEffect, useMemo, useCallback } from "react";
import { getApiUrl } from "./apiClient";

export type QualitySealStatus = "Bekräftad" | "Behöver kontroll" | "Ej bekräftad";

export interface NodeQualitySeal {
  nodeId: string;
  nodeName: string;
  nodeType: string;
  ownerTeamId?: string;
  ownerTeamName?: string;
  status: QualitySealStatus;
  reason: string;
  confirmedAt?: string;
  confirmedBy?: string;
  daysSinceConfirmed?: number;
  lifecycleRisk?: string;
}

export interface TeamFreshnessCard {
  teamId: string;
  teamName: string;
  total: number;
  confirmed: number;
  needsReview: number;
  unconfirmed: number;
  freshnessPct: number;
}

export interface StewardshipSummaryData {
  totalTracked: number;
  confirmedCount: number;
  needsReviewCount: number;
  unconfirmedCount: number;
  orphanObjects: Array<{ id: string; name: string; type: string }>;
  byTeam: TeamFreshnessCard[];
  worklist: NodeQualitySeal[];
}

export interface EnrichedIntegrationFlow {
  id: string;
  name: string;
  sourceId: string;
  sourceName: string;
  sourceType: string;
  targetId: string;
  targetName: string;
  targetType: string;
  protocol: string;
  pattern: string;
  initiation: string;
  implementedIn: string;
  clientScriptWarning: boolean;
  viaComponents: Array<{ order: number; id: string; name: string; componentType: string }>;
  transportedInformation: Array<{
    id: string;
    name: string;
    gdpr: boolean;
    article9Sensitive: boolean;
    confidentiality: string;
  }>;
  isExternalCounterpart: boolean;
  counterpartOrgType?: string;
  sendsPersonalDataExternal: boolean;
  sendsArticle9External: boolean;
  dpaMissingWarning: boolean;
  coupling: number;
}

export interface IntegrationAnalysisData {
  flows: EnrichedIntegrationFlow[];
  externalPersonalDataFlows: EnrichedIntegrationFlow[];
  clientScriptFlows: EnrichedIntegrationFlow[];
  externalByOrgType: Record<string, EnrichedIntegrationFlow[]>;
}

interface DiscoveryResponseResult {
  ingested: boolean;
  skippedBy1To1Rule: boolean;
  message?: string;
  integration?: { id: string; name: string };
  matchedSourceId?: string;
  matchedTargetId?: string;
  matchedViaComponentIds?: string[];
}

function getCurrentUserName(fallback: string): string {
  try {
    const raw = localStorage.getItem("labb_user");
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.name) return String(parsed.name);
    }
  } catch (err) {
    console.warn("[MyStewardshipView] Kunde inte läsa sparad användarprofil från localStorage:", err);
  }
  return fallback;
}

function getSealBadgeClasses(status: QualitySealStatus): string {
  if (status === "Bekräftad") {
    return "bg-emerald-950/90 text-emerald-300 border-emerald-500/70";
  }
  if (status === "Behöver kontroll") {
    return "bg-rose-950/90 text-rose-300 border-rose-500/70";
  }
  return "bg-amber-950/80 text-amber-300 border-amber-500/60";
}

function formatOrgTypeLabel(rawKey: string): string {
  if (rawKey === "Leverantor") return "Leverantör";
  if (rawKey === "Myndighet") return "Myndighet";
  if (rawKey === "Partner") return "Partner";
  return rawKey;
}

export function MyStewardshipView({ onGraphUpdated }: { onGraphUpdated?: () => void }) {
  const [activeSubTab, setActiveSubTab] = useState<"stewardship" | "integrations" | "horizon" | "entra">("stewardship");
  const [entraOverview, setEntraOverview] = useState<any | null>(null);
  const [entraDumpText, setEntraDumpText] = useState<string>("");
  const [entraDryRun, setEntraDryRun] = useState<boolean>(true);
  const [runningEntraIngest, setRunningEntraIngest] = useState<boolean>(false);
  const [entraIngestResult, setEntraIngestResult] = useState<any | null>(null);
  const [topLeverageItems, setTopLeverageItems] = useState<any[]>([]);
  const [horizonReport, setHorizonReport] = useState<any | null>(null);
  const [scanningHorizon, setScanningHorizon] = useState<boolean>(false);
  const [customSigTitle, setCustomSigTitle] = useState<string>("");
  const [customSigKeyword, setCustomSigKeyword] = useState<string>("kafka");
  const [customSigCategory, setCustomSigCategory] = useState<string>("Licens- & Prisskifte");
  const [customSigSeverity, setCustomSigSeverity] = useState<string>("High");

  // --- Flik A state (#91) ---
  const [teamId, setTeamId] = useState<string>("ALL");
  const [stewardship, setStewardship] = useState<StewardshipSummaryData | null>(null);
  const [loadingStewardship, setLoadingStewardship] = useState<boolean>(true);
  const [stewardshipError, setStewardshipError] = useState<string | null>(null);
  const [busyNodeId, setBusyNodeId] = useState<string | null>(null);
  const [flaggingNodeId, setFlaggingNodeId] = useState<string | null>(null);
  const [flagReasonText, setFlagReasonText] = useState<string>(
    "Avvikelse i metadata – behöver verifieras av systemägare"
  );

  // --- Flik B state (#93) ---
  const [integData, setIntegData] = useState<IntegrationAnalysisData | null>(null);
  const [loadingInteg, setLoadingInteg] = useState<boolean>(true);
  const [integError, setIntegError] = useState<string | null>(null);

  // Discovery-formulär
  const [discSource, setDiscSource] = useState<string>("Customer Web Portal");
  const [discTarget, setDiscTarget] = useState<string>("Payment Broker Gateway");
  const [discProtocol, setDiscProtocol] = useState<string>("HTTPS");
  const [discPattern, setDiscPattern] = useState<string>("Sync_REST_API");
  const [discImplementedIn, setDiscImplementedIn] = useState<string>("BackendService");
  const [discViaNames, setDiscViaNames] = useState<string>("Kafka Event Broker");
  const [discIsPrivate1To1, setDiscIsPrivate1To1] = useState<boolean>(false);
  const [discovering, setDiscovering] = useState<boolean>(false);
  const [discoveryResult, setDiscoveryResult] = useState<DiscoveryResponseResult | null>(null);

  const loadStewardship = useCallback(async () => {
    setStewardshipError(null);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const query = new URLSearchParams({ teamId }).toString();
      const res = await fetch(getApiUrl(`/api/stewardship?${query}`), {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Kunde inte hämta förvaltningsdata (HTTP ${res.status})`);
      }
      const data: StewardshipSummaryData = await res.json();
      setStewardship(data);
    } catch (err: any) {
      console.error("Fel vid laddning av kvalitetssigill:", err);
      setStewardshipError(err?.message || "Kunde inte ladda förvaltningsvyn.");
    } finally {
      setLoadingStewardship(false);
    }
  }, [teamId]);

  const loadIntegrationAnalysis = useCallback(async () => {
    setIntegError(null);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const res = await fetch(getApiUrl("/api/integrations/analysis"), {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Kunde inte hämta integrationsanalys (HTTP ${res.status})`);
      }
      const data: IntegrationAnalysisData = await res.json();
      setIntegData(data);
    } catch (err: any) {
      console.error("Fel vid laddning av integrationsanalys:", err);
      setIntegError(err?.message || "Kunde inte ladda integrationsanalysen.");
    } finally {
      setLoadingInteg(false);
    }
  }, []);

  const loadHorizonAlerts = useCallback(async () => {
    try {
      const token = localStorage.getItem("labb_token") || "";
      const res = await fetch(getApiUrl("/api/horizon/alerts"), {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        setHorizonReport(await res.json());
      }
    } catch (err) {
      console.error("Kunde inte ladda horizon alerts:", err);
    }
  }, []);

  const loadEntraOverview = useCallback(async () => {
    try {
      const token = localStorage.getItem("labb_token") || "";
      const res = await fetch(getApiUrl("/api/ingest/entra-overview"), {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setEntraOverview(data);
        setEntraDumpText(prev => prev || JSON.stringify(data.sampleDump || [], null, 2));
      }
    } catch (err) {
      console.error("Kunde inte ladda Entra SSO-översikt:", err);
    }
  }, []);

  const handleRunEntraIngest = async () => {
    setRunningEntraIngest(true);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const parsedEntries = JSON.parse(entraDumpText);
      const res = await fetch(getApiUrl("/api/ingest/entra-apps"), {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ entries: parsedEntries, dryRun: entraDryRun })
      });
      if (res.ok) {
        const result = await res.json();
        setEntraIngestResult(result);
        if (!entraDryRun) {
          await Promise.all([loadEntraOverview(), loadStewardship()]);
          onGraphUpdated?.();
        }
      }
    } catch (err) {
      console.error("Entra-ingest misslyckades:", err);
    } finally {
      setRunningEntraIngest(false);
    }
  };

  const handleRunHorizonScan = async (withCustom = false) => {
    setScanningHorizon(true);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const body: any = { applyGovernanceEffects: true };
      if (withCustom && customSigTitle.trim() && customSigKeyword.trim()) {
        body.customSignals = [
          {
            title: customSigTitle.trim(),
            category: customSigCategory,
            severity: customSigSeverity,
            sourceName: "Manuell Omvärldsradar / Arkitekt",
            targetKeywords: customSigKeyword.split(",").map(s => s.trim()).filter(Boolean),
            summary: customSigTitle.trim(),
            recommendedAction: "ReviewContract"
          }
        ];
      }
      const res = await fetch(getApiUrl("/api/horizon/scan"), {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(body)
      });
      if (res.ok) {
        setHorizonReport(await res.json());
        if (withCustom) setCustomSigTitle("");
        await loadStewardship();
        onGraphUpdated?.();
      }
    } catch (err) {
      console.error("Horizon scan misslyckades:", err);
    } finally {
      setScanningHorizon(false);
    }
  };

  const handleAcknowledgeAlert = async (alertId: string) => {
    try {
      const token = localStorage.getItem("labb_token") || "";
      const reviewerName = getCurrentUserName("Arkitekt");
      const res = await fetch(getApiUrl(`/api/horizon/alerts/${encodeURIComponent(alertId)}/acknowledge`), {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ reviewerName })
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} vid kvittering av omvärldssignal`);
      }
      await loadHorizonAlerts();
    } catch (err) {
      console.error("[MyStewardshipView] Kvittering misslyckades:", err);
      setStewardshipError(err instanceof Error ? err.message : "Kunde inte kvittera omvärldssignalen.");
    }
  };

  useEffect(() => {
    loadStewardship();
  }, [loadStewardship]);

  useEffect(() => {
    loadIntegrationAnalysis();
    loadHorizonAlerts();
    loadEntraOverview();
    (async () => {
      try {
        const token = localStorage.getItem("labb_token") || "";
        const res = await fetch(getApiUrl("/api/data-quality"), {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.ok) {
          const d = await res.json();
          setTopLeverageItems((d.leverageActionList || []).filter((x: any) => x.unlockedQuestionsCount > 0).slice(0, 3));
        }
      } catch (err) {
        console.warn("[MyStewardshipView] Kunde inte hämta hävstångslista för datakvalitet:", err);
      }
    })();
  }, [loadIntegrationAnalysis, loadHorizonAlerts, loadEntraOverview]);

  const handleConfirmSeal = async (nodeId: string) => {
    setBusyNodeId(nodeId);
    setStewardshipError(null);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const res = await fetch(getApiUrl(`/api/stewardship/${encodeURIComponent(nodeId)}/confirm`), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({})
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Kunde inte bekräfta sigill (HTTP ${res.status})`);
      }
      if (flaggingNodeId === nodeId) {
        setFlaggingNodeId(null);
      }
      await loadStewardship();
      onGraphUpdated?.();
    } catch (err: any) {
      console.error("Fel vid sigillbekräftelse:", err);
      setStewardshipError(err?.message || "Kunde inte bekräfta sigillet.");
    } finally {
      setBusyNodeId(null);
    }
  };

  const handleFlagNode = async (nodeId: string, reason: string) => {
    setBusyNodeId(nodeId);
    setStewardshipError(null);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const flaggedBy = getCurrentUserName("Arkitekt");
      const res = await fetch(getApiUrl(`/api/stewardship/${encodeURIComponent(nodeId)}/flag`), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          reason: reason.trim() || "Manuellt flaggad för kontroll",
          flaggedBy
        })
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Kunde inte flagga objektet (HTTP ${res.status})`);
      }
      setFlaggingNodeId(null);
      await loadStewardship();
      onGraphUpdated?.();
    } catch (err: any) {
      console.error("Fel vid flaggning:", err);
      setStewardshipError(err?.message || "Kunde inte flagga objektet för kontroll.");
    } finally {
      setBusyNodeId(null);
    }
  };

  const handleRunDiscovery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!discSource.trim() || !discTarget.trim()) return;

    setDiscovering(true);
    setDiscoveryResult(null);
    setIntegError(null);

    try {
      const token = localStorage.getItem("labb_token") || "";
      const viaComponentNames = discViaNames
        .split(",")
        .map(s => s.trim())
        .filter(Boolean);

      const res = await fetch(getApiUrl("/api/integrations/discover"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          sourceName: discSource.trim(),
          targetName: discTarget.trim(),
          protocol: discProtocol,
          pattern: discPattern,
          implementedIn: discImplementedIn,
          viaComponentNames,
          isSingleAppPrivateResource: discIsPrivate1To1
        })
      });

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Nätverks-discovery misslyckades (HTTP ${res.status})`);
      }

      const result: DiscoveryResponseResult = await res.json();
      setDiscoveryResult(result);

      if (result.ingested) {
        await Promise.all([loadIntegrationAnalysis(), loadStewardship()]);
        onGraphUpdated?.();
      }
    } catch (err: any) {
      console.error("Fel vid nätverks-discovery:", err);
      setIntegError(err?.message || "Kunde inte testa nätverks-discovery.");
    } finally {
      setDiscovering(false);
    }
  };

  // Bygg motpartskategorier i ordning: Myndighet, Leverantor/Leverantör, Partner + eventuella extra nycklar
  const externalGroups = useMemo(() => {
    const rawMap = integData?.externalByOrgType || {};
    const orderedKeys = ["Myndighet", "Leverantor", "Partner"];
    const extraKeys = Object.keys(rawMap).filter(
      k => !orderedKeys.includes(k) && k !== "Leverantör"
    );

    const groups: Array<{ key: string; label: string; items: EnrichedIntegrationFlow[] }> = [
      {
        key: "Myndighet",
        label: "Myndighet",
        items: rawMap["Myndighet"] || []
      },
      {
        key: "Leverantor",
        label: "Leverantör",
        items: [...(rawMap["Leverantor"] || []), ...(rawMap["Leverantör"] || [])]
      },
      {
        key: "Partner",
        label: "Partner",
        items: rawMap["Partner"] || []
      },
      ...extraKeys.map(k => ({
        key: k,
        label: formatOrgTypeLabel(k),
        items: rawMap[k] || []
      }))
    ];

    return groups;
  }, [integData]);

  return (
    <div className="space-y-6 animate-fadeIn font-sans">
      {/* Sidhuvud & Underfliksväljare */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-purple-400 font-mono">
            Stewardship, Quality Seals & External Flows (Issue #91 & #93)
          </span>
          <h2 className="text-xl font-extrabold text-white flex items-center gap-2 mt-0.5">
            <span>🛡️</span>
            <span>Min Förvaltning, Kvalitetssigill & Externa Dataflöden</span>
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Förvaltningsansvar per team med automatisk sigillvakt samt spårbarhet över tekniska mellanled och externa personuppgiftsflöden.
          </p>
        </div>

        {/* Underflikar */}
        <div className="flex items-center gap-2 bg-slate-950 p-1.5 rounded-xl border border-slate-800">
          <button
            type="button"
            onClick={() => setActiveSubTab("stewardship")}
            className={`px-3.5 py-2 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${
              activeSubTab === "stewardship"
                ? "bg-purple-950/90 text-purple-200 border border-purple-500/70 shadow-sm"
                : "text-slate-400 hover:text-white border border-transparent"
            }`}
          >
            ✓ Flik A: Min förvaltning & Kvalitetssigill
            {stewardship && stewardship.needsReviewCount > 0 && (
              <span className="ml-2 px-1.5 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/50 text-[10px] font-mono">
                {stewardship.needsReviewCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab("integrations")}
            className={`px-3.5 py-2 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${
              activeSubTab === "integrations"
                ? "bg-purple-950/90 text-purple-200 border border-purple-500/70 shadow-sm"
                : "text-slate-400 hover:text-white border border-transparent"
            }`}
          >
            ⇄ Flik B: Integrationer & Externa PU-flöden
            {integData && integData.externalPersonalDataFlows.length > 0 && (
              <span className="ml-2 px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/50 text-[10px] font-mono">
                {integData.externalPersonalDataFlows.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab("horizon")}
            className={`px-3.5 py-2 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${
              activeSubTab === "horizon"
                ? "bg-purple-950/90 text-purple-200 border border-purple-500/70 shadow-sm"
                : "text-slate-400 hover:text-white border border-transparent"
            }`}
          >
            📡 Flik C: AI-Horizon Scanning (#70)
            {horizonReport?.alerts?.filter((a: any) => a.status === "open").length > 0 && (
              <span className="ml-2 px-1.5 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/50 text-[10px] font-mono">
                {horizonReport.alerts.filter((a: any) => a.status === "open").length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab("entra")}
            className={`px-3.5 py-2 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${
              activeSubTab === "entra"
                ? "bg-purple-950/90 text-purple-200 border border-purple-500/70 shadow-sm"
                : "text-slate-400 hover:text-white border border-transparent"
            }`}
          >
            🔐 Flik D: Entra ID & SSO (#119)
            {entraOverview && entraOverview.expiringCredentialsCount > 0 && (
              <span className="ml-2 px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/50 text-[10px] font-mono">
                {entraOverview.expiringCredentialsCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* FLIK A: MIN FÖRVALTNING & KVALITETSSIGILL (#91)                       */}
      {/* ===================================================================== */}
      {activeSubTab === "stewardship" && (
        <div className="space-y-6">
          {stewardshipError && (
            <div className="p-4 rounded-2xl bg-rose-950/50 border border-rose-500/60 text-rose-200 text-xs">
              <strong>Fel:</strong> {stewardshipError}
            </div>
          )}

          {loadingStewardship && !stewardship ? (
            <div className="p-12 text-center text-slate-400 text-xs bg-slate-900/60 border border-slate-800 rounded-2xl">
              Läser in kvalitetssigill och förvaltningsarbetslista...
            </div>
          ) : stewardship ? (
            <>
              {topLeverageItems.length > 0 && (
                <div className="p-4 rounded-2xl bg-purple-950/25 border border-purple-500/50 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-extrabold text-purple-200">
                      ⚡ Högst Frågehävstång just nu (#115–#116)
                    </div>
                    <div className="text-slate-300 mt-0.5">
                      {topLeverageItems
                        .map(
                          it =>
                            `${it.objectType}.${it.fieldName} (${it.coveragePct}% → låser upp ${it.unlockedQuestionsCount} frågor)`
                        )
                        .join(" • ")}
                    </div>
                  </div>
                  <span className="text-[10px] font-mono text-purple-300">
                    Se fliken &apos;Frågeregister &amp; Hävstång&apos; för direktåtgärd
                  </span>
                </div>
              )}

              {/* 4 Sammanfattningsbrickor */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="p-4 bg-slate-900/80 border border-emerald-500/30 rounded-2xl">
                  <span className="text-[10px] uppercase font-bold text-emerald-400 block mb-1">
                    Bekräftad
                  </span>
                  <div className="text-2xl font-black text-emerald-300 font-mono">
                    {stewardship.confirmedCount} st
                  </div>
                  <span className="text-[10px] text-slate-400">
                    Aktivt sigill (&le; 180 dagar, ej brutet)
                  </span>
                </div>

                <div className="p-4 bg-slate-900/80 border border-rose-500/40 rounded-2xl">
                  <span className="text-[10px] uppercase font-bold text-rose-400 block mb-1">
                    Behöver kontroll
                  </span>
                  <div className="text-2xl font-black text-rose-300 font-mono">
                    {stewardship.needsReviewCount} st
                  </div>
                  <span className="text-[10px] text-slate-400">
                    Sigillvakt utlöst, EOL eller manuell flagga
                  </span>
                </div>

                <div className="p-4 bg-slate-900/80 border border-amber-500/30 rounded-2xl">
                  <span className="text-[10px] uppercase font-bold text-amber-400 block mb-1">
                    Ej bekräftad
                  </span>
                  <div className="text-2xl font-black text-amber-300 font-mono">
                    {stewardship.unconfirmedCount} st
                  </div>
                  <span className="text-[10px] text-slate-400">
                    Saknar bekräftelse eller äldre än 180 dagar
                  </span>
                </div>

                <div className="p-4 bg-slate-900/80 border border-purple-500/30 rounded-2xl">
                  <span className="text-[10px] uppercase font-bold text-purple-400 block mb-1">
                    Ägarlösa objekt
                  </span>
                  <div className="text-2xl font-black text-purple-300 font-mono">
                    {stewardship.orphanObjects.length} st
                  </div>
                  <span className="text-[10px] text-slate-400">
                    Kärnobjekt utan utpekat ägarteam
                  </span>
                </div>
              </div>

              {/* Ägarlösa objekt-varning (om > 0) */}
              {stewardship.orphanObjects.length > 0 && (
                <div className="p-4 rounded-2xl bg-amber-950/25 border border-amber-500/50">
                  <h3 className="text-xs font-extrabold text-amber-300 uppercase tracking-wider font-mono mb-2">
                    ⚠️ Ägarlösa arkitekturobjekt som saknar ownerTeamId ({stewardship.orphanObjects.length})
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {stewardship.orphanObjects.map(orb => (
                      <span
                        key={orb.id}
                        className="px-2.5 py-1 rounded-lg bg-slate-950 border border-amber-500/40 text-xs text-amber-200 font-medium"
                      >
                        <strong>{orb.name}</strong>{" "}
                        <span className="text-[10px] text-slate-400 font-mono">({orb.type})</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Färskhetskort per Team (byTeam) */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                    <span>👥</span>
                    <span>Färskhetsgrad per Förvaltande Team</span>
                  </h3>

                  <div className="flex items-center gap-2">
                    <label htmlFor="stewardship-team-select" className="text-xs font-bold text-slate-400">
                      Filtrera arbetslista på team:
                    </label>
                    <select
                      id="stewardship-team-select"
                      value={teamId}
                      onChange={e => setTeamId(e.target.value)}
                      className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white outline-none focus:border-purple-500 font-medium"
                    >
                      <option value="ALL">Alla team ({stewardship.totalTracked} objekt)</option>
                      {stewardship.byTeam.map(t => (
                        <option key={t.teamId} value={t.teamId}>
                          {t.teamName} ({t.freshnessPct}% bekräftad)
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {stewardship.byTeam.map(team => {
                    const isSelected = teamId === team.teamId;
                    const barColor =
                      team.freshnessPct >= 80
                        ? "bg-emerald-500"
                        : team.freshnessPct >= 40
                        ? "bg-amber-500"
                        : "bg-rose-500";

                    return (
                      <button
                        key={team.teamId}
                        type="button"
                        onClick={() =>
                          setTeamId(prev => (prev === team.teamId ? "ALL" : team.teamId))
                        }
                        className={`text-left p-3.5 rounded-2xl border transition-all cursor-pointer ${
                          isSelected
                            ? "bg-purple-950/40 border-purple-500 shadow-md"
                            : "bg-slate-900/80 hover:bg-slate-900 border-slate-800"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="text-xs font-extrabold text-white leading-snug">
                            {team.teamName}
                          </div>
                          <span className="text-sm font-black font-mono text-purple-300">
                            {team.freshnessPct}%
                          </span>
                        </div>

                        <div className="w-full h-1.5 bg-slate-950 rounded-full overflow-hidden mt-2.5 mb-2 border border-slate-800">
                          <div
                            className={`h-full ${barColor} transition-all`}
                            style={{ width: `${Math.min(100, Math.max(0, team.freshnessPct))}%` }}
                          />
                        </div>

                        <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                          <span>
                            ✓ {team.confirmed}/{team.total} bekräftade
                          </span>
                          {team.needsReview > 0 && (
                            <span className="text-rose-400 font-bold">
                              ⚑ {team.needsReview} kontroll
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Arbetslistan (worklist) */}
              <div className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
                <div className="p-4 border-b border-slate-800 bg-slate-950/60 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                      <span>📋</span>
                      <span>Förvaltningsarbetslista & Kvalitetssigill ({stewardship.worklist.length})</span>
                    </h3>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Sorterad med brutna/flaggade sigill överst. Ändras kärnattribut bryter Sigillvakten sigillet automatiskt.
                    </p>
                  </div>
                  {teamId !== "ALL" && (
                    <button
                      type="button"
                      onClick={() => setTeamId("ALL")}
                      className="text-xs text-purple-400 hover:text-purple-300 font-bold cursor-pointer"
                    >
                      Visa alla team ✕
                    </button>
                  )}
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-800 bg-slate-950/40 text-slate-400 text-[10px] uppercase tracking-wider">
                        <th className="p-3 font-bold">Arkitekturobjekt</th>
                        <th className="p-3 font-bold">Ägarteam</th>
                        <th className="p-3 font-bold">Sigillstatus</th>
                        <th className="p-3 font-bold">Orsak & Spårbarhet</th>
                        <th className="p-3 font-bold text-right">Åtgärder</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {stewardship.worklist.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="p-8 text-center text-slate-400">
                            Inga objekt i arbetslistan för valt teamfilter.
                          </td>
                        </tr>
                      ) : (
                        stewardship.worklist.map(item => {
                          const isBusy = busyNodeId === item.nodeId;
                          const isFlagOpen = flaggingNodeId === item.nodeId;

                          return (
                            <tr
                              key={item.nodeId}
                              className="hover:bg-slate-800/30 transition-colors align-top"
                            >
                              <td className="p-3">
                                <div className="font-bold text-white text-xs">{item.nodeName}</div>
                                <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                                  {item.nodeType} • {item.nodeId}
                                </div>
                              </td>

                              <td className="p-3">
                                {item.ownerTeamName ? (
                                  <span className="text-slate-300 font-medium">
                                    {item.ownerTeamName}
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded bg-amber-950/80 text-amber-300 border border-amber-500/50 text-[10px] font-bold">
                                    Ägarlös
                                  </span>
                                )}
                              </td>

                              <td className="p-3">
                                <span
                                  className={`inline-block px-2.5 py-0.5 rounded-full border text-[10px] font-extrabold font-mono ${getSealBadgeClasses(
                                    item.status
                                  )}`}
                                >
                                  {item.status}
                                </span>
                                {item.lifecycleRisk &&
                                  item.lifecycleRisk !== "Aktivt stöd" &&
                                  item.lifecycleRisk !== "Ej spårad" && (
                                    <div className="mt-1">
                                      <span className="px-1.5 py-0.5 rounded bg-slate-950 text-rose-300 border border-rose-500/40 text-[9px] font-mono">
                                        Livscykel: {item.lifecycleRisk}
                                      </span>
                                    </div>
                                  )}
                              </td>

                              <td className="p-3 max-w-md">
                                <div className="text-[11px] text-slate-200 leading-relaxed">
                                  {item.reason}
                                </div>
                                {item.confirmedAt && (
                                  <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                                    Senast bekräftad {item.confirmedAt.slice(0, 10)}
                                    {item.confirmedBy ? ` av ${item.confirmedBy}` : ""}
                                  </div>
                                )}

                                {isFlagOpen && (
                                  <div className="mt-2.5 p-2.5 rounded-xl bg-slate-950 border border-amber-500/50 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                                    <input
                                      type="text"
                                      value={flagReasonText}
                                      onChange={e => setFlagReasonText(e.target.value)}
                                      placeholder="Kort orsak för kontroll..."
                                      className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1 text-xs text-white outline-none focus:border-amber-400"
                                    />
                                    <div className="flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => handleFlagNode(item.nodeId, flagReasonText)}
                                        className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-slate-950 font-extrabold text-[11px] cursor-pointer"
                                      >
                                        Spara flagga
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setFlaggingNodeId(null)}
                                        className="px-2 py-1 rounded-lg bg-slate-800 text-slate-300 text-[11px] cursor-pointer"
                                      >
                                        Avbryt
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </td>

                              <td className="p-3 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleConfirmSeal(item.nodeId)}
                                    className="px-2.5 py-1.5 rounded-lg bg-emerald-950/90 hover:bg-emerald-900 disabled:opacity-50 border border-emerald-500/60 text-emerald-200 text-[11px] font-extrabold transition-colors cursor-pointer"
                                  >
                                    ✓ Bekräfta sigill
                                  </button>

                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => {
                                      if (isFlagOpen) {
                                        setFlaggingNodeId(null);
                                      } else {
                                        setFlaggingNodeId(item.nodeId);
                                      }
                                    }}
                                    className="px-2.5 py-1.5 rounded-lg bg-slate-950 hover:bg-amber-950/60 disabled:opacity-50 border border-amber-500/50 text-amber-300 text-[11px] font-bold transition-colors cursor-pointer"
                                  >
                                    ⚑ Flagga kontroll
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : null}
        </div>
      )}

      {/* ===================================================================== */}
      {/* FLIK B: INTEGRATIONER, MELLANLED & EXTERNA PERSONUPPGIFTSFLÖDEN (#93) */}
      {/* ===================================================================== */}
      {activeSubTab === "integrations" && (
        <div className="space-y-6">
          {integError && (
            <div className="p-4 rounded-2xl bg-rose-950/50 border border-rose-500/60 text-rose-200 text-xs">
              <strong>Fel:</strong> {integError}
            </div>
          )}

          {loadingInteg && !integData ? (
            <div className="p-12 text-center text-slate-400 text-xs bg-slate-900/60 border border-slate-800 rounded-2xl">
              Analyserar integrationsflöden, tekniska mellanled och externa motparter...
            </div>
          ) : integData ? (
            <>
              {/* Varningskort: Personuppgifter till extern part + ClientScript-exponering */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* Kort 1: Personuppgifter till extern part */}
                <div className="bg-slate-900/90 border border-rose-500/40 rounded-2xl overflow-hidden shadow-xl">
                  <div className="p-4 border-b border-slate-800 bg-rose-950/35">
                    <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                      <span>🔐</span>
                      <span>
                        Personuppgifter till extern part ({integData.externalPersonalDataFlows.length})
                      </span>
                    </h3>
                    <p className="text-[11px] text-rose-200/80 mt-0.5">
                      Härleds automatiskt när en integration transporterar GDPR-klassad information till extern motpart.
                    </p>
                  </div>

                  <div className="p-4 space-y-3">
                    {integData.externalPersonalDataFlows.length === 0 ? (
                      <div className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800 text-xs text-emerald-400">
                        ✓ Inga externa personuppgiftsflöden identifierade i nuvarande graf.
                      </div>
                    ) : (
                      integData.externalPersonalDataFlows.map(flow => (
                        <div
                          key={flow.id}
                          className="p-3.5 rounded-xl bg-slate-950/85 border border-rose-500/40 space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-extrabold text-white">{flow.name}</span>
                            <div className="flex flex-wrap gap-1">
                              <span className="px-2 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-500/60 text-[9px] font-extrabold font-mono">
                                EXTERN GDPR
                              </span>
                              {flow.sendsArticle9External && (
                                <span className="px-2 py-0.5 rounded bg-rose-700 text-white text-[9px] font-extrabold font-mono">
                                  ARTIKEL 9
                                </span>
                              )}
                              {flow.dpaMissingWarning && (
                                <span className="px-2 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-500/70 text-[9px] font-extrabold font-mono">
                                  PUB-AVTAL SAKNAS!
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="text-[11px] text-slate-300">
                            {flow.sourceName} <span className="text-purple-400">→</span>{" "}
                            <strong className="text-white">{flow.targetName}</strong>{" "}
                            {flow.counterpartOrgType && (
                              <span className="text-[10px] text-slate-400 font-mono">
                                ({formatOrgTypeLabel(flow.counterpartOrgType)})
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {flow.transportedInformation.map(info => (
                              <span
                                key={info.id}
                                className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-[10px] text-amber-200 font-mono"
                              >
                                {info.name} ({info.confidentiality}
                                {info.gdpr ? ", PU" : ""})
                              </span>
                            ))}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Kort 2: ClientScript-exponering */}
                <div className="bg-slate-900/90 border border-amber-500/40 rounded-2xl overflow-hidden shadow-xl">
                  <div className="p-4 border-b border-slate-800 bg-amber-950/30">
                    <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                      <span>⚡</span>
                      <span>ClientScript-exponering ({integData.clientScriptFlows.length})</span>
                    </h3>
                    <p className="text-[11px] text-amber-200/80 mt-0.5">
                      Integrationer som exekveras direkt i webbläsarklient (ClientScript) utan isolerande BackendService.
                    </p>
                  </div>

                  <div className="p-4 space-y-3">
                    {integData.clientScriptFlows.length === 0 ? (
                      <div className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800 text-xs text-emerald-400">
                        ✓ Inga klientexponerade ClientScript-integrationer upptäckta.
                      </div>
                    ) : (
                      integData.clientScriptFlows.map(flow => (
                        <div
                          key={flow.id}
                          className="p-3.5 rounded-xl bg-slate-950/85 border border-amber-500/40 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-extrabold text-white">{flow.name}</span>
                            <span className="px-2 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-500/60 text-[9px] font-extrabold font-mono">
                              implementedIn: ClientScript
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-300">
                            {flow.sourceName} → {flow.targetName} ({flow.protocol} / {flow.pattern})
                          </div>
                          <p className="text-[10px] text-slate-400">
                            Rekommendation: Kapsla anropet bakom BFF / BackendService för att skydda tokenhantering och datakontrakt.
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              {/* Gruppering per motpartstyp (Myndighet, Leverantör, Partner) */}
              <div className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
                <div className="p-4 border-b border-slate-800 bg-slate-950/60">
                  <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                    <span>🏛️</span>
                    <span>Externa Flöden Grupperade per Motpartstyp</span>
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Överblick över datautbyten mot Myndighet, Leverantör och Partner.
                  </p>
                </div>

                <div className="p-4 grid grid-cols-1 md:grid-cols-3 gap-4">
                  {externalGroups.map(grp => (
                    <div
                      key={grp.key}
                      className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 space-y-2.5"
                    >
                      <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                        <span className="text-xs font-extrabold text-purple-300 uppercase tracking-wider font-mono">
                          {grp.label}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700 text-[10px] font-mono text-white">
                          {grp.items.length} flöden
                        </span>
                      </div>

                      {grp.items.length === 0 ? (
                        <p className="text-[11px] text-slate-500 italic py-2">
                          Inga registrerade flöden mot {grp.label.toLowerCase()}.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {grp.items.map(fl => (
                            <div
                              key={fl.id}
                              className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 text-[11px]"
                            >
                              <div className="font-bold text-white">{fl.name}</div>
                              <div className="text-slate-400 text-[10px] mt-0.5">
                                {fl.sourceName} → {fl.targetName} ({fl.protocol})
                              </div>
                              {fl.sendsPersonalDataExternal && (
                                <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-500/50 text-[9px] font-bold">
                                  Personuppgifter (GDPR)
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Tabell med ordnade tekniska mellanled + Nätverks-Discovery-formulär */}
              <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
                {/* Tabell: Ordnade tekniska mellanled (viaComponents steg 1 -> steg 2) */}
                <div className="xl:col-span-2 bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
                  <div className="p-4 border-b border-slate-800 bg-slate-950/60 flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                        <span>🔗</span>
                        <span>Integrationskatalog & Ordnade Tekniska Mellanled ({integData.flows.length})</span>
                      </h3>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Visar transportkedjans exakta mellanled (steg 1 → steg 2) samt transporterad information.
                      </p>
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-slate-800 bg-slate-950/40 text-slate-400 text-[10px] uppercase tracking-wider">
                          <th className="p-3 font-bold">Integration & Riktning</th>
                          <th className="p-3 font-bold">Protokoll / Exekvering</th>
                          <th className="p-3 font-bold">Ordnade Mellanled (Steg 1 → 2)</th>
                          <th className="p-3 font-bold">Information & Flaggor</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {integData.flows.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="p-8 text-center text-slate-400">
                              Inga integrationsflöden registrerade.
                            </td>
                          </tr>
                        ) : (
                          integData.flows.map(flow => {
                            const orderedVia = [...flow.viaComponents].sort(
                              (a, b) => a.order - b.order
                            );
                            return (
                              <tr key={flow.id} className="hover:bg-slate-800/30 transition-colors">
                                <td className="p-3">
                                  <div className="font-bold text-white">{flow.name}</div>
                                  <div className="text-[11px] text-slate-400 mt-0.5">
                                    {flow.sourceName} <span className="text-purple-400">→</span>{" "}
                                    {flow.targetName}
                                  </div>
                                </td>

                                <td className="p-3 font-mono text-[11px]">
                                  <div className="text-sky-300 font-bold">{flow.protocol}</div>
                                  <div className="text-slate-400 text-[10px]">
                                    {flow.pattern} • {flow.implementedIn}
                                  </div>
                                </td>

                                <td className="p-3">
                                  {orderedVia.length === 0 ? (
                                    <span className="text-[11px] text-slate-500 italic">
                                      Direkt (inga mellanled)
                                    </span>
                                  ) : (
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      {orderedVia.map((vc, idx) => (
                                        <span key={`${vc.id}-${vc.order}`} className="inline-flex items-center gap-1.5">
                                          <span className="px-2 py-0.5 rounded-md bg-purple-950/70 border border-purple-500/50 text-purple-200 text-[10px] font-mono">
                                            <strong>{vc.order}.</strong> {vc.name}
                                          </span>
                                          {idx < orderedVia.length - 1 && (
                                            <span className="text-purple-400 font-bold">→</span>
                                          )}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </td>

                                <td className="p-3">
                                  <div className="flex flex-wrap gap-1">
                                    {flow.transportedInformation.map(inf => (
                                      <span
                                        key={inf.id}
                                        className="px-1.5 py-0.5 rounded bg-slate-950 border border-slate-700 text-slate-300 text-[10px]"
                                      >
                                        {inf.name} ({inf.confidentiality})
                                      </span>
                                    ))}
                                    {flow.sendsPersonalDataExternal && (
                                      <span className="px-1.5 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-500/60 text-[9px] font-extrabold">
                                        Extern PU
                                      </span>
                                    )}
                                    {flow.clientScriptWarning && (
                                      <span className="px-1.5 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-500/60 text-[9px] font-extrabold">
                                        ClientScript
                                      </span>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Kompakt formulär: Testa Nätverks-Discovery (inkl. 1:1-exkluderingsregel) */}
                <div className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl h-fit">
                  <div className="p-4 border-b border-slate-800 bg-slate-950/60">
                    <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                      <span>📡</span>
                      <span>Testa Nätverks-Discovery (inkl. 1:1-exkluderingsregel)</span>
                    </h3>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Simulera inläsning från gateway-/nätverkstelemetri. Privata 1:1-resurser avvisas enligt Beslut 1A.
                    </p>
                  </div>

                  <form onSubmit={handleRunDiscovery} className="p-4 space-y-3 text-xs">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-300 mb-1">
                        Avsändare (sourceName) *
                      </label>
                      <input
                        type="text"
                        required
                        value={discSource}
                        onChange={e => setDiscSource(e.target.value)}
                        className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-purple-500"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-300 mb-1">
                        Mottagare / Resurs (targetName) *
                      </label>
                      <input
                        type="text"
                        required
                        value={discTarget}
                        onChange={e => setDiscTarget(e.target.value)}
                        className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-purple-500"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-300 mb-1">
                          Protokoll
                        </label>
                        <select
                          value={discProtocol}
                          onChange={e => setDiscProtocol(e.target.value)}
                          className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-purple-500"
                        >
                          <option value="HTTPS">HTTPS</option>
                          <option value="gRPC">gRPC</option>
                          <option value="Kafka">Kafka</option>
                          <option value="AMQP">AMQP</option>
                          <option value="SFTP">SFTP</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-300 mb-1">
                          Implementerad i
                        </label>
                        <select
                          value={discImplementedIn}
                          onChange={e => setDiscImplementedIn(e.target.value)}
                          className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-purple-500"
                        >
                          <option value="BackendService">BackendService</option>
                          <option value="ClientScript">ClientScript</option>
                          <option value="ApiGateway">ApiGateway</option>
                          <option value="BatchWorker">BatchWorker</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-300 mb-1">
                        Integrationsmönster
                      </label>
                      <select
                        value={discPattern}
                        onChange={e => setDiscPattern(e.target.value)}
                        className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-purple-500"
                      >
                        <option value="Sync_REST_API">Sync_REST_API</option>
                        <option value="Async_Event_Stream">Async_Event_Stream</option>
                        <option value="Batch_File">Batch_File</option>
                        <option value="Point_To_Point">Point_To_Point</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-300 mb-1">
                        Tekniska mellanled (kommaseparerade komponentnamn)
                      </label>
                      <input
                        type="text"
                        value={discViaNames}
                        onChange={e => setDiscViaNames(e.target.value)}
                        placeholder="t.ex. Kafka Event Broker, PostgreSQL Aurora Kluster"
                        className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-purple-500"
                      />
                    </div>

                    <label className="flex items-start gap-2 p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-[11px] text-slate-300 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={discIsPrivate1To1}
                        onChange={e => setDiscIsPrivate1To1(e.target.checked)}
                        className="accent-purple-500 mt-0.5 rounded"
                      />
                      <span>
                        <strong>Privat 1:1-resurs</strong> (används enbart av denna applikation – pröva Beslut 1A exkluderingsregel)
                      </span>
                    </label>

                    {discoveryResult && (
                      <div
                        className={`p-3 rounded-xl border text-[11px] leading-relaxed ${
                          discoveryResult.skippedBy1To1Rule
                            ? "bg-amber-950/50 border-amber-500/60 text-amber-200"
                            : "bg-emerald-950/50 border-emerald-500/60 text-emerald-200"
                        }`}
                      >
                        {discoveryResult.skippedBy1To1Rule ? (
                          <>
                            <strong className="block mb-0.5">
                              🛡️ Avvisad av 1:1-exkluderingsregeln:
                            </strong>
                            {discoveryResult.message}
                          </>
                        ) : (
                          <>
                            <strong className="block mb-0.5">
                              ✓ Upptäckt flöde registrerat i grafen:
                            </strong>
                            Skapade <code>{discoveryResult.integration?.name}</code> (flaggad{" "}
                            <em>Behöver kontroll</em> i arbetslistan).
                          </>
                        )}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={discovering || !discSource.trim() || !discTarget.trim()}
                      className="w-full py-2 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white font-extrabold text-xs transition-colors cursor-pointer"
                    >
                      {discovering ? "Kör Nätverks-Discovery..." : "Kör Nätverks-Discovery"}
                    </button>
                  </form>
                </div>
              </div>
            </>
          ) : null}
        </div>
      )}

      {/* ===================================================================== */}
      {/* FLIK C: AI-HORIZON SCANNING & ECOSYSTEM INTELLIGENCE ALERTS (#70)     */}
      {/* ===================================================================== */}
      {activeSubTab === "horizon" && (
        <div className="space-y-6">
          <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                <span>📡</span>
                <span>Proaktiv Omvärldsbevakning (M&A, Licensskiften, Konkursrisk, EOL & CERT-SE/CISA KEV)</span>
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                Korrelerar externa ekosystemhändelser mot portföljens Leverantörer, Produkter och Komponentversioner, beräknar exponerade Förmågor i SEK/h, bryter Kvalitetssigill vid kritisk risk och köar granskningsbara påverkansförslag.
              </p>
            </div>
            <button
              type="button"
              disabled={scanningHorizon}
              onClick={() => handleRunHorizonScan(false)}
              className="px-4 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white font-extrabold text-xs shrink-0 cursor-pointer shadow"
            >
              {scanningHorizon ? "Scannar ekosystem..." : "⚡ Kör AI-Horizon Scan & Uppdatera Sigill/Förslag"}
            </button>
          </div>

          {/* Lägg in egen omvärldssignal */}
          <div className="bg-slate-900/70 border border-slate-800 rounded-2xl p-4 grid grid-cols-1 md:grid-cols-5 gap-3 items-end text-xs">
            <div className="md:col-span-2">
              <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">Ny omvärldssignal / bulletin</label>
              <input
                type="text"
                value={customSigTitle}
                onChange={e => setCustomSigTitle(e.target.value)}
                placeholder="t.ex. Ny licensmodell för Confluent / Kafka..."
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-white outline-none focus:border-purple-500"
              />
            </div>
            <div>
              <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">Nyckelord i grafen</label>
              <input
                type="text"
                value={customSigKeyword}
                onChange={e => setCustomSigKeyword(e.target.value)}
                placeholder="kafka, sap, postgres"
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-white outline-none focus:border-purple-500 font-mono"
              />
            </div>
            <div>
              <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">Kategori / Allvar</label>
              <div className="flex gap-1.5">
                <select
                  value={customSigCategory}
                  onChange={e => setCustomSigCategory(e.target.value)}
                  className="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-white text-[11px]"
                >
                  <option value="Licens- & Prisskifte">Licensskifte</option>
                  <option value="M&A / Förvärv">M&A / Förvärv</option>
                  <option value="Konkurs / Finansiell obeståndsrisk">Konkursrisk</option>
                  <option value="EOL / Roadmap-avbrott">EOL / Roadmap</option>
                  <option value="Säkerhetsbulletin (CERT-SE / CISA KEV)">CERT-SE / CVE</option>
                </select>
                <select
                  value={customSigSeverity}
                  onChange={e => setCustomSigSeverity(e.target.value)}
                  className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-white text-[11px]"
                >
                  <option value="Critical">Critical</option>
                  <option value="High">High</option>
                  <option value="Medium">Medium</option>
                </select>
              </div>
            </div>
            <button
              type="button"
              disabled={!customSigTitle.trim() || scanningHorizon}
              onClick={() => handleRunHorizonScan(true)}
              className="py-1.5 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-extrabold text-xs cursor-pointer"
            >
              + Testa & Korrelera
            </button>
          </div>

          {/* Ecosystem Intelligence Alerts */}
          <div className="space-y-3">
            {(horizonReport?.alerts || []).map((al: any) => (
              <div
                key={al.id}
                className={`p-4 rounded-2xl border transition-all space-y-2.5 ${
                  al.status === "acknowledged"
                    ? "bg-slate-950/50 border-slate-800 opacity-70"
                    : al.severity === "Critical"
                    ? "bg-rose-950/25 border-rose-500/50"
                    : al.severity === "High"
                    ? "bg-amber-950/25 border-amber-500/50"
                    : "bg-slate-900/90 border-slate-700"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-mono font-extrabold border ${
                        al.severity === "Critical"
                          ? "bg-rose-950 text-rose-300 border-rose-500/60"
                          : al.severity === "High"
                          ? "bg-amber-950 text-amber-300 border-amber-500/60"
                          : "bg-sky-950 text-sky-300 border-sky-500/60"
                      }`}
                    >
                      {al.severity}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-800 text-purple-300 text-[10px] font-mono">
                      {al.category}
                    </span>
                    <span className="text-[10px] text-slate-400 font-mono">
                      {al.publishedAt} • {al.sourceName}
                    </span>
                  </div>

                  {al.status === "open" ? (
                    <button
                      type="button"
                      onClick={() => handleAcknowledgeAlert(al.id)}
                      className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-bold cursor-pointer"
                    >
                      ✓ Kvittera varning
                    </button>
                  ) : (
                    <span className="text-[10px] text-emerald-400 font-mono">
                      ✓ Kvitterad av {al.acknowledgedBy}
                    </span>
                  )}
                </div>

                <div className="font-extrabold text-white text-sm">{al.title}</div>
                <p className="text-xs text-slate-300 leading-relaxed">{al.summary}</p>

                <div className="flex flex-wrap items-center gap-2 pt-1 text-[10px]">
                  <span className="text-slate-400 font-bold">Träff i graf:</span>
                  {(al.matchedTargets || []).map((t: any) => (
                    <span key={t.id} className="px-2 py-0.5 rounded bg-slate-950 border border-slate-700 text-slate-200 font-mono">
                      {t.name} ({t.type})
                    </span>
                  ))}

                  {(al.affectedApplications || []).length > 0 && (
                    <>
                      <span className="text-slate-400 font-bold ml-2">Påverkade appar:</span>
                      {al.affectedApplications.map((app: any) => (
                        <span key={app.id} className="px-2 py-0.5 rounded bg-sky-950/60 border border-sky-500/40 text-sky-200 font-mono">
                          {app.name}
                        </span>
                      ))}
                    </>
                  )}

                  {al.totalDowntimeExposureSekPerHour > 0 && (
                    <span className="ml-auto px-2.5 py-0.5 rounded bg-rose-950/80 border border-rose-500/50 text-rose-200 font-mono font-bold">
                      Exponerade förmågor: {al.totalDowntimeExposureSekPerHour.toLocaleString("sv-SE")} SEK/h
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* FLIK D: ENTRA ID-ANKARE & HÄRLEDD SSO-EFTERLEVNAD (#119)              */}
      {/* ===================================================================== */}
      {activeSubTab === "entra" && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="p-4 rounded-2xl bg-slate-900/90 border border-emerald-500/40">
              <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">Verifierad Entra-SSO</div>
              <div className="text-2xl font-extrabold text-emerald-300 font-mono mt-1">
                {entraOverview?.verifiedCount ?? 0}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">SAAS-IAM-001: Uppfyllt (Oberoende)</div>
            </div>
            <div className="p-4 rounded-2xl bg-slate-900/90 border border-rose-500/40">
              <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">Registrerad utan SSO</div>
              <div className="text-2xl font-extrabold text-rose-300 font-mono mt-1">
                {entraOverview?.registeredNoSsoCount ?? 0}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">SAAS-IAM-001: Ej uppfyllt</div>
            </div>
            <div className="p-4 rounded-2xl bg-slate-900/90 border border-amber-500/40">
              <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">Saknar Entra-koppling</div>
              <div className="text-2xl font-extrabold text-amber-300 font-mono mt-1">
                {entraOverview?.unlinkedCount ?? 0}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">SAAS-IAM-001: Okänt (❔)</div>
            </div>
            <div className="p-4 rounded-2xl bg-slate-900/90 border border-amber-500/60">
              <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">Utgående Cert/Hemlighet (&lt;60d)</div>
              <div className="text-2xl font-extrabold text-amber-200 font-mono mt-1">
                {entraOverview?.expiringCredentialsCount ?? 0}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">Kräver rotation i Entra ID</div>
            </div>
          </div>

          {/* Entra Ingest Runner */}
          <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-extrabold text-white">
                  Maskinell Entra ID-ingest &amp; Skugg-IT-detektering (ingest_entra_applications)
                </h3>
                <p className="text-xs text-slate-400">
                  Matchar appregistreringar i 3 steg (exakt appId → domän/produkt → normaliserat namn), härleder SAAS-IAM-001-belägg och köar omatchade appar som granskningsförslag.
                </p>
              </div>
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={entraDryRun}
                    onChange={e => setEntraDryRun(e.target.checked)}
                    className="accent-purple-500 rounded"
                  />
                  <span>Torrkörning (Dry-run)</span>
                </label>
                <button
                  type="button"
                  disabled={runningEntraIngest}
                  onClick={handleRunEntraIngest}
                  className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white text-xs font-extrabold cursor-pointer"
                >
                  {runningEntraIngest ? "Kör matchning..." : entraDryRun ? "🔍 Förhandsgranska Ingest" : "⚡ Verkställ Entra-ingest"}
                </button>
              </div>
            </div>

            <textarea
              rows={6}
              value={entraDumpText}
              onChange={e => setEntraDumpText(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-[11px] font-mono text-slate-200 outline-none focus:border-purple-500"
            />

            {entraIngestResult && (
              <div className="p-3.5 rounded-xl bg-slate-950 border border-purple-500/50 text-xs space-y-2">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="px-2 py-0.5 rounded bg-purple-950 text-purple-200 border border-purple-500/50 font-mono text-[10px] font-bold">
                    {entraIngestResult.dryRun ? "TORRKÖRNING (INGET SPARAT)" : "VERKSTÄLLD"}
                  </span>
                  <span className="text-slate-200">
                    Träffar i beståndet: <strong className="text-emerald-300 font-mono">{entraIngestResult.matchedCount}</strong> •
                    Nya granskningsförslag (Skugg-IT): <strong className="text-amber-300 font-mono">{entraIngestResult.unmatchedProposalsCount}</strong>
                  </span>
                </div>
                {(entraIngestResult.matched || []).map((m: any) => (
                  <div key={m.appId} className="text-[11px] text-slate-300 font-mono">
                    ✓ {m.displayName} → <strong>{m.matchedObjectName}</strong> ({m.matchMethod}) → SAAS-IAM-001: {m.saasIam001Evidence?.varde} [{m.saasIam001Evidence?.kallklass}]
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Compliance Table */}
          <div className="rounded-2xl bg-slate-900/90 border border-slate-800 overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-800 text-xs font-extrabold text-white">
              Applikationer &amp; Servicar — Entra AppId, Åtkomstägare &amp; Härledd SAAS-IAM-001
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-950/80 text-[10px] uppercase text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5">Objekt</th>
                    <th className="px-4 py-2.5">Entra App Registrations</th>
                    <th className="px-4 py-2.5">Åtkomstägare</th>
                    <th className="px-4 py-2.5">SSO-status</th>
                    <th className="px-4 py-2.5">SAAS-IAM-001 (Belägg)</th>
                    <th className="px-4 py-2.5">Cert/Hemlighet utgår</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {(entraOverview?.rows || []).map((r: any) => (
                    <tr key={r.objectId} className="hover:bg-slate-800/30">
                      <td className="px-4 py-2.5 font-bold text-white">
                        {r.objectName}{" "}
                        <span className="text-[10px] font-mono text-slate-400">({r.objectType})</span>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[10px] text-slate-300">
                        {r.entraAppIds.length > 0 ? r.entraAppIds.join(", ") : <span className="text-slate-500 italic">Ingen koppling</span>}
                      </td>
                      <td className="px-4 py-2.5 text-slate-300">
                        {r.accessOwnerTeamName || <span className="text-amber-400/80 text-[11px]">Ej utpekat</span>}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            r.ssoStatus === "VerifiedEntraSso"
                              ? "bg-emerald-950/80 text-emerald-300 border-emerald-500/60"
                              : r.ssoStatus === "RegisteredNoSso"
                              ? "bg-rose-950/80 text-rose-300 border-rose-500/60"
                              : "bg-amber-950/70 text-amber-300 border-amber-500/50"
                          }`}
                        >
                          {r.ssoStatus}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-[11px] text-slate-200">
                        <span className="font-bold">{r.saasIam001Evidence?.varde}</span>{" "}
                        <span className="text-[10px] text-purple-300 font-mono">
                          [{r.saasIam001Evidence?.kallklass} · {r.saasIam001Evidence?.ursprung}]
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px]">
                        {r.credentialExpiryDate ? (
                          <span className={r.credentialExpiringSoon ? "text-amber-300 font-extrabold" : "text-slate-300"}>
                            {r.credentialExpiryDate} {r.credentialExpiringSoon ? `⚠ (${r.daysToCredentialExpiry}d)` : ""}
                          </span>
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
        </div>
      )}
    </div>
  );
}
