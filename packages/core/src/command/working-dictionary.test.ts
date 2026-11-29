import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { Model } from '../model/types.js';
import {
  dictionaryItem,
  dictionaryModel,
} from '../testing/dictionary-models.js';
import {
  DICTIONARY_WORK_KINDS,
  workByKind,
} from '../testing/dictionary-work.js';
import { deepFreeze, entityItem, snapshotOf } from '../testing/editing.js';
import { createEditor } from './editor.js';
import { InitialPaths } from './paths.js';
import { noteWork } from './work.js';
import { Working } from './working.js';

vi.mock('./work.js', () => ({ noteWork: vi.fn() }));

const PLACES = {
  initial: new InitialPaths([]),
  reservedKeys: new Set<string>(),
  dictionaryFolders: ['dictionary'],
};

/** Two dictionary files: `a.yaml` with the three lists, `b.yaml` with words. */
function twoFiles(): Model {
  return dictionaryModel([
    dictionaryItem('dictionary/a.yaml', {
      words: [
        { id: 'cust', name: '고객', abbreviation: 'CUST' },
        { id: 'no', name: '번호', abbreviation: 'NO' },
      ],
      terms: [{ id: 'cust_no', name: '고객번호', words: ['cust', 'no'] }],
      domains: [{ id: 'number', name: '번호', type: { base: 'integer' } }],
    }),
    dictionaryItem('dictionary/b.yaml', {
      words: [{ id: 'ord', name: '주문', abbreviation: 'ORD' }],
    }),
  ]);
}

const calls = () =>
  vi.mocked(noteWork).mock.calls as unknown as [string, number][];

const targetCalls = () =>
  calls().filter(([kind]) => kind === 'dictionary-target');

beforeEach(() => {
  vi.mocked(noteWork).mockClear();
});

