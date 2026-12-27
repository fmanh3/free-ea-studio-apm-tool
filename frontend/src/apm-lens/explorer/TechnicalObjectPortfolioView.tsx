import { useCallback, useEffect, useMemo, useState } from "react";
import { getApiUrl } from "../apiClient";
import {
  DELIVERY_MODELS,
  TECHNICAL_CONTROLS,
  TIME_ACTIONS,
  type EAObjectType
} from "../apmCoreTypes";
import type { TechnicalPortfolioResponseDto } from "../sharedDtoTypes";
import { useApmGraph, type ExplorerDeepLinkFilter } from "../useApmGraph";
import { ObjectDetailDrawer } from "./ObjectDetailDrawer";
import { TechnicalPortfolioRow } from "./TechnicalPortfolioRow";

type PortfolioTypeFilter = "ALL" | "Applikation" | "Service" | "Komponent";
type ReviewStatusFilter = "ALL" | "NEEDS_ATTENTION" | "Current" | "Changed" | "NotReviewed";
type CapabilitySupportFilter = "all" | "with" | "without";

interface TechnicalObjectPortfolioViewProps {
  onSwitchToExplorerFilter?: (filter: ExplorerDeepLinkFilter) => void;
}

export function TechnicalObjectPortfolioView({
  onSwitchToExplorerFilter
}: TechnicalObjectPortfolioViewProps) {
  const { nodes, loadGraphData, requestRelationFromNode, openInExplorer } = useApmGraph();

  const [selectedType, setSelectedType] = useState<PortfolioTypeFilter>("ALL");
  const [reviewStatus, setReviewStatus] = useState<ReviewStatusFilter>("ALL");
  const [capabilitySupport, setCapabilitySupport] = useState<CapabilitySupportFilter>("all");
  const [domainId, setDomainId] = useState<string>("ALL");
  const [deliveryModel, setDeliveryModel] = useState<string>("ALL");
  const [technicalControl, setTechnicalControl] = useState<string>("ALL");
  const [portfolioAction, setPortfolioAction] = useState<string>("ALL");
  const [searchText, setSearchText] = useState("");

  const [data, setData] = useState<TechnicalPortfolioResponseDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [detailTarget, setDetailTarget] = useState<{
    type: EAObjectType;
    id: string;
  } | null>(null);

  const domainNodes = useMemo(
    () =>
      nodes
        .filter(n => n.type === "Produktomrade")
        .sort((a, b) => a.name.localeCompare(b.name, "sv")),
    [nodes]
  );

  const loadPortfolio = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const params = new URLSearchParams();
      if (selectedType !== "ALL") params.set("type", selectedType);
      if (searchText.trim().length > 0) params.set("q", searchText.trim());
      if (reviewStatus !== "ALL") params.set("reviewStatus", reviewStatus);
      if (capabilitySupport !== "all") params.set("capabilitySupport", capabilitySupport);
      if (domainId !== "ALL") params.set("domainId", domainId);
      if (deliveryModel !== "ALL") params.set("deliveryModel", deliveryModel);
      if (technicalControl !== "ALL") params.set("technicalControl", technicalControl);
      if (portfolioAction !== "ALL") params.set("portfolioAction", portfolioAction);

      const res = await fetch(getApiUrl(`/api/portfolio/technical-objects?${params.toString()}`), {
        headers: { Authorization: `Bearer ${token}` }
      });
      const payload = (await res.json()) as TechnicalPortfolioResponseDto & { error?: string };
      if (!res.ok) {
        setErrorMsg(payload.error || "Kunde inte hämta Teknisk Objektportfölj.");
        return;
      }
      setData(payload);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Nätverksfel vid hämtning av portfölj.");
    } finally {
      setLoading(false);
    }
  }, [
    selectedType,
    searchText,
    reviewStatus,
    capabilitySupport,
    domainId,
    deliveryModel,
    technicalControl,
    portfolioAction
  ]);

  useEffect(() => {
    void loadPortfolio();
  }, [loadPortfolio]);

  const handleSubmitReview = async (objectId: string, note: string | null): Promise<boolean> => {
    setErrorMsg(null);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const res = await fetch(
        getApiUrl(`/api/portfolio/technical-objects/${encodeURIComponent(objectId)}/review-relations`),
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({ note })
        }
      );
      if (!res.ok) {
        const errBody = (await res.json()) as { error?: string };
        setErrorMsg(errBody.error || "Kunde inte spara relationsgranskning.");
        return false;
      }
      await loadPortfolio();
      return true;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Nätverksfel vid sparning av granskning.");
      return false;
    }
  };

  const resetAllKpiFilters = () => {
    setSelectedType("ALL");
    setReviewStatus("ALL");
    setCapabilitySupport("all");
    setPortfolioAction("ALL");
  };

  const handleJumpToExplorer = () => {
    const deepFilter: ExplorerDeepLinkFilter = {
      type: selectedType === "ALL" ? "Applikation" : selectedType,
      q: searchText.trim() || undefined
    };
    if (onSwitchToExplorerFilter) {
      onSwitchToExplorerFilter(deepFilter);
    } else {
      openInExplorer(deepFilter);
    }
  };

  const summary = data?.summary;
  const items = data?.items ?? [];

  return (
    <div className="space-y-5">
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-md space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-white">Teknisk Objektportfölj (Treklövern)</h2>
            <p className="text-xs text-slate-400">
              Samlad styrning över Applikation, Service och Komponent — med förmågestöd, COMPOSED_OF/DEPENDS_ON och SHA-256 relationsgranskning.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleJumpToExplorer}
              className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-cyan-500/40 bg-cyan-950/40 text-cyan-200 hover:bg-cyan-900/40"
            >
              Massberika urval i Utforskaren →
            </button>
            <button
              type="button"
              onClick={() => void loadPortfolio()}
              className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-950 text-slate-200 hover:border-slate-500"
            >
              Uppdatera
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-6 gap-2.5">
          <button
            type="button"
            onClick={resetAllKpiFilters}
            className={`text-left p-3 rounded-xl border transition-colors ${
              selectedType === "ALL" && reviewStatus === "ALL" && capabilitySupport === "all"
                ? "bg-cyan-950/30 border-cyan-500/60"
                : "bg-slate-950 border-slate-800 hover:border-slate-700"
            }`}
          >
            <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
              Alla objekt
            </div>
            <div className="text-lg font-extrabold text-white mt-0.5">
              {summary?.totalCount ?? 0}
            </div>
          </button>

          {(["Applikation", "Service", "Komponent"] as const).map(t => (
            <button
              key={t}
              type="button"
              onClick={() => {
                setSelectedType(t);
                if (t !== "Applikation") setPortfolioAction("ALL");
              }}
              className={`text-left p-3 rounded-xl border transition-colors ${
                selectedType === t
                  ? "bg-cyan-950/30 border-cyan-500/60"
                  : "bg-slate-950 border-slate-800 hover:border-slate-700"
              }`}
            >
              <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                {t}
              </div>
              <div className="text-lg font-extrabold text-white mt-0.5">
                {summary?.byType[t] ?? 0}
              </div>
            </button>
          ))}

          <button
            type="button"
            onClick={() =>
              setCapabilitySupport(prev => (prev === "without" ? "with" : prev === "with" ? "all" : "without"))
            }
            className={`text-left p-3 rounded-xl border transition-colors ${
              capabilitySupport !== "all"
                ? "bg-sky-950/30 border-sky-500/60"
                : "bg-slate-950 border-slate-800 hover:border-slate-700"
            }`}
          >
            <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
              {capabilitySupport === "without" ? "Utan förmågestöd" : "Förmågestöd"}
            </div>
            <div className="text-sm font-extrabold text-white mt-1">
              {summary?.withCapabilitiesCount ?? 0} med / {summary?.withoutCapabilitiesCount ?? 0} utan
            </div>
          </button>

          <button
            type="button"
            onClick={() =>
              setReviewStatus(prev => (prev === "NEEDS_ATTENTION" ? "ALL" : "NEEDS_ATTENTION"))
            }
            className={`text-left p-3 rounded-xl border transition-colors ${
              reviewStatus === "NEEDS_ATTENTION"
                ? "bg-amber-950/40 border-amber-500/60"
                : "bg-slate-950 border-slate-800 hover:border-slate-700"
            }`}
          >
            <div className="text-[10px] uppercase tracking-wider text-amber-300 font-semibold">
              Kräver granskning
            </div>
            <div className="text-lg font-extrabold text-amber-200 mt-0.5">
              {summary?.relationsNeedsAttentionCount ?? 0}
            </div>
            <div className="text-[10px] text-slate-500">
              {summary?.relationsCurrentCount ?? 0} granskade
            </div>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-4">
            <label className="block text-[11px] font-semibold text-slate-400 mb-1">
              Sök namn, externalKey, ägare, förmåga eller komponent
            </label>
            <input
              type="text"
              aria-label="Sök i teknisk portfölj"
              value={searchText}
              onChange={e => setSearchText(e.target.value)}
              placeholder="Sök i Treklövern..."
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-cyan-500"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-slate-400 mb-1">
              Produktområde
            </label>
            <select
              aria-label="Filtrera produktområde"
              value={domainId}
              onChange={e => setDomainId(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-100"
            >
              <option value="ALL">Alla domäner</option>
              {domainNodes.map(d => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-slate-400 mb-1">
              Leveransmodell
            </label>
            <select
              aria-label="Filtrera leveransmodell"
              value={deliveryModel}
              onChange={e => setDeliveryModel(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-100"
            >
              <option value="ALL">Alla modeller</option>
              {DELIVERY_MODELS.map(m => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-slate-400 mb-1">
              Teknisk kontroll
            </label>
            <select
              aria-label="Filtrera teknisk kontroll"
              value={technicalControl}
              onChange={e => setTechnicalControl(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-100"
            >
              <option value="ALL">Alla kontroller</option>
              {TECHNICAL_CONTROLS.map(tc => (
                <option key={tc} value={tc}>
                  {tc}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-slate-400 mb-1">
              Relationsgranskning
            </label>
            <select
              aria-label="Filtrera relationsgranskning"
              value={reviewStatus}
              onChange={e => setReviewStatus(e.target.value as ReviewStatusFilter)}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-100"
            >
              <option value="ALL">Alla statusar</option>
              <option value="NEEDS_ATTENTION">Ej granskad / Ändrad</option>
              <option value="Current">Endast granskade</option>
              <option value="Changed">Endast ändrade</option>
              <option value="NotReviewed">Endast ogranskade</option>
            </select>
          </div>
        </div>

        {(selectedType === "ALL" || selectedType === "Applikation") && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[11px] font-semibold text-slate-400 mr-1">
              TIME-åtgärd (Applikation):
            </span>
            {(["ALL", ...TIME_ACTIONS] as const).map(act => (
              <button
                key={act}
                type="button"
                onClick={() => setPortfolioAction(act)}
                className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${
                  portfolioAction === act
                    ? "bg-purple-600/25 text-purple-200 border-purple-500/60"
                    : "bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200"
                }`}
              >
                {act === "ALL" ? "Alla" : act}
              </button>
            ))}
          </div>
        )}
      </div>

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
                  <th className="py-3 px-3">Tekniskt objekt</th>
                  <th className="py-3 px-3">Livscykel, TIME & Kontroll</th>
                  <th className="py-3 px-3">Förmågestöd</th>
                  <th className="py-3 px-3">Tekniska relationer</th>
                  <th className="py-3 px-3">Relationsgranskning</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {loading && items.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-400 font-mono">
                      Laddar Teknisk Objektportfölj...
                    </td>
                  </tr>
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-500">
                      Inga tekniska objekt matchade aktuella filter.
                    </td>
                  </tr>
                ) : (
                  items.map(item => (
                    <TechnicalPortfolioRow
                      key={item.id}
                      item={item}
                      isSelectedDetail={detailTarget?.id === item.id}
                      onOpenDetail={(type, id) => setDetailTarget({ type, id })}
                      onSubmitReview={handleSubmitReview}
                    />
                  ))
                )}
              </tbody>
            </table>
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
              onNodeUpdated={async () => {
                await loadPortfolio();
                await loadGraphData();
              }}
              onEditRelations={nodeId => requestRelationFromNode(nodeId)}
            />
          </div>
        )}
      </div>
    </div>
  );
}
