import { CanvasSpec, SpecEdge } from "./specBuilder";
import { routeCanvasEdges } from "../services/canvasRouting";

export interface LayoutViolation {
  type: "node_overlap" | "edge_cuts_node" | "label_overflow" | "missing_anchor";
  severity: "error" | "warning";
  elements: string[];
  message: string;
  suggestion?: string;
}

export interface LayoutValidationResult {
  valid: boolean;
  score: number; // 0 - 100 quality score
  violations: LayoutViolation[];
  summary: string;
}

interface Rect {
  key: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Point {
  x: number;
  y: number;
}

function doBoxesOverlap(a: Rect, b: Rect, minPadding = 10): boolean {
  return (
    a.x < b.x + b.width + minPadding &&
    a.x + a.width + minPadding > b.x &&
    a.y < b.y + b.height + minPadding &&
    a.y + a.height + minPadding > b.y
  );
}

// Line segment intersection with axis-aligned rectangle
function segmentIntersectsRect(p1: Point, p2: Point, rect: Rect): boolean {
  // Check if both endpoints are on one side of rect
  const minX = Math.min(p1.x, p2.x);
  const maxX = Math.max(p1.x, p2.x);
  const minY = Math.min(p1.y, p2.y);
  const maxY = Math.max(p1.y, p2.y);

  if (maxX < rect.x || minX > rect.x + rect.width || maxY < rect.y || minY > rect.y + rect.height) {
    return false;
  }

  // Cohen-Sutherland / Liang-Barsky line clipping test
  let t0 = 0.0;
  let t1 = 1.0;
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;

  const p = [-dx, dx, -dy, dy];
  const q = [
    p1.x - rect.x,
    rect.x + rect.width - p1.x,
    p1.y - rect.y,
    rect.y + rect.height - p1.y
  ];

  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return false;
    } else {
      const t = q[i] / p[i];
      if (p[i] < 0) {
        if (t > t1) return false;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return false;
        if (t < t1) t1 = t;
      }
    }
  }

  // Line segment actually passes through rectangle interior
  return t0 < t1 && t0 > 0.01 && t1 < 0.99;
}

function getNodeAnchorPoint(node: Rect, anchorSide: string): Point {
  const [side, ratioStr] = anchorSide.split(":");
  const ratio = ratioStr ? parseFloat(ratioStr) : 0.5;

  switch (side) {
    case "top":
      return { x: node.x + node.width * ratio, y: node.y };
    case "bottom":
      return { x: node.x + node.width * ratio, y: node.y + node.height };
    case "left":
      return { x: node.x, y: node.y + node.height * ratio };
    case "right":
      return { x: node.x + node.width, y: node.y + node.height * ratio };
    default:
      return { x: node.x + node.width / 2, y: node.y + node.height / 2 };
  }
}

export class LayoutValidator {
  public static validate(spec: CanvasSpec): LayoutValidationResult {
    const violations: LayoutViolation[] = [];
    const isContainer = (n: { kind?: string; type?: string; key: string }) =>
      n.kind === "group" ||
      n.kind === "swimlane" ||
      n.type === "groupNode" ||
      n.type === "swimlaneNode" ||
      String(n.key).startsWith("grp-") ||
      String(n.key).startsWith("lane-");

    const nodes: (Rect & { isContainer: boolean })[] = (spec.nodes || []).map(n => ({
      key: n.key,
      x: n.x ?? 0,
      y: n.y ?? 0,
      width: n.width ?? 200,
      height: n.height ?? 80,
      isContainer: isContainer(n)
    }));

    const nodeMap = new Map<string, Rect & { isContainer: boolean }>();
    nodes.forEach(n => nodeMap.set(n.key, n));

    // 1. Check for overlapping nodes (containers are excluded from collision with contained nodes)
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i];
        const b = nodes[j];
        if (a.isContainer !== b.isContainer) continue; // Skip container vs child collision!

