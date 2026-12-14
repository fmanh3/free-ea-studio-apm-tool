import React from "react";
import type { Edge, Node } from "reactflow";
import { roundedPath, type Point, type Side } from "./edgeGeometry";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ClientRoutedEdge {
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

export interface ClientPlacedLabel {
  edgeId: string;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fraction: number;
}

export interface CanvasRoutingContextValue {
  placedLabels: Map<string, ClientPlacedLabel>;
  dimmedNodeIds: Set<string>;
}

export const CanvasRoutingContext = React.createContext<CanvasRoutingContextValue>({
  placedLabels: new Map(),
  dimmedNodeIds: new Set()
});

const DEFAULT_W = 190;
const DEFAULT_H = 72;
const STUB = 20;
const OBSTACLE_PAD = 12;
const BEND_PENALTY = 42;
const CROSSING_PENALTY = 140;
const CORRIDOR_SEP = 10;

const NORMALS: Record<Side, Point> = {
  top: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 }
};

export function isContainerNodeType(type?: string): boolean {
  return (
    type === "swimlaneNode" ||
    type === "swimlane" ||
    type === "groupNode" ||
    type === "group" ||
    type === "stickyNode"
  );
}

export function getClientNodeRect(n: Node): Rect {
  const x = n.position?.x ?? 0;
  const y = n.position?.y ?? 0;
  const width = Number(n.width || (n.style?.width as number) || DEFAULT_W);
  const height = Number(n.height || (n.style?.height as number) || DEFAULT_H);
  return { x, y, width, height };
}

function parseHandle(handleId?: string | null, fallback: Side = "bottom"): { side: Side; fraction: number } {
  if (!handleId) return { side: fallback, fraction: 0.5 };
  const [rawSide, rawFrac] = String(handleId).split(":");
  const side: Side =
    rawSide === "top" || rawSide === "right" || rawSide === "bottom" || rawSide === "left"
      ? rawSide
      : fallback;
  const parsed = rawFrac !== undefined ? parseFloat(rawFrac) : 0.5;
  const fraction = Number.isFinite(parsed) && parsed > 0.05 && parsed < 0.95 ? parsed : 0.5;
  return { side, fraction };
}

function anchorOnRect(r: Rect, side: Side, frac: number): Point {
  const f = Math.min(0.85, Math.max(0.15, frac));
  switch (side) {
    case "top":
      return { x: Math.round(r.x + r.width * f), y: Math.round(r.y) };
    case "bottom":
      return { x: Math.round(r.x + r.width * f), y: Math.round(r.y + r.height) };
    case "left":
      return { x: Math.round(r.x), y: Math.round(r.y + r.height * f) };
    case "right":
      return { x: Math.round(r.x + r.width), y: Math.round(r.y + r.height * f) };
  }
}

function chooseSides(sr: Rect, tr: Rect): { sourceSide: Side; targetSide: Side } {
  const dx = tr.x + tr.width / 2 - (sr.x + sr.width / 2);
  const dy = tr.y + tr.height / 2 - (sr.y + sr.height / 2);
  if (Math.abs(dx) > Math.abs(dy) * 1.15) {
    return dx >= 0 ? { sourceSide: "right", targetSide: "left" } : { sourceSide: "left", targetSide: "right" };
  }
  return dy >= 0 ? { sourceSide: "bottom", targetSide: "top" } : { sourceSide: "top", targetSide: "bottom" };
}

