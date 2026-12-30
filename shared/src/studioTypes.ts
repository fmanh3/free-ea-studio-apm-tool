import type { EAObjectType } from "./metamodel";

export const STUDIO_ARCHITECTURE_STATES = ["AsIs", "Transition", "Target"] as const;
export type StudioArchitectureState = (typeof STUDIO_ARCHITECTURE_STATES)[number];

export const PAGE_REVIEW_STATUSES = ["Draft", "InReview", "Approved"] as const;
export type PageReviewStatus = (typeof PAGE_REVIEW_STATUSES)[number];

export const LOCAL_CHANGE_STATUSES = ["Oförändrad", "Införs", "Förändras", "Avvecklas"] as const;
export type LocalChangeStatus = (typeof LOCAL_CHANGE_STATUSES)[number];

export interface StudioViewport {
  x: number;
  y: number;
  zoom: number;
}

export interface StudioCanvasNodeData {
  label?: string;
  description?: string;
  apmObjectId?: string;
  changeStatus?: LocalChangeStatus | string;
  tint?: string;
  color?: string;
  roleKind?: string;
  notes?: string;
  createdBy?: string;
  createdAt?: string;
  [key: string]: unknown;
}

export interface StudioCanvasNode {
  id: string;
  type?: string;
  name?: string;
  position?: { x: number; y: number };
  width?: number;
  height?: number;
  style?: Record<string, unknown>;
  data?: StudioCanvasNodeData;
}

export interface StudioCanvasEdgeData {
  relationType?: string;
  label?: string;
  rationale?: string;
  routing?: "orthogonal" | "smooth" | "straight";
  waypoints?: Array<{ x: number; y: number }>;
  labelPosition?: number;
  [key: string]: unknown;
}

export interface StudioCanvasEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
  type?: string;
  kind?: string;
  label?: string;
  animated?: boolean;
  markerEnd?: Record<string, unknown>;
  style?: Record<string, unknown>;
  data?: StudioCanvasEdgeData;
}

