import { asciiLower } from '../ddl/dialects/raw-type.js';
import type {
  ColumnDef,
  Definitions,
  ForeignKeyDef,
  KeyDef,
  Note,
} from './column.js';
import type { NameRef, QualifiedRef } from './cursor.js';
import { quote } from './issues.js';
import type { Token } from './lexer.js';
import type { AlterAction, ParsedStatement } from './parser.js';
import type { QualifiedName } from './statements.js';
import type { DdlImportDialect, DdlImportIssueCode } from './types.js';

/** A column of the intermediate form. */
export interface Column {
  /** As first defined (FR-03 folded). */
  name: string;
  /** The definition now in force (`MODIFY` replaces it). */
  definition: ColumnDef;
  notNull: boolean;
  default?: Token[];
  comment?: string;
  /** `ALTER … ADD GENERATED … AS IDENTITY` words, appended to the type text (FR-05). */
  identity: string[];
}

/** A table of the intermediate form. */
export interface Table {
  schema?: string;
  name: string;
  /** The order the tables were created in. */
  created: number;
  columns: Column[];
  /** The columns by their name folded as FR-03 compares names (FR-15: no scan per lookup). */
  columnIndex: Map<string, Column>;
  comment?: string;
  keys: KeyDef[];
  foreignKeys: ForeignKeyDef[];
}

/** The owner of a sequence (FR-03): kept as written, found after the text. */
export interface SequenceOwner {
  table: QualifiedRef;
  searchPath: readonly string[];
  column: NameRef;
}

/** The key of a sequence name (FR-03): schema and name as written; no schema is not any schema. */
export const sequenceKeyOf = (name: {
  schema?: string;
  table: string;
}): string =>
  `${name.schema === undefined ? '' : `+${name.schema}`}\u0000${name.table}`;

type Warn = (code: DdlImportIssueCode, at: number, message: string) => void;

/** `<t>` of FR-10: `<schema>.<table>` or the table. */
export const labelOf = (name: {
  schema?: string;
  table?: string;
  name?: string;
}): string => {
  const table = name.table ?? name.name!;
  return name.schema === undefined ? table : `${name.schema}.${table}`;
};

/** `<FK>` of FR-10: the child is `table`. */
export const foreignKeyLabel = (fk: ForeignKeyDef, table: Table): string =>
  `${fk.name === undefined ? 'a foreign key' : `foreign key ${quote(fk.name)}`} of table ${quote(labelOf(table))}`;

/**
 * The tables as the statements read so far leave them (FR-03, FR-04): what
 * a read statement changes, applied once it is read whole.
 */
/** The tables (or names) of one folded table name: the one with no schema, and by folded schema. */
interface Named<T> {
  none?: T;
  schemas: Map<string, T>;
  /**
   * D-06 (fix recheck, stage 6 review; FR-15): per search path (one array
   * per content, `canonicalPath`), what it found among `schemas` and its place.
   */
  found?: Map<readonly string[], Found<T>>;
  /**
   * D-06 (stage 8 review; FR-15): the schemas put since the last drop, in
   * order. A cached path catches up on its next lookup, so a put does not
   * walk the cached paths.
   */
  puts?: string[];
  /** Bumped by every drop: the paths cached before it look again. */
  drops: number;
}

/** What one search path found: `puts` and `drops` say how far it has seen. */
interface Found<T> {
  value: T | undefined;
  place: number;
  puts: number;
  drops: number;
}

export class Catalog {
  private readonly tables = new Map<string, Named<Table>>();
  private readonly notImported = new Map<string, Named<true>>();
  /** Each search path's folded schemas and their first place, made once per path (FR-15). */
  private readonly ranks = new WeakMap<
    readonly string[],
    ReadonlyMap<string, number>
  >();
  /** One array per search path content, so the caches above see equal paths as one (stage 6 review). */
  private readonly paths = new Map<string, readonly string[]>();
  private readonly canonical = new WeakMap<
    readonly string[],
    readonly string[]
  >();
  private folds = 0;
  private looked = 0;
  /** MySQL's `USE` or PostgreSQL's `search_path`. */
  private current: readonly string[] = [];
  private created = 0;
  private foreignKeyCount = 0;
  readonly sequences = new Map<string, SequenceOwner>();
  private readonly fold: (name: string) => string;

