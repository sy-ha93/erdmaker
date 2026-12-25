import type { Side } from '@erdmaker/core';
import { avoiding, AVOID_LIMIT } from './avoid';
import type { Rect } from './ghosts';

export type { Side };

export interface Point {
  x: number;
  y: number;
}

/** How far out the line of two ends on same-facing sides turns (appendix E.4 3번). */
export const SAME_SIDE_OUT = 24;
/** How far right and below the box a recursive loop runs (appendix E.4 5번). */
export const LOOP_OUT = 32;
/** One dash and its gap: `stroke-dasharray: 6 4` (FR-13). */
export const DASH_PERIOD = 10;

/**
 * One end of a line: a rectangle of `rects`, and the side it attaches to
 * when given (else appendix E.4 1번). With `point` the end is fixed there
 * (a subtype symbol's top or bottom) and takes no part in dividing a side.
 */
export interface LineEnd {
  rect: string;
  side?: Side;
  point?: Point;
}

/** A line to route: between two rectangles, or a recursive loop on one. */
export type LineSpec =
  | {
      id: string;
      start: LineEnd;
      end: LineEnd;
      waypoints?: readonly Point[];
      /** A subtype member line: down to its bus first (P-34). */
      member?: true;
    }
  | { id: string; loop: string };

const OPPOSITE: Record<Side, Side> = {
  top: 'bottom',
  bottom: 'top',
  left: 'right',
  right: 'left',
};

const isHorizontalSide = (side: Side) => side === 'left' || side === 'right';

/**
 * The sides of two boxes facing each other (appendix E.4 1번): `right` and
 * `left` when they do not overlap across, else `bottom` and `top` when they
 * do not overlap down, else `right` and `right`.
 */
export function pickSides(a: Rect, b: Rect): [Side, Side] {
  if (a.x + a.width < b.x) return ['right', 'left'];
  if (b.x + b.width < a.x) return ['left', 'right'];
  if (a.y + a.height < b.y) return ['bottom', 'top'];
  if (b.y + b.height < a.y) return ['top', 'bottom'];
  return ['right', 'right'];
}

/** The rectangle's centre's coordinate along a side: `y` on left and right, `x` on top and bottom. */
const alongSide = (rect: Rect, side: Side) =>
  isHorizontalSide(side) ? rect.y + rect.height / 2 : rect.x + rect.width / 2;

/** The point at `fraction` of a side, from its top or left end. */
function pointOnSide(rect: Rect, side: Side, fraction: number): Point {
  switch (side) {
    case 'right':
      return { x: rect.x + rect.width, y: rect.y + rect.height * fraction };
    case 'left':
      return { x: rect.x, y: rect.y + rect.height * fraction };
    case 'top':
      return { x: rect.x + rect.width * fraction, y: rect.y };
    case 'bottom':
      return { x: rect.x + rect.width * fraction, y: rect.y + rect.height };
  }
}

const clamp = (value: number, low: number, high: number) =>
  Math.min(Math.max(value, low), high);

/** A waypoint dropped onto a side, kept within the side (appendix E.4 2번). */
function dropOnSide(rect: Rect, side: Side, point: Point): Point {
  if (isHorizontalSide(side)) {
    return {
      x: side === 'right' ? rect.x + rect.width : rect.x,
      y: clamp(point.y, rect.y, rect.y + rect.height),
    };
  }
  return {
    x: clamp(point.x, rect.x, rect.x + rect.width),
    y: side === 'bottom' ? rect.y + rect.height : rect.y,
  };
}

const rounded = (point: Point): Point => ({
  x: Math.round(point.x),
  y: Math.round(point.y),
});

/** The points without repeats: segments of length 0 are dropped (appendix E.4 3번). */
function withoutRepeats(points: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (const point of points) {
    const last = out[out.length - 1];
    if (last === undefined || last.x !== point.x || last.y !== point.y) {
      out.push(point);
    }
  }
  return out;
}

/**
 * Two attach points joined at right angles (appendix E.4 3번): three
 * segments turning halfway between opposite sides, two around one corner
 * between perpendicular sides (the first leaves its side straight, P-25),
 * three turning 24 outside the outer of two same-facing sides.
 */
