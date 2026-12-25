import type { DataType, ReferentialAction } from '../../model/types.js';
import type {
  DdlColumn,
  DdlDialect,
  DdlForeignKey,
  DdlNameKind,
  DdlTable,
  DdlTypeMapping,
} from '../types.js';
import {
  asciiLower,
  asWritten,
  trimSpaces,
  untouchable,
  wordsOf,
} from './raw-type.js';

/** Appendix B: the auto increment words of MySQL. */
const IDENTITY_WORDS = ['auto_increment', 'serial'];

const quote = (name: string): string => `\`${name.replaceAll('`', '``')}\``;

const qualified = (table: { schema?: string; name: string }): string =>
  table.schema === undefined
    ? quote(table.name)
    : `${quote(table.schema)}.${quote(table.name)}`;

const over = (reason: string): DdlTypeMapping => ({ unsupported: reason });

/** Appendix A, the `mysql` column. */
function mapType(type: DataType): DdlTypeMapping {
  const { length, precision, scale } = type;
  switch (type.base) {
    case 'string':
      if (length === undefined) return { text: 'longtext', keyable: false };
      return length > 16383
        ? over('length is over 16383')
        : { text: `varchar(${length})` };
    case 'integer':
      return { text: 'int' };
    case 'decimal':
      if (precision === undefined) {
        return scale === undefined
          ? {
              text: 'decimal',
              note: 'decimal without a precision is decimal(10,0) in mysql',
            }
          : over('a scale needs a precision');
      }
      if (precision > 65) return over('precision is over 65');
      if (scale === undefined) return { text: `decimal(${precision})` };
      if (scale > 30) return over('scale is over 30');
      if (scale > precision) return over('scale is over the precision');
      return { text: `decimal(${precision},${scale})` };
    case 'float':
      if (precision === undefined) return { text: 'double' };
      return precision > 53
        ? over('precision is over 53')
        : { text: `float(${precision})` };
    case 'boolean':
      return { text: 'tinyint(1)' };
    case 'date':
      return { text: 'date' };
    case 'time':
      if (precision === undefined) return { text: 'time' };
      return precision > 6
        ? over('precision is over 6')
        : { text: `time(${precision})` };
    case 'datetime':
      if (precision === undefined) return { text: 'datetime' };
      return precision > 6
        ? over('precision is over 6')
        : { text: `datetime(${precision})` };
    case 'binary':
      if (length === undefined) return { text: 'longblob', keyable: false };
      return length > 65532
        ? over('length is over 65532')
        : { text: `varbinary(${length})` };
    case 'json':
      return { text: 'json', keyable: false };
    case 'uuid':
      return { text: 'char(36)' };
  }
}

/** Appendix B for `mysql`. */
function foreignKeyType(text: string): { text: string; identity?: true } {
  if (untouchable(text)) return asWritten(text, IDENTITY_WORDS);
  if (asciiLower(trimSpaces(text)) === 'serial') {
    return { text: 'bigint unsigned' };
  }
  const words = wordsOf(text);
  const rest: string[] = [];
  for (const word of words) {
    if (asciiLower(word) !== 'auto_increment') rest.push(word);
  }
  // Row 6 only when a word went and one is left; otherwise row 7.
  if (rest.length < words.length && rest.length > 0) {
    return { text: rest.join(' ') };
  }
  return asWritten(text, IDENTITY_WORDS);
}

/** A text literal: `'…'` with `\\` doubled, then `'` doubled (`NO_BACKSLASH_ESCAPES` off). */
const literal = (text: string): string =>
  `'${text.replaceAll('\\', '\\\\').replaceAll("'", "''")}'`;

const list = (names: readonly string[]): string => names.map(quote).join(', ');

/** Known types whose literal default must be in parentheses (FR-09). */
const LITERAL_IN_PARENTHESES: ReadonlySet<string> = new Set([
  'longtext',
  'longblob',
  'json',
]);

/** FR-09: an expression of the current time, after its outer `\s` is taken off. */
const CURRENT_TIME =
  /^(?:(?:current_timestamp|localtime|localtimestamp)(?:\s*\(\s*[0-6]?\s*\))?|now\s*\(\s*[0-6]?\s*\))$/i;

/**
 * FR-09: a time column is one of known type `datetime`, or whose raw type,
 * without the white space of appendix B in front, starts with `datetime`
 * or `timestamp` in any ASCII case.
 */
function isTimeColumn(column: DdlColumn): boolean {
  if (column.mapped !== undefined) return column.mapped.base === 'datetime';
  const type = asciiLower(trimSpaces(column.type));
  return type.startsWith('datetime') || type.startsWith('timestamp');
}

