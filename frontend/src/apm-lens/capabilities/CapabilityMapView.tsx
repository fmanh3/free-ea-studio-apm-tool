import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuthPermissions } from "../../auth/authPermissionsHook";
import { getApiUrl, getAuthHeaders, notifyIfUnauthorized } from "../apiClient";
import { useApmGraph } from "../useApmGraph";
import { CapabilityDomainCardGrid } from "./CapabilityDomainCardGrid";
import { CapabilityInspectorPanel } from "./CapabilityInspectorPanel";
import { CapabilityTimeBar } from "./CapabilityTimeBar";
import {
  CAPABILITY_CATEGORY_OPTIONS,
  STRATEGIC_TYPE_OPTIONS,
  type CapabilityCategory,
  type CapabilityCoverageStatusDto,
  type CapabilityMapNodeDto,
  type CapabilityMapReportDto,
  type CapabilityPerspective
} from "./capabilityViewTypes";

export function CapabilityMapView() {
  const { canWriteApm } = useAuthPermissions();
  const { nodes, loadGraphData, openInExplorer } = useApmGraph();

  const [report, setReport] = useState<CapabilityMapReportDto | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState<string>("");
  const [perspectiveFilter, setPerspectiveFilter] = useState<CapabilityPerspective | "">("");
  const [coverageFilter, setCoverageFilter] = useState<CapabilityCoverageStatusDto | "">("");
  const [levelFilter, setLevelFilter] = useState<string>("");
  const [categoryFilter, setCategoryFilter] = useState<CapabilityCategory | "">("");
  const [strategicTypeFilter, setStrategicTypeFilter] = useState<string>("");
  const [domainFilter, setDomainFilter] = useState<string>("");
  const [onlyOverridden, setOnlyOverridden] = useState<boolean>(false);
  const [onlyDrafts, setOnlyDrafts] = useState<boolean>(false);

  const [selectedCapabilityId, setSelectedCapabilityId] = useState<string | null>(null);
  const [inspectorMode, setInspectorMode] = useState<"edit" | "create">("edit");
  const [presetParent, setPresetParent] = useState<CapabilityMapNodeDto | null>(null);

  const buildQueryString = useCallback(() => {
    const params = new URLSearchParams();
    if (perspectiveFilter) params.set("perspective", perspectiveFilter);
    if (coverageFilter) params.set("coverageStatus", coverageFilter);
    if (levelFilter) params.set("level", levelFilter);
    if (categoryFilter) params.set("capabilityCategory", categoryFilter);
    if (strategicTypeFilter) params.set("strategicType", strategicTypeFilter);
    if (domainFilter) params.set("domainId", domainFilter);
    if (onlyOverridden) params.set("onlyOverridden", "true");
    if (onlyDrafts) params.set("isDraft", "true");
    if (searchQuery.trim()) params.set("q", searchQuery.trim());
    const qs = params.toString();
    return qs ? `?${qs}` : "";
  }, [
    categoryFilter,
    coverageFilter,
    domainFilter,
    levelFilter,
    onlyDrafts,
    onlyOverridden,
    perspectiveFilter,
    searchQuery,
    strategicTypeFilter
  ]);

  const fetchCapabilityMap = useCallback(async () => {
    const qs = buildQueryString();
    const res = await fetch(getApiUrl(`/api/capabilities/map${qs}`), {
      headers: getAuthHeaders(false)
    });
    if (notifyIfUnauthorized(res)) return null;
    if (!res.ok) {
      let msg = `Kunde inte hämta förmågekarta (HTTP ${res.status}).`;
      try {
        const errJson = (await res.json()) as { error?: string };
        if (errJson.error) msg = errJson.error;
      } catch (parseErr) {
        console.warn("[CapabilityMapView] Kunde inte parsa JSON-felsvar:", parseErr);
      }
      throw new Error(msg);
    }
    const parsed = (await res.json()) as Partial<CapabilityMapReportDto>;
    if (!Array.isArray(parsed?.roots) || !Array.isArray(parsed?.flatCapabilities)) {
      return null;
    }
    return parsed as CapabilityMapReportDto;
  }, [buildQueryString]);

  useEffect(() => {
    let cancelled = false;
    async function run() {
      try {
        const data = await fetchCapabilityMap();
        if (!cancelled && data) {
          setReport(data);
          setErrorMsg(null);
          setSelectedCapabilityId(prev =>
            prev && data.flatCapabilities.some(c => c.id === prev)
              ? prev
              : data.roots[0]?.id ?? data.flatCapabilities[0]?.id ?? null
          );
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : "Kunde inte hämta förmågekartan.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [fetchCapabilityMap]);

  const refreshMapAndGraph = useCallback(async () => {
    const [freshMap] = await Promise.all([fetchCapabilityMap(), loadGraphData()]);
    if (freshMap) {
      setReport(freshMap);
      setErrorMsg(null);
      setSelectedCapabilityId(prev =>
        prev && freshMap.flatCapabilities.some(c => c.id === prev)
          ? prev
          : freshMap.roots[0]?.id ?? freshMap.flatCapabilities[0]?.id ?? null
      );
    }
  }, [fetchCapabilityMap, loadGraphData]);

  const domainOptions = useMemo(
    () => nodes.filter(n => n.type === "Produktomrade").sort((a, b) => a.name.localeCompare(b.name, "sv")),
    [nodes]
  );

  const maxDepth = useMemo(() => {
    const flat = report?.flatCapabilities ?? [];
    const maxObserved = flat.reduce((max, c) => Math.max(max, c.level || 1), 1);
    return Math.max(3, maxObserved);
  }, [report]);

  const levelOptions = useMemo(
    () => Array.from({ length: maxDepth }, (_, idx) => idx + 1),
    [maxDepth]
  );

  const selectedCapability = useMemo(
    () => report?.flatCapabilities.find(c => c.id === selectedCapabilityId) ?? report?.roots[0] ?? null,
    [report, selectedCapabilityId]
  );

  const handleSelectCapability = (cap: CapabilityMapNodeDto) => {
    setInspectorMode("edit");
    setPresetParent(null);
    setSelectedCapabilityId(cap.id);
  };

  const handleStartCreateL1 = () => {
    setInspectorMode("create");
    setPresetParent(null);
  };

  const handleStartCreateSubCapability = (parent: CapabilityMapNodeDto) => {
    setInspectorMode("create");
    setPresetParent(parent);
  };

  const inspectorKey = `${inspectorMode}:${selectedCapability?.id ?? "none"}:${presetParent?.id ?? "root"}:${selectedCapability?.parentId ?? "root"}:${selectedCapability?.level ?? 0}:${perspectiveFilter}`;

  return (
    <div className="space-y-6 animate-fadeIn font-sans">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-sky-400 font-mono">
            Verksamhetsarkitektur &amp; Förändringsdriven Livscykel (A4 • ADR 0008 &amp; ADR 0026)
          </span>
          <h2 className="text-xl font-extrabold text-white flex items-center gap-2 mt-0.5">
            <span>🧭</span>
            <span>Förmågekarta, Täckningsanalys &amp; TIME-staplar</span>
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            L1–L{maxDepth} rekursiv förmågehierarki (VF &amp; ITP) med uppåthärledning, tregradig täckning och omappade workshopfynd.
          </p>
        </div>

        <button
          type="button"
          disabled={!canWriteApm}
          onClick={handleStartCreateL1}
          title={canWriteApm ? "Skapa ny L1-förmåga" : "Kräver skrivrättighet i APM Lens (apm.write)"}
          className="self-start px-3.5 py-2 rounded-xl text-xs font-extrabold bg-sky-600 hover:bg-sky-500 disabled:opacity-40 disabled:cursor-not-allowed text-white shadow-sm"
        >
          + Ny L1-förmåga
        </button>
      </div>

      {/* Perspektivväxlare VF / ITP */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/70 p-2.5">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Kartperspektiv VF eller ITP">
          <button
            type="button"
            aria-label="Visa alla perspektiv"
            onClick={() => setPerspectiveFilter("")}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
              perspectiveFilter === ""
                ? "bg-sky-600 text-white"
                : "bg-slate-950 text-slate-300 border border-slate-800 hover:border-slate-700"
            }`}
          >
            Alla perspektiv ({report?.totalCapabilities ?? 0})
          </button>
          <button
            type="button"
            aria-label="Visa verksamhetsförmågor (VF)"
            onClick={() => setPerspectiveFilter("Business")}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
              perspectiveFilter === "Business"
                ? "bg-sky-600 text-white"
                : "bg-slate-950 text-sky-300 border border-slate-800 hover:border-sky-700"
            }`}
          >
            VF — Verksamhetsförmågor ({report?.businessCapabilitiesCount ?? 0})
          </button>
          <button
            type="button"
            aria-label="Visa plattformsförmågor (ITP)"
            onClick={() => setPerspectiveFilter("Platform")}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
              perspectiveFilter === "Platform"
                ? "bg-purple-600 text-white"
                : "bg-slate-950 text-purple-300 border border-slate-800 hover:border-purple-700"
            }`}
          >
            ITP — Plattformsförmågor ({report?.platformCapabilitiesCount ?? 0})
          </button>
        </div>

        {report && (
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-400">
            <span className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800">
              Utkast: <strong className="text-amber-300">{report.draftCount ?? 0}</strong>
            </span>
            <span className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800">
              Workshopfynd: <strong className="text-orange-300">{report.unmappedFindingsCount ?? 0}</strong>
            </span>
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-700/60 bg-rose-950/40 p-4 flex items-center justify-between gap-3">
          <div className="text-xs text-rose-200">{errorMsg}</div>
          <button
            type="button"
            onClick={() => void refreshMapAndGraph()}
            className="px-3 py-1 rounded-lg text-xs font-bold bg-rose-800 hover:bg-rose-700 text-white"
          >
            Försök igen
          </button>
        </div>
      )}

      {report && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
            <button
              type="button"
              onClick={() => {
                setCoverageFilter("");
                setOnlyOverridden(false);
                setOnlyDrafts(false);
              }}
              className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-left hover:border-slate-700"
            >
              <div className="text-[10px] font-bold uppercase text-slate-400">Totalt L1–L{maxDepth}</div>
              <div className="text-2xl font-extrabold text-white mt-0.5">{report.totalCapabilities}</div>
            </button>

            <button
              type="button"
              onClick={() => setCoverageFilter(prev => (prev === "covered" ? "" : "covered"))}
              className="rounded-xl border border-emerald-800/50 bg-emerald-950/20 p-3 text-left hover:border-emerald-700"
            >
              <div className="text-[10px] font-bold uppercase text-emerald-300">Täckta</div>
              <div className="text-2xl font-extrabold text-white mt-0.5">{report.coveredCount}</div>
            </button>

            <button
              type="button"
              onClick={() => setCoverageFilter(prev => (prev === "phase_out_risk" ? "" : "phase_out_risk"))}
              className="rounded-xl border border-amber-800/50 bg-amber-950/20 p-3 text-left hover:border-amber-700"
            >
              <div className="text-[10px] font-bold uppercase text-amber-300">Utfasningsrisk</div>
              <div className="text-2xl font-extrabold text-white mt-0.5">{report.phaseOutRiskCount}</div>
            </button>

            <button
              type="button"
              onClick={() => setCoverageFilter(prev => (prev === "uncovered" ? "" : "uncovered"))}
              className="rounded-xl border border-rose-800/50 bg-rose-950/20 p-3 text-left hover:border-rose-700"
            >
              <div className="text-[10px] font-bold uppercase text-rose-300">Saknar täckning</div>
              <div className="text-2xl font-extrabold text-white mt-0.5">{report.uncoveredCount}</div>
            </button>

            <div className="rounded-xl border border-indigo-800/50 bg-indigo-950/20 p-3">
              <div className="text-[10px] font-bold uppercase text-indigo-300">Överlapp ≥2</div>
              <div className="text-2xl font-extrabold text-white mt-0.5">
                {report.consolidationCandidatesCount}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setOnlyOverridden(prev => !prev)}
              className="rounded-xl border border-amber-700/50 bg-slate-900/70 p-3 text-left hover:border-amber-600"
            >
              <div className="text-[10px] font-bold uppercase text-amber-300">Manuellt överstyrda</div>
              <div className="text-2xl font-extrabold text-white mt-0.5">{report.overriddenObjectsCount}</div>
            </button>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 space-y-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Aggregerad TIME-fördelning över synliga förmågor
            </div>
            <CapabilityTimeBar distribution={report.overallTimeDistribution} />
          </div>
        </>
      )}

      <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-900/60 p-3">
        <input
          type="text"
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
          placeholder="Sök förmåga, kod, objekt eller domän..."
          className="flex-1 min-w-[200px] bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white placeholder-slate-500"
        />

        <select
          aria-label="Filtrera täckningsstatus"
          value={coverageFilter}
          onChange={e => setCoverageFilter(e.target.value as CapabilityCoverageStatusDto | "")}
          className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white"
        >
          <option value="">Alla täckningslägen</option>
          <option value="covered">Täckt</option>
          <option value="phase_out_risk">Utfasningsrisk</option>
          <option value="uncovered">Saknar täckning</option>
        </select>

        <select
          aria-label="Filtrera nivå"
          value={levelFilter}
          onChange={e => setLevelFilter(e.target.value)}
          className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white"
        >
          <option value="">Alla nivåer (L1–L{maxDepth})</option>
          {levelOptions.map(lvl => (
            <option key={lvl} value={String(lvl)}>
              Nivå L{lvl}
            </option>
          ))}
        </select>

        <select
          aria-label="Filtrera verksamhetskategori"
          value={categoryFilter}
          onChange={e => setCategoryFilter(e.target.value as CapabilityCategory | "")}
          className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white"
        >
          <option value="">Alla kategorier</option>
          {CAPABILITY_CATEGORY_OPTIONS.map(opt => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <select
          aria-label="Filtrera strategisk typ"
          value={strategicTypeFilter}
          onChange={e => setStrategicTypeFilter(e.target.value)}
          className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white"
        >
          <option value="">Alla strategiska typer</option>
          {STRATEGIC_TYPE_OPTIONS.map(opt => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <select
          aria-label="Filtrera produktområde"
          value={domainFilter}
          onChange={e => setDomainFilter(e.target.value)}
          className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white"
        >
          <option value="">Alla produktområden</option>
          {domainOptions.map(d => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>

        <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer px-2">
          <input
            type="checkbox"
            checked={onlyOverridden}
            onChange={e => setOnlyOverridden(e.target.checked)}
            className="rounded border-slate-700 bg-slate-950"
          />
          <span>Endast överstyrda</span>
        </label>

        <label className="inline-flex items-center gap-1.5 text-xs text-amber-200 cursor-pointer px-2">
          <input
            type="checkbox"
            checked={onlyDrafts}
            onChange={e => setOnlyDrafts(e.target.checked)}
            className="rounded border-slate-700 bg-slate-950"
          />
          <span>Endast utkast</span>
        </label>
      </div>

      {loading && !report ? (
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-8 text-center text-xs text-slate-400">
          Laddar förmågekarta och förändringsdriven livscykelanalys...
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-7">
            <CapabilityDomainCardGrid
              roots={report?.roots ?? []}
              selectedCapabilityId={selectedCapability?.id ?? null}
              onSelectCapability={handleSelectCapability}
              onStartCreateSubCapability={handleStartCreateSubCapability}
            />
          </div>

          <div className="lg:col-span-5">
            <CapabilityInspectorPanel
              key={inspectorKey}
              mode={inspectorMode}
              capability={selectedCapability}
              presetParent={presetParent}
              defaultPerspective={perspectiveFilter === "Platform" ? "Platform" : "Business"}
              allCapabilities={report?.flatCapabilities ?? []}
              allNodes={nodes}
              onRefreshAll={refreshMapAndGraph}
              onSelectCapabilityId={id => {
                setInspectorMode("edit");
                setPresetParent(null);
                setSelectedCapabilityId(id);
              }}
              onOpenInExplorer={openInExplorer}
            />
          </div>
        </div>
      )}
    </div>
  );
}