export function orthogonal(
  start: Point,
  startSide: Side,
  end: Point,
  endSide: Side,
): Point[] {
  let points: Point[];
  if (startSide === endSide) {
    const sign = startSide === 'right' || startSide === 'bottom' ? 1 : -1;
    if (isHorizontalSide(startSide)) {
      const x =
        (sign > 0 ? Math.max(start.x, end.x) : Math.min(start.x, end.x)) +
        sign * SAME_SIDE_OUT;
      points = [start, { x, y: start.y }, { x, y: end.y }, end];
    } else {
      const y =
        (sign > 0 ? Math.max(start.y, end.y) : Math.min(start.y, end.y)) +
        sign * SAME_SIDE_OUT;
      points = [start, { x: start.x, y }, { x: end.x, y }, end];
    }
  } else if (OPPOSITE[startSide] === endSide) {
    if (isHorizontalSide(startSide)) {
      const x = Math.round((start.x + end.x) / 2);
      points = [start, { x, y: start.y }, { x, y: end.y }, end];
    } else {
      const y = Math.round((start.y + end.y) / 2);
      points = [start, { x: start.x, y }, { x: end.x, y }, end];
    }
  } else {
    const corner = isHorizontalSide(startSide)
      ? { x: end.x, y: start.y }
      : { x: start.x, y: end.y };
    points = [start, corner, end];
  }
  return withoutRepeats(points.map(rounded));
}

/**
 * A subtype member line (P-34): from under the symbol straight down 24 to
 * the bus height, then to the member's attach point: along the bus and
 * down or up into a top or bottom side, or to 24 outside a left or right
 * side and in from there. Segments of length 0 are dropped (P-26).
 */
export function memberRoute(start: Point, end: Point, endSide: Side): Point[] {
  const bus = start.y + SAME_SIDE_OUT;
  let points: Point[];
  if (isHorizontalSide(endSide)) {
    const x = end.x + (endSide === 'right' ? SAME_SIDE_OUT : -SAME_SIDE_OUT);
    points = [
      start,
      { x: start.x, y: bus },
      { x, y: bus },
      { x, y: end.y },
      end,
    ];
  } else {
    points = [start, { x: start.x, y: bus }, { x: end.x, y: bus }, end];
  }
  return withoutRepeats(points.map(rounded));
}

/** Attach point, waypoints, attach point, with a corner going across first between two points not in line (appendix E.4 4번). */
export function throughWaypoints(points: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (const point of points.map(rounded)) {
    const last = out[out.length - 1];
    if (last !== undefined && last.x !== point.x && last.y !== point.y) {
      out.push({ x: point.x, y: last.y });
    }
    out.push(point);
  }
  return withoutRepeats(out);
}

/**
 * A recursive loop (appendix E.4 5번): from a third down the right side,
 * 32 right, down to 32 below the box, left to a third in from the bottom
 * side's right end, and up into it.
 */
export function loop(rect: Rect): Point[] {
  const right = rect.x + rect.width;
  const bottom = rect.y + rect.height;
  const start = rounded({ x: right, y: rect.y + rect.height / 3 });
  const end = rounded({ x: right - rect.width / 3, y: bottom });
  const outX = Math.round(right + LOOP_OUT);
  const belowY = Math.round(bottom + LOOP_OUT);
  return withoutRepeats([
    start,
    { x: outX, y: start.y },
    { x: outX, y: belowY },
    { x: end.x, y: belowY },
    end,
  ]);
}

interface Attachment {
  line: string;
  which: 'start' | 'end';
  rect: Rect;
  side: Side;
  order: number;
  /** The waypoint this end drops onto its side, when the line has waypoints. */
  waypoint?: Point;
}

