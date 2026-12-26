import { ddlDialects } from '../ddl/dialects/index.js';
import { exportPhysical } from '../ddl/export.js';
import { utf8Length } from '../ddl/names.js';
import { ddlPrerequisites } from '../ddl/prerequisites.js';
import type { DdlColumn, DdlForeignKey } from '../ddl/types.js';
import type { ReadonlyModel } from '../model/types.js';
import {
  type AlterKey,
  type AlterSide,
  type AlterTable,
  alterSide,
  keysOf,
  labelOf,
  paired,
  placeKey,
  required,
} from './pairs.js';
import type { AlterWarning, AlterWarningCode, DdlAlter } from './types.js';
import { type AlterWords, alterWords, type ColumnChange } from './words.js';

/** A table of both sides and what of it changes. */
interface TablePair {
  before: AlterTable;
  after: AlterTable;
  columns: [DdlColumn, DdlColumn][];
  added: DdlColumn[];
  removed: DdlColumn[];
  /** Later column name of an earlier one that stays. */
  later: ReadonlyMap<string, string>;
  dropKeys: AlterKey[];
  addKeys: AlterKey[];
  renameKeys: [AlterKey, AlterKey][];
  /** Those that stay with their name. */
  sameKeys: [AlterKey, AlterKey][];
  changes: ColumnChange[];
}

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((one, at) => one === b[at]);

/**
 * The statements that make a database of `before` one of `after`
 * (`docs/specs/ddl-alter.md`): a draft for a person to check. Tables and
 * columns pair by id, so a new name is a `RENAME`; a `DROP` that loses data is
 * written as a comment. Pure, and never runs anything.
 */
export function ddlAlter(
  before: ReadonlyModel,
  after: ReadonlyModel,
  dialect: 'mysql' | 'postgresql',
): DdlAlter {
  const of = (model: ReadonlyModel) => {
    let side: AlterSide = { tables: [], foreignKeys: [] };
    const { issues } = exportPhysical(
      model,
      ddlDialects[dialect],
      ({ tables, foreignKeys }) => {
        side = alterSide(model, tables, foreignKeys);
        return '';
      },
    );
    return { side, issues };
  };
  const a = of(before);
  const b = of(after);
  const issues = { before: a.issues, after: b.issues };
  if ([...a.issues, ...b.issues].some(({ severity }) => severity === 'error')) {
    return { text: '', statements: 0, commented: 0, warnings: [], issues };
  }
  const draft = new Draft(alterWords[dialect], dialect);
  const had = ddlPrerequisites(before, ddlDialects[dialect]);
  const needs = ddlPrerequisites(after, ddlDialects[dialect]);
  for (const kind of ['schemas', 'types'] as const) {
    for (const name of needs[kind]) {
      if (had[kind].includes(name)) continue;
      draft.warn(
        'prerequisite',
        '',
        `${kind === 'schemas' ? 'schema' : 'type'} ${name} is new and is not created here`,
        { name },
      );
    }
  }
  draft.compare(a.side, b.side);
  return {
    text: draft.text(after.manifest?.data.id ?? ''),
    statements: draft.statements,
    commented: draft.commented,
    warnings: draft.warnings,
    issues,
  };
}

class Draft {
  readonly warnings: AlterWarning[] = [];
  statements = 0;
  commented = 0;
  readonly #lines: string[] = [];

  constructor(
    private readonly words: AlterWords,
    private readonly dialect: 'mysql' | 'postgresql',
  ) {}

  warn(
    code: AlterWarningCode,
    table: string,
    message: string,
    more: { name?: string; from?: string; to?: string } = {},
  ): void {
    this.warnings.push({ code, table, ...more, message });
    this.#lines.push(`-- warning: ${oneLine(message)}`);
  }

