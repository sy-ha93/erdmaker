import { execFile } from 'node:child_process';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type DataType,
  type DdlColumn,
  type DdlDialect,
  type DdlForeignKey,
  type DdlTable,
  type DdlTypeMapping,
  exportDdl,
  loadModel,
  type ReadonlyModel,
  type ReferentialAction,
  resolveType,
} from '@erdmaker/core';
import { createNodeFileSystem } from '@erdmaker/core/node';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

const REPO_DIR = fileURLToPath(new URL('../../../', import.meta.url));
const EXAMPLE_DIR = join(REPO_DIR, 'format/v0/examples/shop');
const THIS_FILE = fileURLToPath(import.meta.url);

/** `[name]`, a `]` doubled. */
const quote = (name: string): string => `[${name.replaceAll(']', ']]')}]`;

const placed = (table: { schema?: string; name: string }): string =>
  table.schema === undefined
    ? quote(table.name)
    : `${quote(table.schema)}.${quote(table.name)}`;

const list = (names: readonly string[]): string => names.map(quote).join(', ');

const literal = (text: string): string => `'${text.replaceAll("'", "''")}'`;

/** The toy's own type names: none is a type of PostgreSQL or MySQL. */
function toyType(type: DataType): DdlTypeMapping {
  const { length, precision, scale } = type;
  switch (type.base) {
    case 'string':
      return {
        text: length === undefined ? 'TOY_TEXT' : `TOY_TEXT<${length}>`,
      };
    case 'integer':
      return { text: 'TOY_WHOLE' };
    case 'decimal':
      return {
        text:
          precision === undefined
            ? 'TOY_EXACT'
            : `TOY_EXACT<${precision},${scale ?? 0}>`,
      };
    case 'float':
      return { text: 'TOY_REAL' };
    case 'boolean':
      return { text: 'TOY_FLAG' };
    case 'date':
      return { text: 'TOY_DAY' };
    case 'time':
      return { text: 'TOY_CLOCK' };
    case 'datetime':
      return { text: 'TOY_MOMENT' };
    case 'binary':
      return { text: 'TOY_BYTES' };
    case 'json':
      return { text: 'TOY_TREE', keyable: false };
    case 'uuid':
      return { text: 'TOY_UID' };
  }
}

const TOY_ACTIONS: Readonly<Record<ReferentialAction, string | undefined>> = {
  cascade: 'FOLLOW',
  restrict: 'REFUSE',
  'set-null': 'EMPTY',
  'set-default': undefined,
  none: 'IGNORE',
};

function toyDefault(value: NonNullable<DdlColumn['default']>): string {
  switch (value.kind) {
    case 'string':
      return literal(value.value);
    case 'boolean':
      return value.value ? 'YES' : 'NO';
    default:
      return value.text;
  }
}

/**
 * A third dialect, made only of what `@erdmaker/core` exports (F06 FR-02):
 * names in brackets, its own type names and statement shapes, and a limit
 * of `max` characters for every name.
 */
function toyDialect(max: number): DdlDialect {
  return {
    id: 'toy',
    identifierLimit: { max, unit: 'characters' },
    nameGroups: [
      {
        within: 'schema',
        kinds: ['table', 'primaryKey', 'uniqueKey', 'index', 'foreignKey'],
      },
    ],
    nameKey: (name) => name,
    identifierProblem: () => undefined,
    mapType: toyType,
    foreignKeyType: (text) => ({ text }),
    comparableType: (text) => text,
    referentialAction: (action) => {
      const text = TOY_ACTIONS[action];
      return text === undefined ? undefined : { text };
    },
    createTable(table: DdlTable): string[] {
      const lines: string[] = [];
      for (const column of table.columns) {
        let line = `  ${quote(column.name)} ${column.type}`;
        if (column.notNull) line += ' REQUIRED';
        if (column.default !== undefined) {
          line += ` INITIAL ${toyDefault(column.default)}`;
        }
        lines.push(line);
      }
      if (table.primaryKey !== undefined) {
        lines.push(
          `  MAIN KEY ${quote(table.primaryKey.name)} (${list(table.primaryKey.columns)})`,
        );
      }
      for (const key of table.uniqueKeys) {
        lines.push(`  ONLY KEY ${quote(key.name)} (${list(key.columns)})`);
      }
      const statements = [
        `MAKE TABLE ${placed(table)} WITH\n${lines.join('\n')}\nEND`,
      ];
      for (const index of table.indexes) {
        statements.push(
          `MAKE LOOKUP ${quote(index.name)} FOR ${placed(table)} (${list(index.columns)})`,
        );
      }
      statements.push(`NOTE ${placed(table)} ${literal(table.comment)}`);
      return statements;
    },
    addForeignKey(foreignKey: DdlForeignKey): string[] {
      let text =
        `LINK ${quote(foreignKey.name)} FROM ${placed(foreignKey.table)} (${list(foreignKey.columns)})` +
        ` TO ${placed(foreignKey.references)} (${list(foreignKey.referencedColumns)})`;
      if (foreignKey.onDelete !== undefined) {
        text += ` WHEN GONE ${foreignKey.onDelete}`;
      }
      if (foreignKey.onUpdate !== undefined) {
        text += ` WHEN CHANGED ${foreignKey.onUpdate}`;
      }
      return [text];
    },
  };
}

