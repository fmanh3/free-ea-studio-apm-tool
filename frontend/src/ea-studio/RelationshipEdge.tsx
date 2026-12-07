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
  const { setEdges, project } = useReactFlow();
  const [isEditingLabel, setIsEditingLabel] = useState(false);
  const [tempLabel, setTempLabel] = useState(data?.label || "");

  const waypoints: Point[] = parseWaypoints(data?.waypoints);
  const routing = data?.routing || "orthogonal";
  const labelPosition = data?.labelPosition ?? 0.5;

  const sourcePoint: Point = { x: sourceX, y: sourceY };
  const targetPoint: Point = { x: targetX, y: targetY };
  const sourceSide = (sourcePosition as Side) || "bottom";
  const targetSide = (targetPosition as Side) || "top";

  // Calculate path points based on routing mode
  let pathString = "";
  let samples: Point[] = [];

  if (routing === "orthogonal") {
    const route = orthogonalRoute(sourcePoint, sourceSide, targetPoint, targetSide, waypoints);
    pathString = roundedPath(route, 8);
    samples = route;
  } else if (routing === "straight") {
    const route = [sourcePoint, ...waypoints, targetPoint];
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
    if (waypoints.length > 0) {
      const route = [sourcePoint, ...waypoints, targetPoint];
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

  // Helper to convert client mouse coordinate to flow coordinate
  const getFlowPoint = useCallback((e: React.PointerEvent | PointerEvent | React.MouseEvent) => {
    return project({ x: e.clientX, y: e.clientY });
  }, [project]);

  // Click on the invisible hit-path to ADD a new waypoint (Issue #3)
  const handleEdgeClick = useCallback((e: React.MouseEvent) => {
    if (!selected) return;
    e.stopPropagation();
    const clickPoint = getFlowPoint(e);
    if (!samples.length) return;
    const hit = nearest(samples, clickPoint);
    
    // Insert new waypoint at nearest segment
    const newWaypoints = [...waypoints];
    const insertIndex = Math.min(newWaypoints.length, Math.max(0, hit.segment));
    newWaypoints.splice(insertIndex, 0, clickPoint);
    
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
  }, [selected, samples, waypoints, id, setEdges, getFlowPoint]);

  // Drag existing waypoint
  const handleWaypointPointerDown = useCallback((index: number, e: React.PointerEvent) => {
    e.stopPropagation();

    const onPointerMove = (moveEvent: PointerEvent) => {
      const pt = project({ x: moveEvent.clientX, y: moveEvent.clientY });
      const currentWaypoints = [...waypoints];
      
      // Snap to neighbours (horizontal/vertical)
      const neighbours = [
        index === 0 ? sourcePoint : currentWaypoints[index - 1],
        index === currentWaypoints.length - 1 ? targetPoint : currentWaypoints[index + 1]
      ].filter(Boolean);

      const snapped = snapToNeighbours(pt, neighbours, 8);
      currentWaypoints[index] = snapped;

      setEdges(eds => eds.map(edge => {
        if (edge.id === id) {
          return {
            ...edge,
            data: {
              ...edge.data,
              waypoints: currentWaypoints
            }
          };
        }
        return edge;
      }));
    };

    const onPointerUp = () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
  }, [waypoints, sourcePoint, targetPoint, id, setEdges, project]);

  // Double click waypoint to DELETE it
  const handleWaypointDoubleClick = useCallback((index: number, e: React.MouseEvent) => {
    e.stopPropagation();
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

  // Drag label along path (Issue #4)
  const handleLabelPointerDown = useCallback((e: React.PointerEvent) => {
    e.stopPropagation();
    if (isEditingLabel) return;

    const onPointerMove = (moveEvent: PointerEvent) => {
      const pt = project({ x: moveEvent.clientX, y: moveEvent.clientY });
      if (!samples.length) return;
      const hit = nearest(samples, pt);
      const newPos = Math.min(0.95, Math.max(0.05, hit.fraction));

      setEdges(eds => eds.map(edge => {
        if (edge.id === id) {
          return {
            ...edge,
            data: {
              ...edge.data,
              labelPosition: newPos
            }
          };
        }
        return edge;
      }));
    };

    const onPointerUp = () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
  }, [isEditingLabel, samples, id, setEdges, project]);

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

  const hasLabel = Boolean(data?.label || data?.protocol || data?.pattern);

  return (
    <>
      {/* Invisible wider hit-path for easy clicking and creating waypoints */}
      <path
        d={pathString}
        fill="none"
        stroke="transparent"
        strokeWidth={20}
        onClick={handleEdgeClick}
        className="cursor-pointer"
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

      {/* Interactive Waypoint handles (shown when edge is selected) - Issue #3 */}
      {selected && waypoints.map((wp, index) => (
        <g key={`wp-${index}`}>
          <circle
            cx={wp.x}
            cy={wp.y}
            r={6}
            onPointerDown={(e) => handleWaypointPointerDown(index, e)}
            onDoubleClick={(e) => handleWaypointDoubleClick(index, e)}
            className="fill-white stroke-purple-600 stroke-2 cursor-grab active:cursor-grabbing hover:scale-125 transition-transform"
          >
            <title>Dra för att flytta brytpunkt. Dubbelklicka för att ta bort.</title>
          </circle>
        </g>
      ))}

      {/* Repositionable & Editable Label with High Contrast Pill - Issue #4 & #5 */}
      <EdgeLabelRenderer>
        <div
          style={{
            position: "absolute",
            transform: `translate(-50%, -50%) translate(${labelCoords.x}px, ${labelCoords.y}px)`,
            pointerEvents: "all"
          }}
          className="select-none z-20"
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
              className="bg-slate-900 text-white border border-purple-500 rounded px-1.5 py-0.5 text-[10px] font-bold outline-none shadow-xl min-w-[80px]"
            />
          ) : (
            <div
              onPointerDown={handleLabelPointerDown}
              onDoubleClick={() => setIsEditingLabel(true)}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border shadow-xl text-[11px] font-extrabold cursor-move transition-all z-30 ${
                selected
                  ? "bg-purple-950 border-purple-400 text-purple-100 ring-2 ring-purple-500/30"
                  : "bg-slate-900/95 border-slate-600 text-slate-100 hover:border-slate-400 hover:text-white"
              }`}
              title="Dra för att flytta etikett längs pilen. Dubbelklicka för att redigera."
            >
              {data?.label && <span>{data.label}</span>}
              {data?.protocol && (
                <span className="px-1.5 py-0.5 bg-slate-800 text-sky-300 rounded text-[9px] font-mono border border-sky-500/40">
                  {data.protocol}
                </span>
              )}
              {data?.initiation && (
                <span className="text-[8px] text-slate-400 font-mono">
                  {data.initiation}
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
