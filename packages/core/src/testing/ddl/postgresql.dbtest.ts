import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { compareCodeUnits } from '../../compare.js';
import { ddlDialects } from '../../ddl/dialects/index.js';
import { exportDdl } from '../../ddl/export.js';
import type { Model } from '../../model/types.js';
import { exampleModel } from '../editing.js';
import { Ledger, openPostgres, type PostgresSession } from './connect.js';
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
import { linkedSchemaName, tableModel } from './table-model.js';

const ledger = new Ledger();
let session: PostgresSession | undefined;

beforeAll(async () => {
  session = await openPostgres(ledger);
});
afterAll(() => ledger.clean());

const db = (): pg.Client => session!.client;

/** `exportDdl(model).text` after checking it has no error. */
function ddlOf(model: Model): string {
  const result = exportDdl(model, ddlDialects.postgresql);
  expect(result.issues.filter((issue) => issue.severity === 'error')).toEqual(
    [],
  );
  return result.text;
}

const rows = async <T extends pg.QueryResultRow>(
  text: string,
  values: unknown[] = [],
): Promise<T[]> => (await db().query<T>(text, values)).rows;

async function tablesOf(schema: string): Promise<string[]> {
  const found = await rows<{ name: string }>(
    `SELECT table_name::text AS name FROM information_schema.tables
     WHERE table_schema = $1`,
    [schema],
  );
  return found.map((row) => row.name).sort(compareCodeUnits);
}

interface ColumnRow extends CatalogColumn {
  comment: string | null;
  default: string | null;
  identity: string;
}

async function columnsOf(schema: string): Promise<ColumnRow[]> {
  const found = await rows<ColumnRow>(
    `SELECT c.table_name::text AS "table", c.column_name::text AS "column",
       c.ordinal_position::int AS position, c.is_nullable = 'YES' AS nullable,
       format_type(a.atttypid, a.atttypmod) AS type,
       col_description(a.attrelid, a.attnum) AS comment,
       c.column_default::text AS default, c.is_identity::text AS identity
     FROM information_schema.columns c
     JOIN pg_namespace n ON n.nspname = c.table_schema
     JOIN pg_class r ON r.relnamespace = n.oid AND r.relname = c.table_name
     JOIN pg_attribute a ON a.attrelid = r.oid AND a.attname = c.column_name
     WHERE c.table_schema = $1`,
    [schema],
  );
  return sortColumns(found);
}

const plain = (columns: ColumnRow[]): CatalogColumn[] =>
  columns.map(({ table, column, position, nullable, type }) => ({
    table,
    column,
    position,
    nullable,
    type,
  }));

async function tableComments(
  schema: string,
): Promise<Record<string, string | null>> {
  const found = await rows<{ name: string; comment: string | null }>(
    `SELECT r.relname::text AS name, obj_description(r.oid, 'pg_class') AS comment
     FROM pg_class r JOIN pg_namespace n ON n.oid = r.relnamespace
     WHERE n.nspname = $1 AND r.relkind = 'r'`,
    [schema],
  );
  return Object.fromEntries(found.map((row) => [row.name, row.comment]));
}

/** Every comment of `schema`, keyed as `modelComments` keys them. */
async function commentsOf(
  schema: string,
): Promise<Record<string, string | null>> {
  const out: Record<string, string | null> = {
    ...(await tableComments(schema)),
  };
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
  const found = await rows<CatalogKey & { positions: number[] }>(
    `SELECT tc.table_name::text AS "table", tc.constraint_name::text AS name,
       array_agg(k.column_name::text ORDER BY k.ordinal_position) AS columns,
       array_agg(k.ordinal_position::int ORDER BY k.ordinal_position) AS positions
     FROM information_schema.table_constraints tc
     JOIN information_schema.key_column_usage k
       ON k.constraint_schema = tc.constraint_schema
      AND k.constraint_name = tc.constraint_name
      AND k.table_name = tc.table_name
     WHERE tc.table_schema = $1 AND tc.constraint_type = $2
     GROUP BY 1, 2`,
    [schema, type],
  );
  for (const key of found) {
    expect(key.positions).toEqual(key.columns.map((_, i) => i + 1));
  }
  return sortKeys(
    found.map(({ table, name, columns }) => ({ table, name, columns })),
  );
}

