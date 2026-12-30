import { NodeResizer, useReactFlow, type NodeProps } from "reactflow";
import { getBgClass, getHandleColor } from "../eaStudioStyles";
import type { EaNodeData } from "../eaStudioTypes";
import { ApmStatusBadge, MultiSideHandles, StandardNodeResizer } from "./eaStudioNodePrimitives";
import { useNodeLabelUpdater } from "./useNodeLabelUpdater";

// --- BLÅ NODER (Applikationsnivå / Application Layer) ---

// 6. Applikation (App Node - Blue/Teal with Component symbol)
export const AppNode = ({ id, selected, data }: NodeProps<EaNodeData>) => {
  const updateLabel = useNodeLabelUpdater(id);
  const bg = getBgClass(data.tint, "blue", data.activeOverlay, data);
  const handleColor = getHandleColor(data.tint, "blue");
  return (
    <div className={`${bg} border-2 p-3 shadow-md w-full h-full min-w-[140px] min-h-[55px] relative font-sans flex flex-col justify-between`}>
      <StandardNodeResizer isVisible={selected} minWidth={140} minHeight={55} />
      <MultiSideHandles handleColor={handleColor} />
      <div>
        <div className="flex justify-between items-start mb-1.5 select-none gap-1">
          <span className="text-[8px] font-bold text-sky-600 uppercase tracking-widest font-mono font-black">Applikation</span>
          <div className="flex items-center gap-1">
            <ApmStatusBadge data={data} kind="application" />
            <svg className="w-4 h-4 text-sky-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="5" y="5" width="16" height="14" rx="1" />
              <rect x="2" y="8" width="6" height="3" rx="0.5" />
              <rect x="2" y="13" width="6" height="3" rx="0.5" />
            </svg>
          </div>
        </div>
        <input
          type="text"
          value={data.label || ""}
          onChange={(e) => updateLabel(e.target.value)}
          className="text-xs font-black bg-transparent border-none outline-none focus:bg-white/40 rounded px-1 -mx-1 w-full text-slate-900 placeholder-sky-600/60"
          placeholder="Namnge applikation..."
        />
      </div>
      {data.description && <div className="text-[9px] text-slate-500 mt-1 line-clamp-2 leading-relaxed select-none">{data.description}</div>}
    </div>
  );
};

// 7. Informationsobjekt (Info Node - Blue with Document symbol)
export const InfoNode = ({ id, selected, data }: NodeProps<EaNodeData>) => {
  const updateLabel = useNodeLabelUpdater(id);
  const bg = getBgClass(data.tint, "blue", data.activeOverlay, data);
  const handleColor = getHandleColor(data.tint, "blue");
  return (
    <div className={`${bg} border-2 p-3 shadow-md w-full h-full min-w-[140px] min-h-[55px] relative font-sans flex flex-col justify-between`}>
      <StandardNodeResizer isVisible={selected} minWidth={140} minHeight={55} />
      <MultiSideHandles handleColor={handleColor} />
      <div>
        <div className="flex justify-between items-start mb-1.5 select-none gap-1">
          <span className="text-[8px] font-bold text-sky-600 uppercase tracking-widest font-mono font-black">Information</span>
          <div className="flex items-center gap-1">
            <ApmStatusBadge data={data} kind="information" />
            <svg className="w-3.5 h-3.5 text-sky-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <polyline points="14 2 14 8 20 8" />
            </svg>
          </div>
        </div>
        <input
          type="text"
          value={data.label || ""}
          onChange={(e) => updateLabel(e.target.value)}
          className="text-xs font-black bg-transparent border-none outline-none focus:bg-white/40 rounded px-1 -mx-1 w-full text-slate-900 placeholder-sky-600/60"
          placeholder="Namnge information..."
        />
      </div>
      {data.description && <div className="text-[9px] text-slate-500 mt-1 line-clamp-2 leading-relaxed select-none">{data.description}</div>}
    </div>
  );
};

