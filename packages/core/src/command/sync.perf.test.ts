import { describe, expect, test } from 'vitest';
import { treeModel } from '../testing/link-models.js';
import { createEditor } from './editor.js';

/**
 * AC-12 (F04 FR-10): renaming the root's PK attribute of the tree of spec
 * section 2 reaches all 1001 entities in under 3000 ms, best of five runs
 * after one warm-up. Only the `execute` is timed.
 */

const LIMIT_MS = 3000;
const RUNS = 5;

describe('맞추기: 시간', () => {
  test(
    'a rename of the root PK attribute of 1001 entities takes under 3000 ms',
    { timeout: 180_000 },
    async ({ annotate }) => {
      const editor = createEditor(treeModel());
      expect(editor.issues).toEqual([]);
      expect(editor.model.entities).toHaveLength(1001);
      expect(editor.model.relationships).toHaveLength(1000);

      // Two names in turn: every run changes all 1001 entities.
      const names = ['첫 이름', '둘째 이름'];
      const run = (index: number): number => {
        const name = names[index % 2]!;
        const start = performance.now();
        const result = editor.execute({
          type: 'attribute.update',
          entity: 't0000',
          id: 'id',
          set: { name },
        });
        const elapsed = performance.now() - start;
        expect(result.ok && result.issues).toEqual([]);
        for (const item of editor.model.entities) {
          const id = item.data.attributes.find((one) => one.id === 'id');
          expect(id?.name).toBe(name);
        }
        return elapsed;
      };

      run(0);
      const times: number[] = [];
      for (let index = 1; index <= RUNS; index += 1) times.push(run(index));
      const best = Math.min(...times);
      await annotate(`times: ${times.map((t) => t.toFixed(1)).join(', ')} ms`);
      expect(
        best,
        `best of ${RUNS} runs: ${times.map((t) => t.toFixed(1)).join(', ')} ms`,
      ).toBeLessThan(LIMIT_MS);
    },
  );
});
