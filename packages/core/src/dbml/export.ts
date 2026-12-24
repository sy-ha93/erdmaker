import { ddlDialects } from '../ddl/dialects/index.js';
import { exportPhysical, type Physical } from '../ddl/export.js';
import type { DdlColumn, DdlExport, DdlForeignKey } from '../ddl/types.js';
import { dialectOf } from '../docs/facts.js';
import type { ReadonlyModel } from '../model/types.js';
import type { FilePositions } from '../validate/issues.js';

const ESCAPES: Readonly<Record<string, string>> = {
  '\\': '\\\\',
  '\n': '\\n',
  '\r': '\\r',
  '\t': '\\t',
};

const escaped = (text: string, quote: string): string =>
  text.replace(/[\\\n\r\t'"`]/g, (char) =>
    char === quote ? `\\${char}` : (ESCAPES[char] ?? char),
  );

const string = (text: string): string => `'${escaped(text, "'")}'`;

/** A name, bare when DBML can read it so. */
const name = (text: string): string =>
  /^[A-Za-z_][A-Za-z0-9_]*$/.test(text) ? text : `"${escaped(text, '"')}"`;

/** A type, bare when it is one word with numbers in brackets at most. */
const type = (text: string): string =>
  /^[A-Za-z_][A-Za-z0-9_]*(\(\d+(,\d+)*\))?$/.test(text)
    ? text
    : `"${escaped(text, '"')}"`;

const place = (table: { schema?: string; name: string }): string =>
  table.schema === undefined
    ? name(table.name)
    : `${name(table.schema)}.${name(table.name)}`;

/** `a`, or `(a, b)`. */
const columnList = (columns: readonly string[]): string =>
  columns.length === 1
    ? name(columns[0]!)
    : `(${columns.map(name).join(', ')})`;

function defaultText(value: NonNullable<DdlColumn['default']>): string {
  switch (value.kind) {
    case 'string':
      return string(value.value);
    case 'number':
      return value.text;
    case 'boolean':
      return String(value.value);
    case 'expression':
      return `\`${escaped(value.text, '`')}\``;
  }
}

const AUTO_INCREMENT = ' AUTO_INCREMENT';

function columnLine(
  column: DdlColumn,
  mysql: boolean,
  primary: boolean,
): string {
  const increment = mysql && column.type.endsWith(AUTO_INCREMENT);
  const settings: string[] = [];
  if (primary) settings.push('pk');
  if (increment) settings.push('increment');
  if (column.notNull) settings.push('not null');
  if (column.default !== undefined) {
    settings.push(`default: ${defaultText(column.default)}`);
  }
  if (column.comment !== '') settings.push(`note: ${string(column.comment)}`);
  const text = increment
    ? column.type.slice(0, -AUTO_INCREMENT.length)
    : column.type;
  const tail = settings.length === 0 ? '' : ` [${settings.join(', ')}]`;
  return `  ${name(column.name)} ${type(text)}${tail}`;
}

function refLine(foreignKey: DdlForeignKey): string {
  const settings: string[] = [];
  if (foreignKey.onDelete !== undefined) {
    settings.push(`delete: ${foreignKey.onDelete.toLowerCase()}`);
  }
  if (foreignKey.onUpdate !== undefined) {
    settings.push(`update: ${foreignKey.onUpdate.toLowerCase()}`);
  }
  const from = `${place(foreignKey.table)}.${columnList(foreignKey.columns)}`;
  const to = `${place(foreignKey.references)}.${columnList(foreignKey.referencedColumns)}`;
  const tail = settings.length === 0 ? '' : ` [${settings.join(', ')}]`;
  return `Ref ${name(foreignKey.name)}: ${from} > ${to}${tail}`;
}

/** The physical model as DBML. */
/** The first line of an exported text. */
export const EXPORT_HEADER = '// erdmaker DBML export';

function dbmlText({ modelId, dialect, tables, foreignKeys }: Physical): string {
  const mysql = dialect.id === 'mysql';
  const lines = [
    EXPORT_HEADER,
    `Project ${name(modelId)} {`,
    `  database_type: ${string(mysql ? 'MySQL' : 'PostgreSQL')}`,
    '}',
  ];
  const written = new Set<string>();
  for (const table of tables) {
    written.add(place(table));
    const key = table.primaryKey;
    // MySQL has no name for a primary key; one made from the table's is left out.
    const named =
      key !== undefined && !mysql && key.name !== `${table.name}_pk`;
    const inline =
      key?.columns.length === 1 && !named ? key.columns[0] : undefined;
    lines.push('', `Table ${place(table)} {`);
    for (const column of table.columns) {
      lines.push(columnLine(column, mysql, column.name === inline));
    }
    const indexes: string[] = [];
    const add = (columns: readonly string[], settings: string[]) =>
      indexes.push(`    ${columnList(columns)} [${settings.join(', ')}]`);
    if (key !== undefined && inline === undefined) {
      add(key.columns, named ? ['pk', `name: ${string(key.name)}`] : ['pk']);
    }
    for (const unique of table.uniqueKeys) {
      add(unique.columns, ['unique', `name: ${string(unique.name)}`]);
    }
    for (const index of table.indexes) {
      add(index.columns, [`name: ${string(index.name)}`]);
    }
    if (indexes.length > 0) lines.push('', '  indexes {', ...indexes, '  }');
    if (table.comment !== '')
      lines.push('', `  Note: ${string(table.comment)}`);
    lines.push('}');
  }
  if (foreignKeys.length > 0) lines.push('');
  for (const foreignKey of foreignKeys) {
    // DBML refuses a reference to a table it does not have: one of a linked schema.
    const out = written.has(place(foreignKey.references)) ? '' : '// ';
    lines.push(`${out}${refLine(foreignKey)}`);
  }
  return `${lines.join('\n')}\n`;
}

/**
 * The model's physical side as DBML (F15): the tables, columns, keys,
 * foreign keys, types and issues of `exportDdl` in the same dialect, the
 * model's first target when none is given.
 */
export const exportDbml = (
  model: ReadonlyModel,
  dialect: 'mysql' | 'postgresql' = dialectOf(model),
  positions?: FilePositions,
): DdlExport =>
  exportPhysical(model, ddlDialects[dialect], dbmlText, positions);