// 27. Applikationstjänst (Application Service - Blue Rounded Pill with plug)
export const AppServiceNode = ({ id, selected, data }: NodeProps<EaNodeData>) => {
  const updateLabel = useNodeLabelUpdater(id);
  const bg = getBgClass(data.tint, "blue", data.activeOverlay, data);
  const handleColor = getHandleColor(data.tint, "blue");
  return (
    <div className={`${bg} border-2 rounded-full p-2 px-3 shadow-md w-full h-full min-w-[140px] min-h-[50px] relative font-sans text-center flex flex-col justify-center`}>
      <StandardNodeResizer isVisible={selected} minWidth={140} minHeight={50} />
      <MultiSideHandles handleColor={handleColor} />
      <div className="flex items-center gap-1.5 justify-center">
        <svg className="w-3.5 h-3.5 text-sky-500 flex-shrink-0 select-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path d="M12 2v6" />
          <path d="m4.93 10.93 4.24 4.24" />
          <path d="M2 12h6" />
          <circle cx="15" cy="15" r="7" />
        </svg>
        <input
          type="text"
          value={data.label || ""}
          onChange={(e) => updateLabel(e.target.value)}
          className="text-xs font-black bg-transparent border-none outline-none focus:bg-white/40 rounded px-1 w-full text-slate-900 text-center placeholder-sky-600/60 font-bold"
          placeholder="Namnge applikationstjänst..."
        />
      </div>
    </div>
  );
};

// 28. Komponent (Component - Blue with Puzzle icon)
export const ComponentNode = ({ id, selected, data }: NodeProps<EaNodeData>) => {
  const updateLabel = useNodeLabelUpdater(id);
  const bg = getBgClass(data.tint, "blue", data.activeOverlay, data);
  const handleColor = getHandleColor(data.tint, "blue");
  return (
    <div className={`${bg} border-2 rounded-lg p-3 shadow-md w-full h-full min-w-[140px] min-h-[55px] relative font-sans flex flex-col justify-between`}>
      <StandardNodeResizer isVisible={selected} minWidth={140} minHeight={55} />
      <MultiSideHandles handleColor={handleColor} />
      <div>
        <div className="flex justify-between items-start mb-1.5 select-none gap-1">
          <span className="text-[8px] font-bold text-sky-600 uppercase tracking-widest font-mono font-black">Komponent</span>
          <div className="flex items-center gap-1">
            <ApmStatusBadge data={data} kind="component" />
            <svg className="w-3.5 h-3.5 text-sky-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <path d="M9 3v18" />
              <path d="M15 9h6" />
              <path d="M15 15h6" />
            </svg>
          </div>
        </div>
        <input
          type="text"
          value={data.label || ""}
          onChange={(e) => updateLabel(e.target.value)}
          className="text-xs font-black bg-transparent border-none outline-none focus:bg-white/40 rounded px-1 -mx-1 w-full text-slate-900 placeholder-sky-600/60"
          placeholder="Namnge komponent..."
        />
      </div>
      {data.description && <div className="text-[9px] text-slate-500 mt-1 line-clamp-2 leading-relaxed select-none">{data.description}</div>}
    </div>
  );
};

// 20. Databas Cylinder (Data Store Node - Blue Cylinder)
export const DataStoreNode = ({ id, selected, data }: NodeProps<EaNodeData>) => {
  const updateLabel = useNodeLabelUpdater(id);
  const bg = getBgClass(data.tint, "blue", data.activeOverlay, data);
  const handleColor = getHandleColor(data.tint, "blue");
  return (
    <div className={`${bg} border-2 rounded-lg p-3 shadow-md w-full h-full min-w-[140px] min-h-[55px] relative font-sans flex flex-col justify-between`}>
      <StandardNodeResizer isVisible={selected} minWidth={140} minHeight={55} />
      <MultiSideHandles handleColor={handleColor} />
      <div>
        <div className="flex justify-between items-start mb-1.5 select-none">
          <span className="text-[8px] font-bold text-sky-600 uppercase tracking-widest font-mono font-black">Databas (Data Store)</span>
          <svg className="w-3.5 h-3.5 text-sky-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <ellipse cx="12" cy="5" rx="9" ry="3" />
            <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" />
            <path d="M3 12c0 1.66 4 3 9 3s9-1.34 9-3" />
          </svg>
        </div>
        <input
          type="text"
          value={data.label || ""}
          onChange={(e) => updateLabel(e.target.value)}
          className="text-xs font-black bg-transparent border-none outline-none focus:bg-white/40 rounded px-1 -mx-1 w-full text-slate-900 placeholder-sky-600/60"
          placeholder="Namnge databas..."
        />
      </div>
      {data.description && <div className="text-[9px] text-slate-500 mt-1 line-clamp-2 leading-relaxed select-none">{data.description}</div>}
    </div>
  );
};