const byCodeUnits = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The points of every line (appendix E.4): sides picked, each side of a box
 * divided among the lines attached to it in the order (the other end's
 * centre along the side, the line's ID), a line with waypoints keeping its
 * place in that order empty and attaching where its first (last) waypoint
 * drops onto the side; then joined at right angles or through the
 * waypoints. Recursive loops take no part in dividing. Integers throughout.
 */
export function routeLines(
  rects: ReadonlyMap<string, Rect>,
  lines: readonly LineSpec[],
): Map<string, Point[]> {
  const rectOf = (key: string) => {
    const rect = rects.get(key);
    if (rect === undefined) throw new Error(`No rectangle ${key}`);
    return rect;
  };
  const sides = new Map<string, [Side, Side]>();
  const buckets = new Map<string, Attachment[]>();
  const attached = new Map<string, Point>();
  for (const line of lines) {
    if ('loop' in line) continue;
    const a = rectOf(line.start.rect);
    const b = rectOf(line.end.rect);
    const [pickA, pickB] = pickSides(a, b);
    const startSide = line.start.side ?? pickA;
    const endSide = line.end.side ?? pickB;
    sides.set(line.id, [startSide, endSide]);
    const waypoints = line.waypoints ?? [];
    const ends = [
      { which: 'start', end: line.start, rect: a, other: b, side: startSide },
      { which: 'end', end: line.end, rect: b, other: a, side: endSide },
    ] as const;
    for (const { which, end, rect, other, side } of ends) {
      if (end.point !== undefined) {
        attached.set(`${line.id}\u0000${which}`, end.point);
        continue;
      }
      const key = `${end.rect}\u0000${side}`;
      let bucket = buckets.get(key);
      if (bucket === undefined) {
        bucket = [];
        buckets.set(key, bucket);
      }
      const attachment: Attachment = {
        line: line.id,
        which,
        rect,
        side,
        order: alongSide(other, side),
      };
      if (waypoints.length > 0) {
        attachment.waypoint =
          which === 'start' ? waypoints[0] : waypoints[waypoints.length - 1];
      }
      bucket.push(attachment);
    }
  }
  for (const bucket of buckets.values()) {
    bucket.sort((p, q) => p.order - q.order || byCodeUnits(p.line, q.line));
    const n = bucket.length;
    bucket.forEach((attachment, index) => {
      const point =
        attachment.waypoint === undefined
          ? pointOnSide(attachment.rect, attachment.side, (index + 1) / (n + 1))
          : dropOnSide(attachment.rect, attachment.side, attachment.waypoint);
      attached.set(
        `${attachment.line}\u0000${attachment.which}`,
        rounded(point),
      );
    });
  }
  // The symbols' keys start with U+0000: a line may go past those.
  const boxes = [...rects].filter(([key]) => !key.startsWith('\u0000'));
  const routes = new Map<string, Point[]>();
  for (const line of lines) {
    if ('loop' in line) {
      routes.set(line.id, loop(rectOf(line.loop)));
      continue;
    }
    const start = attached.get(`${line.id}\u0000start`)!;
    const end = attached.get(`${line.id}\u0000end`)!;
    const [startSide, endSide] = sides.get(line.id)!;
    const waypoints = line.waypoints ?? [];
    routes.set(
      line.id,
      line.member === true
        ? memberRoute(start, end, endSide)
        : waypoints.length > 0
          ? throughWaypoints([start, ...waypoints, end])
          : boxes.length > AVOID_LIMIT
            ? orthogonal(start, startSide, end, endSide)
            : withoutRepeats(
                avoiding(
                  orthogonal(start, startSide, end, endSide),
                  startSide,
                  endSide,
                  boxes.flatMap(([key, box]) =>
                    key === line.start.rect || key === line.end.rect
                      ? []
                      : [box],
                  ),
                ),
              ),
    );
  }
  return routes;
}

/**
 * Each segment's `stroke-dashoffset`, so a dashed line's dashes run on
 * across its corners: the length of the segments before it, modulo 10
 * (appendix E.4 6번).
 */
export function dashOffsets(points: readonly Point[]): number[] {
  const offsets: number[] = [];
  let length = 0;
  for (let k = 1; k < points.length; k += 1) {
    offsets.push(length % DASH_PERIOD);
    const a = points[k - 1];
    const b = points[k];
    length += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return offsets;
}
