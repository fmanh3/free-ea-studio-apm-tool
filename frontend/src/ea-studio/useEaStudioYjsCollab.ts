import { useCallback, useEffect, useRef, useState } from "react";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type { Edge, EdgeChange, Node, NodeChange } from "reactflow";
import * as Y from "yjs";
import { WebsocketProvider } from "y-websocket";
import {
  buildYjsRoomName,
  fetchWsTicketFromApi,
  normalizeWsBaseUrl,
  startTicketedYjsConnection,
  type ManagedWsProviderLike,
  type WsCollabStatus
} from "@shared";
import { getApiUrl, notifyIfUnauthorized } from "../apm-lens/apiClient";
import type { PresenceUser, RemoteCursor } from "./eaStudioTypes";
import { activeYjsRef, sanitizeEdgeForYjs, sanitizeNodeForYjs, type SanitizedNodeInput } from "./yjsBridge";

interface AwarenessStateEntry {
  user?: { name: string; color?: string };
  viewport?: { x: number; y: number; zoom: number };
  cursor?: { x: number; y: number };
}

export interface UseEaStudioYjsCollabParams {
  activeBoardId: string | null;
  activePageId: string;
  setNodes: Dispatch<SetStateAction<Node[]>>;
  setEdges: Dispatch<SetStateAction<Edge[]>>;
  onNodesChange: (changes: NodeChange[]) => void;
  onEdgesChange: (changes: EdgeChange[]) => void;
  nodesRef: MutableRefObject<Node[]>;
  edgesRef: MutableRefObject<Edge[]>;
  activeRoomRef: MutableRefObject<string | null>;
  nodesRoomRef: MutableRefObject<string | null>;
  edgesRoomRef: MutableRefObject<string | null>;
  setViewport: (viewport: { x: number; y: number; zoom: number }, options?: { duration?: number }) => void;
  canWriteStudio?: boolean;
}

const getWsUrl = () => {
  const isDev = window.location.hostname === "localhost" && window.location.port !== "8080";
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const host = isDev ? "localhost:8080" : window.location.host;
  return `${protocol}//${host}/ws/`;
};

