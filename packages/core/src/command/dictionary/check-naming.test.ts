import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { loadModel } from '../../model/load.js';
import type {
  DictionaryData,
  Model,
  ModelItem,
  ReadonlyModel,
} from '../../model/types.js';
import { serializeModel } from '../../model/serialize.js';
import { createMemoryFileSystem } from '../../fs/memory.js';
import {
  departmentDictionary,
  dictionaryItem,
} from '../../testing/dictionary-models.js';
import { workByKind } from '../../testing/dictionary-work.js';
import {
  cachedExampleFiles,
  entityItem,
  exampleModel,
  handModel,
} from '../../testing/editing.js';
import { createEditor } from '../editor.js';
import { noteWork } from '../work.js';
import { followPhysicalName } from './follow.js';
import { checkNaming } from './naming.js';
import type { NamingReport, NamingViolation } from './types.js';

vi.mock('../work.js', () => ({ noteWork: vi.fn() }));
vi.mock('./follow.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./follow.js')>();
  return { ...actual, followPhysicalName: vi.fn(actual.followPhysicalName) };
});

beforeEach(() => {
  vi.mocked(noteWork).mockClear();
  vi.mocked(followPhysicalName).mockClear();
});

let example: Model;
let EXAMPLE: ModelItem<DictionaryData>;
beforeAll(async () => {
  example = await exampleModel();
  EXAMPLE = example.dictionaries[0]!;
});

const FILE = 'entities/e.yaml';

/** A model of the dictionary items and one entity `e` with these attributes. */
function modelOf(
  dictionaries: readonly ModelItem<DictionaryData>[],
  attributes: unknown[],
  entity: Record<string, unknown> = {},
): ReadonlyModel {
  return handModel({
    dictionaries: [...dictionaries],
    entities: [entityItem('e', { ...entity, attributes: attributes as never })],
  });
}

const terms = (list: unknown[], words: unknown[] = []) =>
  dictionaryItem('dictionary/t.yaml', { words, terms: list });

/** The base attribute of AC-09: complies with the example dictionary. */
const BASE = {
  id: 'a',
  name: '고객번호',
  domain: 'number',
  physical: { name: 'CUST_NO' },
};

const without = (key: string, value: Record<string, unknown>) => {
  const out = { ...value };
  delete out[key];
  return out;
};

/** Each attribute's outcome: its violation kinds, `[]` when it complies. */
function kindsByAttribute(report: NamingReport): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const violation of report.violations) {
    if (violation.attribute === undefined) continue;
    const key = `${violation.file} ${violation.attribute}`;
    out.set(key, [...(out.get(key) ?? []), violation.kind]);
  }
  return out;
}

const counts = (report: NamingReport) => ({
  checked: report.checked,
  compliant: report.compliant,
  unassessable: report.unassessable,
  rate: report.rate,
});