/** The foreign keys: columns by `ordinal_position`, the referenced ones by `position_in_unique_constraint`. */
async function foreignKeysOf(schema: string): Promise<CatalogForeignKey[]> {
  const found = await rows<CatalogForeignKey & { schema: string }>(
    `SELECT k.table_name::text AS "table", rc.constraint_name::text AS name,
       array_agg(k.column_name::text ORDER BY k.ordinal_position) AS columns,
       u.table_schema::text AS schema, u.table_name::text AS "references",
       array_agg(u.column_name::text ORDER BY k.ordinal_position) AS "referencedColumns",
       rc.delete_rule::text AS "deleteRule", rc.update_rule::text AS "updateRule"
     FROM information_schema.referential_constraints rc
     JOIN information_schema.key_column_usage k
       ON k.constraint_schema = rc.constraint_schema
      AND k.constraint_name = rc.constraint_name
     JOIN information_schema.key_column_usage u
       ON u.constraint_schema = rc.unique_constraint_schema
      AND u.constraint_name = rc.unique_constraint_name
      AND u.ordinal_position = k.position_in_unique_constraint
     WHERE rc.constraint_schema = $1
     GROUP BY 1, 2, 4, 5, 7, 8`,
    [schema],
  );
  return sortKeys(
    found.map(({ schema: referenced, ...key }) => ({
      ...key,
      references:
        referenced === schema
          ? key.references
          : `${referenced}.${key.references}`,
    })),
  );
}

/** Every index: its name and columns by `pg_index.indkey`. */
async function indexesOf(schema: string): Promise<CatalogKey[]> {
  const found = await rows<CatalogKey>(
    `SELECT t.relname::text AS "table", i.relname::text AS name,
       ARRAY(SELECT a.attname::text
             FROM unnest(x.indkey::int2[]) WITH ORDINALITY AS k(n, o)
             JOIN pg_attribute a ON a.attrelid = x.indrelid AND a.attnum = k.n
             ORDER BY k.o) AS columns
     FROM pg_index x
     JOIN pg_class i ON i.oid = x.indexrelid
     JOIN pg_class t ON t.oid = x.indrelid
     JOIN pg_namespace n ON n.oid = t.relnamespace
     WHERE n.nspname = $1`,
    [schema],
  );
  return sortKeys(found);
}

describe('실제 DB: PostgreSQL 예제', () => {
  let model: Model;

  beforeAll(async () => {
    model = await exampleModel();
    await db().query(ddlOf(model));
  });
  afterAll(async () => {
    if (session === undefined) return;
    await db().query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  });

  test('creates the tables and columns of the example', async () => {
    expect(await tablesOf('public')).toEqual(modelTables(model));
    const columns = plain(await columnsOf('public'));
    expect(columns).toEqual(exampleColumns('postgresql'));
    expect(columns).toHaveLength(35);
    expect(columns.filter((column) => !column.nullable)).toHaveLength(29);
    const names: Record<string, string[]> = {};
    for (const column of columns) {
      (names[column.table] ??= []).push(column.column);
    }
    expect(names).toEqual(modelColumns(model));
  });

  test('creates the keys and foreign keys of the example', async () => {
    expect(await constraintsOf('public', 'PRIMARY KEY')).toEqual(
      examplePrimaryKeys('postgresql'),
    );
    expect(await constraintsOf('public', 'UNIQUE')).toEqual(
      EXAMPLE_UNIQUE_KEYS,
    );
    expect(await foreignKeysOf('public')).toEqual(EXAMPLE_FOREIGN_KEYS);
  });

  test('creates the indexes of the model and no other', async () => {
    const expected = sortKeys([
      ...examplePrimaryKeys('postgresql'),
      ...EXAMPLE_UNIQUE_KEYS,
      ...EXAMPLE_INDEXES,
    ]);
    expect(expected).toHaveLength(14);
    expect(await indexesOf('public')).toEqual(expected);
  });

  test('comments every table and column with its logical name', async () => {
    const comments = await commentsOf('public');
    expect(comments).toEqual(modelComments(model, null));
    expect(Object.keys(comments)).toHaveLength(45);
  });

  test('keeps the defaults and referential actions on rows', async () => {
    const client = db();
    await client.query(
      `INSERT INTO "CUSTOMER" ("CUST_NO", "CUST_NM", "CUST_TYPE_CD") VALUES
         (1, 'orders', 'P'), (2, 'owns the addresses', 'P');
       INSERT INTO "ADDRESS" ("ADDR_NO", "CUST_NO", "ADDR") VALUES
         (10, 2, 'ships to'), (11, 2, 'bills to');
       INSERT INTO "CATEGORY" ("CTGR_NO", "CTGR_NM") VALUES (1, 'c');
       INSERT INTO "PRODUCT" ("PROD_NO", "PROD_NM", "CTGR_NO", "PRICE")
         VALUES (1, 'p', 1, 9.5);
       INSERT INTO "ORDERS"
         ("ORD_NO", "CUST_NO", "SHIP_ADDR_NO", "BILL_ADDR_NO", "ORD_DTM")
         VALUES (100, 1, 10, 11, '2026-11-30 12:00:00');
       INSERT INTO "ORDER_ITEM" ("ORD_NO", "LINE_NO", "PROD_NO", "UNIT_PRICE")
         VALUES (100, 1, 1, 9.5)`,
    );
    const [item] = await rows<{ QTY: number }>(
      'SELECT "QTY" FROM "ORDER_ITEM"',
    );
    expect(item!.QTY).toBe(1);
    const [order] = await rows<{ CREATED_AT: Date | null }>(
      'SELECT "CREATED_AT" FROM "ORDERS"',
    );
    expect(order!.CREATED_AT).not.toBeNull();

    await client.query('DELETE FROM "ADDRESS" WHERE "ADDR_NO" = 11');
    const [billed] = await rows<{ BILL_ADDR_NO: string | null }>(
      'SELECT "BILL_ADDR_NO" FROM "ORDERS"',
    );
    expect(billed!.BILL_ADDR_NO).toBeNull();

    const refused = await client
      .query('DELETE FROM "CUSTOMER" WHERE "CUST_NO" = 1')
      .then(
        () => undefined,
        (error: pg.DatabaseError) => error,
      );
    expect(refused?.code).toBe('23503');
    expect(refused?.constraint).toBe('FK_ORDERS_CUSTOMER');

    await client.query('DELETE FROM "ORDERS" WHERE "ORD_NO" = 100');
    expect(await rows('SELECT * FROM "ORDER_ITEM"')).toEqual([]);
  });
});

