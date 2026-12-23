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

/** A ghost's width, and the width new boxes are centered by. */
export const BOX_WIDTH = 196;
/** A box fits its texts between these when the layout gives no width. */
export const MIN_BOX_WIDTH = 160;
/** Under the grid's column spacing (340), so fitted boxes never meet. */
export const MAX_BOX_WIDTH = 280;
/** The head of a box, its line under it included. */
export const HEAD_HEIGHT = 26;
/** One attribute row. */
export const ROW_HEIGHT = 18;
/** The space above the first row and under the last one. */
export const BODY_PAD = 4;
/** The band between the primary key's rows and the rest, with its line. */
export const DIVIDER_HEIGHT = 7;
/** A box's side padding, and the slot of a row's key mark. */
export const BOX_PAD = 8;
export const KEY_WIDTH = 22;
/** Between a row's name and its type, and the head's title and schema. */
export const TEXT_GAP = 12;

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

/** A box's body under the head: the padding, the rows and the PK divider. */
export const bodyHeight = (rows: number): number =>
  rows > 0 ? rows * ROW_HEIGHT + 2 * BODY_PAD + DIVIDER_HEIGHT : 0;

/** A box's height: the head and the body. */
export const boxHeight = (rows: number): number =>
  HEAD_HEIGHT + bodyHeight(rows);

/**
 * About how wide a text is at `size` px in the box's font. An estimate, so
 * the view needs no DOM and is the same everywhere; a text it undershoots
 * ends in an ellipsis.
 */
export function textWidth(text: string, size: number): number {
  let ems = 0;
  for (const char of text) {
    if (char.codePointAt(0)! >= 0x1100) ems += 0.96;
    else if (/[ilIjtfr.,:;'|!()[\] ]/.test(char)) ems += 0.42;
    else if (/[MWmw@%]/.test(char)) ems += 0.98;
    else if (/[A-Z_]/.test(char)) ems += 0.74;
    else ems += 0.64;
  }
  return ems * size;
}

/** The key mark a row shows: `PF` for a primary key that is a foreign key. */
export const keyMark = (key: RowKey): string => (key === 'PK FK' ? 'PF' : key);

/** A box's width from its head and rows, between the bounds above. */
export function fitWidth(
  title: string,
  schema: string | undefined,
  rows: readonly BoxRow[],
): number {
  // The title is bold (about 5% wider).
  let width = textWidth(title, 12.5) * 1.05 + 2 * BOX_PAD;
  if (schema !== undefined) width += textWidth(schema, 11) + TEXT_GAP;
  for (const row of rows) {
    const type = row.type === '' ? 0 : TEXT_GAP + textWidth(row.type, 11);
    width = Math.max(
      width,
      2 * BOX_PAD + KEY_WIDTH + textWidth(row.name, 12) + type,
    );
  }
  return Math.min(
    MAX_BOX_WIDTH,
    Math.max(MIN_BOX_WIDTH, Math.ceil(width / 4) * 4),
  );
}

/** A box's head text under the names setting (FR-12 "머리"). */
export const boxTitle = (entity: Entity, names: Names): string =>
  entityName(entity, names);
