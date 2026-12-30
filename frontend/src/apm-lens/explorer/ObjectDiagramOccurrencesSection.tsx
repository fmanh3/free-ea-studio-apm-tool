import { useCallback, useEffect, useState } from "react";
import { getApiUrl, notifyIfUnauthorized } from "../apiClient";
import type { DetailedDiagramOccurrenceDto, ObjectDiagramOccurrencesResponseDto } from "../sharedDtoTypes";

export interface StudioJumpPayload {
  boardId: string;
  pageId: string;
  canvasNodeId?: string;
}

export const OPEN_STUDIO_PAGE_EVENT = "ea-workspace:open-studio-page";

function formatArchitectureStateBadge(state: DetailedDiagramOccurrenceDto["architectureState"]): {
  label: string;
  cls: string;
} {
  if (state === "AsIs") {
    return { label: "Nuläge", cls: "bg-sky-950/90 text-sky-300 border-sky-700/60" };
  }
  if (state === "Transition") {
    return { label: "Omställning", cls: "bg-amber-950/90 text-amber-300 border-amber-700/60" };
  }
  return { label: "Målbild", cls: "bg-emerald-950/90 text-emerald-300 border-emerald-700/60" };
}

function formatReviewStatusBadge(status: DetailedDiagramOccurrenceDto["reviewStatus"]): string {
  if (status === "Approved") return "Fastställd";
  if (status === "InReview") return "Under granskning";
  return "Utkast";
}

function navigateToStudioOccurrence(occ: DetailedDiagramOccurrenceDto): void {
  if (typeof window !== "undefined") {
    const params = new URLSearchParams(window.location.search);
    params.set("app", "studio");
    params.set("boardId", occ.boardId);
    params.set("pageId", occ.pageId);
    if (occ.canvasNodeId) {
      params.set("nodeId", occ.canvasNodeId);
    } else {
      params.delete("nodeId");
    }
    window.history.pushState(null, "", `${window.location.pathname}?${params.toString()}`);
    const detail: StudioJumpPayload = {
      boardId: occ.boardId,
      pageId: occ.pageId,
      canvasNodeId: occ.canvasNodeId
    };
    window.dispatchEvent(new CustomEvent<StudioJumpPayload>(OPEN_STUDIO_PAGE_EVENT, { detail }));
  }
}

export function ObjectDiagramOccurrencesSection({ objectId }: { objectId: string }) {
  const [occurrences, setOccurrences] = useState<DetailedDiagramOccurrenceDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadOccurrences = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const res = await fetch(getApiUrl(`/api/objects/${encodeURIComponent(objectId)}/diagram-occurrences`), {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (notifyIfUnauthorized(res)) return;
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setOccurrences([]);
        setErrorMsg(body.error || `Kunde inte hämta arkitekturtavlor (${res.status}).`);
        return;
      }
      const data = (await res.json()) as ObjectDiagramOccurrencesResponseDto;
      setOccurrences(Array.isArray(data.occurrences) ? data.occurrences : []);
    } catch (err) {
      setOccurrences([]);
      setErrorMsg(err instanceof Error ? err.message : "Nätverksfel vid hämtning av arkitekturtavlor.");
    } finally {
      setLoading(false);
    }
  }, [objectId]);

  useEffect(() => {
    void loadOccurrences();
  }, [loadOccurrences]);

  return (
    <div className="bg-slate-950/60 border border-slate-800 rounded-lg p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
          Arkitekturtavlor & Vyer ({occurrences.length} st)
        </h4>
      </div>

      {loading && (
        <div className="text-xs text-slate-400 animate-pulse">Hämtar förekomster i EA Studio...</div>
      )}

      {!loading && errorMsg && (
        <div className="p-2.5 rounded bg-rose-950/50 border border-rose-500/40 text-rose-200 text-xs flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => void loadOccurrences()}
            className="text-[11px] font-bold underline shrink-0"
          >
            Försök igen
          </button>
        </div>
      )}

      {!loading && !errorMsg && occurrences.length === 0 && (
        <p className="text-xs text-slate-500 italic">
          Objektet är inte ritat på någon arkitekturtavla i EA Studio ännu.
        </p>
      )}

      {!loading && !errorMsg && occurrences.length > 0 && (
        <div className="space-y-2">
          {occurrences.map(occ => {
            const stateBadge = formatArchitectureStateBadge(occ.architectureState);
            return (
              <div
                key={`${occ.boardId}:${occ.pageId}:${occ.canvasNodeId}`}
                className="p-2.5 rounded-lg bg-slate-900/90 border border-slate-800 flex items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    {occ.folderName && (
                      <span className="text-[10px] text-slate-500 font-mono">
                        📁 {occ.folderName} /
                      </span>
                    )}
                    <span className="font-bold text-slate-100 truncate">{occ.boardName}</span>
                    <span className="text-slate-600">›</span>
                    <span className="font-semibold text-purple-200 truncate">{occ.pageName}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                    <span className={`px-1.5 py-0.5 rounded border font-mono font-bold ${stateBadge.cls}`}>
                      {stateBadge.label}
                    </span>
                    <span className="px-1.5 py-0.5 rounded border border-slate-700 bg-slate-950 text-slate-300 font-mono">
                      {formatReviewStatusBadge(occ.reviewStatus)}
                    </span>
                    {occ.localChangeStatus && (
                      <span className="px-1.5 py-0.5 rounded border border-amber-600/50 bg-amber-950/60 text-amber-200 font-mono font-bold">
                        {occ.localChangeStatus}
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => navigateToStudioOccurrence(occ)}
                  className="px-2.5 py-1.5 rounded-lg bg-purple-700 hover:bg-purple-600 text-white text-[11px] font-bold shrink-0 transition-colors"
                >
                  Öppna i EA Studio →
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
