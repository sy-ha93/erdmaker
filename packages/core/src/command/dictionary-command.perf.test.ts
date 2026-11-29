import { describe, expect, test } from 'vitest';
import { bigDictionary, manifestNaming } from '../testing/dictionary-models.js';
import { handModel } from '../testing/editing.js';
import { createEditor } from './editor.js';

/**
 * AC-12 (F05 FR-11): one `word.update` in a dictionary of 2,000 words and
 * 6,000 terms in one file takes under 3,000 ms, best of five runs after one
 * warm-up. Only the `execute` is timed.
 */

const LIMIT_MS = 3000;
const RUNS = 5;

describe('사전 명령: 시간', () => {
  test(
    'one word.update in a dictionary file of 2,000 words and 6,000 terms takes under 3,000 ms',
    { timeout: 60_000 },
    async ({ annotate }) => {
      const editor = createEditor(
        handModel({
          manifest: manifestNaming(['dictionary']),
          dictionaries: [bigDictionary(2000, 6000)],
        }),
      );
      expect(editor.issues).toEqual([]);

      // Two values in turn: every run changes the word, nothing needs undoing.
      const definitions = ['첫 정의', '둘째 정의'];
      const run = (index: number): number => {
        const definition = definitions[index % 2]!;
        const before = editor.model;
        const start = performance.now();
        const result = editor.execute({
          type: 'word.update',
          id: 'w1000',
          set: { definition },
        });
        const elapsed = performance.now() - start;
        expect(result.ok && result.issues).toEqual([]);
        expect(editor.model).not.toBe(before);
        const word = editor.model.dictionaries[0]!.data.words![1000]!;
        expect(word).toEqual({
          id: 'w1000',
          name: '단어1000',
          abbreviation: 'W1000',
          definition,
        });
        return elapsed;
      };

      run(0);
      const times: number[] = [];
      for (let index = 1; index <= RUNS; index += 1) times.push(run(index));
      const best = Math.min(...times);
      const shown = times.map((t) => t.toFixed(1)).join(', ');
      await annotate(`times: ${shown} ms`);
      expect(best, `best of ${RUNS} runs: ${shown} ms`).toBeLessThan(LIMIT_MS);
    },
  );
});
