import type {
  DdlColumn,
  DdlForeignKey,
  DdlKey,
  DdlTable,
} from '../ddl/types.js';
import type { EntityData, ReadonlyModel } from '../model/types.js';

/** A side of the draft: what its DDL creates, with the ids of the model. */
export interface AlterSide {
  readonly tables: readonly AlterTable[];
  readonly foreignKeys: readonly DdlForeignKey[];
}

export interface AlterTable {
  readonly id: string;
  readonly label: string;
  /** Which table it is: a label may say two (`a.b` with `c`, `a` with `b.c`). */
  readonly key: string;
  readonly table: DdlTable;
  /** Column name to attribute id. */
  readonly ids: ReadonlyMap<string, string>;
}

export const labelOf = (place: { schema?: string; name: string }): string =>
  place.schema === undefined ? place.name : `${place.schema}.${place.name}`;

export const placeKey = (place: { schema?: string; name: string }): string =>
  JSON.stringify([place.schema ?? '', place.name]);

/** The tables of the DDL with the ids of `model`: an export's names are its own. */
export function alterSide(
  model: ReadonlyModel,
  tables: readonly DdlTable[],
  foreignKeys: readonly DdlForeignKey[],
): AlterSide {
  const entities = new Map<string, EntityData>();
  for (const item of model.entities) {
    const data = item.data as EntityData;
    if (data.scope === 'logical') continue;
    const place: { schema?: string; name: string } = {
      name: data.physical?.name ?? data.id,
    };
    if (data.physical?.schema !== undefined)
      place.schema = data.physical.schema;
    entities.set(placeKey(place), data);
  }
  return {
    foreignKeys,
    tables: tables.map((table) => {
      const data = entities.get(placeKey(table));
      return {
        id: data?.id ?? labelOf(table),
        label: labelOf(table),
        key: placeKey(table),
        table,
        ids: new Map(
          data?.attributes
            .filter(({ scope }) => (scope ?? data.scope) !== 'logical')
            .map((one) => [one.physical?.name ?? one.id, one.id]),
        ),
      };
    }),
  };
}

/** A key or an index of either kind. */
export interface AlterKey extends DdlKey {
  kind: 'primary' | 'unique' | 'index';
}

/**
 * The keys of a table. `merged`: PostgreSQL makes one key of a `UNIQUE` in
 * `CREATE TABLE` with the columns of an earlier one, so the later is not there.
 */
export function keysOf(table: DdlTable, merged = false): AlterKey[] {
  const keys = everyKey(table);
  if (!merged) return keys;
  const same = (a: AlterKey, b: AlterKey) =>
    a.kind !== 'index' && a.columns.join('\0') === b.columns.join('\0');
  return keys.filter(
    (key, at) =>
      key.kind === 'index' ||
      !keys.slice(0, at).some((earlier) => same(earlier, key)),
  );
}

const everyKey = (table: DdlTable): AlterKey[] => [
  ...(table.primaryKey
    ? [{ ...table.primaryKey, kind: 'primary' as const }]
    : []),
  ...table.uniqueKeys.map((key) => ({ ...key, kind: 'unique' as const })),
  ...table.indexes.map((key) => ({ ...key, kind: 'index' as const })),
];

/**
 * Pairs by id, then what is left by name: an object deleted and made again
 * under its name is the same one in the database.
 */
export function paired<T>(
  before: readonly T[],
  after: readonly T[],
  idOf: (one: T, side: 'before' | 'after') => string,
  nameOf: (one: T) => string,
): { pairs: [T, T][]; removed: T[]; added: T[] } {
  const found = new Map<T, T>();
  const match = (keyOf: (one: T, side: 'before' | 'after') => string) => {
    const taken = new Set(found.values());
    const free = new Map(
      before
        .filter((one) => !taken.has(one))
        .map((one) => [keyOf(one, 'before'), one]),
    );
    for (const one of after) {
      if (found.has(one)) continue;
      const key = keyOf(one, 'after');
      const other = free.get(key);
      if (other === undefined) continue;
      found.set(one, other);
      free.delete(key);
    }
  };
  match(idOf);
  match(nameOf);
  const taken = new Set(found.values());
  return {
    pairs: after.flatMap((one) => {
      const other = found.get(one);
      return other === undefined ? [] : [[other, one] as [T, T]];
    }),
    removed: before.filter((one) => !taken.has(one)),
    added: after.filter((one) => !found.has(one)),
  };
}

/** A type that counts by itself, which makes its column NOT NULL. */
const COUNTING =
  /^\s*(?:small|big)?serial[248]?\s*$|\bauto_increment\b|\bas\s+identity\b/i;

/** Whether the column is NOT NULL, also by the primary key or its type. */
export const required = (table: DdlTable, column: DdlColumn): boolean =>
  column.notNull ||
  COUNTING.test(column.type) ||
  (table.primaryKey?.columns.includes(column.name) ?? false);
