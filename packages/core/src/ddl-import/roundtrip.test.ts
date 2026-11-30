import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { ddlDialects } from '../ddl/dialects/index.js';
import { exportDdl } from '../ddl/export.js';
import type { DdlExport } from '../ddl/types.js';
import { serializeModel } from '../model/serialize.js';
import type { Model } from '../model/types.js';
import { DDL_SAMPLES } from '../testing/ddl-import/samples.js';
import {
  SYNTHETIC_SEED,
  SYNTHETIC_TABLES,
  syntheticDdl,
  syntheticSchema,
} from '../testing/ddl-import/synthetic.js';
import { validateModel } from '../validate/index.js';
import { importDdl } from './import.js';
import type { DdlImport, DdlImportDialect, DdlImportOptions } from './types.js';

/**
 * AC-02 (FR-11): import → export → import gives the same files and the
 * same second export, on the golden DDL, the synthetic schemas, the dump
 * fixtures and hand-written texts. And the models the export refuses
 * (decision 33, spec chapter 8), which have no text to go round.
 */

const both: DdlImportDialect[] = ['postgresql', 'mysql'];
const SHOP = { modelId: 'shop' };

const golden = (dialect: DdlImportDialect): string =>
  readFileSync(
    new URL(`../ddl/golden/shop.${dialect}.sql`, import.meta.url),
    'utf8',
  );

const DUMPS = {
  postgresql: 'shop.pg_dump.sql',
  mysql: 'shop.mysqldump.sql',
} as const;

const dump = (dialect: DdlImportDialect): string =>
  readFileSync(
    new URL(`./fixtures/${DUMPS[dialect]}`, import.meta.url),
    'utf8',
  );

const errorsOf = <T extends { severity: string }>(issues: readonly T[]) =>
  issues.filter((issue) => issue.severity === 'error');

interface RoundTrip {
  r1: DdlImport;
  e1: DdlExport;
  r2: DdlImport;
  e2: DdlExport;
}

/**
 * FR-11 step by step, each condition and conclusion on its own, so a
 * condition cannot turn false and skip the round trip quietly.
 */
function roundTrip(
  text: string,
  dialect: DdlImportDialect,
  options?: DdlImportOptions,
): RoundTrip {
  const r1 = importDdl(text, dialect, options);
  // (1) The first import has no error.
  expect(errorsOf(r1.issues)).toEqual([]);
  expect(r1.model).toBeDefined();
  // (2) The first export has no error and a text.
  const e1 = exportDdl(r1.model!, ddlDialects[dialect]);
  expect(errorsOf(e1.issues)).toEqual([]);
  expect(e1.text).not.toBe('');
  // (3) The second import has no error.
  const r2 = importDdl(e1.text, dialect, options);
  expect(errorsOf(r2.issues)).toEqual([]);
  expect(r2.model).toBeDefined();
  // (4) The same paths and texts.
  expect(serializeModel(r2.model!)).toEqual(serializeModel(r1.model!));
  // (5) The second export has no error and the same text.
  const e2 = exportDdl(r2.model!, ddlDialects[dialect]);
  expect(errorsOf(e2.issues)).toEqual([]);
  expect(e2.text).toBe(e1.text);
  return { r1, e1, r2, e2 };
}

const filesOf = (model: Model): Record<string, string> =>
  Object.fromEntries(serializeModel(model).map((f) => [f.file, f.text]));

