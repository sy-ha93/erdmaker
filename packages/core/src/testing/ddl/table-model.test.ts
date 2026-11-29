import { describe, expect, test } from 'vitest';
import { ddlDialects } from '../../ddl/dialects/index.js';
import { exportDdl } from '../../ddl/export.js';
import { validateModel } from '../../validate/index.js';
import { linkedSchemaName, tableModel } from './table-model.js';

const DIALECTS = ['postgresql', 'mysql'] as const;
const HEX = '0123456789ab';

describe('표 모델', () => {
  test.each(DIALECTS)(
    'passes validateModel and exports without an error in %s',
    (dialect) => {
      const model = tableModel(dialect, HEX);
      expect(validateModel(model)).toEqual([]);
      const result = exportDdl(model, ddlDialects[dialect]);
      expect(
        result.issues.filter((issue) => issue.severity === 'error'),
      ).toEqual([]);
      expect(result.text).not.toBe('');
      expect(result.counts.foreignKeys).toBeGreaterThan(10);
    },
  );

  test.each(DIALECTS)('is frozen all the way down in %s', (dialect) => {
    const stack: unknown[] = [tableModel(dialect, HEX)];
    let objects = 0;
    let open = 0;
    while (stack.length > 0) {
      const next = stack.pop();
      if (typeof next !== 'object' || next === null) continue;
      objects += 1;
      if (!Object.isFrozen(next)) open += 1;
      for (const child of Object.values(next)) stack.push(child);
    }
    expect(objects).toBeGreaterThan(100);
    expect(open).toBe(0);
  });

  test.each(DIALECTS)(
    'refers to the linked schema of the hex without creating its table in %s',
    (dialect) => {
      const linked = linkedSchemaName(HEX);
      expect(linked).toBe('erdmaker_0123456789ab_linked');
      const { text } = exportDdl(
        tableModel(dialect, HEX),
        ddlDialects[dialect],
      );
      const quote = dialect === 'postgresql' ? '"' : '`';
      const qualified = `${quote}${linked}${quote}.${quote}EXT${quote}`;
      expect(text).toContain(`REFERENCES ${qualified} (`);
      expect(text).not.toContain(`CREATE TABLE ${qualified}`);
    },
  );
});