let base = '';
let model: ReadonlyModel;

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'erdmaker-toy-'));
  const dir = join(base, 'shop');
  await cp(EXAMPLE_DIR, dir, { recursive: true });
  const file = join(dir, 'entities/product.yaml');
  const text = await readFile(file, 'utf8');
  const search = '      types:\n        postgresql: jsonb\n';
  expect(text.split(search)).toHaveLength(2);
  await writeFile(
    file,
    text.replace(search, `${search}        toy: TOYJSON\n`),
  );
  const loaded = await loadModel(createNodeFileSystem(dir), '');
  expect(loaded.issues).toEqual([]);
  model = loaded.model;
});

afterAll(async () => {
  await rm(base, { recursive: true, force: true });
});

const inScope = (item: { scope?: string }) => item.scope !== 'logical';

/**
 * Every name the export writes, read from the model's data (FR-06): table,
 * column, key (written or `<table>_<key id>`) and FK names (the
 * relationship's, or `<child table>_<link id>`, a member's always made).
 */
function namesOf(of: ReadonlyModel): string[] {
  const tables = new Map<string, string>();
  const names: string[] = [];
  for (const { data } of of.entities) {
    if (!inScope(data)) continue;
    const table = data.physical?.name ?? data.id;
    tables.set(data.id, table);
    names.push(table);
    for (const attribute of data.attributes ?? []) {
      if (inScope(attribute)) {
        names.push(attribute.physical?.name ?? attribute.id);
      }
    }
    for (const key of data.keys ?? []) {
      if (inScope(key)) names.push(key.physical?.name ?? `${table}_${key.id}`);
    }
  }
  for (const { data } of of.relationships) {
    if (!inScope(data) || data.kind === 'many-to-many') continue;
    names.push(data.physical?.name ?? `${tables.get(data.child)}_${data.id}`);
  }
  for (const { data } of of.subtypes) {
    if (!inScope(data)) continue;
    for (const member of data.members) {
      names.push(`${tables.get(member.entity)}_${member.id}`);
    }
  }
  return names;
}

const codePoints = (text: string) => [...text].length;

