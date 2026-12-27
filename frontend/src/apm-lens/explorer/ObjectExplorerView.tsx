import { useCallback, useEffect, useMemo, useState } from "react";
import { getApiUrl } from "../apiClient";
import {
  EA_OBJECT_TYPES,
  OBJECT_TYPE_LABELS,
  getFieldCatalogForType,
  type EAObjectType
} from "../apmCoreTypes";
import type {
  ExplorerFieldCondition,
  ExplorerListItemDto,
  ExplorerSearchResponseDto
} from "../sharedDtoTypes";
import { useApmGraph } from "../useApmGraph";
import { ObjectDetailDrawer } from "./ObjectDetailDrawer";
import { ObjectExplorerBulkPanel } from "./ObjectExplorerBulkPanel";
import { TechnicalObjectPortfolioView } from "./TechnicalObjectPortfolioView";
import {
  CONDITION_OPTIONS,
  readExplorerUrlState,
  resolveFieldSuggestions,
  writeExplorerUrlState
} from "./explorerHelpers";
import type { ExplorerDeepLinkFilter } from "../useApmGraph";

type ExplorerWorkspaceMode = "explorer" | "portfolio";

function readInitialExplorerMode(): ExplorerWorkspaceMode {
  if (typeof window === "undefined") return "explorer";
  const mode = new URLSearchParams(window.location.search).get("explorerMode");
  return mode === "portfolio" ? "portfolio" : "explorer";
}

