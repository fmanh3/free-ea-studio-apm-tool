import { useState, useEffect, useMemo, useCallback } from "react";

const getApiUrl = (path: string) => {
  const isDev = window.location.hostname === "localhost" && window.location.port !== "8080";
  return `${isDev ? "http://localhost:8080" : ""}${path}`;
};

export type TechnicalLifecycleRiskLevel =
  | "Utgången (EOL)"
  | "Inom 6 mån"
  | "Inom 12 mån"
  | "Inom 24 mån"
  | "Okänd version"
  | "Aktivt stöd"
  | "Ej spårad";

export interface ComponentVersionRecord {
  id: string;
  componentId: string;
  componentName: string;
  eolProductSlug: string;
  versionCycle: string;
  fullVersion: string;
  releaseDate?: string;
  eolDate?: string;
  extendedSupportDate?: string;
  lts?: boolean;
  source: "endoflife.date" | "manual";
  lastSyncedAt: string;
}

export interface AppComponentVersionBinding {
  id: string;
  appId: string;
  componentId: string;
  versionId?: string;
  notes?: string;
}

export interface AppLifecycleComponentDetail {
  componentId: string;
  componentName: string;
  versionId?: string;
  versionLabel: string;
  eolDate?: string;
  daysToEol?: number;
  riskLevel: TechnicalLifecycleRiskLevel;
}

export interface AppLifecycleEvaluation {
  appId: string;
  appName: string;
  timeAction: string;
  criticality: string;
  riskLevel: TechnicalLifecycleRiskLevel;
  riskRank: number;
  governingComponent?: string;
  governingVersion?: string;
  governingEolDate?: string;
  timeMismatchWarning: boolean;
  details: AppLifecycleComponentDetail[];
}

export interface ExpiringVersionEntry {
  versionId: string;
  componentName: string;
  fullVersion: string;
  eolDate: string;
  affectedApps: Array<{ id: string; name: string; action: string }>;
}

export interface LifecycleQuarterBucket {
  key: string;
  startDate: string;
  endDate: string;
  expiringVersions: ExpiringVersionEntry[];
}

export interface UnknownVersionGap {
  appId: string;
  appName: string;
  componentId: string;
  componentName: string;
}

export interface LifecycleHorizonReport {
  generatedAt: string;
  appEvaluations: AppLifecycleEvaluation[];
  alreadyExpired: ExpiringVersionEntry[];
  quarters: LifecycleQuarterBucket[];
  unknownVersionGaps: UnknownVersionGap[];
  timeToReview: AppLifecycleEvaluation[];
  versions: ComponentVersionRecord[];
  bindings: AppComponentVersionBinding[];
}

interface SyncStatusFeedback {
  updatedCount: number;
  mode: "live_api" | "offline_catalog";
  syncedSlugs: string[];
}

function getTimeBadgeClasses(action: string): string {
  if (action === "Invest") return "bg-emerald-950/90 text-emerald-300 border-emerald-500/60";
  if (action === "Tolerate") return "bg-sky-950/90 text-sky-300 border-sky-500/60";
  if (action === "Migrate") return "bg-purple-950/90 text-purple-300 border-purple-500/60";
  if (action === "Eliminate") return "bg-rose-950/90 text-rose-300 border-rose-500/60";
  return "bg-slate-900 text-slate-300 border-slate-700";
}

function getRiskBadgeClasses(risk: TechnicalLifecycleRiskLevel): string {
  if (risk === "Utgången (EOL)") return "bg-rose-950/90 text-rose-300 border-rose-500/70";
  if (risk === "Inom 6 mån") return "bg-amber-950/90 text-amber-300 border-amber-500/70";
  if (risk === "Okänd version") return "bg-amber-950/70 text-amber-200 border-amber-500/50 border-dashed";
  if (risk === "Inom 12 mån") return "bg-sky-950/80 text-sky-300 border-sky-500/60";
  if (risk === "Inom 24 mån") return "bg-purple-950/70 text-purple-300 border-purple-500/50";
  if (risk === "Aktivt stöd") return "bg-emerald-950/80 text-emerald-300 border-emerald-500/60";
  return "bg-slate-900 text-slate-400 border-slate-700";
}

