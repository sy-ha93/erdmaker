import type mysql from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { compareCodeUnits } from '../../compare.js';
import { ddlDialects } from '../../ddl/dialects/index.js';
import { exportDdl } from '../../ddl/export.js';
import type { Model } from '../../model/types.js';
import { exampleModel } from '../editing.js';
import { Ledger, type MysqlSession, openMysql } from './connect.js';
import {
  type CatalogColumn,
  type CatalogForeignKey,
  type CatalogKey,
  EXAMPLE_FOREIGN_KEYS,
  EXAMPLE_INDEXES,
  EXAMPLE_UNIQUE_KEYS,
  entityOf,
  exampleColumns,
  examplePrimaryKeys,
  modelColumns,
  modelComments,
  modelPrimaryKeys,
  modelTables,
  sortColumns,
  sortKeys,
  TABLE_MODEL_TYPES,
  tableModelForeignKeys,
} from './expected.js';
import { tableModel } from './table-model.js';

const ledger = new Ledger();
let session: MysqlSession | undefined;

beforeAll(async () => {
  session = await openMysql(ledger);
});
afterAll(() => ledger.clean());

const db = (): mysql.Connection => session!.client;

/** `exportDdl(model).text` after checking it has no error. */
function ddlOf(model: Model): string {
  const result = exportDdl(model, ddlDialects.mysql);
  expect(result.issues.filter((issue) => issue.severity === 'error')).toEqual(
    [],
  );
  return result.text;
}

const rows = async <T>(text: string, values: unknown[] = []): Promise<T[]> => {
  const [found] = await db().query<mysql.RowDataPacket[]>(text, values);
  return found as T[];
};

/** `GROUP_CONCAT` with a separator no name of the models holds. */
const SEPARATOR = '\u0001';
const listed = (text: string): string[] => text.split(SEPARATOR);

async function tablesOf(schema: string): Promise<string[]> {
  const found = await rows<{ name: string }>(
    `SELECT TABLE_NAME AS name FROM information_schema.TABLES
     WHERE TABLE_SCHEMA = ?`,
    [schema],
  );
  return found.map((row) => row.name).sort(compareCodeUnits);
}

interface ColumnRow extends CatalogColumn {
  comment: string;
  extra: string;
  default: string | null;
}

async function columnsOf(schema: string): Promise<ColumnRow[]> {
  const found = await rows<Omit<ColumnRow, 'nullable'> & { nullable: string }>(
    `SELECT TABLE_NAME AS \`table\`, COLUMN_NAME AS \`column\`,
       ORDINAL_POSITION AS position, IS_NULLABLE AS nullable,
       COLUMN_TYPE AS type, COLUMN_COMMENT AS comment, EXTRA AS extra,
       COLUMN_DEFAULT AS \`default\`
     FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ?`,
    [schema],
  );
  return sortColumns(
    found.map((row) => ({
      ...row,
      position: Number(row.position),
      nullable: row.nullable === 'YES',
    })),
  );
}

const plain = (columns: ColumnRow[]): CatalogColumn[] =>
  columns.map(({ table, column, position, nullable, type }) => ({
    table,
    column,
    position,
    nullable,
    type,
  }));

/** Every comment of `schema`, keyed as `modelComments` keys them. */
async function commentsOf(schema: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const tables = await rows<{ name: string; comment: string }>(
    `SELECT TABLE_NAME AS name, TABLE_COMMENT AS comment
     FROM information_schema.TABLES WHERE TABLE_SCHEMA = ?`,
    [schema],
  );
  for (const table of tables) out[table.name] = table.comment;
  for (const column of await columnsOf(schema)) {
    out[`${column.table}.${column.column}`] = column.comment;
  }
  return out;
}

/** Primary keys or unique constraints, columns in key order. */
async function constraintsOf(
  schema: string,
  type: 'PRIMARY KEY' | 'UNIQUE',
): Promise<CatalogKey[]> {
  const found = await rows<{
    table: string;
    name: string;
    columns: string;
    positions: string;
  }>(
    `SELECT tc.TABLE_NAME AS \`table\`, tc.CONSTRAINT_NAME AS name,
       GROUP_CONCAT(k.COLUMN_NAME ORDER BY k.ORDINAL_POSITION SEPARATOR ?) AS columns,
       GROUP_CONCAT(k.ORDINAL_POSITION ORDER BY k.ORDINAL_POSITION SEPARATOR ?) AS positions
     FROM information_schema.TABLE_CONSTRAINTS tc
     JOIN information_schema.KEY_COLUMN_USAGE k
       ON k.CONSTRAINT_SCHEMA = tc.CONSTRAINT_SCHEMA
      AND k.CONSTRAINT_NAME = tc.CONSTRAINT_NAME
      AND k.TABLE_NAME = tc.TABLE_NAME
     WHERE tc.TABLE_SCHEMA = ? AND tc.CONSTRAINT_TYPE = ?
     GROUP BY tc.TABLE_NAME, tc.CONSTRAINT_NAME`,
    [SEPARATOR, SEPARATOR, schema, type],
  );
  return sortKeys(
    found.map((key) => {
      const columns = listed(key.columns);
      expect(listed(key.positions)).toEqual(
        columns.map((_, i) => String(i + 1)),
      );
      return { table: key.table, name: key.name, columns };
    }),
  );
}

