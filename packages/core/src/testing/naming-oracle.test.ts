import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import type { Model } from '../model/types.js';
import { departmentDictionary, dictionaryItem } from './dictionary-models.js';
import { entityItem, handModel } from './editing.js';
import { oracleJudge, oracleTermChecks } from './naming-oracle.js';

const EXAMPLE_WORDS = [
  { id: 'cust', name: '고객', abbreviation: 'CUST' },
  { id: 'no', name: '번호', abbreviation: 'NO' },
];

const model = (dictionary: unknown, attributes: unknown[]): Model =>
  handModel({
    dictionaries: [dictionaryItem('d.yaml', dictionary)],
    entities: [entityItem('e', { attributes: attributes as never })],
  });

const judged = (m: Model) =>
  oracleJudge(m).map(({ outcome, kinds }) => ({ outcome, kinds }));

const attribute = (name: string, physical?: string, extra = {}) => ({
  id: `a${physical ?? ''}`,
  name,
  ...(physical === undefined ? {} : { physical: { name: physical } }),
  ...extra,
});

describe('준수 판정의 참조', () => {
  test('the same candidate: the physical name and the domain must fit one term', () => {
    const terms = [
      { id: 't1', name: '고객번호', physicalName: 'CUST_NO', domain: 'number' },
      {
        id: 't2',
        name: '고객번호',
        physicalName: 'CUSTOMER_ID',
        domain: 'code',
      },
    ];
    expect(
      judged(
        model({ terms }, [
          attribute('고객번호', 'CUST_NO', { domain: 'code' }),
          attribute('고객번호', 'CUSTOMER_ID', { domain: 'code' }),
        ]),
      ),
    ).toEqual([
      { outcome: 'violation', kinds: ['domain'] },
      { outcome: 'compliant', kinds: [] },
    ]);
  });

  test('a written term is the only basis', () => {
    const terms = [
      { id: 't1', name: '고객번호', physicalName: 'CUST_NO', domain: 'number' },
      {
        id: 't2',
        name: '고객번호',
        physicalName: 'CUSTOMER_ID',
        domain: 'code',
      },
    ];
    expect(
      judged(
        model({ terms }, [
          attribute('고객번호', 'CUSTOMER_ID', { domain: 'code', term: 't1' }),
          attribute('고객번호', 'CUSTOMER_ID', { domain: 'code', term: 't2' }),
          attribute('고객ID', 'CUSTOMER_ID', { term: 't2' }),
          attribute('고객번호', 'CUSTOMER_ID', { term: 'nope' }),
        ]),
      ),
    ).toEqual([
      { outcome: 'violation', kinds: ['abbreviation', 'domain'] },
      { outcome: 'compliant', kinds: [] },
      { outcome: 'violation', kinds: ['term'] },
      { outcome: 'violation', kinds: ['term'] },
    ]);
  });

  test('mixed candidates: words with and without abbreviations, terms with and without a physical name', () => {
    const department = departmentDictionary().data as { words: unknown[] };
    const withBare = {
      words: [...department.words, { id: 'bare', name: '부서장' }],
    };
    expect(
      judged(
        model(withBare, [
          attribute('부서장', 'DEPT_HEAD'),
          attribute('부서장', 'X'),
        ]),
      ),
    ).toEqual([
      { outcome: 'compliant', kinds: [] },
      { outcome: 'unassessable', kinds: ['unassessable'] },
    ]);
    expect(judged(model(department, [attribute('부서장', 'X')]))).toEqual([
      { outcome: 'violation', kinds: ['abbreviation'] },
    ]);
    const terms = [
      { id: 't1', name: '고객번호', physicalName: 'CUST_NO', domain: 'number' },
      { id: 't2', name: '고객번호', domain: 'code' },
    ];
    expect(
      judged(
        model({ terms }, [
          attribute('고객번호', 'CUST_NO', { domain: 'number' }),
          attribute('고객번호', 'X', { domain: 'code' }),
          attribute('고객번호', 'X', { domain: 'number' }),
        ]),
      ),
    ).toEqual([
      { outcome: 'compliant', kinds: [] },
      { outcome: 'unassessable', kinds: ['unassessable'] },
      { outcome: 'violation', kinds: ['domain'] },
    ]);
  });

  test('abbreviations are taken as written: A_ and _B make A___B', () => {
    const words = [
      { id: 'a', name: '가', abbreviation: 'A_' },
      { id: 'b', name: '나', abbreviation: '_B' },
    ];
    expect(
      judged(
        model({ words }, [
          attribute('가나', 'A___B'),
          attribute('가나', 'A_B'),
          attribute('가나', 'A__B'),
        ]),
      ),
    ).toEqual([
      { outcome: 'compliant', kinds: [] },
      { outcome: 'violation', kinds: ['abbreviation'] },
      { outcome: 'violation', kinds: ['abbreviation'] },
    ]);
  });

  test('the targets: a non-rolename migrated attribute is left out, a logical scope needs no physical name', () => {
    const m = handModel({
      dictionaries: [dictionaryItem('d.yaml', { words: EXAMPLE_WORDS })],
      entities: [
        entityItem('e', {
          scope: 'logical',
          attributes: [
            attribute('고객번호'),
            attribute('고객번호', undefined, {
              migratedFrom: [{ relationship: 'r', attribute: 'a' }],
            }),
            attribute('고객번호', 'X', {
              rolenamed: true,
              scope: 'physical',
              migratedFrom: [{ relationship: 'r', attribute: 'a' }],
            }),
          ] as never,
        }),
      ],
    });
    expect(oracleJudge(m)).toEqual([
      { file: 'entities/e.yaml', index: 0, outcome: 'compliant', kinds: [] },
      {
        file: 'entities/e.yaml',
        index: 2,
        outcome: 'violation',
        kinds: ['abbreviation'],
      },
    ]);
  });

  test('the term check: a written physical name that its words do not give', () => {
    const m = model(
      {
        words: [
          { id: 'cust', name: '고객', abbreviation: 'CUSTOMER' },
          ...EXAMPLE_WORDS.slice(1),
        ],
        terms: [
          {
            id: 'cust_no',
            name: '고객번호',
            words: ['cust', 'no'],
            physicalName: 'CUST_NO',
          },
          { id: 'ok', name: '번호', words: ['no'], physicalName: 'NO' },
          { id: 'gone', name: '번', words: ['gone'], physicalName: 'X' },
        ],
      },
      [],
    );
    expect(oracleTermChecks(m)).toEqual([{ file: 'd.yaml', index: 0 }]);
  });

  test('the reference imports types only from the product code, and nothing from the other reference', () => {
    const text = readFileSync(
      new URL('./naming-oracle.ts', import.meta.url),
      'utf8',
    );
    const imports = text
      .split('\n')
      .filter(
        (line) => /^\s*import\b/.test(line) || /\bfrom\s+['"]/.test(line),
      );
    expect(imports.length).toBeGreaterThan(0);
    for (const line of imports) {
      expect(line).toMatch(/^import type /);
      expect(line).not.toMatch(/naive-decompose/);
    }
    expect(text).not.toMatch(/\bimport\s*\(/);
    expect(text).not.toMatch(/\brequire\s*\(/);
  });
});
