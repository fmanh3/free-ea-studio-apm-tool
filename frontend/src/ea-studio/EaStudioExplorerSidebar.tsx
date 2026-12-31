import { useState } from "react";
import { useAuthPermissions } from "../auth/authPermissionsHook";
import { PanelLeftClose, Plus, Save } from "./eaStudioIconsAndStencils";
import { useEaStudio } from "./useEaStudio";

export interface EaStudioExplorerSidebarProps {
  isLeftSidebarOpen: boolean;
  toggleLeftSidebar: () => void;
}

export function EaStudioExplorerSidebar({
  isLeftSidebarOpen,
  toggleLeftSidebar
}: EaStudioExplorerSidebarProps) {
  const { canWriteStudio } = useAuthPermissions();
  const [leftSidebarTab, setLeftSidebarTab] = useState<"boards" | "apm">("boards");
  const [sidebarSearch, setSidebarSearch] = useState("");
  const { core, collab, storage, lenses } = useEaStudio();
  const { activeBoardId, selectedFolderId, setSelectedFolderId, setSelectedNodeId, setSelectedEdgeId } = core;
  const {
    elementSearch,
    setElementSearch,
    handleTriggerSemanticSearch,
    loadWorkspaceCatalog,
    handleCreateNewFolder,
    handleCreateNewBoard,
    handleCreateSubFolder,
    folders,
    boards,
    handleDragStart,
    handleDropOnFolder,
    handleDropOnRoot,
    handleLoadBoard,
    checkpoints,
    handleSaveCheckpoint,
    handleRestoreCheckpoint
  } = storage;
  const { isApmLoading, apmCatalog, apmCatalogError, loadApmCatalog, handleAddApmReference } = lenses;
  const {
    presenceUsers,
    collabStatus,
    handleRetryCollabConnection: onRetryCollab,
    followingClientId,
    setFollowingClientId
  } = collab;
  // RECURSIVE FOLDER TREE RENDERER (Unlimited nesting depth!)
  const renderFolderTree = (parentId: string | null = null, depth: number = 0) => {
    const currentLevelFolders = folders.filter(f => {
      const pId = f.parentId;
      if (parentId === null) {
        return pId === null || pId === undefined;
      }
      return pId === parentId;
    });

    return currentLevelFolders.map(folder => {
      const folderBoards = boards.filter(b => b.folderId === folder.id && b.name.toLowerCase().includes(sidebarSearch.toLowerCase()));

      return (
        <div
          key={folder.id}
          className="space-y-1.5"
          style={{ paddingLeft: depth > 0 ? "10px" : "0" }}
        >
          {/* Folder Header row (precise drop target & click selection) */}
          <div
            draggable={canWriteStudio}
            onDragStart={(e) => {
              if (canWriteStudio) handleDragStart(e, "folder", folder.id);
            }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              if (canWriteStudio) handleDropOnFolder(e, folder.id);
            }}
            onClick={(e) => {
              e.stopPropagation();
              setSelectedFolderId(folder.id);
              setSelectedNodeId(null);
              setSelectedEdgeId(null);
            }}
            className={`flex justify-between items-center text-xs font-extrabold px-2 py-1.5 rounded border cursor-grab active:cursor-grabbing group transition-all ${
              selectedFolderId === folder.id
                ? "bg-purple-950/30 border-purple-500 text-purple-300 shadow"
                : "text-slate-300 bg-slate-950/40 hover:bg-slate-950/80 border-slate-800/40 hover:border-purple-500/50"
            }`}
          >
            <span className="flex items-center gap-1.5 select-none text-slate-300 pointer-events-none">
              📁 {folder.name}
            </span>
            <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
              <button
                type="button"
                disabled={!canWriteStudio}
                onClick={() => handleCreateNewBoard(folder.id)}
                className="text-[8px] bg-slate-900 hover:bg-slate-850 disabled:opacity-40 text-slate-400 hover:text-white px-1.5 py-0.5 rounded font-bold border border-slate-800"
                title="Skapa ny board i mappen"
              >
                + Board
              </button>
              <button
                type="button"
                disabled={!canWriteStudio}
                onClick={() => handleCreateSubFolder(folder.id, folder.name)}
                className="text-[8px] bg-slate-900 hover:bg-slate-850 disabled:opacity-40 text-slate-400 hover:text-white px-1.5 py-0.5 rounded font-bold border border-slate-800"
                title="Skapa undermapp"
              >
                + Mapp
              </button>
            </div>
          </div>

          {/* Boards inside folder */}
          <div className="pl-3 border-l border-slate-800/60 space-y-1">
            {folderBoards.map(board => (
              <div
                key={board.id}
                draggable={canWriteStudio}
                onDragStart={(e) => {
                  if (canWriteStudio) handleDragStart(e, "board", board.id);
                }}
                onClick={() => handleLoadBoard(board.id)}
                className={`flex justify-between items-center text-xs p-1.5 rounded cursor-grab active:cursor-grabbing group transition-all ${
                  activeBoardId === board.id
                    ? "bg-purple-950/20 text-purple-300 border border-purple-500/25 font-bold"
                    : "text-slate-400 hover:bg-slate-950 hover:text-slate-200"
                }`}
              >
                <span className="truncate select-none">📄 {board.name}</span>
                <span className="text-[8px] bg-slate-950 px-1 py-0.5 rounded font-mono border border-slate-800 text-slate-600 group-hover:text-purple-400 font-bold select-none">
                  {board.pageCount || 1} sidor
                </span>
              </div>
            ))}

            {/* Recursive rendering of child folders */}
            {renderFolderTree(folder.id, depth + 1)}
          </div>
        </div>
      );
    });
  };

  return (
    <aside className={`bg-slate-900 border-r border-slate-800 flex flex-col justify-between overflow-hidden transition-all duration-300 ease-in-out shrink-0 ${
      isLeftSidebarOpen ? "w-80" : "w-0 border-r-0"
    }`}>
      {/* Toggle between "Rittavlor (Explorer)" and "APM Katalog-referenser" + Collapse button */}
      <div className="p-3 border-b border-slate-800 flex items-center gap-1.5 bg-slate-950">
        <div className="flex flex-1 gap-1 min-w-0">
          <button
            onClick={() => setLeftSidebarTab("boards")}
            className={`flex-1 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-all border truncate ${
              leftSidebarTab === "boards"
                ? "bg-purple-600 text-white border-purple-500 shadow"
                : "bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200"
            }`}
          >
            Rittavlor
          </button>
          <button
            onClick={() => setLeftSidebarTab("apm")}
            className={`flex-1 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-all border truncate ${
              leftSidebarTab === "apm"
                ? "bg-purple-600 text-white border-purple-500 shadow"
                : "bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200"
            }`}
          >
            APM-Faktabas
          </button>
        </div>
        <button
          onClick={toggleLeftSidebar}
          title="Dölj katalogpanel (Kortkommando: B)"
          className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors border border-slate-800 shrink-0"
        >
          <PanelLeftClose />
        </button>
      </div>

      {/* TAB CONTENT 1: BOARDS & FOLDERS EXPLORER */}
      {leftSidebarTab === "boards" ? (
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <div className="border-b border-slate-800/80 pb-2">
            <span className="text-[10px] text-purple-400 font-bold uppercase tracking-wider block">Workspace Directory</span>
            <h3 className="text-xs font-extrabold text-white">Domäner & Whiteboards</h3>
            <p className="text-[10px] text-slate-500 mt-1 leading-relaxed">
              Strukturera och sök bland hundratals arkitektur-boards fördelat på domäner.
            </p>
          </div>

          {/* Sök rittavlor efter namn */}
          <div className="space-y-1.5">
            <input
              type="text"
              placeholder="🔍 Sök boards..."
              value={sidebarSearch}
              onChange={e => setSidebarSearch(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-xs text-white outline-none focus:border-purple-500"
            />
          </div>

          {/* SEMANTISK SÖKNING: Sök rittavlor som innehåller ett specifikt element */}
          <div className="bg-slate-950/80 p-3 rounded-xl border border-slate-800/60 space-y-2 border-l-4 border-l-purple-500">
            <span className="text-[9px] font-bold text-purple-300 uppercase tracking-widest block">Traversera ritsystemet (Grafsök)</span>
            <p className="text-[8.5px] text-slate-500 leading-normal">
              Sök efter en APM-tillgång (t.ex. <b>CRM Core</b>) för att hitta varenda whiteboard där den ritas ut just nu:
            </p>
            <div className="flex gap-1.5">
              <input
                type="text"
                placeholder="ex: CRM Core..."
                value={elementSearch}
                onChange={e => setElementSearch(e.target.value)}
                onKeyDown={e => e.key === "Enter" && handleTriggerSemanticSearch()}
                className="flex-1 bg-slate-900 border border-slate-800 rounded px-2 py-1 text-[10px] text-white outline-none focus:border-purple-500 font-bold"
              />
              <button
                onClick={handleTriggerSemanticSearch}
                className="bg-purple-600 hover:bg-purple-500 text-white font-bold px-2 py-1 rounded text-[10px] transition-colors"
              >
                Sök
              </button>
            </div>
            {elementSearch && (
              <button
                onClick={() => {
                  setElementSearch("");
                  void loadWorkspaceCatalog("");
                }}
                className="text-[8px] text-slate-400 hover:text-rose-400 block font-bold transition-colors"
              >
                Rensa sökfilter
              </button>
            )}
          </div>

          {/* Directory Controls: Create folder/board */}
          <div className="flex gap-2 text-[10px] font-bold">
            <button
              type="button"
              disabled={!canWriteStudio}
              onClick={handleCreateNewFolder}
              className="flex-1 bg-slate-950 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed border border-slate-800 text-slate-300 py-1.5 rounded-lg transition-colors flex items-center justify-center gap-1"
            >
              <Plus /> Ny Domän-mapp
            </button>
            <button
              type="button"
              disabled={!canWriteStudio}
              onClick={() => handleCreateNewBoard(null)}
              className="flex-1 bg-purple-600/80 hover:bg-purple-600 disabled:opacity-40 disabled:cursor-not-allowed text-white py-1.5 rounded-lg transition-colors flex items-center justify-center gap-1"
            >
              <Plus /> Ny Rittavla
            </button>
          </div>

          {/* Tree Folder/Board Structure (Hierarchical and Recursive Drag & Drop!) */}
          <div
            className="space-y-3 pt-2 min-h-[250px] border border-dashed border-slate-800/40 rounded-xl p-2 bg-slate-950/20"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              if (canWriteStudio) handleDropOnRoot(e);
            }}
            title="Dra hit boards eller domäner för att flytta ut dem till rot-nivån"
          >
            {renderFolderTree(null)}

            {/* Boards that are NOT in folders (Unsorted) */}
            <div className="space-y-1.5 border-t border-slate-800/50 pt-3">
              <span className="text-[9px] text-slate-500 uppercase font-black block tracking-widest select-none">Osorterade boards</span>
              <div className="space-y-1">
                {boards.filter(b => !b.folderId && b.name.toLowerCase().includes(sidebarSearch.toLowerCase())).map(board => (
                  <div
                    key={board.id}
                    draggable={canWriteStudio}
                    onDragStart={(e) => {
                      if (canWriteStudio) handleDragStart(e, "board", board.id);
                    }}
                    onClick={() => handleLoadBoard(board.id)}
                    className={`flex justify-between items-center text-xs p-1.5 rounded cursor-grab active:cursor-grabbing group transition-all ${
                      activeBoardId === board.id
                        ? "bg-purple-950/20 text-purple-300 border border-purple-500/25 font-bold"
                        : "text-slate-400 hover:bg-slate-950 hover:text-slate-200"
                    }`}
                  >
                    <span className="truncate">📄 {board.name}</span>
                    <span className="text-[8px] bg-slate-950 px-1 py-0.5 rounded font-mono border border-slate-800 text-slate-600 group-hover:text-purple-400 font-bold select-none">
                      {board.pageCount || 1} sidor
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* TAB CONTENT 2: APM LIVE REFERENCE PALETTE (Original code conserved) */
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <div className="border-b border-slate-800 pb-2">
            <span className="text-[10px] text-purple-400 font-bold uppercase tracking-wider block">Fakta-referenser</span>
            <h3 className="text-xs font-extrabold text-white">APM Lens Katalog</h3>
            <p className="text-[10px] text-slate-500 mt-1">Klicka på tillgångar från APM för att placera dem som live-referenser på din process-whiteboard.</p>
          </div>

          {/* List of APM items */}
          <div className="space-y-2">
            {isApmLoading && (
              <div className="text-[10px] text-purple-400 font-mono animate-pulse p-2">
                Hämtar live-katalog från graf...
              </div>
            )}
            {apmCatalogError && (
              <div role="alert" className="p-3 rounded-lg bg-rose-950/70 border border-rose-500/50 text-rose-100 text-[11px] space-y-2">
                <div className="font-semibold">⚠️ {apmCatalogError}</div>
                <button
                  type="button"
                  onClick={() => void loadApmCatalog()}
                  className="px-2.5 py-1 rounded bg-rose-700 hover:bg-rose-600 text-white font-bold text-[10px] uppercase tracking-wider"
                >
                  Försök igen
                </button>
              </div>
            )}
            {!isApmLoading && !apmCatalogError && apmCatalog.length === 0 && (
              <div className="text-[10px] text-slate-500 italic p-2 border border-slate-800/70 rounded-lg bg-slate-950/40">
                Inga registrerade objekt i APM-katalogen.
              </div>
            )}
            {apmCatalog.map(item => (
              <div
                key={item.id}
                onClick={() => {
                  if (canWriteStudio) handleAddApmReference(item);
                }}
                className={`bg-slate-950 p-3 rounded-lg border border-slate-800/80 transition-all flex justify-between items-center group ${
                  canWriteStudio ? "hover:bg-slate-800/80 hover:border-purple-500/50 cursor-pointer" : "opacity-60 cursor-not-allowed"
                }`}
              >
                <div className="flex flex-col">
                  <span className="text-xs font-bold text-slate-200 group-hover:text-purple-300">{item.name}</span>
                  <span className="text-[9px] text-slate-500 font-mono mt-0.5">
                    {item.type}{item.tempo !== undefined ? ` • \u03C4=${item.tempo}m` : ""}
                  </span>
                </div>
                <div className="bg-slate-900 group-hover:bg-purple-600 px-1.5 py-1 rounded text-slate-400 group-hover:text-white transition-colors">
                  <Plus />
                </div>
              </div>
            ))}
          </div>

          {/* Milestone snapshots */}
          <div className="border-t border-slate-800 pt-4 space-y-3">
            <div className="flex justify-between items-center">
              <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">Milstolpar & Versioner</span>
              <button
                type="button"
                disabled={!canWriteStudio}
                onClick={handleSaveCheckpoint}
                className="text-purple-400 hover:text-purple-300 disabled:opacity-40 text-[10px] font-bold flex items-center gap-0.5"
              >
                <Save /> checkpoint
              </button>
            </div>

            <div className="space-y-1.5 max-h-[140px] overflow-y-auto">
              {checkpoints.map(cp => (
                <div
                  key={cp.id}
                  onClick={() => {
                    if (canWriteStudio) handleRestoreCheckpoint(cp);
                  }}
                  className="bg-slate-950 hover:bg-slate-850 p-2.5 rounded border border-slate-800/60 text-[11px] flex justify-between items-center cursor-pointer transition-colors"
                  title={cp.nodes ? "Klicka för att återställa denna milstolpe" : undefined}
                >
                  <div>
                    <span className="font-semibold text-slate-300 block">{cp.name}</span>
                    <span className="text-[9px] text-slate-500 font-mono">{cp.timestamp} • {cp.nodeCount} noder</span>
                  </div>
                  <span className="text-[8px] bg-slate-900 px-1.5 py-0.5 rounded font-bold border border-slate-800/50 text-slate-500 hover:text-purple-300">
                    {cp.nodes ? "ÅTERSTÄLL" : "FRUSEN"}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Multi-user workshop status indicator (Yjs Realtime Presence) */}
      <div className="p-4 border-t border-slate-800 bg-slate-950/80">
        <div className="flex justify-between items-center text-[10px] uppercase font-bold text-slate-500 mb-2">
          <span>Deltagare online (Yjs)</span>
          <span className="flex items-center gap-1.5">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                collabStatus === "synced"
                  ? "bg-emerald-500 animate-pulse"
                  : collabStatus === "connecting" || collabStatus === "disconnected"
                    ? "bg-amber-400 animate-pulse"
                    : "bg-rose-500"
              }`}
            />
            <span
              className={`text-[9px] ${
                collabStatus === "synced"
                  ? "text-emerald-400"
                  : collabStatus === "connecting" || collabStatus === "disconnected"
                    ? "text-amber-300"
                    : "text-rose-400"
              }`}
            >
              {collabStatus === "synced"
                ? "Live"
                : collabStatus === "connecting"
                  ? "Ansluter…"
                  : collabStatus === "disconnected"
                    ? "Frånkopplad"
                    : collabStatus === "unavailable"
                      ? "503 Avbrott"
                      : "Nekad (4401)"}
            </span>
          </span>
        </div>
        {collabStatus !== "synced" && (
          <div className="mb-2 flex items-center justify-between gap-2 rounded border border-amber-500/30 bg-amber-950/30 px-2 py-1 text-[9px] text-amber-200">
            <span>Ej synkad mot rummet</span>
            <button
              type="button"
              onClick={onRetryCollab}
              className="font-bold underline hover:text-white cursor-pointer"
            >
              Återanslut
            </button>
          </div>
        )}
        <div className="flex gap-2 flex-wrap">
          {presenceUsers.length === 0 ? (
            <span className="text-[9px] text-slate-500 italic">Ingen ansluten</span>
          ) : (
            presenceUsers.map((u, idx) => {
              const isFollowing = u.clientId !== undefined && followingClientId === u.clientId;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    if (u.clientId === undefined) return;
                    setFollowingClientId(prev => (prev === u.clientId ? null : u.clientId!));
                  }}
                  title="Klicka för att följa deltagarens vy i realtid (Följ deltagare)"
                  className={`text-[9px] px-2 py-0.5 rounded-full border transition-all cursor-pointer ${
                    isFollowing
                      ? "bg-purple-600 text-white border-purple-400 ring-2 ring-purple-500/40"
                      : `bg-slate-900 ${u.color || "text-slate-400 border-slate-850"}`
                  }`}
                >
                  {isFollowing ? "👁️ Följer: " : ""}{u.name}
                </button>
              );
            })
          )}
        </div>
      </div>
    </aside>
  );
}
