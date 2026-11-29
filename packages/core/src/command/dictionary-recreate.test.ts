import { describe, expect, test } from 'vitest';
import { loadModel } from '../model/load.js';
import { APPENDIX_C, STANDARD } from '../testing/dictionary-models.js';
import { deepFreeze } from '../testing/editing.js';
import { exampleFiles } from '../testing/example.js';
import { recordingFileSystem } from '../testing/recording-fs.js';
import { createEditor } from './editor.js';
import type { Command } from './types.js';
import { writeChanges } from './write-changes.js';

/** An editor of the example's `model.yaml` alone, read through a memory adapter. */
async function emptyExample() {
  const files = exampleFiles();
  const fs = recordingFileSystem({ 'model.yaml': files['model.yaml']! });
  const model = deepFreeze((await loadModel(fs, '')).model);
  return { fs, model, editor: createEditor(model), example: files[STANDARD]! };
}

const isTerm = (command: Command) => command.type === 'term.create';

describe('예제 사전 다시 만들기', () => {
  test('the seventeen commands one by one: each ok with no issue, the ids of the example, the file byte for byte', async () => {
    const { fs, model, editor, example } = await emptyExample();
    expect(editor.issues).toEqual([]);
    const ids: (string | undefined)[] = [];
    for (const command of APPENDIX_C) {
      const result = editor.execute(command);
      expect(result, JSON.stringify(command)).toMatchObject({
        ok: true,
        issues: [],
      });
      ids.push(result.ok ? result.id : undefined);
    }
    expect(ids).toEqual([
      'cust',
      'ord',
      'no',
      'nm',
      'dtm',
      'number',
      'name',
      'code',
      'amount',
      'quantity',
      'datetime',
      'date',
      'customer_type',
      'cust_no',
      'cust_nm',
      'ord_no',
      'ord_dtm',
    ]);
    fs.clear();
    expect(await writeChanges(fs, model, editor.model)).toEqual({
      written: [STANDARD],
      removed: [],
    });
    expect(await fs.readText(STANDARD)).toBe(example);
  });

  test('one batch with the four terms first gives the same file', async () => {
    const { fs, model, editor, example } = await emptyExample();
    const terms = APPENDIX_C.filter(isTerm);
    const rest = APPENDIX_C.filter((command) => !isTerm(command));
    expect(terms).toHaveLength(4);
    const result = editor.execute({
      type: 'batch',
      commands: [...terms, ...rest],
    });
    expect(result).toMatchObject({ ok: true, issues: [] });
    expect(result.ok && result.ids).toEqual([
      'cust_no',
      'cust_nm',
      'ord_no',
      'ord_dtm',
      'cust',
      'ord',
      'no',
      'nm',
      'dtm',
      'number',
      'name',
      'code',
      'amount',
      'quantity',
      'datetime',
      'date',
      'customer_type',
    ]);
    expect(await writeChanges(fs, model, editor.model)).toEqual({
      written: [STANDARD],
      removed: [],
    });
    expect(await fs.readText(STANDARD)).toBe(example);
  });

  test('a term one by one before its domain: validation (R02), the model the very same', async () => {
    const { editor } = await emptyExample();
    for (const command of APPENDIX_C.slice(0, 5)) {
      expect(editor.execute(command).ok).toBe(true);
    }
    const before = editor.model;
    const result = editor.execute(APPENDIX_C[13]!);
    expect(result).toEqual({
      ok: false,
      code: 'validation',
      message:
        'The command would break the model: dictionary/standard.yaml: term "cust_no": unknown domain "number"',
      issues: [
        expect.objectContaining({
          rule: 'R02',
          file: STANDARD,
          path: '/terms/0/domain',
          message: 'term "cust_no": unknown domain "number"',
        }),
      ],
    });
    expect(editor.model).toBe(before);
  });
});
