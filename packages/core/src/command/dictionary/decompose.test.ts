import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { ReadonlyModel } from '../../model/types.js';
import { serializeModel } from '../../model/serialize.js';
import {
  departmentDictionary,
  dictionaryItem,
} from '../../testing/dictionary-models.js';
import { workByKind } from '../../testing/dictionary-work.js';
import { exampleModel, handModel } from '../../testing/editing.js';
import { noteWork } from '../work.js';
import { decomposeTerm } from './naming.js';

vi.mock('../work.js', () => ({ noteWork: vi.fn() }));

beforeEach(() => {
  vi.mocked(noteWork).mockClear();
});

const withWords = (words: unknown[]): ReadonlyModel =>
  handModel({ dictionaries: [dictionaryItem('d.yaml', { words })] });

const department = (): ReadonlyModel =>
  handModel({ dictionaries: [departmentDictionary()] });

const unmatched = (list: string[]) => ({
  status: 'unmatched',
  candidates: [],
  truncated: false,
  unmatched: list,
});

describe('분해', () => {
  test('the example: each of the four term names is one candidate with the words and the physical name of the term', async () => {
    const model = await exampleModel();
    const terms = model.dictionaries[0]!.data.terms!;
    expect(terms).toHaveLength(4);
    for (const term of terms) {
      expect(decomposeTerm(model, term.name)).toEqual({
        status: 'matched',
        candidates: [{ words: term.words, physicalName: term.physicalName }],
        truncated: false,
        unmatched: [],
      });
    }
    expect(decomposeTerm(model, '고객번호').candidates).toEqual([
      { words: ['cust', 'no'], physicalName: 'CUST_NO' },
    ]);
  });

  test('the example: the parts no word covers', async () => {
    const model = await exampleModel();
    expect(decomposeTerm(model, '상품번호')).toEqual(unmatched(['상품']));
    expect(decomposeTerm(model, '상위카테고리번호')).toEqual(
      unmatched(['상위카테고리']),
    );
    expect(decomposeTerm(model, '고객유형코드')).toEqual(
      unmatched(['유형코드']),
    );
  });

  test('the department dictionary: every decomposition, the longer word first at each place', () => {
    const model = department();
    expect(decomposeTerm(model, '부서장')).toEqual({
      status: 'matched',
      candidates: [
        { words: ['dept', 'head'], physicalName: 'DEPT_HEAD' },
        { words: ['sub', 'chief'], physicalName: 'SUB_CHIEF' },
      ],
      truncated: false,
      unmatched: [],
    });
    expect(decomposeTerm(model, '부서장명')).toEqual({
      status: 'matched',
      candidates: [
        { words: ['dept', 'head', 'nm'], physicalName: 'DEPT_HEAD_NM' },
        { words: ['dept', 'head', 'cnt'], physicalName: 'DEPT_HEAD_CNT' },
        { words: ['sub', 'chief', 'nm'], physicalName: 'SUB_CHIEF_NM' },
        { words: ['sub', 'chief', 'cnt'], physicalName: 'SUB_CHIEF_CNT' },
      ],
      truncated: false,
      unmatched: [],
    });
    const plain = decomposeTerm(model, '부서장');
    expect(decomposeTerm(model, '부 서장')).toEqual(plain);
    expect(decomposeTerm(model, '부서장'.normalize('NFD'))).toEqual(plain);
    expect(decomposeTerm(model, '부서코드')).toEqual({
      status: 'matched',
      candidates: [{ words: ['dept', 'cd'] }],
      truncated: false,
      unmatched: [],
    });
    expect(decomposeTerm(model, '부서코드').candidates[0]).not.toHaveProperty(
      'physicalName',
    );
    expect(decomposeTerm(model, '부서장님')).toEqual(unmatched(['님']));
  });

  test('a word earlier in dictionary order comes first among words of the same name, and the longer word first', () => {
    const model = withWords([
      { id: 'short', name: '가', abbreviation: 'S' },
      { id: 'second', name: '가나', abbreviation: 'Y' },
      { id: 'n', name: '나', abbreviation: 'N' },
      { id: 'first', name: '가나', abbreviation: 'X' },
    ]);
    expect(decomposeTerm(model, '가나').candidates).toEqual([
      { words: ['second'], physicalName: 'Y' },
      { words: ['first'], physicalName: 'X' },
      { words: ['short', 'n'], physicalName: 'S_N' },
    ]);
  });

  test('the order is depth first: a longer first word comes first even when its decomposition has more words', () => {
    const model = withWords([
      { id: 'ab', name: '가나', abbreviation: 'AB' },
      { id: 'a', name: '가', abbreviation: 'A' },
      { id: 'c', name: '다', abbreviation: 'C' },
      { id: 'd', name: '라', abbreviation: 'D' },
      { id: 'bcd', name: '나다라', abbreviation: 'BCD' },
    ]);
    expect(decomposeTerm(model, '가나다라').candidates).toEqual([
      { words: ['ab', 'c', 'd'], physicalName: 'AB_C_D' },
      { words: ['a', 'bcd'], physicalName: 'A_BCD' },
    ]);
  });

  test('case is kept: a word matches only its own case; astral code points are one place each', () => {
    const model = withWords([
      { id: 'ab', name: 'Ab', abbreviation: 'AB' },
      { id: 'astral', name: '𝐀', abbreviation: 'X' },
      { id: 'b', name: 'b', abbreviation: 'B' },
    ]);
    expect(decomposeTerm(model, 'ab')).toEqual(unmatched(['a']));
    expect(decomposeTerm(model, 'Ab').candidates).toEqual([
      { words: ['ab'], physicalName: 'AB' },
    ]);
    expect(decomposeTerm(model, '𝐀b').candidates).toEqual([
      { words: ['astral', 'b'], physicalName: 'X_B' },
    ]);
    expect(decomposeTerm(model, 'b𝐀가𝐀')).toEqual(unmatched(['가']));
    expect(decomposeTerm(model, '가𝐀나')).toEqual(unmatched(['가', '나']));
  });

  test('the unmatched parts are those of the cover with the fewest unmatched code points, then the fewest pieces', () => {
    // Taking the longest word first would leave 다 unmatched too.
    const greedy = withWords([
      { id: 'a', name: '가나' },
      { id: 'b', name: '가' },
      { id: 'c', name: '나다' },
    ]);
    expect(decomposeTerm(greedy, '가나다라')).toEqual(unmatched(['라']));
    // A tie: at the first place they differ, the word comes before the unmatched code point.
    const tie = withWords([
      { id: 'a', name: '가나' },
      { id: 'b', name: '나다' },
    ]);
    expect(decomposeTerm(tie, '가나다')).toEqual(unmatched(['다']));
    // A tie between words: the longer first (가나 + 다, not 가 + 나다 with the unmatched 다…).
    const longer = withWords([
      { id: 'a', name: '가나' },
      { id: 'b', name: '가' },
      { id: 'c', name: '다라' },
    ]);
    expect(decomposeTerm(longer, '가나마다라')).toEqual(unmatched(['마']));
    expect(decomposeTerm(longer, '가X나')).toEqual(unmatched(['X나']));
    // Fewer pieces: 가나 + 다 over 가 + 나 + 다 (one unmatched code point each).
    const pieces = withWords([
      { id: 'a', name: '가나' },
      { id: 'b', name: '가' },
      { id: 'c', name: '나' },
      { id: 'd', name: '라' },
    ]);
    expect(decomposeTerm(pieces, '가나다라마')).toEqual(
      unmatched(['다', '마']),
    );
    // The same text can come twice; runs are joined.
    expect(decomposeTerm(pieces, 'X가YZ가X')).toEqual(
      unmatched(['X', 'YZ', 'X']),
    );
    expect(decomposeTerm(withWords([]), '가나')).toEqual(unmatched(['가나']));
    // Fewer pieces before the longer first word: 가 + 나다라마바 + 사 (3 pieces)
    // over 가나 + 다 + 라마 + 바사 (4 pieces), one unmatched code point each.
    const fewer = withWords([
      { id: 'a', name: '가' },
      { id: 'ab', name: '가나' },
      { id: 'long', name: '나다라마바' },
      { id: 'dm', name: '라마' },
      { id: 'bs', name: '바사' },
    ]);
    expect(decomposeTerm(fewer, '가나다라마바사')).toEqual(unmatched(['사']));
    // A tie in both counts: the longer word first at the first place two differ.
    const tied = withWords([
      { id: 'a', name: '가나' },
      { id: 'b', name: '나라가' },
      { id: 'c', name: '다나' },
      { id: 'd', name: '다' },
    ]);
    expect(decomposeTerm(tied, '나다나라가나다')).toEqual(
      unmatched(['나', '라']),
    );
  });

  test('a decomposition that only a word without an abbreviation makes has no physical name key', () => {
    const model = withWords([
      { id: 'a', name: '가', abbreviation: 'A' },
      { id: 'long', name: '나', abbreviation: 'B'.repeat(101) },
      { id: 'hundred', name: '다', abbreviation: 'C'.repeat(100) },
    ]);
    expect(decomposeTerm(model, '가나')).toEqual({
      status: 'matched',
      candidates: [{ words: ['a', 'long'] }],
      truncated: false,
      unmatched: [],
    });
    expect(decomposeTerm(model, '가다').candidates).toEqual([
      { words: ['a', 'hundred'], physicalName: `A_${'C'.repeat(100)}` },
    ]);
  });

  test('a blank name and names too long', () => {
    const model = withWords([{ id: 'a', name: '가', abbreviation: 'A' }]);
    const blank = {
      status: 'blank',
      candidates: [],
      truncated: false,
      unmatched: [],
    };
    const tooLong = { ...blank, status: 'too-long' };
    expect(decomposeTerm(model, ' \t ')).toEqual(blank);
    expect(decomposeTerm(model, '')).toEqual(blank);
    expect(decomposeTerm(model, '가'.repeat(101))).toEqual(tooLong);
    expect(decomposeTerm(model, '가'.repeat(100)).status).toBe('matched');
    expect(decomposeTerm(model, `${' '.repeat(400)}가`)).toEqual(tooLong);
    expect(decomposeTerm(model, `${' '.repeat(399)}가`).status).toBe('matched');
  });

  test('가 a hundred times with 가 (A) and 가가 (AA): 50 candidates, truncated, the first 가가 fifty times', () => {
    const model = withWords([
      { id: 'a', name: '가', abbreviation: 'A' },
      { id: 'aa', name: '가가', abbreviation: 'AA' },
    ]);
    const answer = decomposeTerm(model, '가'.repeat(100));
    expect(answer.status).toBe('matched');
    expect(answer.candidates).toHaveLength(50);
    expect(answer.truncated).toBe(true);
    expect(answer.candidates[0]).toEqual({
      words: Array(50).fill('aa'),
      physicalName: Array(50).fill('AA').join('_'),
    });
    expect(answer.candidates[1]!.words).toEqual([
      ...Array(49).fill('aa'),
      'a',
      'a',
    ]);
  });

  test('50 words of one name give 50 candidates, not truncated; 51 give 50, truncated; both in dictionary order', () => {
    for (const count of [49, 50, 51, 52]) {
      const words: unknown[] = [];
      for (let i = 0; i < count; i += 1) {
        words.push({ id: `w${i}`, name: '명', abbreviation: `A${i}` });
      }
      const answer = decomposeTerm(withWords(words), '명');
      const expected: { words: string[]; physicalName: string }[] = [];
      for (let i = 0; i < Math.min(count, 50); i += 1) {
        expected.push({ words: [`w${i}`], physicalName: `A${i}` });
      }
      expect(answer).toEqual({
        status: 'matched',
        candidates: expected,
        truncated: count > 50,
        unmatched: [],
      });
    }
  });

  test('every status has its four keys, empty as FR-04 says', () => {
    const model = department();
    for (const name of ['부서장', '부서장님', ' ', '가'.repeat(101)]) {
      const answer = decomposeTerm(model, name);
      expect(Object.keys(answer).sort()).toEqual([
        'candidates',
        'status',
        'truncated',
        'unmatched',
      ]);
      if (answer.status !== 'matched') {
        expect(answer.candidates).toEqual([]);
        expect(answer.truncated).toBe(false);
      }
      if (answer.status !== 'unmatched') expect(answer.unmatched).toEqual([]);
    }
  });

  test('of two words with one id, the first in dictionary order is the one', () => {
    const model = handModel({
      dictionaries: [
        dictionaryItem('a.yaml', {
          words: [{ id: 'nm', name: '명', abbreviation: 'NM' }],
        }),
        dictionaryItem('b.yaml', {
          words: [{ id: 'nm', name: '이름', abbreviation: 'NAME' }],
        }),
      ],
    });
    expect(decomposeTerm(model, '이름')).toEqual(unmatched(['이름']));
    expect(decomposeTerm(model, '명').candidates).toEqual([
      { words: ['nm'], physicalName: 'NM' },
    ]);
  });

  test('the answer is detached: changing it changes neither the model nor the next answer', () => {
    const model = department();
    const before = serializeModel(model as never);
    const first = decomposeTerm(model, '부서장');
    const copy = structuredClone(first);
    first.candidates[0]!.words.push('x');
    first.candidates[0]!.physicalName = 'CHANGED';
    first.candidates.pop();
    expect(decomposeTerm(model, '부서장')).toEqual(copy);
    const missed = decomposeTerm(model, '부서장님');
    missed.unmatched.push('x');
    expect(decomposeTerm(model, '부서장님').unmatched).toEqual(['님']);
    expect(serializeModel(model as never)).toEqual(before);
  });

  test('a name that is not a string and a model that is null do not throw', () => {
    const model = department();
    for (const name of [3, null, undefined, {}, ['부서']]) {
      expect(decomposeTerm(model, name as never)).toEqual({
        status: 'blank',
        candidates: [],
        truncated: false,
        unmatched: [],
      });
    }
    expect(decomposeTerm(null as never, '부서')).toEqual(unmatched(['부서']));
    expect(decomposeTerm(undefined as never, '부서').status).toBe('unmatched');
  });

  test('the work: the walk is at least the candidates and at most (candidates + 1) × n, the lookups at least n and at most n × min(n, W)', () => {
    const cases: [ReadonlyModel, string][] = [
      [department(), '부서장명'],
      [department(), '부서장님'],
      [
        withWords([
          { id: 'a', name: '가', abbreviation: 'A' },
          { id: 'aa', name: '가가', abbreviation: 'AA' },
        ]),
        '가'.repeat(100),
      ],
      [
        withWords([
          { id: 'a', name: '가', abbreviation: 'A' },
          { id: 'aa', name: '가가', abbreviation: 'AA' },
        ]),
        `${'가'.repeat(99)}나`,
      ],
      [
        withWords([{ id: 'long', name: '가나다라마', abbreviation: 'L' }]),
        '가나다',
      ],
      // 나가 first leads where the rest (39 가 and 다) is not covered by 가가 and
      // 가가가가: a walk that stepped there would take some 17,000 steps.
      [
        withWords([
          { id: 'na', name: '나가', abbreviation: 'NA' },
          { id: 'n', name: '나', abbreviation: 'N' },
          { id: 'aa', name: '가가', abbreviation: 'AA' },
          { id: 'aaaa', name: '가가가가', abbreviation: 'AAAA' },
          { id: 'd', name: '다', abbreviation: 'D' },
        ]),
        `나${'가'.repeat(40)}다`,
      ],
    ];
    for (const [model, name] of cases) {
      // n and W from the case's own data.
      const n = [...name].length;
      let longest = 0;
      for (const item of model.dictionaries) {
        for (const word of item.data.words ?? []) {
          longest = Math.max(longest, [...word.name].length);
        }
      }
      decomposeTerm(model, name); // the index is built here, then counted apart
      vi.mocked(noteWork).mockClear();
      const answer = decomposeTerm(model, name);
      const work = workByKind(
        vi.mocked(noteWork).mock.calls as unknown as [string, number][],
      );
      const candidates = answer.candidates.length;
      const walk = work.get('dictionary-walk') ?? 0;
      const lookups = work.get('dictionary-lookup') ?? 0;
      expect(work.get('dictionary-index')).toBeUndefined();
      expect(walk).toBeGreaterThanOrEqual(Math.max(candidates, 1));
      expect(walk).toBeLessThanOrEqual((candidates + 1) * n);
      expect(lookups).toBeGreaterThanOrEqual(n);
      expect(lookups).toBeLessThanOrEqual(n * Math.min(n, longest));
    }
  });

  test('a covered prefix of 99 code points and an uncovered last one: unmatched, and at most 400 cells', () => {
    const model = withWords([
      { id: 'a', name: '가', abbreviation: 'A' },
      { id: 'aa', name: '가가', abbreviation: 'AA' },
    ]);
    decomposeTerm(model, '가');
    vi.mocked(noteWork).mockClear();
    expect(decomposeTerm(model, `${'가'.repeat(99)}나`)).toEqual(
      unmatched(['나']),
    );
    let cells = 0;
    for (const [, count] of vi.mocked(noteWork).mock.calls) cells += count;
    expect(cells).toBeGreaterThanOrEqual(100);
    expect(cells).toBeLessThanOrEqual(400);
  });
});

describe('분해: 단계 3~4 리뷰 대응', () => {
  test('NFC before white space goes: a space between two jamo keeps them apart', () => {
    const model = withWords([{ id: 'ga', name: '가', abbreviation: 'GA' }]);
    // Joined first, then the space dropped: ᄀ and ᅡ never compose into 가.
    expect(decomposeTerm(model, 'ᄀ ᅡ')).toEqual(unmatched(['가']));
    expect(decomposeTerm(model, '가').status).toBe('matched');
  });
});
