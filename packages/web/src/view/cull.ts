import type { Point } from './routes';

/** A tile's side at zoom 1 (appendix E.7). */
export const TILE_BASE = 512;
/** How far a line's rectangle grows on every side for its end marks (FR-14). */
export const LINE_MARGIN = 40;

/** A rectangle by its edges: left, top, right, bottom. */
export interface Bounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The viewport as React Flow keeps it: the flow is drawn at `x + flowX × zoom`. */
export interface Viewport {
  x: number;
  y: number;
  zoom: number;
}

/** A tile's side at zoom `z`: `512 × 2^max(0, ceil(log2(1 / z)))` (appendix E.7). */
export function tileSize(zoom: number): number {
  return TILE_BASE * 2 ** Math.max(0, Math.ceil(Math.log2(1 / zoom)));
}

/** The tiles the screen covers, outward to whole tiles. */
export interface Tiles {
  size: number;
  c0: number;
  r0: number;
  c1: number;
  r1: number;
}

/**
 * The tiles of a screen `width` × `height` showing `viewport` (appendix
 * E.7): its flow rectangle `[-x/z, -y/z, (W - x)/z, (H - y)/z]` widened
 * out to the tile lines around it.
 */
export function screenTiles(
  viewport: Viewport,
  width: number,
  height: number,
): Tiles {
  const { x, y, zoom } = viewport;
  const size = tileSize(zoom);
  // `+ 0` turns -0 into 0, so the key never reads "-0".
  return {
    size,
    c0: Math.floor(-x / zoom / size) + 0,
    r0: Math.floor(-y / zoom / size) + 0,
    c1: Math.ceil((width - x) / zoom / size) + 0,
    r1: Math.ceil((height - y) / zoom / size) + 0,
  };
}

/** The key the line layer subscribes with: `"t,c0,r0,c1,r1"` (appendix E.7). */
export const tileKey = (tiles: Tiles): string =>
  `${tiles.size},${tiles.c0},${tiles.r0},${tiles.c1},${tiles.r1}`;

/** The tiles a key names (`tileKey`'s inverse). */
export function tilesOfKey(key: string): Tiles {
  const [size, c0, r0, c1, r1] = key.split(',').map(Number);
  return { size, c0, r0, c1, r1 };
}

/** The flow rectangle of some tiles. */
export const tileBounds = (tiles: Tiles): Bounds => ({
  left: tiles.c0 * tiles.size,
  top: tiles.r0 * tiles.size,
  right: tiles.c1 * tiles.size,
  bottom: tiles.r1 * tiles.size,
});

/** The rectangle around a line's points, grown by 40 on every side (FR-14). */
export function lineBounds(points: readonly Point[]): Bounds {
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  return {
    left: Math.min(...xs) - LINE_MARGIN,
    top: Math.min(...ys) - LINE_MARGIN,
    right: Math.max(...xs) + LINE_MARGIN,
    bottom: Math.max(...ys) + LINE_MARGIN,
  };
}

/** Whether two rectangles overlap (touching counts). */
export const overlaps = (a: Bounds, b: Bounds): boolean =>
  a.left <= b.right &&
  b.left <= a.right &&
  a.top <= b.bottom &&
  b.top <= a.bottom;

/** The IDs of the lines to draw on those tiles: those whose rectangle meets them (FR-14). */
export function visibleLines(
  lines: readonly { id: string; points: readonly Point[] }[],
  tiles: Tiles,
): string[] {
  const screen = tileBounds(tiles);
  return lines
    .filter((line) => overlaps(lineBounds(line.points), screen))
    .map((line) => line.id);
}
