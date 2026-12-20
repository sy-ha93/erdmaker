import type { Point } from '../../view/routes';
import type { CanvasNode } from './nodes';

/** The box being dragged and where it is now, on screen only (F10 FR-11). */
export interface Drag {
  id: string;
  x: number;
  y: number;
}

/**
 * The nodes with the dragged one at its drag place (decision 22). Every
 * other node keeps its object, so React Flow and the memoized boxes redraw
 * only the dragged one each frame (AC-13·14).
 */
export function withDrag(nodes: CanvasNode[], drag: Drag | null): CanvasNode[] {
  if (drag === null) return nodes;
  return nodes.map((node) =>
    node.id === drag.id
      ? { ...node, position: { x: drag.x, y: drag.y }, dragging: true }
      : node,
  );
}

/** Where a drop puts the box: rounded, or `null` when that is its first place (FR-11). */
export function dropPlace(start: Point, end: Point): Point | null {
  if (end.x === start.x && end.y === start.y) return null;
  const place = { x: Math.round(end.x), y: Math.round(end.y) };
  return place.x === start.x && place.y === start.y ? null : place;
}
