import type * as Y from "yjs";

export interface SanitizedNodeInput {
  id: string;
  type?: string;
  position?: { x?: number; y?: number };
  data?: {
    label?: string;
    description?: string;
    color?: string;
    tint?: string;
    createdBy?: string;
    createdAt?: string;
    tempo?: unknown;
    criticality?: unknown;
    reference?: unknown;
    apmId?: unknown;
    activeOverlay?: unknown;
    changeStatus?: string;
  };
  style?: object;
}

export interface SanitizedEdgeInput {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
  type?: string;
  data?: object;
  animated?: boolean;
  markerEnd?: unknown;
  markerStart?: unknown;
  style?: object;
  label?: unknown;
  labelStyle?: object;
  labelBgStyle?: object;
}

export const activeYjsRef = {
  nodes: null as Y.Map<unknown> | null,
  edges: null as Y.Map<unknown> | null
};

export const sanitizeNodeForYjs = (n: SanitizedNodeInput) => {
  return {
    id: n.id,
    type: n.type,
    position: {
      x: n.position?.x ?? 0,
      y: n.position?.y ?? 0
    },
    data: {
      label: n.data?.label ?? "",
      description: n.data?.description ?? "",
      color: n.data?.color,
      tint: n.data?.tint ?? "default",
      createdBy: n.data?.createdBy || "System-initial",
      createdAt: n.data?.createdAt || "2026-10-06 12:00",
      tempo: n.data?.tempo,
      criticality: n.data?.criticality,
      reference: n.data?.reference,
      apmId: n.data?.apmId,
      activeOverlay: n.data?.activeOverlay,
      changeStatus: n.data?.changeStatus
    },
    ...(n.style ? { style: { ...n.style } } : {})
  };
};

export const sanitizeEdgeForYjs = (e: SanitizedEdgeInput) => {
  return {
    id: e.id,
    source: e.source,
    target: e.target,
    sourceHandle: e.sourceHandle,
    targetHandle: e.targetHandle,
    type: e.type || "relationship",
    data: e.data || {},
    animated: e.animated,
    markerEnd: e.markerEnd,
    markerStart: e.markerStart,
    style: e.style,
    label: e.label,
    labelStyle: e.labelStyle,
    labelBgStyle: e.labelBgStyle
  };
};