/** The foreign keys: columns by `ORDINAL_POSITION`, with what they reference. */
async function foreignKeysOf(schema: string): Promise<CatalogForeignKey[]> {
  const found = await rows<{
    table: string;
    name: string;
    columns: string;
    schema: string;
    references: string;
    referencedColumns: string;
    deleteRule: string;
    updateRule: string;
  }>(
    `SELECT k.TABLE_NAME AS \`table\`, k.CONSTRAINT_NAME AS name,
       GROUP_CONCAT(k.COLUMN_NAME ORDER BY k.ORDINAL_POSITION SEPARATOR ?) AS columns,
       k.REFERENCED_TABLE_SCHEMA AS \`schema\`,
       k.REFERENCED_TABLE_NAME AS \`references\`,
       GROUP_CONCAT(k.REFERENCED_COLUMN_NAME ORDER BY k.ORDINAL_POSITION SEPARATOR ?)
         AS referencedColumns,
       rc.DELETE_RULE AS deleteRule, rc.UPDATE_RULE AS updateRule
     FROM information_schema.REFERENTIAL_CONSTRAINTS rc
     JOIN information_schema.KEY_COLUMN_USAGE k
       ON k.CONSTRAINT_SCHEMA = rc.CONSTRAINT_SCHEMA
      AND k.CONSTRAINT_NAME = rc.CONSTRAINT_NAME
      AND k.TABLE_NAME = rc.TABLE_NAME
     WHERE rc.CONSTRAINT_SCHEMA = ?
     GROUP BY k.TABLE_NAME, k.CONSTRAINT_NAME, k.REFERENCED_TABLE_SCHEMA,
       k.REFERENCED_TABLE_NAME, rc.DELETE_RULE, rc.UPDATE_RULE`,
    [SEPARATOR, SEPARATOR, schema],
  );
  return sortKeys(
    found.map((key) => ({
      table: key.table,
      name: key.name,
      columns: listed(key.columns),
      references:
        key.schema === schema
          ? key.references
          : `${key.schema}.${key.references}`,
      referencedColumns: listed(key.referencedColumns),
      deleteRule: key.deleteRule,
      updateRule: key.updateRule,
    })),
  );
}

/** Every index: its name and columns by `SEQ_IN_INDEX`. */
async function indexesOf(schema: string): Promise<CatalogKey[]> {
  const found = await rows<{ table: string; name: string; columns: string }>(
    `SELECT TABLE_NAME AS \`table\`, INDEX_NAME AS name,
       GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX SEPARATOR ?) AS columns
     FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ?
     GROUP BY TABLE_NAME, INDEX_NAME`,
    [SEPARATOR, schema],
  );
  return sortKeys(
    found.map((index) => ({
      table: index.table,
      name: index.name,
      columns: listed(index.columns),
    })),
  );
}