export interface BoardPageRecord {
  id: string;
  boardId: string;
  sortOrder: number;
  name: string;
  description?: string;
  architectureState: StudioArchitectureState;
  reviewStatus: PageReviewStatus;
  defaultLens?: string;
  defaultLensParameterId?: string;
  defaultLensOptionId?: string;
  viewport?: StudioViewport;
  nodes: StudioCanvasNode[];
  edges: StudioCanvasEdge[];
  revision: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface BoardPageElementRecord {
  id: string;
  pageId: string;
  canvasNodeId: string;
  nodeKind: string;
  label: string;
  apmObjectId?: string;
  apmObjectType?: EAObjectType;
  localChangeStatus?: LocalChangeStatus;
}

export interface BoardPageSummaryDto {
  id: string;
  boardId: string;
  sortOrder: number;
  name: string;
  architectureState: StudioArchitectureState;
  reviewStatus: PageReviewStatus;
  defaultLens?: string;
  nodesCount: number;
  edgesCount: number;
  revision: number;
  updatedAt?: string;
}

export interface BoardSummaryDto {
  id: string;
  name: string;
  folderId: string | null;
  description?: string;
  createdBy?: string | null;
  pageCount: number;
  revision: number;
  pages?: BoardPageSummaryDto[];
}

export interface DiagramOccurrenceDto {
  boardId: string;
  boardName: string;
  pageId: string;
  pageName: string;
  architectureState: StudioArchitectureState;
  reviewStatus: PageReviewStatus;
  canvasNodeId: string;
  localChangeStatus?: LocalChangeStatus;
}

export interface DetailedDiagramOccurrenceDto extends DiagramOccurrenceDto {
  folderId: string | null;
  folderName: string | null;
  nodeKind: string;
  label: string;
}

export interface ObjectDiagramOccurrencesResponseDto {
  objectId: string;
  occurrences: DetailedDiagramOccurrenceDto[];
}

export interface WorkspaceCatalogOccurrenceDto {
  boardId: string;
  boardName: string;
  pageId: string;
  pageName: string;
  architectureState: StudioArchitectureState;
  nodeId: string;
  changeStatus?: LocalChangeStatus;
}

export interface WorkspaceCatalogEntryDto {
  canonicalKey: string;
  name: string;
  objectType: string;
  apmId?: string;
  occurrencesCount: number;
  occurrences: WorkspaceCatalogOccurrenceDto[];
}

const CONTAINER_NODE_KINDS = new Set([
  "swimlaneNode",
  "swimlane",
  "groupNode",
  "group",
  "stickyNode"
]);

export function isContainerCanvasNodeKind(kind?: string): boolean {
  return typeof kind === "string" && CONTAINER_NODE_KINDS.has(kind);
}

export function isStudioArchitectureState(value: unknown): value is StudioArchitectureState {
  return (
    value === "AsIs" ||
    value === "Transition" ||
    value === "Target"
  );
}

export function normalizeStudioArchitectureState(
  raw: unknown,
  fallback: StudioArchitectureState = "Target"
): StudioArchitectureState {
  if (typeof raw !== "string") return fallback;
  const norm = raw.trim().toLowerCase();
  if (norm === "asis" || norm === "as-is" || norm === "as_is" || norm === "current" || norm === "nuläge") {
    return "AsIs";
  }
  if (norm === "transition" || norm === "omställning") {
    return "Transition";
  }
  if (norm === "target" || norm === "målbild") {
    return "Target";
  }
  return fallback;
}

export function isPageReviewStatus(value: unknown): value is PageReviewStatus {
  return value === "Draft" || value === "InReview" || value === "Approved";
}

export function normalizePageReviewStatus(
  raw: unknown,
  fallback: PageReviewStatus = "Draft"
): PageReviewStatus {
  if (typeof raw !== "string") return fallback;
  const norm = raw.trim().toLowerCase();
  if (norm === "draft" || norm === "utkast") {
    return "Draft";
  }
  if (norm === "review" || norm === "inreview" || norm === "in_review" || norm === "in-review") {
    return "InReview";
  }
  if (norm === "reviewed" || norm === "approved" || norm === "godkänd" || norm === "fastställd") {
    return "Approved";
  }
  return fallback;
}

export function isLocalChangeStatus(value: unknown): value is LocalChangeStatus {
  return (
    value === "Oförändrad" ||
    value === "Införs" ||
    value === "Förändras" ||
    value === "Avvecklas"
  );
}

export function normalizeLocalChangeStatus(raw: unknown): LocalChangeStatus | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  return isLocalChangeStatus(trimmed) ? trimmed : undefined;
}

export function resolveCanvasNodeApmObjectId(
  node: { data?: Record<string, unknown> | StudioCanvasNodeData } | null | undefined
): string | undefined {
  const data = node?.data;
  if (!data || typeof data !== "object") return undefined;
  const raw = data.apmObjectId ?? data.reference ?? data.apmId;
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function normalizeStudioCanvasNode(
  raw: StudioCanvasNode | Record<string, unknown>
): StudioCanvasNode {
  const rec = raw as Record<string, unknown>;
  const rawData =
    rec.data && typeof rec.data === "object" && !Array.isArray(rec.data)
      ? ({ ...(rec.data as Record<string, unknown>) })
      : {};
  const apmObjectId = resolveCanvasNodeApmObjectId({ data: rawData });

  delete rawData.reference;
  delete rawData.apmId;
  delete rawData.tempo;
  delete rawData.criticality;
  if (apmObjectId) {
    rawData.apmObjectId = apmObjectId;
  } else {
    delete rawData.apmObjectId;
  }

  const normalizedData: StudioCanvasNodeData = rawData;
  const out: StudioCanvasNode = {
    ...(rec as unknown as StudioCanvasNode),
    id: String(rec.id ?? ""),
    data: normalizedData
  };
  return out;
}
