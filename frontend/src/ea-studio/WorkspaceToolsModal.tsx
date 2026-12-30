import React, { useState, useEffect, useCallback } from "react";
import type { WorkspaceCatalogEntryDto } from "@shared";
import type { ViewPage } from "./eaStudioTypes";

interface PageVersionEntry {
  id: string;
  versionNumber: number;
  label: string;
  savedAt: string;
  savedBy: string;
  nodesCount: number;
  edgesCount: number;
}

interface PageDiffResponse {
  fromLabel: string;
  toLabel: string;
  addedNodes?: unknown[];
  removedNodes?: unknown[];
  modifiedNodes?: unknown[];
  addedEdges?: unknown[];
  removedEdges?: unknown[];
}

interface WorkspaceToolsModalProps {
  activeBoardId: string | null;
  activePageId: string;
  activePageName: string;
  initialTab?: "catalog" | "versions";
  getApiUrl: (path: string) => string;
  onJumpToOccurrence: (boardId: string, pageId: string, nodeId: string) => void;
  onPageRestored: (restoredPage: ViewPage) => void;
  onClose: () => void;
}

export const WorkspaceToolsModal: React.FC<WorkspaceToolsModalProps> = ({
  activeBoardId,
  activePageId,
  activePageName,
  initialTab = "catalog",
  getApiUrl,
  onJumpToOccurrence,
  onPageRestored,
  onClose
}) => {
  const [tab, setTab] = useState<"catalog" | "versions">(initialTab);

  // Catalog state
  const [query, setQuery] = useState("");
  const [entries, setEntries] = useState<WorkspaceCatalogEntryDto[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(false);

  // Versions state
  const [versions, setVersions] = useState<PageVersionEntry[]>([]);
  const [versionLabel, setVersionLabel] = useState("");
  const [diffResult, setDiffResult] = useState<PageDiffResponse | null>(null);
  const [loadingVersions, setLoadingVersions] = useState(false);
  const [toolError, setToolError] = useState<string | null>(null);

  const loadCatalog = useCallback(
    async (q = "") => {
      setLoadingCatalog(true);
      try {
        const token = localStorage.getItem("labb_token") || "";
        const res = await fetch(getApiUrl(`/api/workspace/catalog?q=${encodeURIComponent(q)}`), {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.ok) {
          const data = await res.json();
          setEntries(data.entries || []);
        }
      } catch (err) {
        console.error("Kunde inte ladda modellkatalog:", err);
      } finally {
        setLoadingCatalog(false);
      }
    },
    [getApiUrl]
  );

  const loadVersions = useCallback(async () => {
    if (!activeBoardId || !activePageId) return;
    setLoadingVersions(true);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const res = await fetch(
        getApiUrl(`/api/boards/${encodeURIComponent(activeBoardId)}/pages/${encodeURIComponent(activePageId)}/versions`),
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (res.ok) {
        const data = await res.json();
        setVersions(data.versions || []);
      }
    } catch (err) {
      console.error("Kunde inte ladda versionshistorik:", err);
    } finally {
      setLoadingVersions(false);
    }
  }, [activeBoardId, activePageId, getApiUrl]);

  useEffect(() => {
    if (tab === "catalog") void loadCatalog(query);
    else void loadVersions();
  }, [tab, query, loadCatalog, loadVersions]);

  const handleSaveSnapshot = async () => {
    if (!activeBoardId || !activePageId) return;
    try {
      const token = localStorage.getItem("labb_token") || "";
      const res = await fetch(
        getApiUrl(`/api/boards/${encodeURIComponent(activeBoardId)}/pages/${encodeURIComponent(activePageId)}/versions`),
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ label: versionLabel || undefined })
        }
      );
      if (res.ok) {
        setVersionLabel("");
        loadVersions();
      }
    } catch (err) {
      console.error("Kunde inte spara version:", err);
    }
  };

  const handleDiffVersion = async (verNum: number) => {
    if (!activeBoardId || !activePageId) return;
    try {
      const token = localStorage.getItem("labb_token") || "";
      const res = await fetch(
        getApiUrl(
          `/api/boards/${encodeURIComponent(activeBoardId)}/pages/${encodeURIComponent(
            activePageId
          )}/diff?againstVersion=${verNum}`
        ),
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (res.ok) {
        setDiffResult(await res.json());
        setToolError(null);
      } else {
        setToolError(`Kunde inte jämföra version v${verNum} (HTTP ${res.status}).`);
      }
    } catch (err) {
      console.error("[WorkspaceToolsModal] Diff-fel:", err);
      setToolError("Kunde inte hämta versionsjämförelse från servern.");
    }
  };

  const handleRestoreVersion = async (verNum: number) => {
    if (!activeBoardId || !activePageId) return;
    if (!confirm(`Vill du återställa fliken "${activePageName}" till version v${verNum}?`)) return;
    try {
      const token = localStorage.getItem("labb_token") || "";
      const res = await fetch(
        getApiUrl(
          `/api/boards/${encodeURIComponent(activeBoardId)}/pages/${encodeURIComponent(
            activePageId
          )}/versions/${verNum}/restore`
        ),
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` }
        }
      );
      if (res.ok) {
        const data = await res.json();
        setToolError(null);
        if (data.page) onPageRestored(data.page);
        onClose();
      } else {
        setToolError(`Kunde inte återställa version v${verNum} (HTTP ${res.status}).`);
      }
    } catch (err) {
      console.error("[WorkspaceToolsModal] Återställningsfel:", err);
      setToolError("Nätverksfel vid återställning av flikversion.");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-5xl w-full max-h-[86vh] flex flex-col shadow-2xl overflow-hidden text-slate-100">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/60">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setTab("catalog")}
              className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition-all ${
                tab === "catalog" ? "bg-purple-600 text-white" : "bg-slate-900 text-slate-400 hover:text-white"
              }`}
            >
              🗂️ Modellkatalog (Alla tavlor)
            </button>
            <button
              type="button"
              onClick={() => setTab("versions")}
              className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition-all ${
                tab === "versions" ? "bg-purple-600 text-white" : "bg-slate-900 text-slate-400 hover:text-white"
              }`}
            >
              🕒 Versionshistorik & Diff ({activePageName})
            </button>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white px-2.5 py-1 rounded-lg hover:bg-slate-800 font-bold text-sm"
          >
            ✕
          </button>
        </div>

        {toolError && (
          <div role="alert" className="mx-6 mt-3 rounded-lg border border-rose-500/40 bg-rose-950/60 px-3 py-2 text-xs text-rose-200 flex items-center justify-between">
            <span>⚠️ {toolError}</span>
            <button
              type="button"
              onClick={() => setToolError(null)}
              className="text-rose-300 hover:text-white text-[11px] font-bold"
            >
              Stäng
            </button>
          </div>
        )}

        {tab === "catalog" ? (
          <div className="flex-1 flex flex-col overflow-hidden p-6 space-y-4 text-xs">
            <div className="flex gap-2">
              <input
                type="text"
                value={query}
                onChange={e => setQuery(e.target.value)}
                onKeyDown={e => e.key === "Enter" && loadCatalog(query)}
                placeholder="Sök objekt, typ, APM-ID eller rittavlans namn i hela arbetsytan..."
                className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white outline-none focus:border-purple-500"
              />
              <button
                type="button"
                onClick={() => loadCatalog(query)}
                className="px-4 py-2 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-bold"
              >
                Sök
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {loadingCatalog ? (
                <div className="text-center py-10 text-purple-400 font-mono animate-pulse">
                  Indexerar alla rittavlor och flikar...
                </div>
              ) : entries.length === 0 ? (
                <div className="text-center py-10 text-slate-500">Inga objekt hittades.</div>
              ) : (
                entries.map(item => (
                  <div
                    key={item.canonicalKey}
                    className="p-3 rounded-xl bg-slate-950/90 border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-2"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-extrabold text-white text-sm">{item.name}</span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 font-mono text-[9px]">
                          {item.objectType}
                        </span>
                        {item.apmId && (
                          <span className="px-1.5 py-0.5 rounded bg-purple-950 text-purple-300 border border-purple-500/40 font-mono text-[9px]">
                            APM: {item.apmId}
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-500 mt-0.5">
                        Förekommer på {item.occurrencesCount} flik(ar)
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {(item.occurrences || []).map((occ, idx: number) => (
                        <button
                          key={`${occ.boardId}-${occ.pageId}-${occ.nodeId}-${idx}`}
                          type="button"
                          onClick={() => {
                            onJumpToOccurrence(occ.boardId, occ.pageId, occ.nodeId);
                            onClose();
                          }}
                          className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-purple-950/60 border border-slate-700 hover:border-purple-500 text-slate-200 text-[10px] font-semibold transition-all"
                          title="Klicka för att öppna tavlan/fliken och fokusera noden"
                        >
                          ↗ {occ.boardName} › {occ.pageName}
                        </button>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : (
          <div className="flex-1 flex flex-col overflow-hidden p-6 space-y-4 text-xs">
            <div className="flex gap-2 bg-slate-950 p-3 rounded-xl border border-slate-800">
              <input
                type="text"
                value={versionLabel}
                onChange={e => setVersionLabel(e.target.value)}
                placeholder={`Namnge ögonblicksbild för "${activePageName}" (t.ex. Före arkitekturråd)...`}
                className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-white outline-none focus:border-purple-500"
              />
              <button
                type="button"
                onClick={handleSaveSnapshot}
                className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold"
              >
                + Spara Version
              </button>
            </div>

            {diffResult && (
              <div className="p-3.5 rounded-xl bg-slate-950 border border-purple-500/40 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-purple-300">
                    Diff: {diffResult.fromLabel} → Nuvarande flik ({diffResult.toLabel})
                  </span>
                  <button onClick={() => setDiffResult(null)} className="text-slate-400 hover:text-white">
                    ✕
                  </button>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-5 gap-2 text-[10px] font-mono">
                  <span className="text-emerald-400">+ Nya noder: {diffResult.addedNodes?.length || 0}</span>
                  <span className="text-rose-400">− Borttagna noder: {diffResult.removedNodes?.length || 0}</span>
                  <span className="text-amber-300">~ Ändrade noder: {diffResult.modifiedNodes?.length || 0}</span>
                  <span className="text-sky-300">+ Nya pilar: {diffResult.addedEdges?.length || 0}</span>
                  <span className="text-rose-300">− Borttagna pilar: {diffResult.removedEdges?.length || 0}</span>
                </div>
              </div>
            )}

            <div className="flex-1 overflow-y-auto space-y-2">
              {loadingVersions ? (
                <div className="text-center py-8 text-purple-400 font-mono animate-pulse">Hämtar versioner...</div>
              ) : versions.length === 0 ? (
                <div className="text-center py-8 text-slate-500">
                  Inga sparade versioner för denna flik ännu. Spara en ögonblicksbild ovan!
                </div>
              ) : (
                versions.map(v => (
                  <div
                    key={v.id}
                    className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="font-bold text-white">
                        v{v.versionNumber} — {v.label}
                      </div>
                      <div className="text-[10px] text-slate-500 font-mono">
                        {new Date(v.savedAt).toLocaleString("sv-SE")} • {v.savedBy} • {v.nodesCount} noder, {v.edgesCount} pilar
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleDiffVersion(v.versionNumber)}
                        className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-sky-300 font-bold text-[10px]"
                      >
                        Visa Diff
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRestoreVersion(v.versionNumber)}
                        className="px-2.5 py-1 rounded bg-purple-700 hover:bg-purple-600 text-white font-bold text-[10px]"
                      >
                        Återställ
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