describe('준수 검사', () => {
  describe('예제', () => {
    test('27 checked, 4 comply, 23 violations all unknown-word, 14.8', () => {
      const report = checkNaming(example);
      expect(counts(report)).toEqual({
        checked: 27,
        compliant: 4,
        unassessable: 0,
        rate: 14.8,
      });
      expect(report.violations).toHaveLength(23);
      for (const violation of report.violations) {
        expect(violation.kind).toBe('unknown-word');
      }
      expect(report.violations[0]).toEqual({
        kind: 'unknown-word',
        severity: 'warning',
        file: 'entities/address.yaml',
        path: '/attributes/0/name',
        message:
          'attribute "addr_no": name "주소번호" has parts that are not dictionary words: "주소"',
        entity: 'address',
        attribute: 'addr_no',
        unmatched: ['주소'],
      });
      const order = report.violations.filter(
        (one) => one.file === 'entities/order.yaml',
      );
      expect(order.map((one) => one.attribute)).toEqual([
        'ship_addr_no',
        'bill_addr_no',
        'total_amt',
        'created_at',
      ]);
    });

    test('after word.create 상품 (PROD): 6 comply, 21 violations, 22.2', () => {
      const editor = createEditor(example);
      const result = editor.execute({
        type: 'word.create',
        name: '상품',
        abbreviation: 'PROD',
      });
      expect(result.ok).toBe(true);
      const report = checkNaming(editor.model);
      expect(counts(report)).toEqual({
        checked: 27,
        compliant: 6,
        unassessable: 0,
        rate: 22.2,
      });
      expect(report.violations).toHaveLength(21);
    });

    test('with positions, each violation has the line and column of its path', async () => {
      const loaded = await loadModel(
        createMemoryFileSystem(cachedExampleFiles()),
        '',
      );
      const report = checkNaming(loaded.model, loaded.positions);
      expect(report.violations).toHaveLength(23);
      for (const violation of report.violations) {
        const at = loaded.positions.get(violation.file)!.get(violation.path)!;
        expect(at).toBeDefined();
        expect({ line: violation.line, column: violation.column }).toEqual({
          line: at.line,
          column: at.column,
        });
      }
      expect(report.violations[0]).toMatchObject({ line: 7, column: 5 });
      // Without positions there are no keys for them.
      expect(checkNaming(loaded.model).violations[0]).not.toHaveProperty(
        'line',
      );
    });
  });

  describe('종류마다', () => {
    const check = (attribute: unknown) =>
      checkNaming(modelOf([EXAMPLE], [attribute]));

    test('the base attribute complies', () => {
      expect(counts(check(BASE))).toEqual({
        checked: 1,
        compliant: 1,
        unassessable: 0,
        rate: 100,
      });
      expect(check(BASE).violations).toEqual([]);
      expect(
        check({
          ...BASE,
          physical: { name: 'CUST_NO', types: { mysql: 'int' } },
        }).violations,
      ).toEqual([]);
    });

    test('another physical name: abbreviation on the physical name', () => {
      expect(
        check({ ...BASE, physical: { name: 'CUST_NUM' } }).violations,
      ).toEqual([
        {
          kind: 'abbreviation',
          severity: 'warning',
          file: FILE,
          path: '/attributes/0/physical/name',
          message:
            'attribute "a": physical name "CUST_NUM" is not the standard: "CUST_NO"',
          entity: 'e',
          attribute: 'a',
          term: 'cust_no',
          expected: { physicalNames: ['CUST_NO'], morePhysicalNames: 0 },
        },
      ]);
    });

    test('no physical name: abbreviation on the attribute', () => {
      expect(check(without('physical', BASE)).violations).toEqual([
        {
          kind: 'abbreviation',
          severity: 'warning',
          file: FILE,
          path: '/attributes/0',
          message:
            'attribute "a": no physical name; the standard is: "CUST_NO"',
          entity: 'e',
          attribute: 'a',
          term: 'cust_no',
          expected: { physicalNames: ['CUST_NO'], morePhysicalNames: 0 },
        },
      ]);
    });

    test('another domain, its own type, no type: domain', () => {
      const domain = (path: string, message: string): NamingViolation => ({
        kind: 'domain',
        severity: 'warning',
        file: FILE,
        path,
        message,
        entity: 'e',
        attribute: 'a',
        term: 'cust_no',
        expected: { domains: ['number'], moreDomains: 0 },
      });
      expect(check({ ...BASE, domain: 'code' }).violations).toEqual([
        domain(
          '/attributes/0/domain',
          'attribute "a": domain "code" is not the domain "number" of term "cust_no"',
        ),
      ]);
      expect(
        check({ ...without('domain', BASE), type: { base: 'integer' } })
          .violations,
      ).toEqual([
        domain(
          '/attributes/0/type',
          'attribute "a": its own type is not the domain "number" of term "cust_no"',
        ),
      ]);
      expect(check(without('domain', BASE)).violations).toEqual([
        domain(
          '/attributes/0',
          'attribute "a": no type; term "cust_no" has the domain "number"',
        ),
      ]);
    });

    test('both wrong: abbreviation, then domain', () => {
      const report = check({
        ...BASE,
        domain: 'code',
        physical: { name: 'X' },
      });
      expect(report.violations.map((one) => [one.kind, one.path])).toEqual([
        ['abbreviation', '/attributes/0/physical/name'],
        ['domain', '/attributes/0/domain'],
      ]);
      expect(counts(report)).toEqual({
        checked: 1,
        compliant: 0,
        unassessable: 0,
        rate: 0,
      });
    });

    test('a term whose name differs, and a term that does not exist: term alone', () => {
      expect(
        check({ ...BASE, name: '고객ID', term: 'cust_no' }).violations,
      ).toEqual([
        {
          kind: 'term',
          severity: 'warning',
          file: FILE,
          path: '/attributes/0/term',
          message:
            'attribute "a": name "고객ID" differs from the name of term "cust_no" ("고객번호")',
          entity: 'e',
          attribute: 'a',
          term: 'cust_no',
        },
      ]);
      expect(check({ ...BASE, term: 'nope' }).violations).toEqual([
        {
          kind: 'term',
          severity: 'warning',
          file: FILE,
          path: '/attributes/0/term',
          message: 'attribute "a": unknown term "nope"',
          entity: 'e',
          attribute: 'a',
          term: 'nope',
        },
      ]);
    });

    test('unknown words: unmatched, blank and too long', () => {
      expect(check({ id: 'a', name: '상품 사양 코드' }).violations).toEqual([
        {
          kind: 'unknown-word',
          severity: 'warning',
          file: FILE,
          path: '/attributes/0/name',
          message:
            'attribute "a": name "상품 사양 코드" has parts that are not dictionary words: "상품사양코드"',
          entity: 'e',
          attribute: 'a',
          unmatched: ['상품사양코드'],
        },
      ]);
      expect(check({ id: 'a', name: ' ' }).violations).toEqual([
        {
          kind: 'unknown-word',
          severity: 'warning',
          file: FILE,
          path: '/attributes/0/name',
          message: 'attribute "a": name is blank',
          entity: 'e',
          attribute: 'a',
        },
      ]);
      expect(
        check({ id: 'a', name: '가'.repeat(101) }).violations[0]!.message,
      ).toBe('attribute "a": name is too long to check');
      // Four parts: three are written, the rest counted.
      expect(
        check({ id: 'a', name: '가고객나고객다고객라' }).violations[0],
      ).toMatchObject({
        message:
          'attribute "a": name "가고객나고객다고객라" has parts that are not dictionary words: "가", "나", "다" (and 1 more)',
        unmatched: ['가', '나', '다', '라'],
      });
    });

    test('repeated parts are each written: three and the count of the rest', () => {
      expect(
        check({ id: 'a', name: '가고객가고객가고객가' }).violations[0],
      ).toMatchObject({
        message:
          'attribute "a": name "가고객가고객가고객가" has parts that are not dictionary words: "가", "가", "가" (and 1 more)',
        unmatched: ['가', '가', '가', '가'],
      });
    });

    test('a type that does not read is no type', () => {
      expect(
        check({ ...without('domain', BASE), type: 7 }).violations,
      ).toMatchObject([
        {
          kind: 'domain',
          path: '/attributes/0',
          message:
            'attribute "a": no type; term "cust_no" has the domain "number"',
        },
      ]);
    });

    test('quoted text is cut after 50 code points', () => {
      const long = `${'가'.repeat(60)}`;
      expect(check({ id: 'a', name: long }).violations[0]!.message).toBe(
        `attribute "a": name "${'가'.repeat(50)}…" has parts that are not dictionary words: "${'가'.repeat(50)}…"`,
      );
    });
  });

  describe('같은 후보', () => {
    const dictionary = terms([
      { id: 't1', name: '고객번호', physicalName: 'CUST_NO', domain: 'number' },
      {
        id: 't2',
        name: '고객번호',
        physicalName: 'CUSTOMER_ID',
        domain: 'code',
      },
    ]);

    test('the physical name of one term and the domain of another is a domain violation', () => {
      const report = checkNaming(
        modelOf(
          [dictionary],
          [
            {
              id: 'a',
              name: '고객번호',
              physical: { name: 'CUST_NO' },
              domain: 'code',
            },
            {
              id: 'b',
              name: '고객번호',
              physical: { name: 'CUSTOMER_ID' },
              domain: 'code',
            },
          ],
        ),
      );
      expect(report.violations).toEqual([
        {
          kind: 'domain',
          severity: 'warning',
          file: FILE,
          path: '/attributes/0/domain',
          message:
            'attribute "a": domain "code" is not the domain "number" of term "t1"',
          entity: 'e',
          attribute: 'a',
          term: 't1',
          expected: { domains: ['number'], moreDomains: 0 },
        },
      ]);
      expect(report.compliant).toBe(1);
    });

    test('a written term is the only basis', () => {
      const attribute = {
        id: 'a',
        name: '고객번호',
        physical: { name: 'CUSTOMER_ID' },
        domain: 'code',
      };
      const one = checkNaming(
        modelOf([dictionary], [{ ...attribute, term: 't1' }]),
      );
      expect(one.violations).toEqual([
        {
          kind: 'abbreviation',
          severity: 'warning',
          file: FILE,
          path: '/attributes/0/physical/name',
          message:
            'attribute "a": physical name "CUSTOMER_ID" is not the standard: "CUST_NO"',
          entity: 'e',
          attribute: 'a',
          term: 't1',
          expected: { physicalNames: ['CUST_NO'], morePhysicalNames: 0 },
        },
        {
          kind: 'domain',
          severity: 'warning',
          file: FILE,
          path: '/attributes/0/domain',
          message:
            'attribute "a": domain "code" is not the domain "number" of term "t1"',
          entity: 'e',
          attribute: 'a',
          term: 't1',
          expected: { domains: ['number'], moreDomains: 0 },
        },
      ]);
      expect(
        checkNaming(modelOf([dictionary], [{ ...attribute, term: 't2' }]))
          .violations,
      ).toEqual([]);
    });
  });

  describe('문구의 나머지', () => {
    test('two domains: both in expected, the message says (and 1 more)', () => {
      const report = checkNaming(
        modelOf(
          [
            terms([
              { id: 't1', name: '가', physicalName: 'P', domain: 'd1' },
              { id: 't2', name: '가', physicalName: 'P', domain: 'd2' },
            ]),
          ],
          [{ id: 'a', name: '가', physical: { name: 'P' }, domain: 'd3' }],
        ),
      );
      expect(report.violations).toEqual([
        {
          kind: 'domain',
          severity: 'warning',
          file: FILE,
          path: '/attributes/0/domain',
          message:
            'attribute "a": domain "d3" is not the domain "d1" of term "t1" (and 1 more)',
          entity: 'e',
          attribute: 'a',
          term: 't1',
          expected: { domains: ['d1', 'd2'], moreDomains: 0 },
        },
      ]);
    });

    test('five domains: three in expected and 2 more, the message (and 4 more)', () => {
      const list: unknown[] = [];
      for (let i = 1; i <= 5; i += 1) {
        list.push({
          id: `t${i}`,
          name: '가',
          physicalName: 'P',
          domain: `d${i}`,
        });
      }
      // A repeated domain is counted once.
      list.push({ id: 't6', name: '가', physicalName: 'P', domain: 'd2' });
      const [violation] = checkNaming(
        modelOf(
          [terms(list)],
          [{ id: 'a', name: '가', physical: { name: 'P' }, domain: 'd9' }],
        ),
      ).violations;
      expect(violation).toMatchObject({
        message:
          'attribute "a": domain "d9" is not the domain "d1" of term "t1" (and 4 more)',
        expected: { domains: ['d1', 'd2', 'd3'], moreDomains: 2 },
      });
    });

    test('four physical names: three in the message and (and 1 more)', () => {
      const list: unknown[] = [];
      for (let i = 1; i <= 4; i += 1) {
        list.push({ id: `t${i}`, name: '가', physicalName: `P${i}` });
      }
      list.push({ id: 't5', name: '가', physicalName: 'P1' });
      const [violation] = checkNaming(
        modelOf(
          [terms(list)],
          [{ id: 'a', name: '가', physical: { name: 'X' } }],
        ),
      ).violations;
      expect(violation).toEqual({
        kind: 'abbreviation',
        severity: 'warning',
        file: FILE,
        path: '/attributes/0/physical/name',
        message:
          'attribute "a": physical name "X" is not the standard: "P1", "P2", "P3" (and 1 more)',
        entity: 'e',
        attribute: 'a',
        term: 't1',
        expected: { physicalNames: ['P1', 'P2', 'P3'], morePhysicalNames: 1 },
      });
    });

    test('the domain of an abbreviation violation with no fitting domain: the term that has the first domain', () => {
      const report = checkNaming(
        modelOf(
          [
            terms([
              { id: 't1', name: '가', physicalName: 'P1' },
              { id: 't2', name: '가', physicalName: 'P2', domain: 'd2' },
            ]),
          ],
          [{ id: 'a', name: '가', physical: { name: 'X' }, domain: 'd9' }],
        ),
      );
      // t1 has no domain: it fits, so only the abbreviation is reported.
      expect(report.violations.map((one) => one.kind)).toEqual([
        'abbreviation',
      ]);
      const both = checkNaming(
        modelOf(
          [
            terms([
              { id: 't1', name: '가', physicalName: 'P1', domain: 'd1' },
              { id: 't2', name: '가', physicalName: 'P2', domain: 'd2' },
              { id: 't3', name: '가', physicalName: 'P3', domain: 'd1' },
            ]),
          ],
          [{ id: 'a', name: '가', physical: { name: 'X' }, domain: 'd9' }],
        ),
      );
      expect(both.violations[1]).toMatchObject({
        kind: 'domain',
        term: 't1',
        message:
          'attribute "a": domain "d9" is not the domain "d1" of term "t1" (and 1 more)',
        expected: { domains: ['d1', 'd2'], moreDomains: 0 },
      });
    });
  });

  describe('domain이 이긴다', () => {
    test('a type written beside the domain is not looked at', () => {
      expect(
        checkNaming(modelOf([EXAMPLE], [{ ...BASE, type: { base: 'string' } }]))
          .violations,
      ).toEqual([]);
      expect(
        checkNaming(
          modelOf(
            [EXAMPLE],
            [{ ...BASE, domain: 'code', type: { base: 'string' } }],
          ),
        ).violations.map((one) => one.path),
      ).toEqual(['/attributes/0/domain']);
    });
  });

  describe('판정 불가', () => {
    const named = terms([{ id: 'spec', name: '상품사양' }]);

    test('a term with no physical name: unassessable, out of checked and compliant', () => {
      const report = checkNaming(
        modelOf(
          [named],
          [{ id: 'a', name: '상품사양', physical: { name: 'WRONG' } }],
        ),
      );
      expect(counts(report)).toEqual({
        checked: 0,
        compliant: 0,
        unassessable: 1,
        rate: null,
      });
      expect(report.violations).toEqual([
        {
          kind: 'unassessable',
          severity: 'warning',
          file: FILE,
          path: '/attributes/0',
          message:
            'attribute "a": term "spec" has no physical name to compare with',
          entity: 'e',
          attribute: 'a',
          term: 'spec',
        },
      ]);
      expect(
        checkNaming(
          modelOf(
            [named],
            [
              {
                id: 'a',
                name: '상품사양',
                scope: 'logical',
                physical: { name: 'WRONG' },
              },
            ],
          ),
        ).violations,
      ).toEqual([]);
    });

    test('a word without an abbreviation in the decomposition: unassessable whatever the physical name', () => {
      for (const physical of [{ name: 'DEPT_CD' }, { name: 'X' }, undefined]) {
        const report = checkNaming(
          modelOf(
            [departmentDictionary()],
            [{ id: 'a', name: '부서코드', ...(physical ? { physical } : {}) }],
          ),
        );
        expect(report.violations).toEqual([
          {
            kind: 'unassessable',
            severity: 'warning',
            file: FILE,
            path: '/attributes/0/name',
            message:
              'attribute "a": name "부서코드" has words without an abbreviation',
            entity: 'e',
            attribute: 'a',
          },
        ]);
        expect(report.unassessable).toBe(1);
      }
    });
  });

  describe('섞인 후보', () => {
    test('decompositions with and without abbreviations', () => {
      const department = departmentDictionary();
      const bare = dictionaryItem('dictionary/b.yaml', {
        words: [{ id: 'bare', name: '부서장' }],
      });
      const both = (physical: string) =>
        checkNaming(
          modelOf(
            [department, bare],
            [{ id: 'a', name: '부서장', physical: { name: physical } }],
          ),
        );
      expect(both('DEPT_HEAD').violations).toEqual([]);
      expect(both('X').violations.map((one) => one.kind)).toEqual([
        'unassessable',
      ]);
      expect(
        checkNaming(
          modelOf(
            [department],
            [{ id: 'a', name: '부서장', physical: { name: 'X' } }],
          ),
        ).violations.map((one) => one.kind),
      ).toEqual(['abbreviation']);
    });

    test('terms with and without a physical name', () => {
      const dictionary = terms([
        {
          id: 't1',
          name: '고객번호',
          physicalName: 'CUST_NO',
          domain: 'number',
        },
        { id: 't2', name: '고객번호', domain: 'code' },
      ]);
      const report = checkNaming(
        modelOf(
          [dictionary],
          [
            {
              id: 'a',
              name: '고객번호',
              physical: { name: 'CUST_NO' },
              domain: 'number',
            },
            {
              id: 'b',
              name: '고객번호',
              physical: { name: 'X' },
              domain: 'code',
            },
            {
              id: 'c',
              name: '고객번호',
              physical: { name: 'X' },
              domain: 'number',
            },
          ],
        ),
      );
      expect(counts(report)).toEqual({
        checked: 2,
        compliant: 1,
        unassessable: 1,
        rate: 50,
      });
      expect(report.violations).toEqual([
        {
          kind: 'unassessable',
          severity: 'warning',
          file: FILE,
          path: '/attributes/1',
          message:
            'attribute "b": term "t2" has no physical name to compare with',
          entity: 'e',
          attribute: 'b',
          term: 't2',
        },
        {
          kind: 'domain',
          severity: 'warning',
          file: FILE,
          path: '/attributes/2/domain',
          message:
            'attribute "c": domain "number" is not the domain "code" of term "t2"',
          entity: 'e',
          attribute: 'c',
          term: 't2',
          expected: { domains: ['code'], moreDomains: 0 },
        },
      ]);
    });
  });

  describe('섞인 후보: 표의 차례', () => {
    test('a term without a physical name whose domain fits comes before a named term whose domain does not', () => {
      const report = checkNaming(
        modelOf(
          [
            terms([
              { id: 't1', name: '가', physicalName: 'P', domain: 'd1' },
              { id: 't2', name: '가', domain: 'd2' },
            ]),
          ],
          [{ id: 'a', name: '가', physical: { name: 'P' }, domain: 'd2' }],
        ),
      );
      expect(report.violations.map((one) => [one.kind, one.term])).toEqual([
        ['unassessable', 't2'],
      ]);
    });

    test('the unassessable term is the first in dictionary order whose domain fits', () => {
      const check = (list: unknown[]) =>
        checkNaming(
          modelOf(
            [terms(list)],
            [{ id: 'a', name: '가', physical: { name: 'X' }, domain: 'd1' }],
          ),
        ).violations.map((one) => one.term);
      expect(
        check([
          { id: 't1', name: '가', domain: 'd9' },
          { id: 't2', name: '가', domain: 'd1' },
          { id: 't3', name: '가' },
        ]),
      ).toEqual(['t2']);
      expect(
        check([
          { id: 't1', name: '가', domain: 'd9' },
          { id: 't2', name: '가' },
          { id: 't3', name: '가', domain: 'd1' },
        ]),
      ).toEqual(['t2']);
    });
  });

  describe('범위', () => {
    test('a logical attribute or entity needs no physical name; the domain is still checked', () => {
      for (const [attribute, entity] of [
        [{ scope: 'logical' }, {}],
        [{}, { scope: 'logical' }],
        [{ scope: 3 }, { scope: 'logical' }],
      ] as const) {
        const ok = checkNaming(
          modelOf(
            [EXAMPLE],
            [{ ...without('physical', BASE), ...attribute }],
            entity,
          ),
        );
        expect(ok.violations).toEqual([]);
        expect(ok.compliant).toBe(1);
        const wrong = checkNaming(
          modelOf(
            [EXAMPLE],
            [{ ...without('physical', BASE), ...attribute, domain: 'code' }],
            entity,
          ),
        );
        expect(wrong.violations.map((one) => one.kind)).toEqual(['domain']);
      }
      // The attribute's scope comes before the entity's.
      const physical = checkNaming(
        modelOf(
          [EXAMPLE],
          [{ ...without('physical', BASE), scope: 'physical', domain: 'code' }],
          { scope: 'logical' },
        ),
      );
      expect(physical.violations.map((one) => one.kind)).toEqual([
        'abbreviation',
        'domain',
      ]);
    });

    test('a logical attribute that the words cover complies whatever its physical name', () => {
      expect(
        checkNaming(
          modelOf(
            [departmentDictionary()],
            [
              {
                id: 'a',
                name: '부서코드',
                scope: 'logical',
                physical: { name: 'X' },
              },
            ],
          ),
        ).violations,
      ).toEqual([]);
    });
  });

  describe('이주', () => {
    const from = [{ relationship: 'r', attribute: 'x' }];

    test('a migrated attribute that is not a rolename is in no count; a rolename one is, by its name only', () => {
      const report = checkNaming(
        modelOf(
          [EXAMPLE],
          [
            {
              ...BASE,
              id: 'm',
              physical: { name: 'WRONG' },
              migratedFrom: from,
            },
            {
              ...BASE,
              id: 'r1',
              physical: { name: 'WRONG' },
              domain: 'code',
              rolenamed: true,
              migratedFrom: from,
            },
            {
              ...BASE,
              id: 'r2',
              domain: 'code',
              rolenamed: true,
              migratedFrom: from,
            },
          ],
        ),
      );
      expect(counts(report)).toEqual({
        checked: 2,
        compliant: 1,
        unassessable: 0,
        rate: 50,
      });
      expect(report.violations.map((one) => [one.attribute, one.kind])).toEqual(
        [['r1', 'abbreviation']],
      );
    });
  });

  describe('여러 분해', () => {
    test('any decomposition gives the standard; a violation names them in order', () => {
      const check = (physical: string) =>
        checkNaming(
          modelOf(
            [departmentDictionary()],
            [{ id: 'a', name: '부서장', physical: { name: physical } }],
          ),
        );
      expect(check('SUB_CHIEF').violations).toEqual([]);
      expect(check('DEPT_HEAD').violations).toEqual([]);
      expect(check('X').violations).toEqual([
        {
          kind: 'abbreviation',
          severity: 'warning',
          file: FILE,
          path: '/attributes/0/physical/name',
          message:
            'attribute "a": physical name "X" is not the standard: "DEPT_HEAD", "SUB_CHIEF"',
          entity: 'e',
          attribute: 'a',
          expected: {
            physicalNames: ['DEPT_HEAD', 'SUB_CHIEF'],
            morePhysicalNames: 0,
          },
        },
      ]);
    });

    test('abbreviations are taken as written: A_ and _B make A___B', () => {
      const words = dictionaryItem('d.yaml', {
        words: [
          { id: 'a', name: '가', abbreviation: 'A_' },
          { id: 'b', name: '나', abbreviation: '_B' },
        ],
      });
      const check = (physical: string) =>
        checkNaming(
          modelOf(
            [words],
            [{ id: 'a', name: '가나', physical: { name: physical } }],
          ),
        ).violations;
      expect(check('A___B')).toEqual([]);
      expect(check('A_X_B')).toMatchObject([{ kind: 'abbreviation' }]);
      for (const physical of ['A_B', 'A__B', 'A___B_', '_A___B']) {
        expect(check(physical)).toMatchObject([
          {
            kind: 'abbreviation',
            expected: { physicalNames: ['A___B'], morePhysicalNames: 0 },
          },
        ]);
      }
    });

    test('a decomposition is a whole candidate: its last word ends the physical name', () => {
      const words = dictionaryItem('d.yaml', {
        words: [
          { id: 'a', name: '가', abbreviation: 'A' },
          { id: 'b', name: '나', abbreviation: 'B' },
          { id: 'ab', name: '가나', abbreviation: 'A_B_C' },
        ],
      });
      const check = (physical: string) =>
        checkNaming(
          modelOf(
            [words],
            [{ id: 'a', name: '가나', physical: { name: physical } }],
          ),
        ).violations.map((one) => one.kind);
      expect(check('A_B')).toEqual([]);
      expect(check('A_B_C')).toEqual([]);
      expect(check('A_B_')).toEqual(['abbreviation']);
      expect(check('A')).toEqual(['abbreviation']);
      expect(check('A_B_C_B')).toEqual(['abbreviation']);
      // Two decompositions with the same physical name: one standard.
      const same = dictionaryItem('d.yaml', {
        words: [
          { id: 'a', name: '가', abbreviation: 'A' },
          { id: 'b', name: '나', abbreviation: 'B' },
          { id: 'ab', name: '가나', abbreviation: 'A_B' },
        ],
      });
      expect(
        checkNaming(
          modelOf([same], [{ id: 'a', name: '가나', physical: { name: 'X' } }]),
        ).violations[0],
      ).toMatchObject({
        message: 'attribute "a": physical name "X" is not the standard: "A_B"',
        expected: { physicalNames: ['A_B'], morePhysicalNames: 0 },
      });
      // Between two abbreviations there must be an `_`, not any code unit.
      expect(check('AXB')).toEqual(['abbreviation']);
      expect(check('A_BXC')).toEqual(['abbreviation']);
    });
  });

  describe('목록과 순서에 달려 있지 않음', () => {
    const homonyms = (reversed: boolean) => {
      const words: unknown[] = [];
      for (let i = 1; i <= 51; i += 1) {
        words.push({ id: `w${i}`, name: '명', abbreviation: `A${i}` });
      }
      if (reversed) words.reverse();
      return dictionaryItem('d.yaml', { words });
    };

    test('the 51st of 51 words of one name complies; another physical name is an abbreviation with at least 47 more', () => {
      const check = (physical: string) =>
        checkNaming(
          modelOf(
            [homonyms(false)],
            [{ id: 'a', name: '명', physical: { name: physical } }],
          ),
        );
      expect(check('A51').violations).toEqual([]);
      expect(check('X').violations).toEqual([
        {
          kind: 'abbreviation',
          severity: 'warning',
          file: FILE,
          path: '/attributes/0/physical/name',
          message:
            'attribute "a": physical name "X" is not the standard: "A1", "A2", "A3" (and at least 47 more)',
          entity: 'e',
          attribute: 'a',
          expected: {
            physicalNames: ['A1', 'A2', 'A3'],
            morePhysicalNames: 47,
          },
        },
      ]);
    });

    test('reversing the dictionary items keeps every outcome and kind', () => {
      const department = departmentDictionary();
      const bare = dictionaryItem('dictionary/b.yaml', {
        words: [{ id: 'bare', name: '부서장' }],
      });
      const mixedTerms = terms([
        {
          id: 't1',
          name: '고객번호',
          physicalName: 'CUST_NO',
          domain: 'number',
        },
        { id: 't2', name: '고객번호', domain: 'code' },
      ]);
      const named = dictionaryItem('dictionary/n.yaml', {
        terms: [{ id: 'spec', name: '상품사양' }],
      });
      const attributes = [
        { id: 'a1', name: '명', physical: { name: 'A51' } },
        { id: 'a2', name: '명', physical: { name: 'X' } },
        { id: 'b1', name: '부서장', physical: { name: 'DEPT_HEAD' } },
        { id: 'b2', name: '부서장', physical: { name: 'X' } },
        {
          id: 'c1',
          name: '고객번호',
          physical: { name: 'CUST_NO' },
          domain: 'number',
        },
        { id: 'c2', name: '고객번호', physical: { name: 'X' }, domain: 'code' },
        {
          id: 'c3',
          name: '고객번호',
          physical: { name: 'X' },
          domain: 'number',
        },
        { id: 'd1', name: '상품사양', physical: { name: 'WRONG' } },
        { id: 'e1', name: '부서코드', physical: { name: 'X' } },
      ];
      for (const [forward, backward] of [
        [[homonyms(false)], [homonyms(true)]],
        [
          [department, bare],
          [bare, department],
        ],
        [
          [mixedTerms, named],
          [named, mixedTerms],
        ],
      ] as const) {
        const one = checkNaming(modelOf(forward, attributes));
        const two = checkNaming(modelOf(backward, attributes));
        expect(kindsByAttribute(two)).toEqual(kindsByAttribute(one));
        expect(counts(two)).toEqual(counts(one));
      }
    });
  });

  describe('용어 검사', () => {
    test('after word.update cust to CUSTOMER: the two terms with it are abbreviation violations; the counts stay', () => {
      const before = checkNaming(example);
      const editor = createEditor(example);
      expect(
        editor.execute({
          type: 'word.update',
          id: 'cust',
          set: { abbreviation: 'CUSTOMER' },
        }).ok,
      ).toBe(true);
      const report = checkNaming(editor.model);
      expect(counts(report)).toEqual(counts(before));
      const added = report.violations.filter(
        (one) => one.file === 'dictionary/standard.yaml',
      );
      expect(added).toEqual([
        {
          kind: 'abbreviation',
          severity: 'warning',
          file: 'dictionary/standard.yaml',
          path: '/terms/0/physicalName',
          message: `term "cust_no": physical name "CUST_NO" differs from its words' abbreviations "CUSTOMER_NO"`,
          term: 'cust_no',
        },
        {
          kind: 'abbreviation',
          severity: 'warning',
          file: 'dictionary/standard.yaml',
          path: '/terms/1/physicalName',
          message: `term "cust_nm": physical name "CUST_NM" differs from its words' abbreviations "CUSTOMER_NM"`,
          term: 'cust_nm',
        },
      ]);
      expect(report.violations).toHaveLength(before.violations.length + 2);
      // Dictionary files sort before entity files.
      expect(report.violations[0]!.file).toBe('dictionary/standard.yaml');
    });

    test('a term without a written physical name, or whose words give none, is not checked', () => {
      const report = checkNaming(
        handModel({
          dictionaries: [
            dictionaryItem('d.yaml', {
              words: [
                { id: 'a', name: '가', abbreviation: 'A' },
                { id: 'b', name: '나' },
              ],
              terms: [
                { id: 'joined', name: '가', words: ['a'] },
                {
                  id: 'bare',
                  name: '가나',
                  words: ['a', 'b'],
                  physicalName: 'X',
                },
                {
                  id: 'gone',
                  name: '가다',
                  words: ['a', 'gone'],
                  physicalName: 'X',
                },
                {
                  id: 'same',
                  name: '가가',
                  words: ['a', 'a'],
                  physicalName: 'A_A',
                },
                {
                  id: 'differs',
                  name: '가가가',
                  words: ['a'],
                  physicalName: 'AA',
                },
              ],
            }),
          ],
        }),
      );
      expect(report.violations.map((one) => one.term)).toEqual(['differs']);
      expect(report.violations[0]!.path).toBe('/terms/4/physicalName');
      expect(counts(report)).toEqual({
        checked: 0,
        compliant: 0,
        unassessable: 0,
        rate: null,
      });
    });
  });

  describe('준수율', () => {
    const rateOf = (compliant: number, violating: number, unassessable = 0) => {
      const attributes: unknown[] = [];
      for (let i = 0; i < compliant; i += 1)
        attributes.push({ ...BASE, id: `c${i}` });
      for (let i = 0; i < violating; i += 1) {
        attributes.push({ ...BASE, id: `v${i}`, physical: { name: 'X' } });
      }
      for (let i = 0; i < unassessable; i += 1) {
        attributes.push({
          id: `u${i}`,
          name: '상품사양',
          physical: { name: 'X' },
        });
      }
      const report = checkNaming(
        modelOf(
          [EXAMPLE, terms([{ id: 'spec', name: '상품사양' }])],
          attributes,
        ),
      );
      expect(report.checked).toBe(compliant + violating);
      expect(report.unassessable).toBe(unassessable);
      return report.rate;
    };

    test('rounded down to one decimal; unassessable left out; null with nothing checked', () => {
      expect(rateOf(1, 2)).toBe(33.3);
      expect(rateOf(2, 1)).toBe(66.6);
      expect(rateOf(999, 1)).toBe(99.9);
      expect(rateOf(2, 1, 3)).toBe(66.6);
      expect(rateOf(1, 0, 5)).toBe(100);
      expect(rateOf(0, 3)).toBe(0);
      expect(rateOf(0, 0, 2)).toBeNull();
      expect(rateOf(0, 0)).toBeNull();
    });
  });

  describe('순서', () => {
    test('by file in code unit order, then the place in the list, then abbreviation before domain', () => {
      const wrong = { ...BASE, domain: 'code', physical: { name: 'X' } };
      const model = handModel({
        dictionaries: [EXAMPLE],
        entities: [
          entityItem(
            'z',
            { attributes: [{ ...wrong, id: 'z1' }] as never },
            'entities/z.yaml',
          ),
          entityItem(
            'b',
            {
              attributes: [
                { ...wrong, id: 'b0' },
                BASE,
                { ...wrong, id: 'b2', physical: { name: 'CUST_NO' } },
              ] as never,
            },
            'entities/B.yaml',
          ),
          entityItem(
            'a',
            { attributes: [{ ...wrong, id: 'a0' }] as never },
            'entities/a.yaml',
          ),
        ],
      });
      expect(
        checkNaming(model).violations.map((one) => [
          one.file,
          one.attribute,
          one.kind,
        ]),
      ).toEqual([
        ['entities/B.yaml', 'b0', 'abbreviation'],
        ['entities/B.yaml', 'b0', 'domain'],
        ['entities/B.yaml', 'b2', 'domain'],
        ['entities/a.yaml', 'a0', 'abbreviation'],
        ['entities/a.yaml', 'a0', 'domain'],
        ['entities/z.yaml', 'z1', 'abbreviation'],
        ['entities/z.yaml', 'z1', 'domain'],
      ]);
    });
  });

  describe('떼어 낸 결과', () => {
    test('changing the report changes neither the model nor the next one', () => {
      const model = modelOf(
        [
          terms([
            { id: 't1', name: '가', physicalName: 'P1', domain: 'd1' },
            { id: 't2', name: '가', physicalName: 'P2', domain: 'd2' },
          ]),
        ],
        [
          { id: 'a', name: '가', physical: { name: 'X' }, domain: 'd9' },
          { id: 'b', name: '가나' },
        ],
      );
      const before = serializeModel(model as never);
      const first = checkNaming(model);
      const copy = structuredClone(first);
      for (const violation of first.violations) {
        violation.expected?.physicalNames?.push('Y');
        violation.expected?.domains?.push('y');
        violation.unmatched?.push('y');
        violation.message = 'changed';
      }
      first.violations.pop();
      expect(checkNaming(model)).toEqual(copy);
      expect(serializeModel(model as never)).toEqual(before);
    });
  });

  describe('따라가기의 일', () => {
    const run = (model: ReadonlyModel) => {
      checkNaming(model); // the index is built here
      vi.mocked(noteWork).mockClear();
      vi.mocked(followPhysicalName).mockClear();
      const report = checkNaming(model);
      return {
        report,
        calls: vi.mocked(followPhysicalName).mock.calls.length,
        work: workByKind(
          vi.mocked(noteWork).mock.calls as unknown as [string, number][],
        ),
      };
    };
    const total = (work: Map<string, number>) => {
      let sum = 0;
      for (const [kind, cells] of work) {
        if (kind.startsWith('dictionary-')) sum += cells;
      }
      return sum;
    };

    test('one way: 가 a hundred times with 가 (A) and 가가 (AA)', () => {
      const words = dictionaryItem('d.yaml', {
        words: [
          { id: 'a', name: '가', abbreviation: 'A' },
          { id: 'aa', name: '가가', abbreviation: 'AA' },
        ],
      });
      // n, m and K from the case's data: K = 2 pairs (1, 1) and (2, 2), S = 101 states (i, 2i).
      const n = 100;
      const K = 2;
      const S = 101;
      const fits = Array(100).fill('A').join('_');
      for (const [physical, kinds] of [
        [fits, []],
        [`${fits}X`, ['abbreviation']],
      ] as const) {
        const m = physical.length;
        const { report, calls, work } = run(
          modelOf(
            [words],
            [{ id: 'a', name: '가'.repeat(100), physical: { name: physical } }],
          ),
        );
        expect(report.violations.map((one) => one.kind)).toEqual(kinds);
        expect(calls).toBe(1);
        const follow = work.get('dictionary-follow') ?? 0;
        expect(follow).toBeGreaterThanOrEqual(n);
        expect(follow).toBeLessThanOrEqual(S * 2 * K);
        expect(follow).toBeLessThanOrEqual((n + 1) * (m + 1) * Math.max(K, 1));
        const lookups = work.get('dictionary-lookup') ?? 0;
        expect(lookups).toBeGreaterThanOrEqual(n);
        // n × min(n, W) of FR-04, and the one lookup of the name.
        expect(lookups).toBeLessThanOrEqual(n * 2 + 1);
        expect(total(work)).toBeLessThanOrEqual(100_000);
      }
    });

    test('ways that meet: 가 thirty times with 가 (A) and 가가 (A_A)', () => {
      const words = dictionaryItem('d.yaml', {
        words: [
          { id: 'a', name: '가', abbreviation: 'A' },
          { id: 'aa', name: '가가', abbreviation: 'A_A' },
        ],
      });
      // Every split takes place i of the name to place 2i of the physical
      // name: S = 31 states, K = 2 pairs (1, 1) and (2, 3).
      const n = 30;
      const K = 2;
      const S = 31;
      const fits = Array(30).fill('A').join('_');
      const last = `${fits.slice(0, -1)}B`;
      for (const [physical, kinds] of [
        [fits, []],
        [last, ['abbreviation']],
      ] as const) {
        const m = physical.length;
        const { report, calls, work } = run(
          modelOf(
            [words],
            [{ id: 'a', name: '가'.repeat(30), physical: { name: physical } }],
          ),
        );
        expect(report.violations.map((one) => one.kind)).toEqual(kinds);
        expect(calls).toBe(1);
        const follow = work.get('dictionary-follow') ?? 0;
        expect(follow).toBeGreaterThanOrEqual(n);
        expect(follow).toBeLessThanOrEqual(S * 2 * K);
        expect(follow).toBeLessThanOrEqual((n + 1) * (m + 1) * Math.max(K, 1));
        expect(total(work)).toBeLessThanOrEqual(100_000);
      }
    });

    test('followed once for each target with a words basis, a scope that is not logical and a physical name; never otherwise', () => {
      const department = departmentDictionary();
      const cases: [unknown, number][] = [
        [{ id: 'a', name: '부서장', physical: { name: 'X' } }, 1],
        [{ id: 'a', name: '부서장', physical: { name: 'DEPT_HEAD' } }, 1],
        [
          {
            id: 'a',
            name: '부서장',
            scope: 'physical',
            physical: { name: 'X' },
          },
          1,
        ],
        [
          {
            id: 'a',
            name: '부서장',
            scope: 'logical',
            physical: { name: 'X' },
          },
          0,
        ],
        [{ id: 'a', name: '부서장' }, 0],
        [{ id: 'a', name: '부서장님', physical: { name: 'X' } }, 0],
        [{ id: 'a', name: '부서장', term: 'nope', physical: { name: 'X' } }, 0],
        [
          {
            id: 'a',
            name: '부서장',
            physical: { name: 'X' },
            migratedFrom: [{ relationship: 'r', attribute: 'x' }],
          },
          0,
        ],
      ];
      for (const [attribute, expected] of cases) {
        const { calls } = run(modelOf([department], [attribute]));
        expect({ attribute, calls }).toEqual({ attribute, calls: expected });
      }
      const termed = terms([{ id: 't', name: '부서장', physicalName: 'P' }]);
      expect(
        run(
          modelOf(
            [department, termed],
            [{ id: 'a', name: '부서장', physical: { name: 'X' } }],
          ),
        ).calls,
      ).toBe(0);
    });

    test('a physical name longer than 10,099 code units is not followed and does not comply', () => {
      const words = dictionaryItem('d.yaml', {
        words: [{ id: 'a', name: '가', abbreviation: 'A'.repeat(100) }],
      });
      const { report, work } = run(
        modelOf(
          [words],
          [{ id: 'a', name: '가', physical: { name: 'A'.repeat(10_100) } }],
        ),
      );
      expect(report.violations.map((one) => one.kind)).toEqual([
        'abbreviation',
      ]);
      expect(work.get('dictionary-follow')).toBeUndefined();
    });
  });
});

