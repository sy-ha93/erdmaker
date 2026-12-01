import { loadModel, validateProject } from '@erdmaker/core';
import { afterEach, describe, expect, test } from 'vitest';
import { serve, type Connected } from '../testing/connect.js';
import {
  D6_TEXT,
  exampleCopy,
  memoryFs,
  withFile,
  type Files,
} from '../testing/files.js';
import {
  brokenManifestA,
  changesetFile,
  D_ID,
  handChangeset,
  over,
  twoCopiesFiles,
  unreadableEntityFiles,
} from '../testing/fixtures.js';
import { countModel } from './counts.js';

type Json = Record<string, unknown>;

/** Appendix B.4: the counts of the example. */
const EXAMPLE_COUNTS = {
  entities: 10,
  relationships: 11,
  subtypes: 1,
  subjectAreas: 3,
  layouts: 2,
  words: 5,
  terms: 4,
  domains: 8,
};

/** The example's model head (FR-02). */
const HEAD = { dir: '.', id: 'shop', name: '쇼핑몰' };

/** A changeset `hand` that renames `tag`: it runs on the example. */
const RENAME_TAG = handChangeset([
  { type: 'entity.update', id: 'tag', set: { name: '꼬리표' } },
]);

/** Appendix D "깨진 `model.yaml`": the first two issues of `a`. */
const BROKEN_A = [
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
];

/** `entities/bad.yaml` (AC-17) as read: two schema errors. */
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

/** `issue` without `line` and `column`. */
const noPlace = (issue: Record<string, unknown>): Record<string, unknown> => {
  const copy = { ...issue };
  delete copy.line;
  delete copy.column;
  return copy;
};

/** The example under `prefix` with `model.yaml`'s id set to `id`. */
function copyWithId(prefix: string, id: string): Files {
  const files = exampleCopy(prefix);
  const manifest = files[`${prefix}model.yaml`]!;
  return withFile(
    files,
    `${prefix}model.yaml`,
    manifest.replace('id: shop\n', `id: ${id}\n`),
  );
}

/**
 * FR-09's project rules: `a` and `c` share the id `shop` (P01 at each),
 * `b` has its own id and a `model.yaml` inside (P02 at `b/inner`).
 */
function projectRules(): Files {
  return {
    ...exampleCopy('a/'),
    ...copyWithId('b/', 'shop_b'),
    'b/inner/model.yaml': exampleCopy()['model.yaml']!,
    ...exampleCopy('c/'),
  };
}

const P01_A = {
  rule: 'P01',
  severity: 'error',
  file: 'a/model.yaml',
  path: '/id',
  line: 2,
  column: 1,
  message: 'duplicate model id "shop" (also in c/model.yaml)',
};
const P02_B = {
  rule: 'P02',
  severity: 'error',
  file: 'b/inner/model.yaml',
  path: '',
  line: 1,
  column: 1,
  message: 'model.yaml inside another model (b/model.yaml)',
};
const P01_C = {
  rule: 'P01',
  severity: 'error',
  file: 'c/model.yaml',
  path: '/id',
  line: 2,
  column: 1,
  message: 'duplicate model id "shop" (also in a/model.yaml)',
};

const clean = (dir: string, counts: Json = EXAMPLE_COUNTS) => ({
  dir,
  errors: 0,
  warnings: 0,
  counts,
});

