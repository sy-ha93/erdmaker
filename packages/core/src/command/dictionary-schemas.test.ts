import { describe, expect, test } from 'vitest';
import { prepareSchema } from '../schema/ajv.js';
import {
  DICTIONARY_ACCEPTED_INPUTS,
  DICTIONARY_REJECTED_INPUTS,
} from '../testing/dictionary-inputs.js';
import { deepFreeze, exampleModel } from '../testing/editing.js';
import { readCommand } from './check.js';
import { createEditor } from './editor.js';
import { commandSchemas } from './schemas.js';

describe('명령 스키마: 사전', () => {
  test.each(DICTIONARY_REJECTED_INPUTS.map((row) => [row.name, row] as const))(
    'refuses %s with invalid-command and its whole message',
    async (_name, row) => {
      const model = deepFreeze(await exampleModel());
      const editor = createEditor(model);
      expect(editor.execute(row.input())).toEqual({
        ok: false,
        code: 'invalid-command',
        message: row.message,
        issues: [],
      });
      expect(editor.model).toBe(model);
      expect(editor.canUndo).toBe(false);
      // In a batch: the sub-command's index and prefix.
      expect(
        editor.execute({ type: 'batch', commands: [row.input()] }),
      ).toEqual({
        ok: false,
        code: 'invalid-command',
        message: `commands[0]: ${row.message}`,
        issues: [],
        index: 0,
      });
      expect(editor.model).toBe(model);
    },
  );

  test.each(DICTIONARY_ACCEPTED_INPUTS.map((row) => [row.name, row] as const))(
    'takes %s',
    (_name, row) => {
      const input = row.input();
      expect(readCommand(input)).toEqual({ ok: true, command: input });
    },
  );

  test('the synonyms and forbidden words are checked by the keyword that hashes scalars', () => {
    for (const type of ['word.create', 'term.create'] as const) {
      const schema = commandSchemas[type] as Record<string, unknown>;
      const prepared = prepareSchema(schema, schema) as {
        properties: Record<string, Record<string, unknown>>;
      };
      expect(prepared.properties.synonyms!.erdmakerUniqueScalars).toEqual([
        'string',
      ]);
      expect(prepared.properties.synonyms!.uniqueItems).toBeUndefined();
      // A term's words may repeat: nothing stands in for uniqueItems there.
      if (type === 'term.create') {
        expect(prepared.properties.words!.erdmakerUniqueItems).toBeUndefined();
        expect(
          prepared.properties.words!.erdmakerUniqueScalars,
        ).toBeUndefined();
      }
    }
    expect(
      readCommand({
        type: 'word.create',
        name: '고객',
        synonyms: ['__proto__', '__proto__'],
      }),
    ).toEqual({
      ok: false,
      message:
        '/synonyms must NOT have duplicate items (items ## 1 and 0 are identical)',
    });
  });
});
