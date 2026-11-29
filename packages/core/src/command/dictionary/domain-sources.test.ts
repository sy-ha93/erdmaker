import { beforeEach, describe, expect, test, vi } from 'vitest';
import { dictionaryItem } from '../../testing/dictionary-models.js';
import { workByKind } from '../../testing/dictionary-work.js';
import { noteWork } from '../work.js';
import { buildIndex } from './dictionary-index.js';

vi.mock('../work.js', () => ({ noteWork: vi.fn() }));

beforeEach(() => {
  vi.mocked(noteWork).mockClear();
});

describe('NULL, 기본값, 주석, 글자: 색인의 도메인 출처', () => {
  test('each domain id maps to its default, its dictionary file and its place in domains', () => {
    const index = buildIndex([
      dictionaryItem('dictionary/a.yaml', {
        domains: [
          { id: 'text', type: { base: 'string' }, default: "it's" },
          { id: 'count', type: { base: 'integer' }, default: 3 },
          { id: 'flag', type: { base: 'boolean' }, default: false },
          {
            id: 'stamp',
            type: { base: 'datetime' },
            default: { expression: 'CURRENT_TIMESTAMP' },
          },
          { id: 'plain', type: { base: 'date' } },
        ],
      }),
    ]);
    expect(index.domainSources).toEqual(
      new Map([
        ['text', { default: "it's", file: 'dictionary/a.yaml', index: 0 }],
        ['count', { default: 3, file: 'dictionary/a.yaml', index: 1 }],
        ['flag', { default: false, file: 'dictionary/a.yaml', index: 2 }],
        [
          'stamp',
          {
            default: { expression: 'CURRENT_TIMESTAMP' },
            file: 'dictionary/a.yaml',
            index: 3,
          },
        ],
        ['plain', { file: 'dictionary/a.yaml', index: 4 }],
      ]),
    );
    expect(Object.hasOwn(index.domainSources.get('plain')!, 'default')).toBe(
      false,
    );
  });

  test('with two dictionary files, each domain has its own file and place; the first of an id is kept', () => {
    const index = buildIndex([
      dictionaryItem('dictionary/a.yaml', {
        domains: [
          3,
          { name: 'no id' },
          { id: 'd', default: 'first' },
          { id: 'd', default: 'same file, later' },
        ],
      }),
      dictionaryItem('dictionary/b.yaml', {
        domains: [
          { id: 'e', default: 1.5 },
          { id: 'd', default: 'other file, later' },
        ],
      }),
    ]);
    expect(index.domainSources).toEqual(
      new Map([
        ['d', { default: 'first', file: 'dictionary/a.yaml', index: 2 }],
        ['e', { default: 1.5, file: 'dictionary/b.yaml', index: 0 }],
      ]),
    );
  });

  test.each([
    ['null', null],
    ['an array', ['x']],
    ['an empty expression', { expression: '' }],
    ['an expression that is not text', { expression: 3 }],
    ['an expression with another key', { expression: 'x', other: 1 }],
    ['an object without expression', { value: 'x' }],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['an integer that is not safe', 2 ** 53],
  ])(
    'a default that is not a defaultValue of the format is no default: %s',
    (_, value) => {
      const index = buildIndex([
        dictionaryItem('dictionary/a.yaml', {
          domains: [{ id: 'd', type: { base: 'string' }, default: value }],
        }),
      ]);
      expect(index.domainSources).toEqual(
        new Map([['d', { file: 'dictionary/a.yaml', index: 0 }]]),
      );
      expect(Object.hasOwn(index.domainSources.get('d')!, 'default')).toBe(
        false,
      );
    },
  );

  test('a default behind a getter is not read, and an expression is a copy', () => {
    const expression = { expression: 'now()' };
    const withGetter = { id: 'g' };
    Object.defineProperty(withGetter, 'default', {
      enumerable: true,
      get: () => {
        throw new Error('read');
      },
    });
    const index = buildIndex([
      dictionaryItem('dictionary/a.yaml', {
        domains: [withGetter, { id: 'e', default: expression }],
      }),
    ]);
    expect(index.domainSources.get('g')).toEqual({
      file: 'dictionary/a.yaml',
      index: 0,
    });
    const source = index.domainSources.get('e')!;
    expect(source.default).toEqual({ expression: 'now()' });
    expect(source.default).not.toBe(expression);
  });

  test('the domain entries of the index keep their shape: id, type and physicalTypes only', () => {
    const index = buildIndex([
      dictionaryItem('dictionary/a.yaml', {
        domains: [
          {
            id: 'd',
            type: { base: 'integer' },
            physicalTypes: { postgresql: 'bigint' },
            default: 1,
          },
        ],
      }),
    ]);
    expect(index.domains.get('d')).toEqual({
      id: 'd',
      type: { base: 'integer' },
      physicalTypes: { postgresql: 'bigint' },
    });
  });

  test('building the index takes the same cells as before: one per entry and per word cell of a term', () => {
    buildIndex([
      dictionaryItem('dictionary/a.yaml', {
        words: [{ id: 'w', name: '가', abbreviation: 'GA' }],
        domains: [
          { id: 'd1', default: 'x' },
          { id: 'd2', default: { expression: 'now()' } },
          { id: 'd1', default: 2 },
        ],
        terms: [{ id: 't', name: '가', words: ['w'] }],
      }),
      dictionaryItem('dictionary/b.yaml', {
        domains: [{ id: 'd3', default: true }],
      }),
    ]);
    // 1 word + 3 domains + 1 term + 1 word cell of it + 1 domain of b.yaml.
    expect(
      workByKind(vi.mocked(noteWork).mock.calls).get('dictionary-index'),
    ).toBe(7);
  });

  test('an index without dictionaries has no domain sources', () => {
    expect(buildIndex([]).domainSources).toEqual(new Map());
  });
});
