import { compareCodeUnits } from '../compare.js';
import type { JsonValue, ReadonlyModel } from '../model/types.js';

/** What happened to an object between two versions. */
export type DiffChange = 'added' | 'removed' | 'modified';

/** One value that differs: `physical.name`, `type`, `order` of a list. An absent side has no key. */
export interface DiffField {
  field: string;
  before?: JsonValue;
  after?: JsonValue;
}

/** An attribute or a key of an entity that differs. */
export interface DiffPart {
  change: DiffChange;
  id: string;
  /** Of the later version, or of the earlier one when removed. */
  name: string;
  /** What differs when `modified`, otherwise `[]`. */
  fields: DiffField[];
}

export type DiffKind =
  | 'model'
  | 'entity'
  | 'relationship'
  | 'subtype'
  | 'subject-area'
  | 'word'
  | 'term'
  | 'domain';

/** An object of the model that differs. */
export interface DiffItem extends DiffPart {
  kind: DiffKind;
  /** An entity's: those that differ of a modified one, all of an added or a removed one. */
  attributes: DiffPart[];
  keys: DiffPart[];
}

export interface DiffCount {
  added: number;
  removed: number;
  modified: number;
}

/** What `diffModels` finds. Layouts are left out: moving a box is no change of the model. */
export interface ModelDiff {
  /** By kind in the order of `DiffKind`, then by id. */
  items: DiffItem[];
  counts: Record<DiffKind, DiffCount> & {
    /** Of modified entities only: those of an added or a removed entity go with it. */
    attribute: DiffCount;
    key: DiffCount;
    /** Modified attributes whose type, domain or DBMS type differs. */
    attributeType: number;
  };
}

export type Plain = Readonly<Record<string, unknown>>;

export const isPlain = (value: unknown): value is Plain =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Equal as JSON values: the order of an object's keys does not matter, a list's does. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) {
    return (
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, at) => same(item, b[at]))
    );
  }
  if (!isPlain(a) || !isPlain(b)) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && same(a[key], b[key]))
  );
}

/** The objects read field by field; every other value is one field. */
export const OPENED = new Set([
  'physical',
  'physical.types',
  'physicalTypes',
  'verbPhrase',
  'cardinality',
  'referentialIntegrity',
]);

function fieldsOf(
  before: Plain,
  after: Plain,
  leftOut: readonly string[] = [],
  prefix = '',
): DiffField[] {
  const found: DiffField[] = [];
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  for (const key of keys) {
    if (prefix === '' && leftOut.includes(key)) continue;
    const field = `${prefix}${key}`;
    const a = Object.hasOwn(before, key) ? before[key] : undefined;
    const b = Object.hasOwn(after, key) ? after[key] : undefined;
    if (same(a, b)) continue;
    if (
      OPENED.has(field) &&
      (a === undefined || isPlain(a)) &&
      (b === undefined || isPlain(b))
    ) {
      const inside = fieldsOf(a ?? {}, b ?? {}, [], `${field}.`);
      found.push(...inside);
      // An empty object that came or went has no field of its own to tell.
      if (inside.length > 0) continue;
    }
    found.push({
      field,
      ...(a === undefined ? {} : { before: a as JsonValue }),
      ...(b === undefined ? {} : { after: b as JsonValue }),
    });
  }
  return found;
}

interface Named {
  readonly id: string;
  readonly name?: string;
}

/** By id; of two with one id (an error of the model) the first. */
function byId<T extends Named>(list: readonly T[]): Map<string, T> {
  const map = new Map<string, T>();
  for (const item of list) if (!map.has(item.id)) map.set(item.id, item);
  return map;
}

/**
 * The parts that differ: in the later version's order, then the removed ones
 * in the earlier version's.
 */
function pairs<T extends Named>(
  before: readonly T[],
  after: readonly T[],
): { id: string; name: string; before?: T; after?: T }[] {
  const a = byId(before);
  const b = byId(after);
  return [
    ...[...b.values()].map((item) => ({
      id: item.id,
      name: item.name ?? '',
      after: item,
      ...(a.has(item.id) ? { before: a.get(item.id)! } : {}),
    })),
    ...[...a.values()]
      .filter(({ id }) => !b.has(id))
      .map((item) => ({ id: item.id, name: item.name ?? '', before: item })),
  ];
}

function partsOf<T extends Named>(
  before: readonly T[],
  after: readonly T[],
): DiffPart[] {
  const parts: DiffPart[] = [];
  for (const { id, name, before: a, after: b } of pairs(before, after)) {
    if (a === undefined) parts.push({ change: 'added', id, name, fields: [] });
    else if (b === undefined) {
      parts.push({ change: 'removed', id, name, fields: [] });
    } else {
      const fields = fieldsOf(a as unknown as Plain, b as unknown as Plain);
      if (fields.length > 0) {
        parts.push({ change: 'modified', id, name, fields });
      }
    }
  }
  return parts;
}

