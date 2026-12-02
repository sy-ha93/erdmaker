import type { ReadonlyModel } from '@erdmaker/core';
import type { Names } from '../state/memory';
import { fitsNames, type Entity } from './names';

/** The tab of the whole model (P-04). */
const ALL = '*';

/** The schema filter: `undefined` is every schema, `null` the entities with none (appendix C). */
export type SchemaFilter = string | null | undefined;

/** One item of the schema filter's `<select>` (FR-11). */
export interface FilterOption {
  value: SchemaFilter;
  label: string;
}

/**
 * The schema filter's items (FR-11): "전체 스키마", the `schemas` names as
 * written, then "(스키마 없음)" when an entity has no `physical.schema`.
 * Empty when the model has no `schemas` and no entity names a schema: then
 * the filter is not shown.
 */
export function filterOptions(model: ReadonlyModel): FilterOption[] {
  const schemas = model.manifest?.data.schemas ?? [];
  const entities = model.entities.map((item) => item.data);
  const named = entities.some(
    (entity) => entity.physical?.schema !== undefined,
  );
  if (schemas.length === 0 && !named) return [];
  const options: FilterOption[] = [
    { value: undefined, label: '전체 스키마' },
    ...schemas.map((schema) => ({ value: schema.name, label: schema.name })),
  ];
  if (entities.some((entity) => entity.physical?.schema === undefined)) {
    options.push({ value: null, label: '(스키마 없음)' });
  }
  return options;
}

/** Whether the filter lets the entity through (FR-11). */
export function passesFilter(entity: Entity, filter: SchemaFilter): boolean {
  if (filter === undefined) return true;
  const schema = entity.physical?.schema;
  return filter === null ? schema === undefined : schema === filter;
}

/** The model's entities the filter lets through, in file order. */
export function filteredEntities(
  model: ReadonlyModel,
  filter: SchemaFilter,
): Entity[] {
  return model.entities
    .map((item) => item.data)
    .filter((entity) => passesFilter(entity, filter));
}

/** What a tab draws: its boxes and its ghosts (FR-12, decision 18). */
export interface TabMembers {
  boxes: Set<string>;
  ghosts: Set<string>;
}

/**
 * The entities a tab draws under the names setting and the filter: the
 * area's entities (all of them for the whole model) that fit both, and the
 * ghosts, entities out of the area that fit both and are tied to a box by a
 * relationship or a subtype drawn under the names setting (appendix E.3,
 * P-17). The whole model has no ghosts. References to missing entities are
 * skipped (FR-06).
 */
export function tabMembers(
  model: ReadonlyModel,
  tab: string,
  names: Names,
  filter: SchemaFilter,
): TabMembers {
  const shows = new Map<string, boolean>();
  for (const { data } of model.entities) {
    shows.set(
      data.id,
      fitsNames(data.scope, names) && passesFilter(data, filter),
    );
  }
  const shown = (id: string) => shows.get(id) === true;
  const boxes = new Set<string>();
  const ghosts = new Set<string>();
  if (tab === ALL) {
    for (const [id, show] of shows) if (show) boxes.add(id);
    return { boxes, ghosts };
  }
  const area = model.subjectAreas.find((item) => item.data.id === tab)?.data;
  if (area === undefined) return { boxes, ghosts };
  for (const id of area.entities) if (shown(id)) boxes.add(id);
  const inArea = new Set<string>(area.entities);
  const tie = (a: string, b: string) => {
    if (boxes.has(a) && !inArea.has(b) && shown(b)) ghosts.add(b);
    if (boxes.has(b) && !inArea.has(a) && shown(a)) ghosts.add(a);
  };
  for (const { data } of model.relationships) {
    if (fitsNames(data.scope, names)) tie(data.parent, data.child);
  }
  for (const { data } of model.subtypes) {
    if (!fitsNames(data.scope, names)) continue;
    for (const member of data.members) tie(data.supertype, member.entity);
  }
  return { boxes, ghosts };
}

/** Whether the tab draws the entity, as a box or a ghost (FR-12 "선택"). */
export function tabDraws(
  model: ReadonlyModel,
  tab: string,
  names: Names,
  filter: SchemaFilter,
  entity: string,
): boolean {
  const { boxes, ghosts } = tabMembers(model, tab, names, filter);
  return boxes.has(entity) || ghosts.has(entity);
}
