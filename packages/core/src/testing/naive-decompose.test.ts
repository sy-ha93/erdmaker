import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { departmentDictionary, dictionaryItem } from './dictionary-models.js';
import { handModel } from './editing.js';
import { naiveDecompose } from './naive-decompose.js';

const EXAMPLE_WORDS = [
  { id: 'cust', name: '고객', abbreviation: 'CUST' },
  { id: 'ord', name: '주문', abbreviation: 'ORD' },
  { id: 'no', name: '번호', abbreviation: 'NO' },
  { id: 'nm', name: '명', abbreviation: 'NM' },
  { id: 'dtm', name: '일시', abbreviation: 'DTM' },
];

const withWords = (words: unknown[]) =>
  handModel({ dictionaries: [dictionaryItem('d.yaml', { words })] });

describe('분해의 참조 구현', () => {
  test('the examples of the spec come out of the reference as written', () => {
    const department = handModel({ dictionaries: [departmentDictionary()] });
    expect(naiveDecompose(department, '부서장')).toEqual({
      status: 'matched',
      candidates: [
        { words: ['dept', 'head'], physicalName: 'DEPT_HEAD' },
        { words: ['sub', 'chief'], physicalName: 'SUB_CHIEF' },
      ],
      truncated: false,
      unmatched: [],
    });
    expect(naiveDecompose(department, '부서장명')).toMatchObject({
      status: 'matched',
      candidates: [
        { physicalName: 'DEPT_HEAD_NM' },
        { physicalName: 'DEPT_HEAD_CNT' },
        { physicalName: 'SUB_CHIEF_NM' },
        { physicalName: 'SUB_CHIEF_CNT' },
      ],
    });
    expect(naiveDecompose(department, '부서코드')).toEqual({
      status: 'matched',
      candidates: [{ words: ['dept', 'cd'] }],
      truncated: false,
      unmatched: [],
    });
    const greedy = withWords([
      { id: 'a', name: '가나' },
      { id: 'b', name: '가' },
      { id: 'c', name: '나다' },
    ]);
    expect(naiveDecompose(greedy, '가나다라')).toEqual({
      status: 'unmatched',
      candidates: [],
      truncated: false,
      unmatched: ['라'],
    });
    const example = withWords(EXAMPLE_WORDS);
    expect(naiveDecompose(example, '상위카테고리번호')).toMatchObject({
      status: 'unmatched',
      unmatched: ['상위카테고리'],
    });
    expect(naiveDecompose(example, '상품번호')).toMatchObject({
      unmatched: ['상품'],
    });
    expect(naiveDecompose(example, '고객유형코드')).toMatchObject({
      unmatched: ['유형코드'],
    });
    const tie = withWords([
      { id: 'a', name: '가나' },
      { id: 'b', name: '나다' },
    ]);
    expect(naiveDecompose(tie, '가나다')).toMatchObject({ unmatched: ['다'] });
    expect(naiveDecompose(example, '  ')).toMatchObject({ status: 'blank' });
    expect(naiveDecompose(example, 7)).toMatchObject({ status: 'blank' });
    expect(naiveDecompose(example, '가'.repeat(101))).toMatchObject({
      status: 'too-long',
    });
  });

  test('more than 2,000 decompositions or coverings is too-many', () => {
    const eight = withWords(
      Array.from({ length: 8 }, (_, i) => ({ id: `w${i}`, name: '가' })),
    );
    expect(naiveDecompose(eight, '가'.repeat(8))).toEqual({
      status: 'too-many',
    });
    // 8⁴ = 4,096 decompositions of 4 code points.
    expect(naiveDecompose(eight, '가'.repeat(4))).toEqual({
      status: 'too-many',
    });
    // 8³ = 512 is listed in full: the first 50, truncated.
    expect(naiveDecompose(eight, '가'.repeat(3))).toMatchObject({
      status: 'matched',
      truncated: true,
    });
  });

  test('the reference imports types only from the product code', () => {
    const text = readFileSync(
      new URL('./naive-decompose.ts', import.meta.url),
      'utf8',
    );
    const imports = text
      .split('\n')
      .filter(
        (line) => /^\s*import\b/.test(line) || /\bfrom\s+['"]/.test(line),
      );
    expect(imports.length).toBeGreaterThan(0);
    for (const line of imports) expect(line).toMatch(/^import type /);
    expect(text).not.toMatch(/\bimport\s*\(/);
    expect(text).not.toMatch(/\brequire\s*\(/);
  });
});
