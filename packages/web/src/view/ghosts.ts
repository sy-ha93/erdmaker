import { BOX_WIDTH, HEAD_HEIGHT } from './boxes';

/** How far right of the area's boxes the ghosts stand (appendix E.3). */
export const GHOST_OFFSET = 144;
/** From one ghost's top to the next: the gap of 48 and the height of 32 (appendix E.3). */
export const GHOST_STEP = 80;
export const GHOST_WIDTH = BOX_WIDTH;
export const GHOST_HEIGHT = HEAD_HEIGHT;

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The ghosts' places (decision 18, appendix E.3): in ID code-unit order,
 * one column at 144 right of the area boxes' rightmost edge, from their
 * topmost edge down by 80. No ghosts when the area draws no box.
 */
export function ghostPositions(
  ghosts: readonly string[],
  boxes: readonly Rect[],
): Map<string, { x: number; y: number }> {
  const positions = new Map<string, { x: number; y: number }>();
  if (boxes.length === 0) return positions;
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const top = Math.min(...boxes.map((box) => box.y));
  const sorted = [...ghosts].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  sorted.forEach((id, k) => {
    positions.set(id, { x: right + GHOST_OFFSET, y: top + k * GHOST_STEP });
  });
  return positions;
}
