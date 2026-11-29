import type { DataType } from '../../model/types.js';
import type {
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

/** The built-in PostgreSQL 17 dialect (F06). */
export const postgresql: DdlDialect = {
  id: 'postgresql',
  identifierLimit: { max: 63, unit: 'bytes' },
  nameGroups: [
    { within: 'schema', kinds: ['table', 'primaryKey', 'uniqueKey', 'index'] },
    { within: 'table', kinds: ['primaryKey', 'uniqueKey', 'foreignKey'] },
  ],
  nameKey: (name) => name,
  identifierProblem: () => undefined,
  mapType,
  foreignKeyType,
  comparableType: (text) => foreignKeyType(text).text,
  referentialAction: () => undefined,
  createTable,
  addForeignKey,
};
