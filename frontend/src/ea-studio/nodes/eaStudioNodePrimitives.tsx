import { resolveCanvasNodeApmObjectId } from "@shared";
import { Handle, NodeResizer, Position, useViewport } from "reactflow";
import { apmLinkable } from "../architectureModel";
import type { EaNodeData } from "../eaStudioTypes";
import type { Guide } from "../helperLines";

// Reusable standard node resizer with corner and edge handles (Issue #1)
export const StandardNodeResizer = ({ isVisible, minWidth = 140, minHeight = 55 }: { isVisible?: boolean; minWidth?: number; minHeight?: number }) => (
  <NodeResizer
    color="#a855f7"
    isVisible={isVisible}
    minWidth={minWidth}
    minHeight={minHeight}
    handleClassName="!w-2 !h-2 !bg-white !border-2 !border-purple-600 !rounded-sm"
    lineClassName="!border-purple-500/70"
  />
);

// Helper lines overlay for smart alignment and magnetic snapping (Issue #2)
export const HelperLinesOverlay = ({ guides }: { guides: Guide[] }) => {
  const { x, y, zoom } = useViewport();
  if (!guides || guides.length === 0) return null;
  return (
    <svg className="absolute inset-0 w-full h-full pointer-events-none z-50 overflow-visible">
      {guides.map((g, index) => {
        const x1 = g.axis === "x" ? g.at * zoom + x : g.from * zoom + x;
        const y1 = g.axis === "y" ? g.at * zoom + y : g.from * zoom + y;
        const x2 = g.axis === "x" ? g.at * zoom + x : g.to * zoom + x;
        const y2 = g.axis === "y" ? g.at * zoom + y : g.to * zoom + y;
        return (
          <line
            key={`${g.axis}-${g.at}-${index}`}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke="#a855f7"
            strokeWidth="1.5"
            strokeDasharray="4 4"
          />
        );
      })}
    </svg>
  );
};

// Visual Status Badges: APM vs Skiss + Local ChangeStatus + Härledd Lens Badge (#19, #80, #81)
export const ApmStatusBadge = ({ data, kind }: { data?: EaNodeData; kind?: string }) => {
  const isLinkable = apmLinkable(kind || "") || ["appNode", "appServiceNode", "infoNode", "processNode", "capabilityNode", "application", "applicationService", "component", "process", "capability", "productArea", "information"].includes(kind || "");
  const changeStatus = data?.changeStatus;
  const isDerived = Boolean(data?.lensStyle?.isDerived);

  const isLinked = Boolean(resolveCanvasNodeApmObjectId({ data }));
  const isMissingInCatalog = Boolean(data?.liveApm?.missing);

  return (
    <span className="inline-flex items-center gap-1 shrink-0 select-none">
      {changeStatus && changeStatus !== "Oförändrad" && (
        <span
          className={`px-1 py-0.2 rounded text-[7px] font-extrabold uppercase font-mono border ${
            changeStatus === "Införs"
              ? "bg-emerald-950 text-emerald-300 border-emerald-500/60"
              : changeStatus === "Förändras"
              ? "bg-amber-950 text-amber-300 border-amber-500/60"
              : "bg-rose-950 text-rose-300 border-rose-500/60"
          }`}
          title={`Lokal förändringsstatus på denna flik: ${changeStatus}`}
        >
          {changeStatus === "Införs" ? "+NY" : changeStatus === "Förändras" ? "~ÄND" : "−AVV"}
        </span>
      )}
      {isDerived && (
        <span
          className="px-1 py-0.2 rounded text-[6.5px] font-extrabold uppercase font-mono bg-purple-950 text-purple-200 border border-purple-400/50"
          title={data?.lensStyle?.detail || "Härledd från underliggande APM-relationer"}
        >
          HÄRLEDD
        </span>
      )}
      {isMissingInCatalog ? (
        <span
          className="px-1.5 py-0.2 rounded text-[7px] font-extrabold uppercase tracking-wider font-mono bg-rose-950 text-rose-200 border border-rose-500/70"
          title="Katalogobjekt saknas i APM Lens (raderat eller okänt ID)."
        >
          ⚠ Katalogobjekt saknas
        </span>
      ) : (
        isLinkable &&
        (isLinked ? (
          <span
            className="px-1.5 py-0.2 rounded text-[7px] font-extrabold uppercase tracking-wider font-mono bg-purple-950 text-purple-300 border border-purple-500/50 shadow-xs flex items-center gap-1"
            title="APM-länkad: Detta objekt förvaltas i APM Lens och hämtar levande metadata från registret."
          >
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            APM
          </span>
        ) : (
          <span
            className="px-1.5 py-0.2 rounded text-[7px] font-extrabold uppercase tracking-wider font-mono bg-slate-900/90 text-slate-400 border border-slate-700"
            title="Skiss: Detta objekt är en lokal hypotes och är ännu inte knutet till registret."
          >
            Skiss
          </span>
        ))
      )}
    </span>
  );
};

