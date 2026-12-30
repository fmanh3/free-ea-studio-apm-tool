import { useCallback, useEffect, useState } from "react";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { addEdge, MarkerType, reconnectEdge } from "reactflow";
import type { Connection, Edge, Node } from "reactflow";
import type * as Y from "yjs";
import { layoutCanvasNodes } from "./autoLayout";
import type {
  ArchitectureState,
  NodeContextMenuState,
  ReviewStatus,
  ViewPage
} from "./eaStudioTypes";
import { guideLines, snapMove, type Guide, type Rect } from "./helperLines";
import type { LensEvaluationResult, LensId } from "./lensTypes";
import { placeEdgeLabelsClient, routeCanvasEdgesClient } from "./orthogonalRouter";
import { downloadSvg, generateSvg } from "./svgExporter";
import { activeYjsRef, sanitizeEdgeForYjs, sanitizeNodeForYjs } from "./yjsBridge";

export interface UseEaStudioCanvasEditingParams {
  nodes: Node[];
  edges: Edge[];
  setNodes: Dispatch<SetStateAction<Node[]>>;
  setEdges: Dispatch<SetStateAction<Edge[]>>;
  nodesRef: MutableRefObject<Node[]>;
  pages: ViewPage[];
  setPages: Dispatch<SetStateAction<ViewPage[]>>;
  activePageId: string;
  activeBoardId: string | null;
  activeBoardName: string;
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
  setSelectedFolderId: Dispatch<SetStateAction<string | null>>;
  setNodeContextMenu: Dispatch<SetStateAction<NodeContextMenuState | null>>;
  setHistoryNodeId: Dispatch<SetStateAction<string | null>>;
  newNodeLabel: string;
  setNewNodeLabel: Dispatch<SetStateAction<string>>;
  newNodeType: string;
  setNewNodeType: Dispatch<SetStateAction<string>>;
  newNodeDesc: string;
  setNewNodeDesc: Dispatch<SetStateAction<string>>;
  yjsNodes: Y.Map<unknown> | null;
  yjsEdges: Y.Map<unknown> | null;
  lensEvaluation: LensEvaluationResult | null;
  handleSelectLens: (lensId: LensId, paramId?: string, optId?: string) => Promise<void>;
  resetLensToStandard: () => void;
  onPageCreated?: (page: ViewPage, sortOrder: number) => void;
  onPageDeleted?: (pageId: string) => void;
}

const getNodeDimensions = (n: Node) => {
  const withMeasured = n as Node & { measured?: { width?: number; height?: number } };
  return {
    width: n.width ?? withMeasured.measured?.width ?? Number(n.style?.width ?? 160),
    height: n.height ?? withMeasured.measured?.height ?? Number(n.style?.height ?? 60)
  };
};

