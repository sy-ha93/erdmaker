import type { DataType, ReferentialAction } from '../../model/types.js';
import type {
  DdlColumn,
  DdlDialect,
  DdlForeignKey,
  DdlTable,
  DdlTypeMapping,
} from '../types.js';
import { asciiLower, asWritten, trimSpaces, untouchable } from './raw-type.js';

/** Appendix B: the auto increment words of PostgreSQL. */
const IDENTITY_WORDS = ['serial', 'generated', 'identity', 'nextval'];

/** Appendix B rows 2 to 4: the serial types and the integer under each. */
const SERIALS: ReadonlyMap<string, string> = new Map([
  ['smallserial', 'smallint'],
  ['serial2', 'smallint'],
  ['serial', 'integer'],
  ['serial4', 'integer'],
  ['bigserial', 'bigint'],
  ['serial8', 'bigint'],
]);

const quote = (name: string): string => `"${name.replaceAll('"', '""')}"`;

const qualified = (table: { schema?: string; name: string }): string =>
  table.schema === undefined
    ? quote(table.name)
    : `${quote(table.schema)}.${quote(table.name)}`;

const over = (reason: string): DdlTypeMapping => ({ unsupported: reason });

/** Appendix A, the `postgresql` column. */
function mapType(type: DataType): DdlTypeMapping {
  const { length, precision, scale } = type;
  switch (type.base) {
    case 'string':
      if (length === undefined) return { text: 'text' };
      return length > 10485760
        ? over('length is over 10485760')
        : { text: `varchar(${length})` };
    case 'integer':
      return { text: 'integer' };
    case 'decimal':
      if (precision === undefined) {
        return scale === undefined
          ? { text: 'numeric' }
          : over('a scale needs a precision');
      }
      if (precision > 1000) return over('precision is over 1000');
      if (scale === undefined) return { text: `numeric(${precision})` };
      if (scale > 1000) return over('scale is over 1000');
      return { text: `numeric(${precision},${scale})` };
    case 'float':
      if (precision === undefined) return { text: 'double precision' };
      return precision > 53
        ? over('precision is over 53')
        : { text: `float(${precision})` };
    case 'boolean':
      return { text: 'boolean' };
    case 'date':
      return { text: 'date' };
    case 'time':
      if (precision === undefined) return { text: 'time' };
      return precision > 6
        ? over('precision is over 6')
        : { text: `time(${precision})` };
    case 'datetime':
      if (precision === undefined) return { text: 'timestamp' };
      return precision > 6
        ? over('precision is over 6')
        : { text: `timestamp(${precision})` };
    case 'binary':
      return length === undefined
        ? { text: 'bytea' }
        : {
            text: 'bytea',
            note: `bytea has no length; length ${length} is not enforced`,
          };
    case 'json':
      return { text: 'json', keyable: false };
    case 'uuid':
      return { text: 'uuid' };
  }
}

/** Appendix B for `postgresql`. */
function foreignKeyType(text: string): { text: string; identity?: true } {
  if (untouchable(text)) return asWritten(text, IDENTITY_WORDS);
  const integer = SERIALS.get(asciiLower(trimSpaces(text)));
  return integer === undefined
    ? asWritten(text, IDENTITY_WORDS)
    : { text: integer };
}

/** A text literal: `'…'` with `'` doubled; a backslash is kept (`standard_conforming_strings`). */
const literal = (text: string): string => `'${text.replaceAll("'", "''")}'`;

const list = (names: readonly string[]): string => names.map(quote).join(', ');

/** What follows `DEFAULT` (FR-09). */
function defaultText(value: NonNullable<DdlColumn['default']>): string {
  switch (value.kind) {
    case 'string':
      return literal(value.value);
    case 'boolean':
      return value.value ? 'TRUE' : 'FALSE';
    default:
      return value.text;
  }
}

