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
      ...`${statement};`.split('\n').map((line) => `-- ${line}`),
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
      ({ label }) => label,
    );
    const pairs = tables.pairs.map(([x, y]) => pairOf(x, y, words));
    keepKeyNames(before, pairs, words);
    const laterOf = new Map(pairs.map((pair) => [pair.before.label, pair]));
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

    // 2. Names.
    const tablesAside = this.#aside(
      tables.removed.map(({ table }) => table),
      after.tables.map(({ table }) => table),
      labelOf,
      (label, name) => ({ table: label, name }),
    );
    this.#rename(
      [
        ...pairs.map(({ before: x, after: y }) => ({
          from: x.table as Place,
          to: y.table as Place,
        })),
        ...tablesAside,
      ],
      (place) => labelOf(place),
      (from, to) => words.renameTable(from, to),
    );
    const columnsAside = new Map<TablePair, Aside<Place>[]>();
    for (const pair of pairs) {
      const { table, label } = pair.after;
      const aside = this.#aside(
        pair.removed,
        table.columns,
        ({ name }) => name,
        (_, name) => ({ table: label, name }),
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
        ({ name }) => name,
        (from, to) => [words.renameColumn(table, from.name, to.name)],
      );
    }
    for (const {
      after: { table },
      renameKeys,
    } of pairs) {
      for (const [x, y] of renameKeys) {
        this.#run(words.renameKey(table, x, y.name));
      }
    }
    for (const [x, y] of links.rename) {
      this.#run(words.renameConstraint(y.table, x.name, y.name));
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
    const old = new Set(pairs.map(({ after: { label } }) => label));
    for (const { key, again } of links.add) {
      const label = labelOf(key.table);
      if (!again && old.has(label)) {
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

  /** A new name for each of `removed` whose name one of `after` takes: it stays until its `DROP` runs. */
  #aside<T extends Place>(
    removed: readonly T[],
    after: readonly T[],
    labelled: (one: Place) => string,
    where: (label: string, name: string) => { table: string; name: string },
  ): Aside<Place>[] {
    const { nameKey, identifierLimit: limit } = ddlDialects[this.dialect];
    const key = (one: Place) => nameKey(labelled(one));
    const taken = new Set([...removed, ...after].map(key));
    const wanted = new Set(after.map(key));
    return removed
      .filter((one) => wanted.has(key(one)))
      .map((one) => {
        const bytes = utf8Length(one.name);
        const base = bytes + 8 > limit.max ? 'erdmaker' : one.name;
        const from: Place = { name: one.name };
        if (one.schema !== undefined) from.schema = one.schema;
        let to = { ...from, name: `${base}_old` };
        for (let n = 2; taken.has(key(to)); n += 1) {
          to = { ...from, name: `${base}_old${n}` };
        }
        taken.add(key(to));
        const at = where(labelled(one), one.name);
        this.warn(
          'name-in-use',
          at.table,
          `another takes the name ${at.table === at.name ? '' : `${at.table}.`}${at.name}; the removed one is ${to.name} until it is dropped`,
          { name: at.name, to: to.name },
        );
        return { from, to };
      });
  }

  /** Renames in an order where no name is taken twice, through a passing name for a circle. */
  #rename<T extends { schema?: string; name: string }>(
    list: readonly { from: T; to: T }[],
    labelled: (one: T) => string,
    write: (from: T, to: T) => string[],
  ): void {
    const key = (one: T) => this.words.nameKey(labelled(one));
    let left = list.filter(({ from, to }) => labelled(from) !== labelled(to));
    while (left.length > 0) {
      const taken = new Set(left.map(({ from }) => key(from)));
      const free = left.filter(
        ({ from, to }) => key(from) === key(to) || !taken.has(key(to)),
      );
      if (free.length > 0) {
        for (const { from, to } of free) this.#run(...write(from, to));
        left = left.filter((one) => !free.includes(one));
        continue;
      }
      const [first, ...rest] = left;
      const passing = { ...first!.from, name: `erdmaker_tmp_${left.length}` };
      this.#run(...write(first!.from, passing));
      left = [...rest, { from: passing, to: first!.to }];
    }
  }

  #alter(pair: TablePair, aside: readonly Aside<Place>[]): void {
    const { before, after, changes, added, addKeys } = pair;
    const { table, label } = after;
    for (const { before: x, after: y, type, notNull } of changes) {
      const at = `${label}.${y.name}`;
      const more = { name: y.name, from: x.type, to: y.type };
      if (type) {
        const kind = typeChange(
          this.words.bareType(x.type),
          this.words.bareType(y.type),
        );
        if (kind !== 'wider') {
          this.warn(
            kind,
            label,
            kind === 'length-reduced'
              ? `${at}: ${x.type} becomes ${y.type}; a longer value fails or is cut`
              : `${at}: ${x.type} becomes ${y.type}; a value that does not convert fails`,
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

  #dropColumns(pair: TablePair, aside: readonly Aside<Place>[]): void {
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
        !this.words.isAuto(column.type)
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
    aside: readonly Aside<Place>[],
    foreignKeys: readonly DdlForeignKey[],
  ): void {
    const now = new Map<string, Place>(
      removed.map(({ label, table }) => [
        label,
        aside.find(({ from }) => labelOf(from) === label)?.to ?? table,
      ]),
    );
    for (const key of foreignKeys) {
      const table = now.get(labelOf(key.table));
      if (table === undefined || !now.has(labelOf(key.references))) continue;
      this.#comment(this.words.dropForeignKey(table, key.name));
    }
    for (const [label, place] of now) {
      this.warn(
        'drop-table',
        label,
        `${label} is not in the model any more; dropping it loses its data`,
      );
      this.#comment(`DROP TABLE ${this.words.qualified(place)}`);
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
          ? (laterOf.get(labelOf(at))?.after.label ?? labelOf(at))
          : labelOf(at);
      const names = (at: DdlForeignKey['table'], list: readonly string[]) =>
        moved
          ? list.map((name) => {
              const pair = laterOf.get(labelOf(at));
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
      const child = laterOf.get(labelOf(key.table));
      const parent = laterOf.get(labelOf(key.references));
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
    const implicit = words.implicitIndexes(before);
    const going = new Set(
      before.foreignKeys.filter((key) => {
        const kept = same.get(key);
        if (kept === undefined) {
          // A removed table's own goes with it, unless it stands in the way.
          return laterOf.has(labelOf(key.table)) || disturbed(key);
        }
        return (
          disturbed(key) || (kept.name !== key.name && !words.renamesForeignKey)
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

/** What takes another name until it is dropped. */
interface Aside<T> {
  from: T;
  to: T;
}

const laterName = (
  { name }: DdlColumn,
  aside: readonly Aside<Place>[],
): string => aside.find(({ from }) => from.name === name)?.to.name ?? name;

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
    if (found.name !== key.name) pair.renameKeys.push([found, key]);
  }
  pair.dropKeys = free;
  return pair;
}

/** A key's new name another key has now: dropped and made again instead of renamed. */
function keepKeyNames(
  before: AlterSide,
  pairs: readonly TablePair[],
  words: AlterWords,
): void {
  const nameIn = (schema: string | undefined, table: string, name: string) =>
    JSON.stringify([
      words.keyNamesInSchema ? (schema ?? '') : table,
      words.nameKey(name),
    ]);
  const taken = new Set(
    before.tables.flatMap(({ table, label }) =>
      keysOf(table).map(({ name }) => nameIn(table.schema, label, name)),
    ),
  );
  for (const pair of pairs) {
    const { table, label } = pair.before;
    pair.renameKeys = pair.renameKeys.filter(([x, y]) => {
      if (x.kind === 'primary' && !words.namesPrimaryKey) return false;
      if (!taken.has(nameIn(table.schema, label, y.name))) return true;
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

/** How safe a change of type is for the values there. */
function typeChange(
  from: string,
  to: string,
): 'wider' | 'length-reduced' | 'type-changed' {
  if (from.trim().toLowerCase() === to.trim().toLowerCase()) return 'wider';
  const x = SIZED.exec(from.trim().toLowerCase());
  const y = SIZED.exec(to.trim().toLowerCase());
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
  // No size is as wide as the DBMS goes, but for MySQL's `decimal`.
  if (x[2] === undefined) return 'length-reduced';
  if (y[2] === undefined) return 'wider';
  const scale = (one: RegExpExecArray) => Number(one[3] ?? 0);
  const whole = (one: RegExpExecArray) => Number(one[2]) - scale(one);
  return whole(y) >= whole(x) && scale(y) >= scale(x)
    ? 'wider'
    : 'length-reduced';
}

/** A comment ends at a line's end. */
const oneLine = (text: string): string =>
  text.replace(/[\r\n\u2028\u2029]+/g, ' ');
