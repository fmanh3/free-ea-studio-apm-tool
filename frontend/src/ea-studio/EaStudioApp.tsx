import { useState, useCallback, useEffect, useRef, useMemo } from "react";
import { getApiUrl, notifyIfUnauthorized } from "../apm-lens/apiClient";
import ReactFlow, {
  MiniMap,
  Controls,
  Background,
  useNodesState,
  useEdgesState,
  addEdge,
  Handle,
  Position,
  MarkerType,
  ReactFlowProvider,
  useReactFlow,
  useViewport,
  NodeResizer,
  reconnectEdge
} from "reactflow";
import type { Connection, Edge, Node, NodeProps } from "reactflow";
import "reactflow/dist/style.css";
import * as Y from "yjs";
import { WebsocketProvider } from "y-websocket";
import { guideLines, snapMove, type Guide, type Rect } from "./helperLines";
import { objectTypes, paletteGroups, relationTypes, apmLinkable } from "./architectureModel";
import { RelationshipEdge } from "./RelationshipEdge";
import { TraceabilityMatrixModal } from "./TraceabilityMatrixModal";
import { ApmCompareModal } from "./ApmCompareModal";
import { ApmChildrenModal, type ApmChildTemplate } from "./ApmChildrenModal";
import { generateSvg, downloadSvg } from "./svgExporter";
import { layoutCanvasNodes } from "./autoLayout";
import { activeYjsRef, sanitizeNodeForYjs, sanitizeEdgeForYjs } from "./yjsBridge";
import {
  CanvasRoutingContext,
  routeCanvasEdgesClient,
  placeEdgeLabelsClient
} from "./orthogonalRouter";
import { LensLegendPanel } from "./LensLegendPanel";
import { LENS_OPTIONS, type LensId, type LensEvaluationResult } from "./lensTypes";
import { PageCompareModal } from "./PageCompareModal";
import { ProposeImpactsModal } from "./ProposeImpactsModal";
import { WorkspaceToolsModal } from "./WorkspaceToolsModal";

// ==================== INLINE SVG ICONS ====================
const Sparkles = () => (
  <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z" />
    <path d="M5 3v4" />
    <path d="M19 17v4" />
    <path d="M3 5h4" />
    <path d="M17 19h4" />
  </svg>
);
const Save = () => (
  <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
    <polyline points="17 21 17 13 7 13 7 21" />
    <polyline points="7 3 7 8 15 8" />
  </svg>
);

const UploadCloud = () => (
  <svg className="w-4 h-4 text-purple-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="16 16 12 12 8 16" />
    <line x1="12" y1="12" x2="12" y2="21" />
    <path d="M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3" />
  </svg>
);

const DownloadCloud = () => (
  <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="8 17 12 21 16 17" />
    <line x1="12" y1="12" x2="12" y2="21" />
    <path d="M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3" />
  </svg>
);

const Plus = () => (
  <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="12" y1="5" x2="12" y2="19" />
    <line x1="5" y1="12" x2="19" y2="12" />
  </svg>
);

const Check = () => (
  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="20 6 9 17 4 12" />
  </svg>
);

const PanelLeftClose = () => (
  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect width="18" height="18" x="3" y="3" rx="2" />
    <path d="M9 3v18" />
    <path d="m14 9-3 3 3 3" />
  </svg>
);

const PanelLeftOpen = () => (
  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect width="18" height="18" x="3" y="3" rx="2" />
    <path d="M9 3v18" />
    <path d="m13 15 3-3-3-3" />
  </svg>
);

const PanelRightClose = () => (
  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect width="18" height="18" x="3" y="3" rx="2" />
    <path d="M15 3v18" />
    <path d="m10 15 3-3-3-3" />
  </svg>
);

const PanelRightOpen = () => (
  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect width="18" height="18" x="3" y="3" rx="2" />
    <path d="M15 3v18" />
    <path d="m11 9-3 3 3 3" />
  </svg>
);

// ==================== UNIVERSAL COLOR CODING HELPERS ====================
const getBgClass = (
  tint: string | undefined,
  defaultTheme: "yellow" | "blue" | "green" | "purple" | "neutral",
  activeOverlay?: string,
  data?: any
) => {
  const retiredDash = data?.changeStatus === "Avvecklas" ? " border-dashed" : "";
  const dimmedCls = data?.lensDimmed ? " opacity-25 grayscale" : "";

  if (data?.lensStyle) {
    const bKey = String(data.lensStyle.bucketKey || "");
    if (["expired", "Eliminate", "Avvecklas", "k4", "missing_rel", "Ej bekräftad", "glacial"].includes(bKey)) {
      return `bg-rose-950/85 border-rose-400 text-rose-50 ring-2 ring-rose-500/35${retiredDash}${dimmedCls}`;
    }
    if (["imminent", "approaching", "Migrate", "Förändras", "gdpr_k3", "sketch_rel", "Behöver kontroll", "slow"].includes(bKey)) {
      return `bg-amber-950/85 border-amber-400 text-amber-50 ring-2 ring-amber-500/35${retiredDash}${dimmedCls}`;
    }
    if (["Invest", "healthy", "Införs", "verified", "Bekräftad", "medium"].includes(bKey)) {
      return `bg-emerald-950/85 border-emerald-400 text-emerald-50 ring-2 ring-emerald-500/35${retiredDash}${dimmedCls}`;
    }
    if (["Tolerate", "Tar över", "internal", "fast"].includes(bKey)) {
      return `bg-sky-950/85 border-sky-400 text-sky-50 ring-2 ring-sky-500/35${retiredDash}${dimmedCls}`;
    }
    if (["unknown_version", "unlinked", "Ej påverkad"].includes(bKey)) {
      return `bg-violet-950/85 border-violet-400 text-violet-50 ring-2 ring-violet-500/35${retiredDash}${dimmedCls}`;
    }
    return `bg-slate-800/90 border-slate-500 text-slate-200${retiredDash}${dimmedCls}`;
  }

  // If an overlay is active, apply overlay color coding (Issue #24)
  if (activeOverlay === "time") {
    const tempo = Number(data?.tempo || 1);
    if (tempo <= 1) return "bg-emerald-950/70 border-emerald-400 text-emerald-100 ring-2 ring-emerald-500/30"; // Invest
    if (tempo <= 12) return "bg-amber-950/70 border-amber-400 text-amber-100 ring-2 ring-amber-500/30"; // Tolerate
    if (tempo <= 24) return "bg-sky-950/70 border-sky-400 text-sky-100 ring-2 ring-sky-500/30"; // Migrate
    return "bg-rose-950/70 border-rose-400 text-rose-100 ring-2 ring-rose-500/30"; // Eliminate
  }
  if (activeOverlay === "security") {
    const crit = String(data?.criticality || "High").toLowerCase();
    if (crit === "critical") return "bg-rose-950/70 border-rose-400 text-rose-100 ring-2 ring-rose-500/30"; // Restricted
    if (crit === "high") return "bg-amber-950/70 border-amber-400 text-amber-100 ring-2 ring-amber-500/30"; // Confidential
    if (crit === "medium") return "bg-sky-950/70 border-sky-400 text-sky-100 ring-2 ring-sky-500/30"; // Internal
    return "bg-emerald-950/70 border-emerald-400 text-emerald-100"; // Public
  }
  if (activeOverlay === "lifecycle") {
    const tempo = Number(data?.tempo || 1);
    if (tempo >= 24) return "bg-rose-950/70 border-rose-400 text-rose-100 ring-2 ring-rose-500/30"; // EOL Risk
    if (tempo >= 12) return "bg-amber-950/70 border-amber-400 text-amber-100"; // Warning
    return "bg-emerald-950/70 border-emerald-400 text-emerald-100"; // Stable
  }

  const t = tint || defaultTheme;
  if (t === "pink") return "bg-rose-100 border-rose-400 text-rose-950";
  if (t === "blue") return "bg-sky-100 border-sky-400 text-sky-950";
  if (t === "green") return "bg-emerald-100 border-emerald-400 text-emerald-950";
  if (t === "purple" || t === "violet") return "bg-violet-100 border-violet-400 text-violet-950";
  if (t === "yellow" || t === "amber") return "bg-amber-100 border-amber-400 text-amber-950";
  return `bg-slate-100 border-slate-350 text-slate-900${retiredDash}${dimmedCls}`; // neutral
};

const getHandleColor = (tint: string | undefined, defaultTheme: "yellow" | "blue" | "green" | "purple" | "neutral") => {
  const t = tint || defaultTheme;
  if (t === "pink") return "!bg-rose-400";
  if (t === "blue") return "!bg-sky-400";
  if (t === "green") return "!bg-emerald-400";
  if (t === "purple" || t === "violet") return "!bg-violet-400";
  if (t === "yellow" || t === "amber") return "!bg-amber-400";
  return "!bg-slate-400";
};

// ==================== TOGAF / ARCHIMATE STENCIL ICONS ====================
const renderStencilIcon = (icon: string, kind: string, color: string) => {
  const iconProps = { className: "w-3.5 h-3.5 shrink-0", style: { color } };
  switch (icon || kind) {
    case "user":
    case "person":
      return (
        <svg {...iconProps} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
          <circle cx="12" cy="7" r="4" />
        </svg>
      );
    case "users":
    case "team":
      return (
        <svg {...iconProps} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      );
    case "building":
    case "vendor":
    case "actor":
      return (
        <svg {...iconProps} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
          <rect width="16" height="20" x="4" y="2" rx="2" ry="2" />
          <path d="M9 22v-4h6v4" />
          <path d="M8 6h.01" />
          <path d="M16 6h.01" />
          <path d="M8 10h.01" />
          <path d="M16 10h.01" />
        </svg>
      );
    case "briefcase":
      return (
        <svg {...iconProps} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
          <rect width="20" height="14" x="2" y="7" rx="2" ry="2" />
          <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
        </svg>
      );
    case "workflow":
    case "process":
      return (
        <svg {...iconProps} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
          <rect width="8" height="8" x="3" y="3" rx="2" />
          <path d="M7 11v4a2 2 0 0 0 2 2h4" />
          <rect width="8" height="8" x="13" y="13" rx="2" />
        </svg>
      );
    case "zap":
    case "event":
      return (
        <svg {...iconProps} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
          <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
        </svg>
      );
    case "split":
    case "decision":
      return (
        <svg {...iconProps} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
          <line x1="6" y1="3" x2="6" y2="15" />
          <circle cx="18" cy="6" r="3" />
          <circle cx="6" cy="18" r="3" />
          <path d="M18 9a9 9 0 0 1-9 9" />
        </svg>
      );
    case "handshake":
    case "businessService":
      return (
        <svg {...iconProps} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path d="m11 17 2 2a1 1 0 0 0 1.4 0l4.3-4.3a1 1 0 0 0 0-1.4l-2-2" />
          <path d="m13 7 1-1a1 1 0 0 1 1.4 0l4.3 4.3a1 1 0 0 1 0 1.4l-1 1" />
          <path d="m3 11 4.3-4.3a1 1 0 0 1 1.4 0l2 2" />
        </svg>
      );
    case "file":
    case "file-text":
    case "information":
    case "businessObject":
      return (
        <svg {...iconProps} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="16" y1="13" x2="8" y2="13" />
          <line x1="16" y1="17" x2="8" y2="17" />
        </svg>
      );
    case "app":
    case "application":
      return (
        <svg {...iconProps} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
          <rect width="18" height="18" x="3" y="3" rx="2" />
          <path d="M3 9h18" />
          <path d="M9 21V9" />
        </svg>
      );
    case "share-2":
    case "network":
    case "integration":
      return (
        <svg {...iconProps} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
          <circle cx="18" cy="5" r="3" />
          <circle cx="6" cy="12" r="3" />
          <circle cx="18" cy="19" r="3" />
          <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
          <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
        </svg>
      );
    case "plug":
    case "applicationService":
      return (
        <svg {...iconProps} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path d="M12 22v-5" />
          <path d="M9 8V2" />
          <path d="M15 8V2" />
          <path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z" />
        </svg>
      );
    case "puzzle":
    case "component":
      return (
        <svg {...iconProps} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
          <rect width="8" height="8" x="4" y="4" rx="1" />
          <rect width="8" height="8" x="12" y="12" rx="1" />
        </svg>
      );
    case "server":
    case "system":
    case "technology":
      return (
        <svg {...iconProps} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
          <rect width="20" height="8" x="2" y="2" rx="2" ry="2" />
          <rect width="20" height="8" x="2" y="14" rx="2" ry="2" />
          <line x1="6" y1="6" x2="6.01" y2="6" />
          <line x1="6" y1="18" x2="6.01" y2="18" />
        </svg>
      );
    case "blocks":
    case "capability":
    case "productArea":
      return (
        <svg {...iconProps} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
          <rect width="7" height="7" x="14" y="3" rx="1" />
          <path d="M10 21V8a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-5a1 1 0 0 0-1-1H3" />
        </svg>
      );
    case "target":
    case "goal":
      return (
        <svg {...iconProps} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
          <circle cx="12" cy="12" r="10" />
          <circle cx="12" cy="12" r="6" />
          <circle cx="12" cy="12" r="2" />
        </svg>
      );
    case "columns":
    case "swimlane":
      return (
        <svg {...iconProps} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
          <rect width="18" height="18" x="3" y="3" rx="2" />
          <path d="M3 9h18" />
          <path d="M3 15h18" />
        </svg>
      );
    default:
      return <span className="text-xs font-black">✦</span>;
  }
};

// ==================== ARCHIMATE CUSTOM NODES WITH INLINE EDITING ====================

// Helper hook for updating node label directly on the canvas
const useNodeLabelUpdater = (id: string) => {
  const { setNodes } = useReactFlow();
  return useCallback((val: string) => {
    setNodes((nds) =>
      nds.map((n) => {
        if (n.id === id) {
          const updated = {
            ...n,
            data: { ...n.data, label: val }
          };
          if (activeYjsRef.nodes) {
            activeYjsRef.nodes.set(n.id, sanitizeNodeForYjs(updated));
          }
          return updated;
        }
        return n;
      })
    );
  }, [id, setNodes]);
};

