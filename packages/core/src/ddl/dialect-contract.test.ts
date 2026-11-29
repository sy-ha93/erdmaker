import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import type { DataType, Model } from '../model/types.js';
import {
  ddlModel,
  migratedFrom,
  primaryKey,
  relationship,
  table,
  typed,
} from '../testing/ddl/models.js';
import { cachedExampleFiles, loadFiles } from '../testing/editing.js';
import { ddlDialects } from './dialects/index.js';
import { exportDdl } from './export.js';
import type { DdlDialect, DdlForeignKey, DdlTable } from './types.js';

const postgresql = ddlDialects.postgresql;

const example = (): Promise<Model> => loadFiles(cachedExampleFiles());

const golden = (dialect: 'postgresql' | 'mysql'): string =>
  readFileSync(
    new URL(`./golden/shop.${dialect}.sql`, import.meta.url),
    'utf8',
  );

/** What a recording dialect saw, call by call. */
interface Calls {
  mapType: DataType[];
  foreignKeyType: string[];
  comparableType: string[];
  createTable: DdlTable[];
  addForeignKey: DdlForeignKey[];
}

/**
 * The built-in PostgreSQL dialect with its functions recording what they
 * get, and with `change` laid over it (a function given there replaces the
 * built-in one, after the record).
 */
function recording(change: Partial<DdlDialect> = {}): {
  dialect: DdlDialect;
  calls: Calls;
} {
  const calls: Calls = {
    mapType: [],
    foreignKeyType: [],
    comparableType: [],
    createTable: [],
    addForeignKey: [],
  };
  const dialect: DdlDialect = {
    ...postgresql,
    mapType: (type) => {
      calls.mapType.push(type);
      return (change.mapType ?? postgresql.mapType)(type);
    },
    foreignKeyType: (text) => {
      calls.foreignKeyType.push(text);
      return (change.foreignKeyType ?? postgresql.foreignKeyType)(text);
    },
    comparableType: (text) => {
      calls.comparableType.push(text);
      return (change.comparableType ?? postgresql.comparableType)(text);
    },
    createTable: (table) => {
      calls.createTable.push(table);
      return (change.createTable ?? postgresql.createTable)(table);
    },
    addForeignKey: (foreignKey) => {
      calls.addForeignKey.push(foreignKey);
      return (change.addForeignKey ?? postgresql.addForeignKey)(foreignKey);
    },
  };
  return { dialect, calls };
}

const json = (value: unknown): string => JSON.stringify(value);

// The logical types of the example's columns that have no PostgreSQL raw type.
const LOGICAL_TYPES: DataType[] = [
  { base: 'string', length: 10 },
  { base: 'string', length: 200 },
  { base: 'string', length: 100 },
  { base: 'string', length: 10 },
  { base: 'string', length: 100 },
  { base: 'string', length: 1 },
  { base: 'string', length: 320 },
  { base: 'datetime' },
  { base: 'datetime' },
  { base: 'integer' },
  { base: 'integer' },
  { base: 'decimal', precision: 15, scale: 2 },
  { base: 'date' },
  { base: 'string', length: 100 },
  { base: 'decimal', precision: 15, scale: 2 },
  { base: 'string', length: 100 },
];

// Appendix C, "두 글의 순서".
const TABLE_ORDER = [
  'ADDRESS',
  'CATEGORY',
  'CORPORATE_CUSTOMER',
  'CUSTOMER',
  'ORDERS',
  'ORDER_ITEM',
  'PERSONAL_CUSTOMER',
  'PRODUCT',
  'PRODUCT_TAG',
  'TAG',
];

const FOREIGN_KEY_ORDER = [
  'ADDRESS_customer_has_address',
  'CATEGORY_category_has_subcategory',
  'CORPORATE_CUSTOMER_customer_is_corporate',
  'FK_ORDERS_CUSTOMER',
  'ORDERS_order_bills_to',
  'ORDERS_order_ships_to',
  'ORDER_ITEM_order_contains_item',
  'ORDER_ITEM_product_ordered_as_item',
  'PERSONAL_CUSTOMER_customer_is_personal',
  'PRODUCT_category_classifies_product',
  'PRODUCT_TAG_product_tag_product',
  'PRODUCT_TAG_product_tag_tag',
];

/** Every `type` object of the model's attributes and domains. */
function typeObjects(model: Model): Set<unknown> {
  const out = new Set<unknown>();
  for (const { data } of model.entities) {
    for (const attribute of data.attributes) {
      if (attribute.type !== undefined) out.add(attribute.type);
    }
  }
  for (const { data } of model.dictionaries) {
    for (const domain of data.domains ?? []) {
      if (domain.type !== undefined) out.add(domain.type);
    }
  }
  return out;
}

