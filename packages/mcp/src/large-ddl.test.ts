import { ddlDialects, exportDdl } from '@erdmaker/core';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { serve, type Served } from '../testing/connect.js';
import {
  largeModel,
  LARGE_SETUP_MS,
  LARGE_TEST_MS,
  type Large,
} from '../testing/large.js';

type Json = Record<string, unknown>;

describe('AC-12 큰 모델: generate_ddl', () => {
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
