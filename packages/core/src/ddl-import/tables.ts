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

/**
 * The tables as the statements read so far leave them (FR-03, FR-04): what
 * a read statement changes, applied once it is read whole.
 */
export class Catalog {
  private readonly tables = new Map<string, Table>();
  private readonly notImported = new Set<string>();
  /** MySQL's `USE` or PostgreSQL's `search_path`. */
  private current: readonly string[] = [];
  private created = 0;
  readonly sequences = new Map<string, SequenceOwner>();
  private readonly fold: (name: string) => string;

  constructor(
    dialect: DdlImportDialect,
    private readonly warn: Warn,
  ) {
    this.fold = dialect === 'mysql' ? asciiLower : (name) => name;
  }

  /** The tables left at the end, in the order they were created. */
  remaining(): Table[] {
    return [...this.tables.values()].sort((a, b) => a.created - b.created);
  }

  columnKey(name: string): string {
    return this.fold(name);
  }

  private key(schema: string | undefined, table: string): string {
    return `${schema === undefined ? '' : `+${this.fold(schema)}`}\u0000${this.fold(table)}`;
  }

  /** The places an unqualified or qualified name is looked for, in order (FR-03). */
  private places(
    name: { schema?: string; table: string },
    searchPath: readonly string[] = this.current,
  ): string[] {
    if (name.schema !== undefined) return [this.key(name.schema, name.table)];
    return [
      ...searchPath.map((schema) => this.key(schema, name.table)),
      this.key(undefined, name.table),
    ];
  }

  /** The table of `name` found as FR-03 finds one, with the given current schemas. */
  find(
    name: { schema?: string; table: string },
    searchPath: readonly string[] = this.current,
  ): Table | undefined {
    for (const place of this.places(name, searchPath)) {
      const table = this.tables.get(place);
      if (table) return table;
    }
    return undefined;
  }

  /** The schema a new name goes to: as written, else the first current schema. */
  private schemaOf(name: { schema?: string }): string | undefined {
    return name.schema ?? this.current[0];
  }

  /** Decision 51: a name of an unsupported statement. */
  remember(name: QualifiedName): void {
    this.notImported.add(this.key(this.schemaOf(name), name.table));
  }

  /** The table of a statement, or `undefined` after its issue or for a name not imported. */
  private target(name: QualifiedRef, kind: string): Table | undefined {
    const table = this.find(name);
    if (table) return table;
    if (this.places(name).some((place) => this.notImported.has(place)))
      return undefined;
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
          for (const place of this.places(name)) {
            if (this.tables.delete(place)) break;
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
    const key = this.key(schema, statement.name.table);
    const existing = this.tables.get(key);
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
      keys: [],
      foreignKeys: [],
    };
    if (schema !== undefined) table.schema = schema;
    this.created += 1;
    for (const element of statement.elements) this.define(table, element, []);
    if (statement.comment !== undefined) table.comment = statement.comment;
    this.notes(table, statement.notes);
    this.tables.set(key, table);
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
      table.foreignKeys.push(fk);
    }
  }

  private column(table: Table, name: string): Column | undefined {
    const key = this.fold(name);
    return table.columns.find((column) => this.fold(column.name) === key);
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
