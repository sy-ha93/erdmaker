import type { ReadonlyModel } from '@erdmaker/core';
import type { Names } from '../state/memory';
import { filteredEntities, type SchemaFilter } from './filter';
import {
  attributeName,
  entityName,
  otherEntityName,
  scopeMark,
  type Entity,
} from './names';

/** How many results the search shows (FR-11). */
export const SEARCH_LIMIT = 50;

/** An entity row of the list or of the search results (FR-11). */
export interface EntityHit {
  kind: 'entity';
  entity: string;
  name: string;
  other?: string;
  mark?: string;
}

/** An attribute result: "`<속성 이름>` · `<엔터티 이름>`" (FR-11). */
export interface AttributeHit {
  kind: 'attribute';
  entity: string;
  attribute: string;
  name: string;
  entityName: string;
}

export type Hit = EntityHit | AttributeHit;

export interface SearchResult {
  /** At most `SEARCH_LIMIT`, entities first. */
  hits: Hit[];
  /** How many more matched: "외 `<n>`건". */
  more: number;
}

const byCodeUnits = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The query as compared (FR-11): trimmed, NFC, lower case. */
export const normalizeQuery = (text: string): string =>
  text.trim().normalize('NFC').toLowerCase();

/** 0 when a field is the query, 1 when one starts with it, 2 when one holds it, else `undefined`. */
function rank(
  fields: readonly (string | undefined)[],
  query: string,
): number | undefined {
  let best: number | undefined;
  for (const field of fields) {
    if (field === undefined) continue;
    const text = field.normalize('NFC').toLowerCase();
    const r =
      text === query
        ? 0
        : text.startsWith(query)
          ? 1
          : text.includes(query)
            ? 2
            : undefined;
    if (r !== undefined && (best === undefined || r < best)) best = r;
  }
  return best;
}

function entityHit(entity: Entity, names: Names): EntityHit {
  const hit: EntityHit = {
    kind: 'entity',
    entity: entity.id,
    name: entityName(entity, names),
  };
  const other = otherEntityName(entity, names);
  if (other !== undefined) hit.other = other;
  const mark = scopeMark(entity.scope);
  if (mark !== undefined) hit.mark = mark;
  return hit;
}

/**
 * The entity list (FR-11): every entity the filter lets through, by shown
 * name in code-unit order, then by ID.
 */
export function entityList(
  model: ReadonlyModel,
  names: Names,
  filter: SchemaFilter,
): EntityHit[] {
  return filteredEntities(model, filter)
    .map((entity) => entityHit(entity, names))
    .sort(
      (a, b) => byCodeUnits(a.name, b.name) || byCodeUnits(a.entity, b.entity),
    );
}

/**
 * The search (FR-11) over the entities the filter lets through: their
 * logical and physical names and IDs, and those of their attributes.
 * Entities first, then attributes; within each, whole matches, then
 * prefixes, then the rest; then by shown name and by ID (an attribute by its
 * entity's ID and its place). `undefined` when the query is empty.
 */
export function search(
  model: ReadonlyModel,
  query: string,
  names: Names,
  filter: SchemaFilter,
): SearchResult | undefined {
  const q = normalizeQuery(query);
  if (q === '') return undefined;
  const entities: { hit: EntityHit; rank: number }[] = [];
  const attributes: { hit: AttributeHit; rank: number; place: number }[] = [];
  for (const entity of filteredEntities(model, filter)) {
    const er = rank([entity.name, entity.physical?.name, entity.id], q);
    if (er !== undefined) {
      entities.push({ hit: entityHit(entity, names), rank: er });
    }
    entity.attributes.forEach((attribute, place) => {
      const ar = rank(
        [attribute.name, attribute.physical?.name, attribute.id],
        q,
      );
      if (ar === undefined) return;
      attributes.push({
        hit: {
          kind: 'attribute',
          entity: entity.id,
          attribute: attribute.id,
          name: attributeName(attribute, names),
          entityName: entityName(entity, names),
        },
        rank: ar,
        place,
      });
    });
  }
  entities.sort(
    (a, b) =>
      a.rank - b.rank ||
      byCodeUnits(a.hit.name, b.hit.name) ||
      byCodeUnits(a.hit.entity, b.hit.entity),
  );
  attributes.sort(
    (a, b) =>
      a.rank - b.rank ||
      byCodeUnits(a.hit.name, b.hit.name) ||
      byCodeUnits(a.hit.entity, b.hit.entity) ||
      a.place - b.place,
  );
  const all: Hit[] = [
    ...entities.map((item) => item.hit),
    ...attributes.map((item) => item.hit),
  ];
  return {
    hits: all.slice(0, SEARCH_LIMIT),
    more: Math.max(0, all.length - SEARCH_LIMIT),
  };
}