  constructor(
    dialect: DdlImportDialect,
    private readonly warn: Warn,
  ) {
    const fold = dialect === 'mysql' ? asciiLower : (name: string) => name;
    this.fold = (name) => {
      this.folds += 1;
      return fold(name);
    };
  }

  /** How many names were folded: about linear in the statements (FR-15). */
  get foldedNames(): number {
    return this.folds;
  }

  /** How many schemas lookups looked at: about linear in the statements (FR-15). */
  get schemasLookedAt(): number {
    return this.looked;
  }

  /** The tables left at the end, in the order they were created. */
  remaining(): Table[] {
    const tables: Table[] = [];
    for (const named of this.tables.values()) {
      if (named.none) tables.push(named.none);
      tables.push(...named.schemas.values());
    }
    return tables.sort((a, b) => a.created - b.created);
  }

  columnKey(name: string): string {
    return this.fold(name);
  }

  private rankOf(searchPath: readonly string[]): ReadonlyMap<string, number> {
    let rank = this.ranks.get(searchPath);
    if (!rank) {
      const made = new Map<string, number>();
      searchPath.forEach((schema, k) => {
        const key = this.fold(schema);
        if (!made.has(key)) made.set(key, k);
      });
      rank = made;
      this.ranks.set(searchPath, rank);
    }
    return rank;
  }

  /**
   * FR-03's lookup in `map`: a qualified name in its schema only; an
   * unqualified one in the first schema of the search path that has it,
   * then with no schema. Once per (name, path content): the fewer of the
   * schemas that have the name and the schemas of the path.
   */
  private lookup<T>(
    map: ReadonlyMap<string, Named<T>>,
    name: { schema?: string; table: string },
    searchPath: readonly string[],
  ): T | undefined {
    const named = map.get(this.fold(name.table));
    if (!named) return undefined;
    if (name.schema !== undefined) {
      return named.schemas.get(this.fold(name.schema));
    }
    const path = this.canonicalPath(searchPath);
    named.found ??= new Map();
    let hit = named.found.get(path);
    if (hit && hit.drops !== named.drops) hit = undefined;
    if (hit && named.puts && hit.puts < named.puts.length) {
      const rank = this.rankOf(path);
      for (; hit.puts < named.puts.length; hit.puts += 1) {
        this.looked += 1;
        const schema = named.puts[hit.puts]!;
        const k = rank.get(schema);
        if (k !== undefined && k < hit.place) {
          hit.value = named.schemas.get(schema);
          hit.place = k;
        }
      }
    }
    if (!hit) {
      // Again only for a new path, or when a table of this name changes (D-06, fix recheck).
      let best: T | undefined;
      let place = Infinity;
      if (named.schemas.size > 0) {
        const rank = this.rankOf(path);
        if (rank.size < named.schemas.size) {
          for (const [schema, k] of rank) {
            this.looked += 1;
            if (named.schemas.has(schema)) {
              best = named.schemas.get(schema);
              place = k;
              break;
            }
          }
        } else {
          for (const [schema, value] of named.schemas) {
            this.looked += 1;
            const k = rank.get(schema);
            if (k !== undefined && k < place) {
              place = k;
              best = value;
            }
          }
        }
      }
      hit = {
        value: best,
        place,
        puts: named.puts?.length ?? 0,
        drops: named.drops,
      };
      named.found.set(path, hit);
    }
    return hit.value ?? named.none;
  }

  /** The one array of `path`'s content: a fresh array of a known path is the known one. */
  private canonicalPath(path: readonly string[]): readonly string[] {
    let known = this.canonical.get(path);
    if (!known) {
      const content = JSON.stringify(path);
      known = this.paths.get(content);
      if (!known) {
        known = path;
        this.paths.set(content, path);
      }
      this.canonical.set(path, known);
    }
    return known;
  }

  /** Puts `value` in `schema` of `named`; the cached paths see it on their next lookup. */
  private put<T>(named: Named<T>, schema: string, value: T): void {
    named.schemas.set(schema, value);
    if (named.found) (named.puts ??= []).push(schema);
  }

