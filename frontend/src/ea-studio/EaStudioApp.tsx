import { useCallback, useEffect, useRef, useState } from "react";
import ReactFlow, {
  Background,
  Controls,
  MiniMap,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow
} from "reactflow";
import type { Edge, Node } from "reactflow";
import "reactflow/dist/style.css";
import { getApiUrl } from "../apm-lens/apiClient";
import { ApmChildrenModal } from "./ApmChildrenModal";
import { ApmCompareModal } from "./ApmCompareModal";
import {
  EaStudioBatchPublishAndGuideModals,
  EaStudioCanvasBanners,
  EaStudioCanvasOverlays
} from "./EaStudioCanvasOverlays";
import { EaStudioExplorerSidebar } from "./EaStudioExplorerSidebar";
import { EaStudioInspectorSidebar } from "./EaStudioInspectorSidebar";
import { EaStudioRibbonAndTabs } from "./EaStudioRibbonAndTabs";
import {
  INITIAL_DEFAULT_PAGES,
  type NodeContextMenuState,
  type OverlayMode,
  type ToolbarTab
} from "./eaStudioTypes";
import { EDGE_TYPES, NODE_TYPES } from "./nodes/eaStudioNodeTypes";
import { HelperLinesOverlay } from "./nodes/eaStudioNodePrimitives";
import { CanvasRoutingContext } from "./orthogonalRouter";
import { PageCompareModal } from "./PageCompareModal";
import { ProposeImpactsModal } from "./ProposeImpactsModal";
import { TraceabilityMatrixModal } from "./TraceabilityMatrixModal";
import { useEaStudioCanvasActions } from "./useEaStudioCanvasActions";
import { useEaStudioPersistence } from "./useEaStudioPersistence";
import { WorkspaceToolsModal } from "./WorkspaceToolsModal";