export function assignSeparatedPortsClient(nodes: Node[], edges: Edge[]) {
  const rects = new Map<string, Rect>();
  nodes.forEach(n => rects.set(n.id, getClientNodeRect(n)));

  interface Slot {
    edgeId: string;
    end: "source" | "target";
    otherCoord: number;
    explicitFrac?: number;
  }
  const buckets = new Map<string, Slot[]>();
  const sides = new Map<string, { sourceSide: Side; targetSide: Side }>();

  for (const e of edges) {
    const sr = rects.get(e.source);
    const tr = rects.get(e.target);
    if (!sr || !tr) continue;
    const nat = chooseSides(sr, tr);
    const sp = e.sourceHandle ? parseHandle(e.sourceHandle, nat.sourceSide) : { side: nat.sourceSide, fraction: 0.5 };
    const tp = e.targetHandle ? parseHandle(e.targetHandle, nat.targetSide) : { side: nat.targetSide, fraction: 0.5 };
    sides.set(e.id, { sourceSide: sp.side, targetSide: tp.side });

    const sk = `${e.source}:${sp.side}`;
    const tk = `${e.target}:${tp.side}`;
    if (!buckets.has(sk)) buckets.set(sk, []);
    buckets.get(sk)!.push({
      edgeId: e.id,
      end: "source",
      otherCoord: sp.side === "top" || sp.side === "bottom" ? tr.x + tr.width / 2 : tr.y + tr.height / 2,
      explicitFrac: e.sourceHandle?.includes(":") ? sp.fraction : undefined
    });
    if (!buckets.has(tk)) buckets.set(tk, []);
    buckets.get(tk)!.push({
      edgeId: e.id,
      end: "target",
      otherCoord: tp.side === "top" || tp.side === "bottom" ? sr.x + sr.width / 2 : sr.y + sr.height / 2,
      explicitFrac: e.targetHandle?.includes(":") ? tp.fraction : undefined
    });
  }

  const out = new Map<
    string,
    { sourceHandle: string; targetHandle: string; sourceFraction: number; targetFraction: number; sourceSide: Side; targetSide: Side }
  >();
  for (const e of edges) {
    const s = sides.get(e.id) || { sourceSide: "bottom" as Side, targetSide: "top" as Side };
    out.set(e.id, {
      sourceHandle: s.sourceSide,
      targetHandle: s.targetSide,
      sourceFraction: 0.5,
      targetFraction: 0.5,
      sourceSide: s.sourceSide,
      targetSide: s.targetSide
    });
  }

  const fmtHandle = (side: Side, total: number, idx: number) => {
    if (total === 1) return side;
    if (total === 2) return idx === 0 ? `${side}:0.25` : `${side}:0.75`;
    return idx === 0 ? `${side}:0.25` : idx === total - 1 ? `${side}:0.75` : side;
  };

  for (const [bKey, list] of buckets.entries()) {
    const side = bKey.split(":")[1] as Side;
    list.sort((a, b) => a.otherCoord - b.otherCoord || a.edgeId.localeCompare(b.edgeId));
    const n = list.length;
    list.forEach((slot, idx) => {
      const spread = n === 1 ? 0.5 : n === 2 ? (idx === 0 ? 0.25 : 0.75) : 0.22 + (0.56 * idx) / (n - 1);
      const frac = slot.explicitFrac ?? spread;
      const rec = out.get(slot.edgeId);
      if (!rec) return;
      if (slot.end === "source") {
        rec.sourceFraction = frac;
        rec.sourceHandle = fmtHandle(side, n, idx);
      } else {
        rec.targetFraction = frac;
        rec.targetHandle = fmtHandle(side, n, idx);
      }
    });
  }

  return out;
}

interface Seg {
  edgeId: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function blockedByRect(x1: number, y1: number, x2: number, y2: number, r: Rect, pad: number): boolean {
  const l = r.x - pad,
    rt = r.x + r.width + pad,
    t = r.y - pad,
    b = r.y + r.height + pad;
  if (Math.abs(y1 - y2) < 0.5) {
    if (y1 <= t || y1 >= b) return false;
    return Math.max(x1, x2) > l && Math.min(x1, x2) < rt;
  }
  if (Math.abs(x1 - x2) < 0.5) {
    if (x1 <= l || x1 >= rt) return false;
    return Math.max(y1, y2) > t && Math.min(y1, y2) < b;
  }
  return false;
}

function segPenalty(x1: number, y1: number, x2: number, y2: number, existing: Seg[]): number {
  let pen = 0;
  const horiz = Math.abs(y1 - y2) < 0.5;
  const minX = Math.min(x1, x2),
    maxX = Math.max(x1, x2),
    minY = Math.min(y1, y2),
    maxY = Math.max(y1, y2);

  for (const s of existing) {
    const sHoriz = Math.abs(s.y1 - s.y2) < 0.5;
    if (horiz && sHoriz) {
      if (Math.abs(y1 - s.y1) < CORRIDOR_SEP) {
        const ov = Math.min(maxX, Math.max(s.x1, s.x2)) - Math.max(minX, Math.min(s.x1, s.x2));
        if (ov > 2) pen += 120 + ov * 1.8;
      }
    } else if (!horiz && !sHoriz) {
      if (Math.abs(x1 - s.x1) < CORRIDOR_SEP) {
        const ov = Math.min(maxY, Math.max(s.y1, s.y2)) - Math.max(minY, Math.min(s.y1, s.y2));
        if (ov > 2) pen += 120 + ov * 1.8;
      }
    } else {
      const hxMin = horiz ? minX : Math.min(s.x1, s.x2);
      const hxMax = horiz ? maxX : Math.max(s.x1, s.x2);
      const hy = horiz ? y1 : s.y1;
      const vx = horiz ? s.x1 : x1;
      const vyMin = horiz ? Math.min(s.y1, s.y2) : minY;
      const vyMax = horiz ? Math.max(s.y1, s.y2) : maxY;
      if (vx > hxMin + 1 && vx < hxMax - 1 && hy > vyMin + 1 && hy < vyMax - 1) pen += CROSSING_PENALTY;
    }
  }
  return pen;
}

function simplifyPts(pts: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (last && Math.hypot(last.x - p.x, last.y - p.y) < 0.5) continue;
    const prev = out[out.length - 2];
    if (
      prev &&
      last &&
      ((Math.abs(prev.x - last.x) < 0.5 && Math.abs(last.x - p.x) < 0.5) ||
        (Math.abs(prev.y - last.y) < 0.5 && Math.abs(last.y - p.y) < 0.5))
    ) {
      out.pop();
    }
    out.push(p);
  }
  return out;
}

