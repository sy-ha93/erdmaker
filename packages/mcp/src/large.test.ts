import { checkNaming, ddlDialects, exportDdl } from '@erdmaker/core';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { serve, type Served } from '../testing/connect.js';
import {
  largeModel,
  LARGE_SETUP_MS,
  LARGE_TEST_MS,
  SYNTHETIC_TABLES,
  type Large,
} from '../testing/large.js';

// FR-14 "큰 모델", AC-12: the 363 tables of F07's synthetic schema, made
// once for the three tests (list_entities, check_naming, generate_ddl).

type Json = Record<string, unknown>;

const byCodeUnits = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

describe('AC-12 큰 모델', () => {
  let large: Large;
  let c: Served;

  beforeAll(async () => {
    large = await largeModel();
    c = await serve(large.fs);
  }, LARGE_SETUP_MS);

  afterAll(async () => {
    await c?.close();
  });

  test(
    'AC-12 the default pages are 100, 100, 100 and 63 entities, every one once, in id order',
    async () => {
      expect(large.loaded.model.entities).toHaveLength(SYNTHETIC_TABLES);
      const sizes: number[] = [];
      const cursors: (string | undefined)[] = [];
      const ids: string[] = [];
      let cursor: string | undefined;
      do {
        const result = await c.call(
          'list_entities',
          cursor === undefined ? {} : { cursor },
        );
        expect(result.isError).toBe(false);
        const value = result.structuredContent as Json & {
          entities: { id: string }[];
          nextCursor?: string;
        };
        expect(value.total).toBe(SYNTHETIC_TABLES);
        sizes.push(value.entities.length);
        ids.push(...value.entities.map((entity) => entity.id));
        cursor = value.nextCursor;
        cursors.push(cursor);
      } while (cursor !== undefined && sizes.length < 10);
      expect(sizes).toEqual([100, 100, 100, 63]);
      expect(cursors).toEqual(['100', '200', '300', undefined]);
      expect(ids).toEqual(
        large.loaded.model.entities
          .map((entity) => entity.data.id)
          .sort(byCodeUnits),
      );
      expect(new Set(ids).size).toBe(SYNTHETIC_TABLES);
    },
    LARGE_TEST_MS,
  );

  test(
    'AC-12 the pages of limit 500 joined are the violations of checkNaming',
    async () => {
      const report = checkNaming(large.loaded.model, large.loaded.positions);
      expect(report.violations.length).toBeGreaterThan(500);
      const violations: unknown[] = [];
      let pages = 0;
      let cursor: string | undefined;
      do {
        const result = await c.call('check_naming', {
          limit: 500,
          ...(cursor === undefined ? {} : { cursor }),
        });
        expect(result.isError).toBe(false);
        const value = result.structuredContent as Json & {
          violations: unknown[];
          nextCursor?: string;
        };
        expect(value.total).toBe(report.violations.length);
        expect(value).toMatchObject({
          checked: report.checked,
          compliant: report.compliant,
          unassessable: report.unassessable,
        });
        violations.push(...value.violations);
        cursor = value.nextCursor;
        pages += 1;
      } while (cursor !== undefined && pages < 100);
      expect(pages).toBe(Math.ceil(report.violations.length / 500));
      expect(violations).toEqual(JSON.parse(JSON.stringify(report.violations)));
    },
    LARGE_TEST_MS,
  );

  test(
    'AC-12 the pages of maxLines 2000 joined are the text of exportDdl',
    async () => {
      const exported = exportDdl(
        large.loaded.model,
        ddlDialects.postgresql,
        large.loaded.positions,
      );
      expect(exported.text).not.toBe('');
      const lines = exported.text.split('\n').length - 1;
      expect(lines).toBeGreaterThan(2000);
      const texts: string[] = [];
      let pages = 0;
      let startLine: number | undefined;
      do {
        const result = await c.call('generate_ddl', {
          dialect: 'postgresql',
          maxLines: 2000,
          ...(startLine === undefined ? {} : { startLine }),
        });
        expect(result.isError).toBe(false);
        const value = result.structuredContent as Json & {
          nextLine?: number;
        };
        expect(value.totalLines).toBe(lines);
        expect(result.texts).toHaveLength(2);
        texts.push(result.texts[1]!);
        startLine = value.nextLine;
        pages += 1;
      } while (startLine !== undefined && pages < 100);
      expect(pages).toBe(Math.ceil(lines / 2000));
      expect(texts.join('')).toBe(exported.text);
    },
    LARGE_TEST_MS,
  );
});
