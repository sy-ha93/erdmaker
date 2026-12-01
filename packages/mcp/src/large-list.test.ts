import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { serve, type Served } from '../testing/connect.js';
import {
  largeModel,
  LARGE_SETUP_MS,
  LARGE_TEST_MS,
  SYNTHETIC_TABLES,
  type Large,
} from '../testing/large.js';

type Json = Record<string, unknown>;

const byCodeUnits = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

describe('AC-12 큰 모델: list_entities', () => {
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
});
