import { useCallback, useEffect, useMemo, useState } from "react";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { addEdge, MarkerType } from "reactflow";
import type { Edge, Node } from "reactflow";
import type * as Y from "yjs";
import { getApiUrl, notifyIfUnauthorized } from "../apm-lens/apiClient";
import type { ApmChildTemplate } from "./ApmChildrenModal";
import {
  resolveCanvasNodeApmObjectId,
  type ApmCatalogItem,
  type LiveApmMetadata,
  type NodeContextMenuState,
  type OverlayMode,
  type PublishFormItem,
  type ViewPage
} from "./eaStudioTypes";
import type { LensEvaluationResult, LensId } from "./lensTypes";
import { placeEdgeLabelsClient, routeCanvasEdgesClient } from "./orthogonalRouter";
import { sanitizeEdgeForYjs, sanitizeNodeForYjs } from "./yjsBridge";

interface RawApmGraphNode {
  id: string;
  name: string;
  type?: string;
  tempo?: number;
  criticality?: string;
  description?: string;
  desc?: string;
}

export interface UseEaStudioLensesAndApmParams {
  nodes: Node[];
  edges: Edge[];
  setNodes: Dispatch<SetStateAction<Node[]>>;
  setEdges: Dispatch<SetStateAction<Edge[]>>;
  nodesRef: MutableRefObject<Node[]>;
  edgesRef: MutableRefObject<Edge[]>;
  activePageId: string;
  setPages: Dispatch<SetStateAction<ViewPage[]>>;
  selectedNodeId: string | null;
  setNodeContextMenu: Dispatch<SetStateAction<NodeContextMenuState | null>>;
  setActiveOverlay: Dispatch<SetStateAction<OverlayMode>>;
  yjsNodes: Y.Map<unknown> | null;
  yjsEdges: Y.Map<unknown> | null;
}

