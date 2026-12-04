import type { ReadonlyModel } from '@erdmaker/core';
import { filteredEntities, type SchemaFilter } from './filter';

type Area = ReadonlyModel['subjectAreas'][number]['data'];

const byCodeUnits = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Areas with `order` by it (then by ID), then the others by ID (FR-11). */
function sortAreas(areas: Area[]): Area[] {
  return areas.sort((a, b) => {
    const ao = typeof a.order === 'number';
    const bo = typeof b.order === 'number';
    if (ao && bo && a.order !== b.order) return (a.order ?? 0) - (b.order ?? 0);
    if (ao !== bo) return ao ? -1 : 1;
    return byCodeUnits(a.id, b.id);
  });
}

/**
 * The model's subject areas as the tree lists them (FR-11): group by group
 * in `areaGroups` order, and last those of no known group.
 */
export function areasInTreeOrder(model: ReadonlyModel): Area[] {
  const areas = model.subjectAreas.map((item) => item.data);
  const groups = model.manifest?.data.areaGroups ?? [];
  const known = new Set(groups.map((group) => group.id));
  const ordered: Area[] = [];
  for (const group of groups) {
    ordered.push(...sortAreas(areas.filter((area) => area.group === group.id)));
  }
  ordered.push(
    ...sortAreas(
      areas.filter(
        (area) => area.group === undefined || !known.has(area.group),
      ),
    ),
  );
  return ordered;
}

/** One area row of the tree: its name and how many of its entities pass the filter. */
export interface TreeArea {
  id: string;
  name: string;
  count: number;
}

/** A group of the tree; `id` is `null` for "묶음 없음". */
export interface TreeGroup {
  id: string | null;
  name: string;
  areas: TreeArea[];
}

/** The tree of the left panel (FR-11): "전체" and its count, then the groups. */
export interface Tree {
  all: number;
  groups: TreeGroup[];
}

/**
 * The tree of the model under the schema filter (FR-11): every group of
 * `areaGroups` in order, and "묶음 없음" last when an area has no known group.
 * Counts are of the entities that exist and pass the filter.
 */
export function treeOf(model: ReadonlyModel, filter: SchemaFilter): Tree {
  const passing = new Set(
    filteredEntities(model, filter).map((entity) => entity.id),
  );
  const row = (area: Area): TreeArea => ({
    id: area.id,
    name: area.name,
    count: new Set(area.entities.filter((id) => passing.has(id))).size,
  });
  const ordered = areasInTreeOrder(model);
  const groups: TreeGroup[] = (model.manifest?.data.areaGroups ?? []).map(
    (group) => ({
      id: group.id,
      name: group.name,
      areas: ordered.filter((area) => area.group === group.id).map(row),
    }),
  );
  const known = new Set(groups.map((group) => group.id));
  const loose = ordered.filter(
    (area) => area.group === undefined || !known.has(area.group),
  );
  if (loose.length > 0) {
    groups.push({ id: null, name: '묶음 없음', areas: loose.map(row) });
  }
  return { all: passing.size, groups };
}
