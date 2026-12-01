import type { DdlIssue, Issue } from '@erdmaker/core';
import { describe, expect, test } from 'vitest';
import {
  describeError as cliDescribeError,
  oneLine as cliOneLine,
} from '../../cli/src/main.js';
import {
  ddlResult,
  errorResult,
  errorText,
  successResult,
  ToolFailure,
  type ToolErrorBody,
} from './errors.js';
import {
  ddlIssueLine,
  describeError,
  issueLine,
  listText,
  MAX_MESSAGE,
  oneLine,
} from './text.js';

/** Appendix C.3's create_relationship refusal, written by hand. */
const C3_BODY: ToolErrorBody = {
  code: 'validation',
  message:
    'The command would break the model: relationship "order_order" needs a rolename for "order.ord_no": a self-reference needs one',
  issues: [
    {
      rule: 'R04',
      severity: 'error',
      file: 'shop/relationships/order_order.yaml',
      path: '',
      message:
        '"order_order": order.ord_no must migrate to exactly one attribute of "order" (found 0)',
    },
  ],
  index: 0,
  command: {
    type: 'relationship.create',
    kind: 'non-identifying',
    parent: 'order',
    child: 'order',
  },
  rolenameNeeds: [
    { attribute: 'ord_no', needed: true, reason: 'self-reference' },
  ],
};

const issue = (n: number, more: Partial<Issue> = {}): Issue => ({
  rule: 'schema',
  severity: 'error',
  file: `entities/e${n}.yaml`,
  path: '',
  message: `problem ${n}`,
  ...more,
});

const STALE_LINE =
  'The pending changeset c1 no longer applies to the files. Fix the files, or start over with newChangeset: true.';

const linesOf = (body: ToolErrorBody) => errorText(body).split('\n');