export function useEaStudioLensesAndApm({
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
  yjsNodes,
  yjsEdges
}: UseEaStudioLensesAndApmParams) {
  const [apmCatalog, setApmCatalog] = useState<ApmCatalogItem[]>([]);
  const [isApmLoading, setIsApmLoading] = useState(false);
  const [apmCatalogError, setApmCatalogError] = useState<string | null>(null);

  const [activeLensId, setActiveLensId] = useState<LensId>("standard");
  const [lensParameterId, setLensParameterId] = useState<string | undefined>(undefined);
  const [lensOptionId, setLensOptionId] = useState<string | undefined>(undefined);
  const [lensEvaluation, setLensEvaluation] = useState<LensEvaluationResult | null>(null);
  const [activeLensBucketKey, setActiveLensBucketKey] = useState<string | null>(null);

  const [showPublishModal, setShowPublishModal] = useState(false);
  const [publishForm, setPublishForm] = useState<PublishFormItem[]>([]);

  const loadApmCatalog = useCallback(async () => {
    setIsApmLoading(true);
    setApmCatalogError(null);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const res = await fetch(getApiUrl("/api/graph/nodes"), {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (notifyIfUnauthorized(res)) return;
      if (!res.ok) {
        setApmCatalog([]);
        setApmCatalogError(`Kunde inte hämta APM-katalogen (${res.status}).`);
        return;
      }
      const data = await res.json();
      const rawList = Array.isArray(data) ? (data as RawApmGraphNode[]) : [];
      const formatted: ApmCatalogItem[] = rawList.map(n => ({
        id: n.id,
        name: n.name,
        type: n.type || "Applikation",
        tempo: typeof n.tempo === "number" ? n.tempo : undefined,
        criticality: n.criticality || undefined,
        desc: n.description || n.desc || ""
      }));
      setApmCatalog(formatted);
    } catch (err) {
      console.warn("Kunde inte hämta live APM-katalog från /api/graph/nodes:", err);
      setApmCatalog([]);
      setApmCatalogError("Kunde inte nå APM-katalogen (/api/graph/nodes).");
    } finally {
      setIsApmLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadApmCatalog();
  }, [loadApmCatalog]);

  const resetLensToStandard = useCallback(() => {
    setActiveLensId("standard");
    setLensEvaluation(null);
    setActiveLensBucketKey(null);
  }, []);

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

  const apmById = useMemo(() => new Map(apmCatalog.map(item => [item.id, item])), [apmCatalog]);

  const renderedNodes = useMemo(() => {
    const hasLens = Boolean(lensEvaluation && activeLensId !== "standard");
    return nodes.map(n => {
      const apmObjectId = resolveCanvasNodeApmObjectId(n);
      let liveApm: LiveApmMetadata | undefined;
      if (apmObjectId) {
        const item = apmById.get(apmObjectId);
        if (item) {
          liveApm = {
            id: item.id,
            name: item.name,
            type: item.type,
            tempo: item.tempo,
            criticality: item.criticality,
            missing: false
          };
        } else if (!isApmLoading && !apmCatalogError) {
          liveApm = {
            id: apmObjectId,
            name: String(n.data?.label || apmObjectId),
            type: "Saknas",
            missing: true
          };
        }
      }

      const ls = hasLens ? lensEvaluation?.nodeStyles?.[n.id] : undefined;
      const lensDimmed = hasLens && ls && activeLensBucketKey !== null && ls.bucketKey !== activeLensBucketKey;
      if (!liveApm && !ls) return n;

      return {
        ...n,
        data: {
          ...n.data,
          ...(liveApm ? { liveApm } : {}),
          ...(ls ? { lensStyle: ls, lensDimmed } : {})
        }
      };
    });
  }, [nodes, apmById, isApmLoading, apmCatalogError, lensEvaluation, activeLensId, activeLensBucketKey]);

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

  const handleExpandFromApmGraph = async (nodeId: string) => {
    const anchor = nodes.find(n => n.id === nodeId);
    if (!anchor) return;
    setNodeContextMenu(null);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const existingApmIds = nodes.map(n => resolveCanvasNodeApmObjectId(n)).filter(Boolean);
      const res = await fetch(getApiUrl("/api/ea/expand-node"), {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          anchorNodeId: anchor.id,
          anchorX: anchor.position.x,
          anchorY: anchor.position.y,
          apmId: resolveCanvasNodeApmObjectId(anchor),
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
              ? {
                  ...e,
                  sourceHandle: g.sourceHandle,
                  targetHandle: g.targetHandle,
                  data: { ...e.data, waypoints: g.waypoints, autoRouted: true }
                }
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

  const handleLinkToApm = (apmId: string) => {
    if (!selectedNodeId) return;
    const apmItem = apmCatalog.find(i => i.id === apmId);
    if (!apmItem) return;

    setNodes(nds =>
      nds.map(n => {
        if (n.id === selectedNodeId) {
          const cleanData = { ...n.data };
          delete cleanData.reference;
          delete cleanData.apmId;
          delete cleanData.tempo;
          delete cleanData.criticality;
          const updated = {
            ...n,
            data: {
              ...cleanData,
              label: apmItem.name,
              apmObjectId: apmItem.id,
              description: apmItem.desc
            }
          };
          if (yjsNodes) yjsNodes.set(n.id, sanitizeNodeForYjs(updated));
          return updated;
        }
        return n;
      })
    );
  };

  const handleUnlinkFromApm = () => {
    if (!selectedNodeId) return;
    setNodes(nds =>
      nds.map(n => {
        if (n.id === selectedNodeId) {
          const newData = { ...n.data };
          delete newData.apmObjectId;
          delete newData.reference;
          delete newData.apmId;
          delete newData.tempo;
          delete newData.criticality;
          delete newData.liveApm;
          const updated = { ...n, data: newData };
          if (yjsNodes) yjsNodes.set(n.id, sanitizeNodeForYjs(updated));
          return updated;
        }
        return n;
      })
    );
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
      const posX = parentNode.position.x + col * 170 - 80;
      const posY = startY + row * 85;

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

    const nodeTypeForApm = apmItem.type === "Process" ? "processNode" : apmItem.type === "Formaga" ? "capabilityNode" : "apmRefNode";
    const newNode: Node = {
      id: spawnedId,
      type: nodeTypeForApm,
      position: { x: 100 + Math.random() * 150, y: 100 + Math.random() * 150 },
      data: {
        label: apmItem.name,
        description: apmItem.desc,
        apmObjectId: apmItem.id,
        createdBy: creatorName,
        createdAt: creationTime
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
      yjsNodes.set(spawnedId, sanitizeNodeForYjs(newNode));
    }
  };

  const handlePrepareBatchPublish = () => {
    const eligibleNodes = nodes.filter(
      n => !resolveCanvasNodeApmObjectId(n) && n.type !== "stickyNode" && n.type !== "groupNode" && n.type !== "swimlaneNode"
    );
    const formFields: PublishFormItem[] = eligibleNodes.map(n => ({
      id: n.id,
      name: String(n.data.label || ""),
      owner: "Team Core",
      tempo: 12,
      criticality: "Medium"
    }));

    if (formFields.length === 0) {
      alert(
        "Hittade inga nya strategiska/verksamhets-noder att publicera. Alla noder är redan APM-referenser, eller är fria Sticky Notes/Grupper."
      );
      return;
    }

    setPublishForm(formFields);
    setShowPublishModal(true);
  };

  const handleCommitBatchPublish = async () => {
    const token = localStorage.getItem("labb_token") || "";
    const publishedIdByNodeId = new Map<string, string>();
    for (const item of publishForm) {
      const targetApmId = item.id.startsWith("node-")
        ? item.id
        : `app-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      publishedIdByNodeId.set(item.id, targetApmId);
      const apmPayload = {
        id: targetApmId,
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
        const cleanData = { ...node.data };
        delete cleanData.reference;
        delete cleanData.apmId;
        delete cleanData.tempo;
        delete cleanData.criticality;
        return {
          ...node,
          type: "apmRefNode",
          data: {
            ...cleanData,
            label: formItem.name,
            apmObjectId: publishedIdByNodeId.get(formItem.id) || formItem.id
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
    alert(
      `Batch-publicering slutförd! ${publishForm.length} nya tillgångar har registrerats i APM-katalogen. EA Studio-canvasen har nu säkrat sina APM-referenser.`
    );
  };

  return {
    apmCatalog,
    apmCatalogError,
    isApmLoading,
    loadApmCatalog,
    activeLensId,
    lensEvaluation,
    activeLensBucketKey,
    setActiveLensBucketKey,
    handleSelectLens,
    resetLensToStandard,
    routingAndLensContext,
    renderedNodes,
    handleUpdateActiveOverlay,
    handleExpandFromApmGraph,
    handleLinkToApm,
    handleUnlinkFromApm,
    handleAddMissingRelation,
    handleImportChildren,
    handleAddApmReference,
    showPublishModal,
    setShowPublishModal,
    publishForm,
    setPublishForm,
    handlePrepareBatchPublish,
    handleCommitBatchPublish
  };
}
