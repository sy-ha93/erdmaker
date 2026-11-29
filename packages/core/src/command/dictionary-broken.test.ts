import { describe, expect, test } from 'vitest';
import type { DictionaryData, Model, ReadonlyModel } from '../model/types.js';
import { validateModel } from '../validate/index.js';
import {
  dictionaryItem,
  dictionaryModel,
  STANDARD,
} from '../testing/dictionary-models.js';
import {
  changed,
  changedBroken,
  openModel,
  refused,
} from '../testing/dictionary-scenario.js';
import { emptyModel, entityItem, snapshotOf } from '../testing/editing.js';
import { createEditor } from './editor.js';

const errors = (model: ReadonlyModel) =>
  validateModel(model).filter((issue) => issue.severity === 'error');

const wordsOf = (model: ReadonlyModel, at = 0) =>
  (model.dictionaries[at]!.data as DictionaryData).words;

describe('오류가 있는 사전', () => {
  test('one word id in two files: its update and delete are ambiguous-target; another word changes', async () => {
    const twice = () =>
      dictionaryModel([
        dictionaryItem('dictionary/a.yaml', {
          words: [
            { id: 'w', name: '가' },
            { id: 'v', name: '다' },
          ],
        }),
        dictionaryItem('dictionary/b.yaml', {
          words: [{ id: 'w', name: '나' }],
        }),
      ]);
    const session = openModel(twice());
    expect(errors(session.editor.model).map((issue) => issue.rule)).toEqual([
      'R01',
    ]);
    for (const command of [
      { type: 'word.update', id: 'w', set: { definition: 'x' } },
      { type: 'word.delete', id: 'w' },
    ]) {
      refused(
        session,
        command,
        'ambiguous-target',
        'word "w" is not unique in the dictionary',
      );
    }
    await changed(session, {
      type: 'word.update',
      id: 'v',
      set: { abbreviation: 'V' },
    });
    expect(wordsOf(session.editor.model)![1]).toEqual({
      id: 'v',
      name: '다',
      abbreviation: 'V',
    });
    // The id given to a create is taken.
    refused(
      session,
      { type: 'word.create', id: 'w', name: '라' },
      'id-taken',
      'word id "w" is already used',
    );
  });

  test('a term with a missing word (R02): its delete and the word that makes the id clear the error; deleting a used word is refused', async () => {
    const model = () =>
      dictionaryModel([
        dictionaryItem(STANDARD, {
          words: [{ id: 'a', name: '가' }],
          terms: [
            { id: 't', name: '가나', words: ['gone'] },
            { id: 't2', name: '가', words: ['a'] },
          ],
        }),
      ]);
    expect(errors(model()).map((issue) => issue.rule)).toEqual(['R02']);
    const one = openModel(model());
    const deleted = await changed(one, { type: 'term.delete', id: 't' });
    expect(deleted.issues).toEqual([]);
    const two = openModel(model());
    const made = await changed(two, {
      type: 'word.create',
      id: 'gone',
      name: '나',
    });
    expect(made.issues).toEqual([]);
    const three = openModel(model());
    const refusal = refused(
      three,
      { type: 'word.delete', id: 'a' },
      'validation',
      'The command would break the model: dictionary/standard.yaml: term "t2": unknown word "a"',
    );
    expect(refusal.issues.map((issue) => issue.path)).toEqual([
      '/terms/1/words/0',
    ]);
  });

  test('a delete that trades one error for another is taken: the term with a missing word and an attribute that follows it', async () => {
    const session = openModel(
      dictionaryModel(
        [
          dictionaryItem(STANDARD, {
            terms: [{ id: 't', name: '가', words: ['gone'] }],
          }),
        ],
        {
          entities: [
            entityItem('e', {
              attributes: [{ id: 'x', name: '가', term: 't' }],
            }),
          ],
        },
      ),
    );
    const result = await changed(session, { type: 'term.delete', id: 't' });
    expect(
      result.issues.map(({ rule, file, message }) => ({ rule, file, message })),
    ).toEqual([
      {
        rule: 'R02',
        file: 'entities/e.yaml',
        message: 'attribute "x": unknown term "t"',
      },
    ]);
  });

  test('a dictionary item whose words is not a list: a create is refused, a delete finds nothing', () => {
    const session = openModel(
      dictionaryModel([dictionaryItem(STANDARD, { words: 3 })]),
      { files: {} },
    );
    refused(
      session,
      { type: 'word.create', name: '가' },
      'validation',
      `The command would break the model: dictionary file "${STANDARD}" cannot be edited: its data is malformed`,
    );
    refused(
      session,
      { type: 'word.delete', id: 'x' },
      'not-found',
      'word "x" does not exist',
    );
  });

  test('a list holding 3 and { id: 5 }: another word changes, the two stay where they were', async () => {
    const session = openModel(
      dictionaryModel([
        dictionaryItem(STANDARD, {
          words: [3, { id: 5 }, { id: 'w', name: '가' }],
        }),
      ]),
      { files: {} },
    );
    await changedBroken(
      session,
      { type: 'word.update', id: 'w', set: { name: '나' } },
      (model) => {
        const words = wordsOf(model) as unknown[];
        expect(words).toHaveLength(3);
        expect(words[0]).toBe(3);
        expect(words[1]).toEqual({ id: 5 });
        expect(words[2]).toEqual({ id: 'w', name: '나' });
      },
      { [STANDARD]: 'words:\n  - 3\n  - id: 5\n  - id: w\n    name: 나\n' },
    );
  });

  test('a nameless word before the whole one of the same id: the update changes the second, no ambiguous-target', async () => {
    const session = openModel(
      dictionaryModel([
        dictionaryItem(STANDARD, {
          words: [{ id: 'w' }, { id: 'w', name: '가', abbreviation: 'A' }],
        }),
      ]),
      { files: {} },
    );
    await changedBroken(
      session,
      { type: 'word.update', id: 'w', set: { abbreviation: 'B' } },
      (model) => {
        expect(wordsOf(model)).toEqual([
          { id: 'w' },
          { id: 'w', name: '가', abbreviation: 'B' },
        ]);
      },
      {
        [STANDARD]:
          'words:\n  - id: w\n  - id: w\n    name: 가\n    abbreviation: B\n',
      },
    );
    // The nameless one is no target: a delete takes the whole one.
    await changedBroken(
      session,
      { type: 'word.delete', id: 'w' },
      (model) => expect(wordsOf(model)).toEqual([{ id: 'w' }]),
      { [STANDARD]: 'words:\n  - id: w\n' },
    );
  });

  test('a term only a non-rolename child still names: its delete is refused; after resync of the relationship it goes', async () => {
    const editor = createEditor(await emptyModel());
    const built = editor.execute({
      type: 'batch',
      commands: [
        { type: 'entity.create', id: 'p', name: 'P' },
        {
          type: 'attribute.create',
          entity: 'p',
          id: 'pid',
          name: 'P번호',
          dataType: { base: 'integer' },
          nullable: false,
        },
        {
          type: 'key.create',
          entity: 'p',
          kind: 'primary',
          attributes: ['pid'],
        },
        { type: 'entity.create', id: 'c', name: 'C' },
        {
          type: 'relationship.create',
          id: 'p_c',
          kind: 'non-identifying',
          parent: 'p',
          child: 'c',
        },
        { type: 'term.create', id: 't', name: 'P번호' },
      ],
    });
    expect(built.ok).toBe(true);
    // By hand: the child's migrated attribute alone names the term (R06 does not compare it).
    const model = snapshotOf(editor.model) as Model;
    const child = model.entities.find((e) => e.data.id === 'c')!.data;
    const migrated = child.attributes.find((a) => a.migratedFrom)!;
    expect(migrated.rolenamed).toBeUndefined();
    migrated.term = 't';
    expect(validateModel(model)).toEqual([]);

    const session = openModel(model);
    const refusal = refused(
      session,
      { type: 'term.delete', id: 't' },
      'validation',
      `The command would break the model: entities/c.yaml: attribute "${migrated.id}": unknown term "t"`,
    );
    expect(refusal.issues.map((issue) => issue.rule)).toEqual(['R02']);
    const result = await changed(session, {
      type: 'batch',
      commands: [
        { type: 'relationship.update', id: 'p_c', resync: true },
        { type: 'term.delete', id: 't' },
      ],
    });
    expect(result.issues).toEqual([]);
    const after = session.editor.model.entities.find((e) => e.data.id === 'c')!;
    expect(
      after.data.attributes.find((a) => a.migratedFrom)!.term,
    ).toBeUndefined();
  });
});