describe('실제 DB: PostgreSQL 표 모델', () => {
  let model: Model;
  let linked: string;

  beforeAll(async () => {
    linked = linkedSchemaName(session!.hex);
    model = tableModel('postgresql', session!.hex);
    await db().query(
      `CREATE SCHEMA "${linked}";
       CREATE TABLE "${linked}"."EXT" ("ext_id" integer PRIMARY KEY)`,
    );
    await db().query(ddlOf(model));
  });

  test('creates every table and column, types as appendix A lists them', async () => {
    expect(await tablesOf('public')).toEqual(modelTables(model));
    const columns = await columnsOf('public');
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
    expect(types).toEqual(TABLE_MODEL_TYPES.postgresql);
  });

  test('keeps every comment to the character', async () => {
    const comments = await commentsOf('public');
    expect(comments).toEqual(modelComments(model, null));
    expect(comments.texts).toBe(entityOf(model, 'texts').name);
    expect(comments.texts).toContain('\r\n');
  });

  test('fills the defaults of the model on a row', async () => {
    const texts = entityOf(model, 'texts');
    await db().query('INSERT INTO "texts" ("id") VALUES (1)');
    const [row] = await rows<Record<string, unknown>>('SELECT * FROM "texts"');
    let checked = 0;
    for (const attribute of texts.attributes) {
      const value = row![attribute.physical!.name!];
      const given = attribute.default;
      if (given === undefined) continue;
      checked += 1;
      if (typeof given === 'object') expect(value).not.toBeNull();
      else if (typeof given === 'number') expect(Number(value)).toBe(given);
      else expect(value).toBe(given);
    }
    expect(checked).toBe(6);
  });

  test('makes primary key columns NOT NULL', async () => {
    const columns = await columnsOf('public');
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
    expect(await foreignKeysOf('public')).toEqual(
      tableModelForeignKeys('postgresql', linked),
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
        type: 'integer',
      },
    ]);
    await db().query(
      `INSERT INTO "${linked}"."EXT" VALUES (7);
       INSERT INTO "uses_ext" ("id", "ext_id") VALUES (1, 7)`,
    );
  });

  test('gives the generated key to the child as a plain bigint', async () => {
    const columns = await columnsOf('public');
    const child = columns.filter((one) => one.table === 'auto_child');
    expect(child.find((one) => one.column === 'parent_id')?.type).toBe(
      'bigint',
    );
    for (const column of child) {
      expect(column.default, column.column).toBeNull();
      expect(column.identity, column.column).toBe('NO');
    }
    const [owned] = await rows<{ parent: string | null; child: string | null }>(
      `SELECT pg_get_serial_sequence('"auto_parent"', 'id') AS parent,
         pg_get_serial_sequence('"auto_child"', 'parent_id') AS child`,
    );
    expect(owned!.parent).not.toBeNull();
    expect(owned!.child).toBeNull();
    const sequences = await rows<{ name: string }>(
      `SELECT c.relname::text AS name FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'S'`,
    );
    expect(sequences).toHaveLength(1);

    const [parent] = await rows<{ id: string }>(
      'INSERT INTO "auto_parent" DEFAULT VALUES RETURNING "id"',
    );
    await db().query(
      'INSERT INTO "auto_child" ("seq", "parent_id") VALUES (1, $1)',
      [parent!.id],
    );
    const [joined] = await rows<{ n: number }>(
      `SELECT count(*)::int AS n FROM "auto_child" c
       JOIN "auto_parent" p ON p."id" = c."parent_id"`,
    );
    expect(joined!.n).toBe(1);
  });
});
