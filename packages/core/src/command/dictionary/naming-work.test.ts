import { beforeEach, describe, expect, test, vi } from 'vitest';
import { serializeItem } from '../../model/serialize-item.js';
import type {
  DictionaryData,
  Model,
  ModelItem,
  ReadonlyModel,
} from '../../model/types.js';
import {
  bigDictionary,
  dictionaryItem,
  manifestNaming,
  namingModel,
  sameNameModel,
  STANDARD,
} from '../../testing/dictionary-models.js';
import { workByKind } from '../../testing/dictionary-work.js';
import { entityItem, exampleModel, handModel } from '../../testing/editing.js';
import { createEditor } from '../editor.js';
import { noteWork } from '../work.js';
import { buildIndex } from './dictionary-index.js';
import { followPhysicalName } from './follow.js';
import { checkNaming, decomposeTerm, namingFor } from './naming.js';

vi.mock('../work.js', () => ({ noteWork: vi.fn() }));
vi.mock('./follow.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./follow.js')>();
  return { ...actual, followPhysicalName: vi.fn(actual.followPhysicalName) };
});
vi.mock('./dictionary-index.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./dictionary-index.js')>();
  return { ...actual, buildIndex: vi.fn(actual.buildIndex) };
});
vi.mock('../../model/serialize-item.js', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../model/serialize-item.js')>();
  return { ...actual, serializeItem: vi.fn(actual.serializeItem) };
});

const clear = (): void => {
  vi.mocked(noteWork).mockClear();
  vi.mocked(followPhysicalName).mockClear();
  vi.mocked(buildIndex).mockClear();
  vi.mocked(serializeItem).mockClear();
};
beforeEach(clear);

/** The cells of each kind reported since the last `clear`. */
const work = (): Map<string, number> =>
  workByKind(vi.mocked(noteWork).mock.calls as unknown as [string, number][]);
const built = (): number => vi.mocked(buildIndex).mock.calls.length;
const followed = (): number => vi.mocked(followPhysicalName).mock.calls.length;

/** The cells of the dictionary kinds, the index's left out unless `withIndex`. */
function cellsOf(cells: Map<string, number>, withIndex = false): number {
  let sum = 0;
  for (const [kind, count] of cells) {
    if (!kind.startsWith('dictionary-')) continue;
    if (kind === 'dictionary-index' && !withIndex) continue;
    sum += count;
  }
  return sum;
}

/** The work of `run` once the index of `model` is built: the cells and the calls of the follow entry. */
function measure<T>(model: ReadonlyModel, run: () => T) {
  checkNaming(model); // the index is built here and kept
  clear();
  const result = run();
  return { result, cells: work(), calls: followed(), builds: built() };
}

const points = (text: string): number => [...text].length;

/** `words` words `단어<i>` (abbreviation `W<i>`), then `extra` words `낱말<i>` (`N<i>`), in one item. */
function wordDictionary(words: number, extra = 0): ModelItem<DictionaryData> {
  const list: Record<string, unknown>[] = [];
  for (let i = 0; i < words; i += 1) {
    list.push({ id: `w${i}`, name: `단어${i}`, abbreviation: `W${i}` });
  }
  for (let i = 0; i < extra; i += 1) {
    list.push({ id: `n${i}`, name: `낱말${i}`, abbreviation: `N${i}` });
  }
  return dictionaryItem(STANDARD, { words: list });
}

/** `count` attributes named `단어<i>단어<j>` with the physical name `W<i>_W<j>`, ten to an entity. */
function pairAttributes(count: number): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (let k = 0; k < count; k += 1) {
    const i = k % 1000;
    const j = (k * 7) % 1000;
    out.push({
      id: `a${k % 10}`,
      name: `단어${i}단어${j}`,
      physical: { name: `W${i}_W${j}` },
    });
  }
  return out;
}