describe('validate_model', () => {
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

  test('appendix B.4: the example, {}: the whole result, no model key', async () => {
    const c = await start(exampleCopy());
    const result = await c.call('validate_model', {});
    expect(result.isError).toBe(false);
    expect(result.structuredContent).toEqual({
      ok: true,
      errors: 0,
      warnings: 0,
      models: [clean('.')],
      total: 0,
      issues: [],
    });
    expect(Object.keys(result.structuredContent as Json)).toEqual([
      'ok',
      'errors',
      'warnings',
      'models',
      'total',
      'issues',
    ]);
    expect(result.texts).toEqual([JSON.stringify(result.structuredContent)]);
  });

  test('model given, no changeset: model is { dir } alone', async () => {
    const c = await start(exampleCopy());
    const result = await c.call('validate_model', { model: '.' });
    expect(result.structuredContent).toEqual({
      model: { dir: '.' },
      ok: true,
      errors: 0,
      warnings: 0,
      models: [clean('.')],
      total: 0,
      issues: [],
    });
    expect(Object.keys(result.structuredContent as Json)[0]).toBe('model');
  });

  test('a changeset: model is { dir, id, name } and counts are of the view', async () => {
    const c = await start(
      withFile(exampleCopy(), changesetFile(D_ID), D6_TEXT),
    );
    const result = await c.call('validate_model', { changeset: D_ID });
    expect(result.structuredContent).toEqual({
      model: HEAD,
      ok: true,
      errors: 0,
      warnings: 0,
      models: [
        clean('.', { ...EXAMPLE_COUNTS, entities: 11, relationships: 12 }),
      ],
      total: 0,
      issues: [],
    });
  });

  test('a model and a changeset: that model alone, no project issues', async () => {
    const files = withFile(
      projectRules(),
      changesetFile('hand', 'a'),
      RENAME_TAG,
    );
    const c = await start(files);
    const result = await c.call('validate_model', {
      model: 'a',
      changeset: 'hand',
    });
    expect(result.structuredContent).toEqual({
      model: { dir: 'a', id: 'shop', name: '쇼핑몰' },
      ok: true,
      errors: 0,
      warnings: 0,
      models: [clean('a')],
      total: 0,
      issues: [],
    });
  });

  test('the counts of countModel are those of validateProject', async () => {
    const fs = memoryFs(
      withFile(
        exampleCopy(),
        'dictionary/extra.yaml',
        [
          'words:',
          '  - id: memo',
          '    name: 메모',
          '    abbreviation: MEMO',
          '',
        ].join('\n'),
      ),
    );
    const loaded = await loadModel(fs, '');
    const project = await validateProject(fs, '');
    expect(countModel(loaded.model)).toEqual(project.models[0]!.counts);
    expect(countModel(loaded.model)).toEqual({ ...EXAMPLE_COUNTS, words: 6 });
  });

  test('countModel of the example: appendix B.4', async () => {
    const loaded = await loadModel(memoryFs(exampleCopy()), '');
    expect(countModel(loaded.model)).toEqual(EXAMPLE_COUNTS);
  });

  test('a warning: ok stays true and warnings counts it', async () => {
    const files = exampleCopy();
    const c = await start(
      withFile(
        files,
        'entities/tag.yaml',
        `# a comment\n${files['entities/tag.yaml']!}`,
      ),
    );
    const value = (await c.call('validate_model', {}))
      .structuredContent as Json;
    expect(value).toMatchObject({
      ok: true,
      errors: 0,
      warnings: 1,
      models: [{ dir: '.', errors: 0, warnings: 1, counts: EXAMPLE_COUNTS }],
      total: 1,
    });
    expect(value.issues).toEqual([
      expect.objectContaining({
        rule: 'comment',
        severity: 'warning',
        file: 'entities/tag.yaml',
        line: 1,
        column: 1,
      }),
    ]);
  });

  describe('쪽', () => {
    const issuesOf = async (args: Json) => {
      const c = await start(brokenManifestA());
      return (await c.call('validate_model', { model: 'a', ...args }))
        .structuredContent as Json;
    };
    const all = async () => {
      const project = await validateProject(brokenManifestA(), '');
      return project.models[0]!.issues;
    };

    test('limit 2: three pages that join to every issue', async () => {
      const first = await issuesOf({ limit: 2 });
      const second = await issuesOf({ limit: 2, cursor: first.nextCursor });
      const third = await issuesOf({ limit: 2, cursor: second.nextCursor });
      expect([first.nextCursor, second.nextCursor, third.nextCursor]).toEqual([
        '2',
        '4',
        undefined,
      ]);
      expect([first.total, second.total, third.total]).toEqual([5, 5, 5]);
      expect([
        ...(first.issues as Json[]),
        ...(second.issues as Json[]),
        ...(third.issues as Json[]),
      ]).toEqual(await all());
      expect(Object.hasOwn(third, 'nextCursor')).toBe(false);
    });

    test('a page that ends at the last issue has no nextCursor', async () => {
      const full = await issuesOf({ limit: 5 });
      expect(full.issues).toHaveLength(5);
      expect(Object.hasOwn(full, 'nextCursor')).toBe(false);
      const last = await issuesOf({ limit: 1, cursor: '4' });
      expect(last.issues).toEqual([(await all())[4]]);
      expect(Object.hasOwn(last, 'nextCursor')).toBe(false);
    });

    test('a cursor at or past the total: an empty page', async () => {
      for (const cursor of ['5', '999999999']) {
        const page = await issuesOf({ cursor });
        expect(page.total).toBe(5);
        expect(page.issues).toEqual([]);
        expect(page.errors).toBe(5);
        expect(Object.hasOwn(page, 'nextCursor')).toBe(false);
      }
    });

    test('limit 500 is taken and 501 is invalid input', async () => {
      const c = await start(brokenManifestA());
      expect(
        (await c.call('validate_model', { model: 'a', limit: 500 }))
          .structuredContent,
      ).toMatchObject({ total: 5 });
      expect(
        (await c.call('validate_model', { model: 'a', limit: 501 }))
          .structuredContent,
      ).toEqual({
        error: { code: 'invalid-input', message: '/limit must be <= 500' },
      });
    });
  });

  describe('P02 거르기 (FR-09)', () => {
    test('model a: the P01 of a/model.yaml only', async () => {
      const c = await start(projectRules());
      const result = await c.call('validate_model', { model: 'a' });
      expect(result.structuredContent).toEqual({
        model: { dir: 'a' },
        ok: false,
        errors: 1,
        warnings: 0,
        models: [clean('a')],
        total: 1,
        issues: [P01_A],
      });
    });

    test('model b: the P02 under b, no P01', async () => {
      const c = await start(projectRules());
      const result = await c.call('validate_model', { model: 'b' });
      expect(result.structuredContent).toEqual({
        model: { dir: 'b' },
        ok: false,
        errors: 1,
        warnings: 0,
        models: [clean('b')],
        total: 1,
        issues: [P02_B],
      });
    });

    test('{}: every project issue first, then the models in their order', async () => {
      const c = await start(projectRules());
      const result = await c.call('validate_model', {});
      expect(result.structuredContent).toEqual({
        ok: false,
        errors: 3,
        warnings: 0,
        models: [clean('a'), clean('b'), clean('c')],
        total: 3,
        issues: [P01_A, P02_B, P01_C],
      });
    });

    test('a folder whose name starts with the model folder is not under it', async () => {
      const c = await start({ ...exampleCopy('a/'), ...exampleCopy('ab/') });
      const result = (await c.call('validate_model', { model: 'a' }))
        .structuredContent as Json;
      expect(result.issues).toEqual([
        {
          ...P01_A,
          message: 'duplicate model id "shop" (also in ab/model.yaml)',
        },
      ]);
      expect(result.models).toEqual([clean('a')]);
    });

    test('project issues come before the model issues of the same model', async () => {
      const files = withFile(
        projectRules(),
        'a/entities/bad.yaml',
        'id: bad\nname: 3\n',
      );
      const c = await start(files);
      const result = (await c.call('validate_model', { model: 'a' }))
        .structuredContent as Json;
      expect(result.issues).toEqual([
        P01_A,
        ...BAD.map((issue) => ({ ...issue, file: `a/${issue.file}` })),
      ]);
      expect(result.models).toEqual([
        { dir: 'a', errors: 2, warnings: 0, counts: EXAMPLE_COUNTS },
      ]);
      expect(result.errors).toBe(3);
    });
  });

  describe('AC-10 모델이 둘인 폴더', () => {
    test('AC-10 validate_model {} validates both models', async () => {
      const c = await start(twoCopiesFiles());
      const result = (await c.call('validate_model', {}))
        .structuredContent as Json;
      expect(result.models).toEqual([clean('a'), clean('b')]);
      expect(Object.hasOwn(result, 'model')).toBe(false);
    });
  });

  describe('AC-17 읽지 못한 파일', () => {
    test('AC-17 entities/bad.yaml: ok false, errors 2, the two schema errors', async () => {
      const c = await start(unreadableEntityFiles());
      const result = await c.call('validate_model', {});
      expect(result.isError).toBe(false);
      expect(result.structuredContent).toEqual({
        ok: false,
        errors: 2,
        warnings: 0,
        models: [{ dir: '.', errors: 2, warnings: 0, counts: EXAMPLE_COUNTS }],
        total: 2,
        issues: BAD,
      });
    });
  });

  describe('AC-20 같은 id의 모델 둘', () => {
    test('AC-20 validate_model {}: ok false, the first two issues are P01', async () => {
      const c = await start(twoCopiesFiles());
      const result = await c.call('validate_model', {});
      expect(result.isError).toBe(false);
      expect(result.structuredContent).toEqual({
        ok: false,
        errors: 2,
        warnings: 0,
        models: [clean('a'), clean('b')],
        total: 2,
        issues: [
          {
            ...P01_A,
            message: 'duplicate model id "shop" (also in b/model.yaml)',
          },
          {
            ...P01_A,
            file: 'b/model.yaml',
            message: 'duplicate model id "shop" (also in a/model.yaml)',
          },
        ],
      });
    });
  });

  describe('AC-24 깨진 model.yaml', () => {
    test('AC-24 model a: no tool error, { dir: "a" }, ok false, errors 5', async () => {
      const c = await start(brokenManifestA());
      const result = await c.call('validate_model', { model: 'a' });
      expect(result.isError).toBe(false);
      const value = result.structuredContent as Json;
      expect(value).toEqual({
        model: { dir: 'a' },
        ok: false,
        errors: 5,
        warnings: 0,
        models: [
          {
            dir: 'a',
            errors: 5,
            warnings: 0,
            counts: (await validateProject(brokenManifestA(), '')).models[0]!
              .counts,
          },
        ],
        total: 5,
        issues: value.issues,
      });
      const issues = value.issues as Json[];
      expect(issues.slice(0, 2)).toEqual(BROKEN_A);
      expect(issues.slice(2).map((issue) => issue.rule)).toEqual([
        'R12',
        'R12',
        'R12',
      ]);
    });

    test('AC-24 model b: { dir: "b" } alone, ok true', async () => {
      const c = await start(brokenManifestA());
      const result = await c.call('validate_model', { model: 'b' });
      expect(result.structuredContent).toEqual({
        model: { dir: 'b' },
        ok: true,
        errors: 0,
        warnings: 0,
        models: [clean('b')],
        total: 0,
        issues: [],
      });
    });

    test('AC-24 {}: both models, no model key', async () => {
      const c = await start(brokenManifestA());
      const result = (await c.call('validate_model', {}))
        .structuredContent as Json;
      expect(Object.hasOwn(result, 'model')).toBe(false);
      expect(
        (result.models as Json[]).map(({ dir, errors }) => [dir, errors]),
      ).toEqual([
        ['a', 5],
        ['b', 0],
      ]);
      expect(result.ok).toBe(false);
      expect((result.issues as Json[]).slice(0, 2)).toEqual(BROKEN_A);
    });

    test('AC-24 model b with a changeset: { dir, id, name }', async () => {
      const fs = brokenManifestA();
      await fs.writeText(changesetFile('hand', 'b'), RENAME_TAG);
      const c = await start(fs);
      const result = await c.call('validate_model', {
        model: 'b',
        changeset: 'hand',
      });
      expect(result.structuredContent).toEqual({
        model: { dir: 'b', id: 'shop', name: '쇼핑몰' },
        ok: true,
        errors: 0,
        warnings: 0,
        models: [clean('b')],
        total: 0,
        issues: [],
      });
    });

    test('AC-24 model a with a changeset: model-unreadable, before the changeset is read', async () => {
      const c = await start(brokenManifestA());
      const result = await c.call('validate_model', {
        model: 'a',
        changeset: 'x',
      });
      expect(result.structuredContent).toEqual({
        error: {
          code: 'model-unreadable',
          message:
            "Cannot read the model at a: / must have required property 'formatVersion'",
          issues: BROKEN_A.map(noPlace),
          issueTotal: 2,
        },
      });
    });
  });

  describe('AC-25 얹은 보기의 자리', () => {
    test('AC-25 a changeset on a copy with entities/bad.yaml: the issues have no line or column', async () => {
      const files = withFile(
        unreadableEntityFiles(),
        changesetFile('hand'),
        RENAME_TAG,
      );
      const c = await start(files);
      const result = await c.call('validate_model', { changeset: 'hand' });
      expect(result.isError).toBe(false);
      expect(result.structuredContent).toEqual({
        model: HEAD,
        ok: false,
        errors: 2,
        warnings: 0,
        models: [{ dir: '.', errors: 2, warnings: 0, counts: EXAMPLE_COUNTS }],
        total: 2,
        issues: BAD.map(noPlace),
      });
    });

    test('AC-25 the same copy without the changeset: the issues have their places', async () => {
      const files = withFile(
        unreadableEntityFiles(),
        changesetFile('hand'),
        RENAME_TAG,
      );
      const c = await start(over(files));
      const result = (await c.call('validate_model', {}))
        .structuredContent as Json;
      expect(result.issues).toEqual(BAD);
    });
  });
});

