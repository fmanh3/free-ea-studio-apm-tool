export type Point = { x: number; y: number };
export type Side = "top" | "right" | "bottom" | "left";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RoutableNode {
  id: string;
  type?: string;
  position?: { x: number; y: number };
  width?: number;
  height?: number;
  style?: { width?: number; height?: number };
  data?: Record<string, unknown>;
}

export interface RoutableEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
  type?: string;
  kind?: string;
  label?: string;
  markerEnd?: Record<string, unknown>;
  data?: {
    label?: string;
    relationType?: string;
    routing?: "orthogonal" | "smooth" | "straight";
    waypoints?: Point[];
    labelPosition?: number;
    autoRouted?: boolean;
    [key: string]: unknown;
  };
  style?: Record<string, unknown>;
}

export interface RoutedEdgeGeometry {
  edgeId: string;
  sourceHandle: string;
  targetHandle: string;
  sourcePoint: Point;
  targetPoint: Point;
  sourceSide: Side;
  targetSide: Side;
  points: Point[];
  waypoints: Point[];
  pathD: string;
}

export interface PlacedEdgeLabel {
  edgeId: string;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fraction: number;
}

const DEFAULT_W = 200;
const DEFAULT_H = 80;
const STUB = 20;
const OBSTACLE_PAD = 12;
const BEND_PENALTY = 42;
const CROSSING_PENALTY = 140;
const CORRIDOR_SEPARATION = 10;

const NORMALS: Record<Side, Point> = {
  top: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 }
};

export function isContainerNode(type?: string): boolean {
  return (
    type === "swimlaneNode" ||
    type === "swimlane" ||
    type === "groupNode" ||
    type === "group" ||
    type === "stickyNode"
  );
}

export function getNodeRect(n: RoutableNode): Rect {
  const x = n.position?.x ?? 0;
  const y = n.position?.y ?? 0;
  const width = Number(n.width || n.style?.width || DEFAULT_W);
  const height = Number(n.height || n.style?.height || DEFAULT_H);
  return { x, y, width, height };
}

export function parseSideAndFraction(handleId?: string, fallbackSide: Side = "bottom"): { side: Side; fraction: number } {
  if (!handleId) return { side: fallbackSide, fraction: 0.5 };
  const [rawSide, rawFrac] = String(handleId).split(":");
  const side: Side =
    rawSide === "top" || rawSide === "right" || rawSide === "bottom" || rawSide === "left"
      ? rawSide
      : fallbackSide;
  const parsed = rawFrac !== undefined ? parseFloat(rawFrac) : 0.5;
  const fraction = Number.isFinite(parsed) && parsed > 0.05 && parsed < 0.95 ? parsed : 0.5;
  return { side, fraction };
}

export function anchorPointOnRect(rect: Rect, side: Side, fraction: number): Point {
  const f = Math.min(0.88, Math.max(0.12, fraction));
  switch (side) {
    case "top":
      return { x: Math.round(rect.x + rect.width * f), y: Math.round(rect.y) };
    case "bottom":
      return { x: Math.round(rect.x + rect.width * f), y: Math.round(rect.y + rect.height) };
    case "left":
      return { x: Math.round(rect.x), y: Math.round(rect.y + rect.height * f) };
    case "right":
      return { x: Math.round(rect.x + rect.width), y: Math.round(rect.y + rect.height * f) };
  }
}

function chooseNaturalSides(srcRect: Rect, tgtRect: Rect): { sourceSide: Side; targetSide: Side } {
  const scx = srcRect.x + srcRect.width / 2;
  const scy = srcRect.y + srcRect.height / 2;
  const tcx = tgtRect.x + tgtRect.width / 2;
  const tcy = tgtRect.y + tgtRect.height / 2;
  const dx = tcx - scx;
  const dy = tcy - scy;
  if (Math.abs(dx) > Math.abs(dy) * 1.15) {
    return dx >= 0 ? { sourceSide: "right", targetSide: "left" } : { sourceSide: "left", targetSide: "right" };
  }
  return dy >= 0 ? { sourceSide: "bottom", targetSide: "top" } : { sourceSide: "top", targetSide: "bottom" };
}