function classifyVersionEolLabel(eolDate?: string): TechnicalLifecycleRiskLevel {
  if (!eolDate) return "Okänd version";
  const parsed = new Date(eolDate);
  if (Number.isNaN(parsed.getTime())) return "Okänd version";
  const diffDays = Math.round((parsed.getTime() - Date.now()) / (1000 * 3600 * 24));
  if (diffDays < 0) return "Utgången (EOL)";
  if (diffDays <= 183) return "Inom 6 mån";
  if (diffDays <= 365) return "Inom 12 mån";
  if (diffDays <= 730) return "Inom 24 mån";
  return "Aktivt stöd";
}

export function LifecycleHorizonView({ onDataMutated }: { onDataMutated?: () => void }) {
  const [report, setReport] = useState<LifecycleHorizonReport | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [syncing, setSyncing] = useState<boolean>(false);
  const [syncFeedback, setSyncFeedback] = useState<SyncStatusFeedback | null>(null);
  const [bindingBusyKey, setBindingBusyKey] = useState<string | null>(null);

  // Formulärstate för manuell Komponentversion
  const [selectedCompId, setSelectedCompId] = useState<string>("comp-0");
  const [customCompName, setCustomCompName] = useState<string>("PostgreSQL Aurora Kluster");
  const [eolProductSlug, setEolProductSlug] = useState<string>("postgresql");
  const [versionCycle, setVersionCycle] = useState<string>("");
  const [fullVersion, setFullVersion] = useState<string>("");
  const [releaseDate, setReleaseDate] = useState<string>("");
  const [eolDate, setEolDate] = useState<string>("");
  const [lts, setLts] = useState<boolean>(false);
  const [savingVersion, setSavingVersion] = useState<boolean>(false);
  const [versionSavedMsg, setVersionSavedMsg] = useState<string | null>(null);

  // Manifest- & Molnskanner (#120)
  const [showScanner, setShowScanner] = useState<boolean>(false);
  const [presets, setPresets] = useState<Record<string, any>>({});
  const [selectedPresetKey, setSelectedPresetKey] = useState<string>("node_docker_legacy");
  const [scanTargetId, setScanTargetId] = useState<string>("app-0");
  const [scanFileName, setScanFileName] = useState<string>("package.json");
  const [scanContent, setScanContent] = useState<string>("");
  const [scanDryRun, setScanDryRun] = useState<boolean>(true);
  const [scanningManifest, setScanningManifest] = useState<boolean>(false);
  const [scanResult, setScanResult] = useState<any | null>(null);

  const loadHorizon = useCallback(async () => {
    setError(null);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const res = await fetch(getApiUrl("/api/lifecycle/horizon"), {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Kunde inte hämta livscykelhorisont (HTTP ${res.status})`);
      }
      const data: LifecycleHorizonReport = await res.json();
      setReport(data);
    } catch (err: any) {
      console.error("Fel vid laddning av livscykelhorisont:", err);
      setError(err?.message || "Kunde inte ladda livscykelhorisonten.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHorizon();
    (async () => {
      try {
        const token = localStorage.getItem("labb_token") || "";
        const res = await fetch(getApiUrl("/api/ingest/version-presets"), {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.ok) {
          const data = await res.json();
          const p = data.presets || {};
          setPresets(p);
          const first = p.node_docker_legacy;
          if (first) {
            setScanTargetId(first.targetObjectId);
            setScanFileName(first.artifacts?.[0]?.fileName || "package.json");
            setScanContent(first.artifacts?.[0]?.content || "");
          }
        }
      } catch {
        // Ignorera om presets inte laddats ännu
      }
    })();
  }, [loadHorizon]);

  const handleSelectScanPreset = (key: string) => {
    setSelectedPresetKey(key);
    const p = presets[key];
    if (p) {
      setScanTargetId(p.targetObjectId);
      setScanFileName(p.artifacts?.[0]?.fileName || "package.json");
      setScanContent(p.artifacts?.[0]?.content || "");
      setScanResult(null);
    }
  };

  const handleRunManifestScan = async () => {
    setScanningManifest(true);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const preset = presets[selectedPresetKey];
      const payload = {
        targetObjectId: scanTargetId,
        dryRun: scanDryRun,
        artifacts: [{ fileName: scanFileName, content: scanContent, sourceRef: `repo://${scanTargetId}/${scanFileName}` }],
        cloudRuntime: preset?.cloudRuntime
      };
      const res = await fetch(getApiUrl("/api/ingest/version-scan"), {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        const out = await res.json();
        setScanResult(out);
        if (!scanDryRun) {
          await loadHorizon();
          onDataMutated?.();
        }
      }
    } catch (err) {
      console.error("Versionsskanning misslyckades:", err);
    } finally {
      setScanningManifest(false);
    }
  };

  // Härled kända komponenter från versioner, gap och utvärderingar
  const knownComponents = useMemo(() => {
    const map = new Map<string, { id: string; name: string; slug: string }>();
    if (!report) return [];
    for (const v of report.versions) {
      if (!map.has(v.componentId)) {
        map.set(v.componentId, {
          id: v.componentId,
          name: v.componentName,
          slug: v.eolProductSlug || "manual"
        });
      }
    }
    for (const ev of report.appEvaluations) {
      for (const det of ev.details) {
        if (!map.has(det.componentId)) {
          map.set(det.componentId, {
            id: det.componentId,
            name: det.componentName,
            slug: "manual"
          });
        }
      }
    }
    for (const g of report.unknownVersionGaps) {
      if (!map.has(g.componentId)) {
        map.set(g.componentId, {
          id: g.componentId,
          name: g.componentName,
          slug: "manual"
        });
      }
    }
    return Array.from(map.values());
  }, [report]);

  useEffect(() => {
    if (knownComponents.length > 0 && !knownComponents.some(c => c.id === selectedCompId)) {
      const first = knownComponents[0];
      setSelectedCompId(first.id);
      setCustomCompName(first.name);
      setEolProductSlug(first.slug);
    }
  }, [knownComponents, selectedCompId]);

  const handleSyncEndOfLife = async () => {
    setSyncing(true);
    setError(null);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const res = await fetch(getApiUrl("/api/lifecycle/sync"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({})
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Synkronisering misslyckades (HTTP ${res.status})`);
      }
      const data = await res.json();
      setSyncFeedback({
        updatedCount: data.updatedCount ?? 0,
        mode: data.mode === "live_api" ? "live_api" : "offline_catalog",
        syncedSlugs: Array.isArray(data.syncedSlugs) ? data.syncedSlugs : []
      });
      await loadHorizon();
      onDataMutated?.();
    } catch (err: any) {
      console.error("Fel vid endoflife.date-synk:", err);
      setError(err?.message || "Kunde inte synka mot endoflife.date.");
    } finally {
      setSyncing(false);
    }
  };

  const handleBindVersion = async (appId: string, componentId: string, versionId: string) => {
    if (!versionId) return;
    const key = `${appId}::${componentId}`;
    setBindingBusyKey(key);
    setError(null);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const res = await fetch(getApiUrl("/api/lifecycle/bindings"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ appId, componentId, versionId })
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Kunde inte binda komponentversion (HTTP ${res.status})`);
      }
      await loadHorizon();
      onDataMutated?.();
    } catch (err: any) {
      console.error("Fel vid versionsbindning:", err);
      setError(err?.message || "Kunde inte spara versionsbindning.");
    } finally {
      setBindingBusyKey(null);
    }
  };

  const handleComponentSelectChange = (compId: string) => {
    setSelectedCompId(compId);
    const found = knownComponents.find(c => c.id === compId);
    if (found) {
      setCustomCompName(found.name);
      setEolProductSlug(found.slug);
    }
  };

  const handleCreateManualVersion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCompId.trim() || !versionCycle.trim()) return;

    setSavingVersion(true);
    setVersionSavedMsg(null);
    setError(null);

    try {
      const token = localStorage.getItem("labb_token") || "";
      const payload = {
        componentId: selectedCompId.trim(),
        componentName: customCompName.trim() || selectedCompId.trim(),
        eolProductSlug: eolProductSlug.trim() || "manual",
        versionCycle: versionCycle.trim(),
        fullVersion: fullVersion.trim() || versionCycle.trim(),
        releaseDate: releaseDate || undefined,
        eolDate: eolDate || undefined,
        lts,
        source: "manual" as const
      };

      const res = await fetch(getApiUrl("/api/lifecycle/versions"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Kunde inte spara komponentversion (HTTP ${res.status})`);
      }

      setVersionCycle("");
      setFullVersion("");
      setReleaseDate("");
      setEolDate("");
      setLts(false);
      setVersionSavedMsg(`Sparade version ${payload.fullVersion} för ${payload.componentName}.`);
      await loadHorizon();
      onDataMutated?.();
    } catch (err: any) {
      console.error("Fel vid skapande av manuell version:", err);
      setError(err?.message || "Kunde inte spara manuell komponentversion.");
    } finally {
      setSavingVersion(false);
    }
  };

  return (
    <div className="space-y-6 animate-fadeIn font-sans">
      {/* Sidhuvud & Synkknapp */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-purple-400 font-mono">
            Technical Lifecycle & 24-Month Horizon (Issue #92)
          </span>
          <h2 className="text-xl font-extrabold text-white flex items-center gap-2 mt-0.5">
            <span>⏳</span>
            <span>Teknisk Livscykelhorisont & Styrande Komponentversioner</span>
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Spårar exakta komponentversioner mot endoflife.date, flaggar TIME-avvikelser och kartlägger utgående stöd 8 kvartal framåt.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setShowScanner(v => !v)}
            className="px-4 py-2 rounded-xl bg-sky-950/90 hover:bg-sky-900 border border-sky-500/70 text-sky-200 text-xs font-extrabold transition-colors shadow-md cursor-pointer"
          >
            {showScanner ? "✕ Stäng Manifestskanner" : "📦 Skanna Manifest / Molnruntime (#120)"}
          </button>
          <button
            type="button"
            onClick={handleSyncEndOfLife}
            disabled={syncing}
            className="px-4 py-2 rounded-xl bg-purple-950/90 hover:bg-purple-900 disabled:opacity-60 border border-purple-500/70 text-purple-200 text-xs font-extrabold transition-colors shadow-md cursor-pointer"
          >
            {syncing ? "⟳ Synkroniserar..." : "🔄 Synka mot endoflife.date"}
          </button>
        </div>
      </div>

      {showScanner && (
        <div className="p-5 rounded-2xl bg-slate-900/95 border border-sky-500/50 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-extrabold text-white">
                Deterministisk Manifest- &amp; Molnruntimeskanner (scan_repo_versions)
              </h3>
              <p className="text-xs text-slate-400">
                Läser ut faktiska versioner ur package.json, .csproj, pom.xml, pyproject.toml, Dockerfile och molnresurser, kopplar mot endoflife.date och bryter sigill vid EOL.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={scanDryRun}
                  onChange={e => setScanDryRun(e.target.checked)}
                  className="accent-sky-500 rounded"
                />
                <span>Torrkörning (Dry-run)</span>
              </label>
              <button
                type="button"
                disabled={scanningManifest || !scanContent.trim()}
                onClick={handleRunManifestScan}
                className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-extrabold cursor-pointer"
              >
                {scanningManifest ? "Skannar..." : scanDryRun ? "🔍 Förhandsgranska Skanning" : "⚡ Skanna & Uppdatera Versioner"}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">Exempel-preset</label>
              <select
                value={selectedPresetKey}
                onChange={e => handleSelectScanPreset(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
              >
                {Object.entries(presets).map(([k, val]: [string, any]) => (
                  <option key={k} value={k}>
                    {val.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">Målapplikation</label>
              <select
                value={scanTargetId}
                onChange={e => setScanTargetId(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
              >
                {(report?.appEvaluations || []).map(ev => (
                  <option key={ev.appId} value={ev.appId}>
                    {ev.appName} ({ev.appId})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">Manifest-filnamn</label>
              <input
                type="text"
                value={scanFileName}
                onChange={e => setScanFileName(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono"
              />
            </div>
          </div>

          <textarea
            rows={6}
            value={scanContent}
            onChange={e => setScanContent(e.target.value)}
            className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-[11px] font-mono text-slate-200 outline-none focus:border-sky-500"
          />

          {scanResult && (
            <div className="p-3.5 rounded-xl bg-slate-950 border border-sky-500/40 text-xs space-y-2">
              <div className="flex flex-wrap items-center gap-3">
                <span className="px-2 py-0.5 rounded bg-sky-950 text-sky-200 border border-sky-500/50 font-mono text-[10px] font-bold">
                  {scanResult.dryRun ? "TORRKÖRNING" : "SPARAD I BESTÅNDET"}
                </span>
                <span className="text-slate-200">
                  Identifierade teknologier: <strong className="text-white font-mono">{scanResult.extractedCount}</strong> •
                  Bundna komponentversioner: <strong className="text-emerald-300 font-mono">{scanResult.boundVersionsCount}</strong> •
                  Nya relationsförslag: <strong className="text-amber-300 font-mono">{scanResult.proposalsCreatedCount}</strong>
                </span>
                {scanResult.sealBroken && (
                  <span className="px-2 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-500/60 font-bold text-[10px]">
                    ⚠ {scanResult.sealBreakReason}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {(scanResult.extracted || []).map((ex: any, i: number) => (
                  <div key={i} className="p-2 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-between gap-2">
                    <div>
                      <span className="font-bold text-white">{ex.displayName}</span>{" "}
                      <span className="font-mono text-sky-300">{ex.fullVersion}</span>
                      <div className="text-[10px] text-slate-400 font-mono">
                        Källa: {ex.sourceFile} {ex.eolDate ? `• EOL: ${ex.eolDate}` : ""}
                      </div>
                    </div>
                    <span className={`px-2 py-0.5 rounded border text-[10px] font-bold ${getRiskBadgeClasses(ex.riskLevel)}`}>
                      {ex.riskLevel}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Synkfeedback-banner */}
      {syncFeedback && (
        <div className="p-3.5 rounded-2xl bg-slate-950/90 border border-purple-500/50 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-slate-200">
            <span className="text-emerald-400 font-extrabold">✓ Synkronisering klar:</span>
            <span>
              Uppdaterade <strong className="text-white font-mono">{syncFeedback.updatedCount}</strong>{" "}
              komponentversioner ({syncFeedback.syncedSlugs.join(", ") || "inga slugs"}).
            </span>
          </div>
          <span
            className={`px-2.5 py-1 rounded-full border text-[10px] font-extrabold font-mono uppercase tracking-wider ${
              syncFeedback.mode === "live_api"
                ? "bg-emerald-950 text-emerald-300 border-emerald-500/60"
                : "bg-sky-950 text-sky-300 border-sky-500/60"
            }`}
          >
            Läge: {syncFeedback.mode}
          </span>
        </div>
      )}

      {/* Felmeddelande */}
      {error && (
        <div className="p-4 rounded-2xl bg-rose-950/50 border border-rose-500/60 text-rose-200 text-xs">
          <strong>Fel:</strong> {error}
        </div>
      )}

      {loading && !report ? (
        <div className="p-12 text-center text-slate-400 text-xs bg-slate-900/60 border border-slate-800 rounded-2xl">
          Läser in 24-månaders livscykelhorisont...
        </div>
      ) : report ? (
        <>
          {/* KPI-sammanfattning */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="p-4 bg-slate-900/80 border border-rose-500/30 rounded-2xl">
              <span className="text-[10px] uppercase font-bold text-rose-400 block mb-1">
                TIME att se över
              </span>
              <div className="text-2xl font-black text-rose-300 font-mono">
                {report.timeToReview.length} st
              </div>
              <span className="text-[10px] text-slate-400">
                Invest/Tolerate med utgången eller &lt;6 mån EOL
              </span>
            </div>

            <div className="p-4 bg-slate-900/80 border border-amber-500/30 rounded-2xl">
              <span className="text-[10px] uppercase font-bold text-amber-400 block mb-1">
                Okänd version (Luckor)
              </span>
              <div className="text-2xl font-black text-amber-300 font-mono">
                {report.unknownVersionGaps.length} st
              </div>
              <span className="text-[10px] text-slate-400">
                Spårade komponenter utan verifierad version
              </span>
            </div>

            <div className="p-4 bg-slate-900/80 border border-slate-800 rounded-2xl">
              <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">
                Redan utgångna (EOL)
              </span>
              <div className="text-2xl font-black text-rose-400 font-mono">
                {report.alreadyExpired.length} ver.
              </div>
              <span className="text-[10px] text-slate-500">
                Versioner vars EOL-datum redan passerats
              </span>
            </div>

            <div className="p-4 bg-slate-900/80 border border-slate-800 rounded-2xl">
              <span className="text-[10px] uppercase font-bold text-purple-400 block mb-1">
                Registrerade versioner
              </span>
              <div className="text-2xl font-black text-purple-300 font-mono">
                {report.versions.length} st
              </div>
              <span className="text-[10px] text-slate-500">
                I livscykelkatalogen (endoflife.date & manuella)
              </span>
            </div>
          </div>

          {/* Sektion A: "TIME att se över" + "Okänd version (Luckor)" */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* A1: TIME att se över */}
            <div className="bg-slate-900/90 border border-rose-500/40 rounded-2xl overflow-hidden shadow-xl">
              <div className="p-4 border-b border-slate-800 bg-rose-950/35 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                    <span>🚨</span>
                    <span>TIME att se över ({report.timeToReview.length})</span>
                  </h3>
                  <p className="text-[11px] text-rose-200/80 mt-0.5">
                    Applikationer med TIME = Invest eller Tolerate där styrande komponent är utgången eller når EOL inom 6 månader.
                  </p>
                </div>
              </div>

              <div className="p-4 space-y-3">
                {report.timeToReview.length === 0 ? (
                  <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 text-xs text-emerald-400">
                    ✓ Inga applikationer med Invest/Tolerate ligger på akut utgående komponentversioner.
                  </div>
                ) : (
                  report.timeToReview.map(ev => (
                    <div
                      key={ev.appId}
                      className="p-3.5 rounded-xl bg-slate-950/80 border border-rose-500/40 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-extrabold text-white text-xs">{ev.appName}</div>
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`px-2 py-0.5 rounded-full border text-[10px] font-extrabold font-mono ${getTimeBadgeClasses(
                              ev.timeAction
                            )}`}
                          >
                            TIME: {ev.timeAction}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full border text-[10px] font-extrabold font-mono ${getRiskBadgeClasses(
                              ev.riskLevel
                            )}`}
                          >
                            {ev.riskLevel}
                          </span>
                        </div>
                      </div>
                      <div className="text-[11px] text-slate-300">
                        Styrande komponent:{" "}
                        <strong className="text-rose-300">{ev.governingComponent || "-"}</strong>{" "}
                        <span className="font-mono text-slate-400">
                          ({ev.governingVersion || "?"}
                          {ev.governingEolDate ? `, EOL ${ev.governingEolDate}` : ""})
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400">
                        Kritikalitet: <strong className="text-slate-200">{ev.criticality}</strong> —
                        Uppgradera komponentversionen eller ompröva TIME-beslutet till Migrate/Eliminate.
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* A2: Okänd version (Luckor) med direktbindning */}
            <div className="bg-slate-900/90 border border-amber-500/40 rounded-2xl overflow-hidden shadow-xl">
              <div className="p-4 border-b border-slate-800 bg-amber-950/30 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                    <span>🔍</span>
                    <span>Okänd version (Luckor) ({report.unknownVersionGaps.length})</span>
                  </h3>
                  <p className="text-[11px] text-amber-200/80 mt-0.5">
                    Välj faktisk Komponentversion direkt i dropdownen för att stänga kunskapsluckan i grafen.
                  </p>
                </div>
              </div>

              <div className="p-4 space-y-3">
                {report.unknownVersionGaps.length === 0 ? (
                  <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 text-xs text-emerald-400">
                    ✓ Alla livscykelspårade komponentkopplingar har en fastställd version!
                  </div>
                ) : (
                  report.unknownVersionGaps.map(gap => {
                    const key = `${gap.appId}::${gap.componentId}`;
                    const matchingVersions = report.versions.filter(
                      v => v.componentId === gap.componentId
                    );
                    const dropdownVersions =
                      matchingVersions.length > 0 ? matchingVersions : report.versions;
                    const isBusy = bindingBusyKey === key;

                    return (
                      <div
                        key={key}
                        className="p-3.5 rounded-xl bg-slate-950/80 border border-amber-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div>
                          <div className="text-xs font-extrabold text-white">{gap.appName}</div>
                          <div className="text-[11px] text-amber-300 mt-0.5">
                            Komponent: <strong>{gap.componentName}</strong>{" "}
                            <span className="text-slate-500 font-mono">({gap.componentId})</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <select
                            aria-label={`Välj version för ${gap.appName} på ${gap.componentName}`}
                            defaultValue=""
                            disabled={isBusy}
                            onChange={e =>
                              handleBindVersion(gap.appId, gap.componentId, e.target.value)
                            }
                            className="bg-slate-900 border border-amber-500/60 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-purple-400 font-medium min-w-[210px]"
                          >
                            <option value="" disabled>
                              {isBusy ? "Sparar bindning..." : "Välj Komponentversion..."}
                            </option>
                            {dropdownVersions.map(v => (
                              <option key={v.id} value={v.id}>
                                {v.componentName} — {v.fullVersion}
                                {v.eolDate ? ` (EOL ${v.eolDate})` : ""}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* Sektion B: 24-månaders Kvartalshorisont (Redan utgångna + Q1..Q8) */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
            <div className="p-4 border-b border-slate-800 bg-slate-950/60 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                  <span>🗓️</span>
                  <span>24-månaders Kvartalshorisont (Redan utgångna + Q1–Q8)</span>
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Visar vilka komponentversioner som löper ut per kvartal samt påverkade applikationer och deras TIME-status.
                </p>
              </div>
              <span className="text-[10px] text-slate-500 font-mono">
                Beräknad: {report.generatedAt.slice(0, 10)}
              </span>
            </div>

            <div className="p-4 space-y-4">
              {/* Redan utgångna (alreadyExpired) */}
              <div className="p-4 rounded-xl bg-rose-950/25 border border-rose-500/50">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-rose-300 font-mono">
                    ⛔ Redan utgångna före innevarande kvartal ({report.alreadyExpired.length})
                  </span>
                </div>

                {report.alreadyExpired.length === 0 ? (
                  <p className="text-xs text-emerald-400">
                    Inga registrerade versioner har passerat EOL före kvartalshorisontens start.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {report.alreadyExpired.map(item => (
                      <div
                        key={item.versionId}
                        className="p-3 rounded-xl bg-slate-950/90 border border-rose-500/40 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-xs font-extrabold text-white">
                              {item.componentName}
                            </div>
                            <div className="text-[11px] font-mono text-rose-300">
                              v{item.fullVersion} • EOL {item.eolDate}
                            </div>
                          </div>
                          <span className="px-2 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-600/60 text-[9px] font-extrabold font-mono">
                            UTGÅNGEN
                          </span>
                        </div>

                        <div className="pt-1 border-t border-slate-800/80">
                          <div className="text-[10px] text-slate-400 mb-1">
                            Påverkade applikationer ({item.affectedApps.length}):
                          </div>
                          {item.affectedApps.length === 0 ? (
                            <span className="text-[10px] text-slate-500 italic">
                              Inga bundna applikationer
                            </span>
                          ) : (
                            <div className="flex flex-wrap gap-1.5">
                              {item.affectedApps.map(app => (
                                <span
                                  key={app.id}
                                  className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${getTimeBadgeClasses(
                                    app.action
                                  )}`}
                                >
                                  {app.name} ({app.action})
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 8 Kvartal (Q1..Q8) */}
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
                {report.quarters.map((q, idx) => {
                  const hasExpiring = q.expiringVersions.length > 0;
                  const isNearTerm = idx < 2 && hasExpiring;
                  return (
                    <div
                      key={q.key}
                      className={`p-3.5 rounded-xl border flex flex-col justify-between ${
                        isNearTerm
                          ? "bg-amber-950/20 border-amber-500/50"
                          : hasExpiring
                          ? "bg-slate-950/90 border-purple-500/50"
                          : "bg-slate-950/60 border-slate-800"
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 border-b border-slate-800/80 pb-2 mb-2.5">
                          <div>
                            <span className="text-[10px] font-mono font-extrabold text-purple-400 mr-1.5">
                              Horisont Q{idx + 1}
                            </span>
                            <span className="text-xs font-extrabold text-white">{q.key}</span>
                          </div>
                          <span className="text-[9px] text-slate-500 font-mono">
                            {q.startDate.slice(5)} → {q.endDate.slice(5)}
                          </span>
                        </div>

                        {q.expiringVersions.length === 0 ? (
                          <div className="py-4 text-center text-[11px] text-slate-500">
                            Inga utgående versioner
                          </div>
                        ) : (
                          <div className="space-y-2.5">
                            {q.expiringVersions.map(ver => (
                              <div
                                key={ver.versionId}
                                className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 space-y-1.5"
                              >
                                <div className="flex items-center justify-between gap-1">
                                  <span className="text-xs font-bold text-white">
                                    {ver.componentName}
                                  </span>
                                  <span className="text-[10px] font-mono text-amber-300 font-bold">
                                    {ver.eolDate}
                                  </span>
                                </div>
                                <div className="text-[10px] font-mono text-purple-300">
                                  Version: {ver.fullVersion}
                                </div>
                                {ver.affectedApps.length > 0 ? (
                                  <div className="flex flex-wrap gap-1 pt-1">
                                    {ver.affectedApps.map(app => (
                                      <span
                                        key={app.id}
                                        className={`px-1.5 py-0.5 rounded border text-[9px] font-bold ${getTimeBadgeClasses(
                                          app.action
                                        )}`}
                                      >
                                        {app.name} • {app.action}
                                      </span>
                                    ))}
                                  </div>
                                ) : (
                                  <div className="text-[10px] text-slate-500 italic">
                                    0 bundna appar
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Sektion C: Tabell över Komponentversion-poster + formulär för manuell version */}
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
            {/* Tabell över registrerade Komponentversion-poster */}
            <div className="xl:col-span-2 bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
              <div className="p-4 border-b border-slate-800 bg-slate-950/60 flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                  <span>📦</span>
                  <span>Registrerade Komponentversioner ({report.versions.length})</span>
                </h3>
                <span className="text-[10px] text-slate-500 font-mono">
                  endoflife.date + manuella poster
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 bg-slate-950/40 text-slate-400 text-[10px] uppercase tracking-wider">
                      <th className="p-3 font-bold">Komponent</th>
                      <th className="p-3 font-bold">Cykel / Version</th>
                      <th className="p-3 font-bold">EOL-datum</th>
                      <th className="p-3 font-bold">Riskstatus</th>
                      <th className="p-3 font-bold">Källa</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {report.versions.map(ver => {
                      const risk = classifyVersionEolLabel(ver.eolDate);
                      return (
                        <tr key={ver.id} className="hover:bg-slate-800/30 transition-colors">
                          <td className="p-3">
                            <div className="font-bold text-white">{ver.componentName}</div>
                            <div className="text-[10px] text-slate-500 font-mono">
                              {ver.eolProductSlug} ({ver.componentId})
                            </div>
                          </td>
                          <td className="p-3 font-mono text-slate-200">
                            <span>{ver.fullVersion}</span>
                            <span className="text-slate-500 text-[10px] ml-1">
                              (cykel {ver.versionCycle})
                            </span>
                            {ver.lts && (
                              <span className="ml-1.5 px-1.5 py-0.5 rounded bg-purple-950 text-purple-300 border border-purple-500/50 text-[9px] font-bold">
                                LTS
                              </span>
                            )}
                          </td>
                          <td className="p-3 font-mono text-slate-300">
                            {ver.eolDate || <span className="text-slate-500">Ej angivet</span>}
                          </td>
                          <td className="p-3">
                            <span
                              className={`px-2 py-0.5 rounded-full border text-[10px] font-extrabold font-mono ${getRiskBadgeClasses(
                                risk
                              )}`}
                            >
                              {risk}
                            </span>
                          </td>
                          <td className="p-3">
                            <span
                              className={`px-2 py-0.5 rounded border text-[10px] font-mono ${
                                ver.source === "endoflife.date"
                                  ? "bg-sky-950/70 text-sky-300 border-sky-700/60"
                                  : "bg-slate-950 text-slate-300 border-slate-700"
                              }`}
                            >
                              {ver.source}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Litet formulär för att lägga till manuell Komponentversion */}
            <div className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl h-fit">
              <div className="p-4 border-b border-slate-800 bg-slate-950/60">
                <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                  <span>➕</span>
                  <span>Lägg till manuell version</span>
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Registrera interna ramverk eller kommersiella versioner som saknas i endoflife.date.
                </p>
              </div>

              <form onSubmit={handleCreateManualVersion} className="p-4 space-y-3 text-xs">
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    Komponent
                  </label>
                  <select
                    value={selectedCompId}
                    onChange={e => handleComponentSelectChange(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white outline-none focus:border-purple-500"
                  >
                    {knownComponents.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.id})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">
                      Versionscykel *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="t.ex. 17 eller 3.9"
                      value={versionCycle}
                      onChange={e => setVersionCycle(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-purple-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">
                      Full version
                    </label>
                    <input
                      type="text"
                      placeholder="t.ex. 17.2.0"
                      value={fullVersion}
                      onChange={e => setFullVersion(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-purple-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">
                      Releasedatum
                    </label>
                    <input
                      type="date"
                      value={releaseDate}
                      onChange={e => setReleaseDate(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-purple-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">
                      EOL-datum
                    </label>
                    <input
                      type="date"
                      value={eolDate}
                      onChange={e => setEolDate(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-purple-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    Produkt-slug (endoflife.date / intern)
                  </label>
                  <input
                    type="text"
                    placeholder="t.ex. postgresql eller custom"
                    value={eolProductSlug}
                    onChange={e => setEolProductSlug(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-purple-500 font-mono"
                  />
                </div>

                <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none pt-1">
                  <input
                    type="checkbox"
                    checked={lts}
                    onChange={e => setLts(e.target.checked)}
                    className="accent-purple-500 rounded"
                  />
                  <span>Long-Term Support (LTS)</span>
                </label>

                {versionSavedMsg && (
                  <div className="p-2.5 rounded-lg bg-emerald-950/60 border border-emerald-500/50 text-emerald-300 text-[11px]">
                    ✓ {versionSavedMsg}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={savingVersion || !versionCycle.trim()}
                  className="w-full py-2 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white font-extrabold text-xs transition-colors cursor-pointer"
                >
                  {savingVersion ? "Sparar version..." : "Registrera Komponentversion"}
                </button>
              </form>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
