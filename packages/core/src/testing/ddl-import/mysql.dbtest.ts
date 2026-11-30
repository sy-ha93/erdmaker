import { readFileSync } from 'node:fs';
import type mysql from 'mysql2/promise';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import { ddlDialects } from '../../ddl/dialects/index.js';
import { exportDdl } from '../../ddl/export.js';
import type { DdlExport } from '../../ddl/types.js';
import { importDdl } from '../../ddl-import/import.js';
import type { DdlImport, DdlImportOptions } from '../../ddl-import/types.js';
import { Ledger, type MysqlSession, openMysql } from '../ddl/connect.js';
import {
  exportedCounts,
  importedCounts,
  mysqlCatalog,
  mysqlCounts,
  mysqlDeleteRules,
  mysqlNotNull,
  resetMysql,
} from './catalog.js';
import { DB_SAMPLES } from './samples.js';
import {
  SYNTHETIC_SEED,
  SYNTHETIC_TABLES,
  syntheticDdl,
  syntheticSchema,
} from './synthetic.js';

/**
 * AC-12 (FR-14) on MySQL 8.4: what an imported model exports loads into a
 * real database, and the catalog holds what both counts say. The
 * `_linked` database `openMysql` makes stays empty; only its counts are read.
 */

const ledger = new Ledger();
let session: MysqlSession | undefined;

beforeAll(async () => {
  session = await openMysql(ledger);
  // This connection's statements skip the binary log: the 363-table loads
  // are about 15 % faster. Session only; the server stays as it is. A user
  // without the privilege (ER_SPECIFIC_ACCESS_DENIED_ERROR, 1227) runs the
  // tests with the log, only slower.
  try {
    await session.client.query('SET SESSION sql_log_bin = 0');
  } catch (error) {
    if ((error as { errno?: unknown }).errno !== 1227) throw error;
  }
});
afterAll(() => ledger.clean());
// Every step starts from an empty database.
afterEach(async () => {
  if (session !== undefined) await resetMysql(session.client, session.database);
});

/**
 * The two tests that load 363 tables. InnoDB syncs each DDL statement to
 * disk; on a durable server one load took up to 65 s (stage 11), more
 * than the 60 s of `vitest.db.config.ts`, which stays as it is.
 */
const LARGE_LOAD_MS = 240_000;

const db = (): mysql.Connection => session!.client;
const database = (): string => session!.database;

/** `importDdl` after checking it has no error and gave a model. */
function imported(text: string, options?: DdlImportOptions): DdlImport {
  const result = importDdl(text, 'mysql', options);
  expect(result.issues.filter((issue) => issue.severity === 'error')).toEqual(
    [],
  );
  expect(result.model).toBeDefined();
  return result;
}

/** `exportDdl` of the imported model after checking it has no error. */
function exported(result: DdlImport): DdlExport {
  const out = exportDdl(result.model!, ddlDialects.mysql);
  expect(out.issues.filter((issue) => issue.severity === 'error')).toEqual([]);
  expect(out.text).not.toBe('');
  return out;
}

const read = (path: string): string =>
  readFileSync(new URL(path, import.meta.url), 'utf8');

const synthetic = (): string =>
  syntheticDdl(syntheticSchema(SYNTHETIC_SEED, SYNTHETIC_TABLES, 1), 'mysql');

/** The `CREATE TABLE` statement of `table` in an exported text. */
function createTable(text: string, table: string): string {
  const start = text.indexOf(`CREATE TABLE \`${table}\` (`);
  expect(start).toBeGreaterThanOrEqual(0);
  return text.slice(start, text.indexOf(';', start) + 1);
}