describe('준수 검사: 단계 3~4 리뷰 대응', () => {
  const word = (id: string, name: string, abbreviation?: string) =>
    abbreviation === undefined ? { id, name } : { id, name, abbreviation };
  const withWords = (list: unknown[]) =>
    dictionaryItem('dictionary/w.yaml', { words: list });
  const kinds = (report: NamingReport) =>
    report.violations.map((one) => one.kind);

  test('a physical name of exactly 10,099 code units is followed and complies', () => {
    const physical = Array(100).fill('A'.repeat(100)).join('_');
    expect(physical).toHaveLength(10_099);
    const report = checkNaming(
      modelOf(
        [withWords([word('a', '가', 'A'.repeat(100))])],
        [{ id: 'x', name: '가'.repeat(100), physical: { name: physical } }],
      ),
    );
    expect(report.compliant).toBe(1);
    expect(report.violations).toEqual([]);
  });

  test('the name of a given term is compared with its case', () => {
    const report = checkNaming(
      modelOf(
        [terms([{ id: 't', name: 'ab', physicalName: 'P' }])],
        [{ id: 'x', name: 'Ab', term: 't', physical: { name: 'P' } }],
      ),
    );
    expect(kinds(report)).toEqual(['term']);
  });

  test('quoted text is cut by code points: 30 astral ones stay whole, 51 are cut at 50', () => {
    const at = (count: number) =>
      checkNaming(modelOf([], [{ id: 'x', name: '𠀀'.repeat(count) }]))
        .violations[0]!.message;
    expect(at(30)).toBe(
      `attribute "x": name "${'𠀀'.repeat(30)}" has parts that are not dictionary words: "${'𠀀'.repeat(30)}"`,
    );
    expect(at(51)).toBe(
      `attribute "x": name "${'𠀀'.repeat(50)}…" has parts that are not dictionary words: "${'𠀀'.repeat(50)}…"`,
    );
  });

  test('of two terms without a physical name or a domain the unassessable one names the first', () => {
    const report = checkNaming(
      modelOf(
        [
          terms([
            { id: 't1', name: '가' },
            { id: 't2', name: '가' },
          ]),
        ],
        [{ id: 'x', name: '가', physical: { name: 'P' } }],
      ),
    );
    expect(report.violations).toHaveLength(1);
    expect(report.violations[0]).toMatchObject({
      kind: 'unassessable',
      term: 't1',
      message: 'attribute "x": term "t1" has no physical name to compare with',
    });
  });

  test('a rolename is unassessable against the first unnamed term, whatever its domain', () => {
    const report = checkNaming(
      modelOf(
        [
          terms([
            { id: 't1', name: '가', domain: 'd' },
            { id: 't2', name: '가' },
          ]),
        ],
        [
          {
            id: 'x',
            name: '가',
            rolenamed: true,
            domain: 'z',
            physical: { name: 'P' },
          },
        ],
      ),
    );
    expect(report.violations).toHaveLength(1);
    expect(report.violations[0]).toMatchObject({
      kind: 'unassessable',
      term: 't1',
    });
  });

  test('a word without an abbreviation counts only on a way that covers the name', () => {
    // 가나 has no abbreviation but leaves 다 uncovered; 가 + 나다 is the only cover.
    const report = checkNaming(
      modelOf(
        [
          withWords([
            word('ga', '가', 'A'),
            word('gana', '가나'),
            word('nada', '나다', 'ND'),
          ]),
        ],
        [{ id: 'x', name: '가나다', physical: { name: 'X' } }],
      ),
    );
    expect(kinds(report)).toEqual(['abbreviation']);
    expect(report.violations[0]!.expected).toEqual({
      physicalNames: ['A_ND'],
      morePhysicalNames: 0,
    });
  });

  test("the term check's path is the term's place in its list, past an entry that does not read", () => {
    const report = checkNaming(
      modelOf(
        [
          terms(
            [
              { id: 'nameless' },
              { id: 't', name: '가', words: ['w'], physicalName: 'WRONG' },
            ],
            [word('w', '가', 'A')],
          ),
        ],
        [],
      ),
    );
    expect(report.violations).toEqual([
      {
        kind: 'abbreviation',
        severity: 'warning',
        file: 'dictionary/t.yaml',
        path: '/terms/1/physicalName',
        message:
          'term "t": physical name "WRONG" differs from its words\' abbreviations "A"',
        term: 't',
      },
    ]);
  });

  test('abbreviations are compared as written: a leading or trailing _ is not dropped', () => {
    for (const abbreviation of ['A_', '_A']) {
      const report = checkNaming(
        modelOf(
          [withWords([word('a', '가', abbreviation)])],
          [{ id: 'x', name: '가', physical: { name: 'A' } }],
        ),
      );
      expect({ abbreviation, kinds: kinds(report) }).toEqual({
        abbreviation,
        kinds: ['abbreviation'],
      });
      expect(report.violations[0]!.expected?.physicalNames).toEqual([
        abbreviation,
      ]);
    }
    const fits = checkNaming(
      modelOf(
        [withWords([word('a', '가', 'A_')])],
        [{ id: 'x', name: '가', physical: { name: 'A_' } }],
      ),
    );
    expect(fits.violations).toEqual([]);
  });

  test('unmatched parts are printed and counted with repeats', () => {
    const report = checkNaming(
      modelOf(
        [withWords([word('a', '가', 'A')])],
        [{ id: 'x', name: '나가나가나가나가나' }],
      ),
    );
    expect(report.violations[0]!.unmatched).toEqual([
      '나',
      '나',
      '나',
      '나',
      '나',
    ]);
    expect(report.violations[0]!.message).toBe(
      'attribute "x": name "나가나가나가나가나" has parts that are not dictionary words: "나", "나", "나" (and 2 more)',
    );
  });

  test('the domain message names the first term with the standard domain among the candidates that supplied it', () => {
    const report = checkNaming(
      modelOf(
        [
          terms([
            { id: 'tA', name: '가', physicalName: 'X', domain: 'd1' },
            { id: 'tB', name: '가', physicalName: 'P', domain: 'd1' },
          ]),
        ],
        [{ id: 'x', name: '가', domain: 'd3', physical: { name: 'P' } }],
      ),
    );
    expect(report.violations).toHaveLength(1);
    expect(report.violations[0]).toMatchObject({
      kind: 'domain',
      term: 'tB',
      message: 'attribute "x": domain "d3" is not the domain "d1" of term "tB"',
    });
  });

  test('an unassessable record has no expected', () => {
    const byTerm = checkNaming(
      modelOf(
        [terms([{ id: 't', name: '가' }])],
        [{ id: 'x', name: '가', physical: { name: 'P' } }],
      ),
    ).violations[0]!;
    const byWords = checkNaming(
      modelOf(
        [withWords([word('a', '가')])],
        [{ id: 'x', name: '가', physical: { name: 'P' } }],
      ),
    ).violations[0]!;
    for (const one of [byTerm, byWords]) {
      expect(one.kind).toBe('unassessable');
      expect('expected' in one).toBe(false);
    }
  });
});

