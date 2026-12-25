import { afterEach, describe, expect, test, vi } from 'vitest';
import { serve, type Connected } from '../testing/connect.js';
import { exampleCopy, memoryFs } from '../testing/files.js';
import {
  brokenChangeset,
  brokenManifestA,
  COLLISION_ID,
  emptyFs,
  idCollision,
  listDenied,
  malformedList,
  tagColumnClash,
  twoCopies,
  unreadableEntity,
  withPending,
} from '../testing/fixtures.js';
import { forbiddenFs, type CountingFs } from '../testing/fs.js';

/** The check and generate tools with their required fields (appendix A.4). */
const TOOLS: readonly [string, Record<string, unknown>][] = [
  ['validate_model', {}],
  ['check_naming', {}],
  ['generate_ddl', { dialect: 'postgresql' }],
];

interface Row {
  code: string;
  fs: () => CountingFs | Promise<CountingFs>;
  args: Record<string, unknown>;
  /** What `validate_model` is given instead of `args` (plan chapter 1). */
  validateArgs?: Record<string, unknown>;
  error: Record<string, unknown>;
}

/** `issue` without `line` and `column`. */
const noPlace = (issue: Record<string, unknown>): Record<string, unknown> => {
  const copy = { ...issue };
  delete copy.line;
  delete copy.column;
  return copy;
};

/**
 * What `validate_model` gives for `row`: given a changeset there, its
 * issues have no places (appendix B, the lead's answer 8).
 */
const validateError = (row: Row): Record<string, unknown> =>
  row.validateArgs?.changeset !== undefined && Array.isArray(row.error.issues)
    ? {
        ...row.error,
        issues: (row.error.issues as Record<string, unknown>[]).map(noPlace),
      }
    : row.error;

const INTERNAL = 'entry.name.endsWith is not a function';

/** Plan chapter 1, "공통 행": one per code, each tool with auto-apply off. */
const COMMON: readonly Row[] = [
  {
    code: 'invalid-input',
    fs: () => forbiddenFs(memoryFs(exampleCopy())),
    args: { bogus: 1 },
    error: {
      code: 'invalid-input',
      message: '/ must NOT have additional properties: "bogus"',
    },
  },
  {
    code: 'no-model',
    fs: emptyFs,
    args: {},
    error: { code: 'no-model', message: 'No model found in the opened folder' },
  },
  {
    code: 'model-required',
    fs: twoCopies,
    args: {},
    // Without a changeset validate_model takes several models (FR-09).
    validateArgs: { changeset: 'x' },
    error: {
      code: 'model-required',
      message: 'Several models (2): a, b; pass "model"',
      models: ['a', 'b'],
    },
  },
  {
    code: 'model-not-found',
    fs: twoCopies,
    args: { model: 'c' },
    error: {
      code: 'model-not-found',
      message: 'No model at "c". Models: a, b',
      models: ['a', 'b'],
    },
  },
  {
    code: 'model-unreadable',
    fs: brokenManifestA,
    args: { model: 'a' },
    // Without a changeset validate_model reports the broken model.yaml (decision 32).
    validateArgs: { model: 'a', changeset: 'x' },
    error: {
      code: 'model-unreadable',
      message:
        "Cannot read the model at a: / must have required property 'formatVersion'",
      issues: [
        {
          rule: 'schema',
          severity: 'error',
          file: 'a/model.yaml',
          path: '',
          line: 1,
          column: 1,
          message: "/ must have required property 'formatVersion'",
        },
        {
          rule: 'schema',
          severity: 'error',
          file: 'a/model.yaml',
          path: '/name',
          line: 2,
          column: 1,
          message: '/name must be string',
        },
      ],
      issueTotal: 2,
    },
  },
  {
    code: 'changeset-not-found',
    fs: withPending,
    args: { changeset: 'nope' },
    error: {
      code: 'changeset-not-found',
      message: 'No changeset "nope" for model ".". Pending: a1, b1',
      changesets: ['a1', 'b1'],
    },
  },
  {
    code: 'changeset-invalid',
    fs: brokenChangeset,
    args: { changeset: 'bad' },
    error: { code: 'changeset-invalid', message: 'Changeset bad is not JSON' },
  },
  {
    code: 'changeset-stale',
    fs: idCollision,
    args: { changeset: COLLISION_ID },
    error: {
      code: 'changeset-stale',
      message: `Changeset ${COLLISION_ID} no longer gives the same attribute ids: "delivery.ord_no" is not the attribute migrated from "ord_no" by "order_delivery"`,
      changeset: COLLISION_ID,
      stale: true,
      generated: {
        entity: 'delivery',
        attribute: 'ord_no',
        relationship: 'order_delivery',
        parentAttribute: 'ord_no',
      },
    },
  },
  {
    code: 'io',
    fs: listDenied,
    args: {},
    error: { code: 'io', message: "EACCES: permission denied, scandir ''" },
  },
  {
    code: 'internal',
    fs: malformedList,
    args: {},
    error: { code: 'internal', message: INTERNAL },
  },
];