describe('실제 DB 가져오기: MySQL', () => {
  test(
    '1: the export of the imported synthetic schema loads at once and the catalog counts match both counts',
    async () => {
      const result = imported(synthetic());
      const out = exported(result);
      await db().query(out.text);
      const catalog = await mysqlCounts(db(), database());
      expect(catalog.tables).toBe(SYNTHETIC_TABLES);
      expect(catalog).toEqual(importedCounts(result));
      expect(catalog).toEqual(exportedCounts(out));
    },
    LARGE_LOAD_MS,
  );

  test('2: the export of the hand-written text loads, with the defaults in parentheses', async () => {
    const result = imported(DB_SAMPLES.mysql);
    const out = exported(result);
    // A server error here (1101 for a bare default) fails the test.
    await db().query(out.text);
    const ap = result.model!.entities.find((one) => one.data.id === 'ap')!;
    const defaults = Object.fromEntries(
      ap.data.attributes.map((one) => [one.id, one.default]),
    );
    expect(defaults).toMatchObject({
      note: { expression: "'x'" },
      data: { expression: "'x'" },
      doc: '{}',
    });
    const table = createTable(out.text, 'ap');
    expect(table).toContain("`note` text DEFAULT ('x')");
    expect(table).toContain("`data` blob DEFAULT ('x')");
    expect(table).toContain("`doc` json DEFAULT ('{}')");
    expect(await mysqlCounts(db(), database())).toEqual(importedCounts(result));
    expect(await mysqlCounts(db(), database())).toEqual(exportedCounts(out));
  });

  test('2: SERIAL taken twice gives one unique key, and SERIAL and AUTO_INCREMENT columns are NOT NULL', async () => {
    const result = imported(DB_SAMPLES.mysql);
    const out = exported(result);
    const ms = createTable(out.text, 'ms');
    expect(ms.match(/UNIQUE \(`id`\)/g)).toHaveLength(1);
    await db().query(out.text);
    const [uniques] = await db().query<mysql.RowDataPacket[]>(
      `SELECT count(*) AS n FROM information_schema.TABLE_CONSTRAINTS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'ms' AND CONSTRAINT_TYPE = 'UNIQUE'`,
      [database()],
    );
    expect(Number(uniques[0]!.n)).toBe(1);
    for (const [table, column] of [
      ['sp', 'id'],
      ['ms', 'id'],
      ['ac', 'seq'],
    ] as const) {
      expect(
        await mysqlNotNull(db(), database(), table, column),
        `${table}.${column}`,
      ).toBe(true);
    }
    // The control: a column the text leaves nullable reads as nullable.
    expect(await mysqlNotNull(db(), database(), 'sc', 'sp_id')).toBe(false);
  });

  test('2: MATCH SIMPLE ON DELETE CASCADE keeps its DELETE_RULE, and the other foreign keys load', async () => {
    const result = imported(DB_SAMPLES.mysql);
    await db().query(exported(result).text);
    expect(
      Object.values(await mysqlDeleteRules(db(), database(), 'ac')),
    ).toEqual(['CASCADE']);
    expect(
      Object.values(await mysqlDeleteRules(db(), database(), 'sc')),
    ).toHaveLength(1);
  });

  test('3: the export of the mysqldump fixture loads', async () => {
    const text = read('../../ddl-import/fixtures/shop.mysqldump.sql');
    const result = imported(text, { modelId: 'shop' });
    const out = exported(result);
    await db().query(out.text);
    const catalog = await mysqlCounts(db(), database());
    expect(catalog).toMatchObject({ tables: 10, columns: 35, foreignKeys: 12 });
    expect(catalog).toEqual(importedCounts(result));
    expect(catalog).toEqual(exportedCounts(out));
    // The counts are of one database: the empty `_linked` one has none.
    expect(await mysqlCounts(db(), session!.linked)).toEqual({
      tables: 0,
      columns: 0,
      primaryKeys: 0,
      uniqueKeys: 0,
      foreignKeys: 0,
    });
  });

  test(
    '4: the original synthetic text (one schema) loads as it is',
    async () => {
      const text = synthetic();
      await db().query(text);
      const catalog = await mysqlCounts(db(), database());
      expect(catalog.tables).toBe(SYNTHETIC_TABLES);
      expect(catalog).toEqual(importedCounts(imported(text)));
    },
    LARGE_LOAD_MS,
  );

  test.each([
    ['the golden DDL', '../../ddl/golden/shop.mysql.sql'],
    ['the mysqldump fixture', '../../ddl-import/fixtures/shop.mysqldump.sql'],
  ])(
    '5: %s and its import→export leave the same columns and keys in the catalog',
    async (_name, path) => {
      const text = read(path);
      await db().query(text);
      const original = await mysqlCatalog(db(), database());
      await resetMysql(db(), database());
      await db().query(exported(imported(text, { modelId: 'shop' })).text);
      const again = await mysqlCatalog(db(), database());
      expect(original.columns).toHaveLength(35);
      expect(original.constraints.length).toBeGreaterThan(12);
      expect(again).toEqual(original);
    },
  );
});
