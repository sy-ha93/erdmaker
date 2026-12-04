import type { Rect } from './ghosts';
import type { Point } from './routes';

/** The symbol's circle (FR-13) and the box it is taken as (appendix E.6). */
export const SYMBOL_DIAMETER = 28;
export const SYMBOL_BOX_HEIGHT = 36;
/** From the supertype's bottom down to the symbol's centre (appendix E.6). */
export const SYMBOL_BELOW = 54;
/** How far right each further subtype of one supertype moves (appendix E.6). */
export const SYMBOL_STEP = 44;
/** The underlines below the circle (appendix E.6). */
export const UNDERLINE_GAPS = [4, 8] as const;
/** The discriminator's name stands this far right of the symbol (appendix E.6). */
export const LABEL_GAP = 8;

const RADIUS = SYMBOL_DIAMETER / 2;

/**
 * Where the `k`-th drawn subtype of a supertype (ID order) has its circle's
 * centre: under the supertype's centre, 54 below its bottom, 44 right for
 * each before it (appendix E.6).
 */
export function symbolCenter(supertype: Rect, k: number): Point {
  return {
    x: supertype.x + supertype.width / 2 + k * SYMBOL_STEP,
    y: supertype.y + supertype.height + SYMBOL_BELOW,
  };
}

/** The 28 × 36 box the symbol is taken as: the circle and its underlines (appendix E.6). */
export function symbolBox(center: Point): Rect {
  return {
    x: center.x - RADIUS,
    y: center.y - RADIUS,
    width: SYMBOL_DIAMETER,
    height: SYMBOL_BOX_HEIGHT,
  };
}

/** Where the supertype's line ends: the symbol's top. */
export const symbolTop = (center: Point): Point => ({
  x: center.x,
  y: center.y - RADIUS,
});

/** Where the members' lines start: under the underlines (appendix E.6). */
export const symbolBottom = (center: Point): Point => ({
  x: center.x,
  y: center.y - RADIUS + SYMBOL_BOX_HEIGHT,
});

/** The drawing of a symbol, in flow coordinates. */
export interface SymbolShape {
  circle: { cx: number; cy: number; r: number };
  /** The X of an exclusive subtype, else empty: two lines. */
  cross: { from: Point; to: Point }[];
  /** Two for `complete`, one for `incomplete`. */
  underlines: { from: Point; to: Point }[];
  /** Where the discriminator's name starts (11px, left aligned, middle). */
  label: Point;
}

/**
 * A subtype's symbol (FR-13, appendix E.6). `completeness` and
 * `exclusivity` default as the format's schema does: `incomplete` and
 * `exclusive` (P-30).
 */
export function symbolShape(
  center: Point,
  completeness: 'complete' | 'incomplete' | undefined,
  exclusivity: 'exclusive' | 'inclusive' | undefined,
): SymbolShape {
  const { x, y } = center;
  const d = RADIUS / Math.SQRT2;
  const cross =
    (exclusivity ?? 'exclusive') === 'exclusive'
      ? [
          { from: { x: x - d, y: y - d }, to: { x: x + d, y: y + d } },
          { from: { x: x - d, y: y + d }, to: { x: x + d, y: y - d } },
        ]
      : [];
  const gaps =
    (completeness ?? 'incomplete') === 'complete'
      ? UNDERLINE_GAPS
      : UNDERLINE_GAPS.slice(0, 1);
  return {
    circle: { cx: x, cy: y, r: RADIUS },
    cross,
    underlines: gaps.map((gap) => ({
      from: { x: x - RADIUS, y: y + RADIUS + gap },
      to: { x: x + RADIUS, y: y + RADIUS + gap },
    })),
    label: { x: x + RADIUS + LABEL_GAP, y },
  };
}
