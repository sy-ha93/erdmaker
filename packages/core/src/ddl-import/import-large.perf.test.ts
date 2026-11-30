import { describe, expect, test } from 'vitest';
import {
  SYNTHETIC_SEED,
  SYNTHETIC_TABLES,
  syntheticDdl,
  syntheticSchema,
  type SyntheticSchema,
} from '../testing/ddl-import/synthetic.js';
import { importDdl } from './import.js';
import type { DdlImportDialect } from './types.js';

/**
 * AC-14 (FR-15): for each dialect, `importDdl` of the synthetic schema of
 * 2,000 tables takes under 5,000 ms, and so does the schema of 363 tables
 * followed by `INSERT` statements up to 16 MiB, whose entities are still
 * 363 (best of five runs after one warm-up). Only `importDdl` is timed;
 * the answer is checked outside.
 */

const RUNS = 5;
const LIMIT_MS = 5000;
const SIZE = 16 * 1024 * 1024;
const both: DdlImportDialect[] = ['postgresql', 'mysql'];

/**
 * One `INSERT` of a row into a table of `schema`: a number and a text with
 * the dialect's quote escape and a backslash, as dumps write them.
 */
function insert(
  schema: SyntheticSchema,
  dialect: DdlImportDialect,
  n: number,
): string {
  const table = schema.tables[n % schema.tables.length]!;
  const [first, second] = table.columns;
  if (dialect === 'postgresql') {
    return `INSERT INTO ${table.name} (${first!.name}, ${second!.name}) VALUES (${n}, 'row ${n}: it''s a \\ and a ; in a text');\n`;
  }
  return `INSERT INTO \`${table.name}\` VALUES (${n},'row ${n}: it\\'s a \\\\ and a ; in a text'),(${n + 1},NULL);\n`;
}

/** The text of 363 tables and then `INSERT` statements up to 16 MiB of UTF-8, and the head and the count of `INSERT`s. */
function large(dialect: DdlImportDialect): {
  text: string;
  head: string;
  inserts: number;
} {
  const schema = syntheticSchema(SYNTHETIC_SEED);
  const head = syntheticDdl(schema, dialect);
  const parts = [head];
  let bytes = new TextEncoder().encode(head).length;
  let n = 0;
  for (; bytes < SIZE; n += 1) {
    const line = insert(schema, dialect, n);
    parts.push(line);
    bytes += line.length;
  }
  return { text: parts.join(''), head, inserts: n };
}

/** Best of `RUNS` timed runs after one warm-up; each answer checked untimed. */
async function gate(
  text: string,
  dialect: DdlImportDialect,
  entities: number,
  annotate: (message: string) => Promise<unknown>,
  ignored?: number,
): Promise<void> {
  const once = (): number => {
    const start = performance.now();
    const result = importDdl(text, dialect);
    const elapsed = performance.now() - start;
    expect(result.issues).toEqual([]);
    expect(result.counts.entities).toBe(entities);
    if (ignored !== undefined) {
      expect(result.counts.statements.ignored).toBe(ignored);
    }
    return elapsed;
  };
  once();
  const times: number[] = [];
  for (let run = 0; run < RUNS; run += 1) times.push(once());
  const shown = times.map((t) => t.toFixed(1)).join(', ');
  await annotate(`times: ${shown} ms`);
  expect(Math.min(...times), `best of ${RUNS} runs: ${shown} ms`).toBeLessThan(
    LIMIT_MS,
  );
}

describe('DDL 가져오기 일의 양: 큰 입력의 시간', () => {
  test.for(both)(
    '%s: importDdl of the synthetic schema of 2,000 tables takes under 5,000 ms',
    { timeout: 120_000 },
    async (dialect, { annotate }) => {
      const text = syntheticDdl(syntheticSchema(SYNTHETIC_SEED, 2000), dialect);
      await gate(text, dialect, 2000, annotate);
    },
  );

  test.for(both)(
    '%s: importDdl of 363 tables and INSERT statements up to 16 MiB takes under 5,000 ms',
    { timeout: 120_000 },
    async (dialect, { annotate }) => {
      const { text, head, inserts } = large(dialect);
      expect(new TextEncoder().encode(text).length).toBeGreaterThanOrEqual(
        SIZE,
      );
      // D-06 (stage 8 review): every INSERT is read as a skipped statement.
      const ignored =
        importDdl(head, dialect).counts.statements.ignored + inserts;
      expect(inserts).toBeGreaterThan(10_000);
      await gate(text, dialect, SYNTHETIC_TABLES, annotate, ignored);
    },
  );
});