describe('왕복', () => {
  describe('기준 DDL', () => {
    test.each(both)(
      '%s: the round trip holds and the export is the golden file byte for byte',
      (dialect) => {
        const { e1 } = roundTrip(golden(dialect), dialect, SHOP);
        expect(e1.text).toBe(golden(dialect));
      },
    );

    test.each(both)(
      '%s: without options only the second line differs, -- model: imported',
      (dialect) => {
        const { e1 } = roundTrip(golden(dialect), dialect);
        const want = golden(dialect).split('\n');
        const got = e1.text.split('\n');
        expect(got[1]).toBe('-- model: imported');
        expect(want[1]).toBe('-- model: shop');
        expect([got[0], ...got.slice(2)]).toEqual([want[0], ...want.slice(2)]);
      },
    );
  });

  describe('대체 스키마', () => {
    test.each([
      ['postgresql', 1],
      ['postgresql', 2],
      ['mysql', 1],
      ['mysql', 2],
    ] as const)('%s with %i schema(s): the round trip holds', (dialect, n) => {
      const text = syntheticDdl(
        syntheticSchema(SYNTHETIC_SEED, SYNTHETIC_TABLES, n),
        dialect,
      );
      const { r1 } = roundTrip(text, dialect);
      expect(r1.counts.entities).toBe(SYNTHETIC_TABLES);
    });
  });

  describe('덤프 표본', () => {
    test('mysql: the mysqldump fixture reads 68 statements and gives the files of the golden DDL', () => {
      const { r1 } = roundTrip(dump('mysql'), 'mysql', SHOP);
      expect(r1.issues).toEqual([]);
      expect(r1.counts.statements).toEqual({
        imported: 20,
        ignored: 48,
        unsupported: 0,
        unparsed: 0,
      });
      const want = importDdl(golden('mysql'), 'mysql', SHOP).model!;
      expect(serializeModel(r1.model!)).toEqual(serializeModel(want));
    });

    test('postgresql: the pg_dump fixture reads 106 statements and differs from the golden DDL only by the schema public', () => {
      const { r1 } = roundTrip(dump('postgresql'), 'postgresql', SHOP);
      expect(r1.issues).toEqual([]);
      expect(r1.counts.statements).toEqual({
        imported: 81,
        ignored: 25,
        unsupported: 0,
        unparsed: 0,
      });
      const model = r1.model!;
      const want = importDdl(golden('postgresql'), 'postgresql', SHOP).model!;
      // Appendix C: physical.schema public on every entity, schemas in
      // model.yaml, and nothing else.
      expect(model.manifest!.data.schemas).toEqual([{ name: 'public' }]);
      expect(model.manifest!.data.areaGroups).toBeUndefined();
      const manifest = { ...model.manifest!.data };
      delete manifest.schemas;
      expect(manifest).toEqual(want.manifest!.data);
      expect(model.entities).toHaveLength(10);
      for (const entity of model.entities) {
        expect(entity.data.physical?.schema).toBe('public');
        const physical = { ...entity.data.physical! };
        delete physical.schema;
        const other = want.entities.find((e) => e.file === entity.file);
        expect({ ...entity.data, physical }).toEqual(other!.data);
      }
      const got = filesOf(model);
      const was = filesOf(want);
      expect(Object.keys(got)).toEqual(Object.keys(was));
      const differing = Object.keys(got).filter(
        (file) => got[file] !== was[file],
      );
      expect(differing).toEqual(
        [...model.entities.map((e) => e.file), 'model.yaml'].sort(),
      );
    });
  });

  describe('손으로 쓴 글', () => {
    test.each(DDL_SAMPLES.map((sample) => [sample.name, sample] as const))(
      '%s: the round trip holds',
      (_name, sample) => {
        roundTrip(sample.text, sample.dialect);
      },
    );
  });

  describe('결정성', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    test.each(both)(
      '%s: two calls give the same issues, counts and files, and share no object',
      (dialect) => {
        const text = DDL_SAMPLES.find((s) => s.dialect === dialect)!.text;
        const a = importDdl(text, dialect);
        const b = importDdl(text, dialect);
        expect(b.issues).toEqual(a.issues);
        expect(b.counts).toEqual(a.counts);
        expect(serializeModel(b.model!)).toEqual(serializeModel(a.model!));
        expect(b.issues).not.toBe(a.issues);
        expect(b.counts).not.toBe(a.counts);
        expect(b.model).not.toBe(a.model);
        const issues = structuredClone(a.issues);
        const files = serializeModel(a.model!);
        a.issues.push({ code: 'no-tables', severity: 'error', message: 'x' });
        a.issues[0]!.message = 'changed';
        a.counts.statements.imported = -1;
        a.model!.entities.length = 0;
        const c = importDdl(text, dialect);
        expect(c.issues).toEqual(issues);
        expect(c.counts).toEqual(b.counts);
        expect(serializeModel(c.model!)).toEqual(files);
      },
    );

    test.each(both)(
      '%s: the import reads neither the clock nor Math.random',
      (dialect) => {
        const before = importDdl(golden(dialect), dialect, SHOP);
        vi.spyOn(Date, 'now').mockImplementation(() => {
          throw new Error('Date.now');
        });
        vi.spyOn(Math, 'random').mockImplementation(() => {
          throw new Error('Math.random');
        });
        const after = importDdl(golden(dialect), dialect, SHOP);
        expect(after.issues).toEqual(before.issues);
        expect(serializeModel(after.model!)).toEqual(
          serializeModel(before.model!),
        );
      },
    );

    test.each(both)(
      '%s: the golden DDL with its tables in reverse order gives the same model',
      (dialect) => {
        const blocks = golden(dialect).split('\n\n');
        const tables = blocks.filter((b) => /^CREATE TABLE /.test(b));
        const others = blocks.filter((b) => !/^CREATE TABLE /.test(b));
        expect(tables).toHaveLength(10);
        const shuffled = [others[0], ...tables.reverse(), ...others.slice(1)];
        expect(shuffled.join('\n\n')).not.toBe(golden(dialect));
        const got = importDdl(shuffled.join('\n\n'), dialect, SHOP);
        expect(got.issues).toEqual([]);
        expect(serializeModel(got.model!)).toEqual(
          serializeModel(importDdl(golden(dialect), dialect, SHOP).model!),
        );
      },
    );
  });

  describe('내보내기가 거부하는 모델', () => {
    /**
     * Decision 33 and spec chapter 8: the import has no error and the model
     * passes validateModel, but exportDdl refuses it with `code`.
     */
    const refused = (text: string, dialect: DdlImportDialect, code: string) => {
      const result = importDdl(text, dialect);
      expect(errorsOf(result.issues)).toEqual([]);
      expect(result.model).toBeDefined();
      expect(errorsOf(validateModel(result.model!))).toEqual([]);
      const exported = exportDdl(result.model!, ddlDialects[dialect]);
      expect(errorsOf(exported.issues).map((issue) => issue.code)).toEqual([
        code,
      ]);
      expect(exported.text).toBe('');
    };

    test('postgresql: the made name of an unnamed foreign key over 63 bytes is identifier-too-long', () => {
      const p = 'p'.repeat(40);
      const c = 'c'.repeat(40);
      refused(
        `CREATE TABLE ${p} (id int PRIMARY KEY); CREATE TABLE ${c} (id int PRIMARY KEY, pid int REFERENCES ${p} (id));`,
        'postgresql',
        'identifier-too-long',
      );
    });

    test('mysql: ON DELETE SET DEFAULT is unsupported-action', () => {
      refused(
        'CREATE TABLE p (id int PRIMARY KEY); CREATE TABLE c (id int PRIMARY KEY, pid int DEFAULT 1, FOREIGN KEY (pid) REFERENCES p (id) ON DELETE SET DEFAULT);',
        'mysql',
        'unsupported-action',
      );
    });

    test('mysql: two indexes of one name in a table are duplicate-name', () => {
      refused(
        'CREATE TABLE t (a int, b int, KEY i (a), KEY i (b));',
        'mysql',
        'duplicate-name',
      );
    });

    test('postgresql: two indexes of one name in a schema, on two tables, are duplicate-name', () => {
      refused(
        'CREATE TABLE t (a int); CREATE TABLE u (b int); CREATE INDEX i ON t (a); CREATE INDEX i ON u (b);',
        'postgresql',
        'duplicate-name',
      );
    });

    test('mysql: an index named as a foreign key on other columns is duplicate-name', () => {
      refused(
        'CREATE TABLE p (id int PRIMARY KEY); CREATE TABLE c (id int PRIMARY KEY, x int, y int, KEY f (x), CONSTRAINT f FOREIGN KEY (y) REFERENCES p (id));',
        'mysql',
        'duplicate-name',
      );
    });

    test.each(both)(
      '%s: ON DELETE SET NULL on a NOT NULL column is set-null-not-null',
      (dialect) => {
        refused(
          'CREATE TABLE p (id int PRIMARY KEY); CREATE TABLE c (id int PRIMARY KEY, pid int NOT NULL, FOREIGN KEY (pid) REFERENCES p (id) ON DELETE SET NULL);',
          dialect,
          'set-null-not-null',
        );
      },
    );
  });
});
