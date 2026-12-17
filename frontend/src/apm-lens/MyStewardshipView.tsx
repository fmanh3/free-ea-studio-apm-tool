import { useState, useEffect, useMemo, useCallback, type FormEvent } from "react";
import { getApiUrl } from "./apiClient";
import {
  formatOrgTypeLabel,
  getCurrentUserName,
  type DiscoveryResponseResult,
  type EnrichedIntegrationFlow,
  type EntraIngestResult,
  type EntraOverviewData,
  type HorizonReport,
  type HorizonScanRequestBody,
  type IntegrationAnalysisData,
  type StewardshipLeverageItem,
  type StewardshipSummaryData
} from "./stewardship/stewardshipTypes";
import { StewardshipSealTab } from "./stewardship/StewardshipSealTab";
import { IntegrationsIntermediariesTab } from "./stewardship/IntegrationsIntermediariesTab";
import { HorizonAlertsTab } from "./stewardship/HorizonAlertsTab";
import { EntraComplianceTab } from "./stewardship/EntraComplianceTab";

export type {
  QualitySealStatus,
  NodeQualitySeal,
  TeamFreshnessCard,
  StewardshipSummaryData,
  EnrichedIntegrationFlow,
  IntegrationAnalysisData
} from "./stewardship/stewardshipTypes";

export function MyStewardshipView({ onGraphUpdated }: { onGraphUpdated?: () => void }) {
  const [activeSubTab, setActiveSubTab] = useState<"stewardship" | "integrations" | "horizon" | "entra">("stewardship");
  const [entraOverview, setEntraOverview] = useState<EntraOverviewData | null>(null);
  const [entraDumpText, setEntraDumpText] = useState<string>("");
  const [entraDryRun, setEntraDryRun] = useState<boolean>(true);
  const [runningEntraIngest, setRunningEntraIngest] = useState<boolean>(false);
  const [entraIngestResult, setEntraIngestResult] = useState<EntraIngestResult | null>(null);
  const [topLeverageItems, setTopLeverageItems] = useState<StewardshipLeverageItem[]>([]);
  const [horizonReport, setHorizonReport] = useState<HorizonReport | null>(null);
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
    } catch (err: unknown) {
      console.error("Fel vid laddning av kvalitetssigill:", err);
      setStewardshipError(err instanceof Error ? err.message : "Kunde inte ladda förvaltningsvyn.");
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
    } catch (err: unknown) {
      console.error("Fel vid laddning av integrationsanalys:", err);
      setIntegError(err instanceof Error ? err.message : "Kunde inte ladda integrationsanalysen.");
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
        const data: EntraOverviewData = await res.json();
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
        const result: EntraIngestResult = await res.json();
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
      const body: HorizonScanRequestBody = { applyGovernanceEffects: true };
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
          setTopLeverageItems(
            ((d.leverageActionList || []) as StewardshipLeverageItem[])
              .filter(x => x.unlockedQuestionsCount > 0)
              .slice(0, 3)
          );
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
    } catch (err: unknown) {
      console.error("Fel vid sigillbekräftelse:", err);
      setStewardshipError(err instanceof Error ? err.message : "Kunde inte bekräfta sigillet.");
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
    } catch (err: unknown) {
      console.error("Fel vid flaggning:", err);
      setStewardshipError(err instanceof Error ? err.message : "Kunde inte flagga objektet för kontroll.");
    } finally {
      setBusyNodeId(null);
    }
  };

  const handleRunDiscovery = async (e: FormEvent) => {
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
    } catch (err: unknown) {
      console.error("Fel vid nätverks-discovery:", err);
      setIntegError(err instanceof Error ? err.message : "Kunde inte testa nätverks-discovery.");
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

  const openHorizonAlertsCount = horizonReport?.alerts?.filter(a => a.status === "open").length ?? 0;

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
            {openHorizonAlertsCount > 0 && (
              <span className="ml-2 px-1.5 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/50 text-[10px] font-mono">
                {openHorizonAlertsCount}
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
            {entraOverview && (entraOverview.expiringCredentialsCount ?? 0) > 0 && (
              <span className="ml-2 px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/50 text-[10px] font-mono">
                {entraOverview.expiringCredentialsCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {activeSubTab === "stewardship" && (
        <StewardshipSealTab
          stewardship={stewardship}
          loadingStewardship={loadingStewardship}
          stewardshipError={stewardshipError}
          topLeverageItems={topLeverageItems}
          teamId={teamId}
          onTeamIdChange={setTeamId}
          busyNodeId={busyNodeId}
          flaggingNodeId={flaggingNodeId}
          onFlaggingNodeIdChange={setFlaggingNodeId}
          flagReasonText={flagReasonText}
          onFlagReasonTextChange={setFlagReasonText}
          onConfirmSeal={handleConfirmSeal}
          onFlagNode={handleFlagNode}
        />
      )}

      {activeSubTab === "integrations" && (
        <IntegrationsIntermediariesTab
          integData={integData}
          loadingInteg={loadingInteg}
          integError={integError}
          externalGroups={externalGroups}
          discSource={discSource}
          onDiscSourceChange={setDiscSource}
          discTarget={discTarget}
          onDiscTargetChange={setDiscTarget}
          discProtocol={discProtocol}
          onDiscProtocolChange={setDiscProtocol}
          discPattern={discPattern}
          onDiscPatternChange={setDiscPattern}
          discImplementedIn={discImplementedIn}
          onDiscImplementedInChange={setDiscImplementedIn}
          discViaNames={discViaNames}
          onDiscViaNamesChange={setDiscViaNames}
          discIsPrivate1To1={discIsPrivate1To1}
          onDiscIsPrivate1To1Change={setDiscIsPrivate1To1}
          discovering={discovering}
          discoveryResult={discoveryResult}
          onRunDiscovery={handleRunDiscovery}
        />
      )}

      {activeSubTab === "horizon" && (
        <HorizonAlertsTab
          horizonReport={horizonReport}
          scanningHorizon={scanningHorizon}
          customSigTitle={customSigTitle}
          onCustomSigTitleChange={setCustomSigTitle}
          customSigKeyword={customSigKeyword}
          onCustomSigKeywordChange={setCustomSigKeyword}
          customSigCategory={customSigCategory}
          onCustomSigCategoryChange={setCustomSigCategory}
          customSigSeverity={customSigSeverity}
          onCustomSigSeverityChange={setCustomSigSeverity}
          onRunHorizonScan={handleRunHorizonScan}
          onAcknowledgeAlert={handleAcknowledgeAlert}
        />
      )}

      {activeSubTab === "entra" && (
        <EntraComplianceTab
          entraOverview={entraOverview}
          entraDumpText={entraDumpText}
          onEntraDumpTextChange={setEntraDumpText}
          entraDryRun={entraDryRun}
          onEntraDryRunChange={setEntraDryRun}
          runningEntraIngest={runningEntraIngest}
          entraIngestResult={entraIngestResult}
          onRunEntraIngest={handleRunEntraIngest}
        />
      )}
    </div>
  );
}