const CASES = TOOLS.flatMap(([tool, required]) =>
  COMMON.map((row) => [tool, row.code, required, row] as const),
);

/** `entities/bad.yaml` (`id: bad`, `name: 3`) as the files' view reports it. */
const BAD_ISSUES = [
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

/** Plan chapter 1, "도구 자신의 행" of `matrix-check`. */
const OWN: readonly [
  string,
  string,
  () => CountingFs,
  Record<string, unknown>,
  Record<string, unknown>,
][] = [
  [
    'check_naming',
    'model-invalid',
    unreadableEntity,
    {},
    {
      code: 'model-invalid',
      message: 'The model has 2 validation error(s); see validate_model',
      issues: BAD_ISSUES,
      issueTotal: 2,
    },
  ],
  [
    'generate_ddl',
    'model-invalid',
    unreadableEntity,
    { dialect: 'postgresql' },
    {
      code: 'model-invalid',
      message: 'The model has 2 validation error(s); see validate_model',
      issues: BAD_ISSUES,
      issueTotal: 2,
    },
  ],
  [
    'generate_ddl',
    'export-failed',
    tagColumnClash,
    { dialect: 'mysql' },
    {
      code: 'export-failed',
      message: 'The DDL was not generated: 1 error(s)',
      issues: [
        {
          code: 'duplicate-name',
          severity: 'error',
          file: 'entities/tag.yaml',
          path: '/attributes/1',
          line: 12,
          column: 5,
          message:
            'attribute "tag_nm" of entity "tag": column name "TAG_NO" is already used by attribute "tag_no"',
        },
      ],
      issueTotal: 1,
    },
  ],
];

describe('C.1 오류 행렬: 검증과 생성', () => {
  let open: Connected[] = [];
  afterEach(async () => {
    for (const c of open) await c.close();
    open = [];
    vi.restoreAllMocks();
  });

  test.each(CASES)(
    '%s %s auto-apply off',
    async (tool, code, required, row) => {
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
      const fs = await row.fs();
      const c = await serve(fs);
      open.push(c);
      const validate = tool === 'validate_model';
      const args =
        validate && row.validateArgs !== undefined
          ? row.validateArgs
          : row.args;
      const error = validate ? validateError(row) : row.error;
      const result = await c.call(tool, { ...required, ...args });
      expect(result.isError).toBe(true);
      expect(result.structuredContent).toEqual({ error });
      expect(result.texts).toHaveLength(1);
      expect(result.texts[0]!.split('\n')[0]).toBe(
        `${code}: ${error.message as string}`,
      );
      expect(fs.counts.writeText).toBe(0);
      expect(fs.counts.remove).toBe(0);
      if (code === 'invalid-input') expect(fs.total()).toBe(0);
      if (code === 'internal') {
        expect(logged.mock.calls).toEqual([
          [`Unexpected error in ${tool}: ${INTERNAL}`],
        ]);
      } else {
        expect(logged).not.toHaveBeenCalled();
      }
    },
  );

  test.each(OWN)(
    '%s %s auto-apply off',
    async (tool, code, fs, args, error) => {
      const counting = fs();
      const c = await serve(counting);
      open.push(c);
      const result = await c.call(tool, args);
      expect(result.isError).toBe(true);
      expect(result.structuredContent).toEqual({ error });
      expect(result.texts).toEqual([
        [
          `${code}: ${error.message as string}`,
          ...(error.issues as Record<string, unknown>[]).map(
            (item) =>
              `${item.file as string}:${item.line as number}:${item.column as number}: ${item.message as string} [${(item.rule ?? item.code) as string}]`,
          ),
        ].join('\n'),
      ]);
      expect(counting.counts.writeText).toBe(0);
      expect(counting.counts.remove).toBe(0);
    },
  );
});