describe('실제 DB: MySQL 예제', () => {
  let model: Model;

  beforeAll(async () => {
    model = await exampleModel();
    await db().query(ddlOf(model));
  });
  afterAll(async () => {
    if (session === undefined) return;
    const drops = modelTables(model)
      .map((table) => `DROP TABLE IF EXISTS \`${table}\`;`)
      .join('\n');
    await db().query(
      `SET FOREIGN_KEY_CHECKS = 0;\n${drops}\nSET FOREIGN_KEY_CHECKS = 1`,
    );
  });

  test('creates the tables and columns of the example', async () => {
    const schema = session!.database;
    expect(await tablesOf(schema)).toEqual(modelTables(model));
    const columns = plain(await columnsOf(schema));
    expect(columns).toEqual(exampleColumns('mysql'));
    expect(columns).toHaveLength(35);
    expect(columns.filter((column) => !column.nullable)).toHaveLength(29);
    const names: Record<string, string[]> = {};
    for (const column of columns) {
      (names[column.table] ??= []).push(column.column);
    }
    expect(names).toEqual(modelColumns(model));
  });

  test('creates the keys and foreign keys of the example', async () => {
    const schema = session!.database;
    expect(await constraintsOf(schema, 'PRIMARY KEY')).toEqual(
      examplePrimaryKeys('mysql'),
    );
    expect(await constraintsOf(schema, 'UNIQUE')).toEqual(EXAMPLE_UNIQUE_KEYS);
    expect(await foreignKeysOf(schema)).toEqual(EXAMPLE_FOREIGN_KEYS);
  });

  test('creates the indexes of the model and, for the rest, the foreign keys', async () => {
    const indexes = await indexesOf(session!.database);
    const ours = sortKeys([
      ...examplePrimaryKeys('mysql'),
      ...EXAMPLE_UNIQUE_KEYS,
      ...EXAMPLE_INDEXES,
    ]);
    const isOurs = (index: CatalogKey) =>
      ours.some((one) => one.table === index.table && one.name === index.name);
    expect(indexes.filter(isOurs)).toEqual(ours);
    const others = indexes.filter((index) => !isOurs(index));
    for (const index of others) {
      const backed = EXAMPLE_FOREIGN_KEYS.find(
        (key) => key.table === index.table && key.name === index.name,
      );
      expect(backed?.columns, `${index.table}.${index.name}`).toEqual(
        index.columns,
      );
    }
    // The server backs seven of the twelve foreign keys (8.4.13, spec FR-13 1).
    expect(others).toHaveLength(7);
  });

  test('comments every table and column with its logical name', async () => {
    const comments = await commentsOf(session!.database);
    expect(comments).toEqual(modelComments(model, ''));
    expect(Object.keys(comments)).toHaveLength(45);
  });

  test('keeps the defaults and referential actions on rows', async () => {
    await db().query(
      `INSERT INTO \`CUSTOMER\` (\`CUST_NO\`, \`CUST_NM\`, \`CUST_TYPE_CD\`) VALUES
         (1, 'orders', 'P'), (2, 'owns the addresses', 'P');
       INSERT INTO \`ADDRESS\` (\`ADDR_NO\`, \`CUST_NO\`, \`ADDR\`) VALUES
         (10, 2, 'ships to'), (11, 2, 'bills to');
       INSERT INTO \`CATEGORY\` (\`CTGR_NO\`, \`CTGR_NM\`) VALUES (1, 'c');
       INSERT INTO \`PRODUCT\` (\`PROD_NO\`, \`PROD_NM\`, \`CTGR_NO\`, \`PRICE\`)
         VALUES (1, 'p', 1, 9.5);
       INSERT INTO \`ORDERS\`
         (\`ORD_NO\`, \`CUST_NO\`, \`SHIP_ADDR_NO\`, \`BILL_ADDR_NO\`, \`ORD_DTM\`)
         VALUES (100, 1, 10, 11, '2026-11-30 12:00:00');
       INSERT INTO \`ORDER_ITEM\` (\`ORD_NO\`, \`LINE_NO\`, \`PROD_NO\`, \`UNIT_PRICE\`)
         VALUES (100, 1, 1, 9.5)`,
    );
    const [item] = await rows<{ QTY: number }>(
      'SELECT `QTY` FROM `ORDER_ITEM`',
    );
    expect(item!.QTY).toBe(1);
    const [order] = await rows<{ CREATED_AT: Date | null }>(
      'SELECT `CREATED_AT` FROM `ORDERS`',
    );
    expect(order!.CREATED_AT).not.toBeNull();

    await db().query('DELETE FROM `ADDRESS` WHERE `ADDR_NO` = 11');
    const [billed] = await rows<{ BILL_ADDR_NO: number | null }>(
      'SELECT `BILL_ADDR_NO` FROM `ORDERS`',
    );
    expect(billed!.BILL_ADDR_NO).toBeNull();

    const refused = await db()
      .query('DELETE FROM `CUSTOMER` WHERE `CUST_NO` = 1')
      .then(
        () => undefined,
        (error: { errno?: number; message: string }) => error,
      );
    expect(refused?.errno).toBe(1451);
    expect(refused?.message).toContain('CONSTRAINT `FK_ORDERS_CUSTOMER`');

    await db().query('DELETE FROM `ORDERS` WHERE `ORD_NO` = 100');
    expect(await rows('SELECT * FROM `ORDER_ITEM`')).toEqual([]);
  });
});

