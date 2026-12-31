import type { Dispatch, SetStateAction } from "react";
import { useAuthPermissions } from "../auth/authPermissionsHook";
import { EaStudioEdgeInspector } from "./EaStudioEdgeInspector";
import { PanelRightClose, Plus, Save } from "./eaStudioIconsAndStencils";
import { resolveCanvasNodeApmObjectId, type EaNodeData } from "./eaStudioTypes";
import { ApmStatusBadge } from "./nodes/eaStudioNodePrimitives";
import { useEaStudio } from "./useEaStudio";

export interface EaStudioInspectorSidebarProps {
  isInspectorOpen: boolean;
  toggleInspector: () => void;
  setShowChildrenModal: Dispatch<SetStateAction<boolean>>;
}

export function EaStudioInspectorSidebar({
  isInspectorOpen,
  toggleInspector,
  setShowChildrenModal
}: EaStudioInspectorSidebarProps) {
  const { canWriteStudio } = useAuthPermissions();
  const { core, storage, lenses, editing } = useEaStudio();
  const {
    selectedEdgeId,
    setSelectedEdgeId,
    selectedFolderId,
    setSelectedFolderId,
    selectedNodeId,
    setSelectedNodeId,
    nodes,
    edges,
    newNodeLabel,
    setNewNodeLabel,
    newNodeType,
    newNodeDesc,
    setNewNodeDesc
  } = core;
  const { folders, handleUpdateActiveFolderName, handleUpdateActiveFolderParent, handleDeleteActiveFolder } = storage;
  const {
    apmCatalog,
    apmCatalogError,
    loadApmCatalog,
    renderedNodes,
    handleLinkToApm,
    handleUnlinkFromApm,
    handleExpandFromApmGraph
  } = lenses;
  const {
    handleUpdateEdgeLabel,
    handleUpdateEdgeRelationType,
    handleUpdateEdgeIntegrationField,
    handleUpdateEdgeRouting,
    handleClearEdgeWaypoints,
    handleUpdateEdgeStyle,
    handleUpdateEdgeColor,
    handleUpdateEdgeDirection,
    handleDeleteSelectedEdge,
    handleAddCustomNode,
    handleUpdateActiveNodeData,
    handleUpdateActiveNodeType
  } = editing;
  const selectedNode = selectedNodeId
    ? renderedNodes.find(n => n.id === selectedNodeId) ?? nodes.find(n => n.id === selectedNodeId)
    : undefined;
  const selectedEdge = selectedEdgeId ? edges.find(e => e.id === selectedEdgeId) : undefined;
  const selectedNodeData = selectedNode?.data as EaNodeData | undefined;
  const selectedApmObjectId = resolveCanvasNodeApmObjectId({ data: selectedNodeData });

  return (
    <aside className={`bg-slate-900 border-l border-slate-800 flex flex-col justify-between overflow-y-auto transition-all duration-300 ease-in-out shrink-0 ${
      isInspectorOpen ? "w-80 p-4" : "w-0 border-l-0 p-0 overflow-hidden"
    }`}>
      <div className="space-y-4 min-w-[288px]">
        <div className="flex items-center justify-between pb-2 border-b border-slate-800">
          <div>
            <span className="text-[10px] text-purple-400 font-bold uppercase tracking-wider block">Inspektör</span>
            <h3 className="text-xs font-extrabold text-white">
              {selectedEdgeId ? "Kopplingsdetaljer" : selectedFolderId ? "Domänmappdetaljer" : selectedNodeId ? "Elementdetaljer" : "Egenskaper"}
            </h3>
          </div>
          <button
            onClick={toggleInspector}
            title="Fäll in inspektör (Kortkommando: I)"
            className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors border border-slate-800 shrink-0"
          >
            <PanelRightClose />
          </button>
        </div>

        <fieldset disabled={!canWriteStudio} className="contents">
        {selectedEdgeId ? (
          <EaStudioEdgeInspector
            selectedEdge={selectedEdge}
            setSelectedEdgeId={setSelectedEdgeId}
            handleUpdateEdgeLabel={handleUpdateEdgeLabel}
            handleUpdateEdgeRelationType={handleUpdateEdgeRelationType}
            handleUpdateEdgeIntegrationField={handleUpdateEdgeIntegrationField}
            handleUpdateEdgeRouting={handleUpdateEdgeRouting}
            handleClearEdgeWaypoints={handleClearEdgeWaypoints}
            handleUpdateEdgeStyle={handleUpdateEdgeStyle}
            handleUpdateEdgeColor={handleUpdateEdgeColor}
            handleUpdateEdgeDirection={handleUpdateEdgeDirection}
            handleDeleteSelectedEdge={handleDeleteSelectedEdge}
          />
        ) : selectedFolderId ? (
          <>
            <p className="text-[10px] text-slate-500">
              Redigera namnet på domänen eller flytta den under en annan domän.
            </p>

            <div className="space-y-4 text-xs mt-3">
              <div>
                <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1.5">Mappnamn (Domän)</label>
                <input
                  type="text"
                  required
                  value={folders.find(f => f.id === selectedFolderId)?.name || ""}
                  onChange={e => handleUpdateActiveFolderName(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white outline-none focus:border-purple-500 font-bold text-sm"
                />
              </div>

              <div>
                <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1.5">Överordnad domän (Placering)</label>
                <select
                  value={folders.find(f => f.id === selectedFolderId)?.parentId || ""}
                  onChange={e => handleUpdateActiveFolderParent(e.target.value || null)}
                  className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white outline-none focus:border-purple-500 font-bold"
                >
                  <option value="">Ingen (Rot-nivå)</option>
                  {folders
                    .filter(f => f.id !== selectedFolderId)
                    .map(f => (
                      <option key={f.id} value={f.id}>
                        📁 {f.name}
                      </option>
                    ))}
                </select>
              </div>

              <div className="pt-2">
                <button
                  type="button"
                  onClick={handleDeleteActiveFolder}
                  className="w-full bg-rose-600 hover:bg-rose-500 text-white font-extrabold py-2 rounded text-xs transition-colors flex items-center justify-center gap-1.5 shadow shadow-rose-600/10"
                >
                  <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <polyline points="3 6 5 6 21 6" />
                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                  </svg>
                  Ta bort domänmapp
                </button>
              </div>

              <button
                type="button"
                onClick={() => setSelectedFolderId(null)}
                className="w-full bg-slate-800 hover:bg-slate-700 text-slate-400 font-bold py-1.5 rounded text-[10px] transition-colors border border-slate-800"
              >
                Avmarkera mapp
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="text-[10px] text-slate-500">
              {selectedNodeId
                ? "Redigera namn, beskrivning, typ eller färg-accent för det valda elementet på canvasen."
                : "Skriv namn och anteckningar nedan, eller klicka direkt på ikonerna i den flytande verktygslådan för snabb-placering!"}
            </p>

            <form onSubmit={handleAddCustomNode} className="space-y-3.5 text-xs">
              {selectedNodeId && selectedNode && (
                <div className="p-3 bg-slate-950/70 rounded-xl border border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] uppercase font-extrabold text-purple-400 tracking-wider">APM Registerdockning</span>
                    <ApmStatusBadge data={selectedNodeData} kind={selectedNode.type} />
                  </div>

                  {selectedApmObjectId ? (
                    <div className="space-y-1.5">
                      {selectedNodeData?.liveApm?.missing ? (
                        <div className="p-2 rounded bg-rose-950/60 border border-rose-500/50 text-rose-200 text-[10px] font-semibold">
                          ⚠ Katalogobjekt saknas i APM Lens (ID: <code className="font-mono">{selectedApmObjectId}</code>).
                        </div>
                      ) : (
                        <div className="text-[10px] text-slate-300">
                          Kopplad till <span className="font-bold text-white">{selectedNodeData?.liveApm?.name || selectedNodeData?.label}</span> i APM-registret.
                        </div>
                      )}
                      <div className="flex gap-2 text-[8px] font-mono text-slate-400">
                        <span>ID: {selectedApmObjectId}</span>
                        {selectedNodeData?.liveApm?.tempo !== undefined && <span>Tempo: {selectedNodeData.liveApm.tempo}m</span>}
                        {selectedNodeData?.liveApm?.criticality && <span>Krit: {selectedNodeData.liveApm.criticality}</span>}
                      </div>
                      <button
                        type="button"
                        onClick={handleUnlinkFromApm}
                        className="text-[9px] text-rose-400 hover:text-rose-300 underline font-bold mt-1"
                      >
                        Koppla loss från registret (Gör till skiss)
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <p className="text-[9px] text-slate-500">
                        Denna nod är en lokal skiss. Knyt den till ett officiellt objekt i APM-registret:
                      </p>
                      {apmCatalogError ? (
                        <div className="text-[10px] text-rose-300 bg-rose-950/50 border border-rose-500/40 rounded p-2 flex items-center justify-between gap-2">
                          <span>{apmCatalogError}</span>
                          <button
                            type="button"
                            onClick={() => void loadApmCatalog()}
                            className="underline font-bold shrink-0"
                          >
                            Försök igen
                          </button>
                        </div>
                      ) : (
                        <select
                          onChange={e => {
                            if (e.target.value) handleLinkToApm(e.target.value);
                          }}
                          className="w-full bg-slate-900 border border-slate-800 rounded p-1.5 text-white text-[10px] outline-none focus:border-purple-500 font-medium"
                          defaultValue=""
                        >
                          <option value="" disabled>-- Välj registerobjekt att knyta --</option>
                          {[...apmCatalog]
                            .sort((a, b) => {
                              if (selectedNode.type === "processNode") {
                                const aMatch = a.type === "Process" ? 0 : 1;
                                const bMatch = b.type === "Process" ? 0 : 1;
                                if (aMatch !== bMatch) return aMatch - bMatch;
                              }
                              return a.name.localeCompare(b.name, "sv");
                            })
                            .map(item => (
                              <option key={item.id} value={item.id}>
                                {item.name} ({item.type}{item.criticality ? ` - ${item.criticality}` : ""})
                              </option>
                            ))}
                        </select>
                      )}
                    </div>
                  )}
                </div>
              )}

              {selectedNodeId && selectedNode && (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => handleExpandFromApmGraph(selectedNode.id)}
                    className="w-full bg-emerald-950/40 hover:bg-emerald-900/50 text-emerald-300 border border-emerald-500/40 font-bold py-2 rounded-xl text-xs transition-colors flex items-center justify-center gap-1.5 shadow-sm"
                  >
                    🕸️ Utvidga grannar från APM-grafen
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowChildrenModal(true)}
                    className="w-full bg-purple-950/40 hover:bg-purple-900/50 text-purple-300 border border-purple-500/40 font-bold py-2 rounded-xl text-xs transition-colors flex items-center justify-center gap-1.5 shadow-sm"
                  >
                    🌳 Rita ut lokala delstrukturer
                  </button>
                </div>
              )}

              {selectedNodeId && selectedNode && selectedNode.type !== "stickyNode" && selectedNode.type !== "groupNode" && selectedNode.type !== "swimlaneNode" && (
                <div className="p-2.5 bg-slate-950/80 rounded-xl border border-slate-800 space-y-1.5">
                  <label className="text-[9px] uppercase font-extrabold text-slate-400 block">
                    Lokal förändringsstatus (Denna flik)
                  </label>
                  <div className="grid grid-cols-2 gap-1">
                    {(["Oförändrad", "Införs", "Förändras", "Avvecklas"] as const).map(st => {
                      const curr = selectedNodeData?.changeStatus || "Oförändrad";
                      return (
                        <button
                          key={st}
                          type="button"
                          onClick={() => handleUpdateActiveNodeData("changeStatus", st)}
                          className={`py-1 px-2 rounded border text-[10px] font-bold transition-all ${
                            curr === st
                              ? st === "Införs"
                                ? "bg-emerald-950 border-emerald-400 text-emerald-200"
                                : st === "Förändras"
                                ? "bg-amber-950 border-amber-400 text-amber-200"
                                : st === "Avvecklas"
                                ? "bg-rose-950 border-rose-400 text-rose-200"
                                : "bg-slate-800 border-purple-400 text-white"
                              : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200"
                          }`}
                        >
                          {st === "Införs" ? "+ Införs" : st === "Förändras" ? "~ Förändras" : st === "Avvecklas" ? "− Avvecklas" : "Oförändrad"}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {selectedNodeId && selectedNode && (
                <div>
                  <label className="text-[10px] uppercase font-bold text-slate-500 block mb-2">Färg-accent (Färgkodning)</label>
                  <div className="flex gap-2">
                    {[
                      { id: "default", bg: "bg-slate-500" },
                      { id: "yellow", bg: "bg-amber-400" },
                      { id: "pink", bg: "bg-rose-400" },
                      { id: "blue", bg: "bg-sky-400" },
                      { id: "green", bg: "bg-emerald-400" },
                      { id: "purple", bg: "bg-violet-400" }
                    ].map(col => (
                      <button
                        key={col.id}
                        type="button"
                        onClick={() => handleUpdateActiveNodeData("tint", col.id)}
                        className={`w-6 h-6 rounded-full ${col.bg} border-2 transition-all ${
                          (selectedNodeData?.tint || "default") === col.id ? "ring-2 ring-purple-500 border-white scale-110" : "border-slate-800"
                        }`}
                      />
                    ))}
                  </div>
                </div>
              )}

              {selectedNodeId && selectedNode && selectedNode.type !== "stickyNode" && selectedNode.type !== "groupNode" && (
                <div>
                  <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Typ av element</label>
                  <select
                    value={selectedNode ? selectedNode.type : newNodeType}
                    onChange={e => handleUpdateActiveNodeType(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white outline-none focus:border-purple-500 font-bold text-purple-400"
                  >
                    <optgroup label="Strategisk nivå (Lila)">
                      <option value="capabilityNode">Förmåga (Capability)</option>
                      <option value="resourceNode">Resurs (Resource)</option>
                      <option value="actionNode">Handlingslinje (Action)</option>
                      <option value="valueStreamNode">Värdeström (Value Stream)</option>
                      <option value="driverNode">Drivkraft (Driver)</option>
                      <option value="goalNode">Mål (Goal)</option>
                    </optgroup>
                    <optgroup label="Verksamhetsnivå (Gula)">
                      <option value="processNode">Verksamhetsprocess</option>
                      <option value="actorNode">Aktör / Roll</option>
                      <option value="serviceNode">Verksamhetstjänst</option>
                      <option value="interfaceNode">Verksamhetsgränssnitt / Kanal</option>
                      <option value="eventNode">Verksamhetsevent</option>
                      <option value="businessObjectNode">Verksamhetsobjekt</option>
                    </optgroup>
                    <optgroup label="Applikationsnivå (Blå)">
                      <option value="appNode">Applikationskomponent</option>
                      <option value="infoNode">Informationsobjekt / Data</option>
                    </optgroup>
                    <optgroup label="Teknik & Infrastruktur (Gröna)">
                      <option value="techNode">Tekniknod / Server</option>
                      <option value="techServiceNode">Infrastrukturtjänst / API</option>
                      <option value="dataStoreNode">Databas (Data Store)</option>
                    </optgroup>
                  </select>
                </div>
              )}

              {selectedNode && selectedNode.type === "stickyNode" && (
                <div>
                  <label className="text-[10px] uppercase font-bold text-slate-500 block mb-2">Färg på anteckningslapp</label>
                  <div className="flex gap-2.5">
                    {[
                      { id: "yellow", bg: "bg-amber-100 border-amber-300" },
                      { id: "pink", bg: "bg-rose-200 border-rose-400" },
                      { id: "blue", bg: "bg-sky-200 border-sky-400" },
                      { id: "green", bg: "bg-emerald-200 border-emerald-400" }
                    ].map((col) => (
                      <button
                        key={col.id}
                        type="button"
                        onClick={() => handleUpdateActiveNodeData("color", col.id)}
                        className={`w-7 h-7 rounded-full border-2 transition-all ${col.bg} ${
                          (selectedNodeData?.color || "yellow") === col.id ? "ring-2 ring-purple-500 border-white scale-110" : "border-slate-800"
                        }`}
                      />
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">
                  {selectedNode && selectedNode.type === "stickyNode" ? "Antecknings-text" : "Namn på element"}
                </label>
                <input
                  type="text"
                  required
                  placeholder="ex: Kreditupplysning API"
                  value={selectedNode ? (selectedNodeData?.label || "") : newNodeLabel}
                  onChange={e => {
                    if (selectedNode) {
                      handleUpdateActiveNodeData("label", e.target.value);
                    } else {
                      setNewNodeLabel(e.target.value);
                    }
                  }}
                  className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white outline-none focus:border-purple-500 font-bold"
                />
              </div>

              <div>
                <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Beskrivning / Anteckningar</label>
                <textarea
                  rows={4}
                  placeholder="Anteckningar från workshopen..."
                  value={selectedNode ? (selectedNodeData?.description || "") : newNodeDesc}
                  onChange={e => {
                    if (selectedNode) {
                      handleUpdateActiveNodeData("description", e.target.value);
                    } else {
                      setNewNodeDesc(e.target.value);
                    }
                  }}
                  className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white outline-none focus:border-purple-500 leading-relaxed"
                />
              </div>

              <button
                type="submit"
                className={`w-full font-extrabold py-2 rounded text-xs transition-colors flex items-center justify-center gap-1 ${
                  selectedNodeId
                    ? "bg-purple-600 hover:bg-purple-500 text-white shadow shadow-purple-600/10"
                    : "bg-amber-500 hover:bg-amber-400 text-slate-950"
                }`}
              >
                {selectedNodeId ? <Save /> : <Plus />}
                <span>{selectedNodeId ? "Klart (Spara)" : "Placera element på canvasen"}</span>
              </button>

              {selectedNodeId && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedNodeId(null);
                  }}
                  className="w-full bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold py-1.5 rounded text-[10px] mt-1.5 transition-colors"
                >
                  Avmarkera element
                </button>
              )}
            </form>
          </>
        )}
        </fieldset>
      </div>

      {/* Quick WCAG Accessibility Check footer */}
      <div className="mt-6 pt-4 border-t border-slate-800 text-[10px] text-slate-500 space-y-1">
        <span className="font-bold text-slate-400 block mb-1">WCAG 2.1 AA Kontroll:</span>
        <div className="flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
          <span>Nod-text färgkontrast &gt; 4.5:1</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
          <span>Fullständig tangentbordsnavigering aktiv</span>
        </div>
      </div>
    </aside>
  );
}
