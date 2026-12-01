import { readFileSync } from 'node:fs';
import { ddlDialects, exportDdl, loadModel } from '@erdmaker/core';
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
  changesetFile,
  D_ID,
  handChangeset,
  tagColumnClash,
  tagColumnClashFiles,
  twoCopiesFiles,
  unreadableEntityFiles,
} from '../testing/fixtures.js';

type Json = Record<string, unknown>;

const HEAD = { dir: '.', id: 'shop', name: '쇼핑몰' };

/** The golden DDL of F06, read from the repository. */
const golden = (dialect: 'postgresql' | 'mysql'): string =>
  readFileSync(
    new URL(`../../core/src/ddl/golden/shop.${dialect}.sql`, import.meta.url),
    'utf8',
  );

const bytes = (text: string): number => Buffer.byteLength(text, 'utf8');

/**
 * The example with an entity `memo` of 120 attributes without physical
 * names: 120 `physical-name-missing` warnings.
 */
function manyWarnings(n = 120): Files {
  const lines = [
    'id: memo',
    'name: 메모',
    'physical:',
    '  name: MEMO',
    'attributes:',
  ];
  for (let i = 0; i < n; i += 1) {
    lines.push(
      `  - id: memo_${String(i).padStart(3, '0')}`,
      `    name: 메모${i}`,
      '    domain: number',
    );
  }
  return withFile(exampleCopy(), 'entities/memo.yaml', `${lines.join('\n')}\n`);
}

/** What the core exports of `files` as they are (with places). */
async function coreExport(files: Files, dialect: 'postgresql' | 'mysql') {
  const loaded = await loadModel(memoryFs(files), '');
  return exportDdl(loaded.model, ddlDialects[dialect], loaded.positions);
}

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

const COUNTS_POSTGRESQL = {
  tables: 10,
  columns: 35,
  primaryKeys: 10,
  uniqueKeys: 3,
  indexes: 1,
  foreignKeys: 12,
};

