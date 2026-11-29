import { beforeEach, describe, expect, test, vi } from 'vitest';
import { loadModel } from '../model/load.js';
import { serializeItem } from '../model/serialize-item.js';
import type { DictionaryData, ReadonlyModel } from '../model/types.js';
import {
  dictionaryItem,
  dictionaryModel,
  STANDARD,
} from '../testing/dictionary-models.js';
import {
  changed,
  openFiles,
  openModel,
  refused,
  unchanged,
} from '../testing/dictionary-scenario.js';
import { cachedExampleFiles, EMPTY_MANIFEST } from '../testing/editing.js';

vi.mock('../model/serialize-item.js', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../model/serialize-item.js')>();
  return { ...actual, serializeItem: vi.fn(actual.serializeItem) };
});

beforeEach(() => {
  vi.mocked(serializeItem).mockClear();
});

const example = () => openFiles(cachedExampleFiles());

/** The data of the example's one dictionary file. */
const standardOf = (model: ReadonlyModel) =>
  model.dictionaries.find((d) => d.file === STANDARD)!.data as DictionaryData;

const wordOf = (model: ReadonlyModel, id: string) =>
  standardOf(model).words!.find((word) => word.id === id);

describe('사전 수정과 삭제', () => {
  test('word.update: set and unset whole values, the id stays', async () => {
    const session = await example();
    await changed(session, {
      type: 'word.update',
      id: 'cust',
      set: { abbreviation: 'CUSTOMER' },
      unset: ['synonyms'],
    });
    expect(wordOf(session.editor.model, 'cust')).toEqual({
      id: 'cust',
      name: '고객',
      englishName: 'customer',
      abbreviation: 'CUSTOMER',
      forbiddenWords: ['회원'],
    });
    // The other words are the same objects; so are the other lists.
    const before = standardOf(session.editor.model);
    expect(session.editor.undo().ok).toBe(true);
    const start = standardOf(session.editor.model);
    expect(before.words![1]).toBe(start.words![1]);
    expect(before.terms).toBe(start.terms);
    expect(before.domains).toBe(start.domains);
  });

  test('a field in both set and unset: unset first, then set', async () => {
    const session = await example();
    await changed(session, {
      type: 'word.update',
      id: 'cust',
      set: { abbreviation: 'NEW' },
      unset: ['abbreviation'],
    });
    expect(wordOf(session.editor.model, 'cust')!.abbreviation).toBe('NEW');
  });

  test('every value is replaced whole: words, synonyms, forbidden words, ext', async () => {
    const session = await example();
    await changed(session, {
      type: 'batch',
      commands: [
        {
          type: 'term.update',
          id: 'cust_no',
          set: { words: ['ord', 'no'], synonyms: ['고객ID'], ext: { b: 2 } },
        },
        {
          type: 'word.update',
          id: 'cust',
          set: { synonyms: ['손'], forbiddenWords: ['회'], ext: { a: [1] } },
        },
      ],
    });
    const data = standardOf(session.editor.model);
    expect(data.terms![0]).toEqual({
      id: 'cust_no',
      name: '고객번호',
      words: ['ord', 'no'],
      physicalName: 'CUST_NO',
      domain: 'number',
      synonyms: ['고객ID'],
      ext: { b: 2 },
    });
    expect(data.words![0]).toMatchObject({
      synonyms: ['손'],
      forbiddenWords: ['회'],
      ext: { a: [1] },
    });
  });

  test('domain.update of the type keeps the physical types', async () => {
    const session = await example();
    await changed(session, {
      type: 'domain.update',
      id: 'number',
      set: { type: { base: 'decimal', precision: 10 } },
    });
    expect(standardOf(session.editor.model).domains![0]).toEqual({
      id: 'number',
      name: '번호',
      category: '번호',
      type: { base: 'decimal', precision: 10 },
      physicalTypes: { postgresql: 'bigint', mysql: 'bigint' },
    });
  });

  test('term.update and domain.update unset fields; the second entry of a list can be the one', async () => {
    const session = await example();
    await changed(session, {
      type: 'batch',
      commands: [
        { type: 'term.update', id: 'cust_nm', unset: ['words', 'domain'] },
        {
          type: 'domain.update',
          id: 'name',
          set: { name: '이름', default: '없음' },
          unset: ['category'],
        },
      ],
    });
    const data = standardOf(session.editor.model);
    expect(data.terms![1]).toEqual({
      id: 'cust_nm',
      name: '고객명',
      physicalName: 'CUST_NM',
    });
    expect(data.domains![1]).toEqual({
      id: 'name',
      name: '이름',
      type: { base: 'string', length: 100 },
      default: '없음',
    });
    expect(data.terms![0]!.domain).toBe('number');
  });

  test('word.delete of the only word: the words key goes, the item stays as {}', async () => {
    const session = openModel(
      dictionaryModel([
        dictionaryItem(STANDARD, { words: [{ id: 'w', name: '가' }] }),
      ]),
    );
    await changed(session, { type: 'word.delete', id: 'w' });
    expect(session.editor.model.dictionaries).toEqual([
      { file: STANDARD, data: {} },
    ]);
    expect(await session.fs.readText(STANDARD)).toBe('{}\n');
  });

  test('a delete takes the entry out and keeps the others in order', async () => {
    const session = openModel(
      dictionaryModel([
        dictionaryItem(STANDARD, {
          words: [
            { id: 'a', name: '가' },
            { id: 'b', name: '나' },
            { id: 'c', name: '다' },
          ],
          domains: [
            { id: 'd', name: '라', type: { base: 'date' } },
            { id: 'e', name: '마', type: { base: 'date' } },
          ],
        }),
      ]),
    );
    await changed(session, {
      type: 'batch',
      commands: [
        { type: 'word.delete', id: 'b' },
        { type: 'domain.delete', id: 'e' },
        { type: 'word.delete', id: 'c' },
      ],
    });
    expect(session.editor.model.dictionaries[0]!.data).toEqual({
      words: [{ id: 'a', name: '가' }],
      domains: [{ id: 'd', name: '라', type: { base: 'date' } }],
    });
  });

  test('an update and a delete in the second dictionary file change that file alone', async () => {
    const session = openModel(
      dictionaryModel([
        dictionaryItem('dictionary/a.yaml', {
          words: [{ id: 'a', name: '가' }],
        }),
        dictionaryItem('dictionary/b.yaml', {
          words: [
            { id: 'b', name: '나' },
            { id: 'c', name: '다' },
          ],
        }),
      ]),
    );
    const start = session.editor.model;
    await changed(session, {
      type: 'batch',
      commands: [
        { type: 'word.delete', id: 'b' },
        { type: 'word.update', id: 'c', set: { abbreviation: 'C' } },
      ],
    });
    expect(session.editor.model.dictionaries[0]).toBe(start.dictionaries[0]);
    expect(session.editor.model.dictionaries[1]!.data).toEqual({
      words: [{ id: 'c', name: '다', abbreviation: 'C' }],
    });
    expect(session.fs.paths('writeText')).toEqual(['dictionary/b.yaml']);
  });

  test('the example: word.create and word.delete of its id in one batch is no change', async () => {
    const session = await example();
    const result = await unchanged(session, {
      type: 'batch',
      commands: [
        { type: 'word.create', name: '상품', abbreviation: 'PROD' },
        { type: 'word.delete', id: 'prod' },
      ],
    });
    expect(result.ids).toEqual(['prod', null]);
  });

  test('a model with no dictionary: the same batch leaves a {} item, a change that saves as {}', async () => {
    const session = await openFiles({ 'model.yaml': EMPTY_MANIFEST });
    await changed(session, {
      type: 'batch',
      commands: [
        { type: 'word.create', name: '상품', abbreviation: 'PROD' },
        { type: 'word.delete', id: 'prod' },
      ],
    });
    expect(session.editor.model.dictionaries).toEqual([
      { file: STANDARD, data: {} },
    ]);
    expect(session.editor.canUndo).toBe(true);
    expect(await session.fs.readText(STANDARD)).toBe('{}\n');
    expect((await loadModel(session.fs, '')).issues).toEqual([]);
  });

  test('a removed id is free again in the same batch, and made again', async () => {
    const session = await example();
    const result = await changed(session, {
      type: 'batch',
      commands: [
        { type: 'domain.delete', id: 'quantity' },
        {
          type: 'domain.create',
          id: 'quantity',
          name: '개수',
          dataType: { base: 'integer' },
        },
      ],
    });
    expect(result.ids).toEqual([null, 'quantity']);
    expect(standardOf(session.editor.model).domains!.at(-1)).toEqual({
      id: 'quantity',
      name: '개수',
      type: { base: 'integer' },
    });
  });

  test('an update with nothing to set or unset is no change, in the three kinds, and serializes nothing', async () => {
    const session = await example();
    for (const [type, id] of [
      ['word.update', 'cust'],
      ['term.update', 'cust_no'],
      ['domain.update', 'number'],
    ] as const) {
      for (const command of [
        { type, id },
        { type, id, set: {}, unset: [] },
        { type, id, set: {} },
        { type, id, unset: [] },
      ]) {
        vi.mocked(serializeItem).mockClear();
        await unchanged(session, command);
        expect(vi.mocked(serializeItem).mock.calls, type).toEqual([]);
      }
    }
  });

  test('an update that sets a value it has already is no change', async () => {
    const session = await example();
    await unchanged(session, {
      type: 'word.update',
      id: 'cust',
      set: { abbreviation: 'CUST' },
    });
  });

  test('a missing id is not-found, for each kind and command', async () => {
    const session = await example();
    for (const kind of ['word', 'term', 'domain'] as const) {
      for (const command of [
        { type: `${kind}.update`, id: 'nope', set: { definition: 'x' } },
        { type: `${kind}.delete`, id: 'nope' },
      ]) {
        refused(session, command, 'not-found', `${kind} "nope" does not exist`);
      }
    }
  });
});
