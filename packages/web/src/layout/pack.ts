import type { Rect } from '../view/ghosts';

/** A group's drawing as one rectangle, and how many ties it has to others. */
export interface Piece {
  width: number;
  height: number;
  /** Index of another piece → the ties between the two. */
  ties: ReadonlyMap<number, number>;
}

/** The room between two groups. */
export const PIECE_GAP = 80;
/** Drawings come out about this much wider than high, as the canvas is. */
const ASPECT = 1.6;
/** How much nearness to the middle counts beside nearness to tied groups. */
const PULL = 0.6;

/**
 * Puts the pieces side by side without overlap (F12): the first in the
 * middle, then each time the piece with the most ties to those placed, at
 * the free place against one of them that is nearest to its ties and to
 * the middle. `onPlaced` is told after each.
 */
export function packPieces(
  pieces: readonly Piece[],
  onPlaced: () => void = () => undefined,
): Rect[] {
  const placed = new Map<number, Rect>();
  const waiting = new Set(pieces.keys());
  while (waiting.size > 0) {
    const next = nextPiece(pieces, placed, waiting);
    waiting.delete(next);
    placed.set(next, bestPlace(pieces[next]!, placed));
    onPlaced();
  }
  return pieces.map((_, k) => placed.get(k)!);
}

/** The waiting piece with the most ties to the placed ones, then the largest, then the first. */
function nextPiece(
  pieces: readonly Piece[],
  placed: ReadonlyMap<number, Rect>,
  waiting: ReadonlySet<number>,
): number {
  let best = -1;
  let bestTies = -1;
  let bestArea = -1;
  for (const k of waiting) {
    const { ties, width, height } = pieces[k]!;
    let count = 0;
    for (const [other, n] of ties) if (placed.has(other)) count += n;
    const area = width * height;
    if (count > bestTies || (count === bestTies && area > bestArea)) {
      best = k;
      bestTies = count;
      bestArea = area;
    }
  }
  return best;
}

function bestPlace(piece: Piece, placed: ReadonlyMap<number, Rect>): Rect {
  const { width, height, ties } = piece;
  if (placed.size === 0) return { x: 0, y: 0, width, height };
  const rects = [...placed.values()];
  const left = Math.min(...rects.map((r) => r.x));
  const right = Math.max(...rects.map((r) => r.x + r.width));
  const top = Math.min(...rects.map((r) => r.y));
  const bottom = Math.max(...rects.map((r) => r.y + r.height));
  const middle = { x: (left + right) / 2, y: (top + bottom) / 2 };
  const near = [...ties].flatMap(([k, n]) => {
    const r = placed.get(k);
    return r === undefined
      ? []
      : [{ x: r.x + r.width / 2, y: r.y + r.height / 2, n }];
  });
  const nearCount = near.reduce((sum, { n }) => sum + n, 0);
  const cost = (x: number, y: number) => {
    const cx = x + width / 2;
    const cy = y + height / 2;
    let sum = 0;
    for (const at of near) sum += at.n * Math.hypot(cx - at.x, cy - at.y);
    return (
      PULL * Math.hypot(cx - middle.x, (cy - middle.y) * ASPECT) +
      (nearCount === 0 ? 0 : sum / nearCount)
    );
  };
  // Along each side of each placed one, lined up with an edge of any.
  const xs = lineUps(
    rects.map((r) => [r.x, r.width] as const),
    width,
  );
  const ys = lineUps(
    rects.map((r) => [r.y, r.height] as const),
    height,
  );
  let best: Rect = { x: right + PIECE_GAP, y: top, width, height };
  let bestCost = cost(best.x, best.y);
  const offer = (x: number, y: number) => {
    const c = cost(x, y);
    if (c >= bestCost) return;
    for (const r of rects) {
      if (
        x < r.x + r.width + PIECE_GAP &&
        r.x < x + width + PIECE_GAP &&
        y < r.y + r.height + PIECE_GAP &&
        r.y < y + height + PIECE_GAP
      ) {
        return;
      }
    }
    best = { x, y, width, height };
    bestCost = c;
  };
  for (const r of rects) {
    for (const y of ys) {
      offer(r.x + r.width + PIECE_GAP, y);
      offer(r.x - width - PIECE_GAP, y);
    }
    for (const x of xs) {
      offer(x, r.y + r.height + PIECE_GAP);
      offer(x, r.y - height - PIECE_GAP);
    }
  }
  return best;
}

/** Where something `size` long starts, to line up with or clear each span. */
function lineUps(
  spans: readonly (readonly [start: number, length: number])[],
  size: number,
): number[] {
  const out = new Set<number>();
  for (const [start, length] of spans) {
    out.add(start);
    out.add(start + length - size);
    out.add(start + length + PIECE_GAP);
    out.add(start - size - PIECE_GAP);
  }
  return [...out];
}
