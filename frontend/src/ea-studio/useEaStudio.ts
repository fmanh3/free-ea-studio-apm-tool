import { createContext, useContext } from "react";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type { Edge, EdgeChange, Node, NodeChange } from "reactflow";
import type { NodeContextMenuState, OverlayMode, ViewPage } from "./eaStudioTypes";
import type { useEaStudioBoardStorage } from "./useEaStudioBoardStorage";
import type { useEaStudioCanvasEditing } from "./useEaStudioCanvasEditing";
import type { useEaStudioLensesAndApm } from "./useEaStudioLensesAndApm";
import type { useEaStudioYjsCollab } from "./useEaStudioYjsCollab";

export interface EaStudioWorkspaceCore {
  nodes: Node[];
  setNodes: Dispatch<SetStateAction<Node[]>>;
  onNodesChange: (changes: NodeChange[]) => void;
  edges: Edge[];
  setEdges: Dispatch<SetStateAction<Edge[]>>;
  onEdgesChange: (changes: EdgeChange[]) => void;
  nodesRef: MutableRefObject<Node[]>;
  edgesRef: MutableRefObject<Edge[]>;
  pages: ViewPage[];
  setPages: Dispatch<SetStateAction<ViewPage[]>>;
  activePageId: string;
  setActivePageId: Dispatch<SetStateAction<string>>;
  activeBoardId: string | null;
  setActiveBoardId: Dispatch<SetStateAction<string | null>>;
  activeBoardName: string;
  setActiveBoardName: Dispatch<SetStateAction<string>>;
  activateRoomCanvas: (
    nextBoardId: string | null,
    nextPageId: string,
    nextNodes: Node[],
    nextEdges: Edge[]
  ) => void;
  selectedNodeId: string | null;
  setSelectedNodeId: Dispatch<SetStateAction<string | null>>;
  selectedEdgeId: string | null;
  setSelectedEdgeId: Dispatch<SetStateAction<string | null>>;
  selectedFolderId: string | null;
  setSelectedFolderId: Dispatch<SetStateAction<string | null>>;
  nodeContextMenu: NodeContextMenuState | null;
  setNodeContextMenu: Dispatch<SetStateAction<NodeContextMenuState | null>>;
  historyNodeId: string | null;
  setHistoryNodeId: Dispatch<SetStateAction<string | null>>;
  activeOverlay: OverlayMode;
  setActiveOverlay: Dispatch<SetStateAction<OverlayMode>>;
  newNodeLabel: string;
  setNewNodeLabel: Dispatch<SetStateAction<string>>;
  newNodeType: string;
  setNewNodeType: Dispatch<SetStateAction<string>>;
  newNodeDesc: string;
  setNewNodeDesc: Dispatch<SetStateAction<string>>;
  setViewport: (viewport: { x: number; y: number; zoom: number }, options?: { duration?: number }) => void;
}

export interface EaStudioContextValue {
  core: EaStudioWorkspaceCore;
  collab: ReturnType<typeof useEaStudioYjsCollab>;
  storage: ReturnType<typeof useEaStudioBoardStorage>;
  lenses: ReturnType<typeof useEaStudioLensesAndApm>;
  editing: ReturnType<typeof useEaStudioCanvasEditing>;
}

export const EaStudioContext = createContext<EaStudioContextValue | null>(null);

export function useEaStudio(): EaStudioContextValue {
  const ctx = useContext(EaStudioContext);
  if (!ctx) {
    throw new Error("useEaStudio must be used within an EaStudioProvider");
  }
  return ctx;
}