  private named<T>(
    map: Map<string, Named<T>>,
    schema: string | undefined,
    table: string,
  ): { named: Named<T>; schema?: string } {
    const key = this.fold(table);
    let named = map.get(key);
    if (!named) {
      named = { schemas: new Map(), drops: 0 };
      map.set(key, named);
    }
    return schema === undefined
      ? { named }
      : { named, schema: this.fold(schema) };
  }

  /** The table of `name` found as FR-03 finds one, with the given current schemas. */
  find(
    name: { schema?: string; table: string },
    searchPath: readonly string[] = this.current,
  ): Table | undefined {
    return this.lookup(this.tables, name, searchPath);
  }

  /** The schema a new name goes to: as written, else the first current schema. */
  private schemaOf(name: { schema?: string }): string | undefined {
    return name.schema ?? this.current[0];
  }

  /** Decision 51: a name of an unsupported statement. */
  remember(name: QualifiedName): void {
    const { named, schema } = this.named(
      this.notImported,
      this.schemaOf(name),
      name.table,
    );
    if (schema === undefined) named.none = true;
    else this.put(named, schema, true);
  }

  /** The table of a statement, or `undefined` after its issue or for a name not imported. */
  private target(name: QualifiedRef, kind: string): Table | undefined {
    const table = this.find(name);
    if (table) return table;
    if (this.lookup(this.notImported, name, this.current)) return undefined;
    this.warn(
      'unknown-table',
      name.first.start,
      `${kind}: table ${quote(labelOf(name))} is not defined before this statement`,
    );
    return undefined;
  }

  apply(statement: ParsedStatement): void {
    switch (statement.kind) {
      case 'create-table':
        this.createTable(statement);
        return;
      case 'create-index': {
        const table = this.target(statement.table, 'CREATE INDEX');
        if (table) table.keys.push(statement.key);
        return;
      }
      case 'alter-table':
        this.alterTable(statement.table, statement.actions);
        return;
      case 'comment-on':
        this.commentOn(statement);
        return;
      case 'drop-table':
        for (const name of statement.tables) {
          const table = this.find(name);
          if (!table) continue;
          const named = this.tables.get(this.fold(table.name))!;
          if (table.schema === undefined) delete named.none;
          else {
            named.schemas.delete(this.fold(table.schema));
            named.drops += 1;
            delete named.puts;
          }
        }
        return;
      case 'alter-sequence': {
        const sequenceKey = sequenceKeyOf(statement.sequence);
        if (statement.owner) {
          this.sequences.set(sequenceKey, {
            table: statement.owner.table,
            searchPath: this.current,
            column: statement.owner.column,
          });
        } else {
          this.sequences.delete(sequenceKey);
        }
        return;
      }
      case 'use':
        this.current = [statement.schema.value];
        return;
      case 'search-path':
        this.current = statement.schemas;
        return;
    }
  }

  private createTable(
    statement: Extract<ParsedStatement, { kind: 'create-table' }>,
  ): void {
    const schema = this.schemaOf(statement.name);
    const { named, schema: schemaKey } = this.named(
      this.tables,
      schema,
      statement.name.table,
    );
    const existing =
      schemaKey === undefined ? named.none : named.schemas.get(schemaKey);
    if (existing) {
      this.warn(
        'duplicate-table',
        statement.name.first.start,
        `table ${quote(labelOf(existing))} is defined twice; the first definition is kept`,
      );
      return;
    }
    const table: Table = {
      name: statement.name.table,
      created: this.created,
      columns: [],
      columnIndex: new Map(),
      keys: [],
      foreignKeys: [],
    };
    if (schema !== undefined) table.schema = schema;
    this.created += 1;
    for (const element of statement.elements) this.define(table, element, []);
    if (statement.comment !== undefined) table.comment = statement.comment;
    this.notes(table, statement.notes);
    if (schemaKey === undefined) named.none = table;
    else this.put(named, schemaKey, table);
  }

  private notes(table: Table, notes: readonly Note[], column?: string): void {
    for (const note of notes) {
      this.warn(note.code, note.at, note.message(labelOf(table), column));
    }
  }

