import type { ReadonlyModel } from '@erdmaker/core';
import type { Level, Names } from '../state/memory';
import { ALL_TAB } from '../state/tabs';
import {
  attributeName,
  entityName,
  fitsNames,
  type Attribute,
  type Entity,
} from './names';
import { typeText } from './types';

/** A box's width when the layout gives none (FR-12). */
export const BOX_WIDTH = 196;
/** The head of a box (FR-12). */
export const HEAD_HEIGHT = 32;
/** One attribute row (FR-12). */
export const ROW_HEIGHT = 24;

export type RowKey = '' | 'PK' | 'FK' | 'PK FK';

/** One attribute row of a box (FR-12 "속성 줄", appendix F). */
export interface BoxRow {
  id: string;
  key: RowKey;
  name: string;
  type: string;
}

type Layout = ReadonlyModel['layouts'][number]['data'];

/** The tab's layout: its area's, or for the whole model the one with no `subjectArea` (FR-12). */
export function layoutOf(
  model: ReadonlyModel,
  tab: string,
): Layout | undefined {
  return model.layouts.find((item) =>
    tab === ALL_TAB
      ? item.data.subjectArea === undefined
      : item.data.subjectArea === tab,
  )?.data;
}

/** The IDs of the primary key's attributes: the first key of kind `primary` (P-32). */
function primaryKey(entity: Entity): Set<string> {
  const key = entity.keys?.find((item) => item.kind === 'primary');
  return new Set(key?.attributes ?? []);
}

/** The attributes the level shows, whatever their scope. */
function atLevel(entity: Entity, level: Level, pk: Set<string>): Attribute[] {
  if (level === 'entity') return [];
  if (level === 'attribute') return [...entity.attributes];
  return entity.attributes.filter(
    (attribute) =>
      pk.has(attribute.id) || (attribute.migratedFrom?.length ?? 0) > 0,
  );
}

/**
 * A box's layout height (appendix E.2, P-48): its height at the tab's level
 * with no row left out for the names setting, so the grid stays put when
 * the names change. The drawn height is this or less.
 */
export const layoutHeight = (entity: Entity, level: Level): number =>
  boxHeight(atLevel(entity, level, primaryKey(entity)).length);

/**
 * The rows a box shows (FR-12): none at level `entity`; at `key` the
 * primary key's attributes and the migrated ones; at `attribute` all.
 * Attributes out of the names setting's scope (their own, else the
 * entity's) are left out. The primary key's come first, each part in file
 * order. `FK` marks an attribute with a `migratedFrom` (P-32).
 */
export function boxRows(
  model: ReadonlyModel,
  entity: Entity,
  names: Names,
  level: Level,
): BoxRow[] {
  const pk = primaryKey(entity);
  const shown = atLevel(entity, level, pk).filter((attribute) =>
    fitsNames(attribute.scope ?? entity.scope, names),
  );
  const ordered = [
    ...shown.filter((attribute) => pk.has(attribute.id)),
    ...shown.filter((attribute) => !pk.has(attribute.id)),
  ];
  return ordered.map((attribute) => {
    const inPk = pk.has(attribute.id);
    const migrated = (attribute.migratedFrom?.length ?? 0) > 0;
    const key: RowKey =
      inPk && migrated ? 'PK FK' : inPk ? 'PK' : migrated ? 'FK' : '';
    return {
      id: attribute.id,
      key,
      name: attributeName(attribute, names),
      type: typeText(model, attribute, names),
    };
  });
}

/** A box's height: the head, the rows, and the 1 of the PK line when there are rows (FR-12). */
export const boxHeight = (rows: number): number =>
  HEAD_HEIGHT + rows * ROW_HEIGHT + (rows > 0 ? 1 : 0);

/** A box's head text under the names setting (FR-12 "머리"). */
export const boxTitle = (entity: Entity, names: Names): string =>
  entityName(entity, names);
