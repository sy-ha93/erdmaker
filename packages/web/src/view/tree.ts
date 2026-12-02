import type { ReadonlyModel } from '@erdmaker/core';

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