export function ObjectExplorerView() {
  const {
    nodes,
    loadGraphData,
    requestRelationFromNode,
    explorerNavigationRequest
  } = useApmGraph();

  const initialQuery = useMemo(() => readExplorerUrlState(), []);

  const [workspaceMode, setWorkspaceMode] = useState<ExplorerWorkspaceMode>(readInitialExplorerMode);
  const [selectedType, setSelectedType] = useState<EAObjectType | "ALL">(initialQuery.type);
  const [searchText, setSearchText] = useState(initialQuery.q);
  const [filterField, setFilterField] = useState(initialQuery.field);
  const [filterCondition, setFilterCondition] = useState<ExplorerFieldCondition>(
    initialQuery.condition
  );
  const [filterValue, setFilterValue] = useState(initialQuery.value);
  const [page, setPage] = useState(1);

  const [response, setResponse] = useState<ExplorerSearchResponseDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [detailTarget, setDetailTarget] = useState<{
    type: EAObjectType;
    id: string;
  } | null>(null);

  useEffect(() => {
    if (!explorerNavigationRequest) return;
    const { filter } = explorerNavigationRequest;
    setWorkspaceMode("explorer");
    const nextType = filter.type ?? "ALL";
    setSelectedType(nextType);
    setSearchText(filter.q ?? "");
    setFilterField(nextType === "ALL" ? "" : filter.field ?? "");
    setFilterCondition(filter.condition ?? "empty");
    setFilterValue(filter.value ?? "");
    setPage(1);
    setSelectedIds(new Set());
  }, [explorerNavigationRequest]);

  const typeCatalogFields = useMemo(
    () => (selectedType !== "ALL" ? getFieldCatalogForType(selectedType) : []),
    [selectedType]
  );

  const activeFilterEntry = useMemo(
    () => typeCatalogFields.find(f => f.fieldName === filterField),
    [typeCatalogFields, filterField]
  );

  const filterSuggestions = useMemo(
    () => resolveFieldSuggestions(activeFilterEntry, nodes),
    [activeFilterEntry, nodes]
  );

  const requiresFilterValue =
    filterCondition === "equals" || filterCondition === "contains";

  const loadExplorerObjects = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const params = new URLSearchParams();
      if (selectedType !== "ALL") params.set("type", selectedType);
      if (searchText.trim().length > 0) params.set("q", searchText.trim());
      if (selectedType !== "ALL" && filterField.trim().length > 0) {
        params.set("field", filterField.trim());
        params.set("condition", filterCondition);
        if (requiresFilterValue && filterValue.trim().length > 0) {
          params.set("value", filterValue.trim());
        }
      }
      params.set("page", String(page));
      params.set("pageSize", "25");

      const res = await fetch(getApiUrl(`/api/explorer/objects?${params.toString()}`), {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = (await res.json()) as ExplorerSearchResponseDto & { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error || "Kunde inte söka i Objekt-Explorer.");
        return;
      }
      setResponse(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Nätverksfel vid sökning.");
    } finally {
      setLoading(false);
    }
  }, [
    selectedType,
    searchText,
    filterField,
    filterCondition,
    filterValue,
    requiresFilterValue,
    page
  ]);

  useEffect(() => {
    writeExplorerUrlState({
      type: selectedType,
      q: searchText,
      field: filterField,
      condition: filterCondition,
      value: filterValue
    });
    void loadExplorerObjects();
  }, [
    selectedType,
    searchText,
    filterField,
    filterCondition,
    filterValue,
    page,
    loadExplorerObjects
  ]);

  const items = useMemo(() => response?.items ?? [], [response?.items]);

  const selectedItems = useMemo(
    () => items.filter(item => selectedIds.has(item.id)),
    [items, selectedIds]
  );

  const allVisibleSelected =
    items.length > 0 && items.every(item => selectedIds.has(item.id));

  const toggleSelectAllVisible = () => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const item of items) next.delete(item.id);
      } else {
        for (const item of items) next.add(item.id);
      }
      return next;
    });
  };

  const toggleSelectRow = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleTypeChange = (nextType: EAObjectType | "ALL") => {
    setSelectedType(nextType);
    setFilterField("");
    setFilterValue("");
    setPage(1);
    setSelectedIds(new Set());
  };

  const handleBulkApplied = () => {
    void loadExplorerObjects();
    void loadGraphData();
  };

  const handleSwitchFromPortfolio = useCallback((filter: ExplorerDeepLinkFilter) => {
    const nextType = filter.type ?? "ALL";
    setSelectedType(nextType);
    setSearchText(filter.q ?? "");
    setFilterField(nextType === "ALL" ? "" : filter.field ?? "");
    setFilterCondition(filter.condition ?? "empty");
    setFilterValue(filter.value ?? "");
    setPage(1);
    setSelectedIds(new Set());
    setWorkspaceMode("explorer");
  }, []);

  const handleDrawerNodeUpdated = async () => {
    await loadExplorerObjects();
    await loadGraphData();
  };

  const totalTypeCount = useMemo(() => {
    const counts = response?.typeCounts ?? {};
    return Object.values(counts).reduce((sum, n) => sum + n, 0);
  }, [response?.typeCounts]);

  const filterDatalistId = activeFilterEntry
    ? `explorer-filter-suggest-${activeFilterEntry.fieldName}`
    : "explorer-filter-suggest";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2 bg-slate-900 border border-slate-800 rounded-xl p-2 w-fit">
        <button
          type="button"
          onClick={() => setWorkspaceMode("explorer")}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors ${
            workspaceMode === "explorer"
              ? "bg-cyan-600/25 text-cyan-200 border border-cyan-500/50"
              : "text-slate-400 hover:text-slate-200"
          }`}
        >
          Utforskare (Alla 11 typer)
        </button>
        <button
          type="button"
          onClick={() => setWorkspaceMode("portfolio")}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors ${
            workspaceMode === "portfolio"
              ? "bg-cyan-600/25 text-cyan-200 border border-cyan-500/50"
              : "text-slate-400 hover:text-slate-200"
          }`}
        >
          Teknisk Objektportfölj
        </button>
      </div>

      {workspaceMode === "portfolio" ? (
        <TechnicalObjectPortfolioView onSwitchToExplorerFilter={handleSwitchFromPortfolio} />
      ) : (
        <>
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-md space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-white">Objekt-Explorer</h2>
            <p className="text-xs text-slate-400">
              Frisök över alla 11 metamodelltyper, filtrera på tomma/ifyllda fält och fyll luckor säkert utan tysta överskrivningar.
            </p>
          </div>
          <div className="text-xs font-mono text-slate-400 bg-slate-950 border border-slate-800 px-3 py-1.5 rounded-lg">
            Träffar: <span className="text-white font-bold">{response?.totalCount ?? 0}</span> st
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => handleTypeChange("ALL")}
            className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border transition-colors ${
              selectedType === "ALL"
                ? "bg-cyan-600/25 text-cyan-200 border-cyan-500/60"
                : "bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200"
            }`}
          >
            Alla ({totalTypeCount})
          </button>
          {EA_OBJECT_TYPES.map(objType => {
            const count = response?.typeCounts?.[objType] ?? 0;
            return (
              <button
                key={objType}
                type="button"
                onClick={() => handleTypeChange(objType)}
                className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border transition-colors ${
                  selectedType === objType
                    ? "bg-cyan-600/25 text-cyan-200 border-cyan-500/60"
                    : "bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200"
                }`}
              >
                {OBJECT_TYPE_LABELS[objType]} ({count})
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-3">
            <label className="block text-[11px] font-semibold text-slate-400 mb-1">
              Objekttyp
            </label>
            <select
              aria-label="Objekttyp"
              value={selectedType}
              onChange={e =>
                handleTypeChange(
                  e.target.value === "ALL" ? "ALL" : (e.target.value as EAObjectType)
                )
              }
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-cyan-500"
            >
              <option value="ALL">Alla objekttyper</option>
              {EA_OBJECT_TYPES.map(objType => (
                <option key={objType} value={objType}>
                  {OBJECT_TYPE_LABELS[objType]}
                </option>
              ))}
            </select>
          </div>

          <div className={selectedType !== "ALL" ? "md:col-span-3" : "md:col-span-9"}>
            <label className="block text-[11px] font-semibold text-slate-400 mb-1">
              Fritextsökning (namn, ID, extern nyckel, ägare, granne)
            </label>
            <input
              type="text"
              aria-label="Fritextsökning"
              value={searchText}
              onChange={e => {
                setSearchText(e.target.value);
                setPage(1);
              }}
              placeholder="Sök objekt, externalKey eller relation..."
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-cyan-500"
            />
          </div>

          {selectedType !== "ALL" && (
            <>
              <div className="md:col-span-3">
                <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                  Fältfilter
                </label>
                <select
                  aria-label="Filtrera på fält"
                  value={filterField}
                  onChange={e => {
                    setFilterField(e.target.value);
                    setFilterValue("");
                    setPage(1);
                  }}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-cyan-500"
                >
                  <option value="">Inget fältfilter</option>
                  {typeCatalogFields.map(f => (
                    <option key={f.fieldName} value={f.fieldName}>
                      {f.label} ({f.fieldName})
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-3 grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                    Villkor
                  </label>
                  <select
                    aria-label="Filtervillkor"
                    disabled={!filterField}
                    value={filterCondition}
                    onChange={e => {
                      setFilterCondition(e.target.value as ExplorerFieldCondition);
                      setPage(1);
                    }}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-100 disabled:opacity-50"
                  >
                    {CONDITION_OPTIONS.map(opt => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                    Värde
                  </label>
                  <input
                    type="text"
                    aria-label="Filtervärde"
                    disabled={!filterField || !requiresFilterValue}
                    list={filterDatalistId}
                    value={filterValue}
                    onChange={e => {
                      setFilterValue(e.target.value);
                      setPage(1);
                    }}
                    placeholder={requiresFilterValue ? "Ange värde..." : "—"}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-100 disabled:opacity-40"
                  />
                  <datalist id={filterDatalistId}>
                    {filterSuggestions.map(opt => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </datalist>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      <ObjectExplorerBulkPanel
        selectedItems={selectedItems}
        nodes={nodes}
        activeFilterType={selectedType}
        activeFilterField={filterField}
        onClearSelection={() => setSelectedIds(new Set())}
        onApplied={handleBulkApplied}
      />

      {errorMsg && (
        <div className="text-xs text-rose-300 bg-rose-950/50 border border-rose-500/40 rounded-lg px-4 py-3">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className={detailTarget ? "lg:col-span-7" : "lg:col-span-12"}>
          <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden shadow-md">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-950/80 border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="py-3 px-3 w-8">
                    <input
                      type="checkbox"
                      aria-label="Markera alla synliga"
                      checked={allVisibleSelected}
                      onChange={toggleSelectAllVisible}
                    />
                  </th>
                  <th className="py-3 px-3">Objekt</th>
                  <th className="py-3 px-3">Typ</th>
                  <th className="py-3 px-3">Ägare / Domän</th>
                  {filterField && <th className="py-3 px-3">Filtrerat fält ({filterField})</th>}
                  <th className="py-3 px-3">Säkerhet & Relationer</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {loading && items.length === 0 ? (
                  <tr>
                    <td colSpan={filterField ? 6 : 5} className="py-10 text-center text-slate-400 font-mono">
                      Söker i EA-grafen...
                    </td>
                  </tr>
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={filterField ? 6 : 5} className="py-10 text-center text-slate-500">
                      Inga objekt matchade nuvarande sök- och fältfilter.
                    </td>
                  </tr>
                ) : (
                  items.map((item: ExplorerListItemDto) => {
                    const isChecked = selectedIds.has(item.id);
                    const isSelectedDetail =
                      detailTarget?.id === item.id && detailTarget?.type === item.type;

                    return (
                      <tr
                        key={`${item.type}:${item.id}`}
                        className={`transition-colors ${
                          isSelectedDetail
                            ? "bg-cyan-950/30"
                            : "hover:bg-slate-800/40"
                        }`}
                      >
                        <td className="py-2.5 px-3 align-top">
                          <input
                            type="checkbox"
                            aria-label={`Markera ${item.name}`}
                            checked={isChecked}
                            onChange={() => toggleSelectRow(item.id)}
                          />
                        </td>
                        <td className="py-2.5 px-3 align-top">
                          <button
                            type="button"
                            onClick={() => setDetailTarget({ type: item.type, id: item.id })}
                            className="font-bold text-cyan-300 hover:underline text-left block"
                          >
                            {item.name}
                          </button>
                          <div className="text-[11px] text-slate-400 line-clamp-1">
                            {item.description || "Ingen beskrivning"}
                          </div>
                          {item.externalKey && (
                            <div className="text-[10px] font-mono text-slate-500">
                              {item.externalKey}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 align-top text-slate-300">{item.typeLabel}</td>
                        <td className="py-2.5 px-3 align-top">
                          <div className="text-slate-200">{item.ownerTeamName || "Saknas"}</div>
                          {item.domainName && (
                            <div className="text-[11px] text-slate-500">{item.domainName}</div>
                          )}
                        </td>
                        {filterField && (
                          <td className="py-2.5 px-3 align-top font-mono text-[11px] text-slate-300">
                            {item.filteredFieldValue || "Saknas"}
                          </td>
                        )}
                        <td className="py-2.5 px-3 align-top text-slate-300">
                          <div>
                            {item.derivedSecurity?.derivedSecurity || "Ej klassad"} ·{" "}
                            <span className="font-mono">{item.relationCount}</span> rel.
                          </div>
                          {item.sourceOfTruth && (
                            <div className="text-[10px] text-slate-500">
                              Källa: {item.sourceOfTruth}
                              {item.confidence !== undefined ? ` (${item.confidence}%)` : ""}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>

            {response && response.totalPages > 1 && (
              <div className="px-4 py-3 border-t border-slate-800 bg-slate-950/60 flex items-center justify-between text-xs text-slate-400">
                <span>
                  Sida {response.page} av {response.totalPages} ({response.totalCount} objekt)
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage(p => Math.max(1, p - 1))}
                    className="px-2.5 py-1 rounded border border-slate-700 disabled:opacity-40"
                  >
                    Föregående
                  </button>
                  <button
                    type="button"
                    disabled={page >= response.totalPages}
                    onClick={() => setPage(p => Math.min(response.totalPages, p + 1))}
                    className="px-2.5 py-1 rounded border border-slate-700 disabled:opacity-40"
                  >
                    Nästa
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {detailTarget && (
          <div className="lg:col-span-5">
            <ObjectDetailDrawer
              objectType={detailTarget.type}
              objectId={detailTarget.id}
              nodes={nodes}
              onClose={() => setDetailTarget(null)}
              onSelectObject={(type, id) => setDetailTarget({ type, id })}
              onNodeUpdated={handleDrawerNodeUpdated}
              onEditRelations={nodeId => requestRelationFromNode(nodeId)}
            />
          </div>
        )}
      </div>
        </>
      )}
    </div>
  );
}