/** The order of the parts both versions have, when it is another one. */
function orderField(
  field: string,
  before: readonly Named[],
  after: readonly Named[],
): DiffField[] {
  const a = byId(before);
  const b = byId(after);
  const was = [...a.keys()].filter((id) => b.has(id));
  const is = [...b.keys()].filter((id) => a.has(id));
  return same(was, is) ? [] : [{ field, before: was, after: is }];
}

const zero = (): DiffCount => ({ added: 0, removed: 0, modified: 0 });

const isTypeField = ({ field }: DiffField): boolean =>
  field === 'type' || field === 'domain' || field.startsWith('physical.types.');

/**
 * What differs from `before` to `after`, object by object: ids say which
 * objects are the same one, so a renamed entity is modified and a moved file
 * is nothing. Layouts are not compared. Pure; it changes neither model.
 */
export function diffModels(
  before: ReadonlyModel,
  after: ReadonlyModel,
): ModelDiff {
  const items: DiffItem[] = [];
  const add = <T extends Named>(
    kind: DiffKind,
    a: readonly T[],
    b: readonly T[],
    /** Fields of a pair, and the parts under it. */
    compare: (
      a: T | undefined,
      b: T | undefined,
    ) => {
      fields: DiffField[];
      attributes: DiffPart[];
      keys: DiffPart[];
    } = (x, y) => ({
      fields:
        x === undefined || y === undefined
          ? []
          : fieldsOf(x as unknown as Plain, y as unknown as Plain),
      attributes: [],
      keys: [],
    }),
  ) => {
    const found: DiffItem[] = [];
    for (const { id, name, before: x, after: y } of pairs(a, b)) {
      const parts = compare(x, y);
      const change =
        x === undefined ? 'added' : y === undefined ? 'removed' : 'modified';
      if (
        change === 'modified' &&
        parts.fields.length + parts.attributes.length + parts.keys.length === 0
      ) {
        continue;
      }
      found.push({ kind, change, id, name, ...parts });
    }
    items.push(...found.sort((x, y) => compareCodeUnits(x.id, y.id)));
  };

  const manifest = (model: ReadonlyModel) =>
    model.manifest === undefined ? [] : [model.manifest.data];
  const datas = <T>(list: readonly { readonly data: T }[]) =>
    list.map(({ data }) => data);

  // The model itself is one object, whatever its id was.
  const [a] = manifest(before);
  const [b] = manifest(after);
  if (a !== undefined && b !== undefined) {
    const fields = fieldsOf(a as unknown as Plain, b as unknown as Plain);
    if (fields.length > 0) {
      items.push({
        kind: 'model',
        change: 'modified',
        id: b.id,
        name: b.name,
        fields,
        attributes: [],
        keys: [],
      });
    }
  } else if (a !== undefined || b !== undefined) {
    const { id, name } = (b ?? a)!;
    items.push({
      kind: 'model',
      change: b === undefined ? 'removed' : 'added',
      id,
      name,
      fields: [],
      attributes: [],
      keys: [],
    });
  }
  add('entity', datas(before.entities), datas(after.entities), (x, y) => ({
    fields:
      x === undefined || y === undefined
        ? []
        : [
            ...fieldsOf(x as unknown as Plain, y as unknown as Plain, [
              'attributes',
              'keys',
            ]),
            ...orderField('attributes', x.attributes, y.attributes),
            ...orderField('keys', x.keys ?? [], y.keys ?? []),
            // No key either way, once left out and once written as none.
            ...(!x.keys?.length &&
            !y.keys?.length &&
            (x.keys === undefined) !== (y.keys === undefined)
              ? [
                  {
                    field: 'keys',
                    ...(x.keys && { before: [] }),
                    ...(y.keys && { after: [] }),
                  },
                ]
              : []),
          ],
    attributes: partsOf(x?.attributes ?? [], y?.attributes ?? []),
    keys: partsOf(x?.keys ?? [], y?.keys ?? []),
  }));
  add('relationship', datas(before.relationships), datas(after.relationships));
  add('subtype', datas(before.subtypes), datas(after.subtypes));
  add('subject-area', datas(before.subjectAreas), datas(after.subjectAreas));
  const dictionary = <K extends 'words' | 'terms' | 'domains'>(
    model: ReadonlyModel,
    key: K,
  ) => model.dictionaries.flatMap(({ data }) => [...(data[key] ?? [])]);
  add('word', dictionary(before, 'words'), dictionary(after, 'words'));
  add('term', dictionary(before, 'terms'), dictionary(after, 'terms'));
  add('domain', dictionary(before, 'domains'), dictionary(after, 'domains'));

  const counts: ModelDiff['counts'] = {
    model: zero(),
    entity: zero(),
    relationship: zero(),
    subtype: zero(),
    'subject-area': zero(),
    word: zero(),
    term: zero(),
    domain: zero(),
    attribute: zero(),
    key: zero(),
    attributeType: 0,
  };
  for (const item of items) {
    counts[item.kind][item.change] += 1;
    if (item.change !== 'modified') continue;
    for (const part of item.attributes) {
      counts.attribute[part.change] += 1;
      if (part.fields.some(isTypeField)) counts.attributeType += 1;
    }
    for (const part of item.keys) counts.key[part.change] += 1;
  }
  return { items, counts };
}