// Reusable standard node resizer with corner and edge handles (Issue #1)
const StandardNodeResizer = ({ isVisible, minWidth = 140, minHeight = 55 }: { isVisible?: boolean; minWidth?: number; minHeight?: number }) => (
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
const HelperLinesOverlay = ({ guides }: { guides: Guide[] }) => {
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
const ApmStatusBadge = ({ data, kind }: { data?: any; kind?: string }) => {
  const isLinkable = apmLinkable(kind || "") || ["appNode", "appServiceNode", "infoNode", "processNode", "capabilityNode", "application", "applicationService", "component", "process", "capability", "productArea", "information"].includes(kind || "");
  const changeStatus = data?.changeStatus as string | undefined;
  const isDerived = Boolean(data?.lensStyle?.isDerived);

  const isLinked = Boolean(data?.reference || data?.apmId);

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
      {isLinkable &&
        (isLinked ? (
          <span
            className="px-1.5 py-0.2 rounded text-[7px] font-extrabold uppercase tracking-wider font-mono bg-purple-950 text-purple-300 border border-purple-500/50 shadow-xs flex items-center gap-1"
            title="APM-länkad: Detta objekt förvaltas i APM Lens och namnet ägs av registret."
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
        ))}
    </span>
  );
};

// ==================== MULTI-SIDE ANCHOR HANDLES (Both Source & Target on all 4 sides) ====================
const MultiSideHandles = ({ handleColor = "!bg-slate-400" }: { handleColor?: string }) => {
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

// --- PURPLE NODER (Strategisk nivå / Strategy Layer) ---

// 11. Förmåga (Capability Node - Purple with Capability Grid Symbol)
const CapabilityNode = ({ id, selected, data }: NodeProps) => {
  const updateLabel = useNodeLabelUpdater(id);
  const bg = getBgClass(data.tint, "purple", data.activeOverlay, data);
  const handleColor = getHandleColor(data.tint, "purple");
  return (
    <div className={`${bg} border-2 rounded-lg p-3 shadow-md w-full h-full min-w-[140px] min-h-[55px] relative font-sans flex flex-col justify-between`}>
      <StandardNodeResizer isVisible={selected} minWidth={140} minHeight={55} />
      <MultiSideHandles handleColor={handleColor} />
      <div>
        <div className="flex justify-between items-start mb-1.5 select-none gap-1">
          <span className="text-[8px] font-bold text-violet-600 uppercase tracking-widest font-mono font-black">Förmåga</span>
          <div className="flex items-center gap-1">
            <ApmStatusBadge data={data} kind="capability" />
            <svg className="w-4 h-4 text-violet-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <rect x="3" y="3" width="7" height="7" rx="1" />
              <rect x="14" y="3" width="7" height="7" rx="1" />
              <rect x="3" y="14" width="7" height="7" rx="1" />
              <rect x="14" y="14" width="7" height="7" rx="1" />
            </svg>
          </div>
        </div>
        <input
          type="text"
          value={data.label || ""}
          onChange={(e) => updateLabel(e.target.value)}
          className="text-xs font-black bg-transparent border-none outline-none focus:bg-white/40 rounded px-1 -mx-1 w-full text-slate-900 placeholder-violet-600/60"
          placeholder="Namnge förmåga..."
        />
      </div>
      {data.description && <div className="text-[9px] text-slate-500 mt-1 line-clamp-2 leading-relaxed select-none">{data.description}</div>}

    </div>
  );
};

// 12. Resurs (Resource Node - Purple with Diamond/Cube Icon)
const ResourceNode = ({ id, selected, data }: NodeProps) => {
  const updateLabel = useNodeLabelUpdater(id);
  const bg = getBgClass(data.tint, "purple", data.activeOverlay, data);
  const handleColor = getHandleColor(data.tint, "purple");
  return (
    <div className={`${bg} border-2 rounded-lg p-3 shadow-md w-full h-full min-w-[140px] min-h-[55px] relative font-sans flex flex-col justify-between`}>
      <StandardNodeResizer isVisible={selected} minWidth={140} minHeight={55} />
      <MultiSideHandles handleColor={handleColor} />
      <div>
        <div className="flex justify-between items-start mb-1.5 select-none">
          <span className="text-[8px] font-bold text-violet-600 uppercase tracking-widest font-mono font-black">Resurs (Resource)</span>
          <svg className="w-3.5 h-3.5 text-violet-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l-7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
            <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
            <line x1="12" y1="22.08" x2="12" y2="12" />
          </svg>
        </div>
        <input
          type="text"
          value={data.label || ""}
          onChange={(e) => updateLabel(e.target.value)}
          className="text-xs font-black bg-transparent border-none outline-none focus:bg-white/40 rounded px-1 -mx-1 w-full text-slate-900 placeholder-violet-600/60"
          placeholder="Namnge resurs..."
        />
      </div>
      {data.description && <div className="text-[9px] text-slate-500 mt-1 line-clamp-2 leading-relaxed select-none">{data.description}</div>}

    </div>
  );
};

// 13. Handlingslinje (Course of Action - Purple with Target Symbol)
const ActionNode = ({ id, selected, data }: NodeProps) => {
  const updateLabel = useNodeLabelUpdater(id);
  const bg = getBgClass(data.tint, "purple", data.activeOverlay, data);
  const handleColor = getHandleColor(data.tint, "purple");
  return (
    <div className={`${bg} border-2 rounded-lg p-3 shadow-md w-full h-full min-w-[140px] min-h-[55px] relative font-sans flex flex-col justify-between`}>
      <StandardNodeResizer isVisible={selected} minWidth={140} minHeight={55} />
      <MultiSideHandles handleColor={handleColor} />
      <div>
        <div className="flex justify-between items-start mb-1.5 select-none">
          <span className="text-[8px] font-bold text-violet-600 uppercase tracking-widest font-mono font-black">Handlingslinje (Action)</span>
          <svg className="w-3.5 h-3.5 text-violet-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <circle cx="12" cy="12" r="10" />
            <circle cx="12" cy="12" r="6" />
            <circle cx="12" cy="12" r="2" />
          </svg>
        </div>
        <input
          type="text"
          value={data.label || ""}
          onChange={(e) => updateLabel(e.target.value)}
          className="text-xs font-black bg-transparent border-none outline-none focus:bg-white/40 rounded px-1 -mx-1 w-full text-slate-900 placeholder-violet-600/60"
          placeholder="Namnge handlingslinje..."
        />
      </div>
      {data.description && <div className="text-[9px] text-slate-500 mt-1 line-clamp-2 leading-relaxed select-none">{data.description}</div>}

    </div>
  );
};

// 14. Värdeström (Value Stream Node - Purple Chevron stream shape)
const ValueStreamNode = ({ id, selected, data }: NodeProps) => {
  const updateLabel = useNodeLabelUpdater(id);
  const bg = getBgClass(data.tint, "purple", data.activeOverlay, data);
  const handleColor = getHandleColor(data.tint, "purple");
  return (
    <div className={`${bg} border-2 rounded-r-2xl rounded-l-md p-3 shadow-md w-full h-full min-w-[140px] min-h-[55px] relative font-sans flex flex-col justify-between`}>
      <StandardNodeResizer isVisible={selected} minWidth={140} minHeight={55} />
      <MultiSideHandles handleColor={handleColor} />
      <div>
        <div className="flex justify-between items-start mb-1.5 select-none">
          <span className="text-[8px] font-bold text-violet-600 uppercase tracking-widest font-mono font-black">Värdeström (Value Stream)</span>
          <svg className="w-4 h-4 text-violet-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <polyline points="5 9 11 9 17 9" />
            <polyline points="9 5 14 12 9 19" />
            <polyline points="15 5 20 12 15 19" />
          </svg>
        </div>
        <input
          type="text"
          value={data.label || ""}
          onChange={(e) => updateLabel(e.target.value)}
          className="text-xs font-black bg-transparent border-none outline-none focus:bg-white/40 rounded px-1 -mx-1 w-full text-slate-900 placeholder-violet-600/60"
          placeholder="Namnge värdeström..."
        />
      </div>
      {data.description && <div className="text-[9px] text-slate-500 mt-1 line-clamp-2 leading-relaxed select-none">{data.description}</div>}

    </div>
  );
};

// 17. Drivkraft (Driver Node - Purple Compass)
const DriverNode = ({ id, selected, data }: NodeProps) => {
  const updateLabel = useNodeLabelUpdater(id);
  const bg = getBgClass(data.tint, "purple", data.activeOverlay, data);
  const handleColor = getHandleColor(data.tint, "purple");
  return (
    <div className={`${bg} border-2 rounded-lg p-3 shadow-md w-full h-full min-w-[140px] min-h-[55px] relative font-sans flex flex-col justify-between`}>
      <StandardNodeResizer isVisible={selected} minWidth={140} minHeight={55} />
      <MultiSideHandles handleColor={handleColor} />
      <div>
        <div className="flex justify-between items-start mb-1.5 select-none">
          <span className="text-[8px] font-bold text-violet-600 uppercase tracking-widest font-mono font-black">Drivkraft (Driver)</span>
          <svg className="w-3.5 h-3.5 text-violet-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <circle cx="12" cy="12" r="10" />
            <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" />
          </svg>
        </div>
        <input
          type="text"
          value={data.label || ""}
          onChange={(e) => updateLabel(e.target.value)}
          className="text-xs font-black bg-transparent border-none outline-none focus:bg-white/40 rounded px-1 -mx-1 w-full text-slate-900 placeholder-violet-600/60"
          placeholder="Namnge drivkraft..."
        />
      </div>
      {data.description && <div className="text-[9px] text-slate-500 mt-1 line-clamp-2 leading-relaxed select-none">{data.description}</div>}

    </div>
  );
};

// 18. Mål (Goal Node - Purple Target)
const GoalNode = ({ id, selected, data }: NodeProps) => {
  const updateLabel = useNodeLabelUpdater(id);
  const bg = getBgClass(data.tint, "purple", data.activeOverlay, data);
  const handleColor = getHandleColor(data.tint, "purple");
  return (
    <div className={`${bg} border-2 rounded-lg p-3 shadow-md w-full h-full min-w-[140px] min-h-[55px] relative font-sans flex flex-col justify-between`}>
      <StandardNodeResizer isVisible={selected} minWidth={140} minHeight={55} />
      <MultiSideHandles handleColor={handleColor} />
      <div>
        <div className="flex justify-between items-start mb-1.5 select-none">
          <span className="text-[8px] font-bold text-violet-600 uppercase tracking-widest font-mono font-black">Mål (Goal)</span>
          <svg className="w-3.5 h-3.5 text-violet-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <circle cx="12" cy="12" r="10" />
            <circle cx="12" cy="12" r="6" />
            <circle cx="12" cy="12" r="2" />
          </svg>
        </div>
        <input
          type="text"
          value={data.label || ""}
          onChange={(e) => updateLabel(e.target.value)}
          className="text-xs font-black bg-transparent border-none outline-none focus:bg-white/40 rounded px-1 -mx-1 w-full text-slate-900 placeholder-violet-600/60"
          placeholder="Namnge mål..."
        />
      </div>
      {data.description && <div className="text-[9px] text-slate-500 mt-1 line-clamp-2 leading-relaxed select-none">{data.description}</div>}

    </div>
  );
};


// --- GULA NODER (Verksamhetsnivå / Business Layer) ---

// 1. Verksamhetsprocess (Process Node - Yellow with rounded corners & chevron symbol)
const ProcessNode = ({ id, selected, data }: NodeProps) => {
  const updateLabel = useNodeLabelUpdater(id);
  const bg = getBgClass(data.tint, "yellow", data.activeOverlay, data);
  const handleColor = getHandleColor(data.tint, "yellow");
  return (
    <div className={`${bg} border-2 rounded-xl p-3 shadow-md w-full h-full min-w-[140px] min-h-[55px] relative font-sans flex flex-col justify-between`}>
      <StandardNodeResizer isVisible={selected} minWidth={140} minHeight={55} />
      <MultiSideHandles handleColor={handleColor} />
      <div>
        <div className="flex justify-between items-start mb-1.5 select-none gap-1">
          <span className="text-[8px] font-bold text-amber-600 uppercase tracking-widest font-mono font-black">Process</span>
          <div className="flex items-center gap-1">
            <ApmStatusBadge data={data} kind="process" />
            <svg className="w-3.5 h-3.5 text-amber-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <polyline points="13 17 18 12 13 7" />
              <polyline points="6 17 11 12 6 7" />
            </svg>
          </div>
        </div>
        <input
          type="text"
          value={data.label || ""}
          onChange={(e) => updateLabel(e.target.value)}
          className="text-xs font-black bg-transparent border-none outline-none focus:bg-white/40 rounded px-1 -mx-1 w-full text-slate-900 placeholder-amber-600/60"
          placeholder="Namnge process..."
        />
      </div>
      {data.description && <div className="text-[9px] text-slate-500 mt-1 line-clamp-2 leading-relaxed select-none">{data.description}</div>}

    </div>
  );
};

// 2. Aktör / Roll (Actor Node - Yellow with Actor stick figure)
const ActorNode = ({ id, selected, data }: NodeProps) => {
  const updateLabel = useNodeLabelUpdater(id);
  const bg = getBgClass(data.tint, "yellow", data.activeOverlay, data);
  const handleColor = getHandleColor(data.tint, "yellow");
  return (
    <div className={`${bg} border-2 rounded-lg p-3 shadow-md w-full h-full min-w-[140px] min-h-[55px] relative font-sans flex flex-col justify-between`}>
      <StandardNodeResizer isVisible={selected} minWidth={140} minHeight={55} />
      <MultiSideHandles handleColor={handleColor} />
      <div>
        <div className="flex justify-between items-start mb-1.5 select-none">
          <span className="text-[8px] font-bold text-amber-600 uppercase tracking-widest font-mono font-black">Aktör / Roll</span>
          <svg className="w-3.5 h-3.5 text-amber-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <circle cx="12" cy="7" r="4" />
            <path d="M6 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2" />
          </svg>
        </div>
        <input
          type="text"
          value={data.label || ""}
          onChange={(e) => updateLabel(e.target.value)}
          className="text-xs font-black bg-transparent border-none outline-none focus:bg-white/40 rounded px-1 -mx-1 w-full text-slate-900 placeholder-amber-600/60"
          placeholder="Namnge aktör..."
        />
      </div>
      {data.description && <div className="text-[9px] text-slate-500 mt-1 line-clamp-2 leading-relaxed select-none">{data.description}</div>}

    </div>
  );
};

// 3. Verksamhetstjänst (Service Node - Yellow rounded pill)
const ServiceNode = ({ id, selected, data }: NodeProps) => {
  const updateLabel = useNodeLabelUpdater(id);
  const bg = getBgClass(data.tint, "yellow", data.activeOverlay, data);
  const handleColor = getHandleColor(data.tint, "yellow");
  return (
    <div className={`${bg} border-2 rounded-full p-2 px-3 shadow-md w-full h-full min-w-[140px] min-h-[50px] relative font-sans text-center flex flex-col justify-center`}>
      <StandardNodeResizer isVisible={selected} minWidth={140} minHeight={50} />
      <MultiSideHandles handleColor={handleColor} />
      <div className="flex items-center gap-1.5 justify-center">
        <svg className="w-3.5 h-3.5 text-amber-500 flex-shrink-0 select-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
          <circle cx="12" cy="12" r="10" />
          <path d="M8 12h8" />
        </svg>
        <input
          type="text"
          value={data.label || ""}
          onChange={(e) => updateLabel(e.target.value)}
          className="text-xs font-black bg-transparent border-none outline-none focus:bg-white/40 rounded px-1 w-full text-slate-900 text-center placeholder-amber-600/60 font-bold"
          placeholder="Namnge tjänst..."
        />
      </div>

    </div>
  );
};

// 4. Verksamhetsgränssnitt / Kanal (Interface Node - Yellow with channel icon)
const InterfaceNode = ({ id, selected, data }: NodeProps) => {
  const updateLabel = useNodeLabelUpdater(id);
  const bg = getBgClass(data.tint, "yellow", data.activeOverlay, data);
  const handleColor = getHandleColor(data.tint, "yellow");
  return (
    <div className={`${bg} border-2 rounded-lg p-3 shadow-md w-full h-full min-w-[140px] min-h-[55px] relative font-sans flex flex-col justify-between`}>
      <StandardNodeResizer isVisible={selected} minWidth={140} minHeight={55} />
      <MultiSideHandles handleColor={handleColor} />
      <div>
        <div className="flex justify-between items-start mb-1.5 select-none">
          <span className="text-[8px] font-bold text-amber-600 uppercase tracking-widest font-mono font-black">Gränssnitt (BA)</span>
          <svg className="w-3.5 h-3.5 text-amber-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <rect x="2" y="3" width="20" height="14" rx="2" />
            <line x1="8" y1="21" x2="16" y2="21" />
            <line x1="12" y1="17" x2="12" y2="21" />
          </svg>
        </div>
        <input
          type="text"
          value={data.label || ""}
          onChange={(e) => updateLabel(e.target.value)}
          className="text-xs font-black bg-transparent border-none outline-none focus:bg-white/40 rounded px-1 -mx-1 w-full text-slate-900 placeholder-amber-600/60"
          placeholder="Namnge gränssnitt..."
        />
      </div>
      {data.description && <div className="text-[9px] text-slate-500 mt-1 line-clamp-2 leading-relaxed select-none">{data.description}</div>}

    </div>
  );
};

// 5. Verksamhetsevent (Event Node - Yellow arrow style)
const EventNode = ({ id, selected, data }: NodeProps) => {
  const updateLabel = useNodeLabelUpdater(id);
  const bg = getBgClass(data.tint, "yellow", data.activeOverlay, data);
  const handleColor = getHandleColor(data.tint, "yellow");
  return (
    <div className={`${bg} border-2 rounded-r-2xl rounded-l-md p-3 shadow-md w-full h-full min-w-[140px] min-h-[55px] relative font-sans flex flex-col justify-between`}>
      <StandardNodeResizer isVisible={selected} minWidth={140} minHeight={55} />
      <MultiSideHandles handleColor={handleColor} />
      <div>
        <div className="flex justify-between items-start mb-1.5 select-none">
          <span className="text-[8px] font-bold text-amber-600 uppercase tracking-widest font-mono font-black">Event</span>
          <svg className="w-3.5 h-3.5 text-amber-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <circle cx="12" cy="12" r="10" />
            <polyline points="12 6 12 12 16 14" />
          </svg>
        </div>
        <input
          type="text"
          value={data.label || ""}
          onChange={(e) => updateLabel(e.target.value)}
          className="text-xs font-black bg-transparent border-none outline-none focus:bg-white/40 rounded px-1 -mx-1 w-full text-slate-900 placeholder-amber-600/60"
          placeholder="Namnge event..."
        />
      </div>
      {data.description && <div className="text-[9px] text-slate-500 mt-1 line-clamp-2 leading-relaxed select-none">{data.description}</div>}

    </div>
  );
};

// 19. Verksamhetsobjekt (Business Object Node - Yellow with Document symbol)
const BusinessObjectNode = ({ id, selected, data }: NodeProps) => {
  const updateLabel = useNodeLabelUpdater(id);
  const bg = getBgClass(data.tint, "yellow", data.activeOverlay, data);
  const handleColor = getHandleColor(data.tint, "yellow");
  return (
    <div className={`${bg} border-2 rounded-lg p-3 shadow-md w-full h-full min-w-[140px] min-h-[55px] relative font-sans flex flex-col justify-between`}>
      <StandardNodeResizer isVisible={selected} minWidth={140} minHeight={55} />
      <MultiSideHandles handleColor={handleColor} />
      <div>
        <div className="flex justify-between items-start mb-1.5 select-none">
          <span className="text-[8px] font-bold text-amber-600 uppercase tracking-widest font-mono font-black">Verksamhetsobjekt</span>
          <svg className="w-3.5 h-3.5 text-amber-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
            <polyline points="14 2 14 8 20 8" />
            <line x1="16" y1="13" x2="8" y2="13" />
          </svg>
        </div>
        <input
          type="text"
          value={data.label || ""}
          onChange={(e) => updateLabel(e.target.value)}
          className="text-xs font-black bg-transparent border-none outline-none focus:bg-white/40 rounded px-1 -mx-1 w-full text-slate-900 placeholder-amber-600/60"
          placeholder="Namnge verksamhetsobjekt..."
        />
      </div>
      {data.description && <div className="text-[9px] text-slate-500 mt-1 line-clamp-2 leading-relaxed select-none">{data.description}</div>}

    </div>
  );
};


// --- BLÅ NODER (Applikationsnivå / Application Layer) ---

// 6. Applikation (App Node - Blue/Teal with Component symbol)
const AppNode = ({ id, selected, data }: NodeProps) => {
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
const InfoNode = ({ id, selected, data }: NodeProps) => {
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


// --- GRÖNA NODER (Teknik/Infrastrukturnivå / Technology Layer) ---

// 8. Tekniknod / Infrastruktur (Tech Node - Green box with Server symbol)
const TechNode = ({ id, selected, data }: NodeProps) => {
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
const TechServiceNode = ({ id, selected, data }: NodeProps) => {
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

// 20. Databas Cylinder (Data Store Node - Blue Cylinder)
const DataStoreNode = ({ id, selected, data }: NodeProps) => {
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


// --- APM KOPPLING ---

// 10. APM Live Reference Node (Purple border indicating read-only live sync from APM Lens)
const ApmRefNode = ({ selected, data }: NodeProps) => (
  <div className="bg-slate-900 border-2 border-purple-500 text-slate-100 rounded-xl p-3 shadow-lg shadow-purple-950/20 w-full h-full min-w-[140px] min-h-[55px] relative font-sans select-none flex flex-col justify-between">
    <StandardNodeResizer isVisible={selected} minWidth={140} minHeight={55} />
    <MultiSideHandles handleColor="!bg-purple-500" />
    <div>
      <div className="flex justify-between items-start mb-1.5">
        <span className="text-[8px] font-bold text-purple-400 uppercase tracking-widest font-mono flex items-center gap-1">
          <span className="w-1.5 h-1.5 bg-emerald-400 rounded-full animate-pulse"></span>
          APM-Referens
        </span>
        <svg className="w-3.5 h-3.5 text-purple-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
        </svg>
      </div>
      <div className="text-xs font-black text-purple-100">{data.label}</div>
    </div>
    <div className="mt-2 pt-1.5 border-t border-slate-800 flex justify-between text-[7.5px] text-slate-500 font-mono">
      <span>Tempo: {data.tempo || 1}m</span>
      <span>Krit: {data.criticality || "High"}</span>
    </div>
  </div>
);


// ==================== OUNDGÄNGLIGA ELEMENT (Note-its & Grupper) ====================

// 15. Sticky Note (Post-it lapp - can change color and size dynamically)
const StickyNode = ({ id, selected, data }: NodeProps) => {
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
const GroupNode = ({ id, selected, data }: NodeProps) => {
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


// 21. Intressent (Stakeholder - Purple Users Icon)
const StakeholderNode = ({ id, selected, data }: NodeProps) => {
  const updateLabel = useNodeLabelUpdater(id);
  const bg = getBgClass(data.tint, "purple", data.activeOverlay, data);
  const handleColor = getHandleColor(data.tint, "purple");
  return (
    <div className={`${bg} border-2 rounded-lg p-3 shadow-md w-full h-full min-w-[140px] min-h-[55px] relative font-sans flex flex-col justify-between`}>
      <StandardNodeResizer isVisible={selected} minWidth={140} minHeight={55} />
      <MultiSideHandles handleColor={handleColor} />
      <div>
        <div className="flex justify-between items-start mb-1.5 select-none">
          <span className="text-[8px] font-bold text-violet-600 uppercase tracking-widest font-mono font-black">Intressent</span>
          <svg className="w-3.5 h-3.5 text-violet-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
            <circle cx="9" cy="7" r="4" />
            <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
            <path d="M16 3.13a4 4 0 0 1 0 7.75" />
          </svg>
        </div>
        <input
          type="text"
          value={data.label || ""}
          onChange={(e) => updateLabel(e.target.value)}
          className="text-xs font-black bg-transparent border-none outline-none focus:bg-white/40 rounded px-1 -mx-1 w-full text-slate-900 placeholder-violet-600/60"
          placeholder="Namnge intressent..."
        />
      </div>
      {data.description && <div className="text-[9px] text-slate-500 mt-1 line-clamp-2 leading-relaxed select-none">{data.description}</div>}

    </div>
  );
};

// 22. Utfall (Outcome - Purple Flag)
const OutcomeNode = ({ id, selected, data }: NodeProps) => {
  const updateLabel = useNodeLabelUpdater(id);
  const bg = getBgClass(data.tint, "purple", data.activeOverlay, data);
  const handleColor = getHandleColor(data.tint, "purple");
  return (
    <div className={`${bg} border-2 rounded-lg p-3 shadow-md w-full h-full min-w-[140px] min-h-[55px] relative font-sans flex flex-col justify-between`}>
      <StandardNodeResizer isVisible={selected} minWidth={140} minHeight={55} />
      <MultiSideHandles handleColor={handleColor} />
      <div>
        <div className="flex justify-between items-start mb-1.5 select-none">
          <span className="text-[8px] font-bold text-violet-600 uppercase tracking-widest font-mono font-black">Utfall (Outcome)</span>
          <svg className="w-3.5 h-3.5 text-violet-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
            <line x1="4" y1="22" x2="4" y2="15" />
          </svg>
        </div>
        <input
          type="text"
          value={data.label || ""}
          onChange={(e) => updateLabel(e.target.value)}
          className="text-xs font-black bg-transparent border-none outline-none focus:bg-white/40 rounded px-1 -mx-1 w-full text-slate-900 placeholder-violet-600/60"
          placeholder="Namnge utfall..."
        />
      </div>
      {data.description && <div className="text-[9px] text-slate-500 mt-1 line-clamp-2 leading-relaxed select-none">{data.description}</div>}

    </div>
  );
};

// 23. Värde (Value - Purple Diamond/Gem)
const ValueNode = ({ id, selected, data }: NodeProps) => {
  const updateLabel = useNodeLabelUpdater(id);
  const bg = getBgClass(data.tint, "purple", data.activeOverlay, data);
  const handleColor = getHandleColor(data.tint, "purple");
  return (
    <div className={`${bg} border-2 rounded-lg p-3 shadow-md w-full h-full min-w-[140px] min-h-[55px] relative font-sans flex flex-col justify-between`}>
      <StandardNodeResizer isVisible={selected} minWidth={140} minHeight={55} />
      <MultiSideHandles handleColor={handleColor} />
      <div>
        <div className="flex justify-between items-start mb-1.5 select-none">
          <span className="text-[8px] font-bold text-violet-600 uppercase tracking-widest font-mono font-black">Värde (Value)</span>
          <svg className="w-3.5 h-3.5 text-violet-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <polygon points="6 3 18 3 22 9 12 22 2 9" />
          </svg>
        </div>
        <input
          type="text"
          value={data.label || ""}
          onChange={(e) => updateLabel(e.target.value)}
          className="text-xs font-black bg-transparent border-none outline-none focus:bg-white/40 rounded px-1 -mx-1 w-full text-slate-900 placeholder-violet-600/60"
          placeholder="Namnge värde..."
        />
      </div>
      {data.description && <div className="text-[9px] text-slate-500 mt-1 line-clamp-2 leading-relaxed select-none">{data.description}</div>}

    </div>
  );
};

// 24. Värdesteg (Value Stage - Purple Chevron)
const ValueStageNode = ({ id, selected, data }: NodeProps) => {
  const updateLabel = useNodeLabelUpdater(id);
  const bg = getBgClass(data.tint, "purple", data.activeOverlay, data);
  const handleColor = getHandleColor(data.tint, "purple");
  return (
    <div className={`${bg} border-2 rounded-r-xl rounded-l-md p-3 shadow-md w-full h-full min-w-[140px] min-h-[55px] relative font-sans flex flex-col justify-between`}>
      <StandardNodeResizer isVisible={selected} minWidth={140} minHeight={55} />
      <MultiSideHandles handleColor={handleColor} />
      <div>
        <div className="flex justify-between items-start mb-1.5 select-none">
          <span className="text-[8px] font-bold text-violet-600 uppercase tracking-widest font-mono font-black">Värdesteg</span>
          <svg className="w-3.5 h-3.5 text-violet-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <polyline points="13 17 18 12 13 7" />
            <polyline points="6 17 11 12 6 7" />
          </svg>
        </div>
        <input
          type="text"
          value={data.label || ""}
          onChange={(e) => updateLabel(e.target.value)}
          className="text-xs font-black bg-transparent border-none outline-none focus:bg-white/40 rounded px-1 -mx-1 w-full text-slate-900 placeholder-violet-600/60"
          placeholder="Namnge värdesteg..."
        />
      </div>
      {data.description && <div className="text-[9px] text-slate-500 mt-1 line-clamp-2 leading-relaxed select-none">{data.description}</div>}

    </div>
  );
};

// 25. Roll (Role - Yellow Single User Silhouette)
const RoleNode = ({ id, selected, data }: NodeProps) => {
  const updateLabel = useNodeLabelUpdater(id);
  const bg = getBgClass(data.tint, "yellow", data.activeOverlay, data);
  const handleColor = getHandleColor(data.tint, "yellow");
  return (
    <div className={`${bg} border-2 rounded-lg p-3 shadow-md w-full h-full min-w-[140px] min-h-[55px] relative font-sans flex flex-col justify-between`}>
      <StandardNodeResizer isVisible={selected} minWidth={140} minHeight={55} />
      <MultiSideHandles handleColor={handleColor} />
      <div>
        <div className="flex justify-between items-start mb-1.5 select-none">
          <span className="text-[8px] font-bold text-amber-600 uppercase tracking-widest font-mono font-black">Roll</span>
          <svg className="w-3.5 h-3.5 text-amber-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
            <circle cx="12" cy="7" r="4" />
          </svg>
        </div>
        <input
          type="text"
          value={data.label || ""}
          onChange={(e) => updateLabel(e.target.value)}
          className="text-xs font-black bg-transparent border-none outline-none focus:bg-white/40 rounded px-1 -mx-1 w-full text-slate-900 placeholder-amber-600/60"
          placeholder="Namnge roll..."
        />
      </div>
      {data.description && <div className="text-[9px] text-slate-500 mt-1 line-clamp-2 leading-relaxed select-none">{data.description}</div>}

    </div>
  );
};

// 26. Beslutspunkt (Decision - Yellow Diamond/Split)
const DecisionNode = ({ id, selected, data }: NodeProps) => {
  const updateLabel = useNodeLabelUpdater(id);
  const bg = getBgClass(data.tint, "yellow", data.activeOverlay, data);
  const handleColor = getHandleColor(data.tint, "yellow");
  return (
    <div className={`${bg} border-2 rounded-xl p-3 shadow-md w-full h-full min-w-[140px] min-h-[55px] relative font-sans flex flex-col justify-between`}>
      <StandardNodeResizer isVisible={selected} minWidth={140} minHeight={55} />
      <MultiSideHandles handleColor={handleColor} />
      <div>
        <div className="flex justify-between items-start mb-1.5 select-none">
          <span className="text-[8px] font-bold text-amber-600 uppercase tracking-widest font-mono font-black">Beslutspunkt</span>
          <svg className="w-3.5 h-3.5 text-amber-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <path d="M16 3h5v5" />
            <path d="M8 3H3v5" />
            <path d="M12 21v-8" />
            <path d="m21 3-9 9-9-9" />
          </svg>
        </div>
        <input
          type="text"
          value={data.label || ""}
          onChange={(e) => updateLabel(e.target.value)}
          className="text-xs font-black bg-transparent border-none outline-none focus:bg-white/40 rounded px-1 -mx-1 w-full text-slate-900 placeholder-amber-600/60"
          placeholder="Fråga / Villkor..."
        />
      </div>
      {data.description && <div className="text-[9px] text-slate-500 mt-1 line-clamp-2 leading-relaxed select-none">{data.description}</div>}

    </div>
  );
};

// 27. Applikationstjänst (Application Service - Blue Rounded Pill with plug)
const AppServiceNode = ({ id, selected, data }: NodeProps) => {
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
const ComponentNode = ({ id, selected, data }: NodeProps) => {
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

// 29. Simbana (Swimlane - Issue #22 container element)
const SwimlaneNode = ({ id, selected, data }: NodeProps) => {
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


const nodeTypes = {
  // Canonical ArchiMate kinds
  stakeholder: StakeholderNode,
  goal: GoalNode,
  outcome: OutcomeNode,
  value: ValueNode,
  valueStream: ValueStreamNode,
  valueStage: ValueStageNode,
  capability: CapabilityNode,
  resource: ResourceNode,
  actor: ActorNode,
  team: ActorNode,
  person: RoleNode,
  vendor: ActorNode,
  role: RoleNode,
  process: ProcessNode,
  event: EventNode,
  decision: DecisionNode,
  businessService: ServiceNode,
  information: InfoNode,
  application: AppNode,
  integration: InterfaceNode,
  applicationService: AppServiceNode,
  component: ComponentNode,
  swimlane: SwimlaneNode,

  // Legacy mappings for backwards compatibility
  processNode: ProcessNode,
  actorNode: ActorNode,
  roleNode: RoleNode,
  serviceNode: ServiceNode,
  interfaceNode: InterfaceNode,
  eventNode: EventNode,
  decisionNode: DecisionNode,
  appNode: AppNode,
  appServiceNode: AppServiceNode,
  componentNode: ComponentNode,
  infoNode: InfoNode,
  techNode: TechNode,
  techServiceNode: TechServiceNode,
  apmRefNode: ApmRefNode,
  capabilityNode: CapabilityNode,
  resourceNode: ResourceNode,
  actionNode: ActionNode,
  valueStreamNode: ValueStreamNode,
  valueStageNode: ValueStageNode,
  driverNode: DriverNode,
  goalNode: GoalNode,
  outcomeNode: OutcomeNode,
  valueNode: ValueNode,
  stakeholderNode: StakeholderNode,
  businessObjectNode: BusinessObjectNode,
  dataStoreNode: DataStoreNode,
  stickyNode: StickyNode,
  groupNode: GroupNode,
  swimlaneNode: SwimlaneNode,
  // Canonical ArchiMate aliases from architecture.json (Issue #46)
  system: TechNode,
  technology: TechNode
};

const edgeTypes = {
  relationship: RelationshipEdge,
  default: RelationshipEdge
};

// ==================== APM SEED SELECTION CATALOG ====================
const DEFAULT_APM_CATALOG = [
  { id: "sys-1", name: "Kundportal", type: "Applikation", tempo: 1, criticality: "High", desc: "Mina Sidor webbgränssnitt." },
  { id: "sys-2", name: "Betalningsmotor", type: "Applikation", tempo: 24, criticality: "Critical", desc: "Kärnmotor för transaktioner." },
  { id: "sys-3", name: "Gamla Reskontran", type: "Applikation", tempo: 60, criticality: "High", desc: "COBOL-baserad bokföring." },
  { id: "sys-4", name: "CRM Core", type: "Applikation", tempo: 12, criticality: "Medium", desc: "Salesforce CRM integrationshubb." },
  { id: "sys-5", name: "Identity Service", type: "Applikation", tempo: 12, criticality: "Critical", desc: "Central autentisering." }
];

// ==================== SEAMLESS MULTI-VIEW PAGES ====================
interface ViewPage {
  id: string;
  name: string;
  nodes: Node[];
  edges: Edge[];
  architectureState?: "current" | "transition" | "target";
  reviewStatus?: "draft" | "review" | "reviewed";
  defaultLens?: LensId;
  defaultLensParameterId?: string;
  defaultLensOptionId?: string;
  revision?: number;
}

function EaStudioAppContent() {
  // --- STATE-DECLARATIONS ---
  const [folders, setFolders] = useState<Array<{ id: string; name: string }>>([]);
  const [boards, setBoards] = useState<Array<{ id: string; name: string; folderId: string | null; pageCount: number }>>([]);
  
  const [activeBoardId, setActiveBoardId] = useState<string | null>("board-ea-workflows");
  const [activeBoardName, setActiveBoardName] = useState<string>("EA Studio & APM Lens - Arbetsflöden och Metamodell");
  
  const [apmCatalog, setApmCatalog] = useState(DEFAULT_APM_CATALOG);
  const [isApmLoading, setIsApmLoading] = useState(false);

  const loadApmCatalog = useCallback(async () => {
    setIsApmLoading(true);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const res = await fetch(getApiUrl("/api/graph/nodes"), {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data) && data.length > 0) {
          const formatted = data.map((n: any) => ({
            id: n.id,
            name: n.name,
            type: n.type || "Applikation",
            tempo: n.tempo || 12,
            criticality: n.criticality || "Medium",
            desc: n.description || n.desc || ""
          }));
          setApmCatalog(formatted);
        }
      }
    } catch (err) {
      console.warn("Kunde inte hämta live APM-katalog från /api/graph/nodes:", err);
    } finally {
      setIsApmLoading(false);
    }
  }, []);

  useEffect(() => {
    loadApmCatalog();
  }, [loadApmCatalog]);
  
  const [pages, setPages] = useState<ViewPage[]>([
    {
      id: "page-1",
      name: "Strategi & Förmågor",
      nodes: [
        {
          id: "node-1",
          type: "actorNode",
          position: { x: 340, y: 75 },
          data: { label: "Kundcenter-medarbetare", description: "Hanterar kundregistrering via telefon och kontor." }
        },
        {
          id: "node-2",
          type: "processNode",
          position: { x: 340, y: 195 },
          data: { label: "Skapa onboarding-ärende", description: "Medarbetare registrerar nytt onboarding-ärende i CRM." }
        },
        {
          id: "node-3",
          type: "apmRefNode",
          position: { x: 335, y: 345 },
          data: { label: "CRM Core", tempo: 12, criticality: "Medium" }
        }
      ],
      edges: [
        { id: "e1-2", source: "node-1", target: "node-2", animated: true },
        { id: "e2-3", source: "node-2", target: "node-3" }
      ]
    },
    {
      id: "page-2",
      name: "System & Dataflöden",
      nodes: [],
      edges: []
    }
  ]);

  const [activePageId, setActivePageId] = useState<string>("page-1");

  // --- YJS MULTIPLAYER SYNC STATE ---
  const [yjsNodes, setYjsNodes] = useState<Y.Map<any> | null>(null);
  const [yjsEdges, setYjsEdges] = useState<Y.Map<any> | null>(null);
  const [presenceUsers, setPresenceUsers] = useState<any[]>([]);
  const [otherCursors, setOtherCursors] = useState<any[]>([]);
  const providerRef = useRef<any>(null);

  const getWsUrl = () => {
    const isDev = window.location.hostname === "localhost" && window.location.port !== "8080";
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const host = isDev ? "localhost:8080" : window.location.host;
    return `${protocol}//${host}/ws/`;
  };

  const [nodes, setNodes, onNodesChange] = useNodesState(pages[0].nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(pages[0].edges);

  const nodesRef = useRef<Node[]>([]);
  const edgesRef = useRef<Edge[]>([]);

  useEffect(() => {
    nodesRef.current = nodes;
  }, [nodes]);

  useEffect(() => {
    edgesRef.current = edges;
  }, [edges]);

  // Sync state changes in ReactFlow directly to Yjs shared maps
  const onNodesChangeWithSync = useCallback((changes: any) => {
    onNodesChange(changes);
    if (yjsNodes) {
      // JIT Self-Healing Seeding: Seed any missing local nodes into Yjs
      if (nodesRef.current.length > 0) {
        nodesRef.current.forEach(n => {
          if (yjsNodes.get(n.id) === undefined) {
            yjsNodes.set(n.id, sanitizeNodeForYjs(n));
          }
        });
      }

      changes.forEach((c: any) => {
        if (c.type === "position" && c.position) {
          const current = yjsNodes.get(c.id);
          if (current) {
            yjsNodes.set(c.id, sanitizeNodeForYjs({
              ...current,
              position: c.position
            }));
          }
        }
        if (c.type === "dimensions" && c.dimensions) {
          const current = yjsNodes.get(c.id);
          if (current) {
            yjsNodes.set(c.id, sanitizeNodeForYjs({
              ...current,
              style: {
                ...(current.style || {}),
                width: c.dimensions.width,
                height: c.dimensions.height
              }
            }));
          }
        }
        if (c.type === "remove") {
          yjsNodes.delete(c.id);
        }
      });
    }
  }, [onNodesChange, yjsNodes]);

  // Smart alignment guides state (Issue #2)
  const [guides, setGuides] = useState<Guide[]>([]);

  const onNodeDrag = useCallback((event: React.MouseEvent, node: Node) => {
    // If Alt / Option key is pressed, disable snapping
    if (event.altKey) {
      setGuides([]);
      return;
    }

    const currentNodes = nodesRef.current;
    const movingBox: Rect = {
      x: node.position.x,
      y: node.position.y,
      width: node.width ?? (node as any).measured?.width ?? Number(node.style?.width ?? 160),
      height: node.height ?? (node as any).measured?.height ?? Number(node.style?.height ?? 60)
    };

    const otherRects: Rect[] = currentNodes
      .filter(n => n.id !== node.id && !n.hidden)
      .map(n => ({
        x: n.position.x,
        y: n.position.y,
        width: n.width ?? (n as any).measured?.width ?? Number(n.style?.width ?? 160),
        height: n.height ?? (n as any).measured?.height ?? Number(n.style?.height ?? 60)
      }));

    if (!otherRects.length) {
      setGuides([]);
      return;
    }

    const lines = guideLines(otherRects);
    const threshold = 6;
    const snapped = snapMove(movingBox, lines, threshold, 24);
    setGuides(snapped.guides);

    if (snapped.guides.length > 0) {
      setNodes(nds =>
        nds.map(n =>
          n.id === node.id ? { ...n, position: { x: snapped.rect.x, y: snapped.rect.y } } : n
        )
      );
    }
  }, [setNodes]);

  const onNodeDragStop = useCallback(() => {
    setGuides([]);
  }, []);

  const onEdgesChangeWithSync = useCallback((changes: any) => {
    onEdgesChange(changes);
    if (yjsEdges) {
      // JIT Self-Healing Seeding: Seed any missing local edges into Yjs
      if (edgesRef.current.length > 0) {
        edgesRef.current.forEach(e => {
          if (yjsEdges.get(e.id) === undefined) {
            yjsEdges.set(e.id, sanitizeEdgeForYjs(e));
          }
        });
      }

      changes.forEach((c: any) => {
        if (c.type === "remove") {
          yjsEdges.delete(c.id);
        }
      });
    }
  }, [onEdgesChange, yjsEdges]);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [nodeContextMenu, setNodeContextMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [historyNodeId, setHistoryNodeId] = useState<string | null>(null);
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [showMatrixModal, setShowMatrixModal] = useState(false);
  const [showCompareModal, setShowCompareModal] = useState(false);
  const [showChildrenModal, setShowChildrenModal] = useState(false);
  const [activeOverlay, setActiveOverlay] = useState<"standard" | "time" | "security" | "lifecycle">("standard");

  // Spår A (#78–#82): Data-driven Lenses, Multi-page Compare, Propose Impacts, Workspace Catalog & Versions, Follow Collaborator
  const [activeLensId, setActiveLensId] = useState<LensId>("standard");
  const [lensParameterId, setLensParameterId] = useState<string | undefined>(undefined);
  const [lensOptionId, setLensOptionId] = useState<string | undefined>(undefined);
  const [lensEvaluation, setLensEvaluation] = useState<LensEvaluationResult | null>(null);
  const [activeLensBucketKey, setActiveLensBucketKey] = useState<string | null>(null);
  const [showPageCompareModal, setShowPageCompareModal] = useState(false);
  const [showProposeImpactsModal, setShowProposeImpactsModal] = useState(false);
  const [workspaceModalTab, setWorkspaceModalTab] = useState<"catalog" | "versions" | null>(null);
  const [followingClientId, setFollowingClientId] = useState<number | null>(null);
  const followingClientRef = useRef<number | null>(null);
  useEffect(() => {
    followingClientRef.current = followingClientId;
  }, [followingClientId]);

  // States only used for crafting NEW nodes (spawning fallback)
  const [newNodeLabel, setNewNodeLabel] = useState("");
  const [newNodeType, setNewNodeType] = useState<any>("processNode");
  const [newNodeDesc, setNewNodeDesc] = useState("");
  const [activePaletteGroup, setActivePaletteGroup] = useState<string>("business");
  const [showPalette, setShowPalette] = useState<boolean>(false);
  const [showShortcuts, setShowShortcuts] = useState<boolean>(false);
  const [toolbarTab, setToolbarTab] = useState<"start" | "analysis" | "view">("start");

  // Tab Rename States
  const [editingPageId, setEditingPageId] = useState<string | null>(null);
  const [editingPageName, setEditingPageName] = useState<string>("");

  // Collapsible panels state with localStorage persistence (Issues #7 & #8)
  const [isLeftSidebarOpen, setIsLeftSidebarOpen] = useState<boolean>(() => {
    const saved = localStorage.getItem("ea_left_sidebar_open");
    return saved !== null ? saved === "true" : true;
  });
  const [isInspectorOpen, setIsInspectorOpen] = useState<boolean>(() => {
    const saved = localStorage.getItem("ea_inspector_open");
    return saved !== null ? saved === "true" : true;
  });

  const toggleLeftSidebar = useCallback(() => {
    setIsLeftSidebarOpen(prev => {
      const next = !prev;
      localStorage.setItem("ea_left_sidebar_open", String(next));
      return next;
    });
  }, []);

  const toggleInspector = useCallback(() => {
    setIsInspectorOpen(prev => {
      const next = !prev;
      localStorage.setItem("ea_inspector_open", String(next));
      return next;
    });
  }, []);

  // Keyboard shortcuts ('B' for left sidebar, 'I' for inspector)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
        return;
      }
      if (e.key.toLowerCase() === "b" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        toggleLeftSidebar();
      } else if (e.key.toLowerCase() === "i" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        toggleInspector();
      } else if (e.key.toLowerCase() === "p" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setShowPalette(prev => !prev);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [toggleLeftSidebar, toggleInspector]);

  // Left Sidebar Unified Explorer Tab States
  const [leftSidebarTab, setLeftSidebarTab] = useState<"boards" | "apm">("boards");
  const [sidebarSearch, setSidebarSearch] = useState("");
  const [elementSearch, setElementSearch] = useState(""); // Semantisk sökning!

  // Get active node being edited
  const selectedNode = nodes.find(n => n.id === selectedNodeId);

  // Milestone/Snapshot history state
  interface CheckpointRecord {
    id: string;
    name: string;
    timestamp: string;
    nodeCount: number;
    edgeCount?: number;
    nodes?: Node[];
    edges?: Edge[];
  }

  const [checkpoints, setCheckpoints] = useState<CheckpointRecord[]>([
    { id: "cp-1", name: "Workshop 1: Kundresan Kartlagd", timestamp: "Torsdag 14:30", nodeCount: 3 }
  ]);

  // Modal batch publish state
  const [showPublishModal, setShowPublishModal] = useState(false);
  const [publishForm, setPublishPublishForm] = useState<Array<{ id: string; name: string; owner: string; tempo: number; criticality: string }>>([]);
  const [saveError, setSaveError] = useState<string | null>(null);

  const { setViewport } = useReactFlow();
  const rf = useReactFlow();

  useEffect(() => {
    (window as unknown as { __ea_rf?: unknown }).__ea_rf = rf;
    return () => {
      delete (window as unknown as { __ea_rf?: unknown }).__ea_rf;
    };
  }, [rf]);

  // ==================== WORKSPACE PERSISTENCE LOGIC (FIRESTORE) ====================
  
  const checkAuthError = useCallback((res: Response) => {
    return notifyIfUnauthorized(res);
  }, []);

  const handleLoadBoard = useCallback(async (boardId: string) => {
    try {
      const token = localStorage.getItem("labb_token");
      const res = await fetch(getApiUrl(`/api/boards/${boardId}`), {
        headers: { "Authorization": `Bearer ${token}` }
      });

      if (checkAuthError(res)) return;
      if (res.ok) {
        const board = await res.json();
        
        if (board.pages && board.pages.length > 0) {
          setPages(board.pages);
          const firstPage = board.pages[0];
          setNodes(firstPage.nodes || []);
          setEdges(firstPage.edges || []);
          setActivePageId(firstPage.id);
        } else {
          setPages([{ id: "page-1", name: "Strategi & Förmågor", nodes: [], edges: [] }]);
          setNodes([]);
          setEdges([]);
          setActivePageId("page-1");
        }

        setActiveBoardId(boardId);
        setActiveBoardName(board.name);
        setSelectedNodeId(null);
        setSelectedEdgeId(null);
        
        // Auto-center viewport
        setTimeout(() => setViewport({ x: 100, y: 100, zoom: 0.85 }), 100);
      }
    } catch (err) {
      console.error("Kunde inte läsa in vald board:", err);
    }
  }, [checkAuthError, setEdges, setNodes, setViewport]);

  const loadWorkspaceCatalog = useCallback(async (searchQuery: string = "") => {
    try {
      const token = localStorage.getItem("labb_token");
      const headers = { "Authorization": `Bearer ${token}` };

      // Load folders
      const resFolders = await fetch(getApiUrl("/api/folders"), { headers });
      if (checkAuthError(resFolders)) return;
      if (resFolders.ok) {
        const list = await resFolders.json();
        setFolders(list);
      }

      // Load boards metadata (can accept optional searchElement filter)
      const queryParam = searchQuery ? `?searchElement=${encodeURIComponent(searchQuery)}` : "";
      const resBoards = await fetch(getApiUrl(`/api/boards${queryParam}`), { headers });
      if (checkAuthError(resBoards)) return;
      if (resBoards.ok) {
        const list = await resBoards.json();
        setBoards(list);

        // Auto-load the EA Metamodel board on initial startup
        const defaultBoard = list.find((b: any) => b.id === "board-ea-workflows") || list[0];
        if (defaultBoard) {
          void handleLoadBoard(defaultBoard.id);
        }
      }
    } catch (err) {
      console.error("Kunde inte läsa in katalog-data från API:", err);
    }
  }, [checkAuthError, handleLoadBoard]);

  useEffect(() => {
    void loadWorkspaceCatalog();
  }, [loadWorkspaceCatalog]);

  // YJS Websocket Room Connection & State Synchronization (Fas 3 multiplayer)
  useEffect(() => {
    if (!activeBoardId || !activePageId) return;

    const ydoc = new Y.Doc();
    const wsUrl = getWsUrl();
    
    // Create connection room dedicated to the active page of the active board
    const roomName = `${activeBoardId}-${activePageId}`;
    const provider = new WebsocketProvider(wsUrl, roomName, ydoc);
    providerRef.current = provider;

    const ynodes = ydoc.getMap<any>("nodes");
    const yedges = ydoc.getMap<any>("edges");

    // Synchronous seeding on mount to break the synchronization paradox!
    // This writes the database nodes to Yjs before any remote sync messages can arrive.
    const initialNodes = nodesRef.current;
    const initialEdges = edgesRef.current;

    if (initialNodes.length > 0) {
      initialNodes.forEach(n => {
        if (ynodes.get(n.id) === undefined) {
          ynodes.set(n.id, sanitizeNodeForYjs(n));
        }
      });
    }
    if (initialEdges.length > 0) {
      initialEdges.forEach(e => {
        if (yedges.get(e.id) === undefined) {
          yedges.set(e.id, sanitizeEdgeForYjs(e));
        }
      });
    }

    // Seed local user profile details into Yjs Awareness (for presence list)
    const user = JSON.parse(localStorage.getItem("labb_user") || '{"name": "Gäst", "email": "guest@example.org"}');
    const colorStyle = Boolean(user.email && user.email !== "guest@example.org" && user.email !== "dev@example.org")
      ? "text-purple-400 font-bold border-purple-500"
      : "text-slate-400 border-slate-500";
      
    provider.awareness.setLocalStateField("user", {
      name: user.name,
      color: colorStyle
    });

    // Track online workshop members and cursors inside this specific board room
    provider.awareness.on("change", () => {
      const states = Array.from(provider.awareness.getStates().entries());
      
      const activeNames = states
        .map(([clientId, s]: any) => (s.user ? { ...s.user, clientId, viewport: s.viewport } : null))
        .filter(Boolean);
      setPresenceUsers(activeNames);

      // Follow Collaborator (#82): smoothly mirror followed participant's viewport
      if (followingClientRef.current !== null) {
        const followed = states.find(([cid]: any) => cid === followingClientRef.current);
        const remoteVp = followed?.[1]?.viewport;
        if (remoteVp && typeof remoteVp.x === "number" && typeof remoteVp.zoom === "number") {
          setViewport({ x: remoteVp.x, y: remoteVp.y, zoom: remoteVp.zoom }, { duration: 150 });
        }
      }

      const cursors = states
        .filter(([clientId]: any) => clientId !== ydoc.clientID)
        .map(([clientId, s]: any) => {
          if (s.user && s.cursor) {
            return {
              id: clientId,
              name: s.user.name,
              x: s.cursor.x,
              y: s.cursor.y,
              color: s.user.color
            };
          }
          return null;
        })
        .filter(Boolean);
      setOtherCursors(cursors as any[]);
    });

    // Synchronize remote changes into ReactFlow local state
    const syncNodesFromYjs = (event: any) => {
      // CRITICAL: Prevent infinite loops by ignoring local transactions!
      // Local changes are already applied in our local React state, so we only
      // apply changes from remote peers (transaction.local === false).
      if (event.transaction.local) return;

      const remoteNodes: Node[] = [];
      ynodes.forEach((val, id) => {
        const rawNode = val && typeof val.toJSON === "function" ? val.toJSON() : val;
        remoteNodes.push({ id, ...rawNode });
      });

      console.log(`[YJS SYNC NODES] Received ${remoteNodes.length} nodes from Yjs. Local state nodes: ${nodesRef.current.length}`);

      const parsedNodes = remoteNodes.map(n => ({
        id: n.id,
        type: n.type,
        position: n.position,
        data: n.data,
        style: n.style
      }));

      setNodes(parsedNodes);
    };

    const syncEdgesFromYjs = (event: any) => {
      // CRITICAL: Prevent infinite loops by ignoring local transactions!
      if (event.transaction.local) return;

      const remoteEdges: Edge[] = [];
      yedges.forEach((val, id) => {
        const rawEdge = val && typeof val.toJSON === "function" ? val.toJSON() : val;
        remoteEdges.push({ id, ...rawEdge });
      });
      
      console.log(`[YJS SYNC EDGES] Received ${remoteEdges.length} edges from Yjs. Local state edges: ${edgesRef.current.length}`);

      const parsedEdges = remoteEdges.map(e => ({
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: (e as any).sourceHandle,
        targetHandle: (e as any).targetHandle,
        type: e.type || "relationship",
        data: e.data,
        animated: e.animated,
        markerEnd: e.markerEnd,
        markerStart: e.markerStart,
        style: e.style,
        label: e.label,
        labelStyle: e.labelStyle,
        labelBgStyle: e.labelBgStyle
      }));

      setEdges(parsedEdges);
    };

    ynodes.observe(syncNodesFromYjs);
    yedges.observe(syncEdgesFromYjs);

    setYjsNodes(ynodes);
    setYjsEdges(yedges);
    activeYjsRef.nodes = ynodes;
    activeYjsRef.edges = yedges;

    // Safe auto-seeding of empty Yjs shared maps with local board/page state
    const performSafeAutoSeeding = () => {
      const currentNodes = nodesRef.current;
      const currentEdges = edgesRef.current;

      if (currentNodes.length > 0) {
        currentNodes.forEach(n => {
          if (ynodes.get(n.id) === undefined) {
            ynodes.set(n.id, sanitizeNodeForYjs(n));
          }
        });
      }
      if (currentEdges.length > 0) {
        currentEdges.forEach(e => {
          if (yedges.get(e.id) === undefined) {
            yedges.set(e.id, sanitizeEdgeForYjs(e));
          }
        });
      }
    };

    // Check if synced already, otherwise hook into 'sync' event
    if (provider.synced) {
      performSafeAutoSeeding();
    } else {
      provider.on("sync", (isSynced: boolean) => {
        if (isSynced) {
          performSafeAutoSeeding();
        }
      });
    }

    return () => {
      activeYjsRef.nodes = null;
      activeYjsRef.edges = null;
      provider.destroy();
      ydoc.destroy();
      providerRef.current = null;
      setOtherCursors([]);
    };
  }, [activeBoardId, activePageId, setEdges, setNodes, setViewport]);

  // Trigger semantic query fetch
  const handleTriggerSemanticSearch = () => {
    void loadWorkspaceCatalog(elementSearch);
  };

  const handleSaveBoard = async () => {
    if (!activeBoardId) return;

    // Sync active page before saving
    const syncedPages = pages.map(p => {
      if (p.id === activePageId) {
        return { ...p, nodes, edges };
      }
      return p;
    });

    try {
      const token = localStorage.getItem("labb_token");
      const res = await fetch(getApiUrl("/api/boards"), {
        method: "POST",
        headers: { 
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({
          id: activeBoardId,
          name: activeBoardName,
          folderId: boards.find(b => b.id === activeBoardId)?.folderId || null,
          pages: syncedPages
        })
      });

      if (checkAuthError(res)) return;
      if (res.ok) {
        setSaveError(null);
        alert(`Sparat! Din whiteboard "${activeBoardName}" är nu sparad i PostgreSQL.`);
        loadWorkspaceCatalog(elementSearch);
      } else {
        const errBody = await res.json().catch(() => ({ error: res.statusText }));
        setSaveError(
          `Kunde inte spara "${activeBoardName}" (${res.status}): ${errBody?.error || "Databasfel vid sparning."}`
        );
      }
    } catch (err) {
      console.error("Kunde inte spara board:", err);
      setSaveError(`Nätverks- eller serverfel vid sparning av "${activeBoardName}". Ändringar har ej sparats i databasen.`);
    }
  };

  const handleExportSvg = () => {
    if (!activePageId) return;
    const pageName = pages.find(p => p.id === activePageId)?.name || "Flik";
    const boardNameSafe = activeBoardName.replace(/[^a-z0-9]/gi, "_").toLowerCase();
    const pageNameSafe = pageName.replace(/[^a-z0-9]/gi, "_").toLowerCase();
    const fileName = `${boardNameSafe}_${pageNameSafe}.svg`;
    try {
      const svgString = generateSvg(nodes, edges, pageName, lensEvaluation);
      downloadSvg(svgString, fileName);
    } catch (err) {
      console.error("Misslyckades att exportera SVG:", err);
      alert("SVG-export misslyckades.");
    }
  };

  const handleAutoLayout = (direction: "TB" | "LR" = "TB") => {
    try {
      const res = layoutCanvasNodes(nodes, edges, { direction });
      const routed = routeCanvasEdgesClient(res.nodes, res.edges, { forceAutoRoute: true });
      const placed = placeEdgeLabelsClient(res.nodes, res.edges, routed);
      const nextEdges = res.edges.map(e => {
        const g = routed.get(e.id);
        const pl = placed.get(e.id);
        return g
          ? {
              ...e,
              sourceHandle: g.sourceHandle,
              targetHandle: g.targetHandle,
              data: { ...e.data, waypoints: g.waypoints, autoRouted: true, labelPosition: pl?.fraction ?? 0.5 }
            }
          : e;
      });
      setNodes(res.nodes);
      setEdges(nextEdges);
      const yNodes = activeYjsRef.nodes;
      if (yNodes) {
        res.nodes.forEach(n => yNodes.set(n.id, sanitizeNodeForYjs(n)));
      }
      const yEdges = activeYjsRef.edges;
      if (yEdges) {
        nextEdges.forEach(e => yEdges.set(e.id, sanitizeEdgeForYjs(e)));
      }
    } catch (err) {
      console.error("Auto-layout misslyckades:", err);
    }
  };

  // Spår A (#79): Explicit A* Orthogonal Rip-up & Reroute without moving nodes
  const handleRunOrthogonalAutoRoute = useCallback(() => {
    const routed = routeCanvasEdgesClient(nodes, edges, { forceAutoRoute: true });
    const placed = placeEdgeLabelsClient(nodes, edges, routed);
    const updatedEdges = edges.map(e => {
      const g = routed.get(e.id);
      const pl = placed.get(e.id);
      if (!g) return e;
      return {
        ...e,
        sourceHandle: g.sourceHandle,
        targetHandle: g.targetHandle,
        data: {
          ...e.data,
          routing: "orthogonal" as const,
          waypoints: g.waypoints,
          autoRouted: true,
          labelPosition: pl?.fraction ?? e.data?.labelPosition ?? 0.5
        }
      };
    });
    setEdges(updatedEdges);
    const yEdges = activeYjsRef.edges;
    if (yEdges) {
      updatedEdges.forEach(e => yEdges.set(e.id, sanitizeEdgeForYjs(e)));
    }
  }, [nodes, edges, setEdges]);

  // Spår A (#80): Evaluate data-driven lens against backend APM graph & persist defaultLens
  const handleSelectLens = useCallback(
    async (lensId: LensId, paramId?: string, optId?: string) => {
      setActiveLensId(lensId);
      setLensParameterId(paramId);
      setLensOptionId(optId);
      setActiveLensBucketKey(null);
      setPages(prev =>
        prev.map(p =>
          p.id === activePageId
            ? { ...p, defaultLens: lensId, defaultLensParameterId: paramId, defaultLensOptionId: optId }
            : p
        )
      );

      if (lensId === "standard") {
        setLensEvaluation(null);
        return;
      }

      try {
        const token = localStorage.getItem("labb_token") || "";
        const res = await fetch(getApiUrl("/api/lenses/evaluate"), {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({
            nodes: nodesRef.current,
            edges: edgesRef.current,
            lensId,
            parameterId: paramId,
            optionId: optId
          })
        });
        if (res.ok) {
          const evalData: LensEvaluationResult = await res.json();
          setLensEvaluation(evalData);
        }
      } catch (err) {
        console.error("Kunde inte utvärdera lins:", err);
      }
    },
    [activePageId]
  );

  // Re-evaluate active lens when nodes/edges count changes
  useEffect(() => {
    if (activeLensId !== "standard") {
      void handleSelectLens(activeLensId, lensParameterId, lensOptionId);
    }
  }, [nodes.length, edges.length, activeLensId, lensParameterId, lensOptionId, handleSelectLens]);

  // Spår A (#82): Create next architecture state tab (Nuläge -> Omställning -> Målbild)
  const handleCreateNextStatePage = async () => {
    if (!activeBoardId || !activePageId) return;
    try {
      const token = localStorage.getItem("labb_token") || "";
      const currPage = pages.find(p => p.id === activePageId);
      const pruneRetired = currPage?.architectureState === "transition";
      // Save current page state first so backend clones latest nodes/edges
      const syncedPages = pages.map(p => (p.id === activePageId ? { ...p, nodes, edges } : p));
      const saveRes = await fetch(getApiUrl("/api/boards"), {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          id: activeBoardId,
          name: activeBoardName,
          folderId: boards.find(b => b.id === activeBoardId)?.folderId || null,
          pages: syncedPages
        })
      });
      if (!saveRes.ok) {
        const errBody = await saveRes.json().catch(() => ({ error: saveRes.statusText }));
        setSaveError(`Kunde inte spara fliken innan nästa tillstånd skapades (${saveRes.status}): ${errBody?.error || "Databasfel."}`);
        return;
      }

      const res = await fetch(
        getApiUrl(`/api/boards/${encodeURIComponent(activeBoardId)}/pages/${encodeURIComponent(activePageId)}/next-state`),
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ pruneRetired })
        }
      );
      if (res.ok) {
        const data = await res.json();
        if (data.board?.pages) {
          setPages(data.board.pages);
          setNodes(data.page.nodes || []);
          setEdges(data.page.edges || []);
          setActivePageId(data.page.id);
        }
      }
    } catch (err) {
      console.error("Kunde inte skapa nästa läge:", err);
    }
  };

  // Spår A (#82): 1-click context-aware expansion from APM Graph
  const handleExpandFromApmGraph = async (nodeId: string) => {
    const anchor = nodes.find(n => n.id === nodeId);
    if (!anchor) return;
    setNodeContextMenu(null);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const existingApmIds = nodes
        .map(n => n.data?.reference || n.data?.apmId)
        .filter(Boolean);
      const res = await fetch(getApiUrl("/api/ea/expand-node"), {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          anchorNodeId: anchor.id,
          anchorX: anchor.position.x,
          anchorY: anchor.position.y,
          apmId: anchor.data?.reference || anchor.data?.apmId,
          label: anchor.data?.label,
          nodeType: anchor.type,
          existingApmIds
        })
      });
      if (res.ok) {
        const data = await res.json();
        if (data.spawnedNodes?.length > 0) {
          const combinedNodes = [...nodes, ...data.spawnedNodes];
          const combinedEdges = [...edges, ...data.spawnedEdges];
          const routed = routeCanvasEdgesClient(combinedNodes, combinedEdges);
          const nextEdges = combinedEdges.map(e => {
            const g = routed.get(e.id);
            return g && e.id.startsWith("edge-exp-")
              ? { ...e, sourceHandle: g.sourceHandle, targetHandle: g.targetHandle, data: { ...e.data, waypoints: g.waypoints, autoRouted: true } }
              : e;
          });
          setNodes(combinedNodes);
          setEdges(nextEdges);
          if (yjsNodes) data.spawnedNodes.forEach((n: Node) => yjsNodes.set(n.id, sanitizeNodeForYjs(n)));
          if (yjsEdges) nextEdges.forEach((e: Edge) => yjsEdges.set(e.id, sanitizeEdgeForYjs(e)));
        } else {
          alert(data.summary || "Inga fler grannar att hämta från APM-grafen.");
        }
      }
    } catch (err) {
      console.error("Utvidgning från APM-graf misslyckades:", err);
    }
  };

  // Memoized routing & lens context values for canvas rendering (#79, #80)
  const routingAndLensContext = useMemo(() => {
    const routed = routeCanvasEdgesClient(nodes, edges);
    const placedLabels = placeEdgeLabelsClient(nodes, edges, routed);
    const dimmedNodeIds = new Set<string>();
    if (lensEvaluation && activeLensBucketKey) {
      for (const n of nodes) {
        const st = lensEvaluation.nodeStyles?.[n.id];
        if (st && st.bucketKey !== activeLensBucketKey) {
          dimmedNodeIds.add(n.id);
        }
      }
    }
    return { placedLabels, dimmedNodeIds };
  }, [nodes, edges, lensEvaluation, activeLensBucketKey]);

  const renderedNodes = useMemo(() => {
    if (!lensEvaluation || activeLensId === "standard") return nodes;
    return nodes.map(n => {
      const ls = lensEvaluation.nodeStyles?.[n.id];
      if (!ls) return n;
      const lensDimmed = activeLensBucketKey !== null && ls.bucketKey !== activeLensBucketKey;
      return {
        ...n,
        data: {
          ...n.data,
          lensStyle: ls,
          lensDimmed
        }
      };
    });
  }, [nodes, lensEvaluation, activeLensId, activeLensBucketKey]);

  const handleCreateNewBoard = async (folderId: string | null) => {
    const name = prompt("Vad ska din nya rittavla (board) heta?", "Ny Rittavla");
    if (!name) return;

    const newId = `board-${Date.now()}`;
    const defaultPages = [
      { id: "page-1", name: "Strategi & Förmågor", nodes: [], edges: [] }
    ];

    try {
      const token = localStorage.getItem("labb_token");
      const res = await fetch(getApiUrl("/api/boards"), {
        method: "POST",
        headers: { 
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({
          id: newId,
          name,
          folderId,
          pages: defaultPages
        })
      });

      if (checkAuthError(res)) return;
      if (res.ok) {
        setSaveError(null);
        setPages(defaultPages);
        setNodes([]);
        setEdges([]);
        setActivePageId("page-1");
        setActiveBoardId(newId);
        setActiveBoardName(name);
        setSelectedNodeId(null);
        setSelectedEdgeId(null);
        loadWorkspaceCatalog(elementSearch);
      } else {
        const errBody = await res.json().catch(() => ({ error: res.statusText }));
        setSaveError(`Kunde inte skapa rittavla "${name}" (${res.status}): ${errBody?.error || "Databasfel."}`);
      }
    } catch (err) {
      console.error("Kunde inte skapa board:", err);
      setSaveError(`Nätverksfel vid skapande av rittavla "${name}".`);
    }
  };

  const handleCreateNewFolder = async () => {
    const name = prompt("Vad ska den nya domänmappen heta?", "Ny Domän");
    if (!name) return;

    try {
      const token = localStorage.getItem("labb_token");
      const res = await fetch(getApiUrl("/api/folders"), {
        method: "POST",
        headers: { 
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({ name })
      });

      if (checkAuthError(res)) return;
      if (res.ok) {
        loadWorkspaceCatalog(elementSearch);
      }
    } catch (err) {
      console.error("Kunde inte skapa mapp:", err);
    }
  };

  const handleDeleteActiveBoard = async () => {
    if (!activeBoardId) return;
    if (!confirm(`Är du säker på att du vill ta bort whiteboarden "${activeBoardName}" permanent?`)) return;

    try {
      const token = localStorage.getItem("labb_token");
      const res = await fetch(getApiUrl(`/api/boards/${activeBoardId}`), {
        method: "DELETE",
        headers: { "Authorization": `Bearer ${token}` }
      });

      if (checkAuthError(res)) return;
      if (res.ok) {
        setActiveBoardId(null);
        setActiveBoardName("Ingen board aktiv");
        setPages([{ id: "page-1", name: "Tom", nodes: [], edges: [] }]);
        setNodes([]);
        setEdges([]);
        loadWorkspaceCatalog(elementSearch);
      }
    } catch (err) {
      console.error("Kunde inte radera board:", err);
    }
  };

  // ==================== END PERSISTENCE ====================

  const onConnect = useCallback(
    (params: Connection | Edge) => {
      const edgeId = `edge-${Date.now()}`;
      const newEdge: any = {
        id: edgeId,
        source: params.source || "",
        target: params.target || "",
        sourceHandle: params.sourceHandle,
        targetHandle: params.targetHandle,
        type: "relationship",
        markerEnd: { type: MarkerType.ArrowClosed, color: "#a855f7" },
        style: { strokeWidth: 2, stroke: "#a855f7" },
        data: {
          label: "",
          relationType: "association",
          routing: "orthogonal",
          waypoints: [],
          labelPosition: 0.5
        }
      };

      setEdges((eds) => addEdge(newEdge, eds));
      if (yjsEdges) {
        yjsEdges.set(edgeId, sanitizeEdgeForYjs(newEdge));
      }
    },
    [setEdges, yjsEdges]
  );

  // Allow lifting off edge ends and reconnecting to another handle/node
  const onReconnect = useCallback(
    (oldEdge: Edge, newConnection: Connection) => {
      setEdges((els) => reconnectEdge(oldEdge, newConnection, els));
      if (yjsEdges) {
        setEdges((currentEdges) => {
          const updated = reconnectEdge(oldEdge, newConnection, currentEdges);
          const newEdge = updated.find((e) => e.id === oldEdge.id);
          if (newEdge) {
            yjsEdges.set(oldEdge.id, sanitizeEdgeForYjs(newEdge));
          }
          return updated;
        });
      }
    },
    [setEdges, yjsEdges]
  );

  // Expose test automation hook for deterministic E2E edge creation
  useEffect(() => {
    (window as any).__ea_createEdge = (sourceId: string, targetId: string) => {
      onConnect({ source: sourceId, target: targetId } as any);
    };
  }, [onConnect]);

  const handleUpdateEdgeRelationType = (relationType: string) => {
    if (!selectedEdgeId) return;
    setEdges(eds => eds.map(e => {
      if (e.id === selectedEdgeId) {
        let stroke = e.style?.stroke || "#a855f7";
        let strokeDasharray = e.style?.strokeDasharray;
        let strokeWidth = e.style?.strokeWidth || 2;
        if (relationType === "dependsOn" || relationType === "DEPENDS_ON") {
          stroke = "#f43f5e";
          strokeWidth = 2.5;
        } else if (relationType === "replaces") {
          stroke = "#fb923c";
          strokeDasharray = "7 4";
          strokeWidth = 2.5;
        } else if (relationType === "dataFlow" || relationType === "DATA_FLOW") {
          stroke = "#38bdf8";
          strokeDasharray = "6 4";
        } else if (relationType === "precedes") {
          stroke = "#f59e0b";
        } else if (relationType === "composition") {
          stroke = "#a855f7";
          strokeWidth = 2.5;
        }
        const updated = {
          ...e,
          data: { ...e.data, relationType },
          style: { ...e.style, stroke, strokeDasharray, strokeWidth }
        };
        if (yjsEdges) yjsEdges.set(e.id, sanitizeEdgeForYjs(updated));
        return updated;
      }
      return e;
    }));
  };

  const handleUpdateEdgeRouting = (routing: "orthogonal" | "smooth" | "straight") => {
    if (!selectedEdgeId) return;
    setEdges(eds => eds.map(e => {
      if (e.id === selectedEdgeId) {
        const updated = { ...e, data: { ...e.data, routing } };
        if (yjsEdges) yjsEdges.set(e.id, sanitizeEdgeForYjs(updated));
        return updated;
      }
      return e;
    }));
  };

  const handleUpdateEdgeIntegrationField = (field: string, value: string) => {
    if (!selectedEdgeId) return;
    setEdges(eds => eds.map(e => {
      if (e.id === selectedEdgeId) {
        const updated = { ...e, data: { ...e.data, [field]: value } };
        if (yjsEdges) yjsEdges.set(e.id, sanitizeEdgeForYjs(updated));
        return updated;
      }
      return e;
    }));
  };

  const handleClearEdgeWaypoints = () => {
    if (!selectedEdgeId) return;
    setEdges(eds => eds.map(e => {
      if (e.id === selectedEdgeId) {
        const updated = { ...e, data: { ...e.data, waypoints: [] } };
        if (yjsEdges) yjsEdges.set(e.id, sanitizeEdgeForYjs(updated));
        return updated;
      }
      return e;
    }));
  };

  const onNodeClick = useCallback((_event: React.MouseEvent, node: Node) => {
    setSelectedNodeId(node.id);
    setSelectedEdgeId(null); // Deselect edge
    setSelectedFolderId(null); // Deselect folder
    setNodes(nds => nds.map(n => ({ ...n, selected: n.id === node.id })));
  }, [setNodes]);

  const onEdgeClick = useCallback((_event: React.MouseEvent, edge: Edge) => {
    setSelectedEdgeId(edge.id);
    setSelectedNodeId(null); // Deselect node
    setSelectedFolderId(null); // Deselect folder
    setNodes(nds => nds.map(n => n.selected ? { ...n, selected: false } : n));
  }, [setNodes]);

  const handleUpdateActiveFolderName = async (name: string) => {
    if (!selectedFolderId) return;
    const folder = folders.find(f => f.id === selectedFolderId);
    if (!folder) return;
    
    setFolders(prev => prev.map(f => f.id === selectedFolderId ? { ...f, name } : f));
    
    try {
      const token = localStorage.getItem("labb_token");
      await fetch(getApiUrl("/api/folders"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({ id: selectedFolderId, name, parentId: (folder as any).parentId })
      });
    } catch (err) {
      console.error(err);
    }
  };

  const handleUpdateActiveFolderParent = async (parentId: string | null) => {
    if (!selectedFolderId) return;
    const folder = folders.find(f => f.id === selectedFolderId);
    if (!folder) return;
    
    setFolders(prev => prev.map(f => f.id === selectedFolderId ? { ...f, parentId } : f));
    
    try {
      const token = localStorage.getItem("labb_token");
      const res = await fetch(getApiUrl("/api/folders"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({ id: selectedFolderId, name: folder.name, parentId: parentId || null })
      });
      if (checkAuthError(res)) return;
      loadWorkspaceCatalog(elementSearch);
    } catch (err) {
      console.error(err);
    }
  };

  const handleDeleteActiveFolder = async () => {
    if (!selectedFolderId) return;
    const folder = folders.find(f => f.id === selectedFolderId);
    if (!folder) return;
    if (!confirm(`Är du säker på att du vill ta bort domänmappen "${folder.name}" permanent? Rittavlor inuti mappen flyttas ut till rot-nivån.`)) return;

    try {
      const token = localStorage.getItem("labb_token");
      const res = await fetch(getApiUrl(`/api/folders/${selectedFolderId}`), {
        method: "DELETE",
        headers: { "Authorization": `Bearer ${token}` }
      });
      if (checkAuthError(res)) return;
      if (res.ok) {
        setSelectedFolderId(null);
        loadWorkspaceCatalog(elementSearch);
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Switching pages/tabs
  const handleSwitchPage = (targetPageId: string) => {
    if (targetPageId === activePageId) return;

    setPages(prev => prev.map(p => {
      if (p.id === activePageId) {
        return { ...p, nodes, edges };
      }
      return p;
    }));

    const targetPage = pages.find(p => p.id === targetPageId);
    if (targetPage) {
      setNodes(targetPage.nodes);
      setEdges(targetPage.edges);
      setActivePageId(targetPageId);
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
      if (targetPage.defaultLens && targetPage.defaultLens !== "standard") {
        setTimeout(() => {
          handleSelectLens(targetPage.defaultLens!, targetPage.defaultLensParameterId, targetPage.defaultLensOptionId);
        }, 50);
      } else {
        setActiveLensId("standard");
        setLensEvaluation(null);
      }
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!providerRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    providerRef.current.awareness.setLocalStateField("cursor", { x, y });
  };

  const handleMouseLeave = () => {
    if (providerRef.current) {
      providerRef.current.awareness.setLocalStateField("cursor", null);
    }
  };

  const onNodeContextMenu = useCallback(
    (event: React.MouseEvent, node: Node) => {
      event.preventDefault();
      const pane = document.querySelector(".react-flow");
      if (pane) {
        const rect = pane.getBoundingClientRect();
        setNodeContextMenu({
          id: node.id,
          x: event.clientX - rect.left,
          y: event.clientY - rect.top
        });
      }
    },
    [setNodeContextMenu]
  );

  const onPaneClick = useCallback(() => {
    setNodeContextMenu(null);
    setHistoryNodeId(null);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    setNodes(nds => nds.map(n => n.selected ? { ...n, selected: false } : n));
  }, [setNodeContextMenu, setHistoryNodeId, setNodes]);

  const handleUpdateNodeZIndex = (nodeId: string, action: "front" | "back" | "forward" | "backward") => {
    const zIndices = nodes.map(n => Number(n.style?.zIndex ?? 0));
    const minZ = Math.min(...zIndices, 0);
    const maxZ = Math.max(...zIndices, 0);

    setNodes(nds => nds.map(n => {
      if (n.id === nodeId) {
        const currentZ = Number(n.style?.zIndex ?? 0);
        let newZ = currentZ;

        if (action === "front") newZ = maxZ + 10;
        else if (action === "back") newZ = minZ - 10;
        else if (action === "forward") newZ = currentZ + 5;
        else if (action === "backward") newZ = currentZ - 5;

        const updatedNode = {
          ...n,
          style: {
            ...(n.style || {}),
            zIndex: newZ
          }
        };

        if (yjsNodes) {
          yjsNodes.set(nodeId, updatedNode);
        }

        return updatedNode;
      }
      return n;
    }));

    setNodeContextMenu(null);
  };

  const handleDeleteNodeById = (nodeId: string) => {
    setNodes(nds => nds.filter(n => n.id !== nodeId));
    setEdges(eds => eds.filter(e => e.source !== nodeId && e.target !== nodeId));

    if (yjsNodes) {
      yjsNodes.delete(nodeId);
    }
    if (yjsEdges) {
      edges.forEach(e => {
        if (e.source === nodeId || e.target === nodeId) {
          yjsEdges.delete(e.id);
        }
      });
    }

    if (selectedNodeId === nodeId) {
      setSelectedNodeId(null);
    }
    setNodeContextMenu(null);
  };

  const handleAddPage = () => {
    setPages(prev => prev.map(p => p.id === activePageId ? { ...p, nodes, edges } : p));

    const newPageId = `page-${Date.now()}`;
    const newPage: ViewPage = {
      id: newPageId,
      name: `Flik ${pages.length + 1}`,
      nodes: [],
      edges: []
    };

    setPages(prev => [...prev, newPage]);
    setNodes([]);
    setEdges([]);
    setActivePageId(newPageId);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
  };

  const handleDeletePage = (pageId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (pages.length <= 1) {
      alert("Du måste ha minst en vy aktiv i ditt workspace.");
      return;
    }

    const updatedPages = pages.filter(p => p.id !== pageId);
    setPages(updatedPages);

    if (activePageId === pageId) {
      const fallbackPage = updatedPages[0];
      setNodes(fallbackPage.nodes);
      setEdges(fallbackPage.edges);
      setActivePageId(fallbackPage.id);
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
    }
  };

  const handleStartRenamePage = (pageId: string, currentName: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingPageId(pageId);
    setEditingPageName(currentName);
  };

  const handleSavePageName = (pageId: string) => {
    if (!editingPageName.trim()) return;
    setPages(prev => prev.map(p => p.id === pageId ? { ...p, name: editingPageName } : p));
    setEditingPageId(null);
  };

  // Set selected edge directional style: forward (-->), reverse (<--), both (<-->), none (----)
  const handleUpdateEdgeDirection = (direction: "forward" | "reverse" | "both" | "none") => {
    if (!selectedEdgeId) return;
    setEdges((eds) =>
      eds.map((e) => {
        if (e.id === selectedEdgeId) {
          const updated = { ...e };
          const strokeColor = e.style?.stroke || "#64748b";
          if (direction === "forward") {
            updated.markerEnd = { type: MarkerType.ArrowClosed, color: strokeColor };
            delete updated.markerStart;
          } else if (direction === "reverse") {
            updated.markerStart = { type: MarkerType.ArrowClosed, color: strokeColor };
            delete updated.markerEnd;
          } else if (direction === "both") {
            updated.markerStart = { type: MarkerType.ArrowClosed, color: strokeColor };
            updated.markerEnd = { type: MarkerType.ArrowClosed, color: strokeColor };
          } else {
            delete updated.markerStart;
            delete updated.markerEnd;
          }
          if (yjsEdges) yjsEdges.set(e.id, sanitizeEdgeForYjs(updated));
          return updated;
        }
        return e;
      })
    );
  };

  const handleUpdateEdgeLabel = (text: string) => {
    if (!selectedEdgeId) return;
    setEdges((eds) =>
      eds.map((e) => {
        if (e.id === selectedEdgeId) {
          const updated = {
            ...e,
            label: text,
            data: {
              ...(e.data || {}),
              label: text
            }
          };
          if (yjsEdges) yjsEdges.set(e.id, sanitizeEdgeForYjs(updated));
          return updated;
        }
        return e;
      })
    );
  };

  const handleUpdateEdgeStyle = (styleType: "solid" | "dashed" | "thick") => {
    if (!selectedEdgeId) return;
    setEdges((eds) =>
      eds.map((e) => {
        if (e.id === selectedEdgeId) {
          const currentStroke = e.style?.stroke || "#64748b";
          const updatedStyle: any = { stroke: currentStroke };
          if (styleType === "solid") {
            updatedStyle.strokeWidth = 2;
          } else if (styleType === "dashed") {
            updatedStyle.strokeWidth = 2;
            updatedStyle.strokeDasharray = "5 5";
          } else if (styleType === "thick") {
            updatedStyle.strokeWidth = 5;
          }
          const updated = { ...e, style: updatedStyle };
          if (yjsEdges) yjsEdges.set(e.id, sanitizeEdgeForYjs(updated));
          return updated;
        }
        return e;
      })
    );
  };

  const handleUpdateEdgeColor = (colorHex: string) => {
    if (!selectedEdgeId) return;
    setEdges((eds) =>
      eds.map((e) => {
        if (e.id === selectedEdgeId) {
          const style = { ...e.style, stroke: colorHex };
          const markerEnd = e.markerEnd ? { ...(e.markerEnd as any), color: colorHex } : undefined;
          const markerStart = e.markerStart ? { ...(e.markerStart as any), color: colorHex } : undefined;
          const updated = { ...e, style, markerEnd, markerStart };
          if (yjsEdges) yjsEdges.set(e.id, sanitizeEdgeForYjs(updated));
          return updated;
        }
        return e;
      })
    );
  };

  const handleDeleteSelectedEdge = () => {
    if (!selectedEdgeId) return;
    setEdges((eds) => eds.filter((e) => e.id !== selectedEdgeId));
    if (yjsEdges) yjsEdges.delete(selectedEdgeId);
    setSelectedEdgeId(null);
  };

  // Quick-spawn any ArchiMate element from floating toolbox
  const handleQuickSpawnNode = (type: typeof newNodeType, label: string, colorText: string) => {
    const spawnedId = `node-custom-${Date.now()}`;
    
    // Get creator metadata
    const userJson = localStorage.getItem("labb_user");
    const user = userJson ? JSON.parse(userJson) : { name: "Gäst", email: "guest@example.org" };
    const creatorName = user.name || "Gäst";
    const creationTime = new Date().toLocaleString("sv-SE", { dateStyle: "short", timeStyle: "short" });

    const spawnedNode: Node = {
      id: spawnedId,
      type,
      position: { x: 350 + Math.random() * 40, y: 180 + Math.random() * 40 },
      data: { 
        label, 
        description: type === "groupNode" ? "" : `Ett nyskapat ${colorText}-element ritat via den flytande verktygslådan.`,
        color: type === "stickyNode" ? "yellow" : undefined,
        tint: "default", // default tint style
        createdBy: creatorName,
        createdAt: creationTime
      },
      selected: true,
      style: type === "groupNode" ? { width: 340, height: 220 } : type === "stickyNode" ? { width: 160, height: 160 } : undefined
    };
    setNodes((nds) => [...nds.map(n => ({ ...n, selected: false })), spawnedNode]);
    if (yjsNodes) {
      // JIT Self-Healing: Seed any missing local nodes into Yjs
      if (nodesRef.current.length > 0) {
        nodesRef.current.forEach(n => {
          if (yjsNodes.get(n.id) === undefined) {
            yjsNodes.set(n.id, sanitizeNodeForYjs(n));
          }
        });
      }
      yjsNodes.set(spawnedId, sanitizeNodeForYjs(spawnedNode));
    }
    
    // Automatically select the node so they can type immediately on the canvas!
    setSelectedNodeId(spawnedId);
    setNewNodeType(type);
  };

  // APM Docking handlers (Issue #19)
  const handleLinkToApm = (apmId: string) => {
    if (!selectedNodeId) return;
    const apmItem = apmCatalog.find(i => i.id === apmId);
    if (!apmItem) return;

    setNodes(nds => nds.map(n => {
      if (n.id === selectedNodeId) {
        const updated = {
          ...n,
          data: {
            ...n.data,
            label: apmItem.name,
            reference: apmItem.id,
            tempo: apmItem.tempo,
            criticality: apmItem.criticality,
            description: apmItem.desc
          }
        };
        if (yjsNodes) yjsNodes.set(n.id, sanitizeNodeForYjs(updated));
        return updated;
      }
      return n;
    }));
  };

  const handleUnlinkFromApm = () => {
    if (!selectedNodeId) return;
    setNodes(nds => nds.map(n => {
      if (n.id === selectedNodeId) {
        const newData = { ...n.data };
        delete newData.reference;
        delete newData.tempo;
        delete newData.criticality;
        const updated = { ...n, data: newData };
        if (yjsNodes) yjsNodes.set(n.id, sanitizeNodeForYjs(updated));
        return updated;
      }
      return n;
    }));
  };

  // Architecture State and Review Status handlers (Issue #18)
  const handleUpdatePageArchitectureState = (pageId: string, architectureState: "current" | "transition" | "target") => {
    setPages(prev => prev.map(p => p.id === pageId ? { ...p, architectureState } : p));
  };

  const handleUpdatePageReviewStatus = (pageId: string, reviewStatus: "draft" | "review" | "reviewed") => {
    setPages(prev => prev.map(p => p.id === pageId ? { ...p, reviewStatus } : p));
  };

  // Visual Overlays handler (Issue #24)
  const handleUpdateActiveOverlay = (overlay: "standard" | "time" | "security" | "lifecycle") => {
    setActiveOverlay(overlay);
    const updated = nodes.map(n => ({
      ...n,
      data: {
        ...n.data,
        activeOverlay: overlay
      }
    }));
    setNodes(updated);
    if (yjsNodes) {
      updated.forEach(n => yjsNodes.set(n.id, sanitizeNodeForYjs(n)));
    }
  };

  // APM Compare: Add missing relation to canvas (Issue #16)
  const handleAddMissingRelation = (sourceId: string, targetId: string, relationType: string) => {
    const edgeId = `edge-${Date.now()}`;
    const isCritical = relationType === "dependsOn";
    const newEdge: any = {
      id: edgeId,
      source: sourceId,
      target: targetId,
      type: "relationship",
      markerEnd: { type: MarkerType.ArrowClosed, color: isCritical ? "#f43f5e" : "#a855f7" },
      style: {
        strokeWidth: isCritical ? 2.5 : 2,
        stroke: isCritical ? "#f43f5e" : "#a855f7"
      },
      data: {
        label: isCritical ? "Beroende (APM)" : "",
        relationType,
        routing: "orthogonal",
        waypoints: [],
        labelPosition: 0.5
      }
    };
    setEdges(eds => addEdge(newEdge, eds));
    if (yjsEdges) yjsEdges.set(edgeId, sanitizeEdgeForYjs(newEdge));
  };

  // APM Children: Automatically lay out sub-capabilities or sub-components (Issue #17)
  const handleImportChildren = (parentNode: Node, children: ApmChildTemplate[]) => {
    const startY = parentNode.position.y + 130;
    const newNodes: Node[] = [];
    const newEdges: Edge[] = [];

    children.forEach((child, index) => {
      const childId = `node-child-${Date.now()}-${index}`;
      const col = index % 2;
      const row = Math.floor(index / 2);
      const posX = parentNode.position.x + (col * 170) - 80;
      const posY = startY + (row * 85);

      const node: Node = {
        id: childId,
        type: child.kind,
        position: { x: posX, y: posY },
        data: {
          label: child.label,
          description: child.desc,
          tint: "default"
        }
      };
      newNodes.push(node);
      if (yjsNodes) yjsNodes.set(childId, sanitizeNodeForYjs(node));

      // Composition relationship from parent to child
      const edgeId = `edge-comp-${Date.now()}-${index}`;
      const compEdge: any = {
        id: edgeId,
        source: parentNode.id,
        target: childId,
        type: "relationship",
        markerEnd: { type: MarkerType.ArrowClosed, color: "#a855f7" },
        style: { strokeWidth: 2, stroke: "#a855f7" },
        data: {
          relationType: "composition",
          routing: "orthogonal",
          waypoints: [],
          labelPosition: 0.5
        }
      };
      newEdges.push(compEdge);
      if (yjsEdges) yjsEdges.set(edgeId, sanitizeEdgeForYjs(compEdge));
    });

    setNodes(nds => [...nds, ...newNodes]);
    setEdges(eds => [...eds, ...newEdges]);
  };

  // Drag and Drop from APM Palette onto ReactFlow canvas
  const handleAddApmReference = (apmItem: typeof DEFAULT_APM_CATALOG[0]) => {
    const spawnedId = `node-apm-ref-${Date.now()}`;
    
    // Get creator metadata
    const userJson = localStorage.getItem("labb_user");
    const user = userJson ? JSON.parse(userJson) : { name: "Gäst", email: "guest@example.org" };
    const creatorName = user.name || "Gäst";
    const creationTime = new Date().toLocaleString("sv-SE", { dateStyle: "short", timeStyle: "short" });

    const newNode: Node = {
      id: spawnedId,
      type: "apmRefNode",
      position: { x: 100 + Math.random() * 150, y: 100 + Math.random() * 150 },
      data: { 
        label: apmItem.name, 
        tempo: apmItem.tempo, 
        criticality: apmItem.criticality,
        createdBy: creatorName,
        createdAt: creationTime
      }
    };
    setNodes((nds) => [...nds, newNode]);
    if (yjsNodes) {
      // JIT Self-Healing: Seed any missing local nodes into Yjs
      if (nodesRef.current.length > 0) {
        nodesRef.current.forEach(n => {
          if (yjsNodes.get(n.id) === undefined) {
            yjsNodes.set(n.id, sanitizeNodeForYjs(n));
          }
        });
      }
      yjsNodes.set(spawnedId, sanitizeNodeForYjs(newNode));
    }
  };

  // ==================== DRAG & DROP FOLDER/BOARD REORGANIZATION ====================

  const handleDragStart = (e: React.DragEvent, type: "board" | "folder", id: string) => {
    e.dataTransfer.setData("text/plain", JSON.stringify({ type, id }));
  };

  const handleDropOnFolder = async (e: React.DragEvent, targetFolderId: string) => {
    e.preventDefault();
    e.stopPropagation(); // Prevent event bubbling to root container drop target
    try {
      const data = JSON.parse(e.dataTransfer.getData("text/plain"));
      const token = localStorage.getItem("labb_token");
      const headers = { 
        "Content-Type": "application/json",
        "Authorization": `Bearer ${token}`
      };

      if (data.type === "board") {
        const boardToUpdate = boards.find(b => b.id === data.id);
        if (!boardToUpdate) return;
        
        // Move board to target folder
        const res = await fetch(getApiUrl("/api/boards"), {
          method: "POST",
          headers,
          body: JSON.stringify({
            id: boardToUpdate.id,
            name: boardToUpdate.name,
            folderId: targetFolderId,
            pages: [] // Merges on backend
          })
        });

        if (checkAuthError(res)) return;
        if (res.ok) {
          loadWorkspaceCatalog(elementSearch);
        }
      } else if (data.type === "folder") {
        if (data.id === targetFolderId) {
          alert("Du kan inte släppa en mapp inuti sig själv.");
          return;
        }

        const folderToUpdate = folders.find(f => f.id === data.id);
        if (!folderToUpdate) return;

        // Move folder inside another folder (subfolder)
        const res = await fetch(getApiUrl("/api/folders"), {
          method: "POST",
          headers,
          body: JSON.stringify({
            id: folderToUpdate.id,
            name: folderToUpdate.name,
            parentId: targetFolderId
          })
        });

        if (checkAuthError(res)) return;
        if (res.ok) {
          loadWorkspaceCatalog(elementSearch);
        }
      }
    } catch (err) {
      console.error("Fel vid drag-and-drop:", err);
    }
  };

  const handleDropOnRoot = async (e: React.DragEvent) => {
    e.preventDefault();
    try {
      const data = JSON.parse(e.dataTransfer.getData("text/plain"));
      const token = localStorage.getItem("labb_token");
      const headers = { 
        "Content-Type": "application/json",
        "Authorization": `Bearer ${token}`
      };

      if (data.type === "board") {
        const boardToUpdate = boards.find(b => b.id === data.id);
        if (!boardToUpdate) return;

        const res = await fetch(getApiUrl("/api/boards"), {
          method: "POST",
          headers,
          body: JSON.stringify({
            id: boardToUpdate.id,
            name: boardToUpdate.name,
            folderId: null,
            pages: []
          })
        });

        if (checkAuthError(res)) return;
        if (res.ok) {
          loadWorkspaceCatalog(elementSearch);
        }
      } else if (data.type === "folder") {
        const folderToUpdate = folders.find(f => f.id === data.id);
        if (!folderToUpdate) return;

        const res = await fetch(getApiUrl("/api/folders"), {
          method: "POST",
          headers,
          body: JSON.stringify({
            id: folderToUpdate.id,
            name: folderToUpdate.name,
            parentId: null
          })
        });

        if (checkAuthError(res)) return;
        if (res.ok) {
          loadWorkspaceCatalog(elementSearch);
        }
      }
    } catch (err) {
      console.error("Fel vid flytt till rot-nivå:", err);
    }
  };

  // RECURSIVE FOLDER TREE RENDERER (Unlimited nesting depth!)
  const renderFolderTree = (parentId: string | null = null, depth: number = 0) => {
    const currentLevelFolders = folders.filter(f => {
      const pId = (f as any).parentId;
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
            draggable={true}
            onDragStart={(e) => handleDragStart(e, "folder", folder.id)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => handleDropOnFolder(e, folder.id)}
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
                onClick={() => handleCreateNewBoard(folder.id)}
                className="text-[8px] bg-slate-900 hover:bg-slate-850 text-slate-400 hover:text-white px-1.5 py-0.5 rounded font-bold border border-slate-800"
                title="Skapa ny board i mappen"
              >
                + Board
              </button>
              <button
                onClick={async () => {
                  const newSubName = prompt(`Skapa undermapp inuti "${folder.name}":`);
                  if (!newSubName) return;
                  try {
                    const token = localStorage.getItem("labb_token");
                    const res = await fetch(getApiUrl("/api/folders"), {
                      method: "POST",
                      headers: { 
                        "Content-Type": "application/json",
                        "Authorization": `Bearer ${token}`
                      },
                      body: JSON.stringify({ name: newSubName, parentId: folder.id })
                    });
                    if (checkAuthError(res)) return;
                    if (res.ok) loadWorkspaceCatalog(elementSearch);
                  } catch (err) {
                    console.error(err);
                  }
                }}
                className="text-[8px] bg-slate-900 hover:bg-slate-850 text-slate-400 hover:text-white px-1.5 py-0.5 rounded font-bold border border-slate-800"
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
                draggable={true}
                onDragStart={(e) => handleDragStart(e, "board", board.id)}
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

  // Add Custom sketched node inside Inspector (if they don't use Quick Spawn)
  const handleAddCustomNode = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedNodeId) {
      setSelectedNodeId(null);
    } else {
      if (!newNodeLabel) return;
      const newNode: Node = {
        id: `node-custom-${Date.now()}`,
        type: newNodeType,
        position: { x: 150, y: 150 },
        data: { label: newNodeLabel, description: newNodeDesc, color: newNodeType === "stickyNode" ? "yellow" : undefined, tint: "default" }
      };

      setNodes((nds) => [...nds, newNode]);
      setNewNodeLabel("");
      setNewNodeDesc("");
    }
  };

  // Update selected node label/desc/tint/changeStatus directly from sidebar
  const handleUpdateActiveNodeData = (field: "label" | "description" | "color" | "tint" | "changeStatus", val: string) => {
    if (!selectedNodeId) return;
    setNodes((nds) =>
      nds.map((n) => {
        if (n.id === selectedNodeId) {
          const updated = {
            ...n,
            data: { ...n.data, [field]: val }
          } as any;
          if (yjsNodes) {
            yjsNodes.set(selectedNodeId, updated);
          }
          return updated;
        }
        return n;
      })
    );
  };

  const handleUpdateActiveNodeType = (type: any) => {
    if (!selectedNodeId) return;
    setNewNodeType(type);
    setNodes((nds) =>
      nds.map((n) => {
        if (n.id === selectedNodeId) {
          const updated = {
            ...n,
            type
          };
          if (yjsNodes) {
            yjsNodes.set(selectedNodeId, updated);
          }
          return updated;
        }
        return n;
      })
    );
  };

  // Save Milestone Checkpoint (Fas 3)
  const handleSaveCheckpoint = () => {
    const newCp: CheckpointRecord = {
      id: `cp-${Date.now()}`,
      name: `Milstolpe: Checkpoint ${checkpoints.length + 1}`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      nodeCount: nodes.length,
      edgeCount: edges.length,
      nodes: JSON.parse(JSON.stringify(nodes)),
      edges: JSON.parse(JSON.stringify(edges))
    };
    setCheckpoints(prev => [...prev, newCp]);
  };

  const handleRestoreCheckpoint = (cp: CheckpointRecord) => {
    if (!cp.nodes || !cp.edges) return;
    if (confirm(`Vill du återställa vyn till milstolpen "${cp.name}"?`)) {
      setNodes(cp.nodes);
      setEdges(cp.edges);
      if (yjsNodes && yjsEdges) {
        yjsNodes.clear();
        yjsEdges.clear();
        cp.nodes.forEach(n => yjsNodes.set(n.id, sanitizeNodeForYjs(n)));
        cp.edges.forEach(e => yjsEdges.set(e.id, sanitizeEdgeForYjs(e)));
      }
    }
  };

  // Batch Operation Handoff: Verify sketch and extract NEW nodes (Fas 5)
  const handlePrepareBatchPublish = () => {
    // Find all custom nodes that are NOT references to APM yet, excluding sticky notes and groups
    const eligibleNodes = nodes.filter(n => !n.id.includes("apm-ref") && n.type !== "stickyNode" && n.type !== "groupNode");
    const formFields = eligibleNodes.map(n => ({
      id: n.id,
      name: n.data.label,
      owner: "Team Core",
      tempo: 12,
      criticality: "Medium"
    }));

    if (formFields.length === 0) {
      alert("Hittade inga nya strategiska/verksamhets-noder att publicera. Alla noder är redan APM-referenser, eller är fria Sticky Notes/Grupper.");
      return;
    }

    setPublishPublishForm(formFields);
    setShowPublishModal(true);
  };

  const handleCommitBatchPublish = async () => {
    const token = localStorage.getItem("labb_token") || "";
    for (const item of publishForm) {
      const apmPayload = {
        id: item.id.startsWith("node-") ? item.id : `sys-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: item.name,
        type: "Applikation",
        tempo: item.tempo || 12,
        criticality: item.criticality || "Medium",
        owner: item.owner || "Team Core"
      };
      try {
        await fetch(getApiUrl("/api/graph/nodes"), {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${token}`
          },
          body: JSON.stringify(apmPayload)
        });
      } catch (err) {
        console.error("Kunde inte persistera nod vid batch-publicering:", err);
      }
    }

    loadApmCatalog();

    const updatedNodes = nodes.map(node => {
      const formItem = publishForm.find(f => f.id === node.id);
      if (formItem) {
        return {
          ...node,
          type: "apmRefNode",
          data: {
            ...node.data,
            label: formItem.name,
            tempo: formItem.tempo,
            criticality: formItem.criticality,
            reference: formItem.id,
            apmId: formItem.id
          }
        };
      }
      return node;
    });

    setNodes(updatedNodes);

    if (yjsNodes) {
      updatedNodes.forEach(n => yjsNodes.set(n.id, sanitizeNodeForYjs(n)));
    }

    setShowPublishModal(false);
    alert(`Batch-publicering slutförd! ${publishForm.length} nya tillgångar har registrerats i APM-katalogen. EA Studio-canvasen har nu säkrat sina APM-referenser.`);
  };

  return (
    <div className="flex h-full w-full bg-slate-950 text-slate-100 font-sans overflow-hidden">
      
      {/* ==================== LEFT: UNIFIED WORKSPACE EXPLORER (Mergat Mappar/Boards + APM) ==================== */}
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
                    loadWorkspaceCatalog("");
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
                onClick={handleCreateNewFolder}
                className="flex-1 bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 py-1.5 rounded-lg transition-colors flex items-center justify-center gap-1"
              >
                <Plus /> Ny Domän-mapp
              </button>
              <button
                onClick={() => handleCreateNewBoard(null)}
                className="flex-1 bg-purple-600/80 hover:bg-purple-600 text-white py-1.5 rounded-lg transition-colors flex items-center justify-center gap-1"
              >
                <Plus /> Ny Rittavla
              </button>
            </div>

            {/* Tree Folder/Board Structure (Hierarchical and Recursive Drag & Drop!) */}
            <div 
              className="space-y-3 pt-2 min-h-[250px] border border-dashed border-slate-800/40 rounded-xl p-2 bg-slate-950/20"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => handleDropOnRoot(e)}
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
                      draggable={true}
                      onDragStart={(e) => handleDragStart(e, "board", board.id)}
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
              {apmCatalog.map(item => (
                <div 
                  key={item.id}
                  onClick={() => handleAddApmReference(item)}
                  className="bg-slate-950 hover:bg-slate-800/80 p-3 rounded-lg border border-slate-800/80 hover:border-purple-500/50 cursor-pointer transition-all flex justify-between items-center group"
                >
                  <div className="flex flex-col">
                    <span className="text-xs font-bold text-slate-200 group-hover:text-purple-300">{item.name}</span>
                    <span className="text-[9px] text-slate-500 font-mono mt-0.5">{item.type} • &tau;={item.tempo}m</span>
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
                  onClick={handleSaveCheckpoint}
                  className="text-purple-400 hover:text-purple-300 text-[10px] font-bold flex items-center gap-0.5"
                >
                  <Save /> checkpoint
                </button>
              </div>
              
              <div className="space-y-1.5 max-h-[140px] overflow-y-auto">
                {checkpoints.map(cp => (
                  <div
                    key={cp.id}
                    onClick={() => handleRestoreCheckpoint(cp)}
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
            <span className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-pulse"></span>
          </div>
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
                      setFollowingClientId(prev => (prev === u.clientId ? null : u.clientId));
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

      {/* ==================== MIDDLE: CANVAS ==================== */}
      <main 
        className="flex-1 flex flex-col relative bg-slate-950"
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
      >
        
        {/* ==================== 1. DOCUMENT TABS (Vyer / Canvas Pages) ==================== */}
        <div className="bg-slate-900/90 border-b border-slate-800 px-4 py-1.5 flex items-center justify-between z-10 select-none gap-2">
          {/* Left: Page Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto overflow-y-hidden min-w-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {!isLeftSidebarOpen && (
              <button
                onClick={toggleLeftSidebar}
                title="Visa katalogpanel (Kortkommando: B)"
                className="bg-slate-950 hover:bg-slate-800 text-purple-400 hover:text-purple-300 border border-slate-800 hover:border-purple-500/50 px-2.5 py-1 rounded-lg transition-all font-bold text-xs flex items-center gap-1.5 mr-1 shrink-0 shadow-sm"
              >
                <PanelLeftOpen />
                <span className="text-[10px] uppercase tracking-wider font-extrabold hidden md:inline">Katalog</span>
                <kbd className="text-[9px] px-1 bg-slate-900 border border-slate-800 rounded text-slate-500 font-mono">B</kbd>
              </button>
            )}

            {pages.map(page => (
              <div
                key={page.id}
                onClick={() => handleSwitchPage(page.id)}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border font-bold text-xs cursor-pointer transition-all shrink-0 ${
                  activePageId === page.id
                    ? "bg-purple-950/40 border-purple-500 text-purple-200 shadow"
                    : "bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700"
                }`}
              >
                {/* Architecture State Badge (Issue #18) */}
                <span className={`px-1.5 py-0.2 rounded text-[7px] font-mono font-extrabold uppercase tracking-wider border ${
                  page.architectureState === "current" ? "bg-sky-950 text-sky-400 border-sky-700/60" :
                  page.architectureState === "transition" ? "bg-amber-950 text-amber-400 border-amber-700/60" :
                  "bg-emerald-950 text-emerald-400 border-emerald-700/60"
                }`}>
                  {page.architectureState === "current" ? "Nuläge" : page.architectureState === "transition" ? "Omställning" : "Målbild"}
                </span>

                {page.reviewStatus === "reviewed" && (
                  <span className="text-[9px] text-purple-400" title="Granskad / Fastställd vy (Låst)">🔒</span>
                )}

                {editingPageId === page.id ? (
                  <input
                    type="text"
                    autoFocus
                    value={editingPageName}
                    onChange={e => setEditingPageName(e.target.value)}
                    onBlur={() => handleSavePageName(page.id)}
                    onKeyDown={e => {
                      if (e.key === "Enter") handleSavePageName(page.id);
                      if (e.key === "Escape") setEditingPageId(null);
                    }}
                    onClick={e => e.stopPropagation()}
                    className="bg-slate-900 text-white outline-none border border-purple-500 px-1 py-0.5 rounded text-xs w-32 font-bold"
                  />
                ) : (
                  <span 
                    onDoubleClick={(e) => handleStartRenamePage(page.id, page.name, e)}
                    title="Dubbelklicka för att byta namn"
                  >
                    {page.name}
                  </span>
                )}
                
                {/* Delete cross */}
                <button
                  onClick={(e) => handleDeletePage(page.id, e)}
                  className="text-slate-500 hover:text-rose-400 text-[10px] ml-1 p-0.5 rounded hover:bg-slate-800"
                  title="Ta bort denna vy"
                >
                  &times;
                </button>
              </div>
            ))}
            
            {/* New page button */}
            <button
              onClick={handleAddPage}
              className="bg-slate-950 hover:bg-slate-800 text-slate-400 hover:text-white border border-slate-800 px-2 py-1.5 rounded-lg transition-colors font-bold text-xs flex items-center justify-center gap-1 shrink-0"
              title="Skapa ny tom vy"
            >
              <Plus /> Ny vy
            </button>

            <button
              onClick={handleCreateNextStatePage}
              className="bg-slate-950 hover:bg-purple-950/60 text-purple-300 hover:text-white border border-purple-500/30 px-2.5 py-1.5 rounded-lg transition-colors font-bold text-[11px] flex items-center justify-center gap-1 shrink-0"
              title="Klona aktiv flik till nästa arkitekturläge (Nuläge → Omställning → Målbild) med bibehållna APM-IDn"
            >
              ⏭️ Skapa nästa läge
            </button>
          </div>

          {/* Right: Board Status & Title */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-1 bg-slate-950/80 border border-slate-800 rounded-lg p-0.5 select-none">
              <select
                value={pages.find(p => p.id === activePageId)?.architectureState || "target"}
                onChange={e => handleUpdatePageArchitectureState(activePageId, e.target.value as any)}
                className="bg-transparent text-[10px] font-bold text-slate-300 outline-none cursor-pointer py-0.5 px-1.5 rounded hover:bg-slate-800"
                title="Arkitekturstatus: Nuläge, Omställning eller Målbild"
              >
                <option value="target">🎯 Målbild</option>
                <option value="transition">🔄 Omställning</option>
                <option value="current">📍 Nuläge</option>
              </select>

              <span className="text-slate-700">|</span>

              <select
                value={pages.find(p => p.id === activePageId)?.reviewStatus || "draft"}
                onChange={e => handleUpdatePageReviewStatus(activePageId, e.target.value as any)}
                className="bg-transparent text-[10px] font-bold text-slate-300 outline-none cursor-pointer py-0.5 px-1.5 rounded hover:bg-slate-800"
                title="Granskningsstatus: Utkast, Granskning eller Fastställd"
              >
                <option value="draft">✏️ Utkast</option>
                <option value="review">👀 Under granskning</option>
                <option value="reviewed">🔒 Fastställd (Låst)</option>
              </select>
            </div>

            <span className="text-[10px] font-extrabold font-mono text-purple-400 bg-purple-950/20 px-2 py-1 rounded-lg border border-purple-500/25 select-text truncate max-w-[240px]">
              {activeBoardName}
            </span>
          </div>
        </div>

        {/* ==================== 2. RIBBON TOOLBAR TABS (Word-stil) ==================== */}
        <div className="bg-slate-950/90 border-b border-slate-800/80 px-4 py-1.5 flex items-center justify-between z-10 select-none gap-3">
          <div className="flex items-center gap-3">
            {/* Word-style Category Tabs */}
            <div className="flex items-center gap-1 border-r border-slate-800 pr-3">
              <button
                onClick={() => setToolbarTab("start")}
                className={`px-2.5 py-1 rounded-md text-[10px] font-extrabold uppercase tracking-wider transition-all ${
                  toolbarTab === "start"
                    ? "bg-purple-600 text-white shadow-xs"
                    : "text-slate-400 hover:text-slate-200 hover:bg-slate-900"
                }`}
              >
                Start & Åtgärder
              </button>
              <button
                onClick={() => setToolbarTab("analysis")}
                className={`px-2.5 py-1 rounded-md text-[10px] font-extrabold uppercase tracking-wider transition-all ${
                  toolbarTab === "analysis"
                    ? "bg-purple-600 text-white shadow-xs"
                    : "text-slate-400 hover:text-slate-200 hover:bg-slate-900"
                }`}
              >
                Analys & Matriser
              </button>
              <button
                onClick={() => setToolbarTab("view")}
                className={`px-2.5 py-1 rounded-md text-[10px] font-extrabold uppercase tracking-wider transition-all ${
                  toolbarTab === "view"
                    ? "bg-purple-600 text-white shadow-xs"
                    : "text-slate-400 hover:text-slate-200 hover:bg-slate-900"
                }`}
              >
                Vy & Hjälp
              </button>
            </div>

            {/* TAB CONTENT: START */}
            {toolbarTab === "start" && (
              <div className="flex items-center gap-2 animate-in fade-in duration-150">
                <button
                  onClick={() => setShowPalette(prev => !prev)}
                  className={`font-bold px-2.5 py-1 rounded-lg text-[10px] uppercase tracking-wider transition-colors flex items-center gap-1.5 border shadow-xs ${
                    showPalette
                      ? "bg-purple-950 border-purple-400 text-purple-200 ring-2 ring-purple-500/30"
                      : "bg-slate-900 hover:bg-slate-800 text-slate-200 border-slate-700"
                  }`}
                  title="Öppna/stäng TOGAF-verktygslådan för noder (Kortkommando: P)"
                >
                  🎨 Palett <kbd className="text-[8px] px-1 bg-slate-950 border border-slate-700 rounded text-slate-400 font-mono">P</kbd>
                </button>

                <button
                  onClick={handleSaveBoard}
                  className="bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold px-3 py-1 rounded-lg text-[10px] uppercase tracking-wider transition-colors flex items-center gap-1 shadow-xs"
                  title="Spara board till PostgreSQL"
                >
                  <Save /> Spara tavla
                </button>

                <button
                  onClick={handleExportSvg}
                  className="bg-sky-600 hover:bg-sky-500 text-white font-extrabold px-2.5 py-1 rounded-lg text-[10px] uppercase tracking-wider transition-colors flex items-center gap-1 shadow-xs"
                  title="Exportera aktiv flik som vektoriserad SVG-grafik"
                >
                  <DownloadCloud /> SVG
                </button>

                <button
                  onClick={() => handleAutoLayout("TB")}
                  className="bg-indigo-600 hover:bg-indigo-500 text-white font-extrabold px-2.5 py-1 rounded-lg text-[10px] uppercase tracking-wider transition-colors flex items-center gap-1 shadow-xs"
                  title="Organisera canvas-noder automatiskt med korsningsfri hierarkisk layout (Dagre)"
                >
                  <Sparkles /> Auto-Layout
                </button>

                <button
                  onClick={handleRunOrthogonalAutoRoute}
                  className="bg-slate-900 hover:bg-slate-800 text-sky-300 border border-sky-500/40 font-extrabold px-2.5 py-1 rounded-lg text-[10px] uppercase tracking-wider transition-colors flex items-center gap-1 shadow-xs"
                  title="Kör A* ortogonal auto-router, portseparering och kollisionsfri etikettplacering utan att flytta noder"
                >
                  🔀 Auto-routa (A*)
                </button>

                <button
                  onClick={handlePrepareBatchPublish}
                  className="bg-purple-700 hover:bg-purple-600 text-white font-extrabold px-3 py-1 rounded-lg text-[10px] uppercase tracking-wider transition-colors flex items-center gap-1.5 border border-purple-500/30 shadow-xs"
                  title="Verifiera och publicera skissade noder till officiella APM-registret"
                >
                  <UploadCloud /> Publicera till APM
                </button>

                <button
                  onClick={handleDeleteActiveBoard}
                  className="bg-rose-950/80 hover:bg-rose-900 border border-rose-500/30 text-rose-300 font-bold px-2 py-1 rounded-lg text-[10px] transition-colors"
                  title="Radera board permanent"
                >
                  Radera
                </button>
              </div>
            )}

            {/* TAB CONTENT: ANALYS & MATRISER */}
            {toolbarTab === "analysis" && (
              <div className="flex items-center gap-2 animate-in fade-in duration-150">
                <button
                  onClick={() => setShowMatrixModal(true)}
                  className="bg-slate-900 hover:bg-slate-800 text-purple-300 font-bold px-2.5 py-1 rounded-lg text-[10px] uppercase tracking-wider transition-colors flex items-center gap-1.5 border border-purple-500/30 shadow-xs"
                  title="Öppna Spårbarhets- och CRUD-matris"
                >
                  📊 Spårbarhetsmatris
                </button>

                <button
                  onClick={() => setShowCompareModal(true)}
                  className="bg-slate-900 hover:bg-slate-800 text-purple-300 font-bold px-2.5 py-1 rounded-lg text-[10px] uppercase tracking-wider transition-colors flex items-center gap-1.5 border border-purple-500/30 shadow-xs"
                  title="Jämför flik med APM Sanningsregister"
                >
                  ⚖️ Jämför mot APM
                </button>

                <button
                  onClick={() => setShowPageCompareModal(true)}
                  className="bg-slate-900 hover:bg-slate-800 text-sky-300 font-bold px-2.5 py-1 rounded-lg text-[10px] uppercase tracking-wider transition-colors flex items-center gap-1 border border-sky-500/30 shadow-xs"
                  title="Jämför 2–10 flikar sida vid sida (Nuläge / Omställning / Målbild)"
                >
                  📑 Jämför flikar
                </button>

                <button
                  onClick={() => setShowProposeImpactsModal(true)}
                  className="bg-slate-900 hover:bg-slate-800 text-emerald-300 font-bold px-2.5 py-1 rounded-lg text-[10px] uppercase tracking-wider transition-colors flex items-center gap-1 border border-emerald-500/30 shadow-xs"
                  title="Skicka markerad förändringsstatus & Ersätts av-relationer som påverkansförslag till ett Initiativ i APM Lens"
                >
                  📤 Föreslå påverkan
                </button>

                <div className="flex items-center gap-1.5 bg-slate-900 border border-purple-500/40 rounded-lg px-2 py-0.5 select-none">
                  <span className="text-[9px] font-bold text-purple-300">Lins:</span>
                  <select
                    value={activeLensId}
                    onChange={e => handleSelectLens(e.target.value as LensId)}
                    className="bg-transparent text-[10px] font-bold text-slate-200 outline-none cursor-pointer py-0.5 rounded"
                    title="Aktivera datadriven lins med interaktiv teckenförklaring"
                  >
                    {LENS_OPTIONS.map(opt => (
                      <option key={opt.id} value={opt.id} className="bg-slate-900 text-white">
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {/* TAB CONTENT: VY & HJÄLP */}
            {toolbarTab === "view" && (
              <div className="flex items-center gap-2 animate-in fade-in duration-150">
                <button
                  onClick={() => setWorkspaceModalTab("catalog")}
                  className="bg-slate-900 hover:bg-slate-800 text-purple-300 font-bold px-2.5 py-1 rounded-lg text-[10px] uppercase tracking-wider transition-colors flex items-center gap-1 border border-purple-500/30"
                  title="Öppna arbetsyteövergripande modellkatalog över alla rittavlor"
                >
                  🗂️ Modellkatalog
                </button>

                <button
                  onClick={() => setWorkspaceModalTab("versions")}
                  className="bg-slate-900 hover:bg-slate-800 text-sky-300 font-bold px-2.5 py-1 rounded-lg text-[10px] uppercase tracking-wider transition-colors flex items-center gap-1 border border-sky-500/30"
                  title="Visa versionshistorik, spara ögonblicksbild och jämför diff för aktiv flik"
                >
                  🕒 Versioner & Diff
                </button>
                <button
                  onClick={() => setShowShortcuts(prev => !prev)}
                  className={`font-bold px-2.5 py-1 rounded-lg text-[10px] uppercase tracking-wider transition-colors flex items-center gap-1 border shadow-xs ${
                    showShortcuts
                      ? "bg-amber-950 border-amber-400 text-amber-200"
                      : "bg-slate-900 hover:bg-slate-800 text-slate-300 border-slate-700"
                  }`}
                  title="Visa/dölj interaktiva genvägar"
                >
                  💡 Interaktiva Tips
                </button>

                <button
                  onClick={() => setShowGuideModal(true)}
                  className="bg-slate-900 hover:bg-slate-800 text-slate-300 font-bold px-2.5 py-1 rounded-lg text-[10px] uppercase tracking-wider transition-colors flex items-center gap-1 border border-slate-700/50"
                  title="Visa Användarguide & Struktur"
                >
                  ❓ Användarguide
                </button>

                <div className="text-[10px] text-slate-500 font-mono tracking-wider px-2 border-l border-slate-800">
                  {pages.length} vyer • {nodes.length} noder
                </div>
              </div>
            )}
          </div>

          {/* Right: Inspector Toggle (Always Accessible) */}
          <div className="flex items-center gap-2">
            {!isInspectorOpen && (
              <button
                onClick={toggleInspector}
                title="Visa inspektör (Kortkommando: I)"
                className={`bg-slate-900 hover:bg-slate-800 text-purple-400 hover:text-purple-300 border px-2.5 py-1 rounded-lg transition-all font-bold text-xs flex items-center gap-1.5 shrink-0 shadow-sm ${
                  selectedNodeId || selectedEdgeId
                    ? "border-purple-500 ring-2 ring-purple-500/30"
                    : "border-slate-800 hover:border-purple-500/50"
                }`}
              >
                <PanelRightOpen />
                <span className="text-[10px] uppercase tracking-wider font-extrabold hidden md:inline">Inspektör</span>
                {(selectedNodeId || selectedEdgeId) && (
                  <span className="w-1.5 h-1.5 rounded-full bg-purple-400 animate-pulse" />
                )}
                <kbd className="text-[9px] px-1 bg-slate-950 border border-slate-800 rounded text-slate-500 font-mono">I</kbd>
              </button>
            )}
          </div>
        </div>

        {/* Sparfel-banner (#175: synligt fel i UI istället för tyst lokal fallbacks-framgång) */}
        {saveError && (
          <div
            role="alert"
            className="bg-rose-950/90 border-b border-rose-500/50 px-4 py-2 text-xs text-rose-100 flex items-center justify-between gap-3 z-20"
          >
            <span className="font-semibold">⚠️ {saveError}</span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleSaveBoard}
                className="px-2.5 py-1 rounded bg-rose-700 hover:bg-rose-600 text-white font-bold text-[10px] uppercase tracking-wider"
              >
                Försök igen
              </button>
              <button
                type="button"
                onClick={() => setSaveError(null)}
                className="text-rose-300 hover:text-white font-bold text-xs px-1.5"
                aria-label="Stäng felmeddelande"
              >
                ✕
              </button>
            </div>
          </div>
        )}

        {/* Fastställd / Låst vy banner (Issue #18) */}
        {pages.find(p => p.id === activePageId)?.reviewStatus === "reviewed" && (
          <div className="bg-purple-950/70 border-b border-purple-500/40 px-4 py-1.5 text-[10px] text-purple-200 flex items-center justify-between z-10 font-medium">
            <span className="flex items-center gap-1.5">
              <span>🔒</span>
              <span>Denna vy är <strong>fastställd och granskad</strong>. Innehållet är skrivskyddat för att förhindra oavsiktliga ändringar.</span>
            </span>
            <button
              onClick={() => handleUpdatePageReviewStatus(activePageId, "draft")}
              className="text-[9px] underline font-bold text-purple-300 hover:text-white"
            >
              Lås upp för redigering
            </button>
          </div>
        )}

        {/* ==================== ARCHIMATE STENCIL TOOLBOX (Collapsible - Toggle with 'P' or Toolbar) ==================== */}
        {showPalette && (
          <div className="absolute top-4 left-4 z-30 bg-slate-900/95 border border-slate-700 rounded-2xl p-3 shadow-2xl backdrop-blur flex flex-col gap-2.5 w-80">
            {/* Header with Title and Close Button */}
            <div className="flex items-center justify-between border-b border-slate-800 pb-2 select-none">
              <div className="flex items-center gap-2">
                <span className="text-sm">🎨</span>
                <div>
                  <div className="text-xs font-black text-white tracking-wider uppercase">TOGAF Stencilpalett</div>
                  <div className="text-[8px] text-slate-400 font-medium">Klicka för att placera på canvasen</div>
                </div>
              </div>
              <button
                onClick={() => setShowPalette(false)}
                className="text-slate-400 hover:text-white text-xs font-bold w-6 h-6 flex items-center justify-center rounded-lg hover:bg-slate-800 transition-colors"
                title="Stäng palett (Kortkommando: P)"
              >
                ✕
              </button>
            </div>

            {/* Layer Category Selector Chips with TOGAF colors */}
            <div className="flex items-center gap-1 border-b border-slate-800 pb-2 select-none overflow-x-auto">
              {paletteGroups.map(grp => (
                <button
                  key={grp.id}
                  onClick={() => setActivePaletteGroup(grp.id)}
                  className={`px-2 py-1 rounded-lg text-[9px] font-black uppercase tracking-wider transition-all border shrink-0 ${
                    activePaletteGroup === grp.id
                      ? "bg-slate-800 text-white shadow-sm ring-1 ring-white/20"
                      : "bg-slate-950/60 text-slate-400 border-slate-800/80 hover:text-slate-200"
                  }`}
                  style={{
                    borderLeftColor: grp.color,
                    borderLeftWidth: "3px"
                  }}
                  title={grp.label}
                >
                  {grp.badge}
                </button>
              ))}
            </div>

            {/* Stencils in the active group */}
            <div className="grid grid-cols-2 gap-1.5 max-h-[360px] overflow-y-auto pr-1">
              {objectTypes.filter(o => o.group === activePaletteGroup).map(obj => (
                <button
                  key={obj.kind}
                  onClick={() => handleQuickSpawnNode(obj.kind, `Ny ${obj.label}`, obj.label.toLowerCase())}
                  className="flex items-center gap-2 p-1.5 rounded-xl border border-slate-800 bg-slate-950/70 hover:bg-slate-800/90 hover:border-slate-600 transition-all text-left group"
                  title={`${obj.label}: ${obj.hint}`}
                >
                  <span 
                    className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border shadow-xs transition-transform group-hover:scale-105"
                    style={{ backgroundColor: `${obj.color}25`, borderColor: `${obj.color}80` }}
                  >
                    {renderStencilIcon(obj.icon, obj.kind, obj.color)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[10px] font-bold text-slate-200 truncate group-hover:text-white">{obj.label}</div>
                    <div className="text-[7.5px] text-slate-400 truncate">{obj.hint}</div>
                  </div>
                </button>
              ))}
              {activePaletteGroup === "workshop" && (
                <>
                  <button
                    onClick={() => handleQuickSpawnNode("stickyNode", "Skriv anteckning...", "skiss")}
                    className="flex items-center gap-2 p-1.5 rounded-xl border border-slate-800 bg-slate-950/70 hover:bg-slate-800/90 hover:border-slate-600 transition-all text-left group"
                    title="Skapa Sticky Note / Post-it lapp"
                  >
                    <span className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border bg-amber-100 border-amber-300 text-amber-800 text-xs font-black shadow-xs">
                      📝
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[10px] font-bold text-slate-200 truncate">Post-it</div>
                      <div className="text-[7.5px] text-slate-400 truncate">Workshop-anteckning</div>
                    </div>
                  </button>
                  <button
                    onClick={() => handleQuickSpawnNode("groupNode", "Ny Grupp", "grupp")}
                    className="flex items-center gap-2 p-1.5 rounded-xl border border-slate-800 bg-slate-950/70 hover:bg-slate-800/90 hover:border-slate-600 transition-all text-left group"
                    title="Skapa Group Element"
                  >
                    <span className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border border-dashed border-slate-500 bg-slate-800 text-slate-300 text-xs font-black shadow-xs">
                      ▢
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[10px] font-bold text-slate-200 truncate">Grupp</div>
                      <div className="text-[7.5px] text-slate-400 truncate">Visuell container</div>
                    </div>
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {/* ==================== INTERAKTIVA GENVÄGAR (Collapsible Popover) ==================== */}
        {showShortcuts && (
          <div className="absolute bottom-6 left-4 z-30 bg-slate-900/95 border border-slate-700 backdrop-blur p-3.5 rounded-2xl shadow-2xl text-[10px] text-slate-300 space-y-1.5 select-none w-80 border-l-4 border-l-purple-500 animate-in fade-in slide-in-from-bottom-2">
            <div className="flex items-center justify-between pb-1 border-b border-slate-800">
              <span className="font-extrabold text-white flex items-center gap-1.5">
                <span>💡</span>
                <span>Interaktiva Genvägar</span>
              </span>
              <button
                onClick={() => setShowShortcuts(false)}
                className="text-slate-400 hover:text-white text-xs px-1 rounded hover:bg-slate-800 transition-colors"
              >
                ✕
              </button>
            </div>
            <div>• <strong className="text-purple-300">Skriv på noden:</strong> Klicka direkt i textfältet för att namnge.</div>
            <div>• <strong className="text-amber-300">Dubbelklicka flik:</strong> Byt namn på flikarna längst upp.</div>
            <div>• <strong className="text-emerald-300">Dra pilar:</strong> Dra mellan anslutningspunkter för att skapa relationer.</div>
            <div>• <strong className="text-sky-300">Kortkommandon:</strong> <kbd className="px-1 bg-slate-800 rounded font-mono text-[9px] text-purple-300 border border-slate-700">P</kbd> för Palett, <kbd className="px-1 bg-slate-800 rounded font-mono text-[9px] text-purple-300 border border-slate-700">I</kbd> för Inspektör, <kbd className="px-1 bg-slate-800 rounded font-mono text-[9px] text-purple-300 border border-slate-700">B</kbd> för Sidomeny.</div>
          </div>
        )}

        <CanvasRoutingContext.Provider value={routingAndLensContext}>
          <ReactFlow
            nodes={renderedNodes}
            edges={edges}
            nodesDraggable={pages.find(p => p.id === activePageId)?.reviewStatus !== "reviewed"}
            nodesConnectable={pages.find(p => p.id === activePageId)?.reviewStatus !== "reviewed"}
            edgesUpdatable={pages.find(p => p.id === activePageId)?.reviewStatus !== "reviewed"}
            onReconnect={onReconnect}
            onNodesChange={onNodesChangeWithSync}
            onEdgesChange={onEdgesChangeWithSync}
            onNodeDrag={onNodeDrag}
            onNodeDragStop={onNodeDragStop}
            onConnect={onConnect}
            onNodeClick={onNodeClick}
            onEdgeClick={onEdgeClick}
            onNodeContextMenu={onNodeContextMenu}
            onPaneClick={onPaneClick}
            onMoveEnd={(_evt, viewport) => {
              if (providerRef.current) {
                providerRef.current.awareness.setLocalStateField("viewport", viewport);
              }
            }}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            snapToGrid={true}
            snapGrid={[24, 24]}
            fitView
            className="flex-1"
          >
            <Background color="#1e293b" gap={24} size={1} />
            <Controls />
            <HelperLinesOverlay guides={guides} />
            <MiniMap nodeColor={(n) => {
              if (n.type === "apmRefNode") return "#8b5cf6";
              if (n.type?.startsWith("tech") || n.type === "dataStoreNode") return "#10b981";
              if (n.type?.startsWith("app") || n.type?.startsWith("info")) return "#38bdf8";
              if (n.type?.startsWith("cap") || n.type?.startsWith("res") || n.type?.startsWith("act") || n.type?.startsWith("val") || n.type === "driverNode" || n.type === "goalNode") return "#a78bfa";
              if (n.type === "stickyNode") return "#fef08a";
              return "#fbbf24";
            }} className="!bg-slate-950 !border-slate-800" />
          </ReactFlow>
        </CanvasRoutingContext.Provider>

        {/* Real-time Collaborative Cursors (Miro-style cursors with names/initials) */}
        {otherCursors.map(cursor => (
          <div
            key={cursor.id}
            style={{
              position: "absolute",
              left: cursor.x,
              top: cursor.y,
              pointerEvents: "none",
              zIndex: 9999,
              transition: "left 0.08s ease-out, top 0.08s ease-out"
            }}
            className="flex items-center gap-1.5 animate-fadeIn select-none"
          >
            {/* Custom SVG mouse cursor arrow */}
            <svg
              className="w-4 h-4 drop-shadow-md text-purple-500 fill-current"
              viewBox="0 0 24 24"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path d="M4.5 3.21a.5.5 0 0 0-.76.54l3.12 11.23a.5.5 0 0 0 .93.07l2.12-4.14 4.14-2.12a.5.5 0 0 0-.07-.93L4.5 3.21z" />
            </svg>
            
            {/* User tag with name/initials */}
            <div className={`px-2 py-0.5 rounded text-[8px] font-bold uppercase tracking-wide border shadow bg-slate-950/90 whitespace-nowrap ${
              cursor.color || "text-slate-400 border-slate-800"
            }`}>
              {cursor.name}
            </div>
          </div>
        ))}

        {/* Custom Right-Click Context Menu for Elements */}
        {nodeContextMenu && (
          <div
            style={{
              position: "absolute",
              left: nodeContextMenu.x,
              top: nodeContextMenu.y,
              zIndex: 10000,
            }}
            className="bg-slate-900/95 border border-slate-800 backdrop-blur rounded-xl p-1.5 shadow-2xl w-48 animate-fadeIn select-none font-sans text-xs space-y-0.5"
          >
            <div className="px-2.5 py-1 text-[9px] font-black text-slate-500 uppercase tracking-widest border-b border-slate-850/60 pb-1.5 mb-1 flex justify-between items-center">
              <span>Element</span>
              <span className="text-[8px] bg-slate-950 px-1 py-0.5 rounded font-mono border border-slate-800">{nodes.find(n => n.id === nodeContextMenu.id)?.type?.substring(0, 8)}</span>
            </div>

            {/* View History Button */}
            <button
              onClick={() => setHistoryNodeId(nodeContextMenu.id)}
              className="w-full text-left px-2.5 py-1.5 rounded-lg text-slate-200 hover:bg-slate-800/80 font-bold flex items-center gap-2 transition-all"
            >
              {/* Info Icon */}
              <svg className="w-3.5 h-3.5 text-purple-400 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="16" x2="12" y2="12" />
                <line x1="12" y1="8" x2="12.01" y2="8" />
              </svg>
              <span>Visa skapardetaljer</span>
            </button>

            <button
              onClick={() => handleExpandFromApmGraph(nodeContextMenu.id)}
              className="w-full text-left px-2.5 py-1.5 rounded-lg text-emerald-300 hover:bg-emerald-950/50 font-bold flex items-center gap-2 transition-all"
            >
              <span>🕸️</span>
              <span>Utvidga från APM-graf</span>
            </button>

            {/* Layering section */}
            <div className="px-2.5 py-1 text-[9px] font-black text-slate-500 uppercase tracking-widest border-t border-slate-850/60 pt-1.5 mt-1">
              Skiktning
            </div>

            {/* Bring to front */}
            <button
              onClick={() => handleUpdateNodeZIndex(nodeContextMenu.id, "front")}
              className="w-full text-left px-2.5 py-1.5 rounded-lg text-slate-300 hover:bg-slate-800/80 font-semibold flex items-center gap-2 transition-all"
            >
              <svg className="w-3.5 h-3.5 text-purple-400 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="18 15 12 9 6 15" />
              </svg>
              <span>Flytta längst fram</span>
            </button>

            {/* Bring forward */}
            <button
              onClick={() => handleUpdateNodeZIndex(nodeContextMenu.id, "forward")}
              className="w-full text-left px-2.5 py-1.5 rounded-lg text-slate-300 hover:bg-slate-800/80 font-semibold flex items-center gap-2 transition-all"
            >
              <svg className="w-3.5 h-3.5 text-purple-400/70 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="18 15 12 9 6 15" />
              </svg>
              <span>Flytta framåt</span>
            </button>

            {/* Send backward */}
            <button
              onClick={() => handleUpdateNodeZIndex(nodeContextMenu.id, "backward")}
              className="w-full text-left px-2.5 py-1.5 rounded-lg text-slate-300 hover:bg-slate-800/80 font-semibold flex items-center gap-2 transition-all"
            >
              <svg className="w-3.5 h-3.5 text-slate-500/70 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="6 9 12 15 18 9" />
              </svg>
              <span>Flytta bakåt</span>
            </button>

            {/* Send to back */}
            <button
              onClick={() => handleUpdateNodeZIndex(nodeContextMenu.id, "back")}
              className="w-full text-left px-2.5 py-1.5 rounded-lg text-slate-300 hover:bg-slate-800/80 font-semibold flex items-center gap-2 transition-all"
            >
              <svg className="w-3.5 h-3.5 text-slate-400 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="6 9 12 15 18 9" />
              </svg>
              <span>Skicka längst bak</span>
            </button>

            {/* Delete section divider */}
            <div className="border-t border-slate-850/60 my-1"></div>

            <button
              onClick={() => handleDeleteNodeById(nodeContextMenu.id)}
              className="w-full text-left px-2.5 py-1.5 rounded-lg text-rose-400 hover:bg-rose-500/10 font-bold flex items-center gap-2 transition-all"
            >
              {/* Inline SVG Trash Icon */}
              <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="3 6 5 6 21 6" />
                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                <line x1="10" y1="11" x2="10" y2="17" />
                <line x1="14" y1="11" x2="14" y2="17" />
              </svg>
              <span>Ta bort element</span>
            </button>
          </div>
        )}

        {/* Floating Creator Details Card */}
        {historyNodeId && (
          <div
            style={{
              position: "absolute",
              left: nodeContextMenu ? nodeContextMenu.x + 200 : 350,
              top: nodeContextMenu ? nodeContextMenu.y : 180,
              zIndex: 10001,
            }}
            className="bg-slate-900 border border-slate-800 backdrop-blur rounded-xl p-3 shadow-2xl w-52 animate-fadeIn select-none font-sans text-xs space-y-2 border-l-4 border-l-purple-500"
          >
            <div className="flex items-center gap-1.5 border-b border-slate-800 pb-1.5 mb-1.5">
              <svg className="w-3.5 h-3.5 text-purple-400 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="16" x2="12" y2="12" />
                <line x1="12" y1="8" x2="12.01" y2="8" />
              </svg>
              <span className="font-extrabold text-white text-[11px]">Skapardetaljer</span>
            </div>
            <div className="space-y-1">
              <div className="text-[10px] text-slate-500 font-bold uppercase tracking-wider">Skapad av</div>
              <div className="text-xs text-white font-bold">{nodes.find(n => n.id === historyNodeId)?.data?.createdBy || "System-initial"}</div>
            </div>
            <div className="space-y-1">
              <div className="text-[10px] text-slate-500 font-bold uppercase tracking-wider">Tidpunkt</div>
              <div className="text-[11px] text-slate-300 font-medium font-mono">{nodes.find(n => n.id === historyNodeId)?.data?.createdAt || "2026-10-06 12:00"}</div>
            </div>
            <button
              onClick={() => setHistoryNodeId(null)}
              className="w-full text-center py-1 rounded bg-slate-950 hover:bg-slate-850 text-slate-400 hover:text-white border border-slate-850 text-[10px] font-bold mt-1.5 transition-all"
            >
              Stäng info
            </button>
          </div>
        )}

        {/* Interactive Data-Driven Lens Legend Panel (#80) */}
        <LensLegendPanel
          evaluation={lensEvaluation}
          activeBucketKey={activeLensBucketKey}
          onToggleBucket={setActiveLensBucketKey}
          onChangeLens={handleSelectLens}
          selectedNodeDetail={selectedNodeId ? lensEvaluation?.nodeStyles?.[selectedNodeId] : undefined}
        />

        {/* Floating Legend for active Overlay (Issue #24) */}
        {activeOverlay !== "standard" && (
          <div className="absolute bottom-4 right-4 z-30 bg-slate-900/95 border border-slate-800 rounded-xl p-2.5 shadow-2xl backdrop-blur flex items-center gap-3 text-[9px] font-bold select-none">
            <span className="text-purple-400 font-mono uppercase tracking-wider">
              {activeOverlay === "time" ? "TIME-Filter" : activeOverlay === "security" ? "Säkerhetsfilter" : "Livscykelfilter"}:
            </span>
            {activeOverlay === "time" && (
              <>
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-500" /> Invest</span>
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-500" /> Tolerate</span>
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-sky-500" /> Migrate</span>
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-rose-500" /> Eliminate</span>
              </>
            )}
            {activeOverlay === "security" && (
              <>
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-500" /> Public</span>
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-sky-500" /> Internal</span>
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-500" /> Confidential</span>
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-rose-500" /> Restricted</span>
              </>
            )}
            {activeOverlay === "lifecycle" && (
              <>
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-500" /> Stabil</span>
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-500" /> Varning</span>
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-rose-500" /> EOL-Risk</span>
              </>
            )}
            <button
              onClick={() => handleUpdateActiveOverlay("standard")}
              className="ml-2 text-slate-500 hover:text-white"
              title="Återställ till standardfärger"
            >
              ✕
            </button>
          </div>
        )}
      </main>

      {/* ==================== RIGHT: INSPECTOR SIDEBAR ==================== */}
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
          
          {selectedEdgeId ? (
            <>
              <p className="text-[10px] text-slate-500">Du har markerat en pil. Redigera dess etikett, linje-stil, färg och riktning.</p>

              <div className="space-y-4 text-xs mt-3">
                {/* Edge Label Input */}
                <div>
                  <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1.5">Kopplings-etikett (Text på pil)</label>
                  <input
                    type="text"
                    placeholder="ex: REST (JSON), asynkront..."
                    value={edges.find(e => e.id === selectedEdgeId)?.label as string || ""}
                    onChange={e => handleUpdateEdgeLabel(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white outline-none focus:border-purple-500 font-bold"
                  />
                </div>

                {/* Relation Type Selector (Issue #5) */}
                <div>
                  <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1.5">Relationstyp (ArchiMate)</label>
                  <select
                    value={edges.find(e => e.id === selectedEdgeId)?.data?.relationType || "association"}
                    onChange={e => handleUpdateEdgeRelationType(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white outline-none focus:border-purple-500 text-xs font-bold"
                  >
                    {relationTypes.map(r => (
                      <option key={r.kind} value={r.kind}>{r.label} ({r.kind})</option>
                    ))}
                    <option value="dependsOn">Kritiskt beroende (Blast Radius)</option>
                    <option value="dataFlow">Dataflöde / Integration</option>
                    <option value="replaces">Ersätts av (Generationsväxling)</option>
                  </select>
                </div>

                {/* Rationale when relationType === 'replaces' (#81) */}
                {edges.find(e => e.id === selectedEdgeId)?.data?.relationType === "replaces" && (
                  <div className="p-3 bg-orange-950/30 rounded-xl border border-orange-500/40 space-y-1.5">
                    <label className="text-[9px] uppercase font-extrabold text-orange-300 block">
                      Motivering till ersättning (Ersätts av)
                    </label>
                    <input
                      type="text"
                      placeholder="Varför ersätts detta objekt? (följer med till Initiativ)..."
                      value={edges.find(e => e.id === selectedEdgeId)?.data?.rationale || ""}
                      onChange={e => handleUpdateEdgeIntegrationField("rationale", e.target.value)}
                      className="w-full bg-slate-950 border border-orange-500/40 rounded p-1.5 text-white text-[11px] outline-none"
                    />
                  </div>
                )}

                {/* Routing Style (Issue #3) */}
                <div>
                  <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1.5">Ruttning (Routing)</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      { id: "orthogonal", label: "90° Vinkel" },
                      { id: "smooth", label: "Kurva" },
                      { id: "straight", label: "Rak" }
                    ].map(r => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => handleUpdateEdgeRouting(r.id as any)}
                        className={`py-1.5 rounded border text-center text-[10px] font-bold transition-all ${
                          (edges.find(e => e.id === selectedEdgeId)?.data?.routing || "orthogonal") === r.id
                            ? "bg-purple-950/40 border-purple-500 text-purple-300"
                            : "bg-slate-950/40 border-slate-800 text-slate-400 hover:border-slate-700"
                        }`}
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Integration Details (Only for data/integration flows) */}
                {["dataFlow", "DATA_FLOW", "accesses", "creates"].includes(edges.find(e => e.id === selectedEdgeId)?.data?.relationType || "") && (
                  <div className="p-3 bg-slate-950/60 rounded-xl border border-slate-800 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] uppercase font-extrabold text-sky-400 tracking-wider">Integrationsdetaljer</span>
                      <span className="text-[8px] bg-slate-800 px-1.5 py-0.5 rounded text-slate-400 font-mono">APM</span>
                    </div>

                    {/* Record Perspective (Publisher vs Subscriber) */}
                    <div>
                      <label className="text-[9px] uppercase font-bold text-slate-500 block mb-1">Kanonisk vy (Perspektiv)</label>
                      <div className="grid grid-cols-2 gap-1.5">
                        {["Publisher", "Subscriber"].map(persp => (
                          <button
                            key={persp}
                            type="button"
                            onClick={() => handleUpdateEdgeIntegrationField("recordPerspective", persp)}
                            className={`py-1 rounded border text-[9px] font-bold transition-all ${
                              (edges.find(e => e.id === selectedEdgeId)?.data?.recordPerspective || "Publisher") === persp
                                ? "bg-sky-950/40 border-sky-500 text-sky-300"
                                : "bg-slate-950 border-slate-800 text-slate-500"
                            }`}
                          >
                            {persp === "Publisher" ? "Utgivare (Kanonisk)" : "Prenumerant"}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Protocol */}
                    <div>
                      <label className="text-[9px] uppercase font-bold text-slate-500 block mb-1">Protokoll</label>
                      <select
                        value={edges.find(e => e.id === selectedEdgeId)?.data?.protocol || "HTTP/REST"}
                        onChange={e => handleUpdateEdgeIntegrationField("protocol", e.target.value)}
                        className="w-full bg-slate-950 border border-slate-800 rounded p-1.5 text-white outline-none focus:border-sky-500 text-[10px] font-mono"
                      >
                        <option value="HTTP/REST">HTTP / REST</option>
                        <option value="Kafka">Apache Kafka</option>
                        <option value="AMQP">AMQP / RabbitMQ</option>
                        <option value="gRPC">gRPC</option>
                        <option value="SFTP">SFTP / Batch</option>
                        <option value="SQL">SQL Direct</option>
                        <option value="OIDC">OIDC / OAuth2</option>
                      </select>
                    </div>

                    {/* Initiation (Push vs Pull) */}
                    <div>
                      <label className="text-[9px] uppercase font-bold text-slate-500 block mb-1">Initiering</label>
                      <div className="grid grid-cols-2 gap-1.5">
                        {["Push", "Pull"].map(init => (
                          <button
                            key={init}
                            type="button"
                            onClick={() => handleUpdateEdgeIntegrationField("initiation", init)}
                            className={`py-1 rounded border text-[9px] font-bold transition-all ${
                              (edges.find(e => e.id === selectedEdgeId)?.data?.initiation || "Push") === init
                                ? "bg-sky-950/40 border-sky-500 text-sky-300"
                                : "bg-slate-950 border-slate-800 text-slate-500"
                            }`}
                          >
                            {init}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* Waypoints management (Issue #3) */}
                {Boolean(edges.find(e => e.id === selectedEdgeId)?.data?.waypoints?.length) && (
                  <div>
                    <button
                      type="button"
                      onClick={handleClearEdgeWaypoints}
                      className="w-full py-1.5 px-3 bg-slate-950 hover:bg-slate-800 text-slate-400 hover:text-white border border-slate-800 rounded text-[10px] font-bold transition-colors"
                    >
                      Rensa manuella brytpunkter ({edges.find(e => e.id === selectedEdgeId)?.data?.waypoints?.length})
                    </button>
                  </div>
                )}

                {/* Edge Stroke Style Picker */}
                <div>
                  <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1.5">Linje-stil</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleUpdateEdgeStyle("solid")}
                      className={`py-2 rounded border text-center text-[10px] font-bold transition-all ${
                        !(edges.find(e => e.id === selectedEdgeId)?.style?.strokeDasharray) && (Number(edges.find(e => e.id === selectedEdgeId)?.style?.strokeWidth) || 2) < 4
                          ? "bg-slate-950 border-purple-500 text-purple-400"
                          : "bg-slate-950/40 border-slate-800 text-slate-500 hover:border-slate-700"
                      }`}
                    >
                      Heldragen
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUpdateEdgeStyle("dashed")}
                      className={`py-2 rounded border text-center text-[10px] font-bold transition-all ${
                        edges.find(e => e.id === selectedEdgeId)?.style?.strokeDasharray
                          ? "bg-slate-950 border-purple-500 text-purple-400"
                          : "bg-slate-950/40 border-slate-800 text-slate-500 hover:border-slate-700"
                      }`}
                    >
                      Streckad
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUpdateEdgeStyle("thick")}
                      className={`py-2 rounded border text-center text-[10px] font-bold transition-all ${
                        (Number(edges.find(e => e.id === selectedEdgeId)?.style?.strokeWidth) || 2) >= 4
                          ? "bg-slate-950 border-purple-500 text-purple-400"
                          : "bg-slate-950/40 border-slate-800 text-slate-500 hover:border-slate-700"
                      }`}
                    >
                      Tjock
                    </button>
                  </div>
                </div>

                {/* Edge Color Picker */}
                <div>
                  <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1.5">Linjefärg</label>
                  <div className="flex gap-2">
                    {[
                      { hex: "#64748b", bg: "bg-slate-500" },      // Slate gray (standard)
                      { hex: "#a855f7", bg: "bg-purple-500" },     // Lila (strategi)
                      { hex: "#10b981", bg: "bg-emerald-500" },    // Grön (teknisk)
                      { hex: "#f43f5e", bg: "bg-rose-500" }        // Röd (kritisk/fel)
                    ].map(col => (
                      <button
                        key={col.hex}
                        type="button"
                        onClick={() => handleUpdateEdgeColor(col.hex)}
                        className={`w-5 h-5 rounded-full ${col.bg} border transition-all ${
                          (edges.find(e => e.id === selectedEdgeId)?.style?.stroke === col.hex)
                            ? "ring-2 ring-purple-500 border-white scale-110"
                            : "border-slate-800"
                        }`}
                      />
                    ))}
                  </div>
                </div>

                {/* Edge Direction */}
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-500 block mb-1.5">Pilens riktning</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleUpdateEdgeDirection("forward")}
                      className={`py-2 rounded border text-center transition-all ${
                        edges.find(e => e.id === selectedEdgeId)?.markerEnd && !edges.find(e => e.id === selectedEdgeId)?.markerStart
                          ? "bg-purple-950/40 border-purple-500 text-purple-300"
                          : "bg-slate-950/30 border-slate-800 text-slate-400"
                      }`}
                    >
                      Envägs (&rarr;)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUpdateEdgeDirection("reverse")}
                      className={`py-2 rounded border text-center transition-all ${
                        edges.find(e => e.id === selectedEdgeId)?.markerStart && !edges.find(e => e.id === selectedEdgeId)?.markerEnd
                          ? "bg-purple-950/40 border-purple-500 text-purple-300"
                          : "bg-slate-950/30 border-slate-800 text-slate-400"
                      }`}
                    >
                      Omvänd (&larr;)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUpdateEdgeDirection("both")}
                      className={`py-2 rounded border text-center transition-all ${
                        edges.find(e => e.id === selectedEdgeId)?.markerStart && edges.find(e => e.id === selectedEdgeId)?.markerEnd
                          ? "bg-purple-950/40 border-purple-500 text-purple-300"
                          : "bg-slate-950/30 border-slate-800 text-slate-400"
                      }`}
                    >
                      Dubbel (&harr;)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUpdateEdgeDirection("none")}
                      className={`py-2 rounded border text-center transition-all ${
                        !edges.find(e => e.id === selectedEdgeId)?.markerStart && !edges.find(e => e.id === selectedEdgeId)?.markerEnd
                          ? "bg-purple-950/40 border-purple-500 text-purple-300"
                          : "bg-slate-950/30 border-slate-800 text-slate-400"
                      }`}
                    >
                      Streck (&mdash;)
                    </button>
                  </div>
                </div>

                <div className="pt-2">
                  <button
                    type="button"
                    onClick={handleDeleteSelectedEdge}
                    className="w-full bg-rose-600 hover:bg-rose-500 text-white font-extrabold py-2 rounded text-xs transition-colors flex items-center justify-center gap-1.5 shadow shadow-rose-600/10"
                  >
                    <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                      <polyline points="3 6 5 6 21 6" />
                      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                    </svg>
                    Ta bort koppling (Pil)
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedEdgeId(null)}
                  className="w-full bg-slate-800 hover:bg-slate-700 text-slate-400 font-bold py-1.5 rounded text-[10px] transition-colors border border-slate-800"
                >
                  Avmarkera koppling
                </button>
              </div>
            </>
          ) : selectedFolderId ? (
            <>
              <p className="text-[10px] text-slate-500">
                Redigera namnet på domänen eller flytta den under en annan domän.
              </p>

              <div className="space-y-4 text-xs mt-3">
                {/* Folder Name Input */}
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

                {/* Parent Folder Dropdown Selector */}
                <div>
                  <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1.5">Överordnad domän (Placering)</label>
                  <select
                    value={(folders.find(f => f.id === selectedFolderId) as any)?.parentId || ""}
                    onChange={e => handleUpdateActiveFolderParent(e.target.value || null)}
                    className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white outline-none focus:border-purple-500 font-bold"
                  >
                    <option value="">Ingen (Rot-nivå)</option>
                    {folders
                      .filter(f => f.id !== selectedFolderId) // Prevent cyclic nesting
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
                {/* APM Registerdockning (Issue #19) */}
                {selectedNodeId && selectedNode && (
                  <div className="p-3 bg-slate-950/70 rounded-xl border border-slate-800 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] uppercase font-extrabold text-purple-400 tracking-wider">APM Registerdockning</span>
                      <ApmStatusBadge data={selectedNode.data} kind={selectedNode.type} />
                    </div>

                    {selectedNode.data?.reference ? (
                      <div className="space-y-1.5">
                        <div className="text-[10px] text-slate-300">
                          Kopplad till <span className="font-bold text-white">{selectedNode.data.label}</span> i APM-registret.
                        </div>
                        <div className="flex gap-2 text-[8px] font-mono text-slate-400">
                          <span>ID: {selectedNode.data.reference}</span>
                          {selectedNode.data.tempo && <span>Tempo: {selectedNode.data.tempo}m</span>}
                          {selectedNode.data.criticality && <span>Krit: {selectedNode.data.criticality}</span>}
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
                        <select
                          onChange={e => {
                            if (e.target.value) handleLinkToApm(e.target.value);
                          }}
                          className="w-full bg-slate-900 border border-slate-800 rounded p-1.5 text-white text-[10px] outline-none focus:border-purple-500 font-medium"
                          defaultValue=""
                        >
                          <option value="" disabled>-- Välj registerobjekt att knyta --</option>
                          {apmCatalog.map(item => (
                            <option key={item.id} value={item.id}>
                              {item.name} ({item.type} - {item.criticality})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                )}

                {/* APM Children & Graph Expansion (#17, #82) */}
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

                {/* Local Change Status on Active Tab (#81) */}
                {selectedNodeId && selectedNode && selectedNode.type !== "stickyNode" && selectedNode.type !== "groupNode" && selectedNode.type !== "swimlaneNode" && (
                  <div className="p-2.5 bg-slate-950/80 rounded-xl border border-slate-800 space-y-1.5">
                    <label className="text-[9px] uppercase font-extrabold text-slate-400 block">
                      Lokal förändringsstatus (Denna flik)
                    </label>
                    <div className="grid grid-cols-2 gap-1">
                      {(["Oförändrad", "Införs", "Förändras", "Avvecklas"] as const).map(st => {
                        const curr = selectedNode.data?.changeStatus || "Oförändrad";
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
                        { id: "default", bg: "bg-slate-500" }, // normal theme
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
                            (selectedNode.data.tint || "default") === col.id ? "ring-2 ring-purple-500 border-white scale-110" : "border-slate-800"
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

                {/* SPECIAL CONFIG: STICKY NOTE COLOR PICKER */}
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
                            ((selectedNode.data as any).color || "yellow") === col.id ? "ring-2 ring-purple-500 border-white scale-110" : "border-slate-800"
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
                    value={selectedNode ? (selectedNode.data.label || "") : newNodeLabel}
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
                    value={selectedNode ? (selectedNode.data.description || "") : newNodeDesc}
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

      {/* ==================== POPUP BATCH PUBLISH MODAL ==================== */}
      {showPublishModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-xl max-w-2xl w-full p-6 shadow-2xl flex flex-col justify-between max-h-[90vh] overflow-y-auto">
            <div className="border-b border-slate-800 pb-3 mb-4">
              <span className="text-[10px] text-purple-400 font-bold uppercase tracking-wider block">Avlämningsmilstolpe</span>
              <h3 className="text-base font-extrabold text-white">Verifiera & Publicera till APM-Katalog</h3>
              <p className="text-xs text-slate-400 mt-1">
                Följande {publishForm.length} noder ritades som skisser. För att slå samman dem med den formella APM-katalogen, fyll i de formella attributen (Sanningen).
              </p>
            </div>

            <div className="space-y-4 flex-1 overflow-y-auto pr-1">
              {publishForm.map((field, idx) => (
                <div key={field.id} className="bg-slate-950 p-4 rounded-lg border border-slate-800/80 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                  <div className="md:col-span-1">
                    <span className="text-[9px] text-slate-500 uppercase block font-bold font-mono">Skiss-namn</span>
                    <span className="font-extrabold text-white text-sm block mt-1">{field.name}</span>
                  </div>
                  <div>
                    <label className="text-[9px] text-slate-400 uppercase block font-bold font-mono mb-1">Ägande Team</label>
                    <select
                      value={field.owner}
                      onChange={e => {
                        const copy = [...publishForm];
                        copy[idx].owner = e.target.value;
                        setPublishPublishForm(copy);
                      }}
                      className="w-full bg-slate-900 border border-slate-800 rounded p-1 text-white text-xs outline-none"
                    >
                      <option value="Team Customer Portal">Team Customer Portal</option>
                      <option value="Team Billing Hub">Team Billing Hub</option>
                      <option value="Team Core">Team Core</option>
                    </select>
                  </div>
                  <div>
                    <div className="flex justify-between items-center mb-1">
                      <label className="text-[9px] text-slate-400 uppercase block font-bold font-mono">Faktiskt Tempo (&tau;)</label>
                      <span className="text-[10px] font-mono font-bold text-purple-400">{field.tempo}m</span>
                    </div>
                    <input
                      type="range"
                      min="1"
                      max="60"
                      value={field.tempo}
                      onChange={e => {
                        const copy = [...publishForm];
                        copy[idx].tempo = Number(e.target.value);
                        setPublishPublishForm(copy);
                      }}
                      className="w-full accent-purple-600 bg-slate-900"
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="flex gap-3 border-t border-slate-800 pt-4 mt-6">
              <button
                onClick={handleCommitBatchPublish}
                className="flex-1 bg-purple-600 hover:bg-purple-500 text-white font-extrabold py-2.5 rounded-lg text-xs transition-colors flex items-center justify-center gap-1"
              >
                <Check /> Godkänn & Publicera till APM
              </button>
              <button
                onClick={() => setShowPublishModal(false)}
                className="flex-1 bg-slate-800 hover:bg-rose-500 text-slate-300 font-bold py-2.5 rounded-lg text-xs transition-colors"
              >
                Avbryt
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== POPUP INTERACTIVE USER GUIDE MODAL ==================== */}
      {showGuideModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-xl max-w-2xl w-full p-6 shadow-2xl flex flex-col justify-between max-h-[85vh]">
            <div className="border-b border-slate-800 pb-3 mb-4 flex justify-between items-center">
              <div>
                <span className="text-[10px] text-purple-400 font-bold uppercase tracking-wider block">Dokumentation & Användarguide</span>
                <h3 className="text-base font-extrabold text-white">Hur fungerar EA Workspace?</h3>
              </div>
              <button 
                onClick={() => setShowGuideModal(false)}
                className="text-slate-400 hover:text-white font-bold text-lg p-1"
              >
                &times;
              </button>
            </div>

            <div className="space-y-4 flex-1 overflow-y-auto text-xs text-slate-300 leading-relaxed pr-1">
              <div>
                <h4 className="font-extrabold text-white text-sm mb-1.5 flex items-center gap-1.5">🗂️ 1. Det tredelade arkivsystemet</h4>
                <p className="mb-2 text-slate-400">
                  För att tillgodose behoven hos både verksamhetsarkitekter (BA) och informationsarkitekter (IA) har vi en tydlig uppdelning:
                </p>
                <div className="bg-slate-950 p-3 rounded-lg border border-slate-800/80 font-mono text-[10.5px] leading-relaxed text-slate-400">
                  <span className="text-purple-400 font-bold">A. Domänmappar:</span> Strukturera hela företagslandskapet (stöder obegränsat med undermappar).<br/>
                  <span className="text-purple-400 font-bold">B. Rittavlor (Boards):</span> En whiteboard-yta för ett specifikt initiativ eller projekt.<br/>
                  <span className="text-purple-400 font-bold">C. Flikar (Sidor):</span> Dela upp en board i olika arkitekturlager (t.ex. Strategi, System, Data).
                </div>
              </div>

              <div>
                <h4 className="font-extrabold text-white text-sm mb-1.5 flex items-center gap-1.5">🛠️ 2. Modelleringsverktyg & Ikoner</h4>
                <p className="mb-1 text-slate-400">
                  Klicka på knapparna i den flytande verktygslådan till vänster för att placera element. Skriv namn direkt i boxarna på canvasen!
                </p>
                <ul className="list-disc pl-5 space-y-1 text-slate-400">
                  <li><span className="text-purple-300 font-bold">Lila (Strategi):</span> Förmåga, Resurs, Mål, Drivkraft, Värdeström.</li>
                  <li><span className="text-amber-300 font-bold">Gula (Verksamhet):</span> Process, Aktör/Roll, Gränssnitt, Tjänst, Verksamhetsobjekt.</li>
                  <li><span className="text-sky-300 font-bold">Blå (Applikation & Data):</span> Applikationskomponent, Informationsobjekt, Databas.</li>
                </ul>
              </div>

              <div>
                <h4 className="font-extrabold text-white text-sm mb-1.5 flex items-center gap-1.5">🔌 3. Smarta Connectorer & Pilar</h4>
                <p className="text-slate-400">
                  Dra pilar genom att hålla in cirkeln i botten på en nod och släppa på en annan. Klicka på pilen för att redigera dess stil i <b>Inspektören</b>:
                </p>
                <ul className="list-disc pl-5 space-y-1 text-slate-400 mt-1">
                  <li>Skriv <b>kopplings-etikett</b> (t.ex. <i>REST API</i>) direkt på linjen.</li>
                  <li>Välj stil: <b>Heldragen</b> (synkron), <b>Streckad</b> (asynkron/kö), eller <b>Tjock</b> (batch).</li>
                  <li>Välj färg och riktning (envägs, omvänd, dubbelriktad, streck).</li>
                </ul>
              </div>

              <div>
                <h4 className="font-extrabold text-white text-sm mb-1.5 flex items-center gap-1.5">🔍 4. Semantisk Grafsökning (Smart Graph Search)</h4>
                <p className="text-slate-400">
                  Skriv namnet på en tillgång (t.ex. <i>CRM Core</i>) i den lila sökrutan i sidomenyn till vänster och klicka på Sök. Systemet filtrerar direkt fram endast de whiteboards där detta system är inritat i hela organisationen!
                </p>
              </div>
            </div>

            <div className="border-t border-slate-800 pt-4 mt-4 text-center">
              <button
                onClick={() => setShowGuideModal(false)}
                className="bg-purple-600 hover:bg-purple-500 text-white font-extrabold px-6 py-2 rounded-lg text-xs transition-colors"
              >
                Jag förstår!
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Traceability and CRUD Matrix Modal (Issue #15) */}
      <TraceabilityMatrixModal
        isOpen={showMatrixModal}
        onClose={() => setShowMatrixModal(false)}
        nodes={nodes}
        edges={edges}
        onNavigateToNode={(nodeId) => {
          setSelectedNodeId(nodeId);
          setSelectedEdgeId(null);
          const targetNode = nodes.find(n => n.id === nodeId);
          if (targetNode && rf) {
            rf.setCenter(targetNode.position.x + 80, targetNode.position.y + 40, { zoom: 1.2, duration: 600 });
          }
        }}
      />

      {/* APM Truth Comparison Modal (Issue #16) */}
      <ApmCompareModal
        isOpen={showCompareModal}
        onClose={() => setShowCompareModal(false)}
        nodes={nodes}
        edges={edges}
        onAddMissingRelation={handleAddMissingRelation}
      />

      {/* APM Children: Expand Sub-structures (Issue #17) */}
      <ApmChildrenModal
        isOpen={showChildrenModal}
        onClose={() => setShowChildrenModal(false)}
        rootNode={selectedNode || null}
        onImportChildren={handleImportChildren}
      />

      {/* Spår A (#81): Multi-page comparison (2–10 flikar) */}
      {showPageCompareModal && activeBoardId && (
        <PageCompareModal
          boardId={activeBoardId}
          pages={pages}
          getApiUrl={getApiUrl}
          onClose={() => setShowPageCompareModal(false)}
        />
      )}

      {/* Spår A (#81): Propose Impacts to APM Lens Initiative */}
      {showProposeImpactsModal && (
        <ProposeImpactsModal
          pageName={pages.find(p => p.id === activePageId)?.name || "Aktiv flik"}
          nodes={nodes}
          edges={edges}
          getApiUrl={getApiUrl}
          onClose={() => setShowProposeImpactsModal(false)}
        />
      )}

      {/* Spår A (#82): Workspace Catalog & Page Versions/Diff */}
      {workspaceModalTab && (
        <WorkspaceToolsModal
          activeBoardId={activeBoardId}
          activePageId={activePageId}
          activePageName={pages.find(p => p.id === activePageId)?.name || "Flik"}
          initialTab={workspaceModalTab}
          getApiUrl={getApiUrl}
          onJumpToOccurrence={async (bId, pId, nId) => {
            if (bId !== activeBoardId) {
              await handleLoadBoard(bId);
            }
            setTimeout(() => {
              handleSwitchPage(pId);
              setSelectedNodeId(nId);
              const target = nodesRef.current.find(n => n.id === nId);
              if (target && rf) {
                rf.setCenter(target.position.x + 90, target.position.y + 40, { zoom: 1.15, duration: 500 });
              }
            }, 120);
          }}
          onPageRestored={restoredPage => {
            setNodes(restoredPage.nodes || []);
            setEdges(restoredPage.edges || []);
            setPages(prev => prev.map(p => (p.id === restoredPage.id ? restoredPage : p)));
          }}
          onClose={() => setWorkspaceModalTab(null)}
        />
      )}

    </div>
  );
}

// Default export wrapper with ReactFlowProvider to enable useReactFlow() inside custom nodes
export default function EaStudioApp() {
  return (
    <ReactFlowProvider>
      <EaStudioAppContent />
    </ReactFlowProvider>
  );
}
