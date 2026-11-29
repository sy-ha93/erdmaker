import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { DictionaryData, ModelItem } from '../../model/types.js';
import { dictionaryItem } from '../../testing/dictionary-models.js';
import {
  workByKind,
  zeroDictionaryWork,
} from '../../testing/dictionary-work.js';
import { handModel } from '../../testing/editing.js';
import { noteWork } from '../work.js';
import { buildIndex, type DictionaryIndex } from './dictionary-index.js';
import { indexOf } from './index-cache.js';

vi.mock('../work.js', () => ({ noteWork: vi.fn() }));
vi.mock('./dictionary-index.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./dictionary-index.js')>();
  return { ...actual, buildIndex: vi.fn(actual.buildIndex) };
});

const built = () => vi.mocked(buildIndex).mock.calls.length;

beforeEach(() => {
  vi.mocked(noteWork).mockClear();
  vi.mocked(buildIndex).mockClear();
});

const ids = (list: Iterable<{ id: string }>): string[] => {
  const out: string[] = [];
  for (const one of list) out.push(one.id);
  return out;
};

describe('사전 색인', () => {
  test('dictionary order: items in model order, words, terms and domains as written; what does not read is left out; the first of an id is kept', () => {
    const index = buildIndex([
      dictionaryItem('a.yaml', {
        terms: [
          { id: 't1', physicalName: 'NAMELESS' },
          { id: 't2', name: '나' },
          { id: 't1', name: '가', physicalName: 'FIRST' },
        ],
        words: [
          { id: 'w2', name: '나' },
          3,
          { id: 'w1' },
          { id: 'w1', name: '가', abbreviation: 'A' },
        ],
        domains: [{ id: 'd2' }, { name: 'nameless' }],
      }),
      dictionaryItem('b.yaml', {
        words: [{ id: 'w1', name: '다', abbreviation: 'LATER' }],
        terms: [{ id: 't1', name: '다', physicalName: 'LATER' }],
        domains: [
          { id: 'd1', type: { base: 'date' } },
          { id: 'd2', type: { base: 'json' } },
        ],
      }),
      dictionaryItem('c.yaml', 3),
      dictionaryItem('d.yaml', { words: 3, terms: { 0: { id: 'x' } } }),
    ]);
    expect(ids(index.words.values())).toEqual(['w2', 'w1']);
    expect(index.words.get('w1')).toEqual({
      id: 'w1',
      key: '가',
      abbreviation: 'A',
    });
    expect(ids(index.termList)).toEqual(['t2', 't1']);
    expect(index.terms.get('t1')).toMatchObject({
      physicalName: 'FIRST',
      file: 'a.yaml',
      index: 2,
    });
    expect(ids(index.domains.values())).toEqual(['d2', 'd1']);
    // A domain reads with its id alone: the later d2 with a type is not used.
    expect(index.domains.get('d2')).toEqual({
      id: 'd2',
      physicalTypes: undefined,
    });
    expect(index.domains.get('d1')).toMatchObject({ type: { base: 'date' } });
    expect([...index.names.keys()]).toEqual(['나', '가']);
    expect(index.longest).toBe(1);
  });

  test('words of the same name are all kept, in dictionary order, with their abbreviations by length', () => {
    const index = buildIndex([
      dictionaryItem('a.yaml', {
        words: [
          { id: 'nm', name: '명', abbreviation: 'NM' },
          { id: 'cnt', name: ' 명', abbreviation: 'CNT' },
          { id: 'bare', name: '명' },
          { id: 'nm2', name: '명', abbreviation: 'NM' },
          { id: 'long', name: '명', abbreviation: 'A'.repeat(101) },
        ],
      }),
    ]);
    const entry = index.names.get('명')!;
    expect(ids(entry.words)).toEqual(['nm', 'cnt', 'bare', 'nm2', 'long']);
    expect(entry.withoutAbbreviation).toBe(true);
    expect(entry.abbreviations).toEqual(
      new Map([
        [2, new Set(['NM'])],
        [3, new Set(['CNT'])],
      ]),
    );
    expect(index.words.get('long')).toEqual({ id: 'long', key: '명' });
  });

  test('a word or a term whose name is blank or too long keeps its id and matches nothing', () => {
    const index = buildIndex([
      dictionaryItem('a.yaml', {
        words: [
          { id: 'blank', name: '  ', abbreviation: 'B' },
          { id: 'long', name: '가'.repeat(101), abbreviation: 'L' },
          { id: 'raw', name: `${' '.repeat(400)}가`, abbreviation: 'R' },
        ],
        terms: [
          { id: 't', name: ' ', words: ['blank'] },
          { id: 'u', name: '가'.repeat(101) },
        ],
      }),
    ]);
    expect(index.words.get('blank')).toEqual({
      id: 'blank',
      abbreviation: 'B',
    });
    expect(index.words.get('raw')).toEqual({ id: 'raw', abbreviation: 'R' });
    expect(index.names.size).toBe(0);
    expect(index.longest).toBe(0);
    expect(index.terms.get('t')).toMatchObject({ physicalName: 'B' });
    expect(index.terms.get('t')).not.toHaveProperty('key');
    expect(index.groups.size).toBe(0);
  });

  test("a term's physical name: the written one, else the joined abbreviations when every word reads and has one, else none", () => {
    const index = buildIndex([
      dictionaryItem('a.yaml', {
        words: [
          { id: 'a', name: '가', abbreviation: 'A' },
          { id: 'b', name: '나', abbreviation: 'B' },
          { id: 'c', name: '다' },
        ],
        terms: [
          { id: 'written', name: '가나', words: ['a', 'b'], physicalName: 'W' },
          { id: 'joined', name: '가나', words: ['a', 'b', 'a'] },
          { id: 'bare', name: '가다', words: ['a', 'c'] },
          { id: 'gone', name: '가라', words: ['a', 'gone'] },
          { id: 'none', name: '가' },
          { id: 'string', name: '가', words: 'a' },
          { id: 'mixed', name: '가', words: ['a', 7] },
          { id: 'empty', name: '가', physicalName: '' },
        ],
      }),
    ]);
    const term = (id: string) => index.terms.get(id)!;
    expect(term('written')).toMatchObject({
      written: 'W',
      joined: 'A_B',
      physicalName: 'W',
      words: ['a', 'b'],
    });
    expect(term('joined')).toMatchObject({ physicalName: 'A_B_A' });
    expect(term('joined')).not.toHaveProperty('written');
    for (const id of ['bare', 'gone', 'none', 'string', 'mixed', 'empty']) {
      expect(term(id)).not.toHaveProperty('physicalName');
      expect(term(id)).not.toHaveProperty('joined');
    }
    expect(term('string')).not.toHaveProperty('words');
    expect(term('mixed')).not.toHaveProperty('words');
  });

  test('the name group: the terms of a name in order, each physical name with its domains, the unnamed ones, and the first term of each', () => {
    const index = buildIndex([
      dictionaryItem('a.yaml', {
        terms: [
          { id: 't1', name: '고객번호', physicalName: 'P', domain: 'd1' },
          { id: 't2', name: '고객 번호', physicalName: 'Q', domain: 'd2' },
          { id: 't3', name: '고객번호', physicalName: 'P', domain: 'd2' },
          { id: 't4', name: '고객번호', physicalName: 'P' },
          { id: 't5', name: '고객번호', domain: 'd3' },
          { id: 't6', name: '고객번호', physicalName: 'P', domain: 'd1' },
          { id: 'other', name: '주문번호', physicalName: 'P', domain: 'd9' },
        ],
      }),
    ]);
    const group = index.groups.get('고객번호')!;
    expect(ids(group.terms)).toEqual(['t1', 't2', 't3', 't4', 't5', 't6']);
    expect(group.all).toEqual({
      first: 't1',
      noDomain: 't4',
      domains: new Map([
        ['d1', 't1'],
        ['d2', 't2'],
        ['d3', 't5'],
      ]),
    });
    expect([...group.physical.keys()]).toEqual(['P', 'Q']);
    expect(group.physical.get('P')).toEqual({
      first: 't1',
      noDomain: 't4',
      domains: new Map([
        ['d1', 't1'],
        ['d2', 't3'],
      ]),
    });
    expect(group.physical.get('Q')).toEqual({
      first: 't2',
      domains: new Map([['d2', 't2']]),
    });
    expect(group.unnamed).toEqual({
      first: 't5',
      domains: new Map([['d3', 't5']]),
    });
    expect(index.groups.get('주문번호')!.unnamed).toBeUndefined();
  });

  test('the index work is at least the words, terms, domains and word cells, and twice the dictionary is at most 2.2 times the work', () => {
    const dictionary = (size: number): ModelItem<DictionaryData> => {
      const words: unknown[] = [];
      const terms: unknown[] = [];
      const domains: unknown[] = [];
      for (let i = 0; i < size; i += 1) {
        words.push({ id: `w${i}`, name: `단어${i}`, abbreviation: `W${i}` });
        terms.push({
          id: `t${i}`,
          name: `단어${i}`,
          words: [`w${i}`, `w${i}`],
        });
        domains.push({ id: `d${i}`, type: { base: 'integer' } });
      }
      return dictionaryItem('a.yaml', { words, terms, domains });
    };
    const cells = (size: number): number => {
      vi.mocked(noteWork).mockClear();
      buildIndex([dictionary(size)]);
      return (
        workByKind(
          vi.mocked(noteWork).mock.calls as unknown as [string, number][],
        ).get('dictionary-index') ?? 0
      );
    };
    const one = cells(1000);
    const two = cells(2000);
    // Words + terms + domains + the two word cells of each term.
    expect(one).toBeGreaterThanOrEqual(1000 * 5);
    expect(two).toBeGreaterThanOrEqual(2000 * 5);
    expect(two / one).toBeLessThanOrEqual(2.2);
  });

  test('an empty dictionary reports no work of any kind', () => {
    const zero = zeroDictionaryWork();
    vi.mocked(noteWork).mockImplementation(zero.note as typeof noteWork);
    buildIndex([]);
    buildIndex([dictionaryItem('a.yaml', {})]);
    indexOf(handModel());
    expect(zero.seen).toEqual([]);
    expect(vi.mocked(noteWork)).not.toHaveBeenCalled();
    vi.mocked(noteWork).mockReset();
  });
});