describe('준수 검사: 실리는 것', () => {
  const ALWAYS = ['file', 'kind', 'message', 'path', 'severity'];
  const keysOf = (violation: NamingViolation) => Object.keys(violation).sort();
  const one = (
    dictionaries: readonly ModelItem<DictionaryData>[],
    attribute: unknown,
  ) => {
    const report = checkNaming(modelOf(dictionaries, [attribute]));
    expect(report.violations).toHaveLength(1);
    return report.violations[0]!;
  };
  const attributeKeys = (...more: string[]) =>
    [...ALWAYS, 'attribute', 'entity', ...more].sort();

  test('each kind carries the keys of its row of FR-07 "실리는 것", and only them', () => {
    // unknown-word: unmatched only for parts that do not match, all of them as written.
    const parts = one([EXAMPLE], { id: 'x', name: '상품번호상품' });
    expect(keysOf(parts)).toEqual(attributeKeys('unmatched'));
    expect(parts.unmatched).toEqual(['상품', '상품']);
    expect(keysOf(one([EXAMPLE], { id: 'x', name: '  ' }))).toEqual(
      attributeKeys(),
    );
    expect(keysOf(one([EXAMPLE], { id: 'x', name: '가'.repeat(101) }))).toEqual(
      attributeKeys(),
    );
    // term: the id the attribute names.
    for (const attribute of [
      { id: 'x', name: '고객번호', term: 'nope' },
      { id: 'x', name: '고객ID', term: 'cust_no' },
    ]) {
      const violation = one([EXAMPLE], attribute);
      expect(keysOf(violation)).toEqual(attributeKeys('term'));
      expect(violation.term).toBe(attribute.term);
    }
    // abbreviation of an attribute: <t> with a term basis, no term with a words basis.
    const byTerm = one([EXAMPLE], {
      ...BASE,
      physical: { name: 'CUST_NUM' },
    });
    expect(keysOf(byTerm)).toEqual(attributeKeys('expected', 'term'));
    expect(byTerm.term).toBe('cust_no');
    const byWords = one([departmentDictionary()], {
      id: 'x',
      name: '부서장',
      physical: { name: 'X' },
    });
    expect(keysOf(byWords)).toEqual(attributeKeys('expected'));
    // domain: <t> and expected.
    const domain = one([EXAMPLE], { ...BASE, domain: 'code' });
    expect(keysOf(domain)).toEqual(attributeKeys('expected', 'term'));
    expect(domain.term).toBe('cust_no');
    // unassessable: <t> with a term basis, nothing more with a words basis; never expected.
    const unnamed = one([terms([{ id: 't', name: '가' }])], {
      id: 'x',
      name: '가',
      physical: { name: 'P' },
    });
    expect(keysOf(unnamed)).toEqual(attributeKeys('term'));
    expect(unnamed.term).toBe('t');
    expect(
      keysOf(
        one([departmentDictionary()], {
          id: 'x',
          name: '부서코드',
          physical: { name: 'P' },
        }),
      ),
    ).toEqual(attributeKeys());
    // The term check: the dictionary file and the term, nothing else.
    const report = checkNaming(
      modelOf(
        [
          terms(
            [{ id: 't', name: '가', words: ['w'], physicalName: 'WRONG' }],
            [{ id: 'w', name: '가', abbreviation: 'A' }],
          ),
        ],
        [],
      ),
    );
    expect(report.violations.map(keysOf)).toEqual([[...ALWAYS, 'term'].sort()]);
    expect(report.violations[0]!.file).toBe('dictionary/t.yaml');
  });
});
