import type mysql from 'mysql2/promise';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import { createEditor } from '../../command/editor.js';
import { ddlAlter } from '../../ddl-alter/alter.js';
import { importDdl } from '../../ddl-import/import.js';
import type { ReadonlyModel } from '../../model/types.js';
import {
  Ledger,
  type MysqlSession,
  openMysql,
  openPostgres,
  type PostgresSession,
} from '../ddl/connect.js';
import {
  mysqlCatalog,
  postgresCatalog,
  resetMysql,
  resetPostgres,
} from '../ddl-import/catalog.js';
import { alterText, ddlOf, versions } from './cases.js';
import { NAMED_CASES, namedVersions } from './named-cases.js';

/**
 * `docs/specs/ddl-alter.md` AC-1: a database of the earlier version after the
 * draft is the database of the later version, down to the names of keys.
 */

/** MySQL takes about two seconds for one. */
const seeds = (length: number) => Array.from({ length }, (_, n) => n + 1);

const ledger = new Ledger();
let pg: PostgresSession;
let my: MysqlSession;

beforeAll(async () => {
  [pg, my] = await Promise.all([openPostgres(ledger), openMysql(ledger)]);
});
// A draft that failed leaves its transaction open.
afterEach(() => pg.client.query('ROLLBACK'));
afterAll(() => ledger.clean());

const run = async (query: (text: string) => Promise<unknown>, text: string) => {
  try {
    await query(text);
  } catch (error) {
    throw new Error(`${String(error)}\n${text}`, { cause: error });
  }
};

async function postgresAll() {
  const { client } = pg;
  const { rows } = await client.query<{ line: string }>(
    `SELECT schemaname || '.' || tablename || ' ' || indexdef AS line FROM pg_indexes
       WHERE schemaname NOT IN ('pg_catalog', 'information_schema')
     UNION ALL SELECT conrelid::regclass || ' ' || conname || ' ' || pg_get_constraintdef(oid)
       FROM pg_constraint WHERE contype IN ('p', 'u', 'f')
     UNION ALL SELECT objoid::regclass || ' ' || objsubid::text || ' ' || description
       FROM pg_description WHERE objoid IN (SELECT oid FROM pg_class) AND objsubid = 0
         AND classoid = 'pg_class'::regclass AND objoid >= 16384
     UNION ALL SELECT d.objoid::regclass || ' ' || a.attname || ' ' || description
       FROM pg_description d JOIN pg_attribute a ON a.attrelid = d.objoid AND a.attnum = d.objsubid
       WHERE d.objsubid > 0 AND d.objoid >= 16384 AND d.classoid = 'pg_class'::regclass
     ORDER BY 1`,
  );
  const catalog = await postgresCatalog(client);
  return {
    ...catalog,
    // A sequence keeps the name its table had when it was made.
    columns: catalog.columns.map((line) =>
      line.replace(/nextval\([^)]*\)/, 'nextval'),
    ),
    more: rows.map((r) => r.line),
  };
}

async function mysqlAll() {
  const { client, database } = my;
  const [rows] = await client.query<mysql.RowDataPacket[]>(
    `SELECT concat_ws(' ', TABLE_NAME, INDEX_NAME, NON_UNIQUE,
         group_concat(COLUMN_NAME ORDER BY SEQ_IN_INDEX)) AS line
       FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ?
       GROUP BY TABLE_NAME, INDEX_NAME, NON_UNIQUE
     UNION ALL SELECT concat_ws(' ', TABLE_NAME, COLUMN_NAME, COLUMN_COMMENT)
       FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ?
     UNION ALL SELECT concat_ws(' ', TABLE_NAME, TABLE_COMMENT)
       FROM information_schema.TABLES WHERE TABLE_SCHEMA = ?
     UNION ALL SELECT concat_ws(' ', TABLE_NAME, CONSTRAINT_NAME)
       FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = ?
     ORDER BY 1`,
    [database, database, database, database],
  );
  return {
    ...(await mysqlCatalog(client, database)),
    more: rows.map((r) => String(r.line)),
  };
}

async function postgresBecomes(
  before: ReadonlyModel,
  after: ReadonlyModel,
  schemas = '',
) {
  const { client } = pg;
  const query = (text: string) => client.query(text);
  await resetPostgres(client);
  await client.query(schemas);
  await run(query, ddlOf(before, 'postgresql'));
  const text = alterText(before, after, 'postgresql');
  await run(query, text);
  const altered = await postgresAll();
  await resetPostgres(client);
  await client.query(schemas);
  await run(query, ddlOf(after, 'postgresql'));
  expect(altered, text).toEqual(await postgresAll());
}

async function mysqlBecomes(before: ReadonlyModel, after: ReadonlyModel) {
  const { client, database } = my;
  const query = (text: string) => client.query(text);
  await resetMysql(client, database);
  await run(query, ddlOf(before, 'mysql'));
  const text = alterText(before, after, 'mysql');
  await run(query, text);
  const altered = await mysqlAll();
  await resetMysql(client, database);
  await run(query, ddlOf(after, 'mysql'));
  expect(altered, text).toEqual(await mysqlAll());
}

/** Rows of the earlier version, and what a draft run as it is must keep of them. */
const ROWS = {
  before: `CREATE TABLE customer (id integer NOT NULL, grade varchar(10), memo varchar(20), CONSTRAINT customer_pk PRIMARY KEY (id));
    CREATE TABLE orders (id integer NOT NULL, customer_id integer NOT NULL, note varchar(50), CONSTRAINT orders_pk PRIMARY KEY (id));
    ALTER TABLE orders ADD CONSTRAINT orders_fk1 FOREIGN KEY (customer_id) REFERENCES customer (id);`,
  insert: `INSERT INTO customer VALUES (1, 'A', 'x'), (2, NULL, 'y');
    INSERT INTO orders VALUES (10, 1, 'first'), (11, 2, 'second');`,
};