/** A column as `CREATE TABLE` and `ADD COLUMN` have it. */
function columnLine(column: DdlColumn): string {
  let line = `${quote(column.name)} ${column.type}`;
  if (column.notNull) line += ' NOT NULL';
  if (column.default !== undefined) {
    line += ` DEFAULT ${defaultText(column.default)}`;
  }
  return line;
}

function createTable(table: DdlTable): string[] {
  const name = qualified(table);
  const lines: string[] = [];
  for (const column of table.columns) lines.push(`  ${columnLine(column)}`);
  if (table.primaryKey !== undefined) {
    lines.push(
      `  CONSTRAINT ${quote(table.primaryKey.name)} PRIMARY KEY (${list(table.primaryKey.columns)})`,
    );
  }
  for (const key of table.uniqueKeys) {
    lines.push(`  CONSTRAINT ${quote(key.name)} UNIQUE (${list(key.columns)})`);
  }
  const statements = [`CREATE TABLE ${name} (\n${lines.join(',\n')}\n)`];
  for (const index of table.indexes) {
    statements.push(
      `CREATE INDEX ${quote(index.name)} ON ${name} (${list(index.columns)})`,
    );
  }
  if (table.comment !== '') {
    statements.push(`COMMENT ON TABLE ${name} IS ${literal(table.comment)}`);
  }
  for (const column of table.columns) {
    if (column.comment === '') continue;
    statements.push(
      `COMMENT ON COLUMN ${name}.${quote(column.name)} IS ${literal(column.comment)}`,
    );
  }
  return statements;
}

function addForeignKey(foreignKey: DdlForeignKey): string[] {
  const columns = foreignKey.columns.map(quote).join(', ');
  const referenced = foreignKey.referencedColumns.map(quote).join(', ');
  const lines = [
    `ALTER TABLE ${qualified(foreignKey.table)}`,
    `  ADD CONSTRAINT ${quote(foreignKey.name)} FOREIGN KEY (${columns})`,
    `  REFERENCES ${qualified(foreignKey.references)} (${referenced})`,
  ];
  if (foreignKey.onDelete !== undefined) {
    lines.push(`  ON DELETE ${foreignKey.onDelete}`);
  }
  if (foreignKey.onUpdate !== undefined) {
    lines.push(`  ON UPDATE ${foreignKey.onUpdate}`);
  }
  return [lines.join('\n')];
}

/** FR-07: the referential actions of PostgreSQL, all of them. */
const ACTIONS: Readonly<Record<ReferentialAction, string>> = {
  cascade: 'CASCADE',
  restrict: 'RESTRICT',
  'set-null': 'SET NULL',
  'set-default': 'SET DEFAULT',
  none: 'NO ACTION',
};

/** FR-06: the system column names, which no column may take (as written). */
const SYSTEM_COLUMNS: ReadonlySet<string> = new Set([
  'tableoid',
  'xmin',
  'cmin',
  'xmax',
  'cmax',
  'ctid',
]);

/** The words `ALTER` shares with `CREATE` (`ddl-alter/`). */
export const postgresqlWords = {
  quote,
  qualified,
  literal,
  list,
  defaultText,
  columnLine,
  serials: SERIALS,
};

/** The built-in PostgreSQL 17 dialect (F06). */
export const postgresql: DdlDialect = {
  id: 'postgresql',
  identifierLimit: { max: 63, unit: 'bytes' },
  nameGroups: [
    { within: 'schema', kinds: ['table', 'primaryKey', 'uniqueKey', 'index'] },
    { within: 'table', kinds: ['primaryKey', 'uniqueKey', 'foreignKey'] },
  ],
  nameKey: (name) => name,
  identifierProblem: (name, kind) =>
    kind === 'column' && SYSTEM_COLUMNS.has(name)
      ? 'is a system column name'
      : undefined,
  mapType,
  foreignKeyType,
  comparableType: (text) => foreignKeyType(text).text,
  referentialAction: (action) => ({ text: ACTIONS[action] }),
  createTable,
  addForeignKey,
};
