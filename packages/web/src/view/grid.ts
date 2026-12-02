/** Where the grid starts and how far apart its columns are (appendix E.2). */
export const GRID_ORIGIN = 40;
export const GRID_COLUMN = 340;
/** The gap under a grid row's tallest box (appendix E.2). */
export const GRID_GAP = 80;

/** A box the grid places: its ID and its height under the tab's level and names. */
export interface GridItem {
  id: string;
  height: number;
}

/**
 * The grid of entities with no layout node (decision 6, appendix E.2): in
 * ID code-unit order, `ceil(sqrt(n))` columns 340 apart from x 40, rows
 * from `top` each as high as its tallest box plus 80. `top` is 40, or the
 * bottom of the placed boxes plus 80 when the layout placed some.
 */
export function gridPositions(
  items: readonly GridItem[],
  placedBottom?: number,
): Map<string, { x: number; y: number }> {
  const sorted = [...items].sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
  const columns = Math.ceil(Math.sqrt(sorted.length));
  const positions = new Map<string, { x: number; y: number }>();
  let y = placedBottom === undefined ? GRID_ORIGIN : placedBottom + GRID_GAP;
  for (let start = 0; start < sorted.length; start += columns) {
    const row = sorted.slice(start, start + columns);
    row.forEach((item, column) => {
      positions.set(item.id, { x: GRID_ORIGIN + column * GRID_COLUMN, y });
    });
    y += Math.max(...row.map((item) => item.height)) + GRID_GAP;
  }
  return positions;
}
