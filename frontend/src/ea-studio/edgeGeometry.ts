export type Point = { x: number; y: number };

export function parseWaypoints(value: unknown): Point[] {
  if (!value) return [];
  if (Array.isArray(value)) {
    return value.filter((item): item is Point => Number.isFinite(item?.x) && Number.isFinite(item?.y));
  }
  if (typeof value === "string") {
    try {
      const parsed: unknown = JSON.parse(value);
      return Array.isArray(parsed)
        ? parsed.filter((item): item is Point => Number.isFinite(item?.x) && Number.isFinite(item?.y))
        : [];
    } catch {
      return [];
    }
  }
  return [];
}

// Straight segments through the points; corners are rounded but never past half a segment.
export function roundedPath(points: Point[], radius = 12): string {
  if (points.length < 2) return "";
  let path = `M ${points[0].x},${points[0].y}`;
  for (let index = 1; index < points.length - 1; index++) {
    const [previous, corner, next] = [points[index - 1], points[index], points[index + 1]];
    const before = Math.hypot(corner.x - previous.x, corner.y - previous.y);
    const after = Math.hypot(next.x - corner.x, next.y - corner.y);
    const r = Math.min(radius, before / 2, after / 2);
    if (r < 0.5) {
      path += ` L ${corner.x},${corner.y}`;
      continue;
    }
    const start = { x: corner.x + (previous.x - corner.x) * r / before, y: corner.y + (previous.y - corner.y) * r / before };
    const end = { x: corner.x + (next.x - corner.x) * r / after, y: corner.y + (next.y - corner.y) * r / after };
    path += ` L ${start.x},${start.y} Q ${corner.x},${corner.y} ${end.x},${end.y}`;
  }
  const last = points[points.length - 1];
  return `${path} L ${last.x},${last.y}`;
}

// Samples React Flow's "M x,y C a,b c,d e,f" bezier so labels can be placed by distance along it.
export function sampleBezier(path: string, steps = 48): Point[] {
  const numbers = path.match(/-?\d+(\.\d+)?(e-?\d+)?/gi)?.map(Number) ?? [];
  if (numbers.length < 8) return [];
  const [x0, y0, x1, y1, x2, y2, x3, y3] = numbers;
  return Array.from({ length: steps + 1 }, (_, index) => {
    const t = index / steps, u = 1 - t;
    return {
      x: u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3,
      y: u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3,
    };
  });
}

function lengths(points: Point[]) {
  const result = [0];
  for (let index = 1; index < points.length; index++) {
    result.push(result[index - 1] + Math.hypot(points[index].x - points[index - 1].x, points[index].y - points[index - 1].y));
  }
  return result;
}

export function pointAt(points: Point[], fraction: number): Point {
  if (points.length === 0) return { x: 0, y: 0 };
  const total = lengths(points), wanted = Math.min(1, Math.max(0, fraction)) * total[total.length - 1];
  for (let index = 1; index < points.length; index++) {
    if (total[index] < wanted && index < points.length - 1) continue;
    const span = total[index] - total[index - 1] || 1;
    const t = (wanted - total[index - 1]) / span;
    return { x: points[index - 1].x + (points[index].x - points[index - 1].x) * t, y: points[index - 1].y + (points[index].y - points[index - 1].y) * t };
  }
  return points[0];
}

function project(point: Point, a: Point, b: Point) {
  const dx = b.x - a.x, dy = b.y - a.y, length = dx * dx + dy * dy;
  const t = length ? Math.min(1, Math.max(0, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length)) : 0;
  const x = a.x + dx * t, y = a.y + dy * t;
  return { t, distance: Math.hypot(point.x - x, point.y - y) };
}

// Segment of the polyline closest to the point, and the point's fraction of the total length.
export function nearest(points: Point[], point: Point): { segment: number; fraction: number; distance: number } {
  const total = lengths(points), full = total[total.length - 1] || 1;
  let best = { segment: 0, fraction: 0, distance: Infinity };
  for (let index = 1; index < points.length; index++) {
    const hit = project(point, points[index - 1], points[index]);
    if (hit.distance < best.distance) {
      best = {
        segment: index - 1,
        distance: hit.distance,
        fraction: (total[index - 1] + hit.t * (total[index] - total[index - 1])) / full,
      };
    }
  }
  return { segment: best.segment, fraction: Math.round(best.fraction * 1000) / 1000, distance: best.distance };
}

