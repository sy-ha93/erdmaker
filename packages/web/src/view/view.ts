import type { ReadonlyModel } from '@erdmaker/core';
import type { Level, Names } from '../state/memory';
import { ALL_TAB } from '../state/tabs';
import {
  boxHeight,
  boxRows,
  boxTitle,
  fitWidth,
  layoutHeight,
  layoutOf,
  type BoxRow,
} from './boxes';
import { tabMembers, type SchemaFilter } from './filter';
import { GHOST_HEIGHT, GHOST_WIDTH, ghostPositions, type Rect } from './ghosts';
import { gridPositions } from './grid';
import { markerPath, type Markers } from './markers';
import { attributeName, fitsNames, type Entity } from './names';
import {
  dashOffsets,
  routeLines,
  type LineSpec,
  type Point,
  type Side,
} from './routes';
import {
  symbolBottom,
  symbolBox,
  symbolCenter,
  symbolShape,
  symbolTop,
  type SymbolShape,
} from './subtype';

/** A box somewhere else than the model says, while it is dragged. */
export interface Moved {
  id: string;
  x: number;
  y: number;
}

/** What a tab is drawn with (decision 17, FR-11). */
export interface TabState {
  tab: string;
  names: Names;
  level: Level;
  filter: SchemaFilter;
  /** `false`: without the other areas' entities (U-17). */
  outside?: boolean;
}

/** A node of the canvas: appendix F's fields, and what only the drawing needs. */
export interface ViewNode {
  /** The entity's ID, or `subtype:<subtype id>` for a subtype (P-35). */
  id: string;
  kind: 'entity' | 'ghost' | 'subtype';
  x: number;
  y: number;
  width: number;
  height: number;
  title: string;
  rows: BoxRow[];
  /** The entity's schema, shown in the head with physical names. */
  schema?: string;
  /** The head's background from the layout (FR-12). */
  color?: string;
  /** The symbol of a subtype node. */
  symbol?: SymbolShape;
}

export type EdgeKind =
  'identifying' | 'non-identifying' | 'many-to-many' | 'subtype';

/** A line of the canvas: appendix F's fields, and what only the drawing needs. */
export interface ViewEdge {
  /** The public ID (appendix E.6, F): a member entity `super` shares its subtype's supertype leg's. */
  id: string;
  /** The line's own key for routing and drawing, distinct for every line. */
  key: string;
  kind: EdgeKind;
  parent: string;
  child: string;
  dashed: boolean;
  points: Point[];
  /** Each segment's `stroke-dashoffset` (appendix E.4 6번). */
  dashOffsets: number[];
  /** A relationship's end marks; none on subtype lines. */
  markers?: Markers;
}

export interface CanvasView {
  tab: string | null;
  nodes: ViewNode[];
  edges: ViewEdge[];
}

const byCodeUnits = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The entities of a tab as written: its area's (that exist), or all for the whole model. */
export function tabEntities(model: ReadonlyModel, tab: string): Entity[] {
  const byId = new Map(model.entities.map((item) => [item.data.id, item.data]));
  if (tab === ALL_TAB) return [...byId.values()];
  const area = model.subjectAreas.find((item) => item.data.id === tab)?.data;
  if (area === undefined) return [];
  const out: Entity[] = [];
  const seen = new Set<string>();
  for (const id of area.entities) {
    const entity = byId.get(id);
    if (entity !== undefined && !seen.has(id)) {
      seen.add(id);
      out.push(entity);
    }
  }
  return out;
}

/**
 * Where the grid puts the tab's entities with no layout node (decision 6,
 * appendix E.2 of F09), in ID order. Every such entity of the tab, drawn or
 * not, is placed by its layout height at `level`, so the filter and the
 * names setting never move a box (P-21, P-48). The canvas draws these
 * places and every `layout.placeNodes` the screen gives pins them.
 */
export function gridPlaces(
  model: ReadonlyModel,
  tab: string,
  level: Level,
): Map<string, Point> {
  const layoutNodes = layoutOf(model, tab)?.nodes ?? {};
  const placedBottoms: number[] = [];
  const unplaced: { id: string; height: number }[] = [];
  for (const entity of tabEntities(model, tab)) {
    const node = Object.hasOwn(layoutNodes, entity.id)
      ? layoutNodes[entity.id]
      : undefined;
    const height = layoutHeight(entity, level);
    if (node === undefined) unplaced.push({ id: entity.id, height });
    else placedBottoms.push(node.y + height);
  }
  return gridPositions(
    unplaced,
    placedBottoms.length > 0 ? Math.max(...placedBottoms) : undefined,
  );
}