describe('세 번째 방언', () => {
  test('a dialect of the toy, limit 64: the example with its own text, the raw TOYJSON, no issues', () => {
    const result = exportDdl(model, toyDialect(64));
    expect(result.issues).toEqual([]);
    expect(result.counts).toEqual({
      tables: 10,
      columns: 35,
      primaryKeys: 10,
      uniqueKeys: 3,
      indexes: 1,
      foreignKeys: 12,
    });
    const lines = result.text.split('\n');
    expect(lines.slice(0, 3)).toEqual([
      '-- erdmaker DDL export',
      '-- model: shop',
      '-- dialect: toy',
    ]);
    expect(result.text).not.toContain('"');
    expect(result.text).not.toContain('`');
    expect(result.text).not.toContain('CREATE ');

    // Each column line holds the type of the model: the raw `toy` type, or
    // the toy's name of the logical type.
    const columns = new Map<string, string>();
    let table = '';
    for (const line of lines) {
      const made = /^MAKE TABLE \[([^\]]+)\] WITH$/.exec(line);
      if (made) table = made[1]!;
      const found = /^ {2}\[([^\]]+)\] (\S+)/.exec(line);
      if (found) columns.set(`${table}.${found[1]}`, found[2]!);
    }
    const expected = new Map<string, string>();
    for (const { data } of model.entities) {
      const table = data.physical?.name ?? data.id;
      for (const attribute of data.attributes ?? []) {
        if (!inScope(attribute)) continue;
        const resolved = resolveType(model, attribute, 'toy');
        const name = `${table}.${attribute.physical?.name ?? attribute.id}`;
        if (resolved.kind === 'physical') expected.set(name, resolved.text);
        else if (resolved.kind === 'logical') {
          const mapped = toyType(resolved.type);
          expected.set(name, 'text' in mapped ? mapped.text : '?');
        }
      }
    }
    expect(columns.size).toBe(35);
    expect(columns.get('PRODUCT.SPEC')).toBe('TOYJSON');
    expect(Object.fromEntries(columns)).toEqual(Object.fromEntries(expected));
    for (const [name, type] of columns) {
      if (name !== 'PRODUCT.SPEC') expect(type).toMatch(/^TOY_/);
    }

    // Every name of the model is in brackets, and only those.
    const bracketed = new Set(
      [...result.text.matchAll(/\[([^\]]+)\]/g)].map((found) => found[1]!),
    );
    expect([...bracketed].sort()).toEqual([...new Set(namesOf(model))].sort());
    expect(result.text).toContain(
      'LINK [FK_ORDERS_CUSTOMER] FROM [ORDERS] ([CUST_NO]) TO [CUSTOMER] ([CUST_NO]) WHEN GONE REFUSE WHEN CHANGED REFUSE;\n',
    );
  });

  test('the same dialect, limit 10: no text, identifier-too-long for every name over 10 characters', () => {
    const result = exportDdl(model, toyDialect(10));
    expect(result.text).toBe('');
    const long = namesOf(model).filter((name) => codePoints(name) > 10);
    expect(long.length).toBeGreaterThan(20);
    for (const issue of result.issues) {
      expect([issue.code, issue.severity]).toEqual([
        'identifier-too-long',
        'error',
      ]);
    }
    const cited = result.issues.map((issue) => {
      const found =
        /: name "(.+)" is (\d+) characters long; toy allows 10/.exec(
          issue.message,
        );
      expect(found).not.toBeNull();
      expect(Number(found![2])).toBe(codePoints(found![1]!));
      return found![1]!;
    });
    expect(cited.sort()).toEqual(long.sort());
    expect(result.issues).toContainEqual(
      expect.objectContaining({
        file: 'entities/corporate_customer.yaml',
        message:
          'entity "corporate_customer": name "CORPORATE_CUSTOMER" is 18 characters long; toy allows 10',
      }),
    );
    expect(result.counts).toEqual({
      tables: 0,
      columns: 0,
      primaryKeys: 0,
      uniqueKeys: 0,
      indexes: 0,
      foreignKeys: 0,
    });
  });

  test('this file imports only @erdmaker/core, @erdmaker/core/node, Node modules and the test runner', async () => {
    const source = await readFile(THIS_FILE, 'utf8');
    const modules = [
      ...source.matchAll(/^\s*(?:import|export)\b[^;]*?['"]([^'"]+)['"]/gms),
    ].map((found) => found[1]!);
    expect(modules.length).toBeGreaterThan(5);
    expect(source).not.toMatch(/\bimport\s*\(/);
    expect(source).not.toMatch(/\brequire\s*\(/);
    for (const name of modules) {
      expect(
        name === '@erdmaker/core' ||
          name === '@erdmaker/core/node' ||
          name === 'vitest' ||
          name.startsWith('node:'),
        name,
      ).toBe(true);
    }
  });

  test('the core sources other than tests do not hold the word toy', async () => {
    const code = await new Promise<number | null>((done) => {
      execFile(
        'git',
        ['grep', '-q', 'toy', '--', 'packages/core/src', ':(exclude)*.test.ts'],
        { cwd: REPO_DIR },
        (error) =>
          done(
            error === null
              ? 0
              : typeof error.code === 'number'
                ? error.code
                : null,
          ),
      );
    });
    expect(code).toBe(1);
  });
});
