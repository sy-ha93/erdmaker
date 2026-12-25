import type { Rect } from './ghosts';
import type { Point, Side } from './routes';

/** Room kept between a line and a box it goes round. */
const ROOM = 12;
/** How far a line runs straight out of its box before it turns to go round. */
const STUB = 16;
/** With more boxes than this a tab's lines go straight: each frame of a drag routes them again. */
export const AVOID_LIMIT = 150;

const flip = (point: Point): Point => ({ x: point.y, y: point.x });
const flipped = (rect: Rect): Rect => ({
  x: rect.y,
  y: rect.x,
  width: rect.height,
  height: rect.width,
});

/** How many of `boxes` the right-angled line goes through. */
export function crossings(
  points: readonly Point[],
  boxes: readonly Rect[],
): number {
  let count = 0;
  for (const box of boxes) {
    for (let k = 1; k < points.length; k += 1) {
      const a = points[k - 1]!;
      const b = points[k]!;
      if (
        Math.max(a.x, b.x) > box.x &&
        Math.min(a.x, b.x) < box.x + box.width &&
        Math.max(a.y, b.y) > box.y &&
        Math.min(a.y, b.y) < box.y + box.height
      ) {
        count += 1;
        break;
      }
    }
  }
  return count;
}

const lengthOf = (points: readonly Point[]) =>
  points.reduce((sum, point, k) => {
    const last = points[k - 1];
    return last === undefined
      ? 0
      : sum + Math.abs(point.x - last.x) + Math.abs(point.y - last.y);
  }, 0);

/** The other ways between two points a gap apart in x (`start` leaves toward `end`). */
function across(start: Point, end: Point, boxes: readonly Rect[]): Point[][] {
  const low = Math.min(start.x, end.x);
  const high = Math.max(start.x, end.x);
  const near = boxes.filter((box) => box.x < high && box.x + box.width > low);
  const out: Point[][] = [];
  for (const x of near.flatMap((box) => [
    box.x - ROOM,
    box.x + box.width + ROOM,
  ])) {
    if (x > low && x < high) {
      out.push([start, { x, y: start.y }, { x, y: end.y }, end]);
    }
  }
  if (high - low >= 2 * STUB) {
    const way = Math.sign(end.x - start.x) * STUB;
    for (const y of near.flatMap((box) => [
      box.y - ROOM,
      box.y + box.height + ROOM,
    ])) {
      out.push([
        start,
        { x: start.x + way, y: start.y },
        { x: start.x + way, y },
        { x: end.x - way, y },
        { x: end.x - way, y: end.y },
        end,
      ]);
    }
  }
  return out;
}

/** The ways between two points on same-facing sides: further out than every box between. */
function around(
  start: Point,
  end: Point,
  sign: number,
  boxes: readonly Rect[],
): Point[][] {
  const edge = sign > 0 ? Math.max(start.x, end.x) : Math.min(start.x, end.x);
  return boxes
    .map((box) => (sign > 0 ? box.x + box.width + ROOM : box.x - ROOM))
    .filter((x) => (x - edge) * sign > 0)
    .map((x) => [start, { x, y: start.y }, { x, y: end.y }, end]);
}

/**
 * `line`, or where it goes through a box that is neither of its ends (U-07:
 * it reads as tied to that box), the shortest other way that goes through
 * the fewest. `boxes` are the others.
 */
export function avoiding(
  line: Point[],
  startSide: Side,
  endSide: Side,
  boxes: readonly Rect[],
): Point[] {
  let least = crossings(line, boxes);
  if (least === 0) return line;
  const upright = startSide === 'top' || startSide === 'bottom';
  const turn = upright ? flip : (point: Point) => point;
  const start = turn(line[0]!);
  const end = turn(line[line.length - 1]!);
  const others = upright ? boxes.map(flipped) : boxes;
  const sign = startSide === 'right' || startSide === 'bottom' ? 1 : -1;
  let ways: Point[][] = [];
  if (startSide === endSide) ways = around(start, end, sign, others);
  else if (
    upright === (endSide === 'top' || endSide === 'bottom') &&
    (end.x - start.x) * sign > 0
  ) {
    ways = across(start, end, others);
  }
  let best = line;
  let length = Infinity;
  for (const way of ways) {
    const count = crossings(way, others);
    const long = lengthOf(way);
    if (count < least || (count === least && best !== line && long < length)) {
      best = way;
      least = count;
      length = long;
    }
  }
  return best === line ? line : best.map(turn);
}