        if (doBoxesOverlap(a, b, 15)) {
          violations.push({
            type: "node_overlap",
            severity: "error",
            elements: [a.key, b.key],
            message: `Noderna '${a.key}' och '${b.key}' överlappar eller ligger för nära varandra (< 15px marginal).`,
            suggestion: `Flytta '${b.key}' i x- eller y-led för att skapa minst 40px fri yta mellan noderna.`
          });
        }
      }
    }

    // 2. Check for edges cutting through unrelated nodes
    const edges: SpecEdge[] = spec.edges || [];
    edges.forEach((edge, edgeIdx) => {
      const srcNode = nodeMap.get(edge.from);
      const tgtNode = nodeMap.get(edge.to);

      if (!srcNode || !tgtNode) {
        violations.push({
          type: "missing_anchor",
          severity: "error",
          elements: [edge.from, edge.to],
          message: `Relation #${edgeIdx + 1} refererar till saknad nod (${!srcNode ? edge.from : edge.to}).`
        });
        return;
      }

      const srcAnchor = edge.anchors?.[0] || "right";
      const tgtAnchor = edge.anchors?.[1] || "left";

      const p1 = getNodeAnchorPoint(srcNode, srcAnchor);
      const p2 = getNodeAnchorPoint(tgtNode, tgtAnchor);

      // Build actual polyline segments (using waypoints or A* orthogonal route when orthogonal)
      let polyPoints: Point[] = [p1, p2];
      const rawWps = (edge as SpecEdge & { waypoints?: Point[] }).waypoints;
      if (Array.isArray(rawWps) && rawWps.length > 0) {
        polyPoints = [p1, ...rawWps, p2];
      } else if ((edge.routing || "orthogonal") === "orthogonal") {
        const routed = routeCanvasEdges(
          nodes.map(n => ({
            id: n.key,
            type: n.isContainer ? "groupNode" : "appNode",
            position: { x: n.x, y: n.y },
            width: n.width,
            height: n.height
          })),
          [
            {
              id: `e-${edgeIdx}`,
              source: edge.from,
              target: edge.to,
              sourceHandle: edge.anchors?.[0],
              targetHandle: edge.anchors?.[1],
              data: { routing: "orthogonal" }
            }
          ]
        );
        const g = routed.get(`e-${edgeIdx}`);
        if (g && g.points.length >= 2) {
          polyPoints = g.points;
        }
      }

      // Check if any polyline segment passes through any intermediate node
      nodes.forEach(interNode => {
        if (interNode.isContainer) return;
        if (interNode.key === srcNode.key || interNode.key === tgtNode.key) return;

        for (let s = 1; s < polyPoints.length; s++) {
          if (segmentIntersectsRect(polyPoints[s - 1], polyPoints[s], interNode)) {
            violations.push({
              type: "edge_cuts_node",
              severity: "warning",
              elements: [edge.from, edge.to, interNode.key],
              message: `Relationen '${edge.from}' -> '${edge.to}' skär genom noden '${interNode.key}'.`,
              suggestion: `Använd A* ortogonal ruttning eller justera koordinater så att linjen går i en fri korridor.`
            });
            break;
          }
        }
      });

      // 3. Check for label overflow vs total polyline path length
      if (edge.label) {
        let totalLen = 0;
        for (let s = 1; s < polyPoints.length; s++) {
          totalLen += Math.hypot(polyPoints[s].x - polyPoints[s - 1].x, polyPoints[s].y - polyPoints[s - 1].y);
        }
        const approxLabelWidth = edge.label.length * 7.5 + 24;
        if (approxLabelWidth > totalLen && totalLen > 0) {
          violations.push({
            type: "label_overflow",
            severity: "warning",
            elements: [edge.from, edge.to],
            message: `Etiketten '${edge.label}' (~${Math.round(approxLabelWidth)}px) är längre än pilens bana (${Math.round(totalLen)}px).`,
            suggestion: `Öka avståndet mellan noderna eller förkorta etiketten.`
          });
        }
      }
    });

    // Quality score calculation (100 is perfect, subtract for errors and warnings)
    let score = 100;
    violations.forEach(v => {
      score -= v.severity === "error" ? 25 : 8;
    });
    score = Math.max(0, score);

    const errorCount = violations.filter(v => v.severity === "error").length;
    const warningCount = violations.filter(v => v.severity === "warning").length;

    const summary = violations.length === 0
      ? `Perfekt layout! Betyg 100/100. Inga nodkollisioner, skymmande linjer eller etikettöverflöden detekterades.`
      : `Layoutvalidering: Betyg ${score}/100. Hittade ${errorCount} allvarliga fel och ${warningCount} layout-varningar.`;

    return {
      valid: errorCount === 0,
      score,
      violations,
      summary
    };
  }
}
