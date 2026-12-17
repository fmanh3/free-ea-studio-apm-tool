export * from "../../../shared";

export interface CanvasNodeRecord {
  id: string;
  type?: string;
  name?: string;
  position?: { x: number; y: number };
  width?: number;
  height?: number;
  style?: Record<string, unknown>;
  data?: Record<string, unknown>;
}

export interface CanvasEdgeRecord {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
  type?: string;
  label?: string;
  markerEnd?: Record<string, unknown>;
  style?: Record<string, unknown>;
  data?: Record<string, unknown>;
}
