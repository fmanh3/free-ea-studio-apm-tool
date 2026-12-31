import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useEdgesState, useNodesState, useReactFlow } from "reactflow";
import type { Edge, Node } from "reactflow";
import { buildYjsRoomName } from "@shared";
import { useAuthPermissions } from "../auth/authPermissionsHook";
import type { NodeContextMenuState, OverlayMode, StudioJumpTarget, ViewPage } from "./eaStudioTypes";
import { EaStudioContext, type EaStudioWorkspaceCore } from "./useEaStudio";
import { useEaStudioBoardStorage } from "./useEaStudioBoardStorage";
import { useEaStudioCanvasEditing } from "./useEaStudioCanvasEditing";
import { useEaStudioLensesAndApm } from "./useEaStudioLensesAndApm";
import { useEaStudioYjsCollab } from "./useEaStudioYjsCollab";
import { activeYjsRef } from "./yjsBridge";

export function EaStudioProvider({
  children,
  initialTarget,
  onClearInitialTarget
}: {
  children: ReactNode;
  initialTarget?: StudioJumpTarget | null;
  onClearInitialTarget?: () => void;
}) {
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  const nodesRef = useRef<Node[]>([]);
  const edgesRef = useRef<Edge[]>([]);
  const activeRoomRef = useRef<string | null>(null);
  const nodesRoomRef = useRef<string | null>(null);
  const edgesRoomRef = useRef<string | null>(null);

  const [pages, setPages] = useState<ViewPage[]>([]);
  const [activePageId, setActivePageId] = useState<string>("");
  const [activeBoardId, setActiveBoardId] = useState<string | null>(null);
  const [activeBoardName, setActiveBoardName] = useState<string>("Ingen rittavla vald");

  useEffect(() => {
    const currentRoom = activeBoardId && activePageId ? buildYjsRoomName(activeBoardId, activePageId) : null;
    if (activeRoomRef.current === currentRoom) {
      nodesRef.current = nodes;
      nodesRoomRef.current = currentRoom;
    }
  }, [activeBoardId, activePageId, nodes]);

  useEffect(() => {
    const currentRoom = activeBoardId && activePageId ? buildYjsRoomName(activeBoardId, activePageId) : null;
    if (activeRoomRef.current === currentRoom) {
      edgesRef.current = edges;
      edgesRoomRef.current = currentRoom;
    }
  }, [activeBoardId, activePageId, edges]);

  const activateRoomCanvas = useCallback(
    (nextBoardId: string | null, nextPageId: string, nextNodes: Node[], nextEdges: Edge[]) => {
      const prevRoom = activeRoomRef.current;
      const nextRoom = nextBoardId && nextPageId ? buildYjsRoomName(nextBoardId, nextPageId) : null;
      activeRoomRef.current = nextRoom;
      nodesRoomRef.current = nextRoom;
      edgesRoomRef.current = nextRoom;
      nodesRef.current = nextNodes;
      edgesRef.current = nextEdges;
      if (prevRoom !== nextRoom) {
        activeYjsRef.nodes = null;
        activeYjsRef.edges = null;
      }
      setActiveBoardId(nextBoardId);
      setActivePageId(nextPageId);
      setNodes(nextNodes);
      setEdges(nextEdges);
    },
    [setEdges, setNodes]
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
      activateRoomCanvas,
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
      activateRoomCanvas,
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

  const { canWriteStudio } = useAuthPermissions();
  const collab = useEaStudioYjsCollab({
    activeBoardId,
    activePageId,
    setNodes,
    setEdges,
    onNodesChange,
    onEdgesChange,
    nodesRef,
    edgesRef,
    activeRoomRef,
    nodesRoomRef,
    edgesRoomRef,
    setViewport,
    canWriteStudio
  });

  const storage = useEaStudioBoardStorage({
    nodes,
    edges,
    setNodes,
    setEdges,
    pages,
    setPages,
    activePageId,
    activeBoardId,
    activeBoardName,
    setActiveBoardName,
    activateRoomCanvas,
    selectedFolderId,
    setSelectedFolderId,
    setSelectedNodeId,
    setSelectedEdgeId,
    setViewport,
    yjsNodes: collab.yjsNodes,
    yjsEdges: collab.yjsEdges,
    initialTarget,
    onClearInitialTarget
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
    activeBoardId,
    activeBoardName,
    activateRoomCanvas,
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
    resetLensToStandard: lenses.resetLensToStandard,
    onPageCreated: storage.persistCreatePage,
    onPageDeleted: storage.persistDeletePage
  });

  const value = useMemo(
    () => ({ core, collab, storage, lenses, editing }),
    [core, collab, storage, lenses, editing]
  );

  return <EaStudioContext.Provider value={value}>{children}</EaStudioContext.Provider>;
}
