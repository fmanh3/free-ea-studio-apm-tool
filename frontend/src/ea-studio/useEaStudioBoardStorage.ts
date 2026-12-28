import { useCallback, useEffect, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import type { Edge, Node } from "reactflow";
import type * as Y from "yjs";
import { getApiUrl, notifyIfUnauthorized } from "../apm-lens/apiClient";
import type { BoardItem, CheckpointRecord, FolderItem, ViewPage } from "./eaStudioTypes";
import { sanitizeEdgeForYjs, sanitizeNodeForYjs } from "./yjsBridge";

export interface UseEaStudioBoardStorageParams {
  nodes: Node[];
  edges: Edge[];
  setNodes: Dispatch<SetStateAction<Node[]>>;
  setEdges: Dispatch<SetStateAction<Edge[]>>;
  pages: ViewPage[];
  setPages: Dispatch<SetStateAction<ViewPage[]>>;
  activePageId: string;
  activeBoardId: string | null;
  activeBoardName: string;
  setActiveBoardName: Dispatch<SetStateAction<string>>;
  activateRoomCanvas: (
    nextBoardId: string | null,
    nextPageId: string,
    nextNodes: Node[],
    nextEdges: Edge[]
  ) => void;
  selectedFolderId: string | null;
  setSelectedFolderId: Dispatch<SetStateAction<string | null>>;
  setSelectedNodeId: Dispatch<SetStateAction<string | null>>;
  setSelectedEdgeId: Dispatch<SetStateAction<string | null>>;
  setViewport: (viewport: { x: number; y: number; zoom: number }, options?: { duration?: number }) => void;
  yjsNodes: Y.Map<unknown> | null;
  yjsEdges: Y.Map<unknown> | null;
}

export function useEaStudioBoardStorage({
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
  yjsNodes,
  yjsEdges
}: UseEaStudioBoardStorageParams) {
  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [boards, setBoards] = useState<BoardItem[]>([]);
  const [elementSearch, setElementSearch] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [checkpoints, setCheckpoints] = useState<CheckpointRecord[]>([
    { id: "cp-1", name: "Workshop 1: Kundresan Kartlagd", timestamp: "Torsdag 14:30", nodeCount: 3 }
  ]);

  const loadSeqRef = useRef(0);
  const hasExplicitBoardSelectionRef = useRef(false);

  const checkAuthError = useCallback((res: Response) => {
    return notifyIfUnauthorized(res);
  }, []);

  const handleLoadBoard = useCallback(
    async (
      boardId: string,
      options?: { isInitialAutoLoad?: boolean; targetPageId?: string }
    ) => {
      if (!options?.isInitialAutoLoad) {
        hasExplicitBoardSelectionRef.current = true;
      }
      const seq = ++loadSeqRef.current;

      try {
        const token = localStorage.getItem("labb_token");
        const res = await fetch(getApiUrl(`/api/boards/${boardId}`), {
          headers: { Authorization: `Bearer ${token}` }
        });

        if (checkAuthError(res)) return;
        if (seq !== loadSeqRef.current) return;
        if (options?.isInitialAutoLoad && hasExplicitBoardSelectionRef.current) return;

        if (res.ok) {
          const board = await res.json();
          if (seq !== loadSeqRef.current) return;
          if (options?.isInitialAutoLoad && hasExplicitBoardSelectionRef.current) return;

          const resolvedPages: ViewPage[] =
            board.pages && board.pages.length > 0
              ? board.pages
              : [{ id: "page-1", name: "Strategi & Förmågor", nodes: [], edges: [] }];
          const chosenPage =
            (options?.targetPageId && resolvedPages.find(p => p.id === options.targetPageId)) ||
            resolvedPages[0];

          setPages(resolvedPages);
          setActiveBoardName(board.name);
          setSelectedNodeId(null);
          setSelectedEdgeId(null);
          activateRoomCanvas(
            boardId,
            chosenPage.id,
            chosenPage.nodes || [],
            chosenPage.edges || []
          );

          setTimeout(() => setViewport({ x: 100, y: 100, zoom: 0.85 }), 100);
        }
      } catch (err) {
        console.error("Kunde inte läsa in vald board:", err);
      }
    },
    [
      activateRoomCanvas,
      checkAuthError,
      setActiveBoardName,
      setPages,
      setSelectedEdgeId,
      setSelectedNodeId,
      setViewport
    ]
  );

  const loadWorkspaceCatalog = useCallback(
    async (searchQuery: string = "", options?: { openDefaultBoard?: boolean }) => {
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

          if (options?.openDefaultBoard && !hasExplicitBoardSelectionRef.current) {
            const defaultBoard = list.find(b => b.id === "board-ea-workflows") || list[0];
            if (defaultBoard) {
              void handleLoadBoard(defaultBoard.id, { isInitialAutoLoad: true });
            }
          }
        }
      } catch (err) {
        console.error("Kunde inte läsa in katalog-data från API:", err);
      }
    },
    [checkAuthError, handleLoadBoard]
  );

  useEffect(() => {
    void loadWorkspaceCatalog("", { openDefaultBoard: true });
  }, [loadWorkspaceCatalog]);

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
        if (data.board?.pages && data.page) {
          setPages(data.board.pages);
          activateRoomCanvas(
            activeBoardId,
            data.page.id,
            data.page.nodes || [],
            data.page.edges || []
          );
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
    const defaultPages: ViewPage[] = [{ id: "page-1", name: "Strategi & Förmågor", nodes: [], edges: [] }];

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
        hasExplicitBoardSelectionRef.current = true;
        loadSeqRef.current += 1;
        setSaveError(null);
        setPages(defaultPages);
        setActiveBoardName(name);
        setSelectedNodeId(null);
        setSelectedEdgeId(null);
        activateRoomCanvas(newId, "page-1", [], []);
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
        hasExplicitBoardSelectionRef.current = true;
        loadSeqRef.current += 1;
        setActiveBoardName("Ingen board aktiv");
        setPages([{ id: "page-1", name: "Tom", nodes: [], edges: [] }]);
        activateRoomCanvas(null, "page-1", [], []);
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

    setFolders(prev => prev.map(f => (f.id === selectedFolderId ? { ...f, name } : f)));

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

    setFolders(prev => prev.map(f => (f.id === selectedFolderId ? { ...f, parentId } : f)));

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
    elementSearch,
    setElementSearch,
    saveError,
    setSaveError,
    checkpoints,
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
    handleSaveCheckpoint,
    handleRestoreCheckpoint
  };
}
