import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useEdgesState, useNodesState, useReactFlow } from "reactflow";
import type { Edge, Node } from "reactflow";
import {
  INITIAL_DEFAULT_PAGES,
  type NodeContextMenuState,
  type OverlayMode,
  type ViewPage
} from "./eaStudioTypes";
import { EaStudioContext, type EaStudioWorkspaceCore } from "./useEaStudio";
import { useEaStudioBoardStorage } from "./useEaStudioBoardStorage";
import { useEaStudioCanvasEditing } from "./useEaStudioCanvasEditing";
import { useEaStudioLensesAndApm } from "./useEaStudioLensesAndApm";
import { useEaStudioYjsCollab } from "./useEaStudioYjsCollab";

export function EaStudioProvider({ children }: { children: ReactNode }) {
  const [nodes, setNodes, onNodesChange] = useNodesState(INITIAL_DEFAULT_PAGES[0].nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(INITIAL_DEFAULT_PAGES[0].edges);

  const nodesRef = useRef<Node[]>([]);
  const edgesRef = useRef<Edge[]>([]);

  useEffect(() => {
    nodesRef.current = nodes;
  }, [nodes]);

  useEffect(() => {
    edgesRef.current = edges;
  }, [edges]);

  const [pages, setPages] = useState<ViewPage[]>(INITIAL_DEFAULT_PAGES);
  const [activePageId, setActivePageId] = useState<string>("page-1");
  const [activeBoardId, setActiveBoardId] = useState<string | null>("board-ea-workflows");
  const [activeBoardName, setActiveBoardName] = useState<string>(
    "EA Studio & APM Lens - Arbetsflöden och Metamodell"
  );

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [nodeContextMenu, setNodeContextMenu] = useState<NodeContextMenuState | null>(null);
  const [historyNodeId, setHistoryNodeId] = useState<string | null>(null);

  const [activeOverlay, setActiveOverlay] = useState<OverlayMode>("standard");
  const [newNodeLabel, setNewNodeLabel] = useState("");
  const [newNodeType, setNewNodeType] = useState<string>("processNode");
  const [newNodeDesc, setNewNodeDesc] = useState("");

  const { setViewport } = useReactFlow();

  const core: EaStudioWorkspaceCore = useMemo(
    () => ({
      nodes,
      setNodes,
      onNodesChange,
      edges,
      setEdges,
      onEdgesChange,
      nodesRef,
      edgesRef,
      pages,
      setPages,
      activePageId,
      setActivePageId,
      activeBoardId,
      setActiveBoardId,
      activeBoardName,
      setActiveBoardName,
      selectedNodeId,
      setSelectedNodeId,
      selectedEdgeId,
      setSelectedEdgeId,
      selectedFolderId,
      setSelectedFolderId,
      nodeContextMenu,
      setNodeContextMenu,
      historyNodeId,
      setHistoryNodeId,
      activeOverlay,
      setActiveOverlay,
      newNodeLabel,
      setNewNodeLabel,
      newNodeType,
      setNewNodeType,
      newNodeDesc,
      setNewNodeDesc,
      setViewport
    }),
    [
      nodes,
      setNodes,
      onNodesChange,
      edges,
      setEdges,
      onEdgesChange,
      pages,
      activePageId,
      activeBoardId,
      activeBoardName,
      selectedNodeId,
      selectedEdgeId,
      selectedFolderId,
      nodeContextMenu,
      historyNodeId,
      activeOverlay,
      newNodeLabel,
      newNodeType,
      newNodeDesc,
      setViewport
    ]
  );

  const collab = useEaStudioYjsCollab({
    activeBoardId,
    activePageId,
    setNodes,
    setEdges,
    onNodesChange,
    onEdgesChange,
    nodesRef,
    edgesRef,
    setViewport
  });

  const storage = useEaStudioBoardStorage({
    nodes,
    edges,
    setNodes,
    setEdges,
    pages,
    setPages,
    activePageId,
    setActivePageId,
    activeBoardId,
    setActiveBoardId,
    activeBoardName,
    setActiveBoardName,
    selectedFolderId,
    setSelectedFolderId,
    setSelectedNodeId,
    setSelectedEdgeId,
    setViewport,
    yjsNodes: collab.yjsNodes,
    yjsEdges: collab.yjsEdges
  });

  const lenses = useEaStudioLensesAndApm({
    nodes,
    edges,
    setNodes,
    setEdges,
    nodesRef,
    edgesRef,
    activePageId,
    setPages,
    selectedNodeId,
    setNodeContextMenu,
    setActiveOverlay,
    yjsNodes: collab.yjsNodes,
    yjsEdges: collab.yjsEdges
  });

  const editing = useEaStudioCanvasEditing({
    nodes,
    edges,
    setNodes,
    setEdges,
    nodesRef,
    pages,
    setPages,
    activePageId,
    setActivePageId,
    activeBoardName,
    selectedNodeId,
    setSelectedNodeId,
    selectedEdgeId,
    setSelectedEdgeId,
    setSelectedFolderId,
    setNodeContextMenu,
    setHistoryNodeId,
    newNodeLabel,
    setNewNodeLabel,
    newNodeType,
    setNewNodeType,
    newNodeDesc,
    setNewNodeDesc,
    yjsNodes: collab.yjsNodes,
    yjsEdges: collab.yjsEdges,
    lensEvaluation: lenses.lensEvaluation,
    handleSelectLens: lenses.handleSelectLens,
    resetLensToStandard: lenses.resetLensToStandard
  });

  const value = useMemo(
    () => ({ core, collab, storage, lenses, editing }),
    [core, collab, storage, lenses, editing]
  );

  return <EaStudioContext.Provider value={value}>{children}</EaStudioContext.Provider>;
}