describe('generate_ddl', () => {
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
  /** One call on the example; its value. */
  const ddl = async (args: Json, files: Files = exampleCopy()) => {
    const c = await start(files);
    const result = await c.call('generate_ddl', args);
    expect(result.isError).toBe(false);
    return result.structuredContent as Json;
  };

  test('appendix B.4: postgresql is the golden file to the byte, 182 lines', async () => {
    const value = await ddl({ dialect: 'postgresql' });
    const text = golden('postgresql');
    expect(bytes(text)).toBe(6560);
    expect(value).toEqual({
      model: HEAD,
      dialect: 'postgresql',
      totalLines: 182,
      startLine: 1,
      lines: 182,
      counts: COUNTS_POSTGRESQL,
      warnings: [],
      warningTotal: 0,
      text,
    });
    expect(Object.keys(value)).toEqual([
      'model',
      'dialect',
      'totalLines',
      'startLine',
      'lines',
      'counts',
      'warnings',
      'warningTotal',
      'text',
    ]);
  });

  test('appendix B.4: mysql is the golden file to the byte, 137 lines', async () => {
    const value = await ddl({ dialect: 'mysql' });
    const text = golden('mysql');
    expect(bytes(text)).toBe(4767);
    expect(value.text).toBe(text);
    expect([value.totalLines, value.lines, value.startLine]).toEqual([
      137, 137, 1,
    ]);
    expect(Object.hasOwn(value, 'nextLine')).toBe(false);
  });

  test('FR-10: two contents, the JSON without text and then the text itself', async () => {
    const c = await start(exampleCopy());
    const result = await c.call('generate_ddl', {
      dialect: 'postgresql',
      startLine: 3,
      maxLines: 2,
    });
    const value = result.structuredContent as Json;
    const { text, ...rest } = value;
    expect(result.texts).toEqual([JSON.stringify(rest), text]);
    const lines = golden('postgresql').split('\n');
    expect(lines[2]).toBe('-- dialect: postgresql');
    expect(text).toBe(`${lines[2]}\n${lines[3]}\n`);
    expect(value).toMatchObject({ startLine: 3, lines: 2, nextLine: 5 });
  });

  test('maxLines 50: every page joined is the golden file; nextLine 51, 101, 151', async () => {
    const pages: Json[] = [];
    let startLine: number | undefined = 1;
    while (startLine !== undefined) {
      const value = await ddl({
        dialect: 'postgresql',
        startLine,
        maxLines: 50,
      });
      pages.push(value);
      startLine = value.nextLine as number | undefined;
    }
    expect(pages.map((p) => [p.startLine, p.lines, p.nextLine])).toEqual([
      [1, 50, 51],
      [51, 50, 101],
      [101, 50, 151],
      [151, 32, undefined],
    ]);
    expect(pages.map((p) => p.text).join('')).toBe(golden('postgresql'));
    expect(pages.every((p) => p.totalLines === 182)).toBe(true);
  });

  test('a last page that ends at the last line has no nextLine', async () => {
    const first = await ddl({ dialect: 'postgresql', maxLines: 91 });
    const second = await ddl({
      dialect: 'postgresql',
      startLine: first.nextLine,
      maxLines: 91,
    });
    expect([first.nextLine, second.lines]).toEqual([92, 91]);
    expect(Object.hasOwn(second, 'nextLine')).toBe(false);
    expect(`${first.text as string}${second.text as string}`).toBe(
      golden('postgresql'),
    );
    const last = await ddl({ dialect: 'postgresql', startLine: 182 });
    const lines = golden('postgresql').split('\n');
    expect(last).toMatchObject({ lines: 1, text: `${lines[181]}\n` });
    expect(Object.hasOwn(last, 'nextLine')).toBe(false);
  });

  test('a startLine past the last line: lines 0 and an empty text', async () => {
    for (const startLine of [183, 184, 2 ** 31, 2 ** 60]) {
      const value = await ddl({ dialect: 'postgresql', startLine });
      expect(value).toMatchObject({
        totalLines: 182,
        startLine,
        lines: 0,
        text: '',
      });
      expect(Object.hasOwn(value, 'nextLine')).toBe(false);
    }
  });

  test('maxLines 2000 gives it all; 0 and 2001 and startLine 0 are invalid input', async () => {
    expect((await ddl({ dialect: 'postgresql', maxLines: 2000 })).text).toBe(
      golden('postgresql'),
    );
    const c = await start(exampleCopy());
    const refused = async (args: Json) =>
      (await c.call('generate_ddl', { dialect: 'postgresql', ...args }))
        .structuredContent;
    expect(await refused({ maxLines: 2001 })).toEqual({
      error: { code: 'invalid-input', message: '/maxLines must be <= 2000' },
    });
    expect(await refused({ maxLines: 0 })).toEqual({
      error: { code: 'invalid-input', message: '/maxLines must be >= 1' },
    });
    expect(await refused({ startLine: 0 })).toEqual({
      error: { code: 'invalid-input', message: '/startLine must be >= 1' },
    });
  });

  test('120 warnings: the first 100 of the core, warningTotal 120, with places', async () => {
    const value = await ddl({ dialect: 'postgresql' }, manyWarnings());
    const core = await coreExport(manyWarnings(), 'postgresql');
    expect(core.issues).toHaveLength(120);
    expect(value.warningTotal).toBe(120);
    expect(value.warnings).toEqual(core.issues.slice(0, 100));
    expect((value.warnings as Json[])[0]).toEqual({
      code: 'physical-name-missing',
      severity: 'warning',
      file: 'entities/memo.yaml',
      path: '/attributes/0',
      line: 6,
      column: 5,
      message:
        'attribute "memo_000" of entity "memo": no physical name; exported as "memo_000"',
    });
    expect(value.text).toBe(core.text);
  });

  test('exactly 100 warnings are all given; 101 are cut to 100', async () => {
    const hundred = await ddl({ dialect: 'postgresql' }, manyWarnings(100));
    expect([(hundred.warnings as Json[]).length, hundred.warningTotal]).toEqual(
      [100, 100],
    );
    const more = await ddl({ dialect: 'postgresql' }, manyWarnings(101));
    expect([(more.warnings as Json[]).length, more.warningTotal]).toEqual([
      100, 101,
    ]);
    expect((more.warnings as Json[]).at(-1)).toEqual(
      (await coreExport(manyWarnings(101), 'postgresql')).issues[99],
    );
  });

  test('export-failed: the clash of TAG_NO, its DdlIssue whole, no text', async () => {
    const fs = tagColumnClash();
    const c = await start(fs);
    const result = await c.call('generate_ddl', { dialect: 'mysql' });
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toEqual({
      error: {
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
    });
    expect(result.texts).toEqual([
      [
        'export-failed: The DDL was not generated: 1 error(s)',
        'entities/tag.yaml:12:5: attribute "tag_nm" of entity "tag": column name "TAG_NO" is already used by attribute "tag_no" [duplicate-name]',
      ].join('\n'),
    ]);
    expect(fs.counts.writeText).toBe(0);
  });

  test('export-failed carries the errors of the answer only, not its warnings; the message counts them (lead’s ruling, phase 5 review)', async () => {
    const files = {
      ...tagColumnClashFiles(),
      'entities/memo.yaml': manyWarnings(2)['entities/memo.yaml']!,
    };
    const core = await coreExport(files, 'mysql');
    expect(core.issues.map((issue) => issue.severity)).toEqual([
      'warning',
      'warning',
      'error',
    ]);
    const c = await start(files);
    const result = await c.call('generate_ddl', { dialect: 'mysql' });
    expect(result.structuredContent).toEqual({
      error: {
        code: 'export-failed',
        message: 'The DDL was not generated: 1 error(s)',
        issues: [core.issues[2]],
        issueTotal: 1,
      },
    });
  });

  test('export-failed after 120 warnings: the one error is in issues and in the text', async () => {
    const files = {
      ...tagColumnClashFiles(),
      'entities/memo.yaml': manyWarnings(120)['entities/memo.yaml']!,
    };
    const core = await coreExport(files, 'postgresql');
    const errors = core.issues.filter((issue) => issue.severity === 'error');
    expect(errors).toHaveLength(1);
    expect(core.issues).toHaveLength(121);
    const c = await start(files);
    const result = await c.call('generate_ddl', { dialect: 'postgresql' });
    expect(result.structuredContent).toEqual({
      error: {
        code: 'export-failed',
        message: 'The DDL was not generated: 1 error(s)',
        issues: errors,
        issueTotal: 1,
      },
    });
    expect(result.texts).toEqual([
      [
        'export-failed: The DDL was not generated: 1 error(s)',
        'entities/tag.yaml:12:5: attribute "tag_nm" of entity "tag": column name "TAG_NO" is already used by attribute "tag_no" [duplicate-name]',
      ].join('\n'),
    ]);
  });

  test('exactly one line left: startLine 181 with maxLines 1 and startLine 180 with maxLines 2 give nextLine 182', async () => {
    for (const [startLine, maxLines] of [
      [181, 1],
      [180, 2],
    ] as const) {
      const value = await ddl({ dialect: 'postgresql', startLine, maxLines });
      expect(value).toMatchObject({
        startLine,
        lines: maxLines,
        nextLine: 182,
      });
    }
    const last = await ddl({
      dialect: 'postgresql',
      startLine: 182,
      maxLines: 1,
    });
    expect(last.lines).toBe(1);
    expect(Object.hasOwn(last, 'nextLine')).toBe(false);
  });

  test('the default maxLines is 500: a longer text gives 500 lines and nextLine 501', async () => {
    const value = await ddl({ dialect: 'postgresql' }, manyWarnings(400));
    expect(value.totalLines as number).toBeGreaterThan(500);
    expect(value).toMatchObject({ startLine: 1, lines: 500, nextLine: 501 });
  });

  test('one error is enough for model-invalid: issueTotal 1', async () => {
    const c = await start(
      withFile(
        exampleCopy(),
        'entities/bad.yaml',
        ['id: bad', 'name: 3', 'attributes: []', ''].join('\n'),
      ),
    );
    const result = await c.call('generate_ddl', { dialect: 'postgresql' });
    const error = (result.structuredContent as { error: Json }).error;
    expect(error).toMatchObject({
      code: 'model-invalid',
      message: 'The model has 1 validation error(s); see validate_model',
      issueTotal: 1,
    });
  });

  test('appendix D.11 in mysql: with the changeset of D.6, 148 lines, 5,115 bytes', async () => {
    const value = await ddl(
      { dialect: 'mysql', changeset: D_ID },
      withFile(exampleCopy(), changesetFile(D_ID), D6_TEXT),
    );
    expect(value.totalLines).toBe(148);
    expect(bytes(value.text as string)).toBe(5115);
  });

  test('FR-10: the same files and input give the same result twice', async () => {
    const c = await start(exampleCopy());
    const args = { dialect: 'mysql', startLine: 10, maxLines: 20 };
    const first = await c.call('generate_ddl', args);
    expect(await c.call('generate_ddl', args)).toEqual(first);
  });

  test('appendix D.11: with the changeset of D.6, 197 lines, 11 tables, 38 columns, 13 foreign keys, 7,061 bytes', async () => {
    const value = await ddl(
      { dialect: 'postgresql', changeset: D_ID },
      withFile(exampleCopy(), changesetFile(D_ID), D6_TEXT),
    );
    expect(value.totalLines).toBe(197);
    expect(value.counts).toMatchObject({
      tables: 11,
      columns: 38,
      foreignKeys: 13,
    });
    expect(bytes(value.text as string)).toBe(7061);
  });

  describe('AC-17 읽지 못한 파일', () => {
    test('AC-17 entities/bad.yaml: model-invalid, its two schema errors, no text', async () => {
      const c = await start(unreadableEntityFiles());
      const result = await c.call('generate_ddl', { dialect: 'postgresql' });
      expect(result.isError).toBe(true);
      expect(result.structuredContent).toEqual({
        error: {
          code: 'model-invalid',
          message: 'The model has 2 validation error(s); see validate_model',
          issues: BAD,
          issueTotal: 2,
        },
      });
      expect(result.texts).toHaveLength(1);
    });
  });

  describe('AC-20 같은 id의 모델 둘', () => {
    test('AC-20 generate_ddl of model a: no tool error, the golden text', async () => {
      const value = await ddl(
        { model: 'a', dialect: 'postgresql' },
        twoCopiesFiles(),
      );
      expect(value.model).toEqual({ dir: 'a', id: 'shop', name: '쇼핑몰' });
      expect(value.text).toBe(golden('postgresql'));
    });
  });

  describe('AC-25 얹은 보기의 자리', () => {
    test('AC-25 the new attribute’s physical-name-missing at /attributes/0, without a place', async () => {
      const c = await start(exampleCopy());
      const made = (
        await c.call('add_attribute', {
          entity: 'order',
          name: 'New unmapped',
          id: 'newattr',
          domain: 'number',
          before: 'ord_no',
        })
      ).structuredContent as { changeset: { id: string } };
      const value = (
        await c.call('generate_ddl', {
          dialect: 'postgresql',
          changeset: made.changeset.id,
        })
      ).structuredContent as Json;
      const warnings = value.warnings as Json[];
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toEqual({
        code: 'physical-name-missing',
        severity: 'warning',
        file: 'entities/order.yaml',
        path: '/attributes/0',
        message: warnings[0]!.message,
      });
      expect(value.warningTotal).toBe(1);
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
      const result = await c.call('generate_ddl', {
        dialect: 'postgresql',
        changeset: 'hand',
      });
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