// --- GRÖNA NODER (Teknik/Infrastrukturnivå / Technology Layer) ---

// 8. Tekniknod / Infrastruktur (Tech Node - Green box with Server symbol)
export const TechNode = ({ id, selected, data }: NodeProps<EaNodeData>) => {
  const updateLabel = useNodeLabelUpdater(id);
  const bg = getBgClass(data.tint, "green", data.activeOverlay, data);
  const handleColor = getHandleColor(data.tint, "green");
  return (
    <div className={`${bg} border-2 p-3 shadow-md w-full h-full min-w-[140px] min-h-[55px] relative font-sans flex flex-col justify-between`}>
      <StandardNodeResizer isVisible={selected} minWidth={140} minHeight={55} />
      <MultiSideHandles handleColor={handleColor} />
      <div>
        <div className="flex justify-between items-start mb-1.5 select-none">
          <span className="text-[8px] font-bold text-emerald-600 uppercase tracking-widest font-mono font-black">Tekniknod</span>
          <svg className="w-3.5 h-3.5 text-emerald-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <rect x="2" y="2" width="20" height="8" rx="2" />
            <rect x="2" y="14" width="20" height="8" rx="2" />
          </svg>
        </div>
        <input
          type="text"
          value={data.label || ""}
          onChange={(e) => updateLabel(e.target.value)}
          className="text-xs font-black bg-transparent border-none outline-none focus:bg-white/40 rounded px-1 -mx-1 w-full text-slate-900 placeholder-emerald-600/60"
          placeholder="Namnge server..."
        />
      </div>
      {data.description && <div className="text-[9px] text-slate-500 mt-1 line-clamp-2 leading-relaxed select-none">{data.description}</div>}
    </div>
  );
};

// 9. Infrastrukturtjänst / API (Tech Service Node - Green rounded pill with api symbol)
export const TechServiceNode = ({ id, selected, data }: NodeProps<EaNodeData>) => {
  const updateLabel = useNodeLabelUpdater(id);
  const bg = getBgClass(data.tint, "green", data.activeOverlay, data);
  const handleColor = getHandleColor(data.tint, "green");
  return (
    <div className={`${bg} border-2 rounded-full p-2 px-3 shadow-md w-full h-full min-w-[140px] min-h-[50px] relative font-sans text-center flex flex-col justify-center`}>
      <StandardNodeResizer isVisible={selected} minWidth={140} minHeight={50} />
      <MultiSideHandles handleColor={handleColor} />
      <div className="flex items-center gap-1.5 justify-center">
        <svg className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0 select-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
        </svg>
        <input
          type="text"
          value={data.label || ""}
          onChange={(e) => updateLabel(e.target.value)}
          className="text-xs font-black bg-transparent border-none outline-none focus:bg-white/40 rounded px-1 w-full text-slate-900 text-center placeholder-emerald-600/60 font-bold"
          placeholder="Namnge API..."
        />
      </div>
    </div>
  );
};

// --- APM KOPPLING ---

