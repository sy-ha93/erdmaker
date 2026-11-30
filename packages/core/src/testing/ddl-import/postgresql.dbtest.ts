import { readFileSync } from 'node:fs';
import type pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import { ddlDialects } from '../../ddl/dialects/index.js';
import { exportDdl } from '../../ddl/export.js';
import type { DdlExport } from '../../ddl/types.js';
import { importDdl } from '../../ddl-import/import.js';
import type { DdlImport, DdlImportOptions } from '../../ddl-import/types.js';
import { Ledger, openPostgres, type PostgresSession } from '../ddl/connect.js';
import {
  exportedCounts,
  importedCounts,
  postgresCatalog,
  postgresCounts,
  postgresNotNull,
  postgresTables,
  resetPostgres,
} from './catalog.js';
import { DB_SAMPLES } from './samples.js';
import {
  SYNTHETIC_SEED,
  SYNTHETIC_TABLES,
  syntheticDdl,
  syntheticSchema,
} from './synthetic.js';

/**
 * AC-12 (FR-14) on PostgreSQL 17: what an imported model exports loads
 * into a real database, and the catalog holds what both counts say.
 */

const ledger = new Ledger();
let session: PostgresSession | undefined;

beforeAll(async () => {
  session = await openPostgres(ledger);
});
afterAll(() => ledger.clean());
// Every step starts from an empty database.
afterEach(async () => {
  if (session !== undefined) await resetPostgres(session.client);
});

const db = (): pg.Client => session!.client;

/** `importDdl` after checking it has no error and gave a model. */
function imported(text: string, options?: DdlImportOptions): DdlImport {
  const result = importDdl(text, 'postgresql', options);
  expect(result.issues.filter((issue) => issue.severity === 'error')).toEqual(
    [],
  );
  expect(result.model).toBeDefined();
  return result;
}

/** `exportDdl` of the imported model after checking it has no error. */
function exported(result: DdlImport): DdlExport {
  const out = exportDdl(result.model!, ddlDialects.postgresql);
  expect(out.issues.filter((issue) => issue.severity === 'error')).toEqual([]);
  expect(out.text).not.toBe('');
  return out;
}

/**
 * The lines starting with a backslash are psql's own commands (`pg_dump`
 * 17.11 writes `\restrict` and `\unrestrict`); psql runs the rest.
 */
const withoutPsqlCommands = (text: string): string =>
  text
    .split('\n')
    .filter((line) => !line.startsWith('\\'))
    .join('\n');

const read = (path: string): string =>
  readFileSync(new URL(path, import.meta.url), 'utf8');

const synthetic = (): string =>
  syntheticDdl(
    syntheticSchema(SYNTHETIC_SEED, SYNTHETIC_TABLES, 1),
    'postgresql',
  );

describe('실제 DB 가져오기: PostgreSQL', () => {
  test('1: the export of the imported synthetic schema loads at once and the catalog counts match both counts', async () => {
    const result = imported(synthetic());
    const out = exported(result);
    await db().query(out.text);
    const catalog = await postgresCounts(db());
    expect(catalog.tables).toBe(SYNTHETIC_TABLES);
    expect(catalog).toEqual(importedCounts(result));
    expect(catalog).toEqual(exportedCounts(out));
  });

  test('2: the export of the hand-written text loads and serial and identity columns are NOT NULL', async () => {
    const result = imported(DB_SAMPLES.postgresql);
    const out = exported(result);
    // The key options do not reach the exported text.
    expect(out.text).not.toContain('DEFERRABLE');
    expect(out.text).not.toContain('NULLS NOT DISTINCT');
    await db().query(out.text);
    for (const column of ['n', 'ident', 'g']) {
      expect(
        await postgresNotNull(db(), 'public', 'parent', column),
        column,
      ).toBe(true);
    }
    // The control: a column the text leaves nullable reads as nullable.
    expect(await postgresNotNull(db(), 'public', 'parent', 'code')).toBe(false);
    // The text's keys: parent_pkey and child's column PRIMARY KEY, and
    // parent.code's column UNIQUE.
    expect(await postgresCounts(db())).toMatchObject({
      primaryKeys: 2,
      uniqueKeys: 1,
    });
    expect(await postgresCounts(db())).toEqual(importedCounts(result));
    expect(await postgresCounts(db())).toEqual(exportedCounts(out));
  });

  test('3: the export of the pg_dump fixture loads into the existing schema public', async () => {
    const text = read('../../ddl-import/fixtures/shop.pg_dump.sql');
    const result = imported(text, { modelId: 'shop' });
    const out = exported(result);
    await db().query(out.text);
    const catalog = await postgresCounts(db());
    expect(catalog).toMatchObject({ tables: 10, columns: 35, foreignKeys: 12 });
    expect(await postgresTables(db(), 'public')).toBe(10);
    expect(catalog).toEqual(importedCounts(result));
    expect(catalog).toEqual(exportedCounts(out));
  });

  test('4: the original synthetic text (one schema, with its sequences) loads as it is', async () => {
    const text = synthetic();
    expect(text).toContain('CREATE SEQUENCE ');
    await db().query(text);
    const catalog = await postgresCounts(db());
    expect(await postgresTables(db(), 'public')).toBe(SYNTHETIC_TABLES);
    expect(catalog).toEqual(importedCounts(imported(text)));
  });

  test.each([
    ['the golden DDL', '../../ddl/golden/shop.postgresql.sql'],
    ['the pg_dump fixture', '../../ddl-import/fixtures/shop.pg_dump.sql'],
  ])(
    '5: %s and its import→export leave the same columns and keys in the catalog',
    async (_name, path) => {
      const text = read(path);
      await db().query(withoutPsqlCommands(text));
      // A pg_dump text empties search_path; both loads are read under the
      // default one.
      await db().query('RESET ALL');
      const original = await postgresCatalog(db());
      await resetPostgres(db());
      await db().query(exported(imported(text, { modelId: 'shop' })).text);
      const again = await postgresCatalog(db());
      expect(original.columns).toHaveLength(35);
      expect(original.constraints.length).toBeGreaterThan(12);
      expect(again).toEqual(original);
    },
  );
});