describe('오류의 모양 (FR-10, FR-11)', () => {
  test('the three lines of appendix C.3', () => {
    expect(errorText(C3_BODY)).toBe(
      [
        'validation: The command would break the model: relationship "order_order" needs a rolename for "order.ord_no": a self-reference needs one',
        'shop/relationships/order_order.yaml: "order_order": order.ord_no must migrate to exactly one attribute of "order" (found 0) [R04]',
        'rolename needed for "ord_no": self-reference',
      ].join('\n'),
    );
  });

  test('an error result: isError, the body under error, the text as the one content', () => {
    const result = errorResult(C3_BODY);
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toEqual({
      error: { ...C3_BODY, issueTotal: 1 },
    });
    expect(result.content).toEqual([
      { type: 'text', text: errorText(C3_BODY) },
    ]);
  });

  test('the keys of the error in the order of the FR-11 table', () => {
    const result = errorResult({
      models: ['a'],
      rolenameNeeds: [],
      changeset: 'c1',
      stale: true,
      command: {},
      index: 1,
      issues: [issue(1)],
      message: 'm',
      code: 'not-found',
    });
    expect(
      Object.keys((result.structuredContent as { error: object }).error),
    ).toEqual([
      'code',
      'message',
      'issues',
      'issueTotal',
      'index',
      'command',
      'changeset',
      'stale',
      'rolenameNeeds',
      'models',
    ]);
  });

  test('all thirteen keys, given in reverse: the order of the FR-11 table', () => {
    const result = errorResult({
      changesets: ['x'],
      models: ['a'],
      rolenameNeeds: [
        { attribute: 'a', needed: true, reason: 'self-reference' },
      ],
      generatedKey: { entity: 'e', key: 'pk', kind: 'primary' },
      generated: {
        entity: 'e',
        attribute: 'a',
        relationship: 'r',
        parentAttribute: 'p',
      },
      stale: true,
      changeset: 'c1',
      command: {},
      index: 1,
      issueTotal: 1,
      issues: [issue(1)],
      message: 'm',
      code: 'not-found',
    } as ToolErrorBody);
    expect(
      Object.keys((result.structuredContent as { error: object }).error),
    ).toEqual([
      'code',
      'message',
      'issues',
      'issueTotal',
      'index',
      'command',
      'changeset',
      'stale',
      'generated',
      'generatedKey',
      'rolenameNeeds',
      'models',
      'changesets',
    ]);
  });

  test('models and changesets are cut at ten (FR-11)', () => {
    const many = Array.from({ length: 12 }, (_, i) => `m${i}`);
    const result = errorResult({
      code: 'model-required',
      message: 'm',
      models: many,
      changesets: many,
    });
    const error = (result.structuredContent as { error: ToolErrorBody }).error;
    expect(error.models).toEqual(many.slice(0, 10));
    expect(error.changesets).toEqual(many.slice(0, 10));
  });

  test('a success leaves out the keys whose value is undefined (appendix B)', () => {
    const result = successResult({
      model: 'x',
      nextCursor: undefined,
      total: 1,
    });
    expect(result.structuredContent).toEqual({ model: 'x', total: 1 });
    expect(Object.keys(result.structuredContent as object)).toEqual([
      'model',
      'total',
    ]);
  });

  test('the DDL success leaves out the keys whose value is undefined too (3단계 리뷰)', () => {
    const result = ddlResult({
      model: 'x',
      nextLine: undefined,
      lines: 1,
      text: 'CREATE TABLE t ();\n',
    });
    expect(Object.keys(result.structuredContent as object)).toEqual([
      'model',
      'lines',
      'text',
    ]);
    expect(result.content).toEqual([
      { type: 'text', text: '{"model":"x","lines":1}' },
      { type: 'text', text: 'CREATE TABLE t ();\n' },
    ]);
  });

  test('a code and a message only: one line, no other key', () => {
    const body: ToolErrorBody = {
      code: 'no-model',
      message: 'No model found in the opened folder',
    };
    expect(errorText(body)).toBe(
      'no-model: No model found in the opened folder',
    );
    expect(errorResult(body).structuredContent).toEqual({ error: body });
  });

  test('150 issues: 100 kept, issueTotal 150, 20 lines and "… 130 more"', () => {
    const issues = Array.from({ length: 150 }, (_, n) => issue(n));
    const body: ToolErrorBody = {
      code: 'model-invalid',
      message: 'The model has 150 validation error(s); see validate_model',
      issues,
    };
    const error = (
      errorResult(body).structuredContent as {
        error: ToolErrorBody;
      }
    ).error;
    expect(error.issues).toEqual(issues.slice(0, 100));
    expect(error.issueTotal).toBe(150);
    const lines = linesOf(body);
    expect(lines).toHaveLength(22);
    expect(lines.slice(1, 21)).toEqual(
      issues.slice(0, 20).map((item) => issueLine(item)),
    );
    expect(lines[21]).toBe('… 130 more');
    expect(errorResult(body).content).toEqual([
      { type: 'text', text: lines.join('\n') },
    ]);
  });

  test('"… <n> more" counts from issueTotal, not from the 100 kept', () => {
    const issues = Array.from({ length: 100 }, (_, n) => issue(n));
    expect(
      linesOf({ code: 'validation', message: 'm', issues, issueTotal: 250 }).at(
        -1,
      ),
    ).toBe('… 230 more');
  });

  test('20 issues: no "more" line; 21: "… 1 more"', () => {
    const twenty = Array.from({ length: 20 }, (_, n) => issue(n));
    expect(
      linesOf({ code: 'validation', message: 'm', issues: twenty }),
    ).toHaveLength(21);
    const lines = linesOf({
      code: 'validation',
      message: 'm',
      issues: [...twenty, issue(20)],
    });
    expect(lines).toHaveLength(22);
    expect(lines[21]).toBe('… 1 more');
  });

  test('an empty issues list is no issues', () => {
    const result = errorResult({
      code: 'invalid-command',
      message: '/commands must NOT have fewer than 1 items',
      issues: [],
    });
    expect(result.structuredContent).toEqual({
      error: {
        code: 'invalid-command',
        message: '/commands must NOT have fewer than 1 items',
      },
    });
  });

  test('the issue lines: with a place, without one, a warning', () => {
    expect(issueLine(issue(1))).toBe('entities/e1.yaml: problem 1 [schema]');
    expect(issueLine(issue(1, { line: 3, column: 5 }))).toBe(
      'entities/e1.yaml:3:5: problem 1 [schema]',
    );
    expect(issueLine(issue(1, { severity: 'warning', rule: 'R07' }))).toBe(
      'entities/e1.yaml: warning: problem 1 [R07]',
    );
  });

  test('a DdlIssue line ends with its code', () => {
    const ddl: DdlIssue = {
      code: 'duplicate-name',
      severity: 'error',
      file: 'entities/tag.yaml',
      path: '/attributes/1',
      message:
        'attribute "tag_nm" of entity "tag": column name "TAG_NO" is already used by attribute "tag_no"',
    };
    const line =
      'entities/tag.yaml: attribute "tag_nm" of entity "tag": column name "TAG_NO" is already used by attribute "tag_no" [duplicate-name]';
    expect(ddlIssueLine(ddl)).toBe(line);
    expect(
      ddlIssueLine({ ...ddl, severity: 'warning', line: 7, column: 3 }),
    ).toBe(
      'entities/tag.yaml:7:3: warning: attribute "tag_nm" of entity "tag": column name "TAG_NO" is already used by attribute "tag_no" [duplicate-name]',
    );
    expect(
      errorText({
        code: 'export-failed',
        message: 'The DDL was not generated: 1 error(s)',
        issues: [ddl],
      }),
    ).toBe(`export-failed: The DDL was not generated: 1 error(s)\n${line}`);
  });

  test('a rolename need with a suggestion', () => {
    expect(
      linesOf({
        code: 'validation',
        message: 'm',
        rolenameNeeds: [
          {
            attribute: 'ord_no',
            needed: true,
            reason: 'name-clash',
            suggestion: {
              name: '원주문번호',
              physical: { name: 'ORG_ORD_NO' },
            },
          },
          { attribute: 'tag_no', needed: true, reason: 'self-reference' },
        ],
      }),
    ).toEqual([
      'validation: m',
      'rolename needed for "ord_no": name-clash; suggested name: 원주문번호',
      'rolename needed for "tag_no": self-reference',
    ]);
  });

  test('stale: the last line names the changeset', () => {
    expect(
      linesOf({
        code: 'not-found',
        message: 'commands[4]: entity "order" does not exist',
        index: 4,
        changeset: 'c1',
        stale: true,
      }),
    ).toEqual([
      'not-found: commands[4]: entity "order" does not exist',
      STALE_LINE,
    ]);
  });

  test('the order of the lines: issues, more, rolename needs, stale', () => {
    const issues = Array.from({ length: 21 }, (_, n) => issue(n));
    const lines = linesOf({
      code: 'validation',
      message: 'm',
      issues,
      changeset: 'c1',
      stale: true,
      rolenameNeeds: [
        { attribute: 'ord_no', needed: true, reason: 'self-reference' },
      ],
    });
    expect(lines.slice(21)).toEqual([
      '… 1 more',
      'rolename needed for "ord_no": self-reference',
      STALE_LINE,
    ]);
  });

  test('a changeset without stale (invalid-command) has no stale line', () => {
    expect(
      linesOf({
        code: 'invalid-command',
        message: '/commands must NOT have fewer than 1 items',
        changeset: 'c1',
      }),
    ).toEqual(['invalid-command: /commands must NOT have fewer than 1 items']);
  });

  test('each line is made one line; the structured values are not', () => {
    const body: ToolErrorBody = {
      code: 'not-found',
      message: 'entity "a\nb" does not exist',
      issues: [issue(1, { file: 'entities/x\ty.yaml', message: 'p\u2028q' })],
    };
    expect(linesOf(body)).toEqual([
      'not-found: entity "a\\nb" does not exist',
      'entities/x\\ty.yaml: p\\u{2028}q [schema]',
    ]);
    const error = (
      errorResult(body).structuredContent as { error: ToolErrorBody }
    ).error;
    expect(error.message).toBe('entity "a\nb" does not exist');
    expect(error.issues).toEqual(body.issues);
  });

  test('errorResult leaves the body it was given as it was', () => {
    const issues = Array.from({ length: 101 }, (_, n) => issue(n));
    const body: ToolErrorBody = { code: 'validation', message: 'm', issues };
    errorResult(body);
    expect(body).toEqual({ code: 'validation', message: 'm', issues });
    expect(issues).toHaveLength(101);
  });

  test('ToolFailure carries the body and its message', () => {
    const failure = new ToolFailure({ code: 'io', message: 'EACCES: denied' });
    expect(failure).toBeInstanceOf(Error);
    expect(failure.name).toBe('ToolFailure');
    expect(failure.message).toBe('EACCES: denied');
    expect(failure.body).toEqual({ code: 'io', message: 'EACCES: denied' });
  });

  test('a success: the value as structuredContent and its JSON as the one content', () => {
    const value = { model: { dir: '.', id: 'shop', name: '쇼핑몰' }, total: 0 };
    const result = successResult(value);
    expect(result).toEqual({
      content: [{ type: 'text', text: JSON.stringify(value) }],
      structuredContent: value,
    });
    expect(result.isError).toBeUndefined();
  });

  test('generate_ddl: two contents, the JSON without text and the text as it is', () => {
    const value = {
      model: { dir: '.', id: 'shop', name: '쇼핑몰' },
      dialect: 'mysql',
      text: '-- erdmaker DDL export\r\n\tCREATE TABLE x;\n',
      totalLines: 2,
    };
    const result = ddlResult(value);
    expect(result.structuredContent).toEqual(value);
    expect(result.content).toEqual([
      {
        type: 'text',
        text: JSON.stringify({
          model: value.model,
          dialect: 'mysql',
          totalLines: 2,
        }),
      },
      { type: 'text', text: '-- erdmaker DDL export\r\n\tCREATE TABLE x;\n' },
    ]);
    expect(result.isError).toBeUndefined();
  });

  test('listText: ten at most, then ", …"', () => {
    const ids = Array.from({ length: 11 }, (_, n) => `m${n}`);
    expect(listText([])).toBe('');
    expect(listText(['a'])).toBe('a');
    expect(listText(ids.slice(0, 10))).toBe(
      'm0, m1, m2, m3, m4, m5, m6, m7, m8, m9',
    );
    expect(listText(ids)).toBe('m0, m1, m2, m3, m4, m5, m6, m7, m8, m9, …');
  });

  test('MAX_MESSAGE is 500 code points, as in the CLI', () => {
    expect(MAX_MESSAGE).toBe(500);
  });

  test('describeError cuts at 500 code points', () => {
    const five = 'a'.repeat(500);
    expect(describeError(new Error(five))).toBe(five);
    expect(describeError(new Error(`${five}b`))).toBe(`${five}…`);
    const pairs = '😀'.repeat(501);
    expect(describeError(pairs)).toBe(`${'😀'.repeat(500)}…`);
  });
});

