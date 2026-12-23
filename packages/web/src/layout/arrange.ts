import type { ELK, ElkNode, LayoutOptions } from 'elkjs/lib/elk-api.js';
import { GRID_GAP, GRID_ORIGIN } from '../view/grid';
import { groupBoxes } from './cluster';
import type { Box, Graph, Places } from './graph';
import { packPieces, type Piece } from './pack';

/** How far along an arrangement is, in steps. */
export interface Progress {
  done: number;
  total: number;
}

/** Parents left, children right, as the lines' ends are drawn. */
const OPTIONS: LayoutOptions = {
  'elk.algorithm': 'layered',
  'elk.direction': 'RIGHT',
  'elk.aspectRatio': '1.6',
  'elk.edgeRouting': 'POLYLINE',
  'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
  'elk.padding': '[top=0,left=0,bottom=0,right=0]',
  'elk.spacing.nodeNode': '40',
  'elk.layered.spacing.nodeNodeBetweenLayers': '100',
  'elk.layered.spacing.edgeNodeBetweenLayers': '20',
  'elk.spacing.edgeNode': '10',
  'elk.spacing.edgeEdge': '4',
  'elk.spacing.componentComponent': '40',
};

/** The room between boxes with no tie, put in rows. */
const ALONE_GAP = 40;

/** A group drawn on its own, from (0, 0). */
interface Drawn {
  width: number;
  height: number;
  places: Map<string, { x: number; y: number }>;
}

/**
 * Arranges the boxes (F12): tied ones in groups, each group by ELK's layered
 * drawing, the groups packed together, and the boxes with no tie in rows
 * below. One ELK drawing of a whole large model would be several times
 * wider and higher (`docs/decisions/canvas-layout.md`). Same graph, same
 * places.
 */
export async function arrange(
  graph: Graph,
  elk: Pick<ELK, 'layout'>,
  onProgress: (progress: Progress) => void = () => undefined,
): Promise<Places> {
  const boxes = new Map(graph.boxes.map((box) => [box.id, box]));
  const { tied, alone } = groupBoxes(graph);
  const total = tied.length * 2;
  let done = 0;
  const step = () => onProgress({ done: (done += 1), total });
  onProgress({ done, total });

  const groupOf = new Map(
    tied.flatMap((ids, k) => ids.map((id) => [id, k] as const)),
  );
  const inside: Graph['links'][] = tied.map(() => []);
  const between = tied.map(() => new Map<number, number>());
  for (const link of graph.links) {
    const from = groupOf.get(link.from)!;
    const to = groupOf.get(link.to)!;
    if (from === to) inside[from]!.push(link);
    else {
      between[from]!.set(to, (between[from]!.get(to) ?? 0) + 1);
      between[to]!.set(from, (between[to]!.get(from) ?? 0) + 1);
    }
  }

  const drawn: Drawn[] = [];
  for (const [k, ids] of tied.entries()) {
    const members = ids.map((id) => boxes.get(id)!);
    drawn.push(await drawGroup(members, inside[k]!, elk));
    step();
  }
  const rects = packPieces(
    drawn.map(({ width, height }, k): Piece => ({
      width,
      height,
      ties: between[k]!,
    })),
    step,
  );

  const at = new Map<string, { x: number; y: number }>();
  for (const [k, { places }] of drawn.entries()) {
    const { x, y } = rects[k]!;
    for (const [id, place] of places) {
      at.set(id, { x: x + place.x, y: y + place.y });
    }
  }
  const left = Math.min(...rects.map((r) => r.x));
  const width = Math.max(...rects.map((r) => r.x + r.width)) - left;
  const bottom = Math.max(...rects.map((r) => r.y + r.height));
  const rows = inRows(
    alone.map((id) => boxes.get(id)!),
    width,
  );
  for (const [id, { x, y }] of rows) {
    at.set(
      id,
      rects.length === 0 ? { x, y } : { x: left + x, y: bottom + GRID_GAP + y },
    );
  }
  return fromOrigin(at);
}

async function drawGroup(
  boxes: readonly Box[],
  links: Graph['links'],
  elk: Pick<ELK, 'layout'>,
): Promise<Drawn> {
  const drawing: ElkNode = await elk.layout({
    id: 'group',
    layoutOptions: OPTIONS,
    children: boxes.map(({ id, width, height }) => ({ id, width, height })),
    edges: links.map(({ from, to }, k) => ({
      id: String(k),
      sources: [from],
      targets: [to],
    })),
  });
  return {
    width: drawing.width ?? 0,
    height: drawing.height ?? 0,
    places: new Map(
      (drawing.children ?? []).map((child) => [
        child.id,
        { x: child.x ?? 0, y: child.y ?? 0 },
      ]),
    ),
  };
}

/** The boxes in rows about `wanted` wide, or about as wide as high when that is wider. */
function inRows(
  boxes: readonly Box[],
  wanted: number,
): Map<string, { x: number; y: number }> {
  const area = boxes.reduce(
    (sum, box) => sum + (box.width + ALONE_GAP) * (box.height + ALONE_GAP),
    0,
  );
  const limit = Math.max(wanted, Math.sqrt(area * 1.6));
  const places = new Map<string, { x: number; y: number }>();
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  for (const { id, width, height } of boxes) {
    if (x > 0 && x + width > limit) {
      x = 0;
      y += rowHeight + ALONE_GAP;
      rowHeight = 0;
    }
    places.set(id, { x, y });
    x += width + ALONE_GAP;
    rowHeight = Math.max(rowHeight, height);
  }
  return places;
}

/** The places moved so the top left box edge is where the grid starts, rounded. */
function fromOrigin(at: ReadonlyMap<string, { x: number; y: number }>): Places {
  const places = [...at];
  const left = Math.min(...places.map(([, p]) => p.x));
  const top = Math.min(...places.map(([, p]) => p.y));
  return Object.fromEntries(
    places.map(([id, p]) => [
      id,
      {
        x: Math.round(p.x - left + GRID_ORIGIN),
        y: Math.round(p.y - top + GRID_ORIGIN),
      },
    ]),
  );
}
