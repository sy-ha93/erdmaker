import { checkNaming, loadModel } from '@erdmaker/core';
import { afterEach, describe, expect, test } from 'vitest';
import { serve, type Connected } from '../testing/connect.js';
import {
  exampleCopy,
  memoryFs,
  withFile,
  type Files,
} from '../testing/files.js';
import {
  changesetFile,
  handChangeset,
  twoCopiesFiles,
  unreadableEntityFiles,
} from '../testing/fixtures.js';

type Json = Record<string, unknown>;

const HEAD = { dir: '.', id: 'shop', name: '쇼핑몰' };

/** What the core says of `files` as they are (with places). */
async function coreReport(files: Files) {
  const loaded = await loadModel(memoryFs(files), '');
  return checkNaming(loaded.model, loaded.positions);
}

/**
 * The example with `tag_no` given the term `cust_no`: one `term` violation
 * among the 22 `unknown-word` ones, not at either end of the list.
 */
function withTermViolation(): Files {
  const files = exampleCopy();
  const tag = files['entities/tag.yaml']!;
  return withFile(
    files,
    'entities/tag.yaml',
    tag.replace(
      '    name: 태그번호\n',
      '    name: 태그번호\n    term: cust_no\n',
    ),
  );
}

/** A model whose one entity has no attributes: nothing to check. */
const NO_ATTRIBUTES: Files = {
  'model.yaml': 'formatVersion: "0.1"\nid: tiny\nname: 작은\n',
  'entities/x.yaml': 'id: x\nname: 엑스\nattributes: []\n',
};

/** `issue` without `line` and `column`. */
const noPlace = (issue: Record<string, unknown>): Record<string, unknown> => {
  const copy = { ...issue };
  delete copy.line;
  delete copy.column;
  return copy;
};

/** `entities/bad.yaml` (AC-17) as read. */
const BAD = [
  {
    rule: 'schema',
    severity: 'error',
    file: 'entities/bad.yaml',
    path: '',
    line: 1,
    column: 1,
    message: "/ must have required property 'attributes'",
  },
  {
    rule: 'schema',
    severity: 'error',
    file: 'entities/bad.yaml',
    path: '/name',
    line: 2,
    column: 1,
    message: '/name must be string',
  },
];

/** Appendix D "얹은 보기의 자리": an attribute put first in `order`. */
const NEWATTR = {
  entity: 'order',
  name: 'New unmapped',
  id: 'newattr',
  domain: 'number',
  before: 'ord_no',
};