/** `orders` and its column renamed, the key widened, one column added and one removed. */
function withRows(dialect: 'postgresql' | 'mysql') {
  const { model } = importDdl(ROWS.before, dialect, { subjectAreas: false });
  const editor = createEditor(model!);
  const result = editor.execute({
    type: 'batch',
    commands: [
      {
        type: 'entity.update',
        id: 'orders',
        set: { physical: { name: 'purchase' } },
      },
      {
        type: 'attribute.update',
        entity: 'orders',
        id: 'note',
        set: { physical: { name: 'remark' } },
      },
      {
        type: 'attribute.update',
        entity: 'customer',
        id: 'id',
        set: { type: { base: 'decimal', precision: 18, scale: 0 } },
        unset: ['physical.types'],
      },
      { type: 'attribute.delete', entity: 'customer', id: 'memo' },
      {
        type: 'attribute.create',
        entity: 'customer',
        name: 'point',
        dataType: { base: 'integer' },
        nullable: false,
        default: 7,
        physical: { name: 'point' },
      },
    ],
  });
  if (!result.ok) throw new Error(result.message);
  return ddlAlter(model!, result.model, dialect).text;
}
const KEPT = `SELECT p.remark, c.grade, c.memo, c.point FROM purchase p
  JOIN customer c ON c.id = p.customer_id ORDER BY p.id`;
const EXPECTED = [
  { remark: 'first', grade: 'A', memo: 'x', point: 7 },
  { remark: 'second', grade: null, memo: 'y', point: 7 },
];

describe('ALTER 초안: PostgreSQL', () => {
  test('the draft as it is keeps every row, a removed column too', async () => {
    const { client } = pg;
    await resetPostgres(client);
    await client.query(`${ROWS.before}${ROWS.insert}${withRows('postgresql')}`);
    expect((await client.query(KEPT)).rows).toEqual(EXPECTED);
  });

  test.each(
    NAMED_CASES.filter(({ dialects }) => dialects.includes('postgresql')),
  )('$name', async (one) => {
    const { before, after } = namedVersions(one, 'postgresql');
    const schemas = one.before.match(/CREATE SCHEMA [^;]*;/g) ?? [];
    await postgresBecomes(before, after, schemas.join('\n'));
  });

  test.each([
    ['varchar(20)', 'varchar(5)', 'too long'],
    ['text', 'char(5)', 'too long'],
    ['integer', 'varchar(5)', '1234567'],
    ['varchar(20)[]', 'varchar(5)[]', '{too long}'],
    ['text[]', 'varchar(5)', '{red,green}'],
    ['varchar(10)', 'char', 'YES'],
    ['varchar(10)', 'character(2)', 'YES'],
    ['bit varying(8)', 'bit varying(3)', '10101'],
  ])('%s to %s cuts no value', async (from, to, value) => {
    const { client } = pg;
    await resetPostgres(client);
    const of = (type: string) => `CREATE TABLE t (a ${type});`;
    const read = (type: string) =>
      importDdl(of(type), 'postgresql', { subjectAreas: false }).model!;
    const { text } = ddlAlter(read(from), read(to), 'postgresql');
    await client.query(`${of(from)} INSERT INTO t VALUES ('${value}');`);
    await expect(client.query(text)).rejects.toThrow(/too long/);
    await client.query('ROLLBACK');
    await client.query(`UPDATE t SET a = NULL;`);
    await client.query(text);
  });

  test('a longer bit(n) takes the values there', async () => {
    const { client } = pg;
    await resetPostgres(client);
    const of = (type: string) => `CREATE TABLE t (a ${type});`;
    const read = (type: string) =>
      importDdl(of(type), 'postgresql', { subjectAreas: false }).model!;
    const { text } = ddlAlter(read('bit(4)'), read('bit(8)'), 'postgresql');
    await client.query(`${of('bit(4)')} INSERT INTO t VALUES ('1010');`);
    await client.query(text);
    const { rows } = await client.query('SELECT a::text FROM t');
    expect(rows).toEqual([{ a: '10100000' }]);
  });

  test.each(NAMED_CASES.filter(({ then }) => then !== undefined))(
    '$name, with rows',
    async (one) => {
      const { client } = pg;
      const { before, after } = namedVersions(one, 'postgresql');
      await resetPostgres(client);
      const { text } = ddlAlter(before, after, 'postgresql');
      await run(
        (sql) => client.query(sql),
        [ddlOf(before, 'postgresql'), one.insert, text, one.then].join('\n'),
      );
    },
  );

  test.each(seeds(40))('seed %i, there and back', async (seed) => {
    const { before, after } = versions('postgresql', seed);
    await postgresBecomes(before, after);
    await postgresBecomes(after, before);
  });
});

describe('ALTER 초안: MySQL', () => {
  test('the draft as it is keeps every row, a removed column too', async () => {
    const { client, database } = my;
    await resetMysql(client, database);
    await client.query(`${ROWS.before}${ROWS.insert}${withRows('mysql')}`);
    const [rows] = await client.query(KEPT);
    expect(rows).toEqual(EXPECTED);
  });

  test.each(NAMED_CASES.filter(({ dialects }) => dialects.includes('mysql')))(
    '$name',
    async (one) => {
      const { before, after } = namedVersions(one, 'mysql');
      await mysqlBecomes(before, after);
    },
  );

  test.each(seeds(8))('seed %i, there and back', async (seed) => {
    const { before, after } = versions('mysql', seed);
    await mysqlBecomes(before, after);
    await mysqlBecomes(after, before);
  });
});
