// Helper lines: while an object is dragged or resized, its edges and centre lines snap to those of the objects
// around it, as in PowerPoint and Miro. A hit on a helper line takes precedence over the grid.

export type Rect = { x: number; y: number; width: number; height: number };
export type Guide = { axis: 'x' | 'y'; at: number; from: number; to: number };
type Line = { at: number; rect: Rect };
export type Lines = { x: Line[]; y: Line[] };

export function guideLines(others: Rect[]): Lines {
  const x: Line[] = [], y: Line[] = [];
  for (const rect of others) {
    x.push({ at: rect.x, rect }, { at: rect.x + rect.width / 2, rect }, { at: rect.x + rect.width, rect });
    y.push({ at: rect.y, rect }, { at: rect.y + rect.height / 2, rect }, { at: rect.y + rect.height, rect });
  }
  return { x, y };
}

// The closest line within the threshold for any of the given values, or null.
function nearest(values: number[], lines: Line[], threshold: number) {
  let best: { delta: number; line: Line } | null = null;
  for (const value of values) {
    for (const line of lines) {
      const delta = line.at - value;
      if (Math.abs(delta) <= threshold && (!best || Math.abs(delta) < Math.abs(best.delta))) {
        best = { delta, line };
      }
    }
  }
  return best;
}

function guide(axis: 'x' | 'y', at: number, moving: Rect, other: Rect): Guide {
  const [start, size] = axis === 'x' ? ['y', 'height'] as const : ['x', 'width'] as const;
  return {
    axis,
    at,
    from: Math.min(moving[start], other[start]),
    to: Math.max(moving[start] + moving[size], other[start] + other[size])
  };
}

const round = (value: number, grid: number) => Math.round(value / grid) * grid;

// Moves a dragged rectangle: each axis snaps to the nearest helper line, otherwise to the grid.
export function snapMove(rect: Rect, lines: Lines, threshold: number, grid: number) {
  const hitX = nearest([rect.x, rect.x + rect.width / 2, rect.x + rect.width], lines.x, threshold);
  const hitY = nearest([rect.y, rect.y + rect.height / 2, rect.y + rect.height], lines.y, threshold);
  const moved = {
    ...rect,
    x: hitX ? rect.x + hitX.delta : round(rect.x, grid),
    y: hitY ? rect.y + hitY.delta : round(rect.y, grid)
  };
  const guides: Guide[] = [];
  if (hitX) guides.push(guide('x', hitX.line.at, moved, hitX.line.rect));
  if (hitY) guides.push(guide('y', hitY.line.at, moved, hitY.line.rect));
  return { rect: moved, guides };
}

// Resizes a rectangle: only the edges that moved since the resize started snap, to a helper line or the grid.
export function snapResize(
  start: Rect,
  rect: Rect,
  lines: Lines,
  threshold: number,
  grid: number,
  min: { width: number; height: number }
) {
  const hits: { axis: 'x' | 'y'; at: number; rect: Rect }[] = [];
  let [left, top, right, bottom] = [rect.x, rect.y, rect.x + rect.width, rect.y + rect.height];
  
  const edge = (value: number, axis: 'x' | 'y') => {
    const hit = nearest([value], lines[axis], threshold);
    return hit ? { value: hit.line.at, rect: hit.line.rect } : { value: round(value, grid), rect: null };
  };

  const apply = (value: number, axis: 'x' | 'y') => {
    const snapped = edge(value, axis);
    if (snapped.rect) hits.push({ axis, at: snapped.value, rect: snapped.rect });
    return snapped.value;
  };

  if (left !== start.x) left = Math.min(apply(left, 'x'), right - min.width);
  else if (right !== start.x + start.width) right = Math.max(apply(right, 'x'), left + min.width);
  if (top !== start.y) top = Math.min(apply(top, 'y'), bottom - min.height);
  else if (bottom !== start.y + start.height) bottom = Math.max(apply(bottom, 'y'), top + min.height);

  const result = { x: left, y: top, width: right - left, height: bottom - top };
  const guides: Guide[] = [];
  for (const hit of hits) guides.push(guide(hit.axis, hit.at, result, hit.rect));
  return { rect: result, guides };
}

export function bounds(rects: Rect[]): Rect {
  if (!rects.length) return { x: 0, y: 0, width: 0, height: 0 };
  const left = Math.min(...rects.map(rect => rect.x));
  const top = Math.min(...rects.map(rect => rect.y));
  const right = Math.max(...rects.map(rect => rect.x + rect.width));
  const bottom = Math.max(...rects.map(rect => rect.y + rect.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}