describe('CLI와 같은 한 줄 규칙과 자르기 (동기화)', () => {
  test('oneLine: every code point from U+0000 to U+3000 alone and in a text', () => {
    const different: string[] = [];
    for (let point = 0; point <= 0x3000; point += 1) {
      const char = String.fromCodePoint(point);
      const text = `a${char}b`;
      if (
        oneLine(char) !== cliOneLine(char) ||
        oneLine(text) !== cliOneLine(text)
      ) {
        different.push(point.toString(16));
      }
    }
    expect(different).toEqual([]);
  });

  test('oneLine: lone surrogates, pairs, and the ends of the ranges', () => {
    for (const text of [
      '\ud800',
      '\udfff',
      'a\udc00b',
      '\ud83d\ude00',
      '\ude00\ud83d',
      '\u2027\u2028\u202e\u202f',
      '\u2065\u2066\u2069\u206a',
      '\u007e\u007f\u009f\u00a0',
      'dir\\file',
      '',
    ]) {
      expect(oneLine(text)).toBe(cliOneLine(text));
    }
  });

  test('describeError: 500, 501, a 501 of surrogate pairs, and a pair at the cut', () => {
    for (const text of [
      'a'.repeat(500),
      'a'.repeat(501),
      '😀'.repeat(501),
      `${'a'.repeat(499)}😀b`,
      `${'a'.repeat(499)}😀`,
      '',
    ]) {
      expect(describeError(new Error(text))).toBe(
        cliDescribeError(new Error(text)),
      );
      expect(describeError(text)).toBe(cliDescribeError(text));
    }
  });

  test('describeError: values that are not Errors', () => {
    for (const value of [
      42,
      null,
      undefined,
      { toString: () => 'custom' },
      Object.create(null) as object,
      Symbol('s'),
      ['a', 'b'],
    ]) {
      expect(describeError(value)).toBe(cliDescribeError(value));
    }
  });

  test('describeError: an object whose message throws when read', () => {
    const hostile = new Error('x');
    Object.defineProperty(hostile, 'message', {
      get() {
        throw new Error('no');
      },
    });
    const hostileString = {
      toString() {
        throw new Error('no');
      },
    };
    expect(describeError(hostile)).toBe(cliDescribeError(hostile));
    expect(describeError(hostileString)).toBe(cliDescribeError(hostileString));
    expect(describeError(hostile)).toBe('unknown error');
  });
});
