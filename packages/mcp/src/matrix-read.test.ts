import { afterEach, describe, expect, test, vi } from 'vitest';
import { serve, type Connected } from '../testing/connect.js';
import { exampleCopy, memoryFs } from '../testing/files.js';
import {
  brokenChangeset,
  brokenManifestA,
  COLLISION_ID,
  duplicateEntities,
  duplicateSubjectAreas,
  emptyFs,
  idCollision,
  listDenied,
  malformedList,
  twoCopies,
  withPending,
} from '../testing/fixtures.js';
import { forbiddenFs, type CountingFs } from '../testing/fs.js';

/** The five read tools with their required fields (appendix A.1). */
const TOOLS: readonly [string, Record<string, unknown>][] = [
  ['list_entities', {}],
  ['get_entity', { entity: 'order' }],
  ['search_model', { query: '주문' }],
  ['get_subject_area', {}],
  ['lookup_term', { name: '주문번호' }],
];

interface Row {
  code: string;
  fs: () => CountingFs | Promise<CountingFs>;
  args: Record<string, unknown>;
  error: (tool: string) => Record<string, unknown>;
}

const INTERNAL = 'entry.name.endsWith is not a function';

/** Plan chapter 1, "공통 행": one per code, each tool with auto-apply off. */
const COMMON: readonly Row[] = [
  {
    code: 'invalid-input',
    fs: () => forbiddenFs(memoryFs(exampleCopy())),
    args: { bogus: 1 },
    error: () => ({
      code: 'invalid-input',
      message: '/ must NOT have additional properties: "bogus"',
    }),
  },
  {
    code: 'no-model',
    fs: emptyFs,
    args: {},
    error: () => ({
      code: 'no-model',
      message: 'No model found in the opened folder',
    }),
  },
  {
    code: 'model-required',
    fs: twoCopies,
    args: {},
    error: () => ({
      code: 'model-required',
      message: 'Several models (2): a, b; pass "model"',
      models: ['a', 'b'],
    }),
  },
  {
    code: 'model-not-found',
    fs: twoCopies,
    args: { model: 'c' },
    error: () => ({
      code: 'model-not-found',
      message: 'No model at "c". Models: a, b',
      models: ['a', 'b'],
    }),
  },
  {
    code: 'model-unreadable',
    fs: brokenManifestA,
    args: { model: 'a' },
    error: () => ({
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
    }),
  },
  {
    code: 'changeset-not-found',
    fs: withPending,
    args: { changeset: 'nope' },
    error: () => ({
      code: 'changeset-not-found',
      message: 'No changeset "nope" for model ".". Pending: a1, b1',
      changesets: ['a1', 'b1'],
    }),
  },
  {
    code: 'changeset-invalid',
    fs: brokenChangeset,
    args: { changeset: 'bad' },
    error: () => ({
      code: 'changeset-invalid',
      message: 'Changeset bad is not JSON',
    }),
  },
  {
    code: 'changeset-stale',
    fs: idCollision,
    args: { changeset: COLLISION_ID },
    error: () => ({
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
    }),
  },
  {
    code: 'io',
    fs: listDenied,
    args: {},
    error: () => ({
      code: 'io',
      message: "EACCES: permission denied, scandir ''",
    }),
  },
  {
    code: 'internal',
    fs: malformedList,
    args: {},
    error: () => ({ code: 'internal', message: INTERNAL }),
  },
];

const CASES = TOOLS.flatMap(([tool, required]) =>
  COMMON.map((row) => [tool, row.code, required, row] as const),
);

/** Plan chapter 1, "도구 자신의 행" of `matrix-read`. */
const OWN: readonly [
  string,
  string,
  () => CountingFs,
  Record<string, unknown>,
  string,
][] = [
  [
    'list_entities',
    'not-found',
    () => twoCopies(),
    { model: 'a', subjectArea: 'x' },
    'subject area "x" does not exist',
  ],
  [
    'get_entity',
    'not-found',
    () => twoCopies(),
    { model: 'a', entity: 'nope' },
    'entity "nope" does not exist',
  ],
  [
    'get_subject_area',
    'not-found',
    () => twoCopies(),
    { model: 'a', subjectArea: 'x' },
    'subject area "x" does not exist',
  ],
  [
    'list_entities',
    'ambiguous-target',
    duplicateSubjectAreas,
    { subjectArea: 'sa_dup' },
    'subject area "sa_dup" is not unique in the model',
  ],
  [
    'get_entity',
    'ambiguous-target',
    duplicateEntities,
    { entity: 'dup' },
    'entity "dup" is not unique in the model',
  ],
  [
    'get_subject_area',
    'ambiguous-target',
    duplicateSubjectAreas,
    { subjectArea: 'sa_dup' },
    'subject area "sa_dup" is not unique in the model',
  ],
];

describe('C.1 오류 행렬: 읽기', () => {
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
      const result = await c.call(tool, { ...required, ...row.args });
      expect(result.isError).toBe(true);
      expect(result.structuredContent).toEqual({ error: row.error(tool) });
      expect(result.texts[0]!.split('\n')[0]).toBe(
        `${code}: ${row.error(tool).message as string}`,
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
    async (tool, _code, fs, args, message) => {
      const c = await serve(fs());
      open.push(c);
      const result = await c.call(tool, args);
      expect(result.isError).toBe(true);
      expect(result.structuredContent).toEqual({
        error: { code: _code, message },
      });
      expect(result.texts).toEqual([`${_code}: ${message}`]);
    },
  );
});