// 10. APM Live Reference Node (Purple border indicating read-only live sync from APM Lens)
export const ApmRefNode = ({ selected, data }: NodeProps<EaNodeData>) => {
  const liveTempo = data.liveApm?.tempo ?? data.tempo;
  const liveCrit = data.liveApm?.criticality ?? data.criticality;
  const isMissing = Boolean(data.liveApm?.missing);
  return (
    <div
      className={`bg-slate-900 border-2 ${
        isMissing ? "border-rose-500" : "border-purple-500"
      } text-slate-100 rounded-xl p-3 shadow-lg shadow-purple-950/20 w-full h-full min-w-[140px] min-h-[55px] relative font-sans select-none flex flex-col justify-between`}
    >
      <StandardNodeResizer isVisible={selected} minWidth={140} minHeight={55} />
      <MultiSideHandles handleColor={isMissing ? "!bg-rose-500" : "!bg-purple-500"} />
      <div>
        <div className="flex justify-between items-start mb-1.5 gap-1">
          <span className="text-[8px] font-bold text-purple-400 uppercase tracking-widest font-mono flex items-center gap-1">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                isMissing ? "bg-rose-400" : "bg-emerald-400 animate-pulse"
              }`}
            />
            {isMissing ? "Katalogobjekt saknas" : "APM-Referens"}
          </span>
          <ApmStatusBadge data={data} kind="apmRefNode" />
        </div>
        <div className="text-xs font-black text-purple-100">{data.liveApm?.name || data.label}</div>
      </div>
      <div className="mt-2 pt-1.5 border-t border-slate-800 flex justify-between text-[7.5px] text-slate-400 font-mono">
        <span>{liveTempo !== undefined ? `Tempo: ${liveTempo}m` : "Tempo: —"}</span>
        <span>{liveCrit ? `Krit: ${liveCrit}` : "Krit: —"}</span>
      </div>
    </div>
  );
};

// ==================== OUNDGÄNGLIGA ELEMENT (Note-its & Grupper) ====================

// 15. Sticky Note (Post-it lapp - can change color and size dynamically)
export const StickyNode = ({ id, selected, data }: NodeProps<EaNodeData>) => {
  const updateLabel = useNodeLabelUpdater(id);
  const colorBg = data.color === "pink" ? "bg-rose-200 border-rose-300 text-rose-950 shadow-rose-950/25"
                : data.color === "blue" ? "bg-sky-200 border-sky-300 text-sky-950 shadow-sky-950/25"
                : data.color === "green" ? "bg-emerald-200 border-emerald-300 text-emerald-950 shadow-emerald-950/25"
                : "bg-amber-100 border-amber-200 text-amber-950 shadow-amber-950/20"; // default yellow
  return (
    <div className={`p-4 shadow-xl w-full h-full flex flex-col relative font-sans border-t-4 border-black/15 select-text rounded-sm ${colorBg}`}>
      <NodeResizer
        color="#a855f7"
        minWidth={100}
        minHeight={100}
        isVisible={selected}
      />
      {/* Multi-side subtle handles for drawing lines */}
      <MultiSideHandles handleColor="!bg-amber-400" />
      <span className="text-[7px] uppercase font-bold text-black/40 block mb-1 font-mono tracking-widest select-none">Workshop-lapp</span>
      <textarea
        value={data.label || ""}
        onChange={(e) => updateLabel(e.target.value)}
        rows={4}
        className="text-[11px] font-semibold bg-transparent border-none outline-none resize-none w-full h-full text-black/85 leading-normal placeholder-black/35 font-sans nodrag"
        placeholder="Skriv anteckning... (Skriv direkt!)"
      />
    </div>
  );
};

// 16. Group Container Element (Allows visual nesting with lower z-index, dashed border, and resizability!)
export const GroupNode = ({ id, selected, data }: NodeProps<EaNodeData>) => {
  const updateLabel = useNodeLabelUpdater(id);
  const { setNodes } = useReactFlow();

  // Custom transparent tints for groups
  const bgClass = data.tint === "pink" ? "bg-rose-500/10 border-rose-400/60 text-rose-200/90 hover:bg-rose-500/15"
                : data.tint === "blue" ? "bg-sky-500/10 border-sky-400/60 text-sky-200/90 hover:bg-sky-500/15"
                : data.tint === "green" ? "bg-emerald-500/10 border-emerald-400/60 text-emerald-200/90 hover:bg-emerald-500/15"
                : data.tint === "purple" ? "bg-violet-500/10 border-violet-400/60 text-violet-200/90 hover:bg-violet-500/15"
                : data.tint === "yellow" ? "bg-amber-500/10 border-amber-400/60 text-amber-200/90 hover:bg-amber-500/15"
                : "bg-slate-800/40 border-slate-500/80 text-slate-200 hover:bg-slate-800/50"; // default neutral transparent

  const inputTextColor = data.tint === "pink" ? "text-rose-200"
                       : data.tint === "blue" ? "text-sky-200"
                       : data.tint === "green" ? "text-emerald-200"
                       : data.tint === "purple" ? "text-violet-200"
                       : data.tint === "yellow" ? "text-amber-200"
                       : "text-slate-300";

  return (
    <div className={`border-2 border-dashed rounded-2xl p-4 w-full h-full relative font-sans transition-all z-[-10] group ${bgClass}`}>
      <NodeResizer
        color="#a855f7"
        minWidth={150}
        minHeight={100}
        isVisible={selected}
      />
      <div className="flex justify-between items-center mb-2 select-none border-b border-slate-800/40 pb-1">
        <input
          type="text"
          value={data.label || ""}
          onChange={(e) => updateLabel(e.target.value)}
          className={`text-xs font-black bg-transparent border-none outline-none w-full placeholder-slate-600 focus:bg-slate-800/40 rounded px-1 -mx-1 font-bold ${inputTextColor}`}
          placeholder="Namnge grupp (Skriv direkt!)..."
        />
        <span className="text-[7px] font-bold text-slate-500 uppercase tracking-widest font-mono">Grupp</span>
      </div>
      {/* Group interior description note if helpful */}
      <input
        type="text"
        value={data.description || ""}
        onChange={(e) => {
          setNodes((nds) => nds.map(n => n.id === id ? { ...n, data: { ...n.data, description: e.target.value } } : n));
        }}
        className="text-[9px] text-slate-500 bg-transparent border-none outline-none w-full placeholder-slate-700 mt-1"
        placeholder="Gruppbeskrivning (frivillig)..."
      />
    </div>
  );
};

// 29. Simbana (Swimlane - Issue #22 container element)
export const SwimlaneNode = ({ id, selected, data }: NodeProps<EaNodeData>) => {
  const updateLabel = useNodeLabelUpdater(id);

  return (
    <div className="border-2 border-slate-700 bg-slate-900/40 rounded-xl w-full h-full relative font-sans transition-all z-[-10] flex flex-col justify-between overflow-hidden shadow-inner">
      <NodeResizer
        color="#a855f7"
        minWidth={280}
        minHeight={140}
        isVisible={selected}
        handleClassName="!w-2 !h-2 !bg-white !border-2 !border-purple-600 !rounded-sm"
      />
      {/* Swimlane Header with Role label and Icon */}
      <div className="bg-slate-800/80 border-b border-slate-700 px-3 py-1.5 flex items-center justify-between select-none">
        <div className="flex items-center gap-1.5 flex-1 min-w-0">
          <svg className="w-3.5 h-3.5 text-purple-400 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <rect width="18" height="18" x="3" y="3" rx="2" />
            <path d="M3 9h18" />
            <path d="M3 15h18" />
          </svg>
          <input
            type="text"
            value={data.label || ""}
            onChange={(e) => updateLabel(e.target.value)}
            className="text-xs font-black bg-transparent border-none outline-none text-purple-200 placeholder-slate-500 w-full focus:bg-slate-900/60 rounded px-1 -mx-1"
            placeholder="Namnge simbana / ansvarig roll..."
          />
        </div>
        <span className="text-[7.5px] font-extrabold uppercase tracking-widest text-slate-400 bg-slate-900/80 px-1.5 py-0.5 rounded border border-slate-700 font-mono shrink-0">
          Simbana
        </span>
      </div>
      {/* Swimlane Body Area */}
      <div className="flex-1 p-2">
        {data.description && (
          <div className="text-[9px] text-slate-500 line-clamp-1 italic">{data.description}</div>
        )}
      </div>
    </div>
  );
};