/** A model of the dictionary items and `attributes`, `perEntity` to an entity. */
function modelOf(
  dictionaries: readonly ModelItem<DictionaryData>[],
  attributes: readonly Record<string, unknown>[],
  perEntity = 10,
): Model {
  const entities = [];
  for (let at = 0; at < attributes.length; at += perEntity) {
    entities.push(
      entityItem(`e${entities.length}`, {
        attributes: attributes.slice(at, at + perEntity) as never,
      }),
    );
  }
  return handModel({ dictionaries: [...dictionaries], entities });
}

interface Word {
  readonly name: string;
  readonly abbreviation: string;
}

/**
 * From the case's data, apart from the product: n, m, K (the most distinct
 * (word length, abbreviation length) pairs of the words that match at one
 * place of the name) and S, the states (i, j) with i < n that following
 * the physical name reaches from (0, 0): each spends its lookups and moves
 * there, at most 2K cells.
 */
function followCase(words: readonly Word[], name: string, physical: string) {
  const chars = [...name];
  const n = chars.length;
  const m = physical.length;
  const at = (i: number) =>
    words.filter((word) => {
      const length = points(word.name);
      return chars.slice(i, i + length).join('') === word.name;
    });
  let K = 0;
  for (let i = 0; i < n; i += 1) {
    const pairs = new Set(
      at(i).map((word) => `${points(word.name)} ${word.abbreviation.length}`),
    );
    K = Math.max(K, pairs.size);
  }
  const seen = new Set<string>(['0 0']);
  const pending: [number, number][] = [[0, 0]];
  while (pending.length > 0) {
    const [i, j] = pending.pop()!;
    for (const word of at(i)) {
      const a = word.abbreviation;
      if (physical.slice(j, j + a.length) !== a) continue;
      const end = i + points(word.name);
      if (end === n || physical[j + a.length] !== '_') continue;
      const key = `${end} ${j + a.length + 1}`;
      if (seen.has(key)) continue;
      seen.add(key);
      pending.push([end, j + a.length + 1]);
    }
  }
  return { n, m, K, S: seen.size, formula: (n + 1) * (m + 1) * Math.max(K, 1) };
}