// Lines a dragged point up with its neighbours so straight horizontal and vertical runs are easy to draw.
export function snapToNeighbours(point: Point, neighbours: Point[], tolerance = 8): Point {
  let { x, y } = point;
  for (const other of neighbours) {
    if (Math.abs(other.x - point.x) <= tolerance) x = other.x;
    if (Math.abs(other.y - point.y) <= tolerance) y = other.y;
  }
  return { x, y };
}

export type Side = "top" | "right" | "bottom" | "left";
export const sides: Side[] = ["top", "right", "bottom", "left"];
export const normals: Record<Side, Point> = { top: { x: 0, y: -1 }, right: { x: 1, y: 0 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 } };

function simplify(points: Point[]): Point[] {
  const result: Point[] = [];
  for (const point of points) {
    const last = result[result.length - 1];
    if (last && Math.abs(last.x - point.x) < 0.5 && Math.abs(last.y - point.y) < 0.5) continue;
    const before = result[result.length - 2];
    if (before && last && ((Math.abs(before.x - last.x) < 0.5 && Math.abs(last.x - point.x) < 0.5)
      || (Math.abs(before.y - last.y) < 0.5 && Math.abs(last.y - point.y) < 0.5))) {
      result.pop();
    }
    result.push(point);
  }
  return result;
}

// Right-angled route: a short stub out of each anchor, then elbows through every waypoint.
export function orthogonalRoute(source: Point, sourceSide: Side, target: Point, targetSide: Side, waypoints: Point[], stub = 16): Point[] {
  const out = normals[sourceSide] || { x: 0, y: 1 };
  const into = normals[targetSide] || { x: 0, y: -1 };
  const start = { x: source.x + out.x * stub, y: source.y + out.y * stub };
  const end = { x: target.x + into.x * stub, y: target.y + into.y * stub };
  const points: Point[] = [source, start];
  if (!waypoints.length) {
    const horizontal = out.x !== 0;
    if (horizontal !== (into.x !== 0)) {
      points.push(horizontal ? { x: end.x, y: start.y } : { x: start.x, y: end.y });
    } else if (out.x === into.x && out.y === into.y) {
      const x = out.x > 0 ? Math.max(start.x, end.x) : Math.min(start.x, end.x);
      const y = out.y > 0 ? Math.max(start.y, end.y) : Math.min(start.y, end.y);
      points.push(horizontal ? { x, y: start.y } : { x: start.x, y }, horizontal ? { x, y: end.y } : { x: end.x, y });
    } else {
      const forward = horizontal ? (end.x - start.x) * out.x >= 0 : (end.y - start.y) * out.y >= 0;
      const acrossX = horizontal === forward;
      const middle = acrossX ? (start.x + end.x) / 2 : (start.y + end.y) / 2;
      points.push(acrossX ? { x: middle, y: start.y } : { x: start.x, y: middle },
        acrossX ? { x: middle, y: end.y } : { x: end.x, y: middle });
    }
  } else {
    let current = start, direction = out;
    for (const point of waypoints) {
      const dx = point.x - current.x, dy = point.y - current.y;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
      if (Math.abs(dx) < 0.5 || Math.abs(dy) < 0.5) {
        direction = { x: Math.sign(dx), y: Math.sign(dy) };
      } else {
        const horizontalFirst = direction.x !== 0 ? dx * direction.x > 0 : dy * direction.y <= 0;
        points.push(horizontalFirst ? { x: point.x, y: current.y } : { x: current.x, y: point.y });
        direction = horizontalFirst ? { x: 0, y: Math.sign(dy) } : { x: Math.sign(dx), y: 0 };
      }
      points.push(point);
      current = point;
    }
    if (Math.abs(current.x - end.x) >= 0.5 && Math.abs(current.y - end.y) >= 0.5) {
      points.push(into.x !== 0 ? { x: current.x, y: end.y } : { x: end.x, y: current.y });
    }
  }
  points.push(end, target);
  return simplify(points);
}