function EaStudioAppContent() {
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

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [nodeContextMenu, setNodeContextMenu] = useState<NodeContextMenuState | null>(null);
  const [historyNodeId, setHistoryNodeId] = useState<string | null>(null);

  const [showGuideModal, setShowGuideModal] = useState(false);
  const [showMatrixModal, setShowMatrixModal] = useState(false);
  const [showCompareModal, setShowCompareModal] = useState(false);
  const [showChildrenModal, setShowChildrenModal] = useState(false);
  const [showPageCompareModal, setShowPageCompareModal] = useState(false);
  const [showProposeImpactsModal, setShowProposeImpactsModal] = useState(false);
  const [workspaceModalTab, setWorkspaceModalTab] = useState<"catalog" | "versions" | null>(null);

  const [activeOverlay, setActiveOverlay] = useState<OverlayMode>("standard");
  const [newNodeLabel, setNewNodeLabel] = useState("");
  const [newNodeType, setNewNodeType] = useState<string>("processNode");
  const [newNodeDesc, setNewNodeDesc] = useState("");
  const [activePaletteGroup, setActivePaletteGroup] = useState<string>("business");
  const [showPalette, setShowPalette] = useState<boolean>(false);
  const [showShortcuts, setShowShortcuts] = useState<boolean>(false);
  const [toolbarTab, setToolbarTab] = useState<ToolbarTab>("start");

  const [leftSidebarTab, setLeftSidebarTab] = useState<"boards" | "apm">("boards");
  const [sidebarSearch, setSidebarSearch] = useState("");

  const [isLeftSidebarOpen, setIsLeftSidebarOpen] = useState<boolean>(() => {
    const saved = localStorage.getItem("ea_left_sidebar_open");
    return saved !== null ? saved === "true" : true;
  });
  const [isInspectorOpen, setIsInspectorOpen] = useState<boolean>(() => {
    const saved = localStorage.getItem("ea_inspector_open");
    return saved !== null ? saved === "true" : true;
  });

  const toggleLeftSidebar = useCallback(() => {
    setIsLeftSidebarOpen(prev => {
      const next = !prev;
      localStorage.setItem("ea_left_sidebar_open", String(next));
      return next;
    });
  }, []);

  const toggleInspector = useCallback(() => {
    setIsInspectorOpen(prev => {
      const next = !prev;
      localStorage.setItem("ea_inspector_open", String(next));
      return next;
    });
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
        return;
      }
      if (e.key.toLowerCase() === "b" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        toggleLeftSidebar();
      } else if (e.key.toLowerCase() === "i" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        toggleInspector();
      } else if (e.key.toLowerCase() === "p" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setShowPalette(prev => !prev);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [toggleLeftSidebar, toggleInspector]);

  const { setViewport } = useReactFlow();
  const rf = useReactFlow();

  useEffect(() => {
    (window as unknown as { __ea_rf?: unknown }).__ea_rf = rf;
    return () => {
      delete (window as unknown as { __ea_rf?: unknown }).__ea_rf;
    };
  }, [rf]);

  const persistence = useEaStudioPersistence({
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
  });

  const actions = useEaStudioCanvasActions({
    nodes,
    edges,
    setNodes,
    setEdges,
    nodesRef,
    edgesRef,
    pages: persistence.pages,
    setPages: persistence.setPages,
    activePageId: persistence.activePageId,
    setActivePageId: persistence.setActivePageId,
    activeBoardName: persistence.activeBoardName,
    yjsNodes: persistence.yjsNodes,
    yjsEdges: persistence.yjsEdges,
    apmCatalog: persistence.apmCatalog,
    loadApmCatalog: persistence.loadApmCatalog,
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
  });

  const selectedNode = nodes.find(n => n.id === selectedNodeId);
  const activePage = persistence.pages.find(p => p.id === persistence.activePageId);
  const isReviewedLocked = activePage?.reviewStatus === "reviewed";

  return (
    <div className="flex h-full w-full bg-slate-950 text-slate-100 font-sans overflow-hidden">
      <EaStudioExplorerSidebar
        isLeftSidebarOpen={isLeftSidebarOpen}
        toggleLeftSidebar={toggleLeftSidebar}
        leftSidebarTab={leftSidebarTab}
        setLeftSidebarTab={setLeftSidebarTab}
        sidebarSearch={sidebarSearch}
        setSidebarSearch={setSidebarSearch}
        elementSearch={persistence.elementSearch}
        setElementSearch={persistence.setElementSearch}
        handleTriggerSemanticSearch={persistence.handleTriggerSemanticSearch}
        loadWorkspaceCatalog={persistence.loadWorkspaceCatalog}
        handleCreateNewFolder={persistence.handleCreateNewFolder}
        handleCreateNewBoard={persistence.handleCreateNewBoard}
        handleCreateSubFolder={persistence.handleCreateSubFolder}
        folders={persistence.folders}
        boards={persistence.boards}
        activeBoardId={persistence.activeBoardId}
        selectedFolderId={selectedFolderId}
        setSelectedFolderId={setSelectedFolderId}
        setSelectedNodeId={setSelectedNodeId}
        setSelectedEdgeId={setSelectedEdgeId}
        handleDragStart={persistence.handleDragStart}
        handleDropOnFolder={persistence.handleDropOnFolder}
        handleDropOnRoot={persistence.handleDropOnRoot}
        handleLoadBoard={persistence.handleLoadBoard}
        isApmLoading={persistence.isApmLoading}
        apmCatalog={persistence.apmCatalog}
        handleAddApmReference={actions.handleAddApmReference}
        checkpoints={persistence.checkpoints}
        handleSaveCheckpoint={persistence.handleSaveCheckpoint}
        handleRestoreCheckpoint={persistence.handleRestoreCheckpoint}
        presenceUsers={persistence.presenceUsers}
        collabStatus={persistence.collabStatus}
        onRetryCollab={persistence.handleRetryCollabConnection}
        followingClientId={persistence.followingClientId}
        setFollowingClientId={persistence.setFollowingClientId}
      />

      <main
        className="flex-1 flex flex-col relative bg-slate-950"
        onMouseMove={persistence.handleMouseMove}
        onMouseLeave={persistence.handleMouseLeave}
      >
        <EaStudioRibbonAndTabs
          isLeftSidebarOpen={isLeftSidebarOpen}
          toggleLeftSidebar={toggleLeftSidebar}
          isInspectorOpen={isInspectorOpen}
          toggleInspector={toggleInspector}
          selectedNodeId={selectedNodeId}
          selectedEdgeId={selectedEdgeId}
          pages={persistence.pages}
          activePageId={persistence.activePageId}
          activeBoardName={persistence.activeBoardName}
          collabStatus={persistence.collabStatus}
          onRetryCollab={persistence.handleRetryCollabConnection}
          nodesCount={nodes.length}
          editingPageId={actions.editingPageId}
          setEditingPageId={actions.setEditingPageId}
          editingPageName={actions.editingPageName}
          setEditingPageName={actions.setEditingPageName}
          handleSwitchPage={actions.handleSwitchPage}
          handleStartRenamePage={actions.handleStartRenamePage}
          handleSavePageName={actions.handleSavePageName}
          handleDeletePage={actions.handleDeletePage}
          handleAddPage={actions.handleAddPage}
          handleCreateNextStatePage={persistence.handleCreateNextStatePage}
          handleUpdatePageArchitectureState={actions.handleUpdatePageArchitectureState}
          handleUpdatePageReviewStatus={actions.handleUpdatePageReviewStatus}
          toolbarTab={toolbarTab}
          setToolbarTab={setToolbarTab}
          showPalette={showPalette}
          setShowPalette={setShowPalette}
          activePaletteGroup={activePaletteGroup}
          setActivePaletteGroup={setActivePaletteGroup}
          handleQuickSpawnNode={actions.handleQuickSpawnNode}
          handleSaveBoard={persistence.handleSaveBoard}
          handleExportSvg={actions.handleExportSvg}
          handleAutoLayout={actions.handleAutoLayout}
          handleRunOrthogonalAutoRoute={actions.handleRunOrthogonalAutoRoute}
          handlePrepareBatchPublish={actions.handlePrepareBatchPublish}
          handleDeleteActiveBoard={persistence.handleDeleteActiveBoard}
          setShowMatrixModal={setShowMatrixModal}
          setShowCompareModal={setShowCompareModal}
          setShowPageCompareModal={setShowPageCompareModal}
          setShowProposeImpactsModal={setShowProposeImpactsModal}
          activeLensId={actions.activeLensId}
          handleSelectLens={actions.handleSelectLens}
          setWorkspaceModalTab={setWorkspaceModalTab}
          showShortcuts={showShortcuts}
          setShowShortcuts={setShowShortcuts}
          setShowGuideModal={setShowGuideModal}
        />

        <EaStudioCanvasBanners
          saveError={persistence.saveError}
          setSaveError={persistence.setSaveError}
          collabError={persistence.collabError}
          onRetryCollab={persistence.handleRetryCollabConnection}
          handleSaveBoard={persistence.handleSaveBoard}
          isReviewedLocked={isReviewedLocked}
          activePageId={persistence.activePageId}
          handleUpdatePageReviewStatus={actions.handleUpdatePageReviewStatus}
        />

        <CanvasRoutingContext.Provider value={actions.routingAndLensContext}>
          <ReactFlow
            nodes={actions.renderedNodes}
            edges={edges}
            nodesDraggable={!isReviewedLocked}
            nodesConnectable={!isReviewedLocked}
            edgesUpdatable={!isReviewedLocked}
            onReconnect={actions.onReconnect}
            onNodesChange={persistence.onNodesChangeWithSync}
            onEdgesChange={persistence.onEdgesChangeWithSync}
            onNodeDrag={actions.onNodeDrag}
            onNodeDragStop={actions.onNodeDragStop}
            onConnect={actions.onConnect}
            onNodeClick={actions.onNodeClick}
            onEdgeClick={actions.onEdgeClick}
            onNodeContextMenu={actions.onNodeContextMenu}
            onPaneClick={actions.onPaneClick}
            onMoveEnd={(_evt, viewport) => {
              if (persistence.providerRef.current) {
                persistence.providerRef.current.awareness.setLocalStateField("viewport", viewport);
              }
            }}
            nodeTypes={NODE_TYPES}
            edgeTypes={EDGE_TYPES}
            snapToGrid={true}
            snapGrid={[24, 24]}
            fitView
            className="flex-1"
          >
            <Background color="#1e293b" gap={24} size={1} />
            <Controls />
            <HelperLinesOverlay guides={actions.guides} />
            <MiniMap
              nodeColor={(n) => {
                if (n.type === "apmRefNode") return "#8b5cf6";
                if (n.type?.startsWith("tech") || n.type === "dataStoreNode") return "#10b981";
                if (n.type?.startsWith("app") || n.type?.startsWith("info")) return "#38bdf8";
                if (n.type?.startsWith("cap") || n.type?.startsWith("res") || n.type?.startsWith("act") || n.type?.startsWith("val") || n.type === "driverNode" || n.type === "goalNode") return "#a78bfa";
                if (n.type === "stickyNode") return "#fef08a";
                return "#fbbf24";
              }}
              className="!bg-slate-950 !border-slate-800"
            />
          </ReactFlow>
        </CanvasRoutingContext.Provider>

        <EaStudioCanvasOverlays
          otherCursors={persistence.otherCursors}
          nodeContextMenu={nodeContextMenu}
          nodes={nodes}
          historyNodeId={historyNodeId}
          setHistoryNodeId={setHistoryNodeId}
          handleExpandFromApmGraph={actions.handleExpandFromApmGraph}
          handleUpdateNodeZIndex={actions.handleUpdateNodeZIndex}
          handleDeleteNodeById={actions.handleDeleteNodeById}
          lensEvaluation={actions.lensEvaluation}
          activeLensBucketKey={actions.activeLensBucketKey}
          setActiveLensBucketKey={actions.setActiveLensBucketKey}
          handleSelectLens={actions.handleSelectLens}
          selectedNodeId={selectedNodeId}
          activeOverlay={activeOverlay}
          handleUpdateActiveOverlay={actions.handleUpdateActiveOverlay}
        />
      </main>

      <EaStudioInspectorSidebar
        isInspectorOpen={isInspectorOpen}
        toggleInspector={toggleInspector}
        selectedEdgeId={selectedEdgeId}
        setSelectedEdgeId={setSelectedEdgeId}
        selectedFolderId={selectedFolderId}
        setSelectedFolderId={setSelectedFolderId}
        selectedNodeId={selectedNodeId}
        setSelectedNodeId={setSelectedNodeId}
        selectedNode={selectedNode}
        edges={edges}
        folders={persistence.folders}
        apmCatalog={persistence.apmCatalog}
        newNodeLabel={newNodeLabel}
        setNewNodeLabel={setNewNodeLabel}
        newNodeType={newNodeType}
        newNodeDesc={newNodeDesc}
        setNewNodeDesc={setNewNodeDesc}
        handleUpdateEdgeLabel={actions.handleUpdateEdgeLabel}
        handleUpdateEdgeRelationType={actions.handleUpdateEdgeRelationType}
        handleUpdateEdgeIntegrationField={actions.handleUpdateEdgeIntegrationField}
        handleUpdateEdgeRouting={actions.handleUpdateEdgeRouting}
        handleClearEdgeWaypoints={actions.handleClearEdgeWaypoints}
        handleUpdateEdgeStyle={actions.handleUpdateEdgeStyle}
        handleUpdateEdgeColor={actions.handleUpdateEdgeColor}
        handleUpdateEdgeDirection={actions.handleUpdateEdgeDirection}
        handleDeleteSelectedEdge={actions.handleDeleteSelectedEdge}
        handleUpdateActiveFolderName={persistence.handleUpdateActiveFolderName}
        handleUpdateActiveFolderParent={persistence.handleUpdateActiveFolderParent}
        handleDeleteActiveFolder={persistence.handleDeleteActiveFolder}
        handleAddCustomNode={actions.handleAddCustomNode}
        handleLinkToApm={actions.handleLinkToApm}
        handleUnlinkFromApm={actions.handleUnlinkFromApm}
        handleExpandFromApmGraph={actions.handleExpandFromApmGraph}
        setShowChildrenModal={setShowChildrenModal}
        handleUpdateActiveNodeData={actions.handleUpdateActiveNodeData}
        handleUpdateActiveNodeType={actions.handleUpdateActiveNodeType}
      />

      <EaStudioBatchPublishAndGuideModals
        showPublishModal={actions.showPublishModal}
        setShowPublishModal={actions.setShowPublishModal}
        publishForm={actions.publishForm}
        setPublishForm={actions.setPublishForm}
        handleCommitBatchPublish={actions.handleCommitBatchPublish}
        showGuideModal={showGuideModal}
        setShowGuideModal={setShowGuideModal}
      />

      <TraceabilityMatrixModal
        isOpen={showMatrixModal}
        onClose={() => setShowMatrixModal(false)}
        nodes={nodes}
        edges={edges}
        onNavigateToNode={(nodeId) => {
          setSelectedNodeId(nodeId);
          setSelectedEdgeId(null);
          const targetNode = nodes.find(n => n.id === nodeId);
          if (targetNode && rf) {
            rf.setCenter(targetNode.position.x + 80, targetNode.position.y + 40, { zoom: 1.2, duration: 600 });
          }
        }}
      />

      <ApmCompareModal
        isOpen={showCompareModal}
        onClose={() => setShowCompareModal(false)}
        nodes={nodes}
        edges={edges}
        onAddMissingRelation={actions.handleAddMissingRelation}
      />

      <ApmChildrenModal
        isOpen={showChildrenModal}
        onClose={() => setShowChildrenModal(false)}
        rootNode={selectedNode || null}
        onImportChildren={actions.handleImportChildren}
      />

      {showPageCompareModal && persistence.activeBoardId && (
        <PageCompareModal
          boardId={persistence.activeBoardId}
          pages={persistence.pages}
          getApiUrl={getApiUrl}
          onClose={() => setShowPageCompareModal(false)}
        />
      )}

      {showProposeImpactsModal && (
        <ProposeImpactsModal
          pageName={activePage?.name || "Aktiv flik"}
          nodes={nodes}
          edges={edges}
          getApiUrl={getApiUrl}
          onClose={() => setShowProposeImpactsModal(false)}
        />
      )}

      {workspaceModalTab && (
        <WorkspaceToolsModal
          activeBoardId={persistence.activeBoardId}
          activePageId={persistence.activePageId}
          activePageName={activePage?.name || "Flik"}
          initialTab={workspaceModalTab}
          getApiUrl={getApiUrl}
          onJumpToOccurrence={async (bId, pId, nId) => {
            if (bId !== persistence.activeBoardId) {
              await persistence.handleLoadBoard(bId);
            }
            setTimeout(() => {
              actions.handleSwitchPage(pId);
              setSelectedNodeId(nId);
              const target = nodesRef.current.find(n => n.id === nId);
              if (target && rf) {
                rf.setCenter(target.position.x + 90, target.position.y + 40, { zoom: 1.15, duration: 500 });
              }
            }, 120);
          }}
          onPageRestored={restoredPage => {
            setNodes(restoredPage.nodes || []);
            setEdges(restoredPage.edges || []);
            persistence.setPages(prev => prev.map(p => (p.id === restoredPage.id ? restoredPage : p)));
          }}
          onClose={() => setWorkspaceModalTab(null)}
        />
      )}
    </div>
  );
}

// Default export wrapper with ReactFlowProvider to enable useReactFlow() inside custom nodes
export default function EaStudioApp() {
  return (
    <ReactFlowProvider>
      <EaStudioAppContent />
    </ReactFlowProvider>
  );
}