describe('작업 상태: 사전', () => {
  test('on a deep-frozen model, adding, replacing and removing entries throws nothing and the start stays as it was', () => {
    const model = deepFreeze(twoFiles());
    const before = snapshotOf(model);
    const working = new Working(model, PLACES);
    working.addDictionaryEntry(0, 'word', { id: 'nm', name: '명' });
    const [term] = working.dictionaryPositions('term', 'cust_no');
    working.replaceDictionaryEntry('term', term!, {
      id: 'cust_no',
      name: '고객번호',
      physicalName: 'CUST_NO',
    });
    const [domain] = working.dictionaryPositions('domain', 'number');
    working.removeDictionaryEntry('domain', domain!);
    expect(snapshotOf(model)).toEqual(before);
    const data = working.cells('dictionaries')[0]!.data as Record<
      string,
      unknown
    >;
    expect(data).toEqual({
      words: [
        { id: 'cust', name: '고객', abbreviation: 'CUST' },
        { id: 'no', name: '번호', abbreviation: 'NO' },
        { id: 'nm', name: '명' },
      ],
      terms: [{ id: 'cust_no', name: '고객번호', physicalName: 'CUST_NO' }],
    });
    // The last domain left: the list key is gone with it.
    expect(Object.hasOwn(data, 'domains')).toBe(false);
  });

  test('only the touched list is a new array; the other lists and the other item are the same objects', () => {
    const model = deepFreeze(twoFiles());
    const working = new Working(model, PLACES);
    working.addDictionaryEntry(0, 'word', { id: 'nm', name: '명' });
    working.addDictionaryEntry(0, 'word', { id: 'dtm', name: '일시' });
    const start = model.dictionaries[0]!.data;
    const item = working.cells('dictionaries')[0]!;
    const data = item.data as typeof start;
    expect(item).not.toBe(model.dictionaries[0]);
    expect(data).not.toBe(start);
    expect(data.words).not.toBe(start.words);
    expect(data.terms).toBe(start.terms);
    expect(data.domains).toBe(start.domains);
    // The second add changes the same copy: one copy per list.
    expect(data.words).toHaveLength(4);
    expect(working.cells('dictionaries')[1]).toBe(model.dictionaries[1]);
    // An existing entry is not copied: the list holds the same objects.
    expect(data.words![0]).toBe(start.words![0]);
  });

  test('a replaced entry is a new object in the list; the old one stays as it was', () => {
    const model = deepFreeze(twoFiles());
    const working = new Working(model, PLACES);
    const [place] = working.dictionaryPositions('word', 'cust');
    const made = { id: 'cust', name: '손님', abbreviation: 'CUST' };
    working.replaceDictionaryEntry('word', place!, made);
    expect(working.dictionaryEntry('word', place!)).toBe(made);
    expect(model.dictionaries[0]!.data.words![0]!.name).toBe('고객');
    expect(working.dictionaryPositions('word', 'cust')).toEqual([place]);
  });

  test('the target index is built once per kind when first asked, its cells noted as dictionary-target', () => {
    const working = new Working(deepFreeze(twoFiles()), PLACES);
    expect(targetCalls()).toEqual([]);
    expect(working.dictionaryPositions('word', 'ord')).toEqual([
      { item: 1, entry: 0 },
    ]);
    expect(working.dictionaryPositions('word', 'cust')).toEqual([
      { item: 0, entry: 0 },
    ]);
    expect(working.dictionarySpace('word').hasId('no')).toBe(true);
    // Three words in two files, looked at once.
    expect(targetCalls()).toEqual([['dictionary-target', 3]]);
    expect(working.dictionaryPositions('term', 'cust_no')).toEqual([
      { item: 0, entry: 0 },
    ]);
    expect(targetCalls()).toEqual([
      ['dictionary-target', 3],
      ['dictionary-target', 1],
    ]);
  });

  test('a batch of n creates builds the target index once', () => {
    const editor = createEditor(deepFreeze(twoFiles()));
    vi.mocked(noteWork).mockClear();
    const n = 8;
    const commands = [];
    for (let i = 0; i < n; i += 1) {
      commands.push({
        type: 'word.create',
        name: `단어${i}`,
        abbreviation: `W${i}`,
      });
    }
    expect(editor.execute({ type: 'batch', commands }).ok).toBe(true);
    // At least every word that reads (3), once; not once per sub-command.
    expect(targetCalls()).toHaveLength(1);
    expect(targetCalls()[0]![1]).toBeGreaterThanOrEqual(3);
  });

  test('entries that do not read are not in the index; the whole one after a nameless one is found alone', () => {
    const model = deepFreeze(
      dictionaryModel([
        dictionaryItem('dictionary/a.yaml', {
          words: [
            3,
            { id: 5, name: '오' },
            { id: 'w' },
            { id: 'w', name: '가', abbreviation: 'A' },
            null,
            ['w'],
          ],
          domains: [{ id: 'd' }, { name: 'x' }],
        }),
      ]),
    );
    const working = new Working(model, PLACES);
    expect(working.dictionaryPositions('word', 'w')).toEqual([
      { item: 0, entry: 3 },
    ]);
    expect(working.dictionaryPositions('word', '5')).toEqual([]);
    // A domain is read by its id alone.
    expect(working.dictionaryPositions('domain', 'd')).toEqual([
      { item: 0, entry: 0 },
    ]);
    // Six words looked at, two domains: the cells are those looked at.
    expect(targetCalls()).toEqual([
      ['dictionary-target', 6],
      ['dictionary-target', 2],
    ]);
  });

  test('an item whose data is not an object, or whose list is not an array, is not editable and is not indexed', () => {
    const model = deepFreeze(
      dictionaryModel([
        dictionaryItem('dictionary/a.yaml', 3),
        dictionaryItem('dictionary/b.yaml', { words: 3, terms: [] }),
        dictionaryItem('dictionary/c.yaml', {}),
        dictionaryItem('dictionary/d.yaml', [{ id: 'w', name: '가' }]),
      ]),
    );
    const working = new Working(model, PLACES);
    expect(working.isEditableDictionary(0, 'word')).toBe(false);
    expect(working.isEditableDictionary(1, 'word')).toBe(false);
    expect(working.isEditableDictionary(1, 'term')).toBe(true);
    expect(working.isEditableDictionary(2, 'word')).toBe(true);
    expect(working.isEditableDictionary(3, 'word')).toBe(false);
    expect(working.dictionaryPositions('word', 'w')).toEqual([]);
    // Asking owns nothing.
    expect(working.changedLists().size).toBe(0);
    expect(working.firstDictionaryWith('word')).toBeUndefined();
    expect(working.firstDictionaryWith('term')).toBe(1);
    expect(working.dictionaryWithFile('dictionary/c.yaml')).toBe(2);
    expect(working.dictionaryWithFile('dictionary/C.yaml')).toBeUndefined();
    expect(working.dictionaryCount()).toBe(4);
  });

  test('removing an entry moves the later ones up in the index; the id removed is free again', () => {
    const model = deepFreeze(
      dictionaryModel([
        dictionaryItem('dictionary/a.yaml', {
          words: [
            { id: 'a', name: '가' },
            { id: 'b', name: '나' },
            { id: 'c', name: '다' },
          ],
        }),
      ]),
    );
    const working = new Working(model, PLACES);
    working.removeDictionaryEntry(
      'word',
      working.dictionaryPositions('word', 'a')[0]!,
    );
    expect(working.dictionaryPositions('word', 'a')).toEqual([]);
    expect(working.dictionaryPositions('word', 'b')).toEqual([
      { item: 0, entry: 0 },
    ]);
    expect(working.dictionaryPositions('word', 'c')).toEqual([
      { item: 0, entry: 1 },
    ]);
    expect(working.dictionarySpace('word').hasId('a')).toBe(false);
    working.addDictionaryEntry(0, 'word', { id: 'a', name: '가' });
    expect(working.dictionaryPositions('word', 'a')).toEqual([
      { item: 0, entry: 2 },
    ]);
    working.removeDictionaryEntry(
      'word',
      working.dictionaryPositions('word', 'b')[0]!,
    );
    working.removeDictionaryEntry(
      'word',
      working.dictionaryPositions('word', 'c')[0]!,
    );
    expect(working.dictionaryPositions('word', 'a')).toEqual([
      { item: 0, entry: 0 },
    ]);
    // The index was built once; keeping it up to date notes no target cell.
    expect(targetCalls()).toEqual([['dictionary-target', 3]]);
  });

  test('a new entry where the item has no list of its kind makes that list', () => {
    const model = deepFreeze(
      dictionaryModel([dictionaryItem('dictionary/a.yaml', { words: [] })]),
    );
    const working = new Working(model, PLACES);
    working.addDictionaryEntry(0, 'domain', {
      id: 'n',
      name: '번호',
      type: { base: 'integer' },
    });
    expect(working.cells('dictionaries')[0]!.data).toEqual({
      words: [],
      domains: [{ id: 'n', name: '번호', type: { base: 'integer' } }],
    });
    expect(working.dictionaryPositions('domain', 'n')).toEqual([
      { item: 0, entry: 0 },
    ]);
  });

  test('a new dictionary item is appended to the list and owns its data', () => {
    const model = deepFreeze(dictionaryModel([]));
    const working = new Working(model, PLACES);
    expect(working.dictionaryCount()).toBe(0);
    const made = working.newDictionaryFile();
    expect(made).toEqual({ ok: true, file: 'dictionary/standard.yaml' });
    working.addDictionaryItem('dictionary/standard.yaml');
    working.addDictionaryEntry(0, 'word', { id: 'a', name: '가' });
    expect(working.cells('dictionaries')).toEqual([
      {
        file: 'dictionary/standard.yaml',
        data: { words: [{ id: 'a', name: '가' }] },
      },
    ]);
    expect(working.dictionaryCount()).toBe(1);
    expect(model.dictionaries).toEqual([]);
  });

  test('the dictionary helpers mark nothing to reconcile and report no work of another feature with no cell', () => {
    const model = deepFreeze(twoFiles());
    const working = new Working(model, PLACES);
    working.beginSubCommand();
    working.addDictionaryEntry(0, 'word', { id: 'nm', name: '명' });
    working.removeDictionaryEntry(
      'word',
      working.dictionaryPositions('word', 'cust')[0]!,
    );
    expect(working.marks()).toEqual([]);
    for (const [kind, entries] of calls()) {
      if (DICTIONARY_WORK_KINDS.has(kind)) expect(entries).toBeGreaterThan(0);
    }
    // Built on the removal's first ask, after the add: four words looked at.
    expect(workByKind(calls()).get('dictionary-target')).toBe(4);
  });

  test('an entity item is not a dictionary item: positions in the entities are not looked at', () => {
    const model = deepFreeze(
      dictionaryModel([], { entities: [entityItem('cust')] }),
    );
    const working = new Working(model, PLACES);
    expect(working.dictionaryPositions('word', 'cust')).toEqual([]);
    expect(targetCalls()).toEqual([]);
  });
});
