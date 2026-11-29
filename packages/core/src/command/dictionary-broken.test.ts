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
  openFiles,
  openModel,
  refused,
} from '../testing/dictionary-scenario.js';
import { emptyModel, entityItem, snapshotOf } from '../testing/editing.js';
import { decomposeTerm, namingFor, resolveType } from './dictionary/naming.js';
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

  test('the queries of a nameless word before the whole one of the same id: the whole one is the word', () => {
    const model = dictionaryModel([
      dictionaryItem(STANDARD, {
        words: [{ id: 'w' }, { id: 'w', name: '가', abbreviation: 'A' }],
      }),
    ]);
    expect(decomposeTerm(model, '가')).toEqual({
      status: 'matched',
      candidates: [{ words: ['w'], physicalName: 'A' }],
      truncated: false,
      unmatched: [],
    });
  });

  test('the queries of one id in two files: the first in dictionary order is used', () => {
    const model = dictionaryModel([
      dictionaryItem('dictionary/a.yaml', {
        words: [{ id: 'w', name: '가', abbreviation: 'A' }],
        terms: [{ id: 't', name: '가', physicalName: 'FIRST', domain: 'd' }],
        domains: [{ id: 'd', type: { base: 'integer' } }],
      }),
      dictionaryItem('dictionary/b.yaml', {
        words: [{ id: 'w', name: '나', abbreviation: 'B' }],
        terms: [{ id: 't', name: '나', physicalName: 'SECOND' }],
        domains: [{ id: 'd', type: { base: 'string' } }],
      }),
    ]);
    expect(decomposeTerm(model, '나').status).toBe('unmatched');
    expect(namingFor(model, { name: '나' }).status).toBe('unmatched');
    expect(namingFor(model, { name: '가', term: 't' }).candidates).toEqual([
      { term: 't', words: [], physicalName: 'FIRST', domain: 'd' },
    ]);
    expect(resolveType(model, { domain: 'd' }, 'x')).toEqual({
      kind: 'logical',
      from: 'domain',
      domain: 'd',
      type: { base: 'integer' },
    });
  });

  test('the three queries do not throw on broken fields, broken lists and items, and keep the shape of their public types', () => {
    const broken = dictionaryModel([
      dictionaryItem('dictionary/a.yaml', {
        words: [
          3,
          { id: 5 },
          { id: 'w', name: '가', abbreviation: 7 },
          { id: 'x', name: ['나'] },
        ],
        terms: [
          { id: 't', name: '가', words: 'cust', domain: 3 },
          { id: 'u', name: '가', words: [7], physicalName: 9 },
        ],
        domains: [
          { id: 'd', type: 7, physicalTypes: { postgresql: null } },
          { id: 'e', type: { base: 'string', length: '9' } },
        ],
      }),
      dictionaryItem('dictionary/b.yaml', 3),
      dictionaryItem('dictionary/c.yaml', {
        words: 3,
        terms: {},
        domains: 'x',
      }),
      { file: 4, data: null } as never,
    ]);
    const models: unknown[] = [
      broken,
      { ...broken, dictionaries: [3, null, 'x'] },
      { ...broken, dictionaries: 3 },
      { entities: [{ file: 'e.yaml', data: 3 }], dictionaries: [] },
      null,
      3,
    ];
    for (const model of models) {
      for (const name of ['가', '가나', ' ', 3]) {
        const decomposition = decomposeTerm(model as never, name as never);
        expect(Object.keys(decomposition).sort()).toEqual([
          'candidates',
          'status',
          'truncated',
          'unmatched',
        ]);
        for (const candidate of decomposition.candidates) {
          expect(candidate.words.every((id) => typeof id === 'string')).toBe(
            true,
          );
        }
        for (const term of [undefined, 't', 'u', 5]) {
          const naming = namingFor(model as never, { name, term } as never);
          expect(Object.keys(naming).sort()).toEqual([
            'candidates',
            'status',
            'truncated',
            'unmatched',
          ]);
          for (const candidate of naming.candidates) {
            expect(Array.isArray(candidate.words)).toBe(true);
            expect(candidate.words.every((id) => typeof id === 'string')).toBe(
              true,
            );
            for (const key of ['term', 'physicalName', 'domain'] as const) {
              if (key in candidate)
                expect(typeof candidate[key]).toBe('string');
            }
          }
        }
      }
      for (const domain of ['d', 'e', 'gone', undefined]) {
        const type = resolveType(
          model as never,
          { domain } as never,
          'postgresql',
        );
        expect(['physical', 'logical', 'none']).toContain(type.kind);
        if (type.kind === 'logical') {
          expect(typeof type.type.base).toBe('string');
          for (const value of Object.values(type.type)) {
            expect(['string', 'number']).toContain(typeof value);
          }
        }
      }
    }
    expect(namingFor(broken, { name: '가' }).candidates).toEqual([
      { term: 't', words: [] },
      { term: 'u', words: [] },
    ]);
    expect(resolveType(broken, { domain: 'e' }, 'x')).toEqual({
      kind: 'logical',
      from: 'domain',
      domain: 'e',
      type: { base: 'string' },
    });
  });

  test('a nameless term before the whole one of the same id: the update changes the second, no ambiguous-target', async () => {
    const termsOf = (model: ReadonlyModel) =>
      (model.dictionaries[0]!.data as DictionaryData).terms;
    const session = openModel(
      dictionaryModel([
        dictionaryItem(STANDARD, {
          terms: [{ id: 't' }, { id: 't', name: 'T' }],
        }),
      ]),
      { files: {} },
    );
    await changedBroken(
      session,
      { type: 'term.update', id: 't', set: { definition: 'd' } },
      (model) => {
        expect(termsOf(model)).toEqual([
          { id: 't' },
          { id: 't', name: 'T', definition: 'd' },
        ]);
      },
      {
        [STANDARD]:
          'terms:\n  - id: t\n  - id: t\n    name: T\n    definition: d\n',
      },
    );
  });

  test('a nameless term holds no id: term.create with that id is taken', async () => {
    const session = openModel(
      dictionaryModel([dictionaryItem(STANDARD, { terms: [{ id: 't' }] })]),
      { files: {} },
    );
    const result = await changedBroken(
      session,
      { type: 'term.create', id: 't', name: 'N' },
      (model) => {
        expect((model.dictionaries[0]!.data as DictionaryData).terms).toEqual([
          { id: 't' },
          { id: 't', name: 'N' },
        ]);
      },
      { [STANDARD]: 'terms:\n  - id: t\n  - id: t\n    name: "N"\n' },
    );
    expect(result).toMatchObject({ ok: true, id: 't' });
  });

  test('an id found only in a dictionary file that failed to load can be created (FR-09)', async () => {
    const session = await openFiles({
      'model.yaml': 'formatVersion: "0.1"\nid: m\nname: M\n',
      [STANDARD]:
        'words:\n  - id: cust\n    name: 고객\n    abbreviation: CUST\n',
      'dictionary/broken.yaml': 'words:\n  - id: w\n',
    });
    expect(session.editor.model.dictionaries).toHaveLength(1);
    const result = session.editor.execute({
      type: 'word.create',
      id: 'w',
      name: '가',
    });
    expect(result).toMatchObject({ ok: true, id: 'w', issues: [] });
    expect(wordsOf(session.editor.model)).toEqual([
      { id: 'cust', name: '고객', abbreviation: 'CUST' },
      { id: 'w', name: '가' },
    ]);
  });
});
