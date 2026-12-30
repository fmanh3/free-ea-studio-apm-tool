import { useState, useEffect, useMemo, useCallback } from "react";
import { getApiUrl } from "./apiClient";
import {
  type TechnicalLifecycleRiskLevel,
  type ComponentVersionRecord,
  type AppComponentVersionBinding,
  type AppLifecycleComponentDetail,
  type AppLifecycleEvaluation,
  type ExpiringVersionEntry,
  type LifecycleQuarterBucket,
  type LifecycleTargetObjectType,
  type UnknownVersionGap,
  type LifecycleHorizonReport,
  type SyncStatusFeedback,
  type KnownComponentOption,
  getRiskBadgeClasses,
  resolveLifecycleObject
} from "./lifecycle/lifecycleTypes";
import { LifecycleAlertsAndGapsSection } from "./lifecycle/LifecycleAlertsAndGapsSection";
import { LifecycleObjectEvaluationsSection } from "./lifecycle/LifecycleObjectEvaluationsSection";
import { LifecycleHorizonBucketsSection } from "./lifecycle/LifecycleHorizonBucketsSection";
import { ComponentVersionsRegistrySection } from "./lifecycle/ComponentVersionsRegistrySection";

export type {
  TechnicalLifecycleRiskLevel,
  ComponentVersionRecord,
  AppComponentVersionBinding,
  AppLifecycleComponentDetail,
  AppLifecycleEvaluation,
  ExpiringVersionEntry,
  LifecycleQuarterBucket,
  UnknownVersionGap,
  LifecycleHorizonReport
};

interface VersionPresetItem {
  label: string;
  targetObjectId: string;
  artifacts?: Array<{ fileName?: string; content?: string }>;
  cloudRuntime?: Record<string, unknown>;
}

interface ExtractedTechRecord {
  displayName: string;
  fullVersion: string;
  sourceFile: string;
  eolDate?: string;
  riskLevel: TechnicalLifecycleRiskLevel;
}

interface ManifestScanResult {
  dryRun: boolean;
  extractedCount: number;
  boundVersionsCount: number;
  proposalsCreatedCount: number;
  sealBroken?: boolean;
  sealBreakReason?: string;
  extracted?: ExtractedTechRecord[];
}