// ==================== MULTI-SIDE ANCHOR HANDLES (Both Source & Target on all 4 sides) ====================
export const MultiSideHandles = ({ handleColor = "!bg-slate-400" }: { handleColor?: string }) => {
  const handleBase = `${handleColor} !w-2.5 !h-2.5 border border-slate-900 transition-all cursor-crosshair`;

  return (
    <>
      {/* ==================== TOP SIDE (Target & Source) ==================== */}
      <Handle id="top" type="target" position={Position.Top} style={{ left: "50%" }} className={handleBase} />
      <Handle id="top" type="source" position={Position.Top} style={{ left: "50%" }} className={handleBase} />
      <Handle id="top:0.25" type="target" position={Position.Top} style={{ left: "25%" }} className={handleBase} />
      <Handle id="top:0.25" type="source" position={Position.Top} style={{ left: "25%" }} className={handleBase} />
      <Handle id="top:0.75" type="target" position={Position.Top} style={{ left: "75%" }} className={handleBase} />
      <Handle id="top:0.75" type="source" position={Position.Top} style={{ left: "75%" }} className={handleBase} />

      {/* ==================== RIGHT SIDE (Source & Target) ==================== */}
      <Handle id="right" type="source" position={Position.Right} style={{ top: "50%" }} className={handleBase} />
      <Handle id="right" type="target" position={Position.Right} style={{ top: "50%" }} className={handleBase} />
      <Handle id="right:0.25" type="source" position={Position.Right} style={{ top: "25%" }} className={handleBase} />
      <Handle id="right:0.25" type="target" position={Position.Right} style={{ top: "25%" }} className={handleBase} />
      <Handle id="right:0.75" type="source" position={Position.Right} style={{ top: "75%" }} className={handleBase} />
      <Handle id="right:0.75" type="target" position={Position.Right} style={{ top: "75%" }} className={handleBase} />

      {/* ==================== BOTTOM SIDE (Source & Target) ==================== */}
      <Handle id="bottom" type="source" position={Position.Bottom} style={{ left: "50%" }} className={handleBase} />
      <Handle id="bottom" type="target" position={Position.Bottom} style={{ left: "50%" }} className={handleBase} />
      <Handle id="bottom:0.25" type="source" position={Position.Bottom} style={{ left: "25%" }} className={handleBase} />
      <Handle id="bottom:0.25" type="target" position={Position.Bottom} style={{ left: "25%" }} className={handleBase} />
      <Handle id="bottom:0.75" type="source" position={Position.Bottom} style={{ left: "75%" }} className={handleBase} />
      <Handle id="bottom:0.75" type="target" position={Position.Bottom} style={{ left: "75%" }} className={handleBase} />

      {/* ==================== LEFT SIDE (Target & Source) ==================== */}
      <Handle id="left" type="target" position={Position.Left} style={{ top: "50%" }} className={handleBase} />
      <Handle id="left" type="source" position={Position.Left} style={{ top: "50%" }} className={handleBase} />
      <Handle id="left:0.25" type="target" position={Position.Left} style={{ top: "25%" }} className={handleBase} />
      <Handle id="left:0.25" type="source" position={Position.Left} style={{ top: "25%" }} className={handleBase} />
      <Handle id="left:0.75" type="target" position={Position.Left} style={{ top: "75%" }} className={handleBase} />
      <Handle id="left:0.75" type="source" position={Position.Left} style={{ top: "75%" }} className={handleBase} />
    </>
  );
};
