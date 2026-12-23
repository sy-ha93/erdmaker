import type { Point } from './routes';
import type { ViewEdge, ViewNode } from './view';

/** How near (screen px) a press must be to a line to choose it. */
export const LINE_REACH = 6;

function distance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = dx * dx + dy * dy;
  const t =
    length === 0
      ? 0
      : Math.max(
          0,
          Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length),
        );
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

/**
 * The relationship whose line is nearest to `point` within `reach` (flow
 * units), or `null`. Computed rather than left to wide invisible paths:
 * those would double what the browser lays out on a large model.
 */
export function lineAt(
  edges: readonly ViewEdge[],
  point: Point,
  reach: number,
): string | null {
  let best: string | null = null;
  let least = reach;
  for (const { id, kind, points } of edges) {
    if (kind === 'subtype') continue;
    for (let k = 1; k < points.length; k++) {
      const d = distance(point, points[k - 1], points[k]);
      if (d < least || (d === least && best === null)) {
        least = d;
        best = id;
      }
    }
  }
  return best;
}

/** The entity whose box or outside box is under `point`; the `front` one first. */
export function boxAt(
  nodes: readonly ViewNode[],
  point: Point,
  front?: string,
): ViewNode | null {
  let found: ViewNode | null = null;
  for (const node of nodes) {
    if (
      node.kind === 'subtype' ||
      point.x < node.x ||
      point.x > node.x + node.width ||
      point.y < node.y ||
      point.y > node.y + node.height
    ) {
      continue;
    }
    if (node.id === front) return node;
    // Later nodes are drawn over earlier ones.
    found = node;
  }
  return found;
}

/** The middle of a line's longest segment: where its mark stands. */
export function lineMiddle(points: readonly Point[]): Point {
  let best = points[0];
  let longest = -1;
  for (let k = 1; k < points.length; k++) {
    const a = points[k - 1];
    const b = points[k];
    const length = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
    if (length > longest) {
      longest = length;
      best = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    }
  }
  return best;
}