  #run(...statements: string[]): void {
    for (const statement of statements) {
      this.#lines.push(`${statement};`);
      this.statements += 1;
    }
  }

  /** A statement that loses data: a person takes the `-- ` away. */
  #comment(statement: string): void {
    this.#lines.push(
      // PostgreSQL ends a comment at a lone CR too; a name may have one.
      `-- ${statement};`.replace(/\r\n|\r|\n/g, (end) => `${end}-- `),
    );
    this.commented += 1;
  }

  text(modelId: string): string {
    const head = [
      '-- erdmaker ALTER draft',
      `-- model: ${oneLine(modelId)}`,
      `-- dialect: ${this.dialect}`,
      '-- Not run by erdmaker. Check it, and try it on a copy of the database first.',
      '-- It starts from the database the DDL of the earlier version makes. Names of keys may differ in yours.',
      '-- It does not know views, triggers, CHECKs or the data.',
    ];
    if (this.commented > 0) {
      head.push(
        '-- A DROP that loses data is a comment; take the "-- " away to run it.',
      );
    }
    if (this.statements + this.commented === 0) {
      return [...head, '', ...this.#lines, '-- Nothing to change.', ''].join(
        '\n',
      );
    }
    const [begin, end] =
      this.dialect === 'postgresql'
        ? [['BEGIN;'], ['COMMIT;']]
        : [
            [
              '-- MySQL commits each statement; one that fails leaves the ones before it done.',
            ],
            [],
          ];
    return [...head, '', ...begin, ...this.#lines, ...end, ''].join('\n');
  }

  compare(before: AlterSide, after: AlterSide): void {
    const { words } = this;
    const tables = paired(
      before.tables,
      after.tables,
      ({ id }) => id,
      ({ table }) => this.#key(table),
    );
    const pairs = tables.pairs.map(([x, y]) => pairOf(x, y, words));
    keepKeyNames(before, after, pairs, words);
    const laterOf = new Map(pairs.map((pair) => [pair.before.key, pair]));
    const links = this.#foreignKeys(before, after, laterOf);

    // 1. What stands in the way, under the earlier names.
    for (const { key, implicit } of links.drop) {
      this.#run(words.dropForeignKey(key.table, key.name));
      if (implicit) this.#run(words.dropIndex(key.table, key.name));
    }
    if (words.keysFirst) {
      for (const pair of pairs) {
        this.#run(...words.dropKeys(pair.before.table, pair.dropKeys));
        pair.dropKeys = [];
      }
    }

    // 2. Names. In PostgreSQL tables and their keys are one group.
    const namesOf = (side: readonly AlterTable[]): Place[] =>
      side.flatMap(({ table }) => [
        placeOf(table),
        ...(words.keyNamesInSchema
          ? keysOf(table).map(({ name }) => ({ ...placeOf(table), name }))
          : []),
      ]);
    const wantedNames = namesOf(after.tables);
    const there = namesOf(before.tables);
    for (const { table, label } of words.keyNamesInSchema
      ? tables.removed
      : []) {
      const keys = keysOf(table);
      const aside = this.#aside(
        keys.map(({ name }) => ({ ...placeOf(table), name })),
        wantedNames,
        there,
        () => label,
      );
      for (const { from, to } of aside) {
        there.push(to);
        const key = keys.find(({ name }) => name === from.name)!;
        this.#run(words.renameKey(table, key, to.name));
      }
    }
    const tablesAside = this.#aside(
      tables.removed.map(({ table }) => placeOf(table)),
      wantedNames,
      there,
      labelOf,
    );
    this.#rename(
      [
        ...pairs.map(({ before: x, after: y }) => ({
          from: placeOf(x.table),
          to: placeOf(y.table),
        })),
        ...tablesAside,
      ],
      [...there, ...wantedNames],
      (from, to) => words.renameTable(from, to),
    );
    const columnsAside = new Map<TablePair, Aside[]>();
    for (const pair of pairs) {
      const { table, label } = pair.after;
      const aside = this.#aside(
        pair.removed.map(({ name }) => ({ name })),
        table.columns.map(({ name }) => ({ name })),
        [],
        () => label,
      );
      columnsAside.set(pair, aside);
      this.#rename(
        [
          ...pair.columns.map(([x, y]) => ({
            from: { name: x.name },
            to: { name: y.name },
          })),
          ...aside,
        ],
        [...pair.before.table.columns, ...table.columns].map(({ name }) => ({
          name,
        })),
        (from, to) => [words.renameColumn(table, from.name, to.name)],
      );
    }
    for (const {
      after: { table },
      renameKeys,
    } of pairs) {
      for (const [x, y] of renameKeys) {
        // A constraint's goes with the foreign keys' below: one group.
        if (words.renamesForeignKey && x.kind !== 'index') continue;
        this.#run(words.renameKey(table, x, y.name));
      }
    }
    for (const { table, key } of after.tables) {
      const own = pairs.find(({ after: one }) => one.key === key);
      const renames = [
        ...(words.renamesForeignKey ? (own?.renameKeys ?? []) : []).filter(
          ([x]) => x.kind !== 'index',
        ),
        ...links.rename.filter(([, y]) => placeKey(y.table) === key),
      ];
      this.#rename(
        renames.map(([x, y]) => ({
          from: { name: x.name },
          to: { name: y.name },
        })),
        [
          ...[...before.foreignKeys, ...after.foreignKeys],
          // A unique key's index is one of the names of its schema.
          ...[...before.tables, ...after.tables].flatMap((one) => [
            one.table,
            ...keysOf(one.table),
          ]),
        ].map(({ name }) => ({ name })),
        (from, to) => [words.renameConstraint(table, from.name, to.name)],
      );
    }

    // 3. Tables, columns, keys.
    for (const { table } of tables.added) {
      this.#run(...ddlDialects[this.dialect].createTable(table));
    }
    for (const pair of pairs) this.#alter(pair, columnsAside.get(pair)!);

    // 4. What loses data.
    for (const pair of pairs) this.#dropColumns(pair, columnsAside.get(pair)!);
    this.#dropTables(
      tables.removed,
      tablesAside,
      before.foreignKeys.filter(
        (key) => !links.drop.some((link) => link.key === key),
      ),
    );

    // 5. Foreign keys, once every column has its type.
    const old = new Set(pairs.map(({ after: { key } }) => key));
    for (const { key, again } of links.add) {
      const label = labelOf(key.table);
      if (!again && old.has(placeKey(key.table))) {
        this.warn(
          'add-foreign-key',
          label,
          `${label}: the foreign key ${key.name} fails if a row has no parent in ${labelOf(key.references)}`,
          { name: key.name },
        );
      }
      this.#run(...ddlDialects[this.dialect].addForeignKey(key));
    }
  }

  /** Which name it is for the DBMS. */
  #key({ schema, name }: Place): string {
    const { nameKey, schemaOf } = this.words;
    return JSON.stringify([nameKey(schemaOf(schema)), nameKey(name)]);
  }

  /** A new name for each of `removed` whose name one of `after` takes: it stays until its `DROP` runs. */
  #aside(
    removed: readonly Place[],
    after: readonly Place[],
    there: readonly Place[],
    tableOf: (one: Place) => string,
  ): Aside[] {
    const { identifierLimit: limit } = ddlDialects[this.dialect];
    const taken = new Set(
      [...removed, ...after, ...there].map((one) => this.#key(one)),
    );
    const wanted = new Set(after.map((one) => this.#key(one)));
    return removed
      .filter((one) => wanted.has(this.#key(one)))
      .map((from) => {
        const base =
          utf8Length(from.name) + 8 > limit.max ? 'erdmaker' : from.name;
        let to = { ...from, name: `${base}_old` };
        for (let n = 2; taken.has(this.#key(to)); n += 1) {
          to = { ...from, name: `${base}_old${n}` };
        }
        taken.add(this.#key(to));
        const table = tableOf(from);
        const name = labelOf(from) === table ? table : from.name;
        this.warn(
          'name-in-use',
          table,
          `another takes the name ${table === name ? '' : `${table}.`}${name}; the removed one is ${to.name} until it is dropped`,
          { name, to: to.name },
        );
        return { from, to };
      });
  }

  /**
   * Renames in an order where no name is taken twice, through a passing name
   * for a circle. `names`: every name there is or will be, never a passing one.
   */
  #rename(
    list: readonly Aside[],
    names: readonly Place[],
    write: (from: Place, to: Place) => string[],
  ): void {
    const key = (one: Place) => this.#key(one);
    const used = new Set(names.map(key));
    for (const { from, to } of list) used.add(key(from)).add(key(to));
    /** A name free in the schemas of all of `places`. */
    const passing = (from: number, ...places: Place[]): string => {
      for (let n = from; ; n += 1) {
        const name = `erdmaker_tmp_${n}`;
        const keys = places.map((one) => key({ ...one, name }));
        if (keys.some((one) => used.has(one))) continue;
        for (const one of keys) used.add(one);
        return name;
      }
    };
    const run = (from: Place, to: Place) => {
      const steps = [from];
      if (
        this.words.movesApart &&
        schemaOf(from.schema) !== schemaOf(to.schema) &&
        from.name !== to.name
      ) {
        const renamed = { ...from, name: to.name };
        const moved = { ...to, name: from.name };
        if (!used.has(key(renamed))) steps.push(renamed);
        else if (!used.has(key(moved))) steps.push(moved);
        else {
          const name = passing(1, from, to);
          steps.push({ ...from, name }, { ...to, name });
        }
      }
      steps.push(to);
      for (let at = 1; at < steps.length; at += 1) {
        this.#run(...write(steps[at - 1]!, steps[at]!));
      }
    };
    const { schemaOf } = this.words;
    let left = list.filter(
      ({ from, to }) =>
        from.name !== to.name || schemaOf(from.schema) !== schemaOf(to.schema),
    );
    while (left.length > 0) {
      const taken = new Set(left.map(({ from }) => key(from)));
      const free = left.filter(
        ({ from, to }) => key(from) === key(to) || !taken.has(key(to)),
      );
      if (free.length > 0) {
        for (const { from, to } of free) run(from, to);
        left = left.filter((one) => !free.includes(one));
        continue;
      }
      const [first, ...rest] = left;
      const { from, to } = first!;
      const aside = { ...from, name: passing(left.length, from) };
      run(from, aside);
      left = [...rest, { from: aside, to }];
    }
  }

  #alter(pair: TablePair, aside: readonly Aside[]): void {
    const { before, after, changes, added, addKeys } = pair;
    const { table, label } = after;
    for (const { before: x, after: y, type, notNull } of changes) {
      const at = `${label}.${y.name}`;
      const more = { name: y.name, from: x.type, to: y.type };
      if (type) {
        const kind = typeChange(
          this.words.bareType(x.type),
          this.words.bareType(y.type),
          this.words.impliedSize,
          this.words.bitsPadRight,
        );
        if (kind !== 'wider') {
          this.warn(
            kind,
            label,
            `${at}: ${x.type} becomes ${y.type}; ${CHANGE[kind]}${kind === 'time-zone' && /^datetime\b/i.test(x.type) ? OUT_OF_RANGE : ''}`,
            more,
          );
        }
        if (this.words.isAuto(x.type) !== this.words.isAuto(y.type)) {
          this.warn(
            'auto-increment',
            label,
            `${at}: ${x.type} becomes ${y.type}; check what makes the values and where they go on from`,
            more,
          );
        }
      }
      if (notNull && required(table, y)) {
        this.warn(
          'set-not-null',
          label,
          `${at}: becoming NOT NULL fails if a row has no value`,
          { name: y.name },
        );
      }
    }
    for (const column of added) {
      if (!required(table, column) || column.default !== undefined) continue;
      if (this.words.isAuto(column.type)) continue;
      this.warn(
        'add-not-null',
        label,
        `${label}.${column.name}: a new NOT NULL column without a default fails or fills in 0 or '' if the table has rows`,
        { name: column.name },
      );
    }
    for (const key of addKeys) {
      if (key.kind === 'index') continue;
      const name = key.kind === 'primary' ? 'the primary key' : key.name;
      this.warn(
        'add-unique',
        label,
        `${label}: ${name} (${key.columns.join(', ')}) fails if rows have the same values`,
        { name: key.name },
      );
    }
    this.#run(
      ...this.words.alterTable({
        before: before.table,
        after: table,
        // An earlier column out of its keys may not go on counting.
        kept: pair.removed.map((column) => ({
          ...column,
          name: laterName(column, aside),
        })),
        dropKeys: pair.dropKeys,
        changes,
        added,
        addKeys,
      }),
    );
  }

  #dropColumns(pair: TablePair, aside: readonly Aside[]): void {
    const { label, table } = pair.after;
    for (const column of pair.removed) {
      const name = laterName(column, aside);
      this.warn(
        'drop-column',
        label,
        `${label}.${name} is not in the model any more; dropping it loses its data`,
        { name },
      );
      if (
        required(pair.before.table, column) &&
        column.default === undefined &&
        !(this.words.keepsCounting && this.words.isAuto(column.type))
      ) {
        this.warn(
          'kept-not-null',
          label,
          `${label}.${name} is NOT NULL without a default; until it is dropped, new rows need a value`,
          { name },
        );
      }
      this.#comment(this.words.dropColumn(table, name));
    }
  }

  /** The removed tables, and before them the foreign keys between them. */
  #dropTables(
    removed: readonly AlterTable[],
    aside: readonly Aside[],
    foreignKeys: readonly DdlForeignKey[],
  ): void {
    const now = new Map<string, { label: string; at: Place }>(
      removed.map(({ key, label, table }) => [
        key,
        {
          label,
          at: aside.find(({ from }) => placeKey(from) === key)?.to ?? table,
        },
      ]),
    );
    for (const key of foreignKeys) {
      const table = now.get(placeKey(key.table));
      if (table === undefined || !now.has(placeKey(key.references))) continue;
      this.#comment(this.words.dropForeignKey(table.at, key.name));
    }
    for (const { label, at } of now.values()) {
      this.warn(
        'drop-table',
        label,
        `${label} is not in the model any more; dropping it loses its data`,
      );
      this.#comment(`DROP TABLE ${this.words.qualified(at)}`);
    }
  }

  /**
   * Which foreign keys go, come and get a new name. One that stays the same
   * still goes and comes back (`again`) when a key it stands on is dropped
   * or a column of it changes its type.
   */
  #foreignKeys(
    before: AlterSide,
    after: AlterSide,
    laterOf: ReadonlyMap<string, TablePair>,
  ): Links {
    const { words } = this;
    const textOf = (key: DdlForeignKey, moved: boolean) => {
      const place = (at: DdlForeignKey['table']) =>
        moved
          ? (laterOf.get(placeKey(at))?.after.key ?? placeKey(at))
          : placeKey(at);
      const names = (at: DdlForeignKey['table'], list: readonly string[]) =>
        moved
          ? list.map((name) => {
              const pair = laterOf.get(placeKey(at));
              return pair ? (pair.later.get(name) ?? [name]) : name;
            })
          : list;
      return JSON.stringify([
        place(key.table),
        names(key.table, key.columns),
        place(key.references),
        names(key.references, key.referencedColumns),
        words.action(key.onDelete),
        words.action(key.onUpdate),
      ]);
    };
    const same = new Map<DdlForeignKey, DdlForeignKey>();
    const free = [...before.foreignKeys];
    for (const key of after.foreignKeys) {
      const text = textOf(key, false);
      const fits = free.filter((one) => textOf(one, true) === text);
      const found = fits.find(({ name }) => name === key.name) ?? fits[0];
      if (found === undefined) continue;
      same.set(found, key);
      free.splice(free.indexOf(found), 1);
    }

    const disturbed = (key: DdlForeignKey): boolean => {
      const child = laterOf.get(placeKey(key.table));
      const parent = laterOf.get(placeKey(key.references));
      const cut = (pair: TablePair | undefined, columns: readonly string[]) =>
        pair?.dropKeys.some((one) =>
          one.columns.some((name) => columns.includes(name)),
        ) ?? false;
      const changed = (
        pair: TablePair | undefined,
        columns: readonly string[],
      ) =>
        pair?.changes.some(
          ({ before: { name }, type, notNull }) =>
            (type || (notNull && words.keysHoldNull)) && columns.includes(name),
        ) ?? false;
      return (
        cut(parent, key.referencedColumns) ||
        (words.keysHoldNull && cut(child, key.columns)) ||
        changed(child, key.columns) ||
        changed(parent, key.referencedColumns)
      );
    };
    // MySQL: the names of foreign keys are one group in a database, and
    // those named after their table change with its name.
    const nameOf = (key: DdlForeignKey) =>
      this.#key({ ...placeOf(key.table), name: key.name });
    const names = new Set(after.foreignKeys.map(nameOf));
    const tableNames = new Set(
      after.tables.map(({ table }) => this.#key(table)),
    );
    const inTheWay = (key: DdlForeignKey): boolean => {
      if (words.renamesForeignKey) return false;
      const pair = laterOf.get(placeKey(key.table));
      const renamed =
        pair === undefined
          ? tableNames.has(this.#key(key.table))
          : pair.after.table.name !== key.table.name;
      const own = `${key.table.name}_ibfk_`.toLowerCase();
      return (
        (pair === undefined && names.has(nameOf(key))) ||
        (renamed && key.name.toLowerCase().startsWith(own))
      );
    };
    const implicit = words.implicitIndexes(before);
    const going = new Set(
      before.foreignKeys.filter((key) => {
        const kept = same.get(key);
        if (kept === undefined) {
          // A removed table's own goes with it, unless it stands in the way.
          return (
            laterOf.has(placeKey(key.table)) || disturbed(key) || inTheWay(key)
          );
        }
        return (
          disturbed(key) ||
          inTheWay(key) ||
          (kept.name !== key.name && !words.renamesForeignKey)
        );
      }),
    );
    // An index the DBMS made for one that goes may hold up another.
    for (const key of before.foreignKeys) {
      const { owner } = implicit.get(key) ?? {};
      if (owner === undefined) continue;
      if (going.has(owner) && !going.has(key)) going.add(key);
    }
    const kept = new Set(
      [...same].filter(([key]) => !going.has(key)).map(([, key]) => key),
    );
    const again = new Set(same.values());
    return {
      drop: before.foreignKeys
        .filter((key) => going.has(key))
        // Those that stand on another's index first.
        .sort(
          (x, y) =>
            Number(implicit.get(x)?.owner === x) -
            Number(implicit.get(y)?.owner === y),
        )
        .map((key) => ({ key, implicit: implicit.get(key)?.owner === key })),
      add: after.foreignKeys
        .filter((key) => !kept.has(key))
        .map((key) => ({ key, again: again.has(key) })),
      rename: [...same].filter(([x, y]) => kept.has(y) && x.name !== y.name),
    };
  }
}

type Place = { schema?: string; name: string };

const placeOf = ({ schema, name }: Place): Place =>
  schema === undefined || schema === '' ? { name } : { schema, name };

/** What takes another name until it is dropped. */
interface Aside {
  from: Place;
  to: Place;
}

const laterName = ({ name }: DdlColumn, aside: readonly Aside[]): string =>
  aside.find(({ from }) => from.name === name)?.to.name ?? name;

interface Links {
  drop: { key: DdlForeignKey; implicit: boolean }[];
  add: { key: DdlForeignKey; again: boolean }[];
  rename: [DdlForeignKey, DdlForeignKey][];
}

function pairOf(
  before: AlterTable,
  after: AlterTable,
  words: AlterWords,
): TablePair {
  const {
    pairs: columns,
    removed,
    added,
  } = paired(
    before.table.columns,
    after.table.columns,
    ({ name }, side) =>
      (side === 'before' ? before : after).ids.get(name) ?? '',
    ({ name }) => name,
  );
  const later = new Map(columns.map(([x, y]) => [x.name, y.name]));
  const pair: TablePair = {
    before,
    after,
    columns,
    added,
    removed,
    later,
    dropKeys: [],
    addKeys: [],
    renameKeys: [],
    sameKeys: [],
    changes: columns.flatMap(([x, y]) => {
      const change: ColumnChange = {
        before: x,
        after: y,
        type: words.typeKey(x.type) !== words.typeKey(y.type),
        default: words.defaultKey(x) !== words.defaultKey(y),
        notNull: required(before.table, x) !== required(after.table, y),
        comment: x.comment !== y.comment,
      };
      return change.type || change.default || change.notNull || change.comment
        ? [change]
        : [];
    }),
  };
  const free = keysOf(before.table, words.mergesKeys);
  for (const key of keysOf(after.table, words.mergesKeys)) {
    const fits = free.filter(
      (one) =>
        one.kind === key.kind &&
        sameList(
          one.columns.map((name) => later.get(name) ?? ''),
          key.columns,
        ),
    );
    const found = fits.find(({ name }) => name === key.name) ?? fits[0];
    if (found === undefined) {
      pair.addKeys.push(key);
      continue;
    }
    free.splice(free.indexOf(found), 1);
    (found.name === key.name ? pair.sameKeys : pair.renameKeys).push([
      found,
      key,
    ]);
  }
  pair.dropKeys = free;
  return pair;
}

/** A key's new name another key has now, or whose own a table takes: dropped and made again instead of renamed. */
function keepKeyNames(
  before: AlterSide,
  after: AlterSide,
  pairs: readonly TablePair[],
  words: AlterWords,
): void {
  const nameIn = (schema: string | undefined, table: string, name: string) =>
    JSON.stringify([
      words.keyNamesInSchema ? words.schemaOf(schema) : table,
      words.nameKey(name),
    ]);
  const taken = new Set(
    before.tables.flatMap(({ table, key }) =>
      keysOf(table).map(({ name }) => nameIn(table.schema, key, name)),
    ),
  );
  const tables = new Set(
    words.keyNamesInSchema
      ? after.tables.map(({ table }) => nameIn(table.schema, '', table.name))
      : [],
  );
  // A table takes its keys along to another schema, where one may be in the way.
  const thereNow = new Set(
    before.tables.map(({ table }) => nameIn(table.schema, '', table.name)),
  );
  // Two that come to one schema with a key of the same name.
  const coming = new Map<string, number>();
  for (const { before: from, after: to } of pairs) {
    if (words.schemaOf(from.table.schema) === words.schemaOf(to.table.schema)) {
      continue;
    }
    for (const { name } of keysOf(from.table)) {
      const at = nameIn(to.table.schema, from.key, name);
      coming.set(at, (coming.get(at) ?? 0) + 1);
    }
  }
  for (const pair of pairs) {
    const { table, key } = pair.before;
    const { schema } = pair.after.table;
    const moves =
      words.keyNamesInSchema &&
      words.schemaOf(schema) !== words.schemaOf(table.schema);
    const blocked = (name: string) => {
      const there = nameIn(schema, key, name);
      return (
        moves &&
        (taken.has(there) ||
          (coming.get(there) ?? 0) > 1 ||
          tables.has(there) ||
          thereNow.has(there))
      );
    };
    pair.sameKeys = pair.sameKeys.filter(([x, y]) => {
      if (!blocked(x.name)) return true;
      pair.dropKeys.push(x);
      pair.addKeys.push(y);
      return false;
    });
    pair.renameKeys = pair.renameKeys.filter(([x, y]) => {
      if (x.kind === 'primary' && !words.namesPrimaryKey) return false;
      if (
        !blocked(x.name) &&
        !blocked(y.name) &&
        !taken.has(nameIn(table.schema, key, y.name)) &&
        !tables.has(nameIn(table.schema, '', x.name))
      ) {
        return true;
      }
      pair.dropKeys.push(x);
      pair.addKeys.push(y);
      return false;
    });
  }
}

const SIZED = /^([a-z][a-z0-9_ ]*?)\s*(?:\(\s*(\d+)\s*(?:,\s*(\d+)\s*)?\))?$/;
const INTEGERS = [
  ['tinyint'],
  ['smallint', 'int2'],
  ['mediumint'],
  ['int', 'integer', 'int4'],
  ['bigint', 'int8'],
];

const FLOATS = /^(?:float|float4|float8|double|double precision|real)\b/;
const DECIMALS = /^(?:decimal|numeric|dec)\b/;
const DOUBLES = /^(?:double|double precision|float8)\b/;
const SINGLES = /^(?:real|float4|float)\b/;
const MOMENTS = /^(?:timestamp|timestamptz|datetime)\b/i;
/** MySQL's `timestamp` is one instant too, and its `datetime` is not. */
const kindOfMoment = (type: string) =>
  /^timestamptz\b|with time zone/i.test(type)
    ? 'zoned'
    : /^datetime\b/i.test(type)
      ? 'datetime'
      : 'timestamp';

/** Whether a DBMS rounds the values, or drops their time or date, and goes on. */
function losesPart(from: string, to: string): boolean {
  const [x, y] = [from.trim().toLowerCase(), to.trim().toLowerCase()];
  const name = SIZED.exec(y.replace(/\s+(?:unsigned|zerofill)\b/g, ''))?.[1];
  const whole = INTEGERS.some((names) => name && names.includes(name));
  if (FLOATS.test(x)) {
    return whole || DECIMALS.test(y) || (DOUBLES.test(x) && SINGLES.test(y));
  }
  // More digits than one holds.
  if (/^(?:bigint|int8)\b/.test(x)) return FLOATS.test(y);
  if (/^(?:int|integer|int4)\b/.test(x)) return SINGLES.test(y);
  if (DECIMALS.test(x)) {
    // One written with no scale has none, but for PostgreSQL's bare `numeric`.
    const none = /\(\s*\d+\s*(?:,\s*0+\s*)?\)/.test(x);
    return FLOATS.test(y) || (whole && !none);
  }
  return MOMENTS.test(x) && /^(?:date|time|timetz)\b/.test(y);
}

/** MySQL's `timestamp` holds fewer years than its `datetime`. */
const OUT_OF_RANGE = '; one outside 1970 to 2038 fails';

/** What a change of type may do to the values there. */
const CHANGE = {
  'length-reduced': 'a longer value fails or is cut',
  'values-cut': 'values are rounded or lose a part, with no error',
  'time-zone': "values are read or written in the session's time zone",
  'zeros-added': 'values get zeros on the right, with no error',
  'type-changed': 'a value that does not convert fails',
} as const;

/** How safe a change of type is for the values there. */
function typeChange(
  before: string,
  after: string,
  implied: ReadonlyMap<string, readonly [number, number]>,
  bitsPadRight: boolean,
): 'wider' | keyof typeof CHANGE {
  const unsigned = /\s+(?:unsigned|zerofill)\b/gi;
  const both = /\bunsigned\b/i.test(before) && /\bunsigned\b/i.test(after);
  const [from, to] = both
    ? [before.replace(unsigned, ''), after.replace(unsigned, '')]
    : [before, after];
  if (from.trim().toLowerCase() === to.trim().toLowerCase()) return 'wider';
  const x = SIZED.exec(from.trim().toLowerCase());
  const y = SIZED.exec(to.trim().toLowerCase());
  if (losesPart(from, to)) return 'values-cut';
  if (
    MOMENTS.test(from) &&
    MOMENTS.test(to) &&
    kindOfMoment(from) !== kindOfMoment(to)
  ) {
    return 'time-zone';
  }
  if (!x || !y) return 'type-changed';
  const rank = (name: string) =>
    INTEGERS.findIndex((names) => names.includes(name));
  if (rank(x[1]!) >= 0 && rank(y[1]!) >= 0) {
    return rank(y[1]!) >= rank(x[1]!) ? 'wider' : 'length-reduced';
  }
  const texts = ['text', 'longtext'];
  if (x[1] === 'varchar' && texts.includes(y[1]!)) return 'wider';
  if (texts.includes(x[1]!) && y[1] === 'varchar') return 'length-reduced';
  if (x[1] !== y[1]) return 'type-changed';
  const sizeOf = (one: RegExpExecArray) =>
    one[2] === undefined
      ? implied.get(one[1]!)
      : ([Number(one[2]), Number(one[3] ?? 0)] as const);
  const was = sizeOf(x);
  const now = sizeOf(y);
  // No size, and none the DBMS takes for it, is as wide as it goes.
  if (was === undefined) return now === undefined ? 'wider' : 'length-reduced';
  if (now === undefined) return 'wider';
  return now[0] - now[1] >= was[0] - was[1] && now[1] >= was[1]
    ? bitsPadRight && x[1] === 'bit' && now[0] > was[0]
      ? 'zeros-added'
      : 'wider'
    : 'length-reduced';
}

/** A comment ends at a line's end. */
const oneLine = (text: string): string =>
  text.replace(/[\r\n\u2028\u2029]+/g, ' ');
