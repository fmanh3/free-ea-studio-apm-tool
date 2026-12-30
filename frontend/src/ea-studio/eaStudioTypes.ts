import type { Edge, Node } from "reactflow";
import type { LensId, NodeLensStyle } from "./lensTypes";

export type OverlayMode = "standard" | "time" | "security" | "lifecycle";
export type ToolbarTab = "start" | "analysis" | "view";
export type ArchitectureState = "current" | "transition" | "target";
export type ReviewStatus = "draft" | "review" | "reviewed";

export interface EaNodeData {
  label?: string;
  description?: string;
  color?: string;
  tint?: string;
  createdBy?: string;
  createdAt?: string;
  tempo?: number;
  criticality?: string;
  reference?: string;
  apmId?: string;
  activeOverlay?: OverlayMode;
  changeStatus?: string;
  lensStyle?: NodeLensStyle;
  lensDimmed?: boolean;
}

export interface EaEdgeData {
  label?: string;
  relationType?: string;
  routing?: "orthogonal" | "smooth" | "straight";
  waypoints?: Array<{ x: number; y: number }>;
  autoRouted?: boolean;
  labelPosition?: number;
  rationale?: string;
  recordPerspective?: string;
  protocol?: string;
  initiation?: string;
}

export interface ViewPage {
  id: string;
  name: string;
  nodes: Node[];
  edges: Edge[];
  architectureState?: ArchitectureState;
  reviewStatus?: ReviewStatus;
  defaultLens?: LensId;
  defaultLensParameterId?: string;
  defaultLensOptionId?: string;
  revision?: number;
}

export interface CheckpointRecord {
  id: string;
  name: string;
  timestamp: string;
  nodeCount: number;
  edgeCount?: number;
  nodes?: Node[];
  edges?: Edge[];
}

export interface FolderItem {
  id: string;
  name: string;
  parentId?: string | null;
}

export interface BoardItem {
  id: string;
  name: string;
  folderId: string | null;
  pageCount: number;
}

export interface ApmCatalogItem {
  id: string;
  name: string;
  type: string;
  tempo?: number;
  criticality?: string;
  desc: string;
}

export interface PresenceUser {
  name: string;
  color?: string;
  clientId?: number;
  viewport?: { x: number; y: number; zoom: number };
}

export interface RemoteCursor {
  id: number;
  name: string;
  x: number;
  y: number;
  color?: string;
}

export interface PublishFormItem {
  id: string;
  name: string;
  owner: string;
  tempo: number;
  criticality: string;
}

export interface NodeContextMenuState {
  id: string;
  x: number;
  y: number;
}

export const DEFAULT_APM_CATALOG: ApmCatalogItem[] = [
  { id: "sys-1", name: "Kundportal", type: "Applikation", tempo: 1, criticality: "High", desc: "Mina Sidor webbgränssnitt." },
  { id: "sys-2", name: "Betalningsmotor", type: "Applikation", tempo: 24, criticality: "Critical", desc: "Kärnmotor för transaktioner." },
  { id: "sys-3", name: "Gamla Reskontran", type: "Applikation", tempo: 60, criticality: "High", desc: "COBOL-baserad bokföring." },
  { id: "sys-4", name: "CRM Core", type: "Applikation", tempo: 12, criticality: "Medium", desc: "Salesforce CRM integrationshubb." },
  { id: "sys-5", name: "Identity Service", type: "Applikation", tempo: 12, criticality: "Critical", desc: "Central autentisering." }
];

export const INITIAL_DEFAULT_PAGES: ViewPage[] = [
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
];