describe('check_naming', () => {
  let open: Connected[] = [];
  const start = async (...args: Parameters<typeof serve>) => {
    const c = await serve(...args);
    open.push(c);
    return c;
  };
  afterEach(async () => {
    for (const c of open) await c.close();
    open = [];
  });

  test('appendix B.4: the example gives the numbers of erdmaker check-naming', async () => {
    const c = await start(exampleCopy());
    const result = await c.call('check_naming', {});
    expect(result.isError).toBe(false);
    const value = result.structuredContent as Json;
    expect({ ...value, violations: undefined }).toEqual({
      model: HEAD,
      checked: 27,
      compliant: 4,
      unassessable: 0,
      rate: 14.8,
      violationCount: 23,
      total: 23,
      violations: undefined,
    });
    expect(Object.keys(value)).toEqual([
      'model',
      'checked',
      'compliant',
      'unassessable',
      'rate',
      'violationCount',
      'total',
      'violations',
    ]);
    expect(result.texts).toEqual([JSON.stringify(value)]);
  });

  test('the violations are the core’s, in its order and with its fields', async () => {
    const c = await start(exampleCopy());
    const value = (await c.call('check_naming', {})).structuredContent as Json;
    const report = await coreReport(exampleCopy());
    expect(value.violations).toEqual(report.violations);
    expect(
      (value.violations as Json[]).every((v) => v.kind === 'unknown-word'),
    ).toBe(true);
  });

  describe('kinds', () => {
    test('kinds picks the violations; total is theirs, violationCount is not', async () => {
      const c = await start(withTermViolation());
      const value = (await c.call('check_naming', { kinds: ['term'] }))
        .structuredContent as Json;
      expect(value.total).toBe(1);
      expect(value.violationCount).toBe(23);
      expect(value.violations).toEqual(
        (await coreReport(withTermViolation())).violations.filter(
          (v) => v.kind === 'term',
        ),
      );
      expect((value.violations as Json[])[0]).toMatchObject({
        kind: 'term',
        attribute: 'tag_no',
      });
    });

    test('kinds in another order keeps the core’s order of the violations', async () => {
      const c = await start(withTermViolation());
      const value = (
        await c.call('check_naming', {
          kinds: ['term', 'unknown-word'],
        })
      ).structuredContent as Json;
      const all = (await coreReport(withTermViolation())).violations;
      expect(value.violations).toEqual(all);
      const kinds = (value.violations as Json[]).map((v) => v.kind);
      expect(kinds.indexOf('term')).toBe(21);
      expect(kinds).toHaveLength(23);
    });

    test('a kind with no violation: an empty list, total 0', async () => {
      const c = await start(exampleCopy());
      const value = (await c.call('check_naming', { kinds: ['domain'] }))
        .structuredContent as Json;
      expect([value.total, value.violations, value.violationCount]).toEqual([
        0,
        [],
        23,
      ]);
    });
  });

  test('no attribute to check: no rate key', async () => {
    const c = await start(NO_ATTRIBUTES);
    const result = await c.call('check_naming', {});
    expect(result.structuredContent).toEqual({
      model: { dir: '.', id: 'tiny', name: '작은' },
      checked: 0,
      compliant: 0,
      unassessable: 0,
      violationCount: 0,
      total: 0,
      violations: [],
    });
    expect(result.texts[0]).not.toContain('rate');
  });

  describe('쪽', () => {
    const at = async (args: Json) => {
      const c = await start(exampleCopy());
      return (await c.call('check_naming', args)).structuredContent as Json;
    };

    test('limit 10: three pages that join to every violation', async () => {
      const first = await at({ limit: 10 });
      const second = await at({ limit: 10, cursor: first.nextCursor });
      const third = await at({ limit: 10, cursor: second.nextCursor });
      expect([first.nextCursor, second.nextCursor]).toEqual(['10', '20']);
      expect(Object.hasOwn(third, 'nextCursor')).toBe(false);
      expect((third.violations as Json[]).length).toBe(3);
      expect([
        ...(first.violations as Json[]),
        ...(second.violations as Json[]),
        ...(third.violations as Json[]),
      ]).toEqual((await coreReport(exampleCopy())).violations);
    });

    test('a page that ends at the last violation has no nextCursor', async () => {
      const full = await at({ limit: 23 });
      expect((full.violations as Json[]).length).toBe(23);
      expect(Object.hasOwn(full, 'nextCursor')).toBe(false);
      const last = await at({ limit: 1, cursor: '22' });
      expect(last.violations).toEqual([
        (await coreReport(exampleCopy())).violations[22],
      ]);
      expect(Object.hasOwn(last, 'nextCursor')).toBe(false);
    });

    test('a cursor at the total: an empty page with the counts', async () => {
      const page = await at({ cursor: '23' });
      expect(page).toMatchObject({ total: 23, violations: [], checked: 27 });
      expect(Object.hasOwn(page, 'nextCursor')).toBe(false);
    });
  });

  test('the gate carries the errors of the view, not its warnings', async () => {
    const files = unreadableEntityFiles();
    const tagged = withFile(
      files,
      'entities/tag.yaml',
      `# a comment\n${files['entities/tag.yaml']!}`,
    );
    const c = await start(tagged);
    const result = await c.call('check_naming', {});
    expect(result.structuredContent).toEqual({
      error: {
        code: 'model-invalid',
        message: 'The model has 2 validation error(s); see validate_model',
        issues: BAD,
        issueTotal: 2,
      },
    });
  });

  test('warnings alone do not stop it', async () => {
    const files = exampleCopy();
    const c = await start(
      withFile(
        files,
        'entities/tag.yaml',
        `# a comment\n${files['entities/tag.yaml']!}`,
      ),
    );
    const result = await c.call('check_naming', {});
    expect(result.isError).toBe(false);
    expect(result.structuredContent).toMatchObject({ checked: 27, total: 23 });
  });

  describe('AC-17 읽지 못한 파일', () => {
    test('AC-17 entities/bad.yaml: model-invalid with its two schema errors', async () => {
      const c = await start(unreadableEntityFiles());
      const result = await c.call('check_naming', {});
      expect(result.structuredContent).toEqual({
        error: {
          code: 'model-invalid',
          message: 'The model has 2 validation error(s); see validate_model',
          issues: BAD,
          issueTotal: 2,
        },
      });
    });
  });

  describe('AC-20 같은 id의 모델 둘', () => {
    test('AC-20 check_naming of model a: no tool error, checked 27', async () => {
      const c = await start(twoCopiesFiles());
      const result = await c.call('check_naming', { model: 'a' });
      expect(result.isError).toBe(false);
      expect(result.structuredContent).toMatchObject({
        model: { dir: 'a', id: 'shop', name: '쇼핑몰' },
        checked: 27,
        violationCount: 23,
      });
    });
  });

  describe('AC-25 얹은 보기의 자리', () => {
    test('AC-25 a changeset: the new attribute’s violation at /attributes/0/name, no violation placed', async () => {
      const c = await start(exampleCopy());
      const made = (await c.call('add_attribute', NEWATTR))
        .structuredContent as { changeset: { id: string } };
      const value = (
        await c.call('check_naming', { changeset: made.changeset.id })
      ).structuredContent as Json;
      const violations = value.violations as Json[];
      expect(violations).toContainEqual(
        expect.objectContaining({
          kind: 'unknown-word',
          file: 'entities/order.yaml',
          path: '/attributes/0/name',
          attribute: 'newattr',
        }),
      );
      expect(violations.length).toBeGreaterThan(0);
      for (const v of violations) {
        expect(Object.hasOwn(v, 'line')).toBe(false);
        expect(Object.hasOwn(v, 'column')).toBe(false);
      }
    });

    test('AC-25 without the changeset every violation has its line and column', async () => {
      const c = await start(exampleCopy());
      await c.call('add_attribute', NEWATTR);
      const value = (await c.call('check_naming', {}))
        .structuredContent as Json;
      const violations = value.violations as Json[];
      expect(violations).toHaveLength(23);
      for (const v of violations) {
        expect(typeof v.line).toBe('number');
        expect(typeof v.column).toBe('number');
      }
    });

    test('AC-25 model-invalid under a changeset: issues without line', async () => {
      const files = withFile(
        unreadableEntityFiles(),
        changesetFile('hand'),
        handChangeset([
          { type: 'entity.update', id: 'tag', set: { name: '꼬리표' } },
        ]),
      );
      const c = await start(files);
      const result = await c.call('check_naming', { changeset: 'hand' });
      expect(result.structuredContent).toEqual({
        error: {
          code: 'model-invalid',
          message: 'The model has 2 validation error(s); see validate_model',
          issues: BAD.map(noPlace),
          issueTotal: 2,
        },
      });
    });
  });
});