describe('사전 색인: 기억', () => {
  const item = (word: string) =>
    dictionaryItem(`${word}.yaml`, {
      words: [{ id: word, name: word, abbreviation: word.toUpperCase() }],
    });

  test('the index is built once for the same model, and once for another list of the same items', () => {
    const s = item('s');
    const a = item('a');
    const model = handModel({ dictionaries: [s, a] });
    const first = indexOf(model);
    expect(indexOf(model)).toBe(first);
    expect(built()).toBe(1);
    expect(indexOf(handModel({ dictionaries: [s, a] }))).toBe(first);
    expect(built()).toBe(1);
  });

  test('an item replaced by a new object builds the index again', () => {
    const s = item('s');
    const a = item('a');
    const first = indexOf(handModel({ dictionaries: [s, a] }));
    const again = indexOf(
      handModel({ dictionaries: [s, { file: a.file, data: a.data }] }),
    );
    expect(again).not.toBe(first);
    expect(built()).toBe(2);
    expect(ids(again.words.values())).toEqual(['s', 'a']);
  });

  test('three models with the same first item each get their own index, built once each', () => {
    const s = item('s');
    const a = item('a');
    const b = item('b');
    const models = [
      handModel({ dictionaries: [s, a] }),
      handModel({ dictionaries: [s, b] }),
      handModel({ dictionaries: [s] }),
      handModel({ dictionaries: [s, a, b] }),
      handModel({ dictionaries: [a, s] }),
    ];
    const expected = [
      ['s', 'a'],
      ['s', 'b'],
      ['s'],
      ['s', 'a', 'b'],
      ['a', 's'],
    ];
    for (let round = 0; round < 3; round += 1) {
      models.forEach((model, i) => {
        expect(ids(indexOf(model).words.values())).toEqual(expected[i]);
      });
    }
    expect(built()).toBe(models.length);
  });

  test('a list holding the same item twice is not the list with it once', () => {
    const s = item('s');
    const twice = indexOf(handModel({ dictionaries: [s, s] }));
    const once = indexOf(handModel({ dictionaries: [s] }));
    expect(twice).not.toBe(once);
    expect(built()).toBe(2);
  });

  test('models without dictionary items share one empty index and never build one with words', () => {
    const one = indexOf(handModel());
    const two = indexOf(handModel({ dictionaries: [] }));
    expect(one).toBe(two);
    expect(one.words.size).toBe(0);
    expect(Object.isFrozen(one)).toBe(true);
    expect(indexOf(null)).toBe(one);
    expect(indexOf({ dictionaries: 3 })).toBe(one);
  });

  test('a list with a value that is not an object is indexed each time', () => {
    const s = item('s');
    const model = { dictionaries: [s, 3] };
    const first = indexOf(model);
    indexOf(model);
    expect(built()).toBe(2);
    expect(ids(first.words.values())).toEqual(['s']);
  });

  test('no value of the index is a dictionary item object', () => {
    const items = [
      item('s'),
      dictionaryItem('t.yaml', {
        words: [{ id: 'a', name: '가', abbreviation: 'A' }],
        terms: [{ id: 't', name: '가', words: ['a'], domain: 'd' }],
        domains: [
          { id: 'd', type: { base: 'integer' }, physicalTypes: { x: 'y' } },
        ],
      }),
    ];
    const index: DictionaryIndex = indexOf(handModel({ dictionaries: items }));
    const held = new Set<unknown>(items);
    const seen = new Set<unknown>();
    const stack: unknown[] = [index];
    while (stack.length > 0) {
      const next = stack.pop();
      if (typeof next !== 'object' || next === null || seen.has(next)) continue;
      seen.add(next);
      expect(held.has(next)).toBe(false);
      if (next instanceof Map) {
        for (const [key, value] of next) stack.push(key, value);
      } else if (next instanceof Set) {
        for (const value of next) stack.push(value);
      } else {
        for (const value of Object.values(next)) stack.push(value);
      }
    }
    expect(seen.size).toBeGreaterThan(10);
  });
});
