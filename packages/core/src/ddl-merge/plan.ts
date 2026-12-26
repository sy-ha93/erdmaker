import { compareCodeUnits } from '../compare.js';
import { ddlDialects } from '../ddl/dialects/index.js';
import type { DdlDialect } from '../ddl/types.js';
import type { DdlImportDialect } from '../ddl-import/types.js';
import type { DiffChange, DiffField } from '../diff/diff.js';
import type { ReadonlyModel } from '../model/types.js';
import {
  type Column,
  type ForeignKey,
  linkedSchemasOf,
  type Side,
  sideOf,
  type Table,
  type TableKey,
} from './sides.js';

/** One thing the database has otherwise than the model; the unit that is taken or not. */
export interface MergeItem {
  /** The same for the same model, DDL and renames. */
  id: string;
  kind: 'entity' | 'attribute' | 'key' | 'relationship';
  change: DiffChange;
  /** The table: `schema.name`. */
  table: string;
  /** The table's, column's, key's or foreign key's name. */
  name: string;
  /** Of `modified`; the values as text. */
  fields: DiffField[];
  /** Items that must be taken with it. */
  needs: string[];
  /**
   * Whether to take it unless a person says otherwise. A table or a foreign
   * key the DDL does not have is not: a dump of some tables has not the
   * others, and many databases have no foreign keys.
   */
  suggested: boolean;
  /**
   * Of a key: the attributes (`table.column`) that go with it, given by a
   * link this merge does not compare (a logical one, a subtype's). Not suggested.
   */
  loses?: string[];
  /** The logical relationships that refer to the key: it cannot be taken before they are changed. */
  usedBy?: string[];
  /** Of a column: the domain it no longer has when it is taken. */
  detaches?: string;
  /** Of a table: its schema, which `model.yaml` does not list. Refused until it does. */
  missingSchema?: string;
}

/** What differs and cannot be taken: a foreign key's column has the type of the parent's in the model. */
export interface MergeNote {
  table: string;
  name: string;
  field: 'type';
  before: string | undefined;
  after: string | undefined;
}

/** An object of the model said to be another name in the DDL. */
export interface MergeRename {
  /** The id of the entity. */
  entity: string;
  /** The id of the attribute; absent: the table itself. */
  attribute?: string;
  /** The name in the DDL: a table's `schema.name`, a column's name. */
  to: string;
}

/** A rename that may explain a missing and a new object. Never taken by itself. */
export interface MergeCandidate extends MergeRename {
  /** The table and the name it has in the model. */
  table: string;
  from: string;
}

export interface MergePlan {
  /** By table, then as listed: the table, its columns, keys, foreign keys. */
  items: MergeItem[];
  candidates: MergeCandidate[];
  notes: MergeNote[];
}

export interface MergeOptions {
  renames?: readonly MergeRename[];
}

export interface FkChange {
  item: MergeItem;
  now?: ForeignKey;
  next?: ForeignKey;
  /** The relationship is made anew: its columns, key or kind differ. */
  rebuild?: true;
}

/** What `planDdlMerge` found, with what the commands are made from. */
export interface Found {
  plan: MergePlan;
  dialect: DdlDialect;
  now: Side;
  next: Side;
  /** Table and column of the model → of the DDL, and back. */
  tables: Map<Table, Table>;
  tablesBack: Map<Table, Table>;
  columns: Map<Column, Column>;
  columnsBack: Map<Column, Column>;
  keysBack: Map<TableKey, TableKey>;
  entities: Map<string, { item: MergeItem; now?: Table; next?: Table }>;
  attributes: Map<string, { item: MergeItem; now?: Column; next?: Column }>;
  keys: Map<string, { item: MergeItem; now?: TableKey; next?: TableKey }>;
  foreignKeys: Map<string, FkChange>;
}

const itemId = (
  change: DiffChange,
  kind: MergeItem['kind'],
  table: string,
  name: string,
) => `${change} ${kind} ${JSON.stringify([table, name])}`;

