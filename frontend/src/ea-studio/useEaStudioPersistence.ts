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
import {
  DEFAULT_APM_CATALOG,
  INITIAL_DEFAULT_PAGES,
  type ApmCatalogItem,
  type BoardItem,
  type CheckpointRecord,
  type FolderItem,
  type PresenceUser,
  type RemoteCursor,
  type ViewPage
} from "./eaStudioTypes";
import { activeYjsRef, sanitizeEdgeForYjs, sanitizeNodeForYjs, type SanitizedNodeInput } from "./yjsBridge";

interface AwarenessStateEntry {
  user?: { name: string; color?: string };
  viewport?: { x: number; y: number; zoom: number };
  cursor?: { x: number; y: number };
}

interface RawApmGraphNode {
  id: string;
  name: string;
  type?: string;
  tempo?: number;
  criticality?: string;
  description?: string;
  desc?: string;
}

export interface UseEaStudioPersistenceParams {
  nodes: Node[];
  edges: Edge[];
  setNodes: Dispatch<SetStateAction<Node[]>>;
  setEdges: Dispatch<SetStateAction<Edge[]>>;
  onNodesChange: (changes: NodeChange[]) => void;
  onEdgesChange: (changes: EdgeChange[]) => void;
  nodesRef: MutableRefObject<Node[]>;
  edgesRef: MutableRefObject<Edge[]>;
  setViewport: (viewport: { x: number; y: number; zoom: number }, options?: { duration?: number }) => void;
  selectedFolderId: string | null;
  setSelectedFolderId: Dispatch<SetStateAction<string | null>>;
  setSelectedNodeId: Dispatch<SetStateAction<string | null>>;
  setSelectedEdgeId: Dispatch<SetStateAction<string | null>>;
}

const getWsUrl = () => {
  const isDev = window.location.hostname === "localhost" && window.location.port !== "8080";
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const host = isDev ? "localhost:8080" : window.location.host;
  return `${protocol}//${host}/ws/`;
};