/** What follows `DEFAULT` (FR-09, decision 35). */
function defaultText(column: DdlColumn): string {
  const value = column.default!;
  if (value.kind === 'expression') {
    const bare =
      isTimeColumn(column) &&
      CURRENT_TIME.test(value.text.replace(/^\s+|\s+$/g, ''));
    return bare ? value.text : `(${value.text})`;
  }
  const text =
    value.kind === 'string'
      ? literal(value.value)
      : value.kind === 'boolean'
        ? value.value
          ? 'TRUE'
          : 'FALSE'
        : value.text;
  return column.mapped !== undefined && LITERAL_IN_PARENTHESES.has(column.type)
    ? `(${text})`
    : text;
}

/** A column as `CREATE TABLE`, `ADD COLUMN` and `MODIFY COLUMN` have it. */
function columnLine(column: DdlColumn): string {
  let line = `${quote(column.name)} ${column.type}`;
  if (column.notNull) line += ' NOT NULL';
  if (column.default !== undefined) line += ` DEFAULT ${defaultText(column)}`;
  return column.comment === ''
    ? line
    : `${line} COMMENT ${literal(column.comment)}`;
}

function createTable(table: DdlTable): string[] {
  const lines: string[] = [];
  for (const column of table.columns) lines.push(`  ${columnLine(column)}`);
  if (table.primaryKey !== undefined) {
    lines.push(`  PRIMARY KEY (${list(table.primaryKey.columns)})`);
  }
  for (const key of table.uniqueKeys) {
    lines.push(`  CONSTRAINT ${quote(key.name)} UNIQUE (${list(key.columns)})`);
  }
  for (const index of table.indexes) {
    lines.push(`  INDEX ${quote(index.name)} (${list(index.columns)})`);
  }
  return [
    `CREATE TABLE ${qualified(table)} (\n${lines.join(',\n')}\n)${table.comment === '' ? '' : ` COMMENT = ${literal(table.comment)}`}`,
  ];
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

/** FR-07: the referential actions MySQL does; it has no `set-default`. */
const ACTIONS: Readonly<Partial<Record<ReferentialAction, string>>> = {
  cascade: 'CASCADE',
  restrict: 'RESTRICT',
  'set-null': 'SET NULL',
  none: 'NO ACTION',
};

/** FR-07: what MySQL does instead on an update through a self-referencing foreign key. */
const SELF_UPDATE: Readonly<Partial<Record<ReferentialAction, string>>> = {
  cascade:
    'mysql refuses the update instead of cascading it on a self-referencing foreign key',
  'set-null':
    'mysql refuses the update instead of setting NULL on a self-referencing foreign key',
};

function referentialAction(
  action: ReferentialAction,
  on: 'delete' | 'update',
  selfReference: boolean,
): { text: string; note?: string } | undefined {
  const text = ACTIONS[action];
  if (text === undefined) return undefined;
  const note =
    selfReference && on === 'update' ? SELF_UPDATE[action] : undefined;
  return note === undefined ? { text } : { text, note };
}

/** Whether `name` holds a code point over U+FFFF (a surrogate pair). */
function outsideBmp(name: string): boolean {
  for (let at = 0; at + 1 < name.length; at += 1) {
    const unit = name.charCodeAt(at);
    const next = name.charCodeAt(at + 1);
    if (unit >= 0xd800 && unit <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) {
      return true;
    }
  }
  return false;
}

/** FR-06: why MySQL cannot take the name, the reasons in the order of the table (D-05). */
function identifierProblem(
  name: string,
  kind: 'schema' | 'column' | DdlNameKind,
): string | undefined {
  if (outsideBmp(name)) {
    return 'has a character outside the Basic Multilingual Plane';
  }
  if (
    (kind === 'schema' || kind === 'table' || kind === 'column') &&
    name.endsWith(' ')
  ) {
    return 'ends with a space';
  }
  if (
    (kind === 'uniqueKey' || kind === 'index' || kind === 'foreignKey') &&
    asciiLower(name) === 'primary'
  ) {
    return 'is reserved for the primary key';
  }
  return undefined;
}

/** The words `ALTER` shares with `CREATE` (`ddl-alter/`). */
export const mysqlWords = {
  quote,
  qualified,
  literal,
  list,
  defaultText,
  columnLine,
};

/** The built-in MySQL 8.4 dialect (F06). */
export const mysql: DdlDialect = {
  id: 'mysql',
  identifierLimit: { max: 64, unit: 'characters' },
  commentLimit: { table: 2048, column: 1024 },
  nameGroups: [
    { within: 'schema', kinds: ['table'] },
    { within: 'schema', kinds: ['foreignKey'] },
    { within: 'table', kinds: ['uniqueKey', 'index', 'foreignKey'] },
  ],
  nameKey: asciiLower,
  identifierProblem,
  mapType,
  foreignKeyType,
  comparableType: (text) => foreignKeyType(text).text,
  referentialAction,
  createTable,
  addForeignKey,
};
