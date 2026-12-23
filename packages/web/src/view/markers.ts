import type { Point, Side } from './routes';

/** Distances from the attach point along the line (appendix E.5). */
export const BAR_AT = 10;
export const BAR_WITH_CROW_AT = 16;
export const CIRCLE_AT = 18;
export const CIRCLE_WITH_CROW_AT = 22;
export const CROW_AT = 12;
export const COUNT_AT = 26;
/** Half a bar, a crow's foot's spread, a circle's radius (appendix E.5). */
export const BAR_HALF = 6;
export const CROW_SPREAD = 6;
export const CIRCLE_RADIUS = 4;
/** How far beside the line the `exactly` count stands. */
export const COUNT_BESIDE = 8;

export type ParentCardinality = 'one' | 'zero-or-one';
export type ChildCardinality =
  'zero-or-more' | 'one-or-more' | 'zero-or-one' | 'exactly';

/** The marks at one end of a line. */
export interface EndMarks {
  bar: boolean;
  circle: boolean;
  crow: boolean;
}

/** What a relationship's ends show (FR-13 "끝 기호", IE). */
export function endMarks(
  kind: 'identifying' | 'non-identifying' | 'many-to-many',
  cardinality:
    { parent?: ParentCardinality; child?: ChildCardinality } | undefined,
): { parent: EndMarks; child: EndMarks } {
  const crowOnly = { bar: false, circle: false, crow: true };
  if (kind === 'many-to-many') return { parent: crowOnly, child: crowOnly };
  const parent =
    (cardinality?.parent ?? 'one') === 'one'
      ? { bar: true, circle: false, crow: false }
      : { bar: true, circle: true, crow: false };
  let child: EndMarks;
  switch (cardinality?.child ?? 'zero-or-more') {
    case 'zero-or-more':
      child = { bar: false, circle: true, crow: true };
      break;
    case 'one-or-more':
    case 'exactly':
      child = { bar: true, circle: false, crow: true };
      break;
    case 'zero-or-one':
      child = { bar: true, circle: true, crow: false };
      break;
  }
  return { parent, child };
}

const UNIT: Record<Side, Point> = {
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

/**
 * The unit direction from an end into the line: along its segment at that
 * end, or when the line has no segment, straight out of the side.
 */
function inward(from: Point, next: Point | undefined, side: Side): Point {
  if (next === undefined) return UNIT[side];
  const dx = next.x - from.x;
  const dy = next.y - from.y;
  const length = Math.hypot(dx, dy);
  return length === 0 ? UNIT[side] : { x: dx / length, y: dy / length };
}

const fmt = (value: number) => String(Math.round(value * 100) / 100 + 0);

const at = (p: Point, u: Point, d: number, v: Point, s: number): Point => ({
  x: p.x + u.x * d + v.x * s,
  y: p.y + u.y * d + v.y * s,
});

const move = (p: Point) => `M${fmt(p.x)} ${fmt(p.y)}`;
const lineTo = (p: Point) => `L${fmt(p.x)} ${fmt(p.y)}`;

/** The `d` of one end's marks, and where an `exactly` count would stand. */
function endPath(
  attach: Point,
  u: Point,
  marks: EndMarks,
): { d: string; count: Point } {
  const v = { x: -u.y, y: u.x };
  const parts: string[] = [];
  if (marks.crow) {
    const tip = at(attach, u, CROW_AT, v, 0);
    for (const spread of [-CROW_SPREAD, 0, CROW_SPREAD]) {
      parts.push(move(tip) + lineTo(at(attach, u, 0, v, spread)));
    }
  }
  if (marks.bar) {
    const d = marks.crow ? BAR_WITH_CROW_AT : BAR_AT;
    parts.push(
      move(at(attach, u, d, v, -BAR_HALF)) +
        lineTo(at(attach, u, d, v, BAR_HALF)),
    );
  }
  if (marks.circle) {
    const d = marks.crow ? CIRCLE_WITH_CROW_AT : CIRCLE_AT;
    const a = at(attach, u, d, v, -CIRCLE_RADIUS);
    const b = at(attach, u, d, v, CIRCLE_RADIUS);
    const r = CIRCLE_RADIUS;
    parts.push(
      `${move(a)}A${r} ${r} 0 1 0 ${fmt(b.x)} ${fmt(b.y)}` +
        `A${r} ${r} 0 1 0 ${fmt(a.x)} ${fmt(a.y)}`,
    );
  }
  return { d: parts.join(''), count: at(attach, u, COUNT_AT, v, COUNT_BESIDE) };
}

/**
 * A relationship's end marks (appendix E.5): solid, one `<path>` an end, so
 * that neither path's bounds span the whole line (filling and stroking such
 * a path made a pan of 363 tables repaint ten times as slowly).
 */
export interface Markers {
  /** The parent's end, then the child's. */
  ends: [string, string];
  /** The `exactly` count's text and where it stands (10px), when the child is `exactly`. */
  count?: { text: string; x: number; y: number };
}

/**
 * The marks of both ends of a relationship drawn along its points
 * (appendix E.5): from each attach point inward along the line's segment
 * there, in one `d`. Circles are two arcs each.
 */
export function markerPath(
  points: readonly Point[],
  sides: { parent: Side; child: Side },
  relationship: {
    kind: 'identifying' | 'non-identifying' | 'many-to-many';
    cardinality?: {
      parent?: ParentCardinality;
      child?: ChildCardinality;
      count?: number;
    };
  },
): Markers {
  const marks = endMarks(relationship.kind, relationship.cardinality);
  const first = points[0];
  const last = points[points.length - 1];
  const parent = endPath(
    first,
    inward(first, points[1], sides.parent),
    marks.parent,
  );
  const child = endPath(
    last,
    inward(last, points[points.length - 2], sides.child),
    marks.child,
  );
  const out: Markers = { ends: [parent.d, child.d] };
  if (
    relationship.kind !== 'many-to-many' &&
    relationship.cardinality?.child === 'exactly' &&
    relationship.cardinality.count !== undefined
  ) {
    out.count = {
      text: String(relationship.cardinality.count),
      x: Math.round(child.count.x),
      y: Math.round(child.count.y),
    };
  }
  return out;
}
