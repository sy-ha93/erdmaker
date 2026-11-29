import { describe, expect, test } from 'vitest';
import type { Model, ReadonlyModel } from '../../model/types.js';
import { namingModel, sameNameModel } from '../../testing/dictionary-models.js';
import { checkNaming } from './naming.js';
import type { NamingReport } from './types.js';

/**
 * AC-12 (F05 FR-11): `checkNaming` with an index built anew takes under
 * 1,000 ms, best of five runs after one warm-up. Each run gets new
 * dictionary item objects (same data), so the index is not kept from the
 * run before; only `checkNaming` is timed, the results are checked outside.
 */

const LIMIT_MS = 1000;
const RUNS = 5;

/** `model` with new dictionary item objects of the same data. */
const fresh = (model: Model): ReadonlyModel => ({
  ...model,
  dictionaries: model.dictionaries.map((item) => ({ ...item })),
});

async function timed(
  model: Model,
  check: (report: NamingReport) => void,
  annotate: (message: string) => Promise<unknown>,
): Promise<void> {
  const run = (): number => {
    const input = fresh(model);
    const start = performance.now();
    const report = checkNaming(input);
    const elapsed = performance.now() - start;
    check(report);
    return elapsed;
  };
  run();
  const times: number[] = [];
  for (let index = 0; index < RUNS; index += 1) times.push(run());
  const best = Math.min(...times);
  const shown = times.map((t) => t.toFixed(1)).join(', ');
  await annotate(`times: ${shown} ms`);
  expect(best, `best of ${RUNS} runs: ${shown} ms`).toBeLessThan(LIMIT_MS);
}

describe('사전 일의 양: 시간', () => {
  test(
    'checkNaming of 1,000 entities of 15 attributes with 10,000 words and 30,000 terms takes under 1,000 ms',
    { timeout: 60_000 },
    async ({ annotate }) => {
      const model = namingModel(1000, 15, 10_000, 30_000);
      await timed(
        model,
        (report) => {
          expect(report.checked).toBe(15_000);
          expect(report.compliant).toBe(5_000);
          expect(report.unassessable).toBe(0);
          expect(report.checked + report.unassessable).toBe(15_000);
          const violating = new Set<string>();
          for (const violation of report.violations) {
            expect(violation.kind).toBe('unknown-word');
            violating.add(`${violation.entity} ${violation.attribute}`);
          }
          expect(violating.size).toBe(report.checked - report.compliant);
          expect(violating.size).toBe(10_000);
        },
        annotate,
      );
    },
  );

  test(
    'checkNaming of 15,000 attributes against 30,000 terms of one name takes under 1,000 ms',
    { timeout: 60_000 },
    async ({ annotate }) => {
      const model = sameNameModel(30_000, 15_000);
      await timed(
        model,
        (report) => {
          expect(report.checked).toBe(15_000);
          expect(report.compliant).toBe(0);
          expect(report.unassessable).toBe(0);
          expect(report.violations).toHaveLength(15_000);
          for (const violation of report.violations) {
            expect(violation.kind).toBe('abbreviation');
            expect(violation.expected?.morePhysicalNames).toBe(29_997);
          }
        },
        annotate,
      );
    },
  );
});