/**
 * The nodes and lines of a tab (FR-12, FR-13, appendix E, appendix F's
 * `view()`): the boxes the names setting and the filter let through, at
 * the layout's place or on the grid; the ghosts; the subtype symbols; the
 * relationships with both ends drawn (not two ghosts) and the subtype
 * lines, routed. Nodes go boxes, ghosts, symbols, each in ID order; lines
 * go in ID order (P-22). References to missing objects are skipped.
 * `moved` draws one box at another place, so the lines, ghosts and symbols
 * follow it while it is dragged, as they will once it is dropped there.
 */
export function buildView(
  model: ReadonlyModel,
  state: TabState,
  moved?: Moved,
): CanvasView {
  const { tab, names, level, filter } = state;
  const members = tabMembers(model, tab, names, filter);
  if (state.outside === false) members.ghosts.clear();
  const layout = layoutOf(model, tab);
  const layoutNodes = layout?.nodes ?? {};
  const entityById = new Map(
    model.entities.map((item) => [item.data.id, item.data]),
  );

  const grid = gridPlaces(model, tab, level);

  const rects = new Map<string, Rect>();
  const nodes: ViewNode[] = [];
  for (const id of [...members.boxes].sort(byCodeUnits)) {
    const entity = entityById.get(id)!;
    const rows = boxRows(model, entity, names, level);
    const node = Object.hasOwn(layoutNodes, id) ? layoutNodes[id] : undefined;
    const place = moved?.id === id ? moved : (node ?? grid.get(id)!);
    const title = boxTitle(entity, names);
    const schema = names === 'physical' ? entity.physical?.schema : undefined;
    const box: ViewNode = {
      id,
      kind: 'entity',
      x: place.x,
      y: place.y,
      width: node?.width ?? fitWidth(title, schema, rows),
      height: boxHeight(rows.length),
      title,
      rows,
    };
    if (schema !== undefined) box.schema = schema;
    if (node?.color !== undefined) box.color = node.color;
    nodes.push(box);
    rects.set(id, box);
  }
  const ghostPlaces = ghostPositions([...members.ghosts], nodes);
  for (const id of [...members.ghosts].sort(byCodeUnits)) {
    const place = ghostPlaces.get(id);
    if (place === undefined) continue;
    const ghost: ViewNode = {
      id,
      kind: 'ghost',
      x: place.x,
      y: place.y,
      width: GHOST_WIDTH,
      height: GHOST_HEIGHT,
      title: boxTitle(entityById.get(id)!, names),
      rows: [],
    };
    nodes.push(ghost);
    rects.set(id, ghost);
  }
  const isGhost = (id: string) => members.ghosts.has(id) && rects.has(id);
  const drawn = (id: string) => rects.has(id);

  const lines: LineSpec[] = [];
  const edges: Omit<ViewEdge, 'points' | 'dashOffsets'>[] = [];
  const relationships = new Map<
    string,
    ReadonlyModel['relationships'][number]['data']
  >();
  const layoutEdges = layout?.edges ?? {};
  for (const { data } of model.relationships) {
    if (relationships.has(data.id)) continue;
    if (!fitsNames(data.scope, names)) continue;
    if (!drawn(data.parent) || !drawn(data.child)) continue;
    if (isGhost(data.parent) && isGhost(data.child)) continue;
    relationships.set(data.id, data);
    edges.push({
      id: data.id,
      key: data.id,
      kind: data.kind,
      parent: data.parent,
      child: data.child,
      dashed: data.kind === 'non-identifying',
    });
    if (data.parent === data.child) {
      lines.push({ id: data.id, loop: data.parent });
      continue;
    }
    const edge = Object.hasOwn(layoutEdges, data.id)
      ? layoutEdges[data.id]
      : undefined;
    lines.push({
      id: data.id,
      start: { rect: data.parent, side: edge?.parentSide },
      end: { rect: data.child, side: edge?.childSide },
      waypoints: edge?.waypoints,
    });
  }

  // Subtypes: drawn when the supertype is and at least one member line is
  // (FR-11); the 44 shift counts the drawn ones of a supertype (P-31).
  const shifts = new Map<string, number>();
  const symbolNodes: ViewNode[] = [];
  const subtypes = [...model.subtypes]
    .map((item) => item.data)
    .sort((a, b) => byCodeUnits(a.id, b.id));
  const seenSubtypes = new Set<string>();
  for (const subtype of subtypes) {
    if (seenSubtypes.has(subtype.id)) continue;
    seenSubtypes.add(subtype.id);
    if (!fitsNames(subtype.scope, names)) continue;
    const supertype = rects.get(subtype.supertype);
    if (supertype === undefined) continue;
    const memberIds: string[] = [];
    for (const member of subtype.members) {
      const id = member.entity;
      if (memberIds.includes(id) || id === subtype.supertype) continue;
      if (!drawn(id)) continue;
      if (isGhost(id) && isGhost(subtype.supertype)) continue;
      memberIds.push(id);
    }
    if (memberIds.length === 0) continue;
    const k = shifts.get(subtype.supertype) ?? 0;
    shifts.set(subtype.supertype, k + 1);
    const center = symbolCenter(supertype, k);
    const box = symbolBox(center);
    const discriminator =
      subtype.discriminator === undefined
        ? undefined
        : entityById
            .get(subtype.supertype)
            ?.attributes.find((item) => item.id === subtype.discriminator);
    // Subtypes have their own ID space (P-35): an entity may have the same ID.
    const nodeId = `subtype:${subtype.id}`;
    symbolNodes.push({
      id: nodeId,
      kind: 'subtype',
      ...box,
      title:
        subtype.discriminator === undefined
          ? ''
          : discriminator === undefined
            ? subtype.discriminator
            : attributeName(discriminator, names),
      rows: [],
      symbol: symbolShape(center, subtype.completeness, subtype.exclusivity),
    });
    const symbolKey = `\u0000subtype\u0000${subtype.id}`;
    rects.set(symbolKey, box);
    const superId = `${subtype.id}:super`;
    // No entity ID starts with U+0000, so no member line has this key; it sorts
    // where the public ID did against every line it can share a side with.
    const superKey = `${subtype.id}:\u0000super`;
    edges.push({
      id: superId,
      key: superKey,
      kind: 'subtype',
      parent: subtype.supertype,
      child: nodeId,
      dashed: false,
    });
    lines.push({
      id: superKey,
      start: { rect: subtype.supertype, side: 'bottom' },
      end: { rect: symbolKey, side: 'top', point: symbolTop(center) },
    });
    for (const id of memberIds) {
      const lineId = `${subtype.id}:${id}`;
      edges.push({
        id: lineId,
        key: lineId,
        kind: 'subtype',
        parent: nodeId,
        child: id,
        dashed: false,
      });
      lines.push({
        id: lineId,
        start: { rect: symbolKey, side: 'bottom', point: symbolBottom(center) },
        end: { rect: id },
        member: true,
      });
    }
  }
  nodes.push(...symbolNodes);

  const routes = routeLines(rects, lines);
  const sidesOf = new Map<string, { parent: Side; child: Side }>();
  for (const line of lines) {
    if ('loop' in line)
      sidesOf.set(line.id, { parent: 'right', child: 'bottom' });
  }
  const out: ViewEdge[] = edges
    .sort((a, b) => byCodeUnits(a.id, b.id) || byCodeUnits(a.key, b.key))
    .map((edge) => {
      const points = routes.get(edge.key)!;
      const full: ViewEdge = {
        ...edge,
        points,
        dashOffsets: dashOffsets(points),
      };
      const relationship = relationships.get(edge.id);
      if (edge.kind !== 'subtype' && relationship !== undefined) {
        full.markers = markerPath(
          points,
          sidesOf.get(edge.key) ?? endSides(points),
          relationship,
        );
      }
      return full;
    });
  return { tab, nodes, edges: out };
}

/** The sides a routed line leaves and enters by, read off its end segments. */
function endSides(points: readonly Point[]): { parent: Side; child: Side } {
  const toward = (from: Point, next: Point | undefined): Side => {
    if (next === undefined) return 'right';
    if (next.x > from.x) return 'right';
    if (next.x < from.x) return 'left';
    return next.y > from.y ? 'bottom' : 'top';
  };
  return {
    parent: toward(points[0], points[1]),
    child: toward(points[points.length - 1], points[points.length - 2]),
  };
}

/** Appendix F's `view()` of a canvas view: only its fields, nothing for the drawing. */
export function publicView(view: CanvasView) {
  return {
    tab: view.tab,
    nodes: view.nodes.map((node) => ({
      id: node.id,
      kind: node.kind,
      x: node.x,
      y: node.y,
      width: node.width,
      height: node.height,
      title: node.title,
      rows: node.rows.map((row) => ({ ...row })),
    })),
    edges: view.edges.map((edge) => ({
      id: edge.id,
      kind: edge.kind,
      parent: edge.parent,
      child: edge.child,
      dashed: edge.dashed,
      points: edge.points.map((point) => ({ ...point })),
    })),
  };
}
