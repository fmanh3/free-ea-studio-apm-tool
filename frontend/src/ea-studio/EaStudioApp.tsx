import { useCallback, useEffect, useState } from "react";
import ReactFlow, {
  Background,
  ConnectionMode,
  Controls,
  MiniMap,
  ReactFlowProvider,
  useReactFlow
} from "reactflow";
import "reactflow/dist/style.css";
import { getApiUrl } from "../apm-lens/apiClient";
import { useAuthPermissions } from "../auth/authPermissionsHook";
import { ApmChildrenModal } from "./ApmChildrenModal";
import { ApmCompareModal } from "./ApmCompareModal";
import {
  EaStudioBatchPublishAndGuideModals,
  EaStudioCanvasBanners,
  EaStudioCanvasOverlays
} from "./EaStudioCanvasOverlays";
import { EaStudioProvider } from "./EaStudioContext";
import { EaStudioExplorerSidebar } from "./EaStudioExplorerSidebar";
import { EaStudioInspectorSidebar } from "./EaStudioInspectorSidebar";
import { EaStudioRibbonAndTabs } from "./EaStudioRibbonAndTabs";
import { EDGE_TYPES, NODE_TYPES } from "./nodes/eaStudioNodeTypes";
import { HelperLinesOverlay } from "./nodes/eaStudioNodePrimitives";
import { CanvasRoutingContext } from "./orthogonalRouter";
import { PageCompareModal } from "./PageCompareModal";
import { ProposeImpactsModal } from "./ProposeImpactsModal";
import { TraceabilityMatrixModal } from "./TraceabilityMatrixModal";
import { useEaStudio } from "./useEaStudio";
import { WorkspaceToolsModal } from "./WorkspaceToolsModal";
import { normalizePageReviewStatus, type StudioJumpTarget } from "./eaStudioTypes";

