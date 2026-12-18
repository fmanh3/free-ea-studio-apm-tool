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
  setViewport: (viewport: { x: number; y: number; zoom: number }, options?: { duration?: number }) => void;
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
  setViewport
}: UseEaStudioYjsCollabParams) {
  const [yjsNodes, setYjsNodes] = useState<Y.Map<unknown> | null>(null);
  const [yjsEdges, setYjsEdges] = useState<Y.Map<unknown> | null>(null);
  const [presenceUsers, setPresenceUsers] = useState<PresenceUser[]>([]);
  const [otherCursors, setOtherCursors] = useState<RemoteCursor[]>([]);
  const [collabStatus, setCollabStatus] = useState<WsCollabStatus>("connecting");
  const [collabError, setCollabError] = useState<string | null>(null);
  const providerRef = useRef<WebsocketProvider | null>(null);
  const retryCollabRef = useRef<(() => void) | null>(null);

  const handleRetryCollabConnection = useCallback(() => {
    retryCollabRef.current?.();
  }, []);

  const [followingClientId, setFollowingClientId] = useState<number | null>(null);
  const followingClientRef = useRef<number | null>(null);
  useEffect(() => {
    followingClientRef.current = followingClientId;
  }, [followingClientId]);

  useEffect(() => {
    if (!activeBoardId || !activePageId) return;

    const ydoc = new Y.Doc();
    const wsBaseUrl = normalizeWsBaseUrl(getWsUrl());
    const roomName = buildYjsRoomName(activeBoardId, activePageId);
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
        setCollabStatus(nextStatus);
        setCollabError(nextError);
      },
      onUnauthorized: () => {
        notifyIfUnauthorized(new Response(null, { status: 401 }));
      }
    });
    retryCollabRef.current = handleCollabManager.retryNow;

    const ynodes = ydoc.getMap<unknown>("nodes");
    const yedges = ydoc.getMap<unknown>("edges");

    const initialNodes = nodesRef.current;
    const initialEdges = edgesRef.current;

    if (initialNodes.length > 0) {
      initialNodes.forEach(n => {
        if (ynodes.get(n.id) === undefined) {
          ynodes.set(n.id, sanitizeNodeForYjs(n));
        }
      });
    }
    if (initialEdges.length > 0) {
      initialEdges.forEach(e => {
        if (yedges.get(e.id) === undefined) {
          yedges.set(e.id, sanitizeEdgeForYjs(e));
        }
      });
    }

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
      if (event.transaction.local) return;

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

      setNodes(parsedNodes);
    };

    const syncEdgesFromYjs = (event: Y.YMapEvent<unknown>) => {
      if (event.transaction.local) return;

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

      setEdges(parsedEdges);
    };

    ynodes.observe(syncNodesFromYjs);
    yedges.observe(syncEdgesFromYjs);

    setYjsNodes(ynodes);
    setYjsEdges(yedges);
    activeYjsRef.nodes = ynodes;
    activeYjsRef.edges = yedges;

    const performSafeAutoSeeding = () => {
      const currentNodes = nodesRef.current;
      const currentEdges = edgesRef.current;

      if (currentNodes.length > 0) {
        currentNodes.forEach(n => {
          if (ynodes.get(n.id) === undefined) {
            ynodes.set(n.id, sanitizeNodeForYjs(n));
          }
        });
      }
      if (currentEdges.length > 0) {
        currentEdges.forEach(e => {
          if (yedges.get(e.id) === undefined) {
            yedges.set(e.id, sanitizeEdgeForYjs(e));
          }
        });
      }
    };

    if (provider.synced) {
      performSafeAutoSeeding();
    } else {
      provider.on("sync", (isSynced: boolean) => {
        if (isSynced) {
          performSafeAutoSeeding();
        }
      });
    }

    return () => {
      activeYjsRef.nodes = null;
      activeYjsRef.edges = null;
      retryCollabRef.current = null;
      handleCollabManager.destroy();
      ydoc.destroy();
      providerRef.current = null;
      setOtherCursors([]);
    };
  }, [activeBoardId, activePageId, edgesRef, nodesRef, setEdges, setNodes, setViewport]);

  const onNodesChangeWithSync = useCallback(
    (changes: NodeChange[]) => {
      onNodesChange(changes);
      if (yjsNodes) {
        if (nodesRef.current.length > 0) {
          nodesRef.current.forEach(n => {
            if (yjsNodes.get(n.id) === undefined) {
              yjsNodes.set(n.id, sanitizeNodeForYjs(n));
            }
          });
        }

        changes.forEach(c => {
          if (c.type === "position" && c.position) {
            const current = yjsNodes.get(c.id) as SanitizedNodeInput | undefined;
            if (current) {
              yjsNodes.set(
                c.id,
                sanitizeNodeForYjs({
                  ...current,
                  position: c.position
                })
              );
            }
          }
          if (c.type === "dimensions" && c.dimensions) {
            const current = yjsNodes.get(c.id) as SanitizedNodeInput | undefined;
            if (current) {
              yjsNodes.set(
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
            yjsNodes.delete(c.id);
          }
        });
      }
    },
    [nodesRef, onNodesChange, yjsNodes]
  );

  const onEdgesChangeWithSync = useCallback(
    (changes: EdgeChange[]) => {
      onEdgesChange(changes);
      if (yjsEdges) {
        if (edgesRef.current.length > 0) {
          edgesRef.current.forEach(e => {
            if (yjsEdges.get(e.id) === undefined) {
              yjsEdges.set(e.id, sanitizeEdgeForYjs(e));
            }
          });
        }

        changes.forEach(c => {
          if (c.type === "remove") {
            yjsEdges.delete(c.id);
          }
        });
      }
    },
    [edgesRef, onEdgesChange, yjsEdges]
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
    yjsNodes,
    yjsEdges,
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
