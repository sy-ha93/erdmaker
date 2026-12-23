import type { Point } from '../../view/routes';
import type { ViewEdge, ViewNode } from '../../view/view';
import type { CanvasNode } from './nodes';

/** The box being dragged and where it is now, on screen only (F10 FR-11). */
export interface Drag {
  id: string;
  x: number;
  y: number;
}

/** Above every other box while it moves. */
const DRAG_Z = 1000;

/**
 * The nodes with the dragged one at its drag place, and the ghosts and
 * subtype symbols where `live` (the view with that box moved) puts them.
 * Every other node keeps its object, so React Flow and the memoized boxes
 * redraw only what moved each frame (AC-13·14).
 */
export function withDrag(
  nodes: CanvasNode[],
  drag: Drag | null,
  live: readonly ViewNode[] = [],
): CanvasNode[] {
  if (drag === null) return nodes;
  const moved = new Map(live.map((node) => [node.id, node]));
  return nodes.map((node) => {
    if (node.id === drag.id) {
      return {
        ...node,
        position: { x: drag.x, y: drag.y },
        dragging: true,
        zIndex: DRAG_Z,
      };
    }
    const now = moved.get(node.id);
    if (
      now === undefined ||
      (now.x === node.position.x && now.y === node.position.y)
    ) {
      return node;
    }
    return {
      ...node,
      position: { x: now.x, y: now.y },
      // A symbol's drawing is in flow coordinates: it moves with its node.
      data: { ...node.data, node: now },
    };
  });
}

const sameEdge = (a: ViewEdge, b: ViewEdge) =>
  a.markers?.ends[0] === b.markers?.ends[0] &&
  a.markers?.ends[1] === b.markers?.ends[1] &&
  a.points.length === b.points.length &&
  a.points.every((p, k) => p.x === b.points[k].x && p.y === b.points[k].y);

/** The live lines, each unmoved one as its old object so it is not redrawn. */
export function reuseEdges(
  before: readonly ViewEdge[],
  after: readonly ViewEdge[],
): readonly ViewEdge[] {
  if (before === after) return before;
  const old = new Map(before.map((edge) => [edge.key, edge]));
  return after.map((edge) => {
    const was = old.get(edge.key);
    return was !== undefined && sameEdge(was, edge) ? was : edge;
  });
}

/** Where a drop puts the box: rounded, or `null` when that is its first place (FR-11). */
export function dropPlace(start: Point, end: Point): Point | null {
  if (end.x === start.x && end.y === start.y) return null;
  const place = { x: Math.round(end.x), y: Math.round(end.y) };
  return place.x === start.x && place.y === start.y ? null : place;
}

/** How far an arrow key moves a box: the background's dots, or five with Shift (F12). */
export const ARROW_STEP = 20;

const ARROWS: Readonly<Record<string, Point>> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

/** The move an arrow key asks for, or `null` for any other key or chord. */
export function arrowStep(event: {
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}): Point | null {
  if (event.ctrlKey || event.altKey || event.metaKey) return null;
  if (!Object.hasOwn(ARROWS, event.key)) return null;
  const by = ARROWS[event.key]!;
  const step = event.shiftKey ? 5 * ARROW_STEP : ARROW_STEP;
  return { x: by.x * step, y: by.y * step };
}