function EaStudioAppContent() {
  const { canWriteStudio } = useAuthPermissions();
  const isPermissionReadOnly = !canWriteStudio;
  const { core, collab, storage, lenses, editing } = useEaStudio();
  const {
    nodes,
    edges,
    nodesRef,
    pages,
    setPages,
    activePageId,
    activeBoardId,
    selectedNodeId,
    setSelectedNodeId,
    setSelectedEdgeId
  } = core;

  const [showGuideModal, setShowGuideModal] = useState(false);
  const [showMatrixModal, setShowMatrixModal] = useState(false);
  const [showCompareModal, setShowCompareModal] = useState(false);
  const [showChildrenModal, setShowChildrenModal] = useState(false);
  const [showPageCompareModal, setShowPageCompareModal] = useState(false);
  const [showProposeImpactsModal, setShowProposeImpactsModal] = useState(false);
  const [workspaceModalTab, setWorkspaceModalTab] = useState<"catalog" | "versions" | null>(null);
  const [showPalette, setShowPalette] = useState<boolean>(false);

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
        if (!isPermissionReadOnly) {
          e.preventDefault();
          setShowPalette(prev => !prev);
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [toggleLeftSidebar, toggleInspector, isPermissionReadOnly]);

  const rf = useReactFlow();

  useEffect(() => {
    (window as unknown as { __ea_rf?: unknown }).__ea_rf = rf;
    return () => {
      delete (window as unknown as { __ea_rf?: unknown }).__ea_rf;
    };
  }, [rf]);

  const selectedNode = nodes.find(n => n.id === selectedNodeId);
  const activePage = pages.find(p => p.id === activePageId);
  const isReviewedLocked = normalizePageReviewStatus(activePage?.reviewStatus) === "Approved";
  const isCanvasReadOnly = isReviewedLocked || isPermissionReadOnly;

  return (
    <div className="flex h-full w-full bg-slate-950 text-slate-100 font-sans overflow-hidden">
      <EaStudioExplorerSidebar
        isLeftSidebarOpen={isLeftSidebarOpen}
        toggleLeftSidebar={toggleLeftSidebar}
      />

      <main
        className="flex-1 min-w-0 flex flex-col relative bg-slate-950 overflow-hidden"
        onMouseMove={collab.handleMouseMove}
        onMouseLeave={collab.handleMouseLeave}
      >
        <EaStudioRibbonAndTabs
          isLeftSidebarOpen={isLeftSidebarOpen}
          toggleLeftSidebar={toggleLeftSidebar}
          isInspectorOpen={isInspectorOpen}
          toggleInspector={toggleInspector}
          showPalette={showPalette}
          setShowPalette={setShowPalette}
          setShowMatrixModal={setShowMatrixModal}
          setShowCompareModal={setShowCompareModal}
          setShowPageCompareModal={setShowPageCompareModal}
          setShowProposeImpactsModal={setShowProposeImpactsModal}
          setWorkspaceModalTab={setWorkspaceModalTab}
          setShowGuideModal={setShowGuideModal}
        />

        <EaStudioCanvasBanners isReviewedLocked={isReviewedLocked} isPermissionReadOnly={isPermissionReadOnly} />

        <CanvasRoutingContext.Provider value={lenses.routingAndLensContext}>
          <ReactFlow
            nodes={lenses.renderedNodes}
            edges={edges}
            connectionMode={ConnectionMode.Loose}
            nodesDraggable={!isCanvasReadOnly}
            nodesConnectable={!isCanvasReadOnly}
            edgesUpdatable={!isCanvasReadOnly}
            onReconnect={editing.onReconnect}
            onNodesChange={collab.onNodesChangeWithSync}
            onEdgesChange={collab.onEdgesChangeWithSync}
            onNodeDrag={editing.onNodeDrag}
            onNodeDragStop={editing.onNodeDragStop}
            onConnect={editing.onConnect}
            onNodeClick={editing.onNodeClick}
            onEdgeClick={editing.onEdgeClick}
            onNodeContextMenu={editing.onNodeContextMenu}
            onPaneClick={editing.onPaneClick}
            onMoveEnd={(_evt, viewport) => {
              if (collab.providerRef.current) {
                collab.providerRef.current.awareness.setLocalStateField("viewport", viewport);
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
            <HelperLinesOverlay guides={editing.guides} />
            <MiniMap
              nodeColor={n => {
                if (n.type === "apmRefNode") return "#8b5cf6";
                if (n.type?.startsWith("tech") || n.type === "dataStoreNode") return "#10b981";
                if (n.type?.startsWith("app") || n.type?.startsWith("info")) return "#38bdf8";
                if (
                  n.type?.startsWith("cap") ||
                  n.type?.startsWith("res") ||
                  n.type?.startsWith("act") ||
                  n.type?.startsWith("val") ||
                  n.type === "driverNode" ||
                  n.type === "goalNode"
                ) {
                  return "#a78bfa";
                }
                if (n.type === "stickyNode") return "#fef08a";
                return "#fbbf24";
              }}
              className="!bg-slate-950 !border-slate-800"
            />
          </ReactFlow>
        </CanvasRoutingContext.Provider>

        <EaStudioCanvasOverlays />
      </main>

      <EaStudioInspectorSidebar
        isInspectorOpen={isInspectorOpen}
        toggleInspector={toggleInspector}
        setShowChildrenModal={setShowChildrenModal}
      />

      <EaStudioBatchPublishAndGuideModals
        showGuideModal={showGuideModal}
        setShowGuideModal={setShowGuideModal}
      />

      <TraceabilityMatrixModal
        isOpen={showMatrixModal}
        onClose={() => setShowMatrixModal(false)}
        nodes={nodes}
        edges={edges}
        onNavigateToNode={nodeId => {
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
        onAddMissingRelation={lenses.handleAddMissingRelation}
      />

      <ApmChildrenModal
        isOpen={showChildrenModal}
        onClose={() => setShowChildrenModal(false)}
        rootNode={selectedNode || null}
        onImportChildren={lenses.handleImportChildren}
      />

      {showPageCompareModal && activeBoardId && (
        <PageCompareModal
          boardId={activeBoardId}
          pages={pages}
          getApiUrl={getApiUrl}
          onClose={() => setShowPageCompareModal(false)}
        />
      )}

      {showProposeImpactsModal && (
        <ProposeImpactsModal
          pageName={activePage?.name || "Aktiv flik"}
          activePageId={activePageId}
          nodes={nodes}
          edges={edges}
          getApiUrl={getApiUrl}
          onClose={() => setShowProposeImpactsModal(false)}
        />
      )}

      {workspaceModalTab && (
        <WorkspaceToolsModal
          activeBoardId={activeBoardId}
          activePageId={activePageId}
          activePageName={activePage?.name || "Flik"}
          initialTab={workspaceModalTab}
          getApiUrl={getApiUrl}
          onJumpToOccurrence={async (bId, pId, nId) => {
            if (bId !== activeBoardId) {
              await storage.handleLoadBoard(bId, { targetPageId: pId });
            } else {
              editing.handleSwitchPage(pId);
            }
            setTimeout(() => {
              setSelectedNodeId(nId);
              const target = nodesRef.current.find(n => n.id === nId);
              if (target && rf) {
                rf.setCenter(target.position.x + 90, target.position.y + 40, { zoom: 1.15, duration: 500 });
              }
            }, 120);
          }}
          onPageRestored={restoredPage => {
            setPages(prev => prev.map(p => (p.id === restoredPage.id ? restoredPage : p)));
            core.activateRoomCanvas(
              activeBoardId,
              restoredPage.id,
              restoredPage.nodes || [],
              restoredPage.edges || []
            );
          }}
          onClose={() => setWorkspaceModalTab(null)}
        />
      )}
    </div>
  );
}

// Default export wrapper with ReactFlowProvider & EaStudioProvider to enable domain state without prop drilling
export default function EaStudioApp({
  initialTarget,
  onClearInitialTarget
}: {
  initialTarget?: StudioJumpTarget | null;
  onClearInitialTarget?: () => void;
} = {}) {
  return (
    <ReactFlowProvider>
      <EaStudioProvider initialTarget={initialTarget} onClearInitialTarget={onClearInitialTarget}>
        <EaStudioAppContent />
      </EaStudioProvider>
    </ReactFlowProvider>
  );
}
