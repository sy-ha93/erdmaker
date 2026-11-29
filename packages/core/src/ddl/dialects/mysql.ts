import type { DataType } from '../../model/types.js';
import type {
  DdlDialect,
  DdlForeignKey,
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

function createTable(table: DdlTable): string[] {
  const lines: string[] = [];
  for (const column of table.columns) {
    lines.push(`  ${quote(column.name)} ${column.type}`);
  }
  return [`CREATE TABLE ${qualified(table)} (\n${lines.join(',\n')}\n)`];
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

/** The built-in MySQL 8.4 dialect (F06). */
export const mysql: DdlDialect = {
  id: 'mysql',
  identifierLimit: { max: 64, unit: 'characters' },
  nameGroups: [
    { within: 'schema', kinds: ['table'] },
    { within: 'schema', kinds: ['foreignKey'] },
    { within: 'table', kinds: ['uniqueKey', 'index', 'foreignKey'] },
  ],
  nameKey: asciiLower,
  identifierProblem: () => undefined,
  mapType,
  foreignKeyType,
  comparableType: (text) => foreignKeyType(text).text,
  referentialAction: () => undefined,
  createTable,
  addForeignKey,
};
