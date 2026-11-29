import { describe, expect, test } from 'vitest';
import type { ReadonlyModel } from '../../model/types.js';
import { serializeModel } from '../../model/serialize.js';
import {
  departmentDictionary,
  dictionaryItem,
} from '../../testing/dictionary-models.js';
import { exampleModel, handModel } from '../../testing/editing.js';
import { namingFor } from './naming.js';

const EXAMPLE_WORDS = [
  { id: 'cust', name: '고객', abbreviation: 'CUST' },
  { id: 'no', name: '번호', abbreviation: 'NO' },
  { id: 'nm', name: '명', abbreviation: 'NM' },
];

const withData = (data: unknown): ReadonlyModel =>
  handModel({ dictionaries: [dictionaryItem('d.yaml', data)] });

const KEYS = ['candidates', 'status', 'truncated', 'unmatched'];

describe('이름의 기준', () => {
  test('the example: 고객번호 is its term, with or without the term given', async () => {
    const model = await exampleModel();
    const expected = {
      status: 'term',
      candidates: [
        {
          term: 'cust_no',
          words: ['cust', 'no'],
          physicalName: 'CUST_NO',
          domain: 'number',
        },
      ],
      truncated: false,
      unmatched: [],
    };
    expect(namingFor(model, { name: '고객번호' })).toEqual(expected);
    expect(namingFor(model, { name: '고객번호', term: 'cust_no' })).toEqual(
      expected,
    );
  });

  test('the example: the seven statuses, each with its four keys as the table of FR-05 says', async () => {
    const model = await exampleModel();
    const answers = {
      'unknown-term': namingFor(model, { name: '고객번호', term: 'nope' }),
      'term-name': namingFor(model, { name: '고객ID', term: 'cust_no' }),
      term: namingFor(model, { name: '고객번호' }),
      words: namingFor(model, { name: '주문명' }),
      unmatched: namingFor(model, { name: '상품명' }),
      blank: namingFor(model, { name: ' ' }),
      'too-long': namingFor(model, { name: '가'.repeat(101) }),
    };
    for (const [status, answer] of Object.entries(answers)) {
      expect(Object.keys(answer).sort()).toEqual(KEYS);
      expect(answer.status).toBe(status);
      expect(answer.truncated).toBe(false);
      if (status !== 'unmatched') expect(answer.unmatched).toEqual([]);
    }
    expect(answers['unknown-term'].candidates).toEqual([]);
    expect(answers['term-name'].candidates).toEqual([
      {
        term: 'cust_no',
        words: ['cust', 'no'],
        physicalName: 'CUST_NO',
        domain: 'number',
      },
    ]);
    expect(answers.words.candidates).toEqual([
      { words: ['ord', 'nm'], physicalName: 'ORD_NM' },
    ]);
    expect(answers.words.candidates[0]).not.toHaveProperty('domain');
    expect(answers.words.candidates[0]).not.toHaveProperty('term');
    expect(answers.unmatched).toEqual({
      status: 'unmatched',
      candidates: [],
      truncated: false,
      unmatched: ['상품'],
    });
    expect(answers.blank.candidates).toEqual([]);
    expect(answers['too-long'].candidates).toEqual([]);
  });

  test('the example: the physical name and domain of each of the nine attributes with a term come from its term', async () => {
    const model = await exampleModel();
    let count = 0;
    for (const entity of model.entities) {
      for (const attribute of entity.data.attributes) {
        if (attribute.term === undefined) continue;
        count += 1;
        const answer = namingFor(model, {
          name: attribute.name,
          term: attribute.term,
        });
        expect(answer.status).toBe('term');
        expect(answer.candidates).toHaveLength(1);
        expect(answer.candidates[0]!.physicalName).toBe(
          attribute.physical!.name,
        );
        expect(answer.candidates[0]!.domain).toBe(attribute.domain);
      }
    }
    expect(count).toBe(9);
  });

  test('a given term is the only basis: other terms of the name are not looked at, and no decomposition is', () => {
    const model = withData({
      words: EXAMPLE_WORDS,
      terms: [
        {
          id: 't1',
          name: '고객번호',
          physicalName: 'CUST_NO',
          domain: 'number',
        },
        {
          id: 't2',
          name: '고객번호',
          physicalName: 'CUSTOMER_ID',
          domain: 'code',
        },
        { id: 'other', name: '고객명', physicalName: 'CUST_NM' },
      ],
    });
    expect(namingFor(model, { name: '고객번호', term: 't2' })).toEqual({
      status: 'term',
      candidates: [
        { term: 't2', words: [], physicalName: 'CUSTOMER_ID', domain: 'code' },
      ],
      truncated: false,
      unmatched: [],
    });
    expect(namingFor(model, { name: '고객번호', term: 'other' })).toEqual({
      status: 'term-name',
      candidates: [{ term: 'other', words: [], physicalName: 'CUST_NM' }],
      truncated: false,
      unmatched: [],
    });
    expect(namingFor(model, { name: '고객번호' }).candidates).toEqual([
      { term: 't1', words: [], physicalName: 'CUST_NO', domain: 'number' },
      { term: 't2', words: [], physicalName: 'CUSTOMER_ID', domain: 'code' },
    ]);
    // The names are compared normalized.
    expect(namingFor(model, { name: ' 고객 번호', term: 't2' }).status).toBe(
      'term',
    );
    expect(
      namingFor(model, { name: '고객번호'.normalize('NFD'), term: 't2' })
        .status,
    ).toBe('term');
    // A term that is not a string is not given.
    expect(
      namingFor(model, { name: '고객번호', term: 5 as never }).candidates,
    ).toHaveLength(2);
  });

  test('a term given with a name that cannot be checked is term-name, or unknown-term; without the term it is blank or too-long', async () => {
    const model = withData({
      words: EXAMPLE_WORDS,
      terms: [
        { id: 't', name: '  ' },
        { id: 'cust_no', name: '고객번호', physicalName: 'CUST_NO' },
      ],
    });
    expect(namingFor(model, { name: '  ', term: 't' })).toEqual({
      status: 'term-name',
      candidates: [{ term: 't', words: [] }],
      truncated: false,
      unmatched: [],
    });
    for (const name of [`${' '.repeat(400)}가`, '가'.repeat(101)]) {
      expect(namingFor(model, { name, term: 'cust_no' })).toMatchObject({
        status: 'term-name',
        candidates: [{ term: 'cust_no' }],
      });
      expect(namingFor(model, { name, term: 'nope' }).status).toBe(
        'unknown-term',
      );
      expect(namingFor(model, { name }).status).toBe('too-long');
    }
    expect(namingFor(model, { name: ' ' }).status).toBe('blank');
    expect(namingFor(model, { name: 3 as never }).status).toBe('blank');
    expect(namingFor(model, { name: 3 as never, term: 'cust_no' }).status).toBe(
      'term-name',
    );
  });

  test('terms of one name: in dictionary order, the first 50, truncated past 50', () => {
    for (const count of [2, 50, 51]) {
      const terms: unknown[] = [];
      for (let i = 0; i < count; i += 1) {
        terms.push({ id: `t${i}`, name: '고객 번호', physicalName: `P${i}` });
      }
      const answer = namingFor(withData({ terms }), { name: '고객번호' });
      const expected: unknown[] = [];
      for (let i = 0; i < Math.min(count, 50); i += 1) {
        expected.push({ term: `t${i}`, words: [], physicalName: `P${i}` });
      }
      expect(answer).toEqual({
        status: 'term',
        candidates: expected,
        truncated: count > 50,
        unmatched: [],
      });
    }
  });

  test("a term's words and physical name as FR-03 reads them", () => {
    const model = withData({
      words: [
        { id: 'cust', name: '고객', abbreviation: 'CUST' },
        { id: 'no', name: '번호', abbreviation: 'NO' },
        { id: 'bare', name: '코드' },
      ],
      terms: [
        { id: 'string', name: '가', words: 'cust' },
        { id: 'seven', name: '나', words: ['cust', 7], physicalName: 'P' },
        { id: 'joined', name: '다', words: ['cust', 'no', 'cust'] },
        { id: 'gone', name: '라', words: ['cust', 'gone'] },
        { id: 'bare', name: '마', words: ['cust', 'bare'] },
        { id: 'empty', name: '바', words: ['cust'], physicalName: '' },
      ],
    });
    const only = (name: string) => namingFor(model, { name }).candidates[0];
    expect(only('가')).toEqual({ term: 'string', words: [] });
    expect(only('나')).toEqual({ term: 'seven', words: [], physicalName: 'P' });
    expect(only('다')).toEqual({
      term: 'joined',
      words: ['cust', 'no', 'cust'],
      physicalName: 'CUST_NO_CUST',
    });
    expect(only('라')).toEqual({ term: 'gone', words: ['cust', 'gone'] });
    expect(only('마')).toEqual({ term: 'bare', words: ['cust', 'bare'] });
    expect(only('바')).toEqual({
      term: 'empty',
      words: ['cust'],
      physicalName: 'CUST',
    });
  });

  test('a domain is given as written, even one that does not exist', () => {
    const model = withData({
      terms: [{ id: 't', name: '가', physicalName: 'P', domain: 'gone' }],
    });
    expect(namingFor(model, { name: '가' }).candidates).toEqual([
      { term: 't', words: [], physicalName: 'P', domain: 'gone' },
    ]);
  });

  test('a term of the name hides the decompositions', () => {
    const model = handModel({
      dictionaries: [
        departmentDictionary(),
        dictionaryItem('t.yaml', {
          terms: [{ id: 'head', name: '부서장', physicalName: 'DEPT_HEAD' }],
        }),
      ],
    });
    expect(namingFor(model, { name: '부서장' })).toEqual({
      status: 'term',
      candidates: [{ term: 'head', words: [], physicalName: 'DEPT_HEAD' }],
      truncated: false,
      unmatched: [],
    });
    expect(namingFor(model, { name: '부서장명' })).toMatchObject({
      status: 'words',
      candidates: [
        { physicalName: 'DEPT_HEAD_NM' },
        { physicalName: 'DEPT_HEAD_CNT' },
        { physicalName: 'SUB_CHIEF_NM' },
        { physicalName: 'SUB_CHIEF_CNT' },
      ],
    });
  });

  test('the answer is detached: changing it changes neither the model nor the next answer', async () => {
    const model = await exampleModel();
    const before = serializeModel(model);
    for (const of of [
      { name: '고객번호' },
      { name: '고객번호', term: 'cust_no' },
      { name: '고객ID', term: 'cust_no' },
      { name: '주문명' },
      { name: '상품명' },
    ]) {
      const first = namingFor(model, of);
      const copy = structuredClone(first);
      for (const candidate of first.candidates) {
        candidate.words.push('x');
        candidate.physicalName = 'CHANGED';
        candidate.domain = 'changed';
      }
      first.candidates.push({ words: [] });
      first.unmatched.push('x');
      expect(namingFor(model, of)).toEqual(copy);
    }
    expect(serializeModel(model)).toEqual(before);
    expect(model.dictionaries[0]!.data.terms![0]!.words).toEqual([
      'cust',
      'no',
    ]);
  });

  test('a value that is not plain does not throw', () => {
    const model = withData({ words: EXAMPLE_WORDS });
    for (const of of [null, 3, {}, { name: {} }, { term: null }]) {
      expect(namingFor(model, of as never)).toEqual({
        status: 'blank',
        candidates: [],
        truncated: false,
        unmatched: [],
      });
    }
    expect(namingFor(null as never, { name: '고객' }).status).toBe('unmatched');
    expect(namingFor(null as never, { name: '고객', term: 't' }).status).toBe(
      'unknown-term',
    );
  });
});
