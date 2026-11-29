import { describe, expect, test } from 'vitest';
import { bigDdlModel } from '../testing/ddl/big-model.js';
import { ddlDialects } from './dialects/index.js';
import { exportDdl } from './export.js';
import type { DdlExport } from './types.js';

/**
 * AC-13 (F06 FR-14): `exportDdl` of 1,000 entities of 15 attributes (one
 * `inversion` key each) and 999 relationships takes under 1,000 ms for
 * each dialect, best of five runs after one warm-up (the first
 * `validateModel` compiles the schemas). Only `exportDdl` is timed; the
 * answer is checked outside.
 */

const LIMIT_MS = 1000;
const RUNS = 5;
const model = bigDdlModel(1000);

function check(result: DdlExport): void {
  expect(result.issues).toEqual([]);
  expect(result.counts).toEqual({
    tables: 1000,
    columns: 15000,
    primaryKeys: 1000,
    uniqueKeys: 0,
    indexes: 1000,
    foreignKeys: 999,
  });
}

describe('DDL 일의 양: 시간', () => {
  test.for(['postgresql', 'mysql'] as const)(
    '%s: exportDdl of 1,000 entities of 15 attributes and 999 relationships takes under 1,000 ms',
    { timeout: 60_000 },
    async (dialect, { annotate }) => {
      const run = (): number => {
        const start = performance.now();
        const result = exportDdl(model, ddlDialects[dialect]);
        const elapsed = performance.now() - start;
        check(result);
        return elapsed;
      };
      run();
      const times: number[] = [];
      for (let index = 0; index < RUNS; index += 1) times.push(run());
      const best = Math.min(...times);
      const shown = times.map((t) => t.toFixed(1)).join(', ');
      await annotate(`times: ${shown} ms`);
      expect(best, `best of ${RUNS} runs: ${shown} ms`).toBeLessThan(LIMIT_MS);
    },
  );
});