/** The example's migrated attributes that are columns, as the model writes them. */
function migratedAttributes(model: Model): string[] {
  const out: string[] = [];
  for (const { data } of model.entities) {
    for (const attribute of data.attributes) {
      const scope = attribute.scope ?? data.scope ?? 'both';
      if ((attribute.migratedFrom ?? []).length > 0 && scope !== 'logical') {
        out.push(`${data.id}.${attribute.id}`);
      }
    }
  }
  return out;
}

describe('방언이 맡는 것', () => {
  test('calls mapType 16 times, for the columns of a logical type only', async () => {
    const { dialect, calls } = recording();
    expect(exportDdl(await example(), dialect).issues).toEqual([]);
    expect(calls.mapType.map(json).sort()).toEqual(
      LOGICAL_TYPES.map(json).sort(),
    );
  });

  test('gives mapType a copy, not an object of the model', async () => {
    const model = await example();
    const { dialect, calls } = recording();
    exportDdl(model, dialect);
    const objects = typeObjects(model);
    expect(objects.size).toBeGreaterThan(0);
    expect(calls.mapType).toHaveLength(16);
    for (const type of calls.mapType) expect(objects.has(type)).toBe(false);
  });

  test('calls foreignKeyType once for each migrated attribute with a raw type', async () => {
    const model = await example();
    const { dialect, calls } = recording();
    exportDdl(model, dialect);
    expect(migratedAttributes(model)).toHaveLength(12);
    expect(calls.foreignKeyType).toEqual(Array<string>(12).fill('bigint'));
  });

  test('calls comparableType for each raw side of a pair, the parent too', async () => {
    const { dialect, calls } = recording();
    exportDdl(await example(), dialect);
    expect(calls.comparableType).toEqual(Array<string>(24).fill('bigint'));
  });

  test('keeps the type createTable gets whatever comparableType gives', async () => {
    const { dialect, calls } = recording({ comparableType: () => 'compared' });
    const result = exportDdl(await example(), dialect);
    expect(result.issues).toEqual([]);
    expect(result.text).toBe(golden('postgresql'));
    const types = calls.createTable.flatMap((one) =>
      one.columns.map((col) => col.type),
    );
    expect(types).not.toContain('compared');
    expect(types.filter((type) => type === 'bigint')).toHaveLength(18);
  });

  test('calls createTable 10 times and addForeignKey 12 times, in the order of the text', async () => {
    const { dialect, calls } = recording();
    exportDdl(await example(), dialect);
    expect(calls.createTable.map((one) => one.name)).toEqual(TABLE_ORDER);
    expect(calls.addForeignKey.map((one) => one.name)).toEqual(
      FOREIGN_KEY_ORDER,
    );
  });

  test('gives createTable the columns of ORDERS in attribute order', async () => {
    const { dialect, calls } = recording();
    exportDdl(await example(), dialect);
    const orders = calls.createTable.find((one) => one.name === 'ORDERS')!;
    expect(orders.columns.map((col) => col.name)).toEqual([
      'ORD_NO',
      'CUST_NO',
      'SHIP_ADDR_NO',
      'BILL_ADDR_NO',
      'ORD_DTM',
      'CREATED_AT',
    ]);
    const created = orders.columns.find((col) => col.name === 'CREATED_AT')!;
    expect(created.default).toEqual({
      kind: 'expression',
      text: 'CURRENT_TIMESTAMP',
    });
    const number = orders.columns.find((col) => col.name === 'ORD_NO')!;
    expect('mapped' in number).toBe(false);
    expect(number.type).toBe('bigint');
    const ordered = orders.columns.find((col) => col.name === 'ORD_DTM')!;
    expect(ordered.mapped).toEqual({ base: 'datetime' });
  });

  test('ends each statement the dialect gives with a semicolon and a line feed', async () => {
    const { dialect } = recording({
      createTable: () => ['A', 'B'],
      addForeignKey: () => ['C'],
    });
    const { text } = exportDdl(await example(), dialect);
    expect(text).toBe(
      '-- erdmaker DDL export\n-- model: shop\n-- dialect: postgresql\n' +
        '\nA;\nB;\n'.repeat(10) +
        '\nC;\n'.repeat(12),
    );
  });

  test('gives the dialect names unquoted and as written', () => {
    const { dialect, calls } = recording();
    const model = ddlModel({
      entities: [
        table('p', [typed('id', { base: 'integer' }, { nullable: false })], {
          physical: { name: 'p"a `b' },
          keys: primaryKey('id'),
        }),
        table(
          'c',
          [
            typed(
              'ref',
              { base: 'integer' },
              {
                physical: { name: 'r\'e"f' },
                rolenamed: true,
                migratedFrom: migratedFrom('r', 'id'),
              },
            ),
          ],
          { physical: { name: 'c"t' } },
        ),
      ],
      relationships: [relationship('r', 'p', 'c')],
    });
    expect(exportDdl(model, dialect).issues).toEqual([]);
    expect(calls.createTable.map((one) => one.name)).toEqual(['c"t', 'p"a `b']);
    expect(calls.createTable[0]!.columns[0]!.name).toBe('r\'e"f');
    expect(calls.addForeignKey).toEqual([
      {
        table: { name: 'c"t' },
        name: 'c"t_r',
        columns: ['r\'e"f'],
        references: { name: 'p"a `b' },
        referencedColumns: ['id'],
      },
    ]);
  });

  test('freezes ddlDialects and the dialects in it', () => {
    expect(Object.isFrozen(ddlDialects)).toBe(true);
    for (const dialect of [ddlDialects.mysql, ddlDialects.postgresql]) {
      expect(Object.isFrozen(dialect)).toBe(true);
      expect(Object.isFrozen(dialect.identifierLimit)).toBe(true);
      expect(Object.isFrozen(dialect.nameGroups)).toBe(true);
    }
    const open = ddlDialects as unknown as Record<string, unknown>;
    expect(() => {
      open.mysql = postgresql;
    }).toThrow(TypeError);
    expect(() => {
      open.oracle = postgresql;
    }).toThrow(TypeError);
    const dialect = ddlDialects.mysql as unknown as Record<string, unknown>;
    expect(() => {
      dialect.mapType = () => ({ text: 'x' });
    }).toThrow(TypeError);
    expect(() => {
      (dialect.identifierLimit as Record<string, unknown>).max = 1;
    }).toThrow(TypeError);
    expect(ddlDialects.mysql.mapType({ base: 'integer' })).toEqual({
      text: 'int',
    });
    expect(ddlDialects.mysql.identifierLimit.max).toBe(64);
  });

  // D-05 (phase 3): a dialect that changes what it gets changes no other statement.
  test('gives each foreign key its own table and reference objects', async () => {
    const { dialect } = recording({
      addForeignKey: (foreignKey) => {
        const statements = postgresql.addForeignKey(foreignKey);
        foreignKey.table.name = 'CHANGED';
        foreignKey.table.schema = 'changed';
        foreignKey.references.name = 'CHANGED';
        foreignKey.references.schema = 'changed';
        foreignKey.columns.push('CHANGED');
        foreignKey.referencedColumns.push('CHANGED');
        return statements;
      },
    });
    const { text } = exportDdl(await example(), dialect);
    expect(text).toBe(golden('postgresql'));
  });

  test('a dialect that changes the table it gets changes no other statement and no count', async () => {
    const { dialect } = recording({
      createTable: (table) => {
        const statements = postgresql.createTable(table);
        table.name = 'CHANGED';
        table.schema = 'changed';
        for (const col of table.columns) {
          col.name = 'CHANGED';
          col.type = 'changed';
          if (col.mapped !== undefined) col.mapped.base = 'json';
          if (col.default?.kind === 'expression') col.default.text = 'x';
        }
        table.primaryKey?.columns.push('CHANGED');
        for (const key of [...table.uniqueKeys, ...table.indexes]) {
          key.name = 'CHANGED';
          key.columns.push('CHANGED');
        }
        table.columns.push(table.columns[0]!);
        return statements;
      },
    });
    const model = await example();
    const { text, counts } = exportDdl(model, dialect);
    expect(text).toBe(golden('postgresql'));
    expect(counts).toEqual(exportDdl(model, postgresql).counts);
  });

  test('the same for a key the foreign key references and its columns', () => {
    const seen: DdlForeignKey[] = [];
    const { dialect } = recording({
      createTable: (table) => {
        const statements = postgresql.createTable(table);
        for (const col of table.columns) col.name = 'CHANGED';
        if (table.primaryKey !== undefined) table.primaryKey.columns[0] = 'X';
        return statements;
      },
      addForeignKey: (foreignKey) => {
        seen.push(structuredClone(foreignKey));
        return postgresql.addForeignKey(foreignKey);
      },
    });
    const model = ddlModel({
      entities: [
        table('p', [typed('id', { base: 'integer' }, { nullable: false })], {
          keys: primaryKey('id'),
        }),
        table('c', [
          typed(
            'a',
            { base: 'integer' },
            {
              rolenamed: true,
              migratedFrom: migratedFrom('r1', 'id'),
            },
          ),
          typed(
            'b',
            { base: 'integer' },
            {
              rolenamed: true,
              migratedFrom: migratedFrom('r2', 'id'),
            },
          ),
        ]),
      ],
      relationships: [
        relationship('r1', 'p', 'c'),
        relationship('r2', 'p', 'c'),
      ],
    });
    expect(exportDdl(model, dialect).issues).toEqual([]);
    expect(seen).toEqual([
      {
        table: { name: 'c' },
        name: 'c_r1',
        columns: ['a'],
        references: { name: 'p' },
        referencedColumns: ['id'],
      },
      {
        table: { name: 'c' },
        name: 'c_r2',
        columns: ['b'],
        references: { name: 'p' },
        referencedColumns: ['id'],
      },
    ]);
  });
});
