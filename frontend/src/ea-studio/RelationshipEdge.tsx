import React, { useState, useCallback } from "react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  useReactFlow,
  type EdgeProps
} from "reactflow";
import {
  parseWaypoints,
  roundedPath,
  orthogonalRoute,
  sampleBezier,
  pointAt,
  nearest,
  snapToNeighbours,
  type Point,
  type Side
} from "./edgeGeometry";

export interface RelationshipData {
  label?: string;
  relationType?: string;
  waypoints?: Point[];
  routing?: "orthogonal" | "smooth" | "straight";
  labelPosition?: number; // 0.0 to 1.0 along the path
  recordPerspective?: "Publisher" | "Subscriber";
  pattern?: string;
  protocol?: string;
  initiation?: "Push" | "Pull";
  color?: string;
  strokeWidth?: number;
  strokeDasharray?: string;
  isIntegration?: boolean;
}

export function RelationshipEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  style = {},
  data,
  markerEnd,
  markerStart,
  selected
}: EdgeProps<RelationshipData>) {
  const reactFlow = useReactFlow();
  const { setEdges } = reactFlow;
  const [isEditingLabel, setIsEditingLabel] = useState(false);
  const [tempLabel, setTempLabel] = useState(data?.label || "");

  // Local draft state for 60fps smooth dragging without unmounting/thrashing
  const [draftWaypoints, setDraftWaypoints] = useState<Point[] | null>(null);
  const [draftLabelPos, setDraftLabelPos] = useState<number | null>(null);

  // Accurate screen to canvas flow coordinates taking sidebar, navbar, pan and zoom into account
  const screenToFlow = useCallback(
    (clientX: number, clientY: number): Point => {
      if (typeof (reactFlow as any).screenToFlowPosition === "function") {
        return (reactFlow as any).screenToFlowPosition({ x: clientX, y: clientY });
      }
      const domNode = document.querySelector(".react-flow");
      const rect = domNode?.getBoundingClientRect() || { left: 0, top: 0 };
      return reactFlow.project({ x: clientX - rect.left, y: clientY - rect.top });
    },
    [reactFlow]
  );

  const waypoints: Point[] = parseWaypoints(data?.waypoints);
  const effectiveWaypoints = draftWaypoints ?? waypoints;

  const routing = data?.routing || "orthogonal";
  const labelPosition = draftLabelPos ?? data?.labelPosition ?? 0.5;

  const sourcePoint: Point = { x: sourceX, y: sourceY };
  const targetPoint: Point = { x: targetX, y: targetY };
  const sourceSide = (sourcePosition as Side) || "bottom";
  const targetSide = (targetPosition as Side) || "top";

  // Calculate path points based on routing mode
  let pathString = "";
  let samples: Point[] = [];

  if (routing === "orthogonal") {
    const route = orthogonalRoute(sourcePoint, sourceSide, targetPoint, targetSide, effectiveWaypoints);
    pathString = roundedPath(route, 8);
    samples = route;
  } else if (routing === "straight") {
    const route = [sourcePoint, ...effectiveWaypoints, targetPoint];
    pathString = route.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x},${p.y}`).join(" ");
    samples = route;
  } else {
    // Smooth Bézier
    const [bezier] = getBezierPath({
      sourceX,
      sourceY,
      targetX,
      targetY,
      sourcePosition,
      targetPosition
    });
    if (effectiveWaypoints.length > 0) {
      const route = [sourcePoint, ...effectiveWaypoints, targetPoint];
      pathString = roundedPath(route, 16);
      samples = route;
    } else {
      pathString = bezier;
      samples = sampleBezier(bezier);
    }
  }

  // Calculate label coordinates along the path
  const labelCoords = samples.length > 0 ? pointAt(samples, labelPosition) : { x: (sourceX + targetX) / 2, y: (sourceY + targetY) / 2 };

  // Determine semantic colors and dash styling
  const relationType = data?.relationType || "association";
  let strokeColor = data?.color || style.stroke || "#a855f7";
  let strokeDash = data?.strokeDasharray || style.strokeDasharray;
  let strokeWidth = data?.strokeWidth || style.strokeWidth || 2;

  if (relationType === "dependsOn" || relationType === "DEPENDS_ON") {
    strokeColor = "#f43f5e"; // Rose red for critical dependencies
    strokeWidth = 2.5;
  } else if (relationType === "dataFlow" || relationType === "DATA_FLOW") {
    strokeColor = "#38bdf8"; // Sky blue
    strokeDash = "6 4";
  } else if (relationType === "precedes") {
    strokeColor = "#f59e0b"; // Amber for process order
  } else if (relationType === "composition") {
    strokeColor = "#a855f7"; // Violet
    strokeWidth = 2.5;
  }

  // Only show protocol/initiation if relation is a data or integration relation
  const isDataOrIntegration = 
    relationType === "dataFlow" || 
    relationType === "DATA_FLOW" || 
    relationType === "accesses" || 
    relationType === "creates" ||
    Boolean(data?.isIntegration);

  // Geometric midpoint for lines without manual waypoints
  const midPoint = samples.length > 0 ? pointAt(samples, 0.5) : { x: (sourceX + targetX) / 2, y: (sourceY + targetY) / 2 };

  // Double click anywhere on line path to ADD a new waypoint
  const handleEdgeDoubleClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const clickPoint = screenToFlow(e.clientX, e.clientY);
    if (!samples.length) return;
    const hit = nearest(samples, clickPoint);
    
    const newWaypoints = [...waypoints];
    const insertIndex = Math.min(newWaypoints.length, Math.max(0, hit.segment));
    newWaypoints.splice(insertIndex, 0, { x: Math.round(clickPoint.x), y: Math.round(clickPoint.y) });
    
    setEdges(eds => eds.map(edge => {
      if (edge.id === id) {
        return {
          ...edge,
          data: {
            ...edge.data,
            waypoints: newWaypoints
          }
        };
      }
      return edge;
    }));
  }, [samples, waypoints, id, setEdges, screenToFlow]);

  // Drag existing waypoint handle (stays locked to line via local draft state!)
  const handleWaypointPointerDown = useCallback((index: number, e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.preventDefault();

    const targetEl = e.currentTarget;
    try {
      targetEl.setPointerCapture(e.pointerId);
    } catch {}

    const workingWaypoints = [...waypoints];

    const onPointerMove = (moveEvent: PointerEvent) => {
      moveEvent.stopPropagation();
      moveEvent.preventDefault();
      const pt = screenToFlow(moveEvent.clientX, moveEvent.clientY);

      const neighbours = [
        index === 0 ? sourcePoint : workingWaypoints[index - 1],
        index === workingWaypoints.length - 1 ? targetPoint : workingWaypoints[index + 1]
      ].filter(Boolean);

      const snapped = snapToNeighbours(pt, neighbours, 8);
      workingWaypoints[index] = { x: Math.round(snapped.x), y: Math.round(snapped.y) };

      // Update draft locally at 60fps (no full diagram re-render)
      setDraftWaypoints([...workingWaypoints]);
    };

    const onPointerUp = (upEvent: PointerEvent) => {
      upEvent.stopPropagation();
      upEvent.preventDefault();
      try {
        targetEl.releasePointerCapture(e.pointerId);
      } catch {}
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);

      // Commit to diagram state once
      setEdges(eds => eds.map(edge => {
        if (edge.id === id) {
          return {
            ...edge,
            data: {
              ...edge.data,
              waypoints: [...workingWaypoints]
            }
          };
        }
        return edge;
      }));
      setDraftWaypoints(null);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
  }, [waypoints, sourcePoint, targetPoint, id, setEdges, screenToFlow]);

  // Drag midpoint handle to bend an automatic line (Miro-style segment pull)
  const handleMidpointPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.preventDefault();

    const targetEl = e.currentTarget;
    try {
      targetEl.setPointerCapture(e.pointerId);
    } catch {}

    const initialPt = { x: Math.round(midPoint.x), y: Math.round(midPoint.y) };
    const workingWaypoints = [initialPt];

    const onPointerMove = (moveEvent: PointerEvent) => {
      moveEvent.stopPropagation();
      moveEvent.preventDefault();
      const pt = screenToFlow(moveEvent.clientX, moveEvent.clientY);
      const neighbours = [sourcePoint, targetPoint];
      const snapped = snapToNeighbours(pt, neighbours, 8);
      workingWaypoints[0] = { x: Math.round(snapped.x), y: Math.round(snapped.y) };

      // Update draft locally
      setDraftWaypoints([...workingWaypoints]);
    };

    const onPointerUp = (upEvent: PointerEvent) => {
      upEvent.stopPropagation();
      upEvent.preventDefault();
      try {
        targetEl.releasePointerCapture(e.pointerId);
      } catch {}
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);

      // Commit to diagram state once
      setEdges(eds => eds.map(edge => {
        if (edge.id === id) {
          return {
            ...edge,
            data: {
              ...edge.data,
              waypoints: [...workingWaypoints]
            }
          };
        }
        return edge;
      }));
      setDraftWaypoints(null);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
  }, [midPoint, sourcePoint, targetPoint, id, setEdges, screenToFlow]);

  // Double click waypoint to DELETE it
  const handleWaypointDoubleClick = useCallback((index: number, e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const filtered = waypoints.filter((_, i) => i !== index);
    setEdges(eds => eds.map(edge => {
      if (edge.id === id) {
        return {
          ...edge,
          data: {
            ...edge.data,
            waypoints: filtered
          }
        };
      }
      return edge;
    }));
  }, [waypoints, id, setEdges]);

  // Drag label along path with pointer capture
  const handleLabelPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.preventDefault();
    if (isEditingLabel) return;

    const targetEl = e.currentTarget;
    try {
      targetEl.setPointerCapture(e.pointerId);
    } catch {}

    let currentPos = labelPosition;

    const onPointerMove = (moveEvent: PointerEvent) => {
      moveEvent.stopPropagation();
      moveEvent.preventDefault();
      const pt = screenToFlow(moveEvent.clientX, moveEvent.clientY);
      if (!samples.length) return;
      const hit = nearest(samples, pt);
      currentPos = Math.min(0.95, Math.max(0.05, hit.fraction));
      setDraftLabelPos(currentPos);
    };

    const onPointerUp = (upEvent: PointerEvent) => {
      upEvent.stopPropagation();
      upEvent.preventDefault();
      try {
        targetEl.releasePointerCapture(e.pointerId);
      } catch {}
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);

      setEdges(eds => eds.map(edge => {
        if (edge.id === id) {
          return {
            ...edge,
            data: {
              ...edge.data,
              labelPosition: currentPos
            }
          };
        }
        return edge;
      }));
      setDraftLabelPos(null);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
  }, [isEditingLabel, samples, id, setEdges, screenToFlow, labelPosition]);

  // Save edited label
  const handleSaveLabel = useCallback(() => {
    setIsEditingLabel(false);
    setEdges(eds => eds.map(edge => {
      if (edge.id === id) {
        return {
          ...edge,
          label: tempLabel,
          data: {
            ...edge.data,
            label: tempLabel
          }
        };
      }
      return edge;
    }));
  }, [id, tempLabel, setEdges]);

  const hasLabel = Boolean(data?.label || (isDataOrIntegration && data?.protocol));

  return (
    <>
      {/* Invisible wider hit-path for clicking and double-clicking to add waypoints */}
      <path
        d={pathString}
        fill="none"
        stroke="transparent"
        strokeWidth={24}
        onDoubleClick={handleEdgeDoubleClick}
        className="cursor-pointer nodrag nopan"
      />

      {/* Visible styled edge */}
      <BaseEdge
        path={pathString}
        markerEnd={markerEnd}
        markerStart={markerStart}
        style={{
          ...style,
          stroke: strokeColor,
          strokeWidth,
          strokeDasharray: strokeDash
        }}
      />

      {/* Miro-style Interactive Waypoint/Corner Handles (rendered in HTML layer to avoid SVG clipping) */}
      {selected && (
        <EdgeLabelRenderer>
          {/* 1. Existing manual waypoints: draggable & deletable */}
          {effectiveWaypoints.map((wp, index) => (
            <div
              key={`wp-${id}-${index}`}
              style={{
                position: "absolute",
                transform: `translate(-50%, -50%) translate(${wp.x}px, ${wp.y}px)`,
                pointerEvents: "all"
              }}
              onPointerDown={(e) => handleWaypointPointerDown(index, e)}
              onDoubleClick={(e) => handleWaypointDoubleClick(index, e)}
              className="nodrag nopan w-3.5 h-3.5 rounded-full bg-white border-2 border-purple-500 shadow-md hover:scale-150 hover:border-purple-300 cursor-move transition-transform z-40 flex items-center justify-center"
              title="Miro-hörnhandtag: Dra för att flytta hörnet. Dubbelklicka för att ta bort."
            >
              <div className="w-1.5 h-1.5 rounded-full bg-purple-600 pointer-events-none" />
            </div>
          ))}

          {/* 2. Automatic line midpoint handle (Miro-style segment pull) */}
          {effectiveWaypoints.length === 0 && (
            <div
              style={{
                position: "absolute",
                transform: `translate(-50%, -50%) translate(${midPoint.x}px, ${midPoint.y}px)`,
                pointerEvents: "all"
              }}
              onPointerDown={handleMidpointPointerDown}
              className="nodrag nopan w-3 h-3 rounded-full bg-slate-900 border-2 border-purple-400 opacity-60 hover:opacity-100 hover:scale-150 shadow-md cursor-grab active:cursor-grabbing transition-all z-30 flex items-center justify-center"
              title="Miro-handtag: Dra för att böja pilen. Eller dubbelklicka på linjen för att skapa en brytpunkt."
            >
              <div className="w-1 h-1 rounded-full bg-purple-300 pointer-events-none" />
            </div>
          )}
        </EdgeLabelRenderer>
      )}

      {/* Repositionable & Editable Label with High Contrast Pill */}
      <EdgeLabelRenderer>
        <div
          style={{
            position: "absolute",
            transform: `translate(-50%, -50%) translate(${labelCoords.x}px, ${labelCoords.y}px)`,
            pointerEvents: "all"
          }}
          className="select-none z-30 nodrag nopan"
        >
          {isEditingLabel ? (
            <input
              type="text"
              autoFocus
              value={tempLabel}
              onChange={(e) => setTempLabel(e.target.value)}
              onBlur={handleSaveLabel}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleSaveLabel();
                if (e.key === "Escape") setIsEditingLabel(false);
              }}
              className="bg-slate-900 text-white border border-purple-500 rounded px-2 py-1 text-xs font-bold outline-none shadow-xl min-w-[90px] nodrag nopan"
            />
          ) : (
            <div
              onPointerDown={handleLabelPointerDown}
              onDoubleClick={(e) => { e.stopPropagation(); setIsEditingLabel(true); }}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border shadow-xl text-[11px] font-extrabold cursor-grab active:cursor-grabbing transition-all nodrag nopan ${
                selected
                  ? "bg-purple-950 border-purple-400 text-purple-100 ring-2 ring-purple-500/30"
                  : "bg-slate-900/95 border-slate-600 text-slate-100 hover:border-slate-400 hover:text-white"
              }`}
              title="Dra för att flytta etiketten längs pilen. Dubbelklicka för att redigera."
            >
              <span className="text-purple-400/80 text-[10px] select-none font-mono">⋮⋮</span>
              {data?.label && <span>{data.label}</span>}
              {isDataOrIntegration && data?.protocol && (
                <span className="px-1.5 py-0.5 bg-slate-800 text-sky-300 rounded text-[9px] font-mono border border-sky-500/40">
                  {data.protocol}
                </span>
              )}
              {!hasLabel && selected && (
                <span className="text-slate-500 italic text-[9px]">+ Etikett</span>
              )}
            </div>
          )}
        </div>
      </EdgeLabelRenderer>
    </>
  );
}
