import { useCallback, useEffect, useMemo, useState } from "react";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { addEdge, MarkerType, reconnectEdge } from "reactflow";
import type { Connection, Edge, Node } from "reactflow";
import type * as Y from "yjs";
import { getApiUrl } from "../apm-lens/apiClient";
import type { ApmChildTemplate } from "./ApmChildrenModal";
import { layoutCanvasNodes } from "./autoLayout";
import type {
  ApmCatalogItem,
  ArchitectureState,
  NodeContextMenuState,
  OverlayMode,
  PublishFormItem,
  ReviewStatus,
  ViewPage
} from "./eaStudioTypes";
import { guideLines, snapMove, type Guide, type Rect } from "./helperLines";
import type { LensEvaluationResult, LensId } from "./lensTypes";
import { placeEdgeLabelsClient, routeCanvasEdgesClient } from "./orthogonalRouter";
import { downloadSvg, generateSvg } from "./svgExporter";
import { activeYjsRef, sanitizeEdgeForYjs, sanitizeNodeForYjs } from "./yjsBridge";

export interface UseEaStudioCanvasActionsParams {
  nodes: Node[];
  edges: Edge[];
  setNodes: Dispatch<SetStateAction<Node[]>>;
  setEdges: Dispatch<SetStateAction<Edge[]>>;
  nodesRef: MutableRefObject<Node[]>;
  edgesRef: MutableRefObject<Edge[]>;
  pages: ViewPage[];
  setPages: Dispatch<SetStateAction<ViewPage[]>>;
  activePageId: string;
  setActivePageId: Dispatch<SetStateAction<string>>;
  activeBoardName: string;
  yjsNodes: Y.Map<unknown> | null;
  yjsEdges: Y.Map<unknown> | null;
  apmCatalog: ApmCatalogItem[];
  loadApmCatalog: () => Promise<void>;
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
  setActiveOverlay: Dispatch<SetStateAction<OverlayMode>>;
}

const getNodeDimensions = (n: Node) => {
  const withMeasured = n as Node & { measured?: { width?: number; height?: number } };
  return {
    width: n.width ?? withMeasured.measured?.width ?? Number(n.style?.width ?? 160),
    height: n.height ?? withMeasured.measured?.height ?? Number(n.style?.height ?? 60)
  };
};