/**
 * Separates incident ports along each side of every node so multiple arrows never stack on the exact same pixel.
 * Uses React Flow compatible handle IDs ("top:0.25", "top", "top:0.75") when <= 3 edges share a side,
 * or exact fractions ("top:0.2", "top:0.4", ...) for higher degree sides.
 */
export function assignSeparatedPorts(
  nodes: RoutableNode[],
  edges: RoutableEdge[]
): Map<string, { sourceHandle: string; targetHandle: string; sourceFraction: number; targetFraction: number; sourceSide: Side; targetSide: Side }> {
  const nodeRects = new Map<string, Rect>();
  nodes.forEach(n => nodeRects.set(n.id, getNodeRect(n)));

  interface IncidentSlot {
    edgeId: string;
    end: "source" | "target";
    otherCoord: number;
    explicitFrac?: number;
  }

  const buckets = new Map<string, IncidentSlot[]>();
  const initialSides = new Map<string, { sourceSide: Side; targetSide: Side }>();

  for (const e of edges) {
    const srcRect = nodeRects.get(e.source);
    const tgtRect = nodeRects.get(e.target);
    if (!srcRect || !tgtRect) continue;

    const natural = chooseNaturalSides(srcRect, tgtRect);
    const srcParsed = e.sourceHandle ? parseSideAndFraction(e.sourceHandle, natural.sourceSide) : { side: natural.sourceSide, fraction: 0.5 };
    const tgtParsed = e.targetHandle ? parseSideAndFraction(e.targetHandle, natural.targetSide) : { side: natural.targetSide, fraction: 0.5 };

    initialSides.set(e.id, { sourceSide: srcParsed.side, targetSide: tgtParsed.side });

    const srcKey = `${e.source}:${srcParsed.side}`;
    const tgtKey = `${e.target}:${tgtParsed.side}`;
    const srcOtherCoord =
      srcParsed.side === "top" || srcParsed.side === "bottom"
        ? tgtRect.x + tgtRect.width / 2
        : tgtRect.y + tgtRect.height / 2;
    const tgtOtherCoord =
      tgtParsed.side === "top" || tgtParsed.side === "bottom"
        ? srcRect.x + srcRect.width / 2
        : srcRect.y + srcRect.height / 2;

    if (!buckets.has(srcKey)) buckets.set(srcKey, []);
    buckets.get(srcKey)!.push({
      edgeId: e.id,
      end: "source",
      otherCoord: srcOtherCoord,
      explicitFrac: e.sourceHandle?.includes(":") ? srcParsed.fraction : undefined
    });

    if (!buckets.has(tgtKey)) buckets.set(tgtKey, []);
    buckets.get(tgtKey)!.push({
      edgeId: e.id,
      end: "target",
      otherCoord: tgtOtherCoord,
      explicitFrac: e.targetHandle?.includes(":") ? tgtParsed.fraction : undefined
    });
  }

  const assigned = new Map<
    string,
    { sourceHandle: string; targetHandle: string; sourceFraction: number; targetFraction: number; sourceSide: Side; targetSide: Side }
  >();

  for (const e of edges) {
    const s = initialSides.get(e.id) || { sourceSide: "bottom", targetSide: "top" };
    assigned.set(e.id, {
      sourceHandle: s.sourceSide,
      targetHandle: s.targetSide,
      sourceFraction: 0.5,
      targetFraction: 0.5,
      sourceSide: s.sourceSide,
      targetSide: s.targetSide
    });
  }

  const formatHandle = (side: Side, frac: number, total: number, idx: number): string => {
    if (total === 1) return side;
    if (total === 2) return idx === 0 ? `${side}:0.25` : `${side}:0.75`;
    if (total === 3) return idx === 0 ? `${side}:0.25` : idx === 1 ? side : `${side}:0.75`;
    return `${side}:${Math.round(frac * 100) / 100}`;
  };

  for (const [bucketKey, slots] of buckets.entries()) {
    const side = bucketKey.split(":")[1] as Side;
    slots.sort((a, b) => a.otherCoord - b.otherCoord || a.edgeId.localeCompare(b.edgeId));
    const n = slots.length;
    slots.forEach((slot, idx) => {
      const spreadFrac =
        n === 1 ? 0.5 : n === 2 ? (idx === 0 ? 0.25 : 0.75) : n === 3 ? [0.25, 0.5, 0.75][idx] : 0.18 + (0.64 * idx) / (n - 1);
      const frac = slot.explicitFrac ?? spreadFrac;
      const rec = assigned.get(slot.edgeId);
      if (!rec) return;
      const handleStr = formatHandle(side, frac, n, idx);
      if (slot.end === "source") {
        rec.sourceFraction = frac;
        rec.sourceHandle = handleStr;
      } else {
        rec.targetFraction = frac;
        rec.targetHandle = handleStr;
      }
    });
  }

  return assigned;
}