const names = (columns: readonly Column[]) =>
  columns
    .map(({ name }) => (/[\s,"]/.test(name) ? JSON.stringify(name) : name))
    .join(', ');

const inPrimary = (columns: readonly Column[], table: Table): boolean => {
  const primary = table.keys.find((key) => key.kind === 'primary');
  return (
    primary !== undefined &&
    columns.every((column) => primary.columns.includes(column))
  );
};

const identifying = (fk: ForeignKey) =>
  inPrimary(
    fk.pairs.map(([, column]) => column),
    fk.child,
  );

function differing(
  fields: readonly (readonly [
    string,
    string | boolean | undefined,
    string | boolean | undefined,
  ])[],
): DiffField[] {
  const out: DiffField[] = [];
  for (const [field, before, after] of fields) {
    if (before === after) continue;
    out.push({
      field,
      ...(before === undefined ? {} : { before }),
      ...(after === undefined ? {} : { after }),
    });
  }
  return out;
}

/** The share of letter pairs two names have in common, 0 to 1. */
function likeness(a: string, b: string): number {
  const pairs = (text: string) => {
    const low = text.toLowerCase();
    const out: string[] = [];
    for (let i = 0; i + 1 < low.length; i += 1) out.push(low.slice(i, i + 2));
    return out;
  };
  const left = pairs(a);
  const right = pairs(b);
  if (left.length + right.length === 0) return 0;
  let common = 0;
  const rest = [...right];
  for (const pair of left) {
    const at = rest.indexOf(pair);
    if (at < 0) continue;
    rest.splice(at, 1);
    common += 1;
  }
  return (2 * common) / (left.length + right.length);
}

/** One-to-one pairs of the highest score first. */
function bestPairs<A, B>(
  left: readonly A[],
  right: readonly B[],
  score: (a: A, b: B) => number,
): (readonly [A, B])[] {
  const all: { a: A; b: B; score: number }[] = [];
  for (const a of left) {
    for (const b of right) {
      const found = score(a, b);
      if (found > 0) all.push({ a, b, score: found });
    }
  }
  all.sort((x, y) => y.score - x.score);
  const used = new Set<unknown>();
  const out: (readonly [A, B])[] = [];
  for (const { a, b } of all) {
    if (used.has(a) || used.has(b)) continue;
    used.add(a);
    used.add(b);
    out.push([a, b]);
  }
  return out;
}

export function findMerge(
  model: ReadonlyModel,
  imported: ReadonlyModel,
  dialectId: DdlImportDialect,
  options: MergeOptions = {},
): Found {
  const dialect = ddlDialects[dialectId];
  const linked = linkedSchemasOf(model);
  const now = sideOf(model, dialect, linked);
  const next = sideOf(imported, dialect, linked);
  const fold = (name: string) => dialect.nameKey(name);
  const renames = options.renames ?? [];

  // Tables: a rename the person said, then schema and name, then the name
  // alone where one side says no schema.
  const tables = new Map<Table, Table>();
  const tablesBack = new Map<Table, Table>();
  const pairTables = (a: Table, b: Table) => {
    tables.set(a, b);
    tablesBack.set(b, a);
  };
  for (const { entity, attribute, to } of renames) {
    if (attribute !== undefined) continue;
    const a = now.tables.find((table) => table.data.id === entity);
    const b = next.tables.find((table) => table.label === to);
    if (a && b && !tables.has(a) && !tablesBack.has(b)) pairTables(a, b);
  }
  const place = (table: Table) =>
    `${fold(table.schema ?? '')}\u0000${fold(table.name)}`;
  const byPlace = new Map<string, Table>();
  const byName = new Map<string, Table[]>();
  for (const table of next.tables) {
    if (tablesBack.has(table)) continue;
    byPlace.set(place(table), table);
  }
  for (const table of now.tables) {
    const other = byPlace.get(place(table));
    if (other && !tables.has(table) && !tablesBack.has(other)) {
      pairTables(table, other);
    }
  }
  for (const table of next.tables) {
    if (tablesBack.has(table)) continue;
    const list = byName.get(fold(table.name)) ?? [];
    list.push(table);
    byName.set(fold(table.name), list);
  }
  const left = now.tables.filter((table) => !tables.has(table));
  const alike = (table: Table, other: Table) =>
    fold(table.name) === fold(other.name) &&
    (other.schema === undefined || table.schema === undefined);
  // Only where each is the other's one choice.
  const pairsByName = left.flatMap((table) => {
    const found = (byName.get(fold(table.name)) ?? []).filter((other) =>
      alike(table, other),
    );
    if (found.length !== 1) return [];
    const [other] = found;
    return left.filter((one) => alike(one, other!)).length === 1
      ? [[table, other!] as const]
      : [];
  });
  for (const [table, other] of pairsByName) pairTables(table, other);

  const columns = new Map<Column, Column>();
  const columnsBack = new Map<Column, Column>();
  const pairColumns = (a: Column, b: Column) => {
    columns.set(a, b);
    columnsBack.set(b, a);
  };
  for (const [table, other] of tables) {
    for (const { entity, attribute, to } of renames) {
      if (entity !== table.data.id || attribute === undefined) continue;
      const a = table.byId.get(attribute);
      const b = other.columns.find((column) => column.name === to);
      if (a && b && !columns.has(a) && !columnsBack.has(b)) pairColumns(a, b);
    }
    const named = new Map(other.columns.map((one) => [fold(one.name), one]));
    for (const column of table.columns) {
      const found = named.get(fold(column.name));
      if (found && !columns.has(column) && !columnsBack.has(found)) {
        pairColumns(column, found);
      }
    }
  }

  const found: Found = {
    plan: { items: [], candidates: [], notes: [] },
    dialect,
    now,
    next,
    tables,
    tablesBack,
    columns,
    columnsBack,
    keysBack: new Map(),
    entities: new Map(),
    attributes: new Map(),
    keys: new Map(),
    foreignKeys: new Map(),
  };
  /** The items of one table, and where the table's name sorts. */
  const items: MergeItem[] = [];
  const taken = new Set<string>();
  const make = (
    change: DiffChange,
    kind: MergeItem['kind'],
    table: string,
    name: string,
    fields: DiffField[] = [],
    suggested = true,
  ): MergeItem => {
    let id = itemId(change, kind, table, name);
    for (let n = 2; taken.has(id); n += 1) {
      id = `${itemId(change, kind, table, name)} ${n}`;
    }
    taken.add(id);
    const item: MergeItem = {
      id,
      kind,
      change,
      table,
      name,
      fields,
      needs: [],
      suggested,
    };
    items.push(item);
    return item;
  };

  // Which key is which: the primary keys, then by name, then by what they hold.
  const holds = (a: TableKey, b: TableKey) =>
    a.columns.length === b.columns.length &&
    a.columns.every((column, k) => columns.get(column) === b.columns[k]);
  const keyPairs = new Map<
    Table,
    {
      pairs: (readonly [TableKey, TableKey])[];
      left: TableKey[];
      right: TableKey[];
    }
  >();
  for (const [table, other] of tables) {
    const left = [...table.keys];
    const right = [...other.keys];
    const pairs: (readonly [TableKey, TableKey])[] = [];
    const match = (same: (a: TableKey, b: TableKey) => boolean) => {
      for (const a of [...left]) {
        const b = right.find((one) => same(a, one));
        if (!b) continue;
        left.splice(left.indexOf(a), 1);
        right.splice(right.indexOf(b), 1);
        pairs.push([a, b]);
        found.keysBack.set(b, a);
      }
    };
    match((a, b) => a.kind === 'primary' && b.kind === 'primary');
    match(
      (a, b) =>
        a.kind !== 'primary' &&
        b.kind !== 'primary' &&
        fold(a.name) === fold(b.name),
    );
    match((a, b) => a.kind === b.kind && holds(a, b));
    keyPairs.set(table, { pairs, left, right });
  }
  /** Whether what `key` was is no key to refer to any more. */
  const unusable = (key: TableKey) => {
    const kept = keyPairs.get(key.table);
    return (
      kept !== undefined &&
      (kept.left.includes(key) ||
        kept.pairs.some(
          ([a, b]) => a === key && (b.kind === 'inversion' || !holds(a, b)),
        ))
    );
  };

  // The foreign keys, before the columns and keys that depend on them.
  const changes: FkChange[] = [];
  const nextMigrated = new Set<Column>();
  for (const fk of next.foreignKeys) {
    for (const [, column] of fk.pairs) nextMigrated.add(column);
  }
  const signature = (fk: ForeignKey, own: (column: Column) => string) =>
    fk.pairs
      .map(([a, b]) => `${own(a)}>${own(b)}`)
      .sort(compareCodeUnits)
      .join('\u0000');
  const nowKey = (column: Column) =>
    JSON.stringify([column.table.data.id, column.data.id]);
  const nextKey = (column: Column) => {
    const same = columnsBack.get(column);
    return same
      ? nowKey(same)
      : JSON.stringify([column.table.label, column.name, 'new']);
  };
  const waiting = new Map<string, ForeignKey[]>();
  for (const fk of next.foreignKeys) {
    const key = signature(fk, nextKey);
    waiting.set(key, [...(waiting.get(key) ?? []), fk]);
  }
  const usedNext = new Set<ForeignKey>();
  const lost: ForeignKey[] = [];
  // Migrated by a link this merge does not touch: a subtype member's.
  const held = new Set<Column>();
  // Those of the same name first: another over the same columns may not take it.
  const matched = new Map<ForeignKey, ForeignKey>();
  for (const named of [true, false]) {
    for (const fk of now.foreignKeys) {
      if (matched.has(fk)) continue;
      const other = (waiting.get(signature(fk, nowKey)) ?? []).find(
        (one) =>
          !usedNext.has(one) && (!named || fold(one.name) === fold(fk.name)),
      );
      if (!other) continue;
      usedNext.add(other);
      matched.set(fk, other);
    }
  }
  for (const fk of now.foreignKeys) {
    const other = matched.get(fk);
    if (!fk.relationship) {
      for (const [, column] of fk.pairs) held.add(column);
      continue;
    }
    if (!other) {
      lost.push(fk);
      continue;
    }
    // It refers to another key of the same columns: its own is going.
    const rekeyed =
      unusable(fk.key) && found.keysBack.get(other.key) !== fk.key;
    const rebuild =
      rekeyed ||
      (fk.key.kind === 'primary') !== (other.key.kind === 'primary') ||
      identifying(fk) !== identifying(other);
    const optional = fk.pairs.some(
      ([, column]) => column.notNull !== columns.get(column)?.notNull,
    );
    const nullable = (one: ForeignKey) =>
      one.pairs.some(([, column]) => !column.notNull);
    const fields = differing([
      ['physical.name', fk.name, other.name],
      ['onDelete', fk.onDelete, other.onDelete],
      ['onUpdate', fk.onUpdate, other.onUpdate],
      rekeyed
        ? ['parentKey', fk.key.name, other.key.name]
        : ['parentKey', fk.key.kind, other.key.kind],
      ['identifying', identifying(fk), identifying(other)],
      ...(optional
        ? ([['nullable', nullable(fk), nullable(other)]] as const)
        : []),
    ]);
    if (fields.length === 0) continue;
    const item = make(
      'modified',
      'relationship',
      fk.child.label,
      fk.name,
      fields,
    );
    changes.push({
      item,
      now: fk,
      next: other,
      ...(rebuild ? { rebuild } : {}),
    });
  }
  const memberOf = (fk: ForeignKey) =>
    now.foreignKeys.some(
      (one) =>
        !one.relationship &&
        // Its own is there: this is another between the same tables.
        !matched.has(one) &&
        tables.get(one.child) === fk.child &&
        tables.get(one.parent) === fk.parent,
    );
  const gained = next.foreignKeys.filter(
    (fk) => !usedNext.has(fk) && !memberOf(fk),
  );
  for (const fk of lost) {
    const at = gained.findIndex(
      (one) =>
        tables.get(fk.child) === one.child && fold(one.name) === fold(fk.name),
    );
    if (at < 0) {
      changes.push({
        item: make(
          'removed',
          'relationship',
          fk.child.label,
          fk.name,
          [],
          false,
        ),
        now: fk,
      });
      continue;
    }
    const [other] = gained.splice(at, 1);
    const fields = differing([
      [
        'columns',
        names(fk.pairs.map(([, one]) => one)),
        names(other!.pairs.map(([, one]) => one)),
      ],
      [
        'references',
        `${fk.parent.label} (${names(fk.pairs.map(([one]) => one))})`,
        `${other!.parent.label} (${names(other!.pairs.map(([one]) => one))})`,
      ],
      ['onDelete', fk.onDelete, other!.onDelete],
      ['onUpdate', fk.onUpdate, other!.onUpdate],
    ]);
    changes.push({
      item: make('modified', 'relationship', fk.child.label, fk.name, fields),
      now: fk,
      next: other!,
      rebuild: true,
    });
  }
  for (const fk of gained) {
    changes.push({
      item: make('added', 'relationship', fk.child.label, fk.name, [
        { field: 'columns', after: names(fk.pairs.map(([, one]) => one)) },
        {
          field: 'references',
          after: `${fk.parent.label} (${names(fk.pairs.map(([one]) => one))})`,
        },
      ]),
      next: fk,
    });
  }
  for (const change of changes) found.foreignKeys.set(change.item.id, change);
  // A name another has until that one goes or gets its own new name.
  // MySQL has one group of them in a database, PostgreSQL one in a table.
  // The schema of a dump that the model's tables have none of is theirs.
  const unnamed = new Set(
    [...tables].flatMap(([table, other]) =>
      table.schema === undefined && other.schema !== undefined
        ? [fold(other.schema)]
        : [],
    ),
  );
  const schemaOf = ({ schema }: Table) =>
    schema === undefined || unnamed.has(fold(schema)) ? '' : fold(schema);
  const nameScope = (fk: ForeignKey, table: Table) =>
    JSON.stringify([
      dialectId === 'mysql' ? schemaOf(table) : table.data.id,
      fold(fk.name),
    ]);
  const holders = new Map<string, FkChange>();
  for (const change of changes) {
    if (change.now) {
      holders.set(nameScope(change.now, change.now.child), change);
    }
  }
  for (const change of changes) {
    if (!change.next) continue;
    const child =
      tablesBack.get(change.next.child) ??
      // A new table: its name may be held in MySQL's database.
      (dialectId === 'mysql' ? change.next.child : undefined);
    if (!child) continue;
    const holder = holders.get(nameScope(change.next!, child));
    if (holder && holder !== change) change.item.needs.push(holder.item.id);
  }
  const listed = new Set(
    model.manifest?.data.schemas?.map(({ name }) => name) ?? [],
  );
  const unlisted = (item: MergeItem, schema: string | undefined) => {
    if (schema === undefined || listed.size === 0 || listed.has(schema)) return;
    item.missingSchema = schema;
    item.suggested = false;
  };
  /** The changes that take the links of a column of the model away, all of them. */
  const releases = (column: Column) =>
    changes.filter(
      ({ now: fk, next: other, rebuild }) =>
        fk?.pairs.some(([, one]) => one === column) && (!other || rebuild),
    );

  // Tables and columns.
  for (const table of now.tables) {
    const other = tables.get(table);
    if (!other) {
      const item = make(
        'removed',
        'entity',
        table.label,
        table.name,
        [],
        false,
      );
      found.entities.set(item.id, { item, now: table });
      for (const { item: fk, now: link } of changes) {
        if (link && (link.child === table || link.parent === table)) {
          item.needs.push(fk.id);
        }
      }
      continue;
    }
    const renamed = differing([
      [
        'physical.name',
        table.name,
        fold(table.name) === fold(other.name) ? table.name : other.name,
      ],
      [
        'physical.schema',
        table.schema,
        table.schema === undefined ||
        other.schema === undefined ||
        fold(table.schema) === fold(other.schema)
          ? table.schema
          : other.schema,
      ],
    ]);
    if (renamed.length > 0) {
      const item = make('modified', 'entity', table.label, table.name, renamed);
      found.entities.set(item.id, { item, now: table, next: other });
      if (renamed.some(({ field }) => field === 'physical.schema')) {
        unlisted(item, other.schema);
      }
    }
    for (const column of table.columns) {
      const match = columns.get(column);
      const links = releases(column);
      const migrated = column.data.migratedFrom !== undefined;
      if (!match) {
        if (held.has(column)) continue;
        const item = make('removed', 'attribute', table.label, column.name);
        found.attributes.set(item.id, { item, now: column });
        for (const change of changes) {
          if (change.now?.pairs.some((pair) => pair.includes(column))) {
            item.needs.push(change.item.id);
          }
        }
        continue;
      }
      // What a foreign key gives the column follows the parent's column.
      const given = nextMigrated.has(match) || held.has(column);
      const fields = differing([
        [
          'physical.name',
          column.name,
          fold(column.name) === fold(match.name) ? column.name : match.name,
        ],
        ...(given
          ? []
          : ([
              ['type', column.type, match.type],
              ['notNull', column.notNull, match.notNull],
            ] as const)),
        [
          'default',
          column.default,
          sameDefault(column.default, match.default)
            ? column.default
            : match.default,
        ],
      ]);
      if (fields.length === 0) continue;
      const item = make(
        'modified',
        'attribute',
        table.label,
        column.name,
        fields,
      );
      found.attributes.set(item.id, { item, now: column, next: match });
      const domain =
        column.data.domain === undefined || migrated
          ? undefined
          : now.domain(column.data.domain);
      // An attribute cannot say that it has none of its domain's default.
      if (
        domain &&
        fields.some(
          ({ field }) =>
            field === 'type' ||
            (field === 'default' &&
              domain.default !== undefined &&
              match.data.default === undefined),
        )
      ) {
        item.detaches = domain.name;
      }
      if (
        migrated &&
        fields.some(({ field }) => field === 'type' || field === 'notNull')
      ) {
        for (const { item: fk } of links) item.needs.push(fk.id);
      }
    }
    for (const column of other.columns) {
      if (columnsBack.has(column)) continue;
      const item = make('added', 'attribute', table.label, column.name, [
        ...(column.type === undefined
          ? []
          : [{ field: 'type', after: column.type }]),
        { field: 'notNull', after: column.notNull },
      ]);
      found.attributes.set(item.id, { item, next: column });
    }
  }
  for (const table of next.tables) {
    if (tablesBack.has(table)) continue;
    const item = make('added', 'entity', table.label, table.name, [
      { field: 'columns', after: names(table.columns) },
    ]);
    found.entities.set(item.id, { item, next: table });
    unlisted(item, table.schema);
  }

  // A foreign key's column of another type than the parent's: said, not taken.
  for (const fk of next.foreignKeys) {
    for (const [parent, child] of fk.pairs) {
      const [own, column] = [columnsBack.get(parent), columnsBack.get(child)];
      if (!own || !column || column.data.migratedFrom === undefined) continue;
      if (column.type === child.type || own.type !== parent.type) continue;
      const note: MergeNote = {
        table: column.table.label,
        name: column.name,
        field: 'type',
        before: column.type,
        after: child.type,
      };
      const same = found.plan.notes.some(
        ({ table, name }) => table === note.table && name === note.name,
      );
      if (!same) found.plan.notes.push(note);
    }
  }
  const compared = new Set(
    now.foreignKeys.flatMap(({ id, relationship }) =>
      relationship === undefined ? [] : [id],
    ),
  );
  /** What links not compared took from `key` and lose when it goes or holds others. */
  const losesOf = (key: TableKey, after: readonly Column[]): string[] => {
    const gone = new Set(
      key.data.attributes.filter((id) => {
        const column = key.table.byId.get(id);
        return !column || !after.includes(columns.get(column)!);
      }),
    );
    const links = new Set<string>();
    for (const { data } of model.relationships) {
      if (data.parent !== key.table.data.id || compared.has(data.id)) continue;
      const used = 'parentKey' in data ? data.parentKey : undefined;
      if (used === undefined ? key.kind === 'primary' : used === key.data.id) {
        links.add(data.id);
      }
    }
    for (const { data } of model.subtypes) {
      if (data.supertype !== key.table.data.id || key.kind !== 'primary') {
        continue;
      }
      for (const { id } of data.members) links.add(id);
    }
    if (gone.size === 0 || links.size === 0) return [];
    return model.entities.flatMap(({ data }) =>
      data.attributes
        .filter(
          ({ migratedFrom }) =>
            migratedFrom !== undefined &&
            migratedFrom.length > 0 &&
            migratedFrom.every(
              ({ relationship, attribute }) =>
                links.has(relationship) && gone.has(attribute),
            ),
        )
        .map(
          (one) =>
            `${data.name ?? data.physical?.name ?? data.id}.${one.name ?? one.physical?.name ?? one.id}`,
        ),
    );
  };
  /** The links not compared that refer to `key`, which is to be none for them. */
  const usersOf = (key: TableKey): string[] =>
    model.relationships.flatMap(({ data }) =>
      !compared.has(data.id) &&
      data.parent === key.table.data.id &&
      'parentKey' in data &&
      data.parentKey === key.data.id
        ? [data.name ?? data.id]
        : [],
    );
  const block = (item: MergeItem, users: string[]) => {
    if (users.length === 0) return;
    item.usedBy = users;
    item.suggested = false;
  };
  const mark = (item: MergeItem, loses: string[]) => {
    if (loses.length === 0) return;
    item.loses = loses;
    item.suggested = false;
  };

  // Keys.
  const newColumns = new Map<Column, MergeItem>();
  for (const { item, now: before, next: after } of found.attributes.values()) {
    if (!before && after) newColumns.set(after, item);
  }
  const newTables = new Map<Table, MergeItem>();
  for (const { item, now: before, next: after } of found.entities.values()) {
    if (!before && after) newTables.set(after, item);
  }
  const keyNames = new Set(dialect.nameGroups.flatMap((group) => group.kinds));
  for (const [table] of tables) {
    const { pairs, left, right } = keyPairs.get(table)!;
    /** The foreign keys whose link must go before `key` can change, and those that need its new columns. */
    const linksOf = (key: TableKey, after: TableKey | undefined) => {
      const out: string[] = [];
      for (const { item, now: fk, next: to, rebuild } of changes) {
        if (!fk || (to && !rebuild)) continue;
        const leaves =
          key.kind === 'primary' &&
          fk.child === table &&
          fk.relationship?.kind === 'identifying' &&
          !fk.pairs.every(([, column]) =>
            after?.columns.includes(columns.get(column)!),
          );
        if (fk.key === key || leaves) out.push(item.id);
      }
      return out;
    };
    const added = (key: TableKey) =>
      key.columns.flatMap((column) => newColumns.get(column)?.id ?? []);
    for (const [a, b] of pairs) {
      const written = keyNames.has(
        a.kind === 'primary'
          ? 'primaryKey'
          : a.kind === 'alternate'
            ? 'uniqueKey'
            : 'index',
      );
      const fields = differing([
        ['kind', a.kind, b.kind],
        [
          'columns',
          names(a.columns),
          holds(a, b) ? names(a.columns) : names(b.columns),
        ],
        [
          'physical.name',
          a.name,
          !written || fold(a.name) === fold(b.name) ? a.name : b.name,
        ],
      ]);
      if (fields.length === 0) continue;
      const item = make('modified', 'key', table.label, a.name, fields);
      found.keys.set(item.id, { item, now: a, next: b });
      const unlinks = a.kind !== b.kind && b.kind === 'inversion';
      if (!holds(a, b) || unlinks) item.needs.push(...linksOf(a, b));
      if (!holds(a, b)) item.needs.push(...added(b));
      if (!holds(a, b) || unlinks) mark(item, losesOf(a, b.columns));
      if (unlinks) block(item, usersOf(a));
    }
    for (const key of left) {
      const item = make('removed', 'key', table.label, key.name, [
        { field: 'kind', before: key.kind },
        { field: 'columns', before: names(key.columns) },
      ]);
      found.keys.set(item.id, { item, now: key });
      item.needs.push(...linksOf(key, undefined));
      mark(item, losesOf(key, []));
      block(item, usersOf(key));
    }
    for (const key of right) {
      const item = make('added', 'key', table.label, key.name, [
        { field: 'kind', after: key.kind },
        { field: 'columns', after: names(key.columns) },
      ]);
      found.keys.set(item.id, { item, next: key });
      item.needs.push(...added(key));
    }
  }

  // What a foreign key to make needs.
  const keyItems = new Map<TableKey, MergeItem>();
  for (const { item, now: before, next: after } of found.keys.values()) {
    const moved = item.fields.some(({ field }) => field !== 'physical.name');
    if (after && (!before || moved)) keyItems.set(after, item);
  }
  for (const { item, now: before, next: after, rebuild } of changes) {
    if (!after || (before && !rebuild)) continue;
    const needs = new Set<string>();
    for (const table of [after.parent, after.child]) {
      const one = newTables.get(table);
      if (one) needs.add(one.id);
    }
    for (const pair of after.pairs) {
      for (const column of pair) {
        const one = newColumns.get(column);
        if (one) needs.add(one.id);
      }
    }
    const parentKey = keyItems.get(after.key);
    if (parentKey) needs.add(parentKey.id);
    if (identifying(after)) {
      const own = after.child.keys.find((key) => key.kind === 'primary');
      const one = own && keyItems.get(own);
      if (one) needs.add(one.id);
    } else {
      // Its columns make the primary key now: that goes or changes first.
      const own = tablesBack
        .get(after.child)
        ?.keys.find((key) => key.kind === 'primary');
      const inOwn = after.pairs.every(([, column]) => {
        const same = columnsBack.get(column);
        return same !== undefined && own?.columns.includes(same);
      });
      for (const { item: key, now: was } of found.keys.values()) {
        if (inOwn && was === own) needs.add(key.id);
      }
    }
    item.needs.push(...needs);
  }

  // Not suggested when something it needs is not.
  const byId = new Map(items.map((item) => [item.id, item]));
  for (let changed = true; changed;) {
    changed = false;
    for (const item of items) {
      item.needs = [...new Set(item.needs)];
      if (!item.suggested) continue;
      if (item.needs.every((id) => byId.get(id)!.suggested)) continue;
      item.suggested = false;
      changed = true;
    }
  }

  found.plan.candidates = candidatesOf(found, model);
  // A column that may only have another name is not dropped unasked.
  for (const { entity, attribute } of found.plan.candidates) {
    for (const { item, now: column } of found.attributes.values()) {
      if (
        item.change === 'removed' &&
        column!.table.data.id === entity &&
        column!.data.id === attribute
      ) {
        item.suggested = false;
      }
    }
  }

  const kinds = ['entity', 'attribute', 'key', 'relationship'];
  const order = new Map(items.map((item, at) => [item, at]));
  found.plan.items = items.sort(
    (a, b) =>
      compareCodeUnits(a.table, b.table) ||
      kinds.indexOf(a.kind) - kinds.indexOf(b.kind) ||
      order.get(a)! - order.get(b)!,
  );
  return found;
}

/** Two defaults that say the same: words outside quotes in any case. */
function sameDefault(a: string | undefined, b: string | undefined): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined) return false;
  // A quoted name says which one by its case too.
  if (/['"`]|(?<![\w$])\$(?:[a-z_]\w*)?\$/i.test(`${a} ${b}`)) return false;
  return a.toLowerCase() === b.toLowerCase();
}

/** The attributes that take their name from `column` through links, and theirs. */
function sharedBelow(model: ReadonlyModel, column: Column): boolean {
  const parents = new Map<string, string>();
  for (const { data } of model.relationships) parents.set(data.id, data.parent);
  for (const { data } of model.subtypes) {
    for (const member of data.members) parents.set(member.id, data.supertype);
  }
  const seen = new Set<string>();
  const queue: [string, string][] = [[column.table.data.id, column.data.id]];
  while (queue.length > 0) {
    const [entity, attribute] = queue.pop()!;
    for (const { data } of model.entities) {
      for (const one of data.attributes) {
        const from = one.migratedFrom ?? [];
        if (
          !from.some(
            (origin) =>
              origin.attribute === attribute &&
              parents.get(origin.relationship) === entity,
          )
        ) {
          continue;
        }
        if (from.length > 1 && !one.rolenamed) return true;
        const key = `${data.id}\u0000${one.id}`;
        if (one.rolenamed || seen.has(key)) continue;
        seen.add(key);
        queue.push([data.id, one.id]);
      }
    }
  }
  return false;
}

function candidatesOf(found: Found, model: ReadonlyModel): MergeCandidate[] {
  const { now, next, tables, tablesBack, columns, columnsBack, dialect } =
    found;
  const out: MergeCandidate[] = [];
  const fold = (name: string) => dialect.nameKey(name);
  const goneTables = now.tables.filter((table) => !tables.has(table));
  const newTables = next.tables.filter((table) => !tablesBack.has(table));
  // Half the columns or more by name.
  const sets = new Map(
    newTables.map((table) => [
      table,
      new Set(table.columns.map((column) => fold(column.name))),
    ]),
  );
  for (const [table, other] of bestPairs(goneTables, newTables, (a, b) => {
    const set = sets.get(b)!;
    let common = 0;
    for (const column of a.columns) if (set.has(fold(column.name))) common += 1;
    const share = common / Math.max(a.columns.length, b.columns.length, 1);
    return share >= 0.5 ? share + likeness(a.name, b.name) : 0;
  })) {
    out.push({
      entity: table.data.id,
      to: other.label,
      table: table.label,
      from: table.name,
    });
  }
  for (const [table, other] of tables) {
    const gone = table.columns.filter(
      (column) =>
        !columns.has(column) &&
        (column.data.migratedFrom?.length ?? 0) < 2 &&
        !sharedBelow(model, column),
    );
    if (gone.length === 0) continue;
    const fresh = other.columns.filter((column) => !columnsBack.has(column));
    for (const [column, to] of bestPairs(gone, fresh, (a, b) => {
      const same = likeness(a.name, b.name);
      const place = a.at === b.at;
      // Of another type too, only with more to say for it.
      if (a.type !== b.type && !place && same < 0.6) return 0;
      return (a.type === b.type ? 1 : 0.1) + same + (place ? 0.5 : 0);
    })) {
      out.push({
        entity: table.data.id,
        attribute: column.data.id,
        to: to.name,
        table: table.label,
        from: column.name,
      });
    }
  }
  return out;
}

/**
 * What the database of `imported` (from `importDdl`) has otherwise than the
 * physical side of `model`, in `dialect`. Logical names, definitions,
 * domains whose type still fits, subject areas and the order of columns are
 * not compared. Pure.
 */
export function planDdlMerge(
  model: ReadonlyModel,
  imported: ReadonlyModel,
  dialect: DdlImportDialect,
  options?: MergeOptions,
): MergePlan {
  return findMerge(model, imported, dialect, options).plan;
}

/** `chosen` with all that its items need, and theirs. */
export function withNeeds(
  plan: MergePlan,
  chosen: Iterable<string>,
): Set<string> {
  const byId = new Map(plan.items.map((item) => [item.id, item]));
  const out = new Set<string>();
  const queue = [...chosen];
  while (queue.length > 0) {
    const id = queue.pop()!;
    const item = byId.get(id);
    if (!item || out.has(id)) continue;
    out.add(id);
    queue.push(...item.needs);
  }
  return out;
}