export function useEaStudioPersistence({
  nodes,
  edges,
  setNodes,
  setEdges,
  onNodesChange,
  onEdgesChange,
  nodesRef,
  edgesRef,
  setViewport,
  selectedFolderId,
  setSelectedFolderId,
  setSelectedNodeId,
  setSelectedEdgeId
}: UseEaStudioPersistenceParams) {
  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [boards, setBoards] = useState<BoardItem[]>([]);
  const [activeBoardId, setActiveBoardId] = useState<string | null>("board-ea-workflows");
  const [activeBoardName, setActiveBoardName] = useState<string>("EA Studio & APM Lens - Arbetsflöden och Metamodell");

  const [apmCatalog, setApmCatalog] = useState<ApmCatalogItem[]>(DEFAULT_APM_CATALOG);
  const [isApmLoading, setIsApmLoading] = useState(false);

  const [pages, setPages] = useState<ViewPage[]>(INITIAL_DEFAULT_PAGES);
  const [activePageId, setActivePageId] = useState<string>("page-1");
  const [elementSearch, setElementSearch] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);

  const [checkpoints, setCheckpoints] = useState<CheckpointRecord[]>([
    { id: "cp-1", name: "Workshop 1: Kundresan Kartlagd", timestamp: "Torsdag 14:30", nodeCount: 3 }
  ]);

  // --- YJS MULTIPLAYER SYNC STATE ---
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

  const checkAuthError = useCallback((res: Response) => {
    return notifyIfUnauthorized(res);
  }, []);

  const loadApmCatalog = useCallback(async () => {
    setIsApmLoading(true);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const res = await fetch(getApiUrl("/api/graph/nodes"), {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data) && data.length > 0) {
          const formatted: ApmCatalogItem[] = (data as RawApmGraphNode[]).map((n) => ({
            id: n.id,
            name: n.name,
            type: n.type || "Applikation",
            tempo: n.tempo || 12,
            criticality: n.criticality || "Medium",
            desc: n.description || n.desc || ""
          }));
          setApmCatalog(formatted);
        }
      }
    } catch (err) {
      console.warn("Kunde inte hämta live APM-katalog från /api/graph/nodes:", err);
    } finally {
      setIsApmLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadApmCatalog();
  }, [loadApmCatalog]);

  const handleLoadBoard = useCallback(async (boardId: string) => {
    try {
      const token = localStorage.getItem("labb_token");
      const res = await fetch(getApiUrl(`/api/boards/${boardId}`), {
        headers: { Authorization: `Bearer ${token}` }
      });

      if (checkAuthError(res)) return;
      if (res.ok) {
        const board = await res.json();

        if (board.pages && board.pages.length > 0) {
          setPages(board.pages);
          const firstPage = board.pages[0];
          setNodes(firstPage.nodes || []);
          setEdges(firstPage.edges || []);
          setActivePageId(firstPage.id);
        } else {
          setPages([{ id: "page-1", name: "Strategi & Förmågor", nodes: [], edges: [] }]);
          setNodes([]);
          setEdges([]);
          setActivePageId("page-1");
        }

        setActiveBoardId(boardId);
        setActiveBoardName(board.name);
        setSelectedNodeId(null);
        setSelectedEdgeId(null);

        setTimeout(() => setViewport({ x: 100, y: 100, zoom: 0.85 }), 100);
      }
    } catch (err) {
      console.error("Kunde inte läsa in vald board:", err);
    }
  }, [checkAuthError, setEdges, setNodes, setSelectedEdgeId, setSelectedNodeId, setViewport]);

  const loadWorkspaceCatalog = useCallback(async (searchQuery: string = "") => {
    try {
      const token = localStorage.getItem("labb_token");
      const headers = { Authorization: `Bearer ${token}` };

      const resFolders = await fetch(getApiUrl("/api/folders"), { headers });
      if (checkAuthError(resFolders)) return;
      if (resFolders.ok) {
        const list = await resFolders.json();
        setFolders(list);
      }

      const queryParam = searchQuery ? `?searchElement=${encodeURIComponent(searchQuery)}` : "";
      const resBoards = await fetch(getApiUrl(`/api/boards${queryParam}`), { headers });
      if (checkAuthError(resBoards)) return;
      if (resBoards.ok) {
        const list: BoardItem[] = await resBoards.json();
        setBoards(list);

        const defaultBoard = list.find((b) => b.id === "board-ea-workflows") || list[0];
        if (defaultBoard) {
          void handleLoadBoard(defaultBoard.id);
        }
      }
    } catch (err) {
      console.error("Kunde inte läsa in katalog-data från API:", err);
    }
  }, [checkAuthError, handleLoadBoard]);

  useEffect(() => {
    void loadWorkspaceCatalog();
  }, [loadWorkspaceCatalog]);

  // YJS Websocket Room Connection & State Synchronization (Fas 3 multiplayer)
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
    const colorStyle = user.email && user.email !== "guest@example.org" && user.email !== "dev@example.org"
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
        const rawNode = typeof maybeJson?.toJSON === "function"
          ? maybeJson.toJSON()
          : (val as Record<string, unknown>);
        remoteNodes.push({ ...(rawNode as unknown as Node), id });
      });

      console.log(`[YJS SYNC NODES] Received ${remoteNodes.length} nodes from Yjs. Local state nodes: ${nodesRef.current.length}`);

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
        const rawEdge = typeof maybeJson?.toJSON === "function"
          ? maybeJson.toJSON()
          : (val as Record<string, unknown>);
        remoteEdges.push({ ...(rawEdge as unknown as Edge), id });
      });

      console.log(`[YJS SYNC EDGES] Received ${remoteEdges.length} edges from Yjs. Local state edges: ${edgesRef.current.length}`);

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

  const onNodesChangeWithSync = useCallback((changes: NodeChange[]) => {
    onNodesChange(changes);
    if (yjsNodes) {
      if (nodesRef.current.length > 0) {
        nodesRef.current.forEach(n => {
          if (yjsNodes.get(n.id) === undefined) {
            yjsNodes.set(n.id, sanitizeNodeForYjs(n));
          }
        });
      }

      changes.forEach((c) => {
        if (c.type === "position" && c.position) {
          const current = yjsNodes.get(c.id) as SanitizedNodeInput | undefined;
          if (current) {
            yjsNodes.set(c.id, sanitizeNodeForYjs({
              ...current,
              position: c.position
            }));
          }
        }
        if (c.type === "dimensions" && c.dimensions) {
          const current = yjsNodes.get(c.id) as SanitizedNodeInput | undefined;
          if (current) {
            yjsNodes.set(c.id, sanitizeNodeForYjs({
              ...current,
              style: {
                ...(current.style || {}),
                width: c.dimensions.width,
                height: c.dimensions.height
              }
            }));
          }
        }
        if (c.type === "remove") {
          yjsNodes.delete(c.id);
        }
      });
    }
  }, [nodesRef, onNodesChange, yjsNodes]);

  const onEdgesChangeWithSync = useCallback((changes: EdgeChange[]) => {
    onEdgesChange(changes);
    if (yjsEdges) {
      if (edgesRef.current.length > 0) {
        edgesRef.current.forEach(e => {
          if (yjsEdges.get(e.id) === undefined) {
            yjsEdges.set(e.id, sanitizeEdgeForYjs(e));
          }
        });
      }

      changes.forEach((c) => {
        if (c.type === "remove") {
          yjsEdges.delete(c.id);
        }
      });
    }
  }, [edgesRef, onEdgesChange, yjsEdges]);

  const handleTriggerSemanticSearch = () => {
    void loadWorkspaceCatalog(elementSearch);
  };

  const handleSaveBoard = async () => {
    if (!activeBoardId) return;

    const syncedPages = pages.map(p => {
      if (p.id === activePageId) {
        return { ...p, nodes, edges };
      }
      return p;
    });

    try {
      const token = localStorage.getItem("labb_token");
      const res = await fetch(getApiUrl("/api/boards"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          id: activeBoardId,
          name: activeBoardName,
          folderId: boards.find(b => b.id === activeBoardId)?.folderId || null,
          pages: syncedPages
        })
      });

      if (checkAuthError(res)) return;
      if (res.ok) {
        setSaveError(null);
        alert(`Sparat! Din whiteboard "${activeBoardName}" är nu sparad i PostgreSQL.`);
        void loadWorkspaceCatalog(elementSearch);
      } else {
        const errBody = await res.json().catch(() => ({ error: res.statusText }));
        setSaveError(
          `Kunde inte spara "${activeBoardName}" (${res.status}): ${errBody?.error || "Databasfel vid sparning."}`
        );
      }
    } catch (err) {
      console.error("Kunde inte spara board:", err);
      setSaveError(`Nätverks- eller serverfel vid sparning av "${activeBoardName}". Ändringar har ej sparats i databasen.`);
    }
  };

  const handleCreateNextStatePage = async () => {
    if (!activeBoardId || !activePageId) return;
    try {
      const token = localStorage.getItem("labb_token") || "";
      const currPage = pages.find(p => p.id === activePageId);
      const pruneRetired = currPage?.architectureState === "transition";
      const syncedPages = pages.map(p => (p.id === activePageId ? { ...p, nodes, edges } : p));
      const saveRes = await fetch(getApiUrl("/api/boards"), {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          id: activeBoardId,
          name: activeBoardName,
          folderId: boards.find(b => b.id === activeBoardId)?.folderId || null,
          pages: syncedPages
        })
      });
      if (!saveRes.ok) {
        const errBody = await saveRes.json().catch(() => ({ error: saveRes.statusText }));
        setSaveError(`Kunde inte spara fliken innan nästa tillstånd skapades (${saveRes.status}): ${errBody?.error || "Databasfel."}`);
        return;
      }

      const res = await fetch(
        getApiUrl(`/api/boards/${encodeURIComponent(activeBoardId)}/pages/${encodeURIComponent(activePageId)}/next-state`),
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ pruneRetired })
        }
      );
      if (res.ok) {
        const data = await res.json();
        if (data.board?.pages) {
          setPages(data.board.pages);
          setNodes(data.page.nodes || []);
          setEdges(data.page.edges || []);
          setActivePageId(data.page.id);
        }
      }
    } catch (err) {
      console.error("Kunde inte skapa nästa läge:", err);
    }
  };

  const handleCreateNewBoard = async (folderId: string | null) => {
    const name = prompt("Vad ska din nya rittavla (board) heta?", "Ny Rittavla");
    if (!name) return;

    const newId = `board-${Date.now()}`;
    const defaultPages: ViewPage[] = [
      { id: "page-1", name: "Strategi & Förmågor", nodes: [], edges: [] }
    ];

    try {
      const token = localStorage.getItem("labb_token");
      const res = await fetch(getApiUrl("/api/boards"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          id: newId,
          name,
          folderId,
          pages: defaultPages
        })
      });

      if (checkAuthError(res)) return;
      if (res.ok) {
        setSaveError(null);
        setPages(defaultPages);
        setNodes([]);
        setEdges([]);
        setActivePageId("page-1");
        setActiveBoardId(newId);
        setActiveBoardName(name);
        setSelectedNodeId(null);
        setSelectedEdgeId(null);
        void loadWorkspaceCatalog(elementSearch);
      } else {
        const errBody = await res.json().catch(() => ({ error: res.statusText }));
        setSaveError(`Kunde inte skapa rittavla "${name}" (${res.status}): ${errBody?.error || "Databasfel."}`);
      }
    } catch (err) {
      console.error("Kunde inte skapa board:", err);
      setSaveError(`Nätverksfel vid skapande av rittavla "${name}".`);
    }
  };

  const handleCreateNewFolder = async () => {
    const name = prompt("Vad ska den nya domänmappen heta?", "Ny Domän");
    if (!name) return;

    try {
      const token = localStorage.getItem("labb_token");
      const res = await fetch(getApiUrl("/api/folders"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ name })
      });

      if (checkAuthError(res)) return;
      if (res.ok) {
        void loadWorkspaceCatalog(elementSearch);
      }
    } catch (err) {
      console.error("Kunde inte skapa mapp:", err);
    }
  };

  const handleCreateSubFolder = async (parentFolderId: string, parentFolderName: string) => {
    const newSubName = prompt(`Skapa undermapp inuti "${parentFolderName}":`);
    if (!newSubName) return;
    try {
      const token = localStorage.getItem("labb_token");
      const res = await fetch(getApiUrl("/api/folders"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ name: newSubName, parentId: parentFolderId })
      });
      if (checkAuthError(res)) return;
      if (res.ok) void loadWorkspaceCatalog(elementSearch);
    } catch (err) {
      console.error(err);
    }
  };

  const handleDeleteActiveBoard = async () => {
    if (!activeBoardId) return;
    if (!confirm(`Är du säker på att du vill ta bort whiteboarden "${activeBoardName}" permanent?`)) return;

    try {
      const token = localStorage.getItem("labb_token");
      const res = await fetch(getApiUrl(`/api/boards/${activeBoardId}`), {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` }
      });

      if (checkAuthError(res)) return;
      if (res.ok) {
        setActiveBoardId(null);
        setActiveBoardName("Ingen board aktiv");
        setPages([{ id: "page-1", name: "Tom", nodes: [], edges: [] }]);
        setNodes([]);
        setEdges([]);
        void loadWorkspaceCatalog(elementSearch);
      }
    } catch (err) {
      console.error("Kunde inte radera board:", err);
    }
  };

  const handleUpdateActiveFolderName = async (name: string) => {
    if (!selectedFolderId) return;
    const folder = folders.find(f => f.id === selectedFolderId);
    if (!folder) return;

    setFolders(prev => prev.map(f => f.id === selectedFolderId ? { ...f, name } : f));

    try {
      const token = localStorage.getItem("labb_token");
      await fetch(getApiUrl("/api/folders"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ id: selectedFolderId, name, parentId: folder.parentId })
      });
    } catch (err) {
      console.error(err);
    }
  };

  const handleUpdateActiveFolderParent = async (parentId: string | null) => {
    if (!selectedFolderId) return;
    const folder = folders.find(f => f.id === selectedFolderId);
    if (!folder) return;

    setFolders(prev => prev.map(f => f.id === selectedFolderId ? { ...f, parentId } : f));

    try {
      const token = localStorage.getItem("labb_token");
      const res = await fetch(getApiUrl("/api/folders"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ id: selectedFolderId, name: folder.name, parentId: parentId || null })
      });
      if (checkAuthError(res)) return;
      void loadWorkspaceCatalog(elementSearch);
    } catch (err) {
      console.error(err);
    }
  };

  const handleDeleteActiveFolder = async () => {
    if (!selectedFolderId) return;
    const folder = folders.find(f => f.id === selectedFolderId);
    if (!folder) return;
    if (!confirm(`Är du säker på att du vill ta bort domänmappen "${folder.name}" permanent? Rittavlor inuti mappen flyttas ut till rot-nivån.`)) return;

    try {
      const token = localStorage.getItem("labb_token");
      const res = await fetch(getApiUrl(`/api/folders/${selectedFolderId}`), {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` }
      });
      if (checkAuthError(res)) return;
      if (res.ok) {
        setSelectedFolderId(null);
        void loadWorkspaceCatalog(elementSearch);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleDragStart = (e: React.DragEvent, type: "board" | "folder", id: string) => {
    e.dataTransfer.setData("text/plain", JSON.stringify({ type, id }));
  };

  const handleDropOnFolder = async (e: React.DragEvent, targetFolderId: string) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      const data = JSON.parse(e.dataTransfer.getData("text/plain")) as { type: string; id: string };
      const token = localStorage.getItem("labb_token");
      const headers = {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`
      };

      if (data.type === "board") {
        const boardToUpdate = boards.find(b => b.id === data.id);
        if (!boardToUpdate) return;

        const res = await fetch(getApiUrl("/api/boards"), {
          method: "POST",
          headers,
          body: JSON.stringify({
            id: boardToUpdate.id,
            name: boardToUpdate.name,
            folderId: targetFolderId,
            pages: []
          })
        });

        if (checkAuthError(res)) return;
        if (res.ok) void loadWorkspaceCatalog(elementSearch);
      } else if (data.type === "folder") {
        if (data.id === targetFolderId) {
          alert("Du kan inte släppa en mapp inuti sig själv.");
          return;
        }
        const folderToUpdate = folders.find(f => f.id === data.id);
        if (!folderToUpdate) return;

        const res = await fetch(getApiUrl("/api/folders"), {
          method: "POST",
          headers,
          body: JSON.stringify({
            id: folderToUpdate.id,
            name: folderToUpdate.name,
            parentId: targetFolderId
          })
        });

        if (checkAuthError(res)) return;
        if (res.ok) void loadWorkspaceCatalog(elementSearch);
      }
    } catch (err) {
      console.error("Fel vid drag-and-drop:", err);
    }
  };

  const handleDropOnRoot = async (e: React.DragEvent) => {
    e.preventDefault();
    try {
      const data = JSON.parse(e.dataTransfer.getData("text/plain")) as { type: string; id: string };
      const token = localStorage.getItem("labb_token");
      const headers = {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`
      };

      if (data.type === "board") {
        const boardToUpdate = boards.find(b => b.id === data.id);
        if (!boardToUpdate) return;

        const res = await fetch(getApiUrl("/api/boards"), {
          method: "POST",
          headers,
          body: JSON.stringify({
            id: boardToUpdate.id,
            name: boardToUpdate.name,
            folderId: null,
            pages: []
          })
        });

        if (checkAuthError(res)) return;
        if (res.ok) void loadWorkspaceCatalog(elementSearch);
      } else if (data.type === "folder") {
        const folderToUpdate = folders.find(f => f.id === data.id);
        if (!folderToUpdate) return;

        const res = await fetch(getApiUrl("/api/folders"), {
          method: "POST",
          headers,
          body: JSON.stringify({
            id: folderToUpdate.id,
            name: folderToUpdate.name,
            parentId: null
          })
        });

        if (checkAuthError(res)) return;
        if (res.ok) void loadWorkspaceCatalog(elementSearch);
      }
    } catch (err) {
      console.error("Fel vid flytt till rot-nivå:", err);
    }
  };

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

  const handleSaveCheckpoint = () => {
    const newCp: CheckpointRecord = {
      id: `cp-${Date.now()}`,
      name: `Milstolpe: Checkpoint ${checkpoints.length + 1}`,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      nodeCount: nodes.length,
      edgeCount: edges.length,
      nodes: JSON.parse(JSON.stringify(nodes)),
      edges: JSON.parse(JSON.stringify(edges))
    };
    setCheckpoints(prev => [...prev, newCp]);
  };

  const handleRestoreCheckpoint = (cp: CheckpointRecord) => {
    if (!cp.nodes || !cp.edges) return;
    if (confirm(`Vill du återställa vyn till milstolpen "${cp.name}"?`)) {
      setNodes(cp.nodes);
      setEdges(cp.edges);
      if (yjsNodes && yjsEdges) {
        yjsNodes.clear();
        yjsEdges.clear();
        cp.nodes.forEach(n => yjsNodes.set(n.id, sanitizeNodeForYjs(n)));
        cp.edges.forEach(e => yjsEdges.set(e.id, sanitizeEdgeForYjs(e)));
      }
    }
  };

  return {
    folders,
    boards,
    activeBoardId,
    activeBoardName,
    apmCatalog,
    isApmLoading,
    loadApmCatalog,
    pages,
    setPages,
    activePageId,
    setActivePageId,
    elementSearch,
    setElementSearch,
    saveError,
    setSaveError,
    checkpoints,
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
    loadWorkspaceCatalog,
    handleLoadBoard,
    handleTriggerSemanticSearch,
    handleSaveBoard,
    handleCreateNextStatePage,
    handleCreateNewBoard,
    handleCreateNewFolder,
    handleCreateSubFolder,
    handleDeleteActiveBoard,
    handleUpdateActiveFolderName,
    handleUpdateActiveFolderParent,
    handleDeleteActiveFolder,
    handleDragStart,
    handleDropOnFolder,
    handleDropOnRoot,
    handleMouseMove,
    handleMouseLeave,
    handleSaveCheckpoint,
    handleRestoreCheckpoint
  };
}