function simplifyPolyline(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const pt of points) {
    const last = out[out.length - 1];
    if (last && Math.hypot(last.x - pt.x, last.y - pt.y) < 0.5) continue;
    const prev = out[out.length - 2];
    if (
      prev &&
      last &&
      ((Math.abs(prev.x - last.x) < 0.5 && Math.abs(last.x - pt.x) < 0.5) ||
        (Math.abs(prev.y - last.y) < 0.5 && Math.abs(last.y - pt.y) < 0.5))
    ) {
      out.pop();
    }
    out.push(pt);
  }
  return out;
}

export function roundedPath(points: Point[], radius = 10): string {
  if (points.length < 2) return "";
  let d = `M ${points[0].x},${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const next = points[i + 1];
    const d1 = Math.hypot(curr.x - prev.x, curr.y - prev.y);
    const d2 = Math.hypot(next.x - curr.x, next.y - curr.y);
    const r = Math.min(radius, d1 / 2, d2 / 2);
    if (r < 1) {
      d += ` L ${curr.x},${curr.y}`;
      continue;
    }
    const sx = Math.round((curr.x + ((prev.x - curr.x) * r) / d1) * 10) / 10;
    const sy = Math.round((curr.y + ((prev.y - curr.y) * r) / d1) * 10) / 10;
    const ex = Math.round((curr.x + ((next.x - curr.x) * r) / d2) * 10) / 10;
    const ey = Math.round((curr.y + ((next.y - curr.y) * r) / d2) * 10) / 10;
    d += ` L ${sx},${sy} Q ${curr.x},${curr.y} ${ex},${ey}`;
  }
  const last = points[points.length - 1];
  return `${d} L ${last.x},${last.y}`;
}

interface SegmentRecord {
  edgeId: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function segmentBlockedByRect(x1: number, y1: number, x2: number, y2: number, r: Rect, pad: number): boolean {
  const left = r.x - pad;
  const right = r.x + r.width + pad;
  const top = r.y - pad;
  const bottom = r.y + r.height + pad;

  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);

  if (Math.abs(y1 - y2) < 0.5) {
    // Horizontal segment
    if (y1 <= top || y1 >= bottom) return false;
    return maxX > left && minX < right;
  }
  if (Math.abs(x1 - x2) < 0.5) {
    // Vertical segment
    if (x1 <= left || x1 >= right) return false;
    return maxY > top && minY < bottom;
  }
  return false;
}

function segmentPenaltyWithExisting(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  existing: SegmentRecord[]
): number {
  let penalty = 0;
  const isHoriz = Math.abs(y1 - y2) < 0.5;
  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);

  for (const seg of existing) {
    const segHoriz = Math.abs(seg.y1 - seg.y2) < 0.5;
    if (isHoriz && segHoriz) {
      // Parallel horizontal segments too close -> corridor crowding penalty
      if (Math.abs(y1 - seg.y1) < CORRIDOR_SEPARATION) {
        const overlap = Math.min(maxX, Math.max(seg.x1, seg.x2)) - Math.max(minX, Math.min(seg.x1, seg.x2));
        if (overlap > 2) penalty += 120 + overlap * 1.8;
      }
    } else if (!isHoriz && !segHoriz) {
      if (Math.abs(x1 - seg.x1) < CORRIDOR_SEPARATION) {
        const overlap = Math.min(maxY, Math.max(seg.y1, seg.y2)) - Math.max(minY, Math.min(seg.y1, seg.y2));
        if (overlap > 2) penalty += 120 + overlap * 1.8;
      }
    } else {
      // Orthogonal crossing check
      const hxMin = isHoriz ? minX : Math.min(seg.x1, seg.x2);
      const hxMax = isHoriz ? maxX : Math.max(seg.x1, seg.x2);
      const hy = isHoriz ? y1 : seg.y1;
      const vx = isHoriz ? seg.x1 : x1;
      const vyMin = isHoriz ? Math.min(seg.y1, seg.y2) : minY;
      const vyMax = isHoriz ? Math.max(seg.y1, seg.y2) : maxY;
      if (vx > hxMin + 1 && vx < hxMax - 1 && hy > vyMin + 1 && hy < vyMax - 1) {
        penalty += CROSSING_PENALTY;
      }
    }
  }
  return penalty;
}

class MinHeap<T> {
  private items: Array<{ key: number; val: T }> = [];
  get size(): number {
    return this.items.length;
  }
  push(key: number, val: T): void {
    this.items.push({ key, val });
    let i = this.items.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.items[p].key <= this.items[i].key) break;
      [this.items[p], this.items[i]] = [this.items[i], this.items[p]];
      i = p;
    }
  }
  pop(): T | undefined {
    if (this.items.length === 0) return undefined;
    const top = this.items[0].val;
    const last = this.items.pop()!;
    if (this.items.length > 0) {
      this.items[0] = last;
      let i = 0;
      const n = this.items.length;
      while (true) {
        let smallest = i;
        const l = i * 2 + 1;
        const r = i * 2 + 2;
        if (l < n && this.items[l].key < this.items[smallest].key) smallest = l;
        if (r < n && this.items[r].key < this.items[smallest].key) smallest = r;
        if (smallest === i) break;
        [this.items[i], this.items[smallest]] = [this.items[smallest], this.items[i]];
        i = smallest;
      }
    }
    return top;
  }
}

function aStarOrthogonalRoute(
  start: Point,
  end: Point,
  obstacles: Rect[],
  existingSegments: SegmentRecord[],
  corridorShift: number
): Point[] | null {
  const xsSet = new Set<number>([start.x, end.x, Math.round((start.x + end.x) / 2) + corridorShift]);
  const ysSet = new Set<number>([start.y, end.y, Math.round((start.y + end.y) / 2) + corridorShift]);

  for (const r of obstacles) {
    xsSet.add(Math.round(r.x - OBSTACLE_PAD - Math.abs(corridorShift)));
    xsSet.add(Math.round(r.x + r.width + OBSTACLE_PAD + Math.abs(corridorShift)));
    ysSet.add(Math.round(r.y - OBSTACLE_PAD - Math.abs(corridorShift)));
    ysSet.add(Math.round(r.y + r.height + OBSTACLE_PAD + Math.abs(corridorShift)));
  }

  const xs = Array.from(xsSet).sort((a, b) => a - b);
  const ys = Array.from(ysSet).sort((a, b) => a - b);

  // Add mid-channel coordinates between adjacent obstacle lines for parallel separation
  const extraX: number[] = [];
  for (let i = 1; i < xs.length; i++) {
    if (xs[i] - xs[i - 1] >= 24) extraX.push(Math.round((xs[i - 1] + xs[i]) / 2));
  }
  const extraY: number[] = [];
  for (let i = 1; i < ys.length; i++) {
    if (ys[i] - ys[i - 1] >= 24) extraY.push(Math.round((ys[i - 1] + ys[i]) / 2));
  }
  extraX.forEach(x => xsSet.add(x));
  extraY.forEach(y => ysSet.add(y));

  const gridX = Array.from(xsSet).sort((a, b) => a - b);
  const gridY = Array.from(ysSet).sort((a, b) => a - b);

  const sxIdx = gridX.indexOf(start.x);
  const syIdx = gridY.indexOf(start.y);
  const exIdx = gridX.indexOf(end.x);
  const eyIdx = gridY.indexOf(end.y);
  if (sxIdx < 0 || syIdx < 0 || exIdx < 0 || eyIdx < 0) return null;

  const W = gridX.length;
  const H = gridY.length;
  // dir: 0 = horizontal, 1 = vertical, 2 = start (any)
  const stateId = (xi: number, yi: number, dir: number) => (yi * W + xi) * 3 + dir;

  const gScore = new Map<number, number>();
  const cameFrom = new Map<number, number>();
  const open = new MinHeap<number>();

  const startState = stateId(sxIdx, syIdx, 2);
  gScore.set(startState, 0);
  open.push(Math.abs(end.x - start.x) + Math.abs(end.y - start.y), startState);

  const dirs = [
    { dx: 1, dy: 0, dir: 0 },
    { dx: -1, dy: 0, dir: 0 },
    { dx: 0, dy: 1, dir: 1 },
    { dx: 0, dy: -1, dir: 1 }
  ];

  let goalState: number | null = null;
  let expansions = 0;

  while (open.size > 0 && expansions < 6000) {
    const curr = open.pop()!;
    expansions++;

    const dir = curr % 3;
    const rem = Math.floor(curr / 3);
    const xi = rem % W;
    const yi = Math.floor(rem / W);

    if (xi === exIdx && yi === eyIdx) {
      goalState = curr;
      break;
    }

    const currG = gScore.get(curr) ?? Infinity;
    const x1 = gridX[xi];
    const y1 = gridY[yi];

    for (const step of dirs) {
      const nxi = xi + step.dx;
      const nyi = yi + step.dy;
      if (nxi < 0 || nxi >= W || nyi < 0 || nyi >= H) continue;

      const x2 = gridX[nxi];
      const y2 = gridY[nyi];

      // Check obstacle collision
      let blocked = false;
      for (const obs of obstacles) {
        if (segmentBlockedByRect(x1, y1, x2, y2, obs, OBSTACLE_PAD - 2)) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      const dist = Math.abs(x2 - x1) + Math.abs(y2 - y1);
      const bendCost = dir !== 2 && dir !== step.dir ? BEND_PENALTY : 0;
      const crowdCost = segmentPenaltyWithExisting(x1, y1, x2, y2, existingSegments);
      const tentativeG = currG + dist + bendCost + crowdCost;

      const nextState = stateId(nxi, nyi, step.dir);
      if (tentativeG < (gScore.get(nextState) ?? Infinity)) {
        gScore.set(nextState, tentativeG);
        cameFrom.set(nextState, curr);
        const h = Math.abs(end.x - x2) + Math.abs(end.y - y2);
        open.push(tentativeG + h, nextState);
      }
    }
  }

  if (goalState === null) return null;

  const path: Point[] = [];
  let trace: number | undefined = goalState;
  while (trace !== undefined) {
    const rem = Math.floor(trace / 3);
    const xi = rem % W;
    const yi = Math.floor(rem / W);
    path.push({ x: gridX[xi], y: gridY[yi] });
    trace = cameFrom.get(trace);
  }
  path.reverse();
  return path;
}

function fallbackOrthogonal(source: Point, sourceSide: Side, target: Point, targetSide: Side, waypoints: Point[]): Point[] {
  const out = NORMALS[sourceSide];
  const into = NORMALS[targetSide];
  const start = { x: source.x + out.x * STUB, y: source.y + out.y * STUB };
  const end = { x: target.x + into.x * STUB, y: target.y + into.y * STUB };
  const pts: Point[] = [source, start];

  if (waypoints.length > 0) {
    let curr = start;
    for (const wp of waypoints) {
      if (Math.abs(curr.x - wp.x) > 0.5 && Math.abs(curr.y - wp.y) > 0.5) {
        pts.push({ x: wp.x, y: curr.y });
      }
      pts.push(wp);
      curr = wp;
    }
    if (Math.abs(curr.x - end.x) > 0.5 && Math.abs(curr.y - end.y) > 0.5) {
      pts.push(into.x !== 0 ? { x: curr.x, y: end.y } : { x: end.x, y: curr.y });
    }
  } else {
    const horiz = out.x !== 0;
    if (horiz !== (into.x !== 0)) {
      pts.push(horiz ? { x: end.x, y: start.y } : { x: start.x, y: end.y });
    } else {
      const midX = Math.round((start.x + end.x) / 2);
      const midY = Math.round((start.y + end.y) / 2);
      if (horiz) {
        pts.push({ x: midX, y: start.y }, { x: midX, y: end.y });
      } else {
        pts.push({ x: start.x, y: midY }, { x: end.x, y: midY });
      }
    }
  }

  pts.push(end, target);
  return simplifyPolyline(pts);
}

/**
 * Sparse-grid A* rip-up-and-reroute orthogonal router across all edges on a canvas page.
 * Respects manual user waypoints when present (unless forceAutoRoute = true).
 */
export function routeCanvasEdges(
  nodes: RoutableNode[],
  edges: RoutableEdge[],
  options?: { forceAutoRoute?: boolean; ripUpPasses?: number }
): Map<string, RoutedEdgeGeometry> {
  const nodeMap = new Map<string, RoutableNode>();
  const obstacleRects: Array<{ id: string; rect: Rect }> = [];

  for (const n of nodes) {
    nodeMap.set(n.id, n);
    if (!isContainerNode(n.type)) {
      obstacleRects.push({ id: n.id, rect: getNodeRect(n) });
    }
  }

  const ports = assignSeparatedPorts(nodes, edges);
  const result = new Map<string, RoutedEdgeGeometry>();
  const committedSegments: SegmentRecord[] = [];

  // Route shorter edges first so tight local connections get clean direct channels, then rip-up pass refines conflicts
  const orderedEdges = [...edges].sort((a, b) => {
    const sa = nodeMap.get(a.source);
    const ta = nodeMap.get(a.target);
    const sb = nodeMap.get(b.source);
    const tb = nodeMap.get(b.target);
    const da = sa && ta ? Math.hypot((ta.position?.x ?? 0) - (sa.position?.x ?? 0), (ta.position?.y ?? 0) - (sa.position?.y ?? 0)) : 0;
    const db = sb && tb ? Math.hypot((tb.position?.x ?? 0) - (sb.position?.x ?? 0), (tb.position?.y ?? 0) - (sb.position?.y ?? 0)) : 0;
    return da - db;
  });

  const computeSingle = (edge: RoutableEdge, idx: number): RoutedEdgeGeometry | null => {
    const srcNode = nodeMap.get(edge.source);
    const tgtNode = nodeMap.get(edge.target);
    if (!srcNode || !tgtNode) return null;

    const srcRect = getNodeRect(srcNode);
    const tgtRect = getNodeRect(tgtNode);
    const p = ports.get(edge.id) || {
      sourceHandle: "bottom",
      targetHandle: "top",
      sourceFraction: 0.5,
      targetFraction: 0.5,
      sourceSide: "bottom" as Side,
      targetSide: "top" as Side
    };

    const sourcePoint = anchorPointOnRect(srcRect, p.sourceSide, p.sourceFraction);
    const targetPoint = anchorPointOnRect(tgtRect, p.targetSide, p.targetFraction);

    const routingMode = edge.data?.routing || "orthogonal";
    const existingWps = Array.isArray(edge.data?.waypoints) ? edge.data!.waypoints! : [];
    const hasManualWaypoints = !options?.forceAutoRoute && existingWps.length > 0 && !edge.data?.autoRouted;

    if (routingMode === "straight") {
      const pts = [sourcePoint, ...existingWps, targetPoint];
      return {
        edgeId: edge.id,
        sourceHandle: p.sourceHandle,
        targetHandle: p.targetHandle,
        sourcePoint,
        targetPoint,
        sourceSide: p.sourceSide,
        targetSide: p.targetSide,
        points: pts,
        waypoints: existingWps,
        pathD: pts.map((pt, i) => `${i === 0 ? "M" : "L"} ${pt.x},${pt.y}`).join(" ")
      };
    }

    if (hasManualWaypoints) {
      const pts = fallbackOrthogonal(sourcePoint, p.sourceSide, targetPoint, p.targetSide, existingWps);
      return {
        edgeId: edge.id,
        sourceHandle: p.sourceHandle,
        targetHandle: p.targetHandle,
        sourcePoint,
        targetPoint,
        sourceSide: p.sourceSide,
        targetSide: p.targetSide,
        points: pts,
        waypoints: existingWps,
        pathD: roundedPath(pts, 10)
      };
    }

    const out = NORMALS[p.sourceSide];
    const into = NORMALS[p.targetSide];
    const startStub = { x: sourcePoint.x + out.x * STUB, y: sourcePoint.y + out.y * STUB };
    const endStub = { x: targetPoint.x + into.x * STUB, y: targetPoint.y + into.y * STUB };

    // Obstacles include all non-container architectural nodes; shrink source/target pad slightly so stub exit is free
    const activeObstacles: Rect[] = obstacleRects.map(o => {
      if (o.id === edge.source || o.id === edge.target) {
        return {
          x: o.rect.x + 2,
          y: o.rect.y + 2,
          width: Math.max(10, o.rect.width - 4),
          height: Math.max(10, o.rect.height - 4)
        };
      }
      return o.rect;
    });

    const otherSegments = committedSegments.filter(s => s.edgeId !== edge.id);
    const corridorShift = ((idx % 5) - 2) * CORRIDOR_SEPARATION;
    const routedCore = aStarOrthogonalRoute(startStub, endStub, activeObstacles, otherSegments, corridorShift);

    const fullPoints = routedCore
      ? simplifyPolyline([sourcePoint, ...routedCore, targetPoint])
      : fallbackOrthogonal(sourcePoint, p.sourceSide, targetPoint, p.targetSide, []);

    const interiorWaypoints = fullPoints.slice(1, Math.max(1, fullPoints.length - 1));

    return {
      edgeId: edge.id,
      sourceHandle: p.sourceHandle,
      targetHandle: p.targetHandle,
      sourcePoint,
      targetPoint,
      sourceSide: p.sourceSide,
      targetSide: p.targetSide,
      points: fullPoints,
      waypoints: interiorWaypoints,
      pathD: roundedPath(fullPoints, 10)
    };
  };

  const recordSegments = (geom: RoutedEdgeGeometry) => {
    for (let i = 1; i < geom.points.length; i++) {
      committedSegments.push({
        edgeId: geom.edgeId,
        x1: geom.points[i - 1].x,
        y1: geom.points[i - 1].y,
        x2: geom.points[i].x,
        y2: geom.points[i].y
      });
    }
  };

  orderedEdges.forEach((edge, idx) => {
    const geom = computeSingle(edge, idx);
    if (geom) {
      result.set(edge.id, geom);
      recordSegments(geom);
    }
  });

  // Rip-up and reroute pass for edges that still cross or share corridors
  const passes = options?.ripUpPasses ?? 1;
  for (let pass = 0; pass < passes; pass++) {
    orderedEdges.forEach((edge, idx) => {
      const prev = result.get(edge.id);
      if (!prev) return;
      // Remove own segments
      for (let i = committedSegments.length - 1; i >= 0; i--) {
        if (committedSegments[i].edgeId === edge.id) committedSegments.splice(i, 1);
      }
      const improved = computeSingle(edge, idx);
      if (improved) {
        result.set(edge.id, improved);
        recordSegments(improved);
      }
    });
  }

  return result;
}

function pointAndTangentAtFraction(points: Point[], fraction: number): { point: Point; perp: Point } {
  if (points.length === 0) return { point: { x: 0, y: 0 }, perp: { x: 0, y: -1 } };
  if (points.length === 1) return { point: points[0], perp: { x: 0, y: -1 } };

  const cum: number[] = [0];
  for (let i = 1; i < points.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  }
  const total = cum[cum.length - 1] || 1;
  const targetDist = Math.min(0.92, Math.max(0.08, fraction)) * total;

  for (let i = 1; i < points.length; i++) {
    if (cum[i] < targetDist && i < points.length - 1) continue;
    const segLen = cum[i] - cum[i - 1] || 1;
    const t = (targetDist - cum[i - 1]) / segLen;
    const px = points[i - 1].x + (points[i].x - points[i - 1].x) * t;
    const py = points[i - 1].y + (points[i].y - points[i - 1].y) * t;
    const dx = (points[i].x - points[i - 1].x) / segLen;
    const dy = (points[i].y - points[i - 1].y) / segLen;
    return {
      point: { x: Math.round(px), y: Math.round(py) },
      perp: { x: -dy, y: dx }
    };
  }
  return { point: points[0], perp: { x: 0, y: -1 } };
}

function rectsOverlap(a: Rect, b: Rect, pad = 4): boolean {
  return !(
    a.x + a.width + pad <= b.x ||
    b.x + b.width + pad <= a.x ||
    a.y + a.height + pad <= b.y ||
    b.y + b.height + pad <= a.y
  );
}

/**
 * Slides edge labels along candidate path fractions and perpendicular offsets so labels never collide
 * with architectural nodes or with other edge labels!
 */
export function placeEdgeLabels(
  nodes: RoutableNode[],
  edges: RoutableEdge[],
  routed: Map<string, RoutedEdgeGeometry>
): Map<string, PlacedEdgeLabel> {
  const placed = new Map<string, PlacedEdgeLabel>();
  const occupied: Rect[] = nodes.filter(n => !isContainerNode(n.type)).map(n => getNodeRect(n));

  const candidateFractions = [0.5, 0.38, 0.62, 0.28, 0.72, 0.2, 0.8];
  const candidatePerpOffsets = [0, -16, 16, -28, 28];

  for (const e of edges) {
    const text = String(e.data?.label || e.label || "").trim();
    if (!text) continue;
    const geom = routed.get(e.id);
    if (!geom || geom.points.length < 2) continue;

    const width = Math.max(66, text.length * 6.8 + 20);
    const height = 22;

    const preferredFrac = typeof e.data?.labelPosition === "number" ? e.data.labelPosition : 0.5;
    const fractions =
      preferredFrac !== 0.5
        ? [preferredFrac, ...candidateFractions.filter(f => Math.abs(f - preferredFrac) > 0.04)]
        : candidateFractions;

    let bestChoice: { x: number; y: number; frac: number; collisions: number } | null = null;

    for (const frac of fractions) {
      const { point, perp } = pointAndTangentAtFraction(geom.points, frac);
      for (const offset of candidatePerpOffsets) {
        const cx = Math.round(point.x + perp.x * offset);
        const cy = Math.round(point.y + perp.y * offset);
        const box: Rect = { x: cx - width / 2, y: cy - height / 2, width, height };

        let collisions = 0;
        for (const occ of occupied) {
          if (rectsOverlap(box, occ, 4)) collisions++;
        }

        if (collisions === 0) {
          bestChoice = { x: cx, y: cy, frac, collisions: 0 };
          break;
        }
        if (!bestChoice || collisions < bestChoice.collisions) {
          bestChoice = { x: cx, y: cy, frac, collisions };
        }
      }
      if (bestChoice && bestChoice.collisions === 0) break;
    }

    if (bestChoice) {
      occupied.push({
        x: bestChoice.x - width / 2,
        y: bestChoice.y - height / 2,
        width,
        height
      });
      placed.set(e.id, {
        edgeId: e.id,
        text,
        x: bestChoice.x,
        y: bestChoice.y,
        width: Math.round(width),
        height,
        fraction: bestChoice.frac
      });
    }
  }

  return placed;
}