  /** Adds a column (at the end) or constraints; a column defined twice is dropped with all it holds (D-06). */
  private define(
    table: Table,
    definitions: Definitions,
    placement: readonly Note[],
  ): void {
    const def = definitions.column;
    if (def) {
      const existing = this.column(table, def.name.value);
      if (existing) {
        this.warn(
          'duplicate-column',
          def.name.token.start,
          `column ${quote(existing.name)} of table ${quote(labelOf(table))} is defined twice; the first definition is kept`,
        );
        return;
      }
      const column: Column = {
        name: def.name.value,
        definition: def,
        notNull: def.notNull,
        identity: [],
      };
      if (def.default) column.default = def.default;
      if (def.comment !== undefined) column.comment = def.comment;
      table.columns.push(column);
      table.columnIndex.set(this.fold(column.name), column);
      this.addConstraints(table, def.keys, def.foreignKeys);
      this.notes(table, def.notes, column.name);
      this.notes(table, placement, column.name);
    }
    this.addConstraints(table, definitions.keys, definitions.foreignKeys);
    this.notes(table, definitions.notes);
  }

  private addConstraints(
    table: Table,
    keys: readonly KeyDef[],
    foreignKeys: readonly ForeignKeyDef[],
  ): void {
    table.keys.push(...keys);
    for (const fk of foreignKeys) {
      fk.searchPath = this.current;
      fk.order = this.foreignKeyCount;
      this.foreignKeyCount += 1;
      table.foreignKeys.push(fk);
      // FR-01: an FK's options are warned of when its statement is read.
      for (const option of new Set(fk.options)) {
        this.warn(
          'option-ignored',
          fk.first.start,
          `${foreignKeyLabel(fk, table)}: ${option} is not imported`,
        );
      }
    }
  }

  private column(table: Table, name: string): Column | undefined {
    return table.columnIndex.get(this.fold(name));
  }

  /** The column of a statement, or `undefined` after `unknown-column`. */
  private columnOf(
    table: Table,
    name: NameRef,
    kind: string,
  ): Column | undefined {
    const column = this.column(table, name.value);
    if (!column) {
      this.warn(
        'unknown-column',
        name.token.start,
        `${kind}: table ${quote(labelOf(table))} has no column ${quote(name.value)}`,
      );
    }
    return column;
  }

  private alterTable(
    name: QualifiedRef,
    actions: readonly AlterAction[],
  ): void {
    if (actions.every((action) => action.kind === 'silent')) return;
    const table = this.target(name, 'ALTER TABLE');
    if (!table) return;
    for (const action of actions) {
      switch (action.kind) {
        case 'silent':
          break;
        case 'unsupported':
          this.warn(
            'unsupported-alter',
            action.at,
            `ALTER TABLE ${quote(labelOf(table))}: ${action.label} is not imported`,
          );
          break;
        case 'add':
          this.define(table, action.definitions, action.notes);
          break;
        case 'modify': {
          const column = this.columnOf(
            table,
            action.column.name,
            'ALTER TABLE',
          );
          if (!column) break;
          const def = action.column;
          column.definition = def;
          column.notNull = def.notNull;
          column.identity = [];
          if (def.default) column.default = def.default;
          else delete column.default;
          if (def.comment !== undefined) column.comment = def.comment;
          else delete column.comment;
          this.addConstraints(table, def.keys, def.foreignKeys);
          this.notes(table, def.notes, column.name);
          this.notes(table, action.notes, column.name);
          break;
        }
        case 'set-default': {
          const column = this.columnOf(table, action.column, 'ALTER TABLE');
          if (column) column.default = action.value;
          break;
        }
        case 'drop-default': {
          const column = this.columnOf(table, action.column, 'ALTER TABLE');
          if (column) delete column.default;
          break;
        }
        case 'not-null': {
          const column = this.columnOf(table, action.column, 'ALTER TABLE');
          if (column) column.notNull = action.notNull;
          break;
        }
        case 'identity': {
          const column = this.columnOf(table, action.column, 'ALTER TABLE');
          if (column) column.identity.push(action.text);
          break;
        }
      }
    }
  }

  private commentOn(
    statement: Extract<ParsedStatement, { kind: 'comment-on' }>,
  ): void {
    const table = this.target(statement.table, 'COMMENT ON');
    if (!table) return;
    if (!statement.column) {
      if (statement.comment === undefined) delete table.comment;
      else table.comment = statement.comment;
      return;
    }
    const column = this.columnOf(table, statement.column, 'COMMENT ON');
    if (!column) return;
    if (statement.comment === undefined) delete column.comment;
    else column.comment = statement.comment;
  }
}