describe('validate_model: 5단계 리뷰', () => {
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

  /** The example with 75 unreadable entity files: 150 issues. */
  const manyIssues = (): Files => {
    const files = exampleCopy();
    for (let i = 0; i < 75; i += 1) {
      files[`entities/bad_${i}.yaml`] = [`id: bad_${i}`, 'name: 3', ''].join(
        '\n',
      );
    }
    return files;
  };

  test('the default page is 100: 150 issues give 100 and nextCursor "100"', async () => {
    const c = await start(manyIssues());
    const value = (await c.call('validate_model', {}))
      .structuredContent as Json & {
      issues: Json[];
    };
    expect(value.total).toBe(150);
    expect(value.issues).toHaveLength(100);
    expect(value.nextCursor).toBe('100');
  });

  test('the default page is 100 with a changeset too', async () => {
    const c = await start(
      withFile(
        manyIssues(),
        changesetFile('hand'),
        handChangeset([
          { type: 'entity.update', id: 'tag', set: { name: '꼬리표' } },
        ]),
      ),
    );
    const value = (await c.call('validate_model', { changeset: 'hand' }))
      .structuredContent as Json & { issues: Json[] };
    expect(value.total).toBe(150);
    expect(value.issues).toHaveLength(100);
    expect(value.nextCursor).toBe('100');
  });

  test('model "." with a copy in sub/: the P02 of sub/model.yaml is under the opened folder', async () => {
    const c = await start({ ...exampleCopy(), ...exampleCopy('sub/') });
    const value = (await c.call('validate_model', { model: '.' }))
      .structuredContent as Json & { issues: Json[] };
    expect(value.model).toEqual({ dir: '.' });
    expect(
      value.issues
        .filter((issue) => issue.rule === 'P02')
        .map((issue) => issue.file),
    ).toEqual(['sub/model.yaml']);
  });

  test('countModel is validateProject’s with a second dictionary of words, terms and domains and one layout', async () => {
    const files = withFile(
      exampleCopy(),
      'dictionary/extra.yaml',
      [
        'words:',
        '  - id: memo',
        '    name: 메모',
        '    abbreviation: MEMO',
        'terms:',
        '  - id: memo_no',
        '    name: 메모번호',
        '    words:',
        '      - memo',
        '      - "no"',
        '    physicalName: MEMO_NO',
        'domains:',
        '  - id: memo_text',
        '    name: 메모글',
        '    type:',
        '      base: string',
        '      length: 4000',
        '',
      ].join('\n'),
    );
    delete files['layouts/catalog.json'];
    const fs = memoryFs(files);
    const loaded = await loadModel(fs, '');
    const project = await validateProject(fs, '');
    expect(project.models[0]!.counts).toEqual({
      ...EXAMPLE_COUNTS,
      layouts: 1,
      words: 6,
      terms: 5,
      domains: 9,
    });
    expect(countModel(loaded.model)).toEqual(project.models[0]!.counts);
  });
});