export function useEaStudioCanvasActions({
  nodes,
  edges,
  setNodes,
  setEdges,
  nodesRef,
  edgesRef,
  pages,
  setPages,
  activePageId,
  setActivePageId,
  activeBoardName,
  yjsNodes,
  yjsEdges,
  apmCatalog,
  loadApmCatalog,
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
  setActiveOverlay
}: UseEaStudioCanvasActionsParams) {
  const [guides, setGuides] = useState<Guide[]>([]);
  const [activeLensId, setActiveLensId] = useState<LensId>("standard");
  const [lensParameterId, setLensParameterId] = useState<string | undefined>(undefined);
  const [lensOptionId, setLensOptionId] = useState<string | undefined>(undefined);
  const [lensEvaluation, setLensEvaluation] = useState<LensEvaluationResult | null>(null);
  const [activeLensBucketKey, setActiveLensBucketKey] = useState<string | null>(null);

  const [editingPageId, setEditingPageId] = useState<string | null>(null);
  const [editingPageName, setEditingPageName] = useState<string>("");

  const [showPublishModal, setShowPublishModal] = useState(false);
  const [publishForm, setPublishForm] = useState<PublishFormItem[]>([]);

  const onNodeDrag = useCallback((event: React.MouseEvent, node: Node) => {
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
  }, [nodesRef, setNodes]);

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
    [activePageId, edgesRef, nodesRef, setPages]
  );

  useEffect(() => {
    if (activeLensId !== "standard") {
      void handleSelectLens(activeLensId, lensParameterId, lensOptionId);
    }
  }, [nodes.length, edges.length, activeLensId, lensParameterId, lensOptionId, handleSelectLens]);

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

      setEdges((eds) => addEdge(newEdge, eds));
      if (yjsEdges) {
        yjsEdges.set(edgeId, sanitizeEdgeForYjs(newEdge));
      }
    },
    [setEdges, yjsEdges]
  );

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

  useEffect(() => {
    (window as unknown as { __ea_createEdge?: (s: string, t: string) => void }).__ea_createEdge = (
      sourceId: string,
      targetId: string
    ) => {
      onConnect({ source: sourceId, target: targetId, sourceHandle: null, targetHandle: null });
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
    setSelectedEdgeId(null);
    setSelectedFolderId(null);
    setNodes(nds => nds.map(n => ({ ...n, selected: n.id === node.id })));
  }, [setNodes, setSelectedEdgeId, setSelectedFolderId, setSelectedNodeId]);

  const onEdgeClick = useCallback((_event: React.MouseEvent, edge: Edge) => {
    setSelectedEdgeId(edge.id);
    setSelectedNodeId(null);
    setSelectedFolderId(null);
    setNodes(nds => nds.map(n => n.selected ? { ...n, selected: false } : n));
  }, [setNodes, setSelectedEdgeId, setSelectedFolderId, setSelectedNodeId]);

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
          void handleSelectLens(targetPage.defaultLens!, targetPage.defaultLensParameterId, targetPage.defaultLensOptionId);
        }, 50);
      } else {
        setActiveLensId("standard");
        setLensEvaluation(null);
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
    setNodes(nds => nds.map(n => n.selected ? { ...n, selected: false } : n));
  }, [setHistoryNodeId, setNodeContextMenu, setNodes, setSelectedEdgeId, setSelectedNodeId]);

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
          const updatedStyle: { stroke: string; strokeWidth?: number; strokeDasharray?: string } = { stroke: currentStroke };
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
          const markerEnd = typeof e.markerEnd === "object" && e.markerEnd !== null
            ? { ...e.markerEnd, color: colorHex }
            : e.markerEnd;
          const markerStart = typeof e.markerStart === "object" && e.markerStart !== null
            ? { ...e.markerStart, color: colorHex }
            : e.markerStart;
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
        description: type === "groupNode" ? "" : `Ett nyskapat ${colorText}-element ritat via den flytande verktygslådan.`,
        color: type === "stickyNode" ? "yellow" : undefined,
        tint: "default",
        createdBy: creatorName,
        createdAt: creationTime
      },
      selected: true,
      style: type === "groupNode" ? { width: 340, height: 220 } : type === "stickyNode" ? { width: 160, height: 160 } : undefined
    };
    setNodes((nds) => [...nds.map(n => ({ ...n, selected: false })), spawnedNode]);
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

  const handleUpdatePageArchitectureState = (pageId: string, architectureState: ArchitectureState) => {
    setPages(prev => prev.map(p => p.id === pageId ? { ...p, architectureState } : p));
  };

  const handleUpdatePageReviewStatus = (pageId: string, reviewStatus: ReviewStatus) => {
    setPages(prev => prev.map(p => p.id === pageId ? { ...p, reviewStatus } : p));
  };

  const handleUpdateActiveOverlay = (overlay: OverlayMode) => {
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

  const handleAddMissingRelation = (sourceId: string, targetId: string, relationType: string) => {
    const edgeId = `edge-${Date.now()}`;
    const isCritical = relationType === "dependsOn";
    const newEdge: Edge = {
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

      const edgeId = `edge-comp-${Date.now()}-${index}`;
      const compEdge: Edge = {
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

  const handleAddApmReference = (apmItem: ApmCatalogItem) => {
    const spawnedId = `node-apm-ref-${Date.now()}`;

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

  const handleUpdateActiveNodeData = (field: "label" | "description" | "color" | "tint" | "changeStatus", val: string) => {
    if (!selectedNodeId) return;
    setNodes((nds) =>
      nds.map((n) => {
        if (n.id === selectedNodeId) {
          const updated: Node = {
            ...n,
            data: { ...n.data, [field]: val }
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

  const handleUpdateActiveNodeType = (type: string) => {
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

  const handlePrepareBatchPublish = () => {
    const eligibleNodes = nodes.filter(n => !n.id.includes("apm-ref") && n.type !== "stickyNode" && n.type !== "groupNode");
    const formFields: PublishFormItem[] = eligibleNodes.map(n => ({
      id: n.id,
      name: String(n.data.label || ""),
      owner: "Team Core",
      tempo: 12,
      criticality: "Medium"
    }));

    if (formFields.length === 0) {
      alert("Hittade inga nya strategiska/verksamhets-noder att publicera. Alla noder är redan APM-referenser, eller är fria Sticky Notes/Grupper.");
      return;
    }

    setPublishForm(formFields);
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
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify(apmPayload)
        });
      } catch (err) {
        console.error("Kunde inte persistera nod vid batch-publicering:", err);
      }
    }

    void loadApmCatalog();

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
    activeLensId,
    lensParameterId,
    lensOptionId,
    lensEvaluation,
    activeLensBucketKey,
    setActiveLensBucketKey,
    handleSelectLens,
    handleExpandFromApmGraph,
    routingAndLensContext,
    renderedNodes,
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
    handleDeleteNodeById,
    handleLinkToApm,
    handleUnlinkFromApm,
    handleAddApmReference,
    handleAddMissingRelation,
    handleImportChildren,
    handleUpdateActiveOverlay,
    showPublishModal,
    setShowPublishModal,
    publishForm,
    setPublishForm,
    handlePrepareBatchPublish,
    handleCommitBatchPublish
  };
}
