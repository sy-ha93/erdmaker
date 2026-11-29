import { beforeEach, describe, expect, test, vi } from 'vitest';
import { exampleModel } from '../testing/editing.js';
import { createEditor } from './editor.js';
import type { HandlerResult } from './find.js';
import { updateEntity } from './handlers/entity.js';

vi.mock('./handlers/entity.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./handlers/entity.js')>();
  return { ...actual, updateEntity: vi.fn(actual.updateEntity) };
});

const REFUSAL: HandlerResult = {
  ok: false,
  code: 'validation',
  message: 'attribute "x" of entity "e" cannot be changed here',
};

const update = (note: string) => ({
  type: 'entity.update',
  id: 'order',
  set: { note },
});

describe('처리의 거부', () => {
  beforeEach(() => {
    vi.mocked(updateEntity).mockReset();
  });

  test('a handler refusing with validation gives that refusal, with no issues, and leaves the model', async () => {
    const editor = createEditor(await exampleModel());
    const model = editor.model;
    const issues = editor.issues;
    vi.mocked(updateEntity).mockImplementation(() => REFUSAL);
    expect(editor.execute(update('n'))).toEqual({
      ok: false,
      code: 'validation',
      message: 'attribute "x" of entity "e" cannot be changed here',
      issues: [],
    });
    expect(editor.model).toBe(model);
    expect(editor.issues).toBe(issues);
    expect(editor.canUndo).toBe(false);
  });

  test('in a batch the refusal has the index and the commands[<i>]: prefix (appendix B)', async () => {
    const editor = createEditor(await exampleModel());
    const model = editor.model;
    const actual = await vi.importActual<typeof import('./handlers/entity.js')>(
      './handlers/entity.js',
    );
    vi.mocked(updateEntity)
      .mockImplementationOnce(actual.updateEntity)
      .mockImplementationOnce(() => REFUSAL);
    expect(
      editor.execute({ type: 'batch', commands: [update('a'), update('b')] }),
    ).toEqual({
      ok: false,
      code: 'validation',
      message:
        'commands[1]: attribute "x" of entity "e" cannot be changed here',
      issues: [],
      index: 1,
    });
    expect(editor.model).toBe(model);
    expect(editor.canUndo).toBe(false);
  });
});