export function useEaStudioCanvasEditing({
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
  yjsNodes,
  yjsEdges,
  lensEvaluation,
  handleSelectLens,
  resetLensToStandard,
  onPageCreated,
  onPageDeleted
}: UseEaStudioCanvasEditingParams) {
  const [guides, setGuides] = useState<Guide[]>([]);
  const [editingPageId, setEditingPageId] = useState<string | null>(null);
  const [editingPageName, setEditingPageName] = useState<string>("");

  const onNodeDrag = useCallback(
    (event: React.MouseEvent, node: Node) => {
      if (event.altKey) {
        setGuides([]);
        return;
      }

      const currentNodes = nodesRef.current;
      const movingDims = getNodeDimensions(node);
      const movingBox: Rect = {
        x: node.position.x,
        y: node.position.y,
        width: movingDims.width,
        height: movingDims.height
      };

      const otherRects: Rect[] = currentNodes
        .filter(n => n.id !== node.id && !n.hidden)
        .map(n => {
          const dims = getNodeDimensions(n);
          return {
            x: n.position.x,
            y: n.position.y,
            width: dims.width,
            height: dims.height
          };
        });

      if (!otherRects.length) {
        setGuides([]);
        return;
      }

      const lines = guideLines(otherRects);
      const snapped = snapMove(movingBox, lines, 6, 24);
      setGuides(snapped.guides);

      if (snapped.guides.length > 0) {
        setNodes(nds =>
          nds.map(n =>
            n.id === node.id ? { ...n, position: { x: snapped.rect.x, y: snapped.rect.y } } : n
          )
        );
      }
    },
    [nodesRef, setNodes]
  );

  const onNodeDragStop = useCallback(() => {
    setGuides([]);
  }, []);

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

  const onConnect = useCallback(
    (params: Connection | Edge) => {
      const edgeId = `edge-${Date.now()}`;
      const newEdge: Edge = {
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

      setEdges(eds => addEdge(newEdge, eds));
      if (yjsEdges) {
        yjsEdges.set(edgeId, sanitizeEdgeForYjs(newEdge));
      }
    },
    [setEdges, yjsEdges]
  );

  const onReconnect = useCallback(
    (oldEdge: Edge, newConnection: Connection) => {
      setEdges(els => reconnectEdge(oldEdge, newConnection, els));
      if (yjsEdges) {
        setEdges(currentEdges => {
          const updated = reconnectEdge(oldEdge, newConnection, currentEdges);
          const newEdge = updated.find(e => e.id === oldEdge.id);
          if (newEdge) {
            yjsEdges.set(oldEdge.id, sanitizeEdgeForYjs(newEdge));
          }
          return updated;
        });
      }
    },
    [setEdges, yjsEdges]
  );

  useEffect(() => {
    (window as unknown as { __ea_createEdge?: (s: string, t: string) => void }).__ea_createEdge = (
      sourceId: string,
      targetId: string
    ) => {
      onConnect({ source: sourceId, target: targetId, sourceHandle: null, targetHandle: null });
    };
  }, [onConnect]);

  const updateSelectedEdge = (transform: (edge: Edge) => Edge) => {
    if (!selectedEdgeId) return;
    setEdges(eds =>
      eds.map(e => {
        if (e.id !== selectedEdgeId) return e;
        const updated = transform(e);
        if (yjsEdges) yjsEdges.set(e.id, sanitizeEdgeForYjs(updated));
        return updated;
      })
    );
  };

  const handleUpdateEdgeRelationType = (relationType: string) => {
    updateSelectedEdge(e => {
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
      return {
        ...e,
        data: { ...e.data, relationType },
        style: { ...e.style, stroke, strokeDasharray, strokeWidth }
      };
    });
  };

  const handleUpdateEdgeRouting = (routing: "orthogonal" | "smooth" | "straight") => {
    updateSelectedEdge(e => ({ ...e, data: { ...e.data, routing } }));
  };

  const handleUpdateEdgeIntegrationField = (field: string, value: string) => {
    updateSelectedEdge(e => ({ ...e, data: { ...e.data, [field]: value } }));
  };

  const handleClearEdgeWaypoints = () => {
    updateSelectedEdge(e => ({ ...e, data: { ...e.data, waypoints: [] } }));
  };

  const onNodeClick = useCallback(
    (_event: React.MouseEvent, node: Node) => {
      setSelectedNodeId(node.id);
      setSelectedEdgeId(null);
      setSelectedFolderId(null);
      setNodes(nds => nds.map(n => ({ ...n, selected: n.id === node.id })));
    },
    [setNodes, setSelectedEdgeId, setSelectedFolderId, setSelectedNodeId]
  );

  const onEdgeClick = useCallback(
    (_event: React.MouseEvent, edge: Edge) => {
      setSelectedEdgeId(edge.id);
      setSelectedNodeId(null);
      setSelectedFolderId(null);
      setNodes(nds => nds.map(n => (n.selected ? { ...n, selected: false } : n)));
    },
    [setNodes, setSelectedEdgeId, setSelectedFolderId, setSelectedNodeId]
  );

  const handleSwitchPage = (targetPageId: string) => {
    if (targetPageId === activePageId) return;

    setPages(prev =>
      prev.map(p => {
        if (p.id === activePageId) {
          return { ...p, nodes, edges };
        }
        return p;
      })
    );

    const targetPage = pages.find(p => p.id === targetPageId);
    if (targetPage) {
      activateRoomCanvas(activeBoardId, targetPageId, targetPage.nodes, targetPage.edges);
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
      if (targetPage.defaultLens && targetPage.defaultLens !== "standard") {
        setTimeout(() => {
          void handleSelectLens(
            targetPage.defaultLens!,
            targetPage.defaultLensParameterId,
            targetPage.defaultLensOptionId
          );
        }, 50);
      } else {
        resetLensToStandard();
      }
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
    setNodes(nds => nds.map(n => (n.selected ? { ...n, selected: false } : n)));
  }, [setHistoryNodeId, setNodeContextMenu, setNodes, setSelectedEdgeId, setSelectedNodeId]);

  const handleUpdateNodeZIndex = (nodeId: string, action: "front" | "back" | "forward" | "backward") => {
    const zIndices = nodes.map(n => Number(n.style?.zIndex ?? 0));
    const minZ = Math.min(...zIndices, 0);
    const maxZ = Math.max(...zIndices, 0);

    setNodes(nds =>
      nds.map(n => {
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
            yjsNodes.set(nodeId, sanitizeNodeForYjs(updatedNode));
          }

          return updatedNode;
        }
        return n;
      })
    );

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
    setPages(prev => prev.map(p => (p.id === activePageId ? { ...p, nodes, edges } : p)));

    const newPageId = `page-${Date.now()}`;
    const nextOrder = pages.length;
    const newPage: ViewPage = {
      id: newPageId,
      name: `Flik ${pages.length + 1}`,
      architectureState: "Target",
      reviewStatus: "Draft",
      nodes: [],
      edges: []
    };

    setPages(prev => [...prev, newPage]);
    activateRoomCanvas(activeBoardId, newPageId, [], []);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    onPageCreated?.(newPage, nextOrder);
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
      activateRoomCanvas(activeBoardId, fallbackPage.id, fallbackPage.nodes, fallbackPage.edges);
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
    }
    onPageDeleted?.(pageId);
  };

  const handleStartRenamePage = (pageId: string, currentName: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingPageId(pageId);
    setEditingPageName(currentName);
  };

  const handleSavePageName = (pageId: string) => {
    if (!editingPageName.trim()) return;
    setPages(prev => prev.map(p => (p.id === pageId ? { ...p, name: editingPageName } : p)));
    setEditingPageId(null);
  };

  const handleUpdatePageArchitectureState = (pageId: string, architectureState: ArchitectureState) => {
    setPages(prev => prev.map(p => (p.id === pageId ? { ...p, architectureState } : p)));
  };

  const handleUpdatePageReviewStatus = (pageId: string, reviewStatus: ReviewStatus) => {
    setPages(prev => prev.map(p => (p.id === pageId ? { ...p, reviewStatus } : p)));
  };

  const handleUpdateEdgeDirection = (direction: "forward" | "reverse" | "both" | "none") => {
    updateSelectedEdge(e => {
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
      return updated;
    });
  };

  const handleUpdateEdgeLabel = (text: string) => {
    updateSelectedEdge(e => ({
      ...e,
      label: text,
      data: { ...(e.data || {}), label: text }
    }));
  };

  const handleUpdateEdgeStyle = (styleType: "solid" | "dashed" | "thick") => {
    updateSelectedEdge(e => {
      const currentStroke = e.style?.stroke || "#64748b";
      const updatedStyle: { stroke: string; strokeWidth?: number; strokeDasharray?: string } = {
        stroke: currentStroke
      };
      if (styleType === "solid") {
        updatedStyle.strokeWidth = 2;
      } else if (styleType === "dashed") {
        updatedStyle.strokeWidth = 2;
        updatedStyle.strokeDasharray = "5 5";
      } else if (styleType === "thick") {
        updatedStyle.strokeWidth = 5;
      }
      return { ...e, style: updatedStyle };
    });
  };

  const handleUpdateEdgeColor = (colorHex: string) => {
    updateSelectedEdge(e => {
      const style = { ...e.style, stroke: colorHex };
      const markerEnd =
        typeof e.markerEnd === "object" && e.markerEnd !== null
          ? { ...e.markerEnd, color: colorHex }
          : e.markerEnd;
      const markerStart =
        typeof e.markerStart === "object" && e.markerStart !== null
          ? { ...e.markerStart, color: colorHex }
          : e.markerStart;
      return { ...e, style, markerEnd, markerStart };
    });
  };

  const handleDeleteSelectedEdge = () => {
    if (!selectedEdgeId) return;
    setEdges(eds => eds.filter(e => e.id !== selectedEdgeId));
    if (yjsEdges) yjsEdges.delete(selectedEdgeId);
    setSelectedEdgeId(null);
  };

  const handleQuickSpawnNode = (type: string, label: string, colorText: string) => {
    const spawnedId = `node-custom-${Date.now()}`;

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
        description:
          type === "groupNode" ? "" : `Ett nyskapat ${colorText}-element ritat via den flytande verktygslådan.`,
        color: type === "stickyNode" ? "yellow" : undefined,
        tint: "default",
        createdBy: creatorName,
        createdAt: creationTime
      },
      selected: true,
      style:
        type === "groupNode"
          ? { width: 340, height: 220 }
          : type === "stickyNode"
            ? { width: 160, height: 160 }
            : undefined
    };
    setNodes(nds => [...nds.map(n => ({ ...n, selected: false })), spawnedNode]);
    if (yjsNodes) {
      if (nodesRef.current.length > 0) {
        nodesRef.current.forEach(n => {
          if (yjsNodes.get(n.id) === undefined) {
            yjsNodes.set(n.id, sanitizeNodeForYjs(n));
          }
        });
      }
      yjsNodes.set(spawnedId, sanitizeNodeForYjs(spawnedNode));
    }

    setSelectedNodeId(spawnedId);
    setNewNodeType(type);
  };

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
        data: {
          label: newNodeLabel,
          description: newNodeDesc,
          color: newNodeType === "stickyNode" ? "yellow" : undefined,
          tint: "default"
        }
      };

      setNodes(nds => [...nds, newNode]);
      if (yjsNodes) {
        if (nodesRef.current.length > 0) {
          nodesRef.current.forEach(n => {
            if (yjsNodes.get(n.id) === undefined) {
              yjsNodes.set(n.id, sanitizeNodeForYjs(n));
            }
          });
        }
        yjsNodes.set(newNode.id, sanitizeNodeForYjs(newNode));
      }
      setNewNodeLabel("");
      setNewNodeDesc("");
    }
  };

  const handleUpdateActiveNodeData = (
    field: "label" | "description" | "color" | "tint" | "changeStatus",
    val: string
  ) => {
    if (!selectedNodeId) return;
    setNodes(nds =>
      nds.map(n => {
        if (n.id === selectedNodeId) {
          const updated: Node = {
            ...n,
            data: { ...n.data, [field]: val }
          };
          if (yjsNodes) {
            yjsNodes.set(selectedNodeId, sanitizeNodeForYjs(updated));
          }
          return updated;
        }
        return n;
      })
    );
  };

  const handleUpdateActiveNodeType = (type: string) => {
    if (!selectedNodeId) return;
    setNewNodeType(type);
    setNodes(nds =>
      nds.map(n => {
        if (n.id === selectedNodeId) {
          const updated = {
            ...n,
            type
          };
          if (yjsNodes) {
            yjsNodes.set(selectedNodeId, sanitizeNodeForYjs(updated));
          }
          return updated;
        }
        return n;
      })
    );
  };

  return {
    guides,
    onNodeDrag,
    onNodeDragStop,
    onConnect,
    onReconnect,
    onNodeClick,
    onEdgeClick,
    onNodeContextMenu,
    onPaneClick,
    handleExportSvg,
    handleAutoLayout,
    handleRunOrthogonalAutoRoute,
    editingPageId,
    setEditingPageId,
    editingPageName,
    setEditingPageName,
    handleSwitchPage,
    handleAddPage,
    handleDeletePage,
    handleStartRenamePage,
    handleSavePageName,
    handleUpdatePageArchitectureState,
    handleUpdatePageReviewStatus,
    handleUpdateEdgeRelationType,
    handleUpdateEdgeRouting,
    handleUpdateEdgeIntegrationField,
    handleClearEdgeWaypoints,
    handleUpdateEdgeDirection,
    handleUpdateEdgeLabel,
    handleUpdateEdgeStyle,
    handleUpdateEdgeColor,
    handleDeleteSelectedEdge,
    handleQuickSpawnNode,
    handleAddCustomNode,
    handleUpdateActiveNodeData,
    handleUpdateActiveNodeType,
    handleUpdateNodeZIndex,
    handleDeleteNodeById
  };
}