describe('사전 일의 양', () => {
  describe('늘어남', () => {
    test('checkNaming over 1,000 and 2,000 attributes of 단어<i>단어<j>: at least a lookup per place, twice the work at most 2.2 times', () => {
      const dictionary = wordDictionary(1000);
      const runs = [1000, 2000].map((count) => {
        const attributes = pairAttributes(count);
        const model = modelOf([dictionary], attributes);
        const places = attributes.reduce(
          (sum, one) => sum + points(one.name as string),
          0,
        );
        const { result, cells, calls } = measure(model, () =>
          checkNaming(model),
        );
        expect(result.checked).toBe(count);
        expect(result.compliant).toBe(count);
        expect(calls).toBe(count);
        const without = cellsOf(cells);
        // A lookup at each place of each name, and a cell of following each.
        expect(cells.get('dictionary-lookup')).toBeGreaterThanOrEqual(places);
        expect(cells.get('dictionary-follow')).toBeGreaterThanOrEqual(count);
        // The walk to the one candidate steps on its two words.
        expect(cells.get('dictionary-walk')).toBeGreaterThanOrEqual(2 * count);
        expect(without).toBeGreaterThanOrEqual(places + count);
        return without;
      });
      expect(runs[1]! / runs[0]!).toBeGreaterThanOrEqual(2);
      expect(runs[1]! / runs[0]!).toBeLessThanOrEqual(2.2);
    });

    test('checkNaming with its index built: 1,000 and 2,000 attributes, twice the work at most 2.2 times', () => {
      const runs = [1000, 2000].map((count) => {
        // A new dictionary item each time: the index is built inside.
        const model = modelOf([wordDictionary(1000)], pairAttributes(count));
        clear();
        expect(checkNaming(model).checked).toBe(count);
        expect(built()).toBe(1);
        expect(work().get('dictionary-index')).toBe(1000);
        return cellsOf(work(), true);
      });
      expect(runs[0]).toBeGreaterThan(1000);
      expect(runs[1]! / runs[0]!).toBeLessThanOrEqual(2.2);
    });

    test('the index of 1,000 and 2,000 words: a cell per word at least, twice the words at most 2.2 times', () => {
      const runs = [1000, 2000].map((words) => {
        clear();
        expect(
          namingFor(modelOf([wordDictionary(words)], []), { name: '단어1' })
            .status,
        ).toBe('words');
        expect(built()).toBe(1);
        const cells = work().get('dictionary-index') ?? 0;
        expect(cells).toBeGreaterThanOrEqual(words);
        return cells;
      });
      expect(runs[1]! / runs[0]!).toBeLessThanOrEqual(2.2);
    });

    test('the index of a term dictionary: a cell per entry and per word cell at least, twice the size at most 2.2 times', () => {
      const runs = [
        [1000, 3000],
        [2000, 6000],
      ].map(([words, terms]) => {
        clear();
        const model = handModel({
          dictionaries: [bigDictionary(words!, terms!)],
        });
        expect(namingFor(model, { name: '단어1단어0' }).status).toBe('term');
        expect(built()).toBe(1);
        const cells = work().get('dictionary-index') ?? 0;
        // A cell each for the words, the terms, the one domain and the two word cells of each term.
        expect(cells).toBe(words! + terms! + 1 + 2 * terms!);
        return cells;
      });
      expect(runs[1]! / runs[0]!).toBeLessThanOrEqual(2.2);
    });
  });

  describe('사전만 늘림', () => {
    test('1,000 more words whose names match nowhere leave the work of checkNaming without the index the same', () => {
      const attributes = pairAttributes(1000);
      const runs = [0, 1000].map((extra) => {
        const model = modelOf([wordDictionary(1000, extra)], attributes);
        clear();
        checkNaming(model);
        const index = work().get('dictionary-index') ?? 0;
        const { result, cells } = measure(model, () => checkNaming(model));
        expect(result.compliant).toBe(1000);
        return { index, without: cellsOf(cells), cells };
      });
      expect(runs[0]!.without).toBeGreaterThan(0);
      expect(runs[1]!.without).toBe(runs[0]!.without);
      expect(runs[1]!.cells).toEqual(runs[0]!.cells);
      // The index did take the words in.
      expect(runs[1]!.index).toBe(runs[0]!.index + 1000);
    });
  });

  describe('색인의 기억', () => {
    test('namingFor twice builds the index once; not again after attribute.update; once again after word.update', async () => {
      const editor = createEditor(await exampleModel());
      expect(editor.issues).toEqual([]);
      clear();
      const first = namingFor(editor.model, { name: '고객번호' });
      const second = namingFor(editor.model, { name: '고객번호' });
      expect(second).toEqual(first);
      expect(built()).toBe(1);
      expect(work().get('dictionary-index')).toBeGreaterThan(0);

      expect(
        editor.execute({
          type: 'attribute.update',
          entity: 'order',
          id: 'ord_dtm',
          set: { definition: '바뀐 정의' },
        }).ok,
      ).toBe(true);
      clear();
      expect(namingFor(editor.model, { name: '고객번호' })).toEqual(first);
      expect(checkNaming(editor.model).checked).toBe(27);
      expect(built()).toBe(0);
      expect(work().get('dictionary-index')).toBeUndefined();

      expect(
        editor.execute({
          type: 'word.update',
          id: 'cust',
          set: { abbreviation: 'CUSTOMER' },
        }).ok,
      ).toBe(true);
      clear();
      expect(namingFor(editor.model, { name: '고객명' }).status).toBe('term');
      expect(checkNaming(editor.model).checked).toBe(27);
      expect(built()).toBe(1);
      expect(work().get('dictionary-index')).toBeGreaterThan(0);
    });

    test('a checkNaming of many attributes builds the index once', () => {
      const model = namingModel(20, 15, 100, 300);
      clear();
      expect(checkNaming(model).checked).toBe(300);
      expect(built()).toBe(1);
    });
  });

  describe('끝까지 덮이지 않는 접두', () => {
    test('가 99 times then 나, with 가 and 가가: unmatched 나, between 100 and 400 cells', () => {
      const model = modelOf(
        [
          dictionaryItem('d.yaml', {
            words: [
              { id: 'a', name: '가', abbreviation: 'A' },
              { id: 'aa', name: '가가', abbreviation: 'AA' },
            ],
          }),
        ],
        [],
      );
      clear();
      const result = decomposeTerm(model, `${'가'.repeat(99)}나`);
      expect(result).toEqual({
        status: 'unmatched',
        candidates: [],
        truncated: false,
        unmatched: ['나'],
      });
      const all = cellsOf(work(), true);
      // The one cover by pieces, walked once from the front.
      expect(work().get('dictionary-walk')).toBeGreaterThanOrEqual(1);
      expect(cellsOf(work())).toBeGreaterThanOrEqual(100);
      expect(all).toBeLessThanOrEqual(400);
    });
  });

  describe('따라가기', () => {
    /** The follow work of one attribute, its index built before. */
    function followOne(words: readonly Word[], name: string, physical: string) {
      const model = modelOf(
        [
          dictionaryItem('d.yaml', {
            words: words.map((word, at) => ({ id: `w${at}`, ...word })),
          }),
        ],
        [{ id: 'a', name, physical: { name: physical } }],
      );
      return measure(model, () => checkNaming(model));
    }

    test('one way: 가 a hundred times with 가 (A) and 가가 (AA)', () => {
      const words = [
        { name: '가', abbreviation: 'A' },
        { name: '가가', abbreviation: 'AA' },
      ];
      const name = '가'.repeat(100);
      const fits = Array(100).fill('A').join('_');
      for (const [physical, kinds] of [
        [fits, []],
        [`${fits}X`, ['abbreviation']],
      ] as const) {
        const { n, m, K, S, formula } = followCase(words, name, physical);
        expect({ n, m, K, S }).toEqual({
          n: 100,
          m: physical === fits ? 199 : 200,
          K: 2,
          S: 100,
        });
        expect(formula).toBe(physical === fits ? 40_400 : 40_602);
        const { result, cells, calls } = followOne(words, name, physical);
        expect(result.violations.map((one) => one.kind)).toEqual(kinds);
        expect(calls).toBe(1);
        const follow = cells.get('dictionary-follow') ?? 0;
        expect(follow).toBeGreaterThanOrEqual(n);
        expect(follow).toBeLessThanOrEqual(S * 2 * K);
        expect(follow).toBeLessThanOrEqual(formula);
        const lookups = cells.get('dictionary-lookup') ?? 0;
        expect(lookups).toBeGreaterThanOrEqual(n);
        // n × min(n, W) of FR-04 (W = 2), and the one lookup of the name.
        expect(lookups).toBeLessThanOrEqual(n * Math.min(n, 2) + 1);
        expect(cellsOf(cells)).toBeLessThanOrEqual(100_000);
      }
    });

    test('ways that meet: 가 thirty times with 가 (A) and 가가 (A_A)', () => {
      const words = [
        { name: '가', abbreviation: 'A' },
        { name: '가가', abbreviation: 'A_A' },
      ];
      const name = '가'.repeat(30);
      const fits = Array(30).fill('A').join('_');
      const last = `${fits.slice(0, -1)}B`;
      for (const [physical, kinds] of [
        [fits, []],
        [last, ['abbreviation']],
      ] as const) {
        const { n, m, K, S, formula } = followCase(words, name, physical);
        expect({ n, m, K, S }).toEqual({ n: 30, m: 59, K: 2, S: 30 });
        expect(formula).toBe(3_720);
        const { result, cells, calls } = followOne(words, name, physical);
        expect(result.violations.map((one) => one.kind)).toEqual(kinds);
        expect(calls).toBe(1);
        const follow = cells.get('dictionary-follow') ?? 0;
        expect(follow).toBeGreaterThanOrEqual(n);
        expect(follow).toBeLessThanOrEqual(S * 2 * K);
        expect(follow).toBeLessThanOrEqual(formula);
        expect(cellsOf(cells)).toBeLessThanOrEqual(100_000);
      }
    });

    test('homonyms: fifty words 가 of one abbreviation length are one pair; following stays within S × 2K', () => {
      const words: Word[] = [];
      for (let k = 0; k < 50; k += 1) {
        words.push({ name: '가', abbreviation: `A${k % 10}` });
      }
      const name = '가'.repeat(20);
      const physical = Array(20).fill('A9').join('_');
      const { n, K, S, formula } = followCase(words, name, physical);
      expect({ n, K, S }).toEqual({ n: 20, K: 1, S: 20 });
      const { result, cells, calls } = followOne(words, name, physical);
      expect(result.violations).toEqual([]);
      expect(calls).toBe(1);
      const follow = cells.get('dictionary-follow') ?? 0;
      expect(follow).toBeGreaterThanOrEqual(n);
      expect(follow).toBeLessThanOrEqual(S * 2 * K);
      expect(follow).toBeLessThanOrEqual(formula);
    });

    test('over 1,000 attributes the entry is called once for each target with a words basis, a scope that is not logical and a physical name, and never for the others', () => {
      const attributes: Record<string, unknown>[] = [];
      let expected = 0;
      for (let k = 0; k < 1000; k += 1) {
        const i = k % 1000;
        const j = (k * 3) % 1000;
        const shape = k % 6;
        const attribute: Record<string, unknown> = {
          id: `a${k % 10}`,
          name: shape === 4 ? `단어${i}모름` : `단어${i}단어${j}`,
        };
        if (shape !== 1)
          attribute.physical = { name: k % 12 < 6 ? `W${i}_W${j}` : 'X' };
        if (shape === 2) attribute.scope = 'logical';
        if (shape === 3) attribute.term = 'nope';
        if (shape === 5) {
          attribute.migratedFrom = [{ relationship: 'r', attribute: 'x' }];
        }
        if (shape === 0) expected += 1;
        attributes.push(attribute);
      }
      const model = modelOf([wordDictionary(1000)], attributes);
      const { calls, result } = measure(model, () => checkNaming(model));
      expect(expected).toBeGreaterThan(0);
      expect(calls).toBe(expected);
      // Shapes 0 to 4 are targets; the migrated one (5) is not.
      expect(result.checked + result.unassessable).toBe(1000 - 166);
    });
  });

  describe('이름이 같은 용어', () => {
    test('30,000 and 15,000 terms of one name: 15,000 attributes, the same work without the index, the index built once', () => {
      const runs = [30_000, 15_000].map((terms) => {
        const model = sameNameModel(terms, 15_000);
        clear();
        const first = checkNaming(model);
        expect(built()).toBe(1);
        // Every term once, not once per attribute.
        expect(work().get('dictionary-index')).toBe(terms);
        const { result, cells } = measure(model, () => checkNaming(model));
        expect(result).toEqual(first);
        expect(result.checked).toBe(15_000);
        expect(result.compliant).toBe(0);
        expect(result.violations).toHaveLength(15_000);
        for (const violation of result.violations) {
          expect(violation.kind).toBe('abbreviation');
          expect(violation.expected).toEqual({
            physicalNames: ['P0', 'P1', 'P2'],
            morePhysicalNames: terms - 3,
          });
        }
        return cellsOf(cells);
      });
      expect(runs[0]).toBeGreaterThanOrEqual(15_000);
      expect(runs[1]).toBe(runs[0]);
    });
  });

  describe('날것의 길이', () => {
    test('a million spaces and 가: too-long in at most 10 cells, no index built', () => {
      const model = handModel({ dictionaries: [wordDictionary(1000)] });
      const name = `${' '.repeat(1_000_000)}가`;
      clear();
      expect(decomposeTerm(model, name).status).toBe('too-long');
      expect(namingFor(model, { name }).status).toBe('too-long');
      expect(built()).toBe(0);
      expect(cellsOf(work(), true)).toBeLessThanOrEqual(10);
    });

    test('a word whose abbreviation is a million code units long gives no physical name', () => {
      const model = modelOf(
        [
          dictionaryItem('d.yaml', {
            words: [
              { id: 'a', name: '가', abbreviation: 'A'.repeat(1_000_000) },
            ],
          }),
        ],
        [{ id: 'x', name: '가', physical: { name: 'A'.repeat(1_000_000) } }],
      );
      expect(decomposeTerm(model, '가')).toEqual({
        status: 'matched',
        candidates: [{ words: ['a'] }],
        truncated: false,
        unmatched: [],
      });
      const report = checkNaming(model);
      expect(report.unassessable).toBe(1);
      expect(report.violations.map((one) => one.kind)).toEqual([
        'unassessable',
      ]);
    });
  });

  describe('명령', () => {
    test('word.update over n and 2n words: its target index looks at each word once, twice the words at most 2.2 times', () => {
      const runs = [1000, 2000].map((words) => {
        const editor = createEditor(
          handModel({
            manifest: manifestNaming(['dictionary']),
            dictionaries: [bigDictionary(words, 0)],
          }),
        );
        expect(editor.issues).toEqual([]);
        clear();
        const result = editor.execute({
          type: 'word.update',
          id: 'w7',
          set: { definition: '정의' },
        });
        expect(result.ok && result.issues).toEqual([]);
        const target = work().get('dictionary-target') ?? 0;
        expect(target).toBeGreaterThanOrEqual(words);
        return target;
      });
      expect(runs[1]! / runs[0]!).toBeLessThanOrEqual(2.2);
    });

    test('a batch of 100 word.update over n and 2n words looks at each word once, not once per command', () => {
      const runs = [1000, 2000].map((words) => {
        const editor = createEditor(
          handModel({
            manifest: manifestNaming(['dictionary']),
            dictionaries: [bigDictionary(words, 0)],
          }),
        );
        const commands = [];
        for (let k = 0; k < 100; k += 1) {
          commands.push({
            type: 'word.update',
            id: `w${k * 7}`,
            set: { definition: `정의 ${k}` },
          });
        }
        clear();
        const result = editor.execute({ type: 'batch', commands });
        expect(result.ok && result.issues).toEqual([]);
        const target = work().get('dictionary-target') ?? 0;
        expect(target).toBeGreaterThanOrEqual(words);
        expect(target).toBeLessThanOrEqual(2 * words);
        return target;
      });
      expect(runs[1]! / runs[0]!).toBeLessThanOrEqual(2.2);
    });

    test('a dictionary command serializes its dictionary file only, before and after; an entity command never serializes it', () => {
      const editor = createEditor(
        handModel({
          manifest: manifestNaming(['dictionary']),
          dictionaries: [bigDictionary(200, 600)],
          entities: namingModel(10, 15, 200, 600).entities,
        }),
      );
      expect(editor.issues).toEqual([]);
      clear();
      expect(
        editor.execute({
          type: 'word.update',
          id: 'w3',
          set: { definition: '정의' },
        }).ok,
      ).toBe(true);
      expect(vi.mocked(serializeItem).mock.calls.map(([file]) => file)).toEqual(
        [STANDARD, STANDARD],
      );
      clear();
      expect(
        editor.execute({
          type: 'attribute.update',
          entity: 'e3',
          id: 'a4',
          set: { definition: '정의' },
        }).ok,
      ).toBe(true);
      const files = vi.mocked(serializeItem).mock.calls.map(([file]) => file);
      expect(files).not.toContain(STANDARD);
      expect(work().get('dictionary-target')).toBeUndefined();
      expect(built()).toBe(0);
    });
  });
});
