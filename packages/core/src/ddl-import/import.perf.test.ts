import { describe, expect, test } from 'vitest';
import {
  SYNTHETIC_SEED,
  SYNTHETIC_TABLES,
  syntheticDdl,
  syntheticSchema,
} from '../testing/ddl-import/synthetic.js';
import { importDdl } from './import.js';
import type { DdlImport, DdlImportDialect } from './types.js';

/**
 * AC-14 (FR-15): `importDdl` of the synthetic schema of 363 tables takes
 * under 1,000 ms for each dialect, and 1,000 tables take at most three
 * times as long as 500 (best of five runs after one warm-up each). Only
 * `importDdl` is timed; the answer is checked outside. The gates of 2,000
 * tables and 16 MiB are in `import-large.perf.test.ts`.
 */

const RUNS = 5;
const LIMIT_MS = 1000;
const MAX_RATIO = 3;
const both: DdlImportDialect[] = ['postgresql', 'mysql'];

const textOf = (dialect: DdlImportDialect, tables: number): string =>
  syntheticDdl(syntheticSchema(SYNTHETIC_SEED, tables), dialect);

/** One timed run; the result is checked after the clock stops. */
function timed(
  text: string,
  dialect: DdlImportDialect,
  tables: number,
): number {
  const start = performance.now();
  const result: DdlImport = importDdl(text, dialect);
  const elapsed = performance.now() - start;
  expect(result.issues).toEqual([]);
  expect(result.counts.entities).toBe(tables);
  return elapsed;
}

const shown = (times: number[]): string =>
  times.map((t) => t.toFixed(1)).join(', ');

describe('DDL 가져오기 일의 양: 시간', () => {
  test.for(both)(
    '%s: importDdl of the synthetic schema of 363 tables takes under 1,000 ms',
    { timeout: 60_000 },
    async (dialect, { annotate }) => {
      const text = textOf(dialect, SYNTHETIC_TABLES);
      timed(text, dialect, SYNTHETIC_TABLES);
      const times: number[] = [];
      for (let run = 0; run < RUNS; run += 1) {
        times.push(timed(text, dialect, SYNTHETIC_TABLES));
      }
      const best = Math.min(...times);
      await annotate(`times: ${shown(times)} ms`);
      expect(best, `best of ${RUNS} runs: ${shown(times)} ms`).toBeLessThan(
        LIMIT_MS,
      );
    },
  );

  test.for(both)(
    '%s: 1,000 tables take at most three times as long as 500',
    { timeout: 120_000 },
    async (dialect, { annotate }) => {
      const sizes = [500, 1000] as const;
      const texts = sizes.map((n) => textOf(dialect, n));
      for (let which = 0; which < 2; which += 1) {
        timed(texts[which]!, dialect, sizes[which]);
      }
      // The sizes take turns, so that a slow moment falls on both alike.
      const times: [number[], number[]] = [[], []];
      for (let run = 0; run < RUNS; run += 1) {
        const order = run % 2 === 0 ? [0, 1] : [1, 0];
        for (const which of order) {
          times[which]!.push(timed(texts[which]!, dialect, sizes[which]!));
        }
      }
      const small = Math.min(...times[0]);
      const large = Math.min(...times[1]);
      const ratio = large / small;
      await annotate(
        `ratio ${ratio.toFixed(2)}; 500: ${shown(times[0])} ms; 1,000: ${shown(times[1])} ms`,
      );
      expect(
        ratio,
        `best of ${RUNS} runs: 500 tables ${shown(times[0])} ms, 1,000 tables ${shown(times[1])} ms`,
      ).toBeLessThanOrEqual(MAX_RATIO);
    },
  );
});