function aStarGrid(start: Point, end: Point, obstacles: Rect[], existing: Seg[], shift: number): Point[] | null {
  const xsSet = new Set<number>([start.x, end.x, Math.round((start.x + end.x) / 2) + shift]);
  const ysSet = new Set<number>([start.y, end.y, Math.round((start.y + end.y) / 2) + shift]);
  for (const r of obstacles) {
    xsSet.add(Math.round(r.x - OBSTACLE_PAD - Math.abs(shift)));
    xsSet.add(Math.round(r.x + r.width + OBSTACLE_PAD + Math.abs(shift)));
    ysSet.add(Math.round(r.y - OBSTACLE_PAD - Math.abs(shift)));
    ysSet.add(Math.round(r.y + r.height + OBSTACLE_PAD + Math.abs(shift)));
  }
  const gx = Array.from(xsSet).sort((a, b) => a - b);
  const gy = Array.from(ysSet).sort((a, b) => a - b);
  const sx = gx.indexOf(start.x),
    sy = gy.indexOf(start.y),
    ex = gx.indexOf(end.x),
    ey = gy.indexOf(end.y);
  if (sx < 0 || sy < 0 || ex < 0 || ey < 0) return null;

  const W = gx.length,
    H = gy.length;
  const sid = (xi: number, yi: number, d: number) => (yi * W + xi) * 3 + d;
  const gScore = new Map<number, number>();
  const came = new Map<number, number>();
  const open: Array<{ f: number; s: number }> = [];

  const s0 = sid(sx, sy, 2);
  gScore.set(s0, 0);
  open.push({ f: Math.abs(end.x - start.x) + Math.abs(end.y - start.y), s: s0 });

  const dirs = [
    { dx: 1, dy: 0, d: 0 },
    { dx: -1, dy: 0, d: 0 },
    { dx: 0, dy: 1, d: 1 },
    { dx: 0, dy: -1, d: 1 }
  ];

  let goal: number | null = null;
  let steps = 0;

  while (open.length > 0 && steps < 4500) {
    steps++;
    let bestIdx = 0;
    for (let i = 1; i < open.length; i++) {
      if (open[i].f < open[bestIdx].f) bestIdx = i;
    }
    const curr = open.splice(bestIdx, 1)[0].s;
    const d = curr % 3;
    const rem = Math.floor(curr / 3);
    const xi = rem % W;
    const yi = Math.floor(rem / W);

    if (xi === ex && yi === ey) {
      goal = curr;
      break;
    }

    const cg = gScore.get(curr) ?? Infinity;
    const x1 = gx[xi],
      y1 = gy[yi];

    for (const st of dirs) {
      const nxi = xi + st.dx,
        nyi = yi + st.dy;
      if (nxi < 0 || nxi >= W || nyi < 0 || nyi >= H) continue;
      const x2 = gx[nxi],
        y2 = gy[nyi];
      let blocked = false;
      for (const obs of obstacles) {
        if (blockedByRect(x1, y1, x2, y2, obs, OBSTACLE_PAD - 2)) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      const dist = Math.abs(x2 - x1) + Math.abs(y2 - y1);
      const bend = d !== 2 && d !== st.d ? BEND_PENALTY : 0;
      const crowd = segPenalty(x1, y1, x2, y2, existing);
      const ng = cg + dist + bend + crowd;
      const ns = sid(nxi, nyi, st.d);
      if (ng < (gScore.get(ns) ?? Infinity)) {
        gScore.set(ns, ng);
        came.set(ns, curr);
        open.push({ f: ng + Math.abs(end.x - x2) + Math.abs(end.y - y2), s: ns });
      }
    }
  }

  if (goal === null) return null;
  const path: Point[] = [];
  let tr: number | undefined = goal;
  while (tr !== undefined) {
    const rem = Math.floor(tr / 3);
    path.push({ x: gx[rem % W], y: gy[Math.floor(rem / W)] });
    tr = came.get(tr);
  }
  path.reverse();
  return path;
}

export function routeCanvasEdgesClient(
  nodes: Node[],
  edges: Edge[],
  options?: { forceAutoRoute?: boolean }
): Map<string, ClientRoutedEdge> {
  const nodeMap = new Map<string, Node>();
  const obstacles: Array<{ id: string; rect: Rect }> = [];
  for (const n of nodes) {
    nodeMap.set(n.id, n);
    if (!isContainerNodeType(n.type)) {
      obstacles.push({ id: n.id, rect: getClientNodeRect(n) });
    }
  }

  const ports = assignSeparatedPortsClient(nodes, edges);
  const routed = new Map<string, ClientRoutedEdge>();
  const segments: Seg[] = [];

  edges.forEach((edge, idx) => {
    const sn = nodeMap.get(edge.source);
    const tn = nodeMap.get(edge.target);
    if (!sn || !tn) return;
    const sr = getClientNodeRect(sn);
    const tr = getClientNodeRect(tn);
    const p = ports.get(edge.id) || {
      sourceHandle: "bottom",
      targetHandle: "top",
      sourceFraction: 0.5,
      targetFraction: 0.5,
      sourceSide: "bottom" as Side,
      targetSide: "top" as Side
    };
    const sp = anchorOnRect(sr, p.sourceSide, p.sourceFraction);
    const tp = anchorOnRect(tr, p.targetSide, p.targetFraction);

    const existingWps = Array.isArray(edge.data?.waypoints) ? (edge.data.waypoints as Point[]) : [];
    const hasManual = !options?.forceAutoRoute && existingWps.length > 0 && !edge.data?.autoRouted;

    if (edge.data?.routing === "straight") {
      const pts = [sp, ...existingWps, tp];
      routed.set(edge.id, {
        edgeId: edge.id,
        sourceHandle: p.sourceHandle,
        targetHandle: p.targetHandle,
        sourcePoint: sp,
        targetPoint: tp,
        sourceSide: p.sourceSide,
        targetSide: p.targetSide,
        points: pts,
        waypoints: existingWps,
        pathD: pts.map((pt, i) => `${i === 0 ? "M" : "L"} ${pt.x},${pt.y}`).join(" ")
      });
      return;
    }

    const out = NORMALS[p.sourceSide];
    const into = NORMALS[p.targetSide];
    const sStub = { x: sp.x + out.x * STUB, y: sp.y + out.y * STUB };
    const tStub = { x: tp.x + into.x * STUB, y: tp.y + into.y * STUB };

    let fullPts: Point[];
    if (hasManual) {
      fullPts = simplifyPts([sp, sStub, ...existingWps, tStub, tp]);
    } else {
      const activeObs = obstacles.map(o =>
        o.id === edge.source || o.id === edge.target
          ? { x: o.rect.x + 2, y: o.rect.y + 2, width: Math.max(10, o.rect.width - 4), height: Math.max(10, o.rect.height - 4) }
          : o.rect
      );
      const shift = ((idx % 5) - 2) * CORRIDOR_SEP;
      const core = aStarGrid(sStub, tStub, activeObs, segments, shift);
      if (core) {
        fullPts = simplifyPts([sp, ...core, tp]);
      } else {
        const midX = Math.round((sStub.x + tStub.x) / 2);
        const midY = Math.round((sStub.y + tStub.y) / 2);
        fullPts =
          out.x !== 0
            ? simplifyPts([sp, sStub, { x: midX, y: sStub.y }, { x: midX, y: tStub.y }, tStub, tp])
            : simplifyPts([sp, sStub, { x: sStub.x, y: midY }, { x: tStub.x, y: midY }, tStub, tp]);
      }
    }

    for (let i = 1; i < fullPts.length; i++) {
      segments.push({ edgeId: edge.id, x1: fullPts[i - 1].x, y1: fullPts[i - 1].y, x2: fullPts[i].x, y2: fullPts[i].y });
    }

    routed.set(edge.id, {
      edgeId: edge.id,
      sourceHandle: p.sourceHandle,
      targetHandle: p.targetHandle,
      sourcePoint: sp,
      targetPoint: tp,
      sourceSide: p.sourceSide,
      targetSide: p.targetSide,
      points: fullPts,
      waypoints: fullPts.slice(1, Math.max(1, fullPts.length - 1)),
      pathD: roundedPath(fullPts, 10)
    });
  });

  return routed;
}

function pointAndNormalAt(points: Point[], fraction: number): { point: Point; perp: Point } {
  if (points.length === 0) return { point: { x: 0, y: 0 }, perp: { x: 0, y: -1 } };
  if (points.length === 1) return { point: points[0], perp: { x: 0, y: -1 } };
  const cum = [0];
  for (let i = 1; i < points.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  }
  const total = cum[cum.length - 1] || 1;
  const dist = Math.min(0.92, Math.max(0.08, fraction)) * total;
  for (let i = 1; i < points.length; i++) {
    if (cum[i] < dist && i < points.length - 1) continue;
    const len = cum[i] - cum[i - 1] || 1;
    const t = (dist - cum[i - 1]) / len;
    const dx = (points[i].x - points[i - 1].x) / len;
    const dy = (points[i].y - points[i - 1].y) / len;
    return {
      point: { x: Math.round(points[i - 1].x + dx * len * t), y: Math.round(points[i - 1].y + dy * len * t) },
      perp: { x: -dy, y: dx }
    };
  }
  return { point: points[0], perp: { x: 0, y: -1 } };
}

function overlaps(a: Rect, b: Rect, pad = 4): boolean {
  return !(a.x + a.width + pad <= b.x || b.x + b.width + pad <= a.x || a.y + a.height + pad <= b.y || b.y + b.height + pad <= a.y);
}

export function placeEdgeLabelsClient(
  nodes: Node[],
  edges: Edge[],
  routed: Map<string, ClientRoutedEdge>
): Map<string, ClientPlacedLabel> {
  const placed = new Map<string, ClientPlacedLabel>();
  const occupied: Rect[] = nodes.filter(n => !isContainerNodeType(n.type)).map(getClientNodeRect);
  const fracs = [0.5, 0.38, 0.62, 0.28, 0.72, 0.2, 0.8];
  const offsets = [0, -16, 16, -26, 26];

  for (const e of edges) {
    const text = String(e.data?.label || e.label || "").trim();
    if (!text) continue;
    const geom = routed.get(e.id);
    if (!geom || geom.points.length < 2) continue;

    const width = Math.max(66, text.length * 6.8 + 22);
    const height = 22;
    const pref = typeof e.data?.labelPosition === "number" ? e.data.labelPosition : 0.5;
    const candidateFracs = pref !== 0.5 ? [pref, ...fracs.filter(f => Math.abs(f - pref) > 0.04)] : fracs;

    let best: { x: number; y: number; frac: number; col: number } | null = null;
    for (const f of candidateFracs) {
      const { point, perp } = pointAndNormalAt(geom.points, f);
      for (const off of offsets) {
        const cx = Math.round(point.x + perp.x * off);
        const cy = Math.round(point.y + perp.y * off);
        const box: Rect = { x: cx - width / 2, y: cy - height / 2, width, height };
        let col = 0;
        for (const occ of occupied) {
          if (overlaps(box, occ, 4)) col++;
        }
        if (col === 0) {
          best = { x: cx, y: cy, frac: f, col: 0 };
          break;
        }
        if (!best || col < best.col) best = { x: cx, y: cy, frac: f, col };
      }
      if (best && best.col === 0) break;
    }

    if (best) {
      occupied.push({ x: best.x - width / 2, y: best.y - height / 2, width, height });
      placed.set(e.id, {
        edgeId: e.id,
        text,
        x: best.x,
        y: best.y,
        width: Math.round(width),
        height,
        fraction: best.frac
      });
    }
  }

  return placed;
}