describe('check_naming: 5단계 리뷰', () => {
  let open: Connected[] = [];
  const start = async (...args: Parameters<typeof serve>) => {
    const c = await serve(...args);
    open.push(c);
    return c;
  };
  afterEach(async () => {
    for (const c of open) await c.close();
    open = [];
  });

  /** The example with the word 태그 (`tag`) without an abbreviation: two attributes not assessable. */
  const unassessable = (): Files => {
    const files = exampleCopy();
    const path = 'dictionary/standard.yaml';
    const text = files[path]!;
    const terms = ['', 'terms', ''].join('\n').replace('terms', 'terms:');
    expect(text.split(terms)).toHaveLength(2);
    return withFile(
      files,
      path,
      text.replace(
        terms,
        ['', '  - id: tag', '    name: 태그', 'terms:', ''].join('\n'),
      ),
    );
  };

  test('two attributes not assessable: checked 25, compliant 4, unassessable 2, rate 16, violationCount 21, total 23', async () => {
    const c = await start(unassessable());
    const value = (await c.call('check_naming', {})).structuredContent as Json;
    expect(value).toMatchObject({
      checked: 25,
      compliant: 4,
      unassessable: 2,
      rate: 16,
      violationCount: 21,
      total: 23,
    });
  });

  test('kinds unassessable: total 2, violationCount 21', async () => {
    const c = await start(unassessable());
    const value = (await c.call('check_naming', { kinds: ['unassessable'] }))
      .structuredContent as Json & { violations: Json[] };
    expect(value).toMatchObject({ total: 2, violationCount: 21 });
    expect(value.violations.map((v) => v.kind)).toEqual([
      'unassessable',
      'unassessable',
    ]);
  });

  test('the default page is 100: more violations give 100 and nextCursor "100"', async () => {
    const lines = [
      'id: memo',
      'name: 메모',
      'physical:',
      '  name: MEMO',
      'attributes:',
    ];
    for (let i = 0; i < 120; i += 1) {
      lines.push(
        `  - id: memo_${i}`,
        `    name: 메모${i}`,
        '    domain: number',
      );
    }
    const c = await start(
      withFile(exampleCopy(), 'entities/memo.yaml', `${lines.join('\n')}\n`),
    );
    const value = (await c.call('check_naming', {}))
      .structuredContent as Json & {
      violations: Json[];
    };
    expect(value.total as number).toBeGreaterThan(100);
    expect(value.violations).toHaveLength(100);
    expect(value.nextCursor).toBe('100');
  });

  test('one error is enough for model-invalid: issueTotal 1', async () => {
    const c = await start(
      withFile(
        exampleCopy(),
        'entities/bad.yaml',
        ['id: bad', 'name: 3', 'attributes: []', ''].join('\n'),
      ),
    );
    const error = (
      (await c.call('check_naming', {})).structuredContent as { error: Json }
    ).error;
    expect(error).toMatchObject({
      code: 'model-invalid',
      message: 'The model has 1 validation error(s); see validate_model',
      issueTotal: 1,
    });
  });
});