export function LifecycleHorizonView({ onDataMutated }: { onDataMutated?: () => void }) {
  const [report, setReport] = useState<LifecycleHorizonReport | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [syncing, setSyncing] = useState<boolean>(false);
  const [syncFeedback, setSyncFeedback] = useState<SyncStatusFeedback | null>(null);
  const [bindingBusyKey, setBindingBusyKey] = useState<string | null>(null);

  // Manifest- & Molnskanner (#120)
  const [showScanner, setShowScanner] = useState<boolean>(false);
  const [presets, setPresets] = useState<Record<string, VersionPresetItem>>({});
  const [selectedPresetKey, setSelectedPresetKey] = useState<string>("node_docker_legacy");
  const [scanTargetId, setScanTargetId] = useState<string>("app-0");
  const [scanFileName, setScanFileName] = useState<string>("package.json");
  const [scanContent, setScanContent] = useState<string>("");
  const [scanDryRun, setScanDryRun] = useState<boolean>(true);
  const [scanningManifest, setScanningManifest] = useState<boolean>(false);
  const [scanResult, setScanResult] = useState<ManifestScanResult | null>(null);

  const loadHorizon = useCallback(async () => {
    setError(null);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const res = await fetch(getApiUrl("/api/lifecycle/horizon"), {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || `Kunde inte hämta livscykelhorisont (HTTP ${res.status})`);
      }
      const data = (await res.json()) as LifecycleHorizonReport;
      setReport(data);
    } catch (err: unknown) {
      console.error("Fel vid laddning av livscykelhorisont:", err);
      setError(err instanceof Error ? err.message : "Kunde inte ladda livscykelhorisonten.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHorizon();
    (async () => {
      try {
        const token = localStorage.getItem("labb_token") || "";
        const res = await fetch(getApiUrl("/api/ingest/version-presets"), {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.ok) {
          const data = (await res.json()) as { presets?: Record<string, VersionPresetItem> };
          const p = data.presets || {};
          setPresets(p);
          const first = p.node_docker_legacy;
          if (first) {
            setScanTargetId(first.targetObjectId);
            setScanFileName(first.artifacts?.[0]?.fileName || "package.json");
            setScanContent(first.artifacts?.[0]?.content || "");
          }
        }
      } catch (err: unknown) {
        console.warn("[LifecycleHorizonView] Kunde inte hämta versionspresets:", err);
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
        artifacts: [
          {
            fileName: scanFileName,
            content: scanContent,
            sourceRef: `repo://${scanTargetId}/${scanFileName}`
          }
        ],
        cloudRuntime: preset?.cloudRuntime
      };
      const res = await fetch(getApiUrl("/api/ingest/version-scan"), {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        const out = (await res.json()) as ManifestScanResult;
        setScanResult(out);
        if (!scanDryRun) {
          await loadHorizon();
          onDataMutated?.();
        }
      }
    } catch (err: unknown) {
      console.error("Versionsskanning misslyckades:", err);
    } finally {
      setScanningManifest(false);
    }
  };

  // Härled kända komponenter från versioner, gap och utvärderingar
  const knownComponents = useMemo<KnownComponentOption[]>(() => {
    const map = new Map<string, KnownComponentOption>();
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
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || `Synkronisering misslyckades (HTTP ${res.status})`);
      }
      const data = (await res.json()) as {
        updatedCount?: number;
        mode?: string;
        syncedSlugs?: unknown;
      };
      setSyncFeedback({
        updatedCount: data.updatedCount ?? 0,
        mode: data.mode === "live_api" ? "live_api" : "offline_catalog",
        syncedSlugs: Array.isArray(data.syncedSlugs) ? data.syncedSlugs.map(String) : []
      });
      await loadHorizon();
      onDataMutated?.();
    } catch (err: unknown) {
      console.error("Fel vid endoflife.date-synk:", err);
      setError(err instanceof Error ? err.message : "Kunde inte synka mot endoflife.date.");
    } finally {
      setSyncing(false);
    }
  };

  const handleBindVersion = async (
    objectId: string,
    componentId: string,
    versionId: string,
    objectType: LifecycleTargetObjectType = "Applikation"
  ) => {
    if (!versionId) return;
    const key = `${objectId}::${componentId}`;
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
        body: JSON.stringify({
          objectId,
          appId: objectId,
          objectType,
          componentId,
          versionId
        })
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || `Kunde inte binda komponentversion (HTTP ${res.status})`);
      }
      await loadHorizon();
      onDataMutated?.();
    } catch (err: unknown) {
      console.error("Fel vid versionsbindning:", err);
      setError(err instanceof Error ? err.message : "Kunde inte spara versionsbindning.");
    } finally {
      setBindingBusyKey(null);
    }
  };

  const handleUnbindVersion = async (bindingId: string, objectId: string, componentId: string) => {
    const key = `${objectId}::${componentId}`;
    setBindingBusyKey(key);
    setError(null);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const res = await fetch(getApiUrl(`/api/lifecycle/bindings/${bindingId}`), {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || `Kunde inte nollställa versionsbindning (HTTP ${res.status})`);
      }
      await loadHorizon();
      onDataMutated?.();
    } catch (err: unknown) {
      console.error("Fel vid borttagning av versionsbindning:", err);
      setError(err instanceof Error ? err.message : "Kunde inte nollställa versionsbindning.");
    } finally {
      setBindingBusyKey(null);
    }
  };

  const handleVersionCreated = useCallback(async () => {
    await loadHorizon();
    onDataMutated?.();
  }, [loadHorizon, onDataMutated]);

  return (
    <div className="space-y-6 animate-fadeIn font-sans">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-purple-400 font-mono">
            Technical Lifecycle &amp; 24-Month Horizon (Issue #92 &amp; #347)
          </span>
          <h2 className="text-xl font-extrabold text-white flex items-center gap-2 mt-0.5">
            <span>⏳</span>
            <span>Teknisk Livscykelhorisont &amp; Styrande Komponentversioner</span>
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Spårar exakta komponentversioner för Applikation &amp; Service mot endoflife.date och flaggar Okänd versionsrisk.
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
            onClick={() => void handleSyncEndOfLife()}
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
                Läser ut faktiska versioner ur package.json, .csproj, pom.xml, pyproject.toml, Dockerfile och molnresurser.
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
                onClick={() => void handleRunManifestScan()}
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
                {Object.entries(presets).map(([k, val]) => (
                  <option key={k} value={k}>
                    {val.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">Målobjekt (App / Service)</label>
              <select
                value={scanTargetId}
                onChange={e => setScanTargetId(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
              >
                {(report?.appEvaluations || []).map(ev => {
                  const obj = resolveLifecycleObject(ev);
                  return (
                    <option key={obj.id} value={obj.id}>
                      [{obj.type}] {obj.name} ({obj.id})
                    </option>
                  );
                })}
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
                {(scanResult.extracted || []).map((ex, i) => (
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
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="p-4 bg-slate-900/80 border border-rose-500/30 rounded-2xl">
              <span className="text-[10px] uppercase font-bold text-rose-400 block mb-1">
                TIME att se över
              </span>
              <div className="text-2xl font-black text-rose-300 font-mono">
                {report.timeToReview.length} st
              </div>
              <span className="text-[10px] text-slate-400">
                Invest/Tolerate med utgången, &lt;6 mån EOL eller Okänd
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
                Applikationer &amp; Services utan verifierad version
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
                I livscykelkatalogen (endoflife.date &amp; manuella)
              </span>
            </div>
          </div>

          <LifecycleAlertsAndGapsSection
            timeToReview={report.timeToReview}
            unknownVersionGaps={report.unknownVersionGaps}
            versions={report.versions}
            bindingBusyKey={bindingBusyKey}
            onBindVersion={(objId, compId, verId, objType) =>
              void handleBindVersion(objId, compId, verId, objType)
            }
          />

          <LifecycleObjectEvaluationsSection
            evaluations={report.appEvaluations}
            versions={report.versions}
            bindings={report.bindings}
            bindingBusyKey={bindingBusyKey}
            onBindVersion={(objId, compId, verId, objType) =>
              void handleBindVersion(objId, compId, verId, objType)
            }
            onUnbindVersion={(bindingId, objId, compId) =>
              void handleUnbindVersion(bindingId, objId, compId)
            }
          />

          <LifecycleHorizonBucketsSection
            generatedAt={report.generatedAt}
            alreadyExpired={report.alreadyExpired}
            quarters={report.quarters}
          />

          <ComponentVersionsRegistrySection
            versions={report.versions}
            knownComponents={knownComponents}
            onVersionCreated={handleVersionCreated}
            onError={setError}
          />
        </>
      ) : null}
    </div>
  );
}