describe('실제 DB: MySQL 표 모델', () => {
  let model: Model;
  let linked: string;

  beforeAll(async () => {
    linked = session!.linked;
    model = tableModel('mysql', session!.hex);
    await db().query(
      `CREATE TABLE \`${linked}\`.\`EXT\` (\`ext_id\` int NOT NULL PRIMARY KEY)`,
    );
    await db().query(ddlOf(model));
  });

  test('creates every table and column, types as appendix A lists them', async () => {
    const schema = session!.database;
    expect(await tablesOf(schema)).toEqual(modelTables(model));
    const columns = await columnsOf(schema);
    const names: Record<string, string[]> = {};
    for (const column of columns) {
      (names[column.table] ??= []).push(column.column);
    }
    expect(names).toEqual(modelColumns(model));
    const types = Object.fromEntries(
      columns
        .filter((column) => column.table === 'types')
        .map((column) => [column.column, column.type]),
    );
    expect(types).toEqual(TABLE_MODEL_TYPES.mysql);
  });

  test('keeps every comment to the character', async () => {
    const comments = await commentsOf(session!.database);
    expect(comments).toEqual(modelComments(model, ''));
    expect(comments.texts).toBe(entityOf(model, 'texts').name);
    expect(comments.texts).toContain('\\');
    expect(comments.texts).toContain('\r\n');
  });

  test('fills the defaults of the model on a row', async () => {
    const texts = entityOf(model, 'texts');
    await db().query('INSERT INTO `texts` (`id`) VALUES (1)');
    const [row] = await rows<Record<string, unknown>>('SELECT * FROM `texts`');
    let checked = 0;
    for (const attribute of texts.attributes) {
      const value = row![attribute.physical!.name!];
      const given = attribute.default;
      if (given === undefined) continue;
      checked += 1;
      if (typeof given === 'object') expect(value).not.toBeNull();
      else if (typeof given === 'number') expect(Number(value)).toBe(given);
      // `tinyint(1)` holds a boolean as 1 or 0.
      else if (typeof given === 'boolean') expect(value).toBe(given ? 1 : 0);
      else expect(value).toBe(given);
    }
    expect(checked).toBe(6);
  });

  test('makes primary key columns NOT NULL', async () => {
    const columns = await columnsOf(session!.database);
    const keys = modelPrimaryKeys(model);
    let checked = 0;
    for (const [table, names] of Object.entries(keys)) {
      for (const name of names) {
        const column = columns.find(
          (one) => one.table === table && one.column === name,
        );
        expect(column?.nullable, `${table}.${name}`).toBe(false);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(20);
    expect(
      columns.find((one) => one.table === 'types' && one.column === 'id'),
    ).toMatchObject({ nullable: false });
  });

  test('creates the foreign keys in the order of the referenced keys, with every action', async () => {
    expect(await foreignKeysOf(session!.database)).toEqual(
      tableModelForeignKeys('mysql', linked),
    );
  });

  test('leaves the linked table as the test made it', async () => {
    expect(await tablesOf(linked)).toEqual(['EXT']);
    expect(plain(await columnsOf(linked))).toEqual([
      {
        table: 'EXT',
        column: 'ext_id',
        position: 1,
        nullable: false,
        type: 'int',
      },
    ]);
    await db().query(
      `INSERT INTO \`${linked}\`.\`EXT\` VALUES (7);
       INSERT INTO \`uses_ext\` (\`id\`, \`ext_id\`) VALUES (1, 7)`,
    );
  });

  test('gives the generated key to the child as a plain bigint', async () => {
    const columns = await columnsOf(session!.database);
    const child = columns.filter((one) => one.table === 'auto_child');
    expect(child.find((one) => one.column === 'parent_id')?.type).toBe(
      'bigint',
    );
    for (const column of child) {
      expect(column.extra, column.column).not.toMatch(/auto_increment/i);
      expect(column.default, column.column).toBeNull();
    }
    const parent = columns.find(
      (one) => one.table === 'auto_parent' && one.column === 'id',
    );
    expect(parent?.extra).toMatch(/auto_increment/i);

    const [inserted] = await db().query<mysql.ResultSetHeader>(
      'INSERT INTO `auto_parent` () VALUES ()',
    );
    expect(inserted.insertId).toBeGreaterThan(0);
    await db().query(
      'INSERT INTO `auto_child` (`seq`, `parent_id`) VALUES (1, ?)',
      [inserted.insertId],
    );
    const [joined] = await rows<{ n: number }>(
      `SELECT count(*) AS n FROM \`auto_child\` c
       JOIN \`auto_parent\` p ON p.\`id\` = c.\`parent_id\``,
    );
    expect(Number(joined!.n)).toBe(1);
  });
});