export function useEaStudioYjsCollab({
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
  canWriteStudio = true
}: UseEaStudioYjsCollabParams) {
  const [yjsNodes, setYjsNodes] = useState<Y.Map<unknown> | null>(null);
  const [yjsEdges, setYjsEdges] = useState<Y.Map<unknown> | null>(null);
  const [presenceUsers, setPresenceUsers] = useState<PresenceUser[]>([]);
  const [otherCursors, setOtherCursors] = useState<RemoteCursor[]>([]);
  const [collabStatus, setCollabStatus] = useState<WsCollabStatus>("connecting");
  const [collabError, setCollabError] = useState<string | null>(null);
  const providerRef = useRef<WebsocketProvider | null>(null);
  const retryCollabRef = useRef<(() => void) | null>(null);
  const yjsDocRoomRef = useRef<string | null>(null);

  const expectedRoomName = activeBoardId && activePageId ? buildYjsRoomName(activeBoardId, activePageId) : null;
  const isDocMatchingActiveRoom = Boolean(expectedRoomName && yjsDocRoomRef.current === expectedRoomName);
  const effectiveYjsNodes = isDocMatchingActiveRoom ? yjsNodes : null;
  const effectiveYjsEdges = isDocMatchingActiveRoom ? yjsEdges : null;

  const handleRetryCollabConnection = useCallback(() => {
    retryCollabRef.current?.();
  }, []);

  const [followingClientId, setFollowingClientId] = useState<number | null>(null);
  const followingClientRef = useRef<number | null>(null);
  useEffect(() => {
    followingClientRef.current = followingClientId;
  }, [followingClientId]);

  useEffect(() => {
    if (!activeBoardId || !activePageId) {
      yjsDocRoomRef.current = null;
      activeYjsRef.nodes = null;
      activeYjsRef.edges = null;
      setYjsNodes(null);
      setYjsEdges(null);
      setPresenceUsers([]);
      setOtherCursors([]);
      return;
    }

    let disposed = false;
    const ydoc = new Y.Doc();
    const wsBaseUrl = normalizeWsBaseUrl(getWsUrl());
    const roomName = buildYjsRoomName(activeBoardId, activePageId);
    const isRoomCurrent = () => !disposed && activeRoomRef.current === roomName;
    const provider = new WebsocketProvider(wsBaseUrl, roomName, ydoc, {
      connect: false,
      shouldReconnect: () => false
    });
    providerRef.current = provider;

    const handleCollabManager = startTicketedYjsConnection({
      hasSessionToken: Boolean(localStorage.getItem("labb_token")),
      fetchTicket: () =>
        fetchWsTicketFromApi({
          apiTicketUrl: getApiUrl("/api/auth/ws-ticket"),
          sessionToken: localStorage.getItem("labb_token")
        }),
      provider: provider as unknown as ManagedWsProviderLike,
      onStatusChange: (nextStatus, nextError) => {
        if (!isRoomCurrent()) return;
        setCollabStatus(nextStatus);
        setCollabError(nextError);
      },
      onUnauthorized: () => {
        if (!isRoomCurrent()) return;
        notifyIfUnauthorized(new Response(null, { status: 401 }));
      }
    });
    retryCollabRef.current = handleCollabManager.retryNow;

    const ynodes = ydoc.getMap<unknown>("nodes");
    const yedges = ydoc.getMap<unknown>("edges");

    const seedInitialCanvas = () => {
      if (!canWriteStudio || !isRoomCurrent()) return;
      if (nodesRoomRef.current === roomName && nodesRef.current.length > 0) {
        nodesRef.current.forEach(n => {
          if (ynodes.get(n.id) === undefined) {
            ynodes.set(n.id, sanitizeNodeForYjs(n));
          }
        });
      }
      if (edgesRoomRef.current === roomName && edgesRef.current.length > 0) {
        edgesRef.current.forEach(e => {
          if (yedges.get(e.id) === undefined) {
            yedges.set(e.id, sanitizeEdgeForYjs(e));
          }
        });
      }
    };

    seedInitialCanvas();

    const user = JSON.parse(localStorage.getItem("labb_user") || '{"name": "Gäst", "email": "guest@example.org"}');
    const colorStyle =
      user.email && user.email !== "guest@example.org" && user.email !== "dev@example.org"
        ? "text-purple-400 font-bold border-purple-500"
        : "text-slate-400 border-slate-500";

    provider.awareness.setLocalStateField("user", {
      name: user.name,
      color: colorStyle
    });

    provider.awareness.on("change", () => {
      if (!isRoomCurrent()) return;
      const states = Array.from(provider.awareness.getStates().entries()) as Array<[number, AwarenessStateEntry]>;

      const activeNames: PresenceUser[] = states
        .map<PresenceUser | null>(([clientId, s]) => (s.user ? { ...s.user, clientId, viewport: s.viewport } : null))
        .filter((u): u is PresenceUser => u !== null);
      setPresenceUsers(activeNames);

      if (followingClientRef.current !== null) {
        const followed = states.find(([cid]) => cid === followingClientRef.current);
        const remoteVp = followed?.[1]?.viewport;
        if (remoteVp && typeof remoteVp.x === "number" && typeof remoteVp.zoom === "number") {
          setViewport({ x: remoteVp.x, y: remoteVp.y, zoom: remoteVp.zoom }, { duration: 150 });
        }
      }

      const cursors: RemoteCursor[] = states
        .filter(([clientId]) => clientId !== ydoc.clientID)
        .map<RemoteCursor | null>(([clientId, s]) => {
          if (s.user && s.cursor) {
            return {
              id: clientId,
              name: s.user.name,
              x: s.cursor.x,
              y: s.cursor.y,
              color: s.user.color
            };
          }
          return null;
        })
        .filter((c): c is RemoteCursor => c !== null);
      setOtherCursors(cursors);
    });

    const syncNodesFromYjs = (event: Y.YMapEvent<unknown>) => {
      if (event.transaction.local || !isRoomCurrent()) return;

      const remoteNodes: Node[] = [];
      ynodes.forEach((val, id) => {
        const maybeJson = val as { toJSON?: () => Record<string, unknown> } | Record<string, unknown>;
        const rawNode =
          typeof maybeJson?.toJSON === "function" ? maybeJson.toJSON() : (val as Record<string, unknown>);
        remoteNodes.push({ ...(rawNode as unknown as Node), id });
      });

      console.log(
        `[YJS SYNC NODES] Received ${remoteNodes.length} nodes from Yjs. Local state nodes: ${nodesRef.current.length}`
      );

      const parsedNodes = remoteNodes.map(n => ({
        id: n.id,
        type: n.type,
        position: n.position,
        data: n.data,
        style: n.style
      }));

      nodesRef.current = parsedNodes;
      nodesRoomRef.current = roomName;
      setNodes(parsedNodes);
    };

    const syncEdgesFromYjs = (event: Y.YMapEvent<unknown>) => {
      if (event.transaction.local || !isRoomCurrent()) return;

      const remoteEdges: Edge[] = [];
      yedges.forEach((val, id) => {
        const maybeJson = val as { toJSON?: () => Record<string, unknown> } | Record<string, unknown>;
        const rawEdge =
          typeof maybeJson?.toJSON === "function" ? maybeJson.toJSON() : (val as Record<string, unknown>);
        remoteEdges.push({ ...(rawEdge as unknown as Edge), id });
      });

      console.log(
        `[YJS SYNC EDGES] Received ${remoteEdges.length} edges from Yjs. Local state edges: ${edgesRef.current.length}`
      );

      const parsedEdges = remoteEdges.map(e => ({
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle,
        targetHandle: e.targetHandle,
        type: e.type || "relationship",
        data: e.data,
        animated: e.animated,
        markerEnd: e.markerEnd,
        markerStart: e.markerStart,
        style: e.style,
        label: e.label,
        labelStyle: e.labelStyle,
        labelBgStyle: e.labelBgStyle
      }));

      edgesRef.current = parsedEdges;
      edgesRoomRef.current = roomName;
      setEdges(parsedEdges);
    };

    ynodes.observe(syncNodesFromYjs);
    yedges.observe(syncEdgesFromYjs);

    yjsDocRoomRef.current = roomName;
    setYjsNodes(ynodes);
    setYjsEdges(yedges);
    activeYjsRef.nodes = ynodes;
    activeYjsRef.edges = yedges;

    const performSafeAutoSeeding = () => {
      seedInitialCanvas();
    };

    if (provider.synced) {
      performSafeAutoSeeding();
    } else {
      provider.on("sync", (isSynced: boolean) => {
        if (isSynced && isRoomCurrent()) {
          performSafeAutoSeeding();
        }
      });
    }

    return () => {
      disposed = true;
      ynodes.unobserve(syncNodesFromYjs);
      yedges.unobserve(syncEdgesFromYjs);
      if (activeYjsRef.nodes === ynodes) activeYjsRef.nodes = null;
      if (activeYjsRef.edges === yedges) activeYjsRef.edges = null;
      if (yjsDocRoomRef.current === roomName) yjsDocRoomRef.current = null;
      retryCollabRef.current = null;
      handleCollabManager.destroy();
      ydoc.destroy();
      if (providerRef.current === provider) providerRef.current = null;
      setOtherCursors([]);
    };
  }, [activeBoardId, activePageId, activeRoomRef, canWriteStudio, edgesRef, edgesRoomRef, nodesRef, nodesRoomRef, setEdges, setNodes, setViewport]);

  const onNodesChangeWithSync = useCallback(
    (changes: NodeChange[]) => {
      onNodesChange(changes);
      if (canWriteStudio && effectiveYjsNodes && nodesRoomRef.current === activeRoomRef.current) {
        if (nodesRef.current.length > 0) {
          nodesRef.current.forEach(n => {
            if (effectiveYjsNodes.get(n.id) === undefined) {
              effectiveYjsNodes.set(n.id, sanitizeNodeForYjs(n));
            }
          });
        }

        changes.forEach(c => {
          if (c.type === "position" && c.position) {
            const current = effectiveYjsNodes.get(c.id) as SanitizedNodeInput | undefined;
            if (current) {
              effectiveYjsNodes.set(
                c.id,
                sanitizeNodeForYjs({
                  ...current,
                  position: c.position
                })
              );
            }
          }
          if (c.type === "dimensions" && c.dimensions) {
            const current = effectiveYjsNodes.get(c.id) as SanitizedNodeInput | undefined;
            if (current) {
              effectiveYjsNodes.set(
                c.id,
                sanitizeNodeForYjs({
                  ...current,
                  style: {
                    ...(current.style || {}),
                    width: c.dimensions.width,
                    height: c.dimensions.height
                  }
                })
              );
            }
          }
          if (c.type === "remove") {
            effectiveYjsNodes.delete(c.id);
          }
        });
      }
    },
    [activeRoomRef, canWriteStudio, effectiveYjsNodes, nodesRef, nodesRoomRef, onNodesChange]
  );

  const onEdgesChangeWithSync = useCallback(
    (changes: EdgeChange[]) => {
      onEdgesChange(changes);
      if (canWriteStudio && effectiveYjsEdges && edgesRoomRef.current === activeRoomRef.current) {
        if (edgesRef.current.length > 0) {
          edgesRef.current.forEach(e => {
            if (effectiveYjsEdges.get(e.id) === undefined) {
              effectiveYjsEdges.set(e.id, sanitizeEdgeForYjs(e));
            }
          });
        }

        changes.forEach(c => {
          if (c.type === "remove") {
            effectiveYjsEdges.delete(c.id);
          }
        });
      }
    },
    [activeRoomRef, canWriteStudio, edgesRef, edgesRoomRef, effectiveYjsEdges, onEdgesChange]
  );

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!providerRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    providerRef.current.awareness.setLocalStateField("cursor", { x, y });
  };

  const handleMouseLeave = () => {
    if (providerRef.current) {
      providerRef.current.awareness.setLocalStateField("cursor", null);
    }
  };

  return {
    yjsNodes: effectiveYjsNodes,
    yjsEdges: effectiveYjsEdges,
    presenceUsers,
    otherCursors,
    collabStatus,
    collabError,
    handleRetryCollabConnection,
    providerRef,
    followingClientId,
    setFollowingClientId,
    onNodesChangeWithSync,
    onEdgesChangeWithSync,
    handleMouseMove,
    handleMouseLeave
  };
}
