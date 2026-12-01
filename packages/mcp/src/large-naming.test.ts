import { checkNaming } from '@erdmaker/core';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { serve, type Served } from '../testing/connect.js';
import {
  largeModel,
  LARGE_SETUP_MS,
  LARGE_TEST_MS,
  type Large,
} from '../testing/large.js';

type Json = Record<string, unknown>;

describe('AC-12 큰 모델: check_naming', () => {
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
});
