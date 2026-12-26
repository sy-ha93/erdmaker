import { execFile, spawn } from 'node:child_process';
import {
  chmod,
  copyFile,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { type DdlIssue, loadModel } from '@erdmaker/core';
import { createNodeFileSystem } from '@erdmaker/core/node';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { ddlIssueLine } from './main.js';

const PACKAGE_DIR = fileURLToPath(new URL('../', import.meta.url));
const REPO_DIR = fileURLToPath(new URL('../../../', import.meta.url));
const EXAMPLES = 'format/v0/examples';
const EXAMPLE = `${EXAMPLES}/shop`;
const EXAMPLE_DIR = join(REPO_DIR, EXAMPLE);
const GOLDEN_DIR = join(REPO_DIR, 'packages/core/src/ddl/golden');

const USAGE = 'Usage: erdmaker export ddl <dir> --dialect <mysql|postgresql>';
const COMMANDS_USAGE =
  'Usage: erdmaker <validate|check-naming> <dir> | erdmaker export ddl <dir> --dialect <mysql|postgresql> | erdmaker export dbml <dir> [--dialect <mysql|postgresql>] | erdmaker export mermaid <dir> [--names <logical|physical>] [--dialect <mysql|postgresql>] | erdmaker export docs <dir> --out <file.xlsx> [--template <file.xlsx>] [--dialect <mysql|postgresql>] | erdmaker export template --out <file.xlsx> | erdmaker export alter <a> [<b>] --dialect <mysql|postgresql> | erdmaker import ddl <file> --dialect <mysql|postgresql> --out <dir> [--no-subject-areas] | erdmaker import dbml <file> --out <dir> [--dialect <mysql|postgresql>] [--no-subject-areas] | erdmaker diff <a> [<b>] | erdmaker report <a> [<b>] [--dialect <mysql|postgresql>] | erdmaker merge [<dir>] [--take <what>=<ours|theirs>]... [--ours|--theirs] [--base <version>] [--overwrite]';
const MANIFEST = 'formatVersion: "0.1"\nid: m\nname: M\n';

let bin = '';
let base = '';
let goldenPostgresql = Buffer.alloc(0);
let goldenMysql = Buffer.alloc(0);

beforeAll(async () => {
  const manifest = JSON.parse(
    await readFile(join(PACKAGE_DIR, 'package.json'), 'utf8'),
  ) as { bin: { erdmaker: string } };
  bin = join(PACKAGE_DIR, manifest.bin.erdmaker);
  base = await mkdtemp(join(tmpdir(), 'erdmaker-export-'));
  goldenPostgresql = await readFile(join(GOLDEN_DIR, 'shop.postgresql.sql'));
  goldenMysql = await readFile(join(GOLDEN_DIR, 'shop.mysql.sql'));
});

afterAll(async () => {
  await rm(base, { recursive: true, force: true });
});

interface Run {
  code: number | null;
  /** The bytes written, not decoded. */
  stdout: Buffer;
  stderr: string;
}

/** Runs the declared bin file as a child process, from the repository root. */
function run(...args: string[]): Promise<Run> {
  return runIn(REPO_DIR, ...args);
}

/** Runs the declared bin file as a child process, from `cwd`. */
function runIn(cwd: string, ...args: string[]): Promise<Run> {
  return new Promise((done) => {
    execFile(
      process.execPath,
      [bin, ...args],
      { cwd, encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 },
      (error, stdout, stderr) => {
        const code =
          error === null
            ? 0
            : typeof error.code === 'number'
              ? error.code
              : null;
        done({ code, stdout, stderr: stderr.toString('utf8') });
      },
    );
  });
}

/** The run with stdout as text, to compare with `toEqual`. */
async function runText(
  ...args: string[]
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  const result = await run(...args);
  return { ...result, stdout: result.stdout.toString('utf8') };
}

let folders = 0;

/** A new empty folder under the test's temporary folder. */
async function folder(): Promise<string> {
  folders += 1;
  const dir = join(base, String(folders));
  await mkdir(dir);
  return dir;
}

interface Change {
  file: string;
  search: string;
  replace: string;
}

/** A copy of the example at `dir`, with the one occurrence of `search` in each change's `file` replaced. */
async function example(dir: string, ...changes: Change[]): Promise<string> {
  await cp(EXAMPLE_DIR, dir, { recursive: true });
  for (const change of changes) {
    const path = join(dir, change.file);
    const text = await readFile(path, 'utf8');
    expect(text.split(change.search)).toHaveLength(2);
    await writeFile(path, text.replace(change.search, change.replace));
  }
  return dir;
}

/** A model folder of `files` (path → text). */
async function model(dir: string, files: Record<string, string>) {
  for (const [path, text] of Object.entries(files)) {
    await mkdir(join(dir, path, '..'), { recursive: true });
    await writeFile(join(dir, path), text);
  }
  return dir;
}

/** `:<line>:<column>` of `path` in `file` of the model at `dir`, as `loadModel` places it. */
async function placeOf(dir: string, file: string, path: string) {
  const loaded = await loadModel(createNodeFileSystem(dir), '');
  const at = loaded.positions.get(file)?.get(path);
  expect(at).toBeDefined();
  return `:${at!.line}:${at!.column}`;
}

/** The example's `prod_no`, in the primary key of `product`, without `nullable: false`. */
const NULLABLE_KEY: Change = {
  file: 'entities/product.yaml',
  search:
    '    domain: number\n    nullable: false\n    physical:\n      name: PROD_NO\n',
  replace: '    domain: number\n    physical:\n      name: PROD_NO\n',
};
const NULLABLE_KEY_LINE =
  'warning: attribute "prod_no" of entity "product": in the primary key but allows NULL; exported as NOT NULL [nullable-primary-key]';

/** An attribute without a type, the sixth of `product`. */
const UNTYPED: Change = {
  file: 'entities/product.yaml',
  search: 'keys:\n',
  replace:
    '  - id: memo\n    name: 메모\n    physical:\n      name: MEMO\nkeys:\n',
};
const UNTYPED_LINE =
  'attribute "memo" of entity "product": no type; give it a domain or a type [no-type]';

/** A YAML comment, which `validate` warns about. */
const COMMENTED: Change = {
  file: 'entities/tag.yaml',
  search: 'id: tag\n',
  replace: 'id: tag\n# a comment\n',
};

/** A rule error (`R02`). */
const UNKNOWN_DOMAIN: Change = {
  file: 'entities/tag.yaml',
  search: '    domain: name\n',
  replace: '    domain: namex\n',
};

describe('export ddl', () => {
  test('the example with --dialect postgresql: 0, the golden file byte for byte, nothing on stderr', async () => {
    const result = await run(
      'export',
      'ddl',
      EXAMPLE,
      '--dialect',
      'postgresql',
    );
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout.equals(goldenPostgresql)).toBe(true);
  });

  test('--dialect=mysql: 0 and the MySQL golden file', async () => {
    const result = await run('export', 'ddl', EXAMPLE, '--dialect=mysql');
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout.equals(goldenMysql)).toBe(true);
  });

  test('--dialect before the folder: the same', async () => {
    const result = await run('export', 'ddl', '--dialect', 'mysql', EXAMPLE);
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout.equals(goldenMysql)).toBe(true);
  });

  test('the examples folder: the same stdout as the model folder, nothing before it', async () => {
    const result = await run(
      'export',
      'ddl',
      EXAMPLES,
      '--dialect',
      'postgresql',
    );
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout.equals(goldenPostgresql)).toBe(true);
  });

  test('a comment with CR LF: the two bytes as they are on stdout', async () => {
    const dir = await model(await folder(), {
      'model.yaml': MANIFEST,
      'entities/e.yaml':
        'id: e\nname: "a\\r\\nb"\nphysical:\n  name: T\nattributes:\n  - id: c\n    name: C\n    nullable: false\n    type:\n      base: integer\n    physical:\n      name: C\n',
    });
    const result = await run('export', 'ddl', dir, '--dialect', 'postgresql');
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout.toString('utf8')).toBe(
      '-- erdmaker DDL export\n' +
        '-- model: m\n' +
        '-- dialect: postgresql\n' +
        '\n' +
        'CREATE TABLE "T" (\n' +
        '  "C" integer NOT NULL\n' +
        ');\n' +
        'COMMENT ON TABLE "T" IS \'a\r\nb\';\n',
    );
    expect(result.stdout.includes(Buffer.from("'a\r\nb'"))).toBe(true);
    expect(result.stdout.includes(Buffer.from('\\r'))).toBe(false);
  });

  test('a primary key attribute without nullable: 0, the DDL, and the warning at the position of loadModel', async () => {
    const dir = await example(await folder(), NULLABLE_KEY);
    const result = await run('export', 'ddl', dir, '--dialect', 'postgresql');
    expect(result.code).toBe(0);
    // Exported as NOT NULL all the same.
    expect(result.stdout.equals(goldenPostgresql)).toBe(true);
    const at = await placeOf(dir, 'entities/product.yaml', '/attributes/0');
    expect(result.stderr).toBe(
      `entities/product.yaml${at}: ${NULLABLE_KEY_LINE}\n`,
    );
  });

  test('an attribute without a type: 1, nothing on stdout, the error, an empty line and the count', async () => {
    const dir = await example(await folder(), UNTYPED);
    const at = await placeOf(dir, 'entities/product.yaml', '/attributes/5');
    expect(await runText('export', 'ddl', dir, '--dialect', 'mysql')).toEqual({
      code: 1,
      stdout: '',
      stderr: `entities/product.yaml${at}: ${UNTYPED_LINE}\n\n1 error(s)\n`,
    });
  });

  test('an export warning and an export error: both lines, the count of the error only', async () => {
    const dir = await example(await folder(), NULLABLE_KEY, UNTYPED);
    const key = await placeOf(dir, 'entities/product.yaml', '/attributes/0');
    const untyped = await placeOf(
      dir,
      'entities/product.yaml',
      '/attributes/5',
    );
    expect(
      await runText('export', 'ddl', dir, '--dialect', 'postgresql'),
    ).toEqual({
      code: 1,
      stdout: '',
      stderr:
        `entities/product.yaml${key}: ${NULLABLE_KEY_LINE}\n` +
        `entities/product.yaml${untyped}: ${UNTYPED_LINE}\n` +
        '\n' +
        '1 error(s)\n',
    });
  });

  test('a schema error: 1, the lines of validate, no [invalid-model]', async () => {
    const dir = await example(await folder());
    await model(dir, { 'entities/e.yaml': 'id: e\nname: E\nattributes: 3\n' });
    const validate = await runText('validate', dir);
    expect(validate.code).toBe(1);
    const result = await runText('export', 'ddl', dir, '--dialect', 'mysql');
    expect(result).toEqual({ code: 1, stdout: '', stderr: validate.stderr });
    expect(result.stderr).toMatch(
      /^entities\/e\.yaml:3:\d+: [^\n]* \[schema\]\n\n1 error\(s\)\n$/,
    );
    expect(result.stderr).not.toContain('[invalid-model]');
  });

  test('a rule error and an export error: the rule error only, its count', async () => {
    const dir = await example(await folder(), UNKNOWN_DOMAIN, UNTYPED);
    expect(
      await runText('export', 'ddl', dir, '--dialect', 'postgresql'),
    ).toEqual({
      code: 1,
      stdout: '',
      stderr:
        'entities/tag.yaml:14:5: attribute "tag_nm": unknown domain "namex" [R02]\n' +
        '\n' +
        '1 error(s)\n',
    });
  });

  test('a warning of validate and one of the export: validate’s first, 0 and the DDL', async () => {
    const dir = await example(await folder(), COMMENTED, NULLABLE_KEY);
    const validate = await runText('validate', dir);
    expect(validate.code).toBe(0);
    expect(validate.stderr).toContain('warning: ');
    const result = await run('export', 'ddl', dir, '--dialect', 'postgresql');
    expect(result.code).toBe(0);
    expect(result.stdout.equals(goldenPostgresql)).toBe(true);
    const at = await placeOf(dir, 'entities/product.yaml', '/attributes/0');
    expect(result.stderr).toBe(
      `${validate.stderr}entities/product.yaml${at}: ${NULLABLE_KEY_LINE}\n`,
    );
  });

  test('a warning of validate and an export error: 1, the count without the warning', async () => {
    const dir = await example(await folder(), COMMENTED, UNTYPED);
    const validate = await runText('validate', dir);
    const at = await placeOf(dir, 'entities/product.yaml', '/attributes/5');
    expect(
      await runText('export', 'ddl', dir, '--dialect', 'postgresql'),
    ).toEqual({
      code: 1,
      stdout: '',
      stderr: `${validate.stderr}entities/product.yaml${at}: ${UNTYPED_LINE}\n\n1 error(s)\n`,
    });
  });

  test('a model folder with a model.yaml inside: 1, P02, no export lines and no DDL', async () => {
    const dir = await example(await folder(), NULLABLE_KEY);
    await mkdir(join(dir, 'notes'));
    await copyFile(join(dir, 'model.yaml'), join(dir, 'notes/model.yaml'));
    expect(
      await runText('export', 'ddl', dir, '--dialect', 'postgresql'),
    ).toEqual({
      code: 1,
      stdout: '',
      stderr:
        'notes/model.yaml:1:1: model.yaml inside another model (model.yaml) [P02]\n' +
        '\n' +
        '1 error(s)\n',
    });
  });

  test('two models: 2 and the folders', async () => {
    const project = await folder();
    await example(join(project, 'a'));
    await example(join(project, 'b'));
    expect(
      await runText('export', 'ddl', project, '--dialect', 'mysql'),
    ).toEqual({
      code: 2,
      stdout: '',
      stderr: `Several models in ${project} (2): a, b; give one model folder\n`,
    });
  });

  test('three models: all three, no …', async () => {
    const project = await folder();
    for (const name of ['a', 'b', 'c']) await example(join(project, name));
    expect(
      await runText('export', 'ddl', project, '--dialect', 'mysql'),
    ).toEqual({
      code: 2,
      stdout: '',
      stderr: `Several models in ${project} (3): a, b, c; give one model folder\n`,
    });
  });

  test('four models: three folders and …', async () => {
    const project = await folder();
    for (const name of ['a', 'b', 'c', 'd']) {
      await example(join(project, name));
    }
    expect(
      await runText('export', 'ddl', project, '--dialect', 'postgresql'),
    ).toEqual({
      code: 2,
      stdout: '',
      stderr: `Several models in ${project} (4): a, b, c, …; give one model folder\n`,
    });
  });

  test('an export error on a name with a tab, ESC and U+2028: the one line escaped', async () => {
    const name = '"A\\tB\\u001bC\\u2028D"';
    const attribute = (id: string) =>
      `  - id: ${id}\n    name: ${id.toUpperCase()}\n    type:\n      base: integer\n    physical:\n      name: ${name}\n`;
    const dir = await model(await folder(), {
      'model.yaml': MANIFEST,
      'entities/e.yaml': `id: e\nname: E\nphysical:\n  name: T\nattributes:\n${attribute('a')}${attribute('b')}`,
    });
    const at = await placeOf(dir, 'entities/e.yaml', '/attributes/1');
    expect(
      await runText('export', 'ddl', dir, '--dialect', 'postgresql'),
    ).toEqual({
      code: 1,
      stdout: '',
      stderr:
        `entities/e.yaml${at}: attribute "b" of entity "e": column name "A\\tB\\u{1b}C\\u{2028}D" is already used by attribute "a" [duplicate-name]\n` +
        '\n' +
        '1 error(s)\n',
    });
  });

  test('two models in folders with a newline: one line, the newlines escaped', async () => {
    const project = await folder();
    await example(join(project, 'a\nx'));
    await example(join(project, 'b\ny'));
    expect(
      await runText('export', 'ddl', project, '--dialect', 'mysql'),
    ).toEqual({
      code: 2,
      stdout: '',
      stderr: `Several models in ${project} (2): a\\nx, b\\ny; give one model folder\n`,
    });
  });

  test.each([
    ['a folder without models', async () => folder(), 'No model found in'],
    [
      'a missing path',
      async () => join(await folder(), 'missing'),
      'Not a folder:',
    ],
    [
      'a file',
      async () => join(await example(await folder()), 'model.yaml'),
      'Not a folder:',
    ],
  ])('%s: 2 and the reason, as validate', async (_name, make, reason) => {
    const dir = await make();
    const result = await runText('export', 'ddl', dir, '--dialect', 'mysql');
    expect(result).toEqual({
      code: 2,
      stdout: '',
      stderr: `${reason} ${dir}\n`,
    });
    expect(await runText('validate', dir)).toEqual(result);
  });

  test.skipIf(process.getuid?.() === 0)(
    'a project with an unreadable folder: 2, Cannot read and the reason, as validate',
    async () => {
      const project = await folder();
      await example(join(project, 'shop'));
      const locked = join(project, 'locked');
      await mkdir(locked);
      await chmod(locked, 0o000);
      try {
        const result = await runText(
          'export',
          'ddl',
          project,
          '--dialect',
          'mysql',
        );
        expect(result.code).toBe(2);
        expect(result.stdout).toBe('');
        expect(result.stderr).toMatch(
          new RegExp(
            `^Cannot read ${project.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}: [^\n]+\n$`,
          ),
        );
        expect(await runText('validate', project)).toEqual(result);
      } finally {
        await chmod(locked, 0o755);
      }
    },
  );

  test('a model folder named -x, given as ./-x: 0 and the golden file', async () => {
    const cwd = await folder();
    await example(join(cwd, '-x'));
    const result = await runIn(
      cwd,
      'export',
      'ddl',
      './-x',
      '--dialect',
      'mysql',
    );
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout.equals(goldenMysql)).toBe(true);
  });

  test('a folder starting with - given as ./-x: the folder, not an option', async () => {
    expect(
      await runText('export', 'ddl', './-x', '--dialect', 'mysql'),
    ).toEqual({ code: 2, stdout: '', stderr: 'Not a folder: ./-x\n' });
  });

  test.each([
    ['export ddl alone', ['export', 'ddl']],
    ['two folders', ['export', 'ddl', 'a', 'b', '--dialect', 'mysql']],
    ['no --dialect', ['export', 'ddl', 'a']],
    ['--dialect last', ['export', 'ddl', 'a', '--dialect']],
    ['--dialect= without a name', ['export', 'ddl', 'a', '--dialect=']],
    ['--dialect with an empty value', ['export', 'ddl', 'a', '--dialect', '']],
    [
      'two --dialect',
      ['export', 'ddl', 'a', '--dialect', 'mysql', '--dialect', 'mysql'],
    ],
    [
      '--dialect and --dialect=',
      ['export', 'ddl', 'a', '--dialect', 'mysql', '--dialect=mysql'],
    ],
    [
      'another option',
      ['export', 'ddl', 'a', '--out', 'f', '--dialect', 'mysql'],
    ],
    [
      'an option after the value of --dialect',
      ['export', 'ddl', '--dialect', 'mysql', '-x'],
    ],
    [
      'the folder taken as the value of --dialect',
      ['export', 'ddl', '--dialect', 'a'],
    ],
    ['a folder starting with -', ['export', 'ddl', '-x', '--dialect', 'mysql']],
    [
      'a usage error and an unknown dialect',
      ['export', 'ddl', 'a', 'b', '--dialect', 'oracle'],
    ],
  ])('%s: 2 and the usage of export ddl', async (_name, args) => {
    expect(await runText(...args)).toEqual({
      code: 2,
      stdout: '',
      stderr: `${USAGE}\n`,
    });
  });

  test.each([
    ['export alone', ['export']],
    ['export of something else', ['export', 'sql', 'x']],
    ['export DDL in capitals', ['export', 'DDL', 'a', '--dialect', 'mysql']],
  ])('%s: 2 and the usage of each kind of export', async (_name, args) => {
    const { code, stdout, stderr } = await runText(...args);
    expect({ code, stdout }).toEqual({ code: 2, stdout: '' });
    expect(stderr.startsWith(`${USAGE} | erdmaker export dbml `)).toBe(true);
  });

  test.each([
    ['oracle', ['export', 'ddl', EXAMPLE, '--dialect', 'oracle']],
    ['oracle with =', ['export', 'ddl', EXAMPLE, '--dialect=oracle']],
    ['a value starting with -', ['export', 'ddl', EXAMPLE, '--dialect', '-x']],
    [
      '--dialect as the value of --dialect',
      ['export', 'ddl', EXAMPLE, '--dialect', '--dialect'],
    ],
    ['constructor', ['export', 'ddl', EXAMPLE, '--dialect', 'constructor']],
    ['toString', ['export', 'ddl', EXAMPLE, '--dialect', 'toString']],
    ['__proto__', ['export', 'ddl', EXAMPLE, '--dialect', '__proto__']],
    ['MySQL in capitals', ['export', 'ddl', EXAMPLE, '--dialect', 'MySQL']],
    [
      'a missing folder (the dialect is checked first)',
      ['export', 'ddl', 'no/such/folder', '--dialect', 'oracle'],
    ],
  ])(
    'an unknown dialect, %s: 2 and its name before the usage',
    async (_name, args) => {
      const name = args.at(-1)!.replace(/^--dialect=/, '');
      expect(await runText(...args)).toEqual({
        code: 2,
        stdout: '',
        stderr: `Unknown dialect: ${name}. ${USAGE}\n`,
      });
    },
  );

  test('an unknown dialect with a newline: one line, the newline escaped', async () => {
    expect(
      await runText('export', 'ddl', EXAMPLE, '--dialect', 'a\nb'),
    ).toEqual({
      code: 2,
      stdout: '',
      stderr: `Unknown dialect: a\\nb. ${USAGE}\n`,
    });
  });

  test.each([
    ['no arguments', [], `${COMMANDS_USAGE}\n`],
    [
      'an unknown command',
      ['check', 'a'],
      `Unknown command: check. ${COMMANDS_USAGE}\n`,
    ],
    [
      'validate with two folders: its own usage as before',
      ['validate', 'a', 'b'],
      'Usage: erdmaker validate <dir>\n',
    ],
    [
      'validate with --dialect: its own usage as before',
      ['validate', 'a', '--dialect', 'mysql'],
      'Usage: erdmaker validate <dir>\n',
    ],
    [
      'check-naming without a folder: its own usage as before',
      ['check-naming'],
      'Usage: erdmaker check-naming <dir>\n',
    ],
  ])('%s: 2 and the line', async (_name, args, stderr) => {
    expect(await runText(...args)).toEqual({ code: 2, stdout: '', stderr });
  });

  test('validate and check-naming print and exit on the example as before', async () => {
    expect(await runText('validate', EXAMPLE)).toEqual({
      code: 0,
      stdout:
        'OK: 10 entities, 11 relationships, 1 subtype clusters, 3 subject areas, 2 layouts, 5 words, 4 terms, 8 domains\n',
      stderr: '',
    });
    const naming = await runText('check-naming', EXAMPLE);
    expect(naming.code).toBe(0);
    expect(naming.stdout).toBe(
      'Naming: 4 of 27 attributes comply (14.8%), 0 not assessable, 23 violation(s)\n',
    );
    expect(naming.stderr.split('\n')).toHaveLength(24);
  });
});

describe('export ddl: closed output', () => {
  test('stdout closed after the first chunk while the CLI still writes the DDL: EPIPE, no stack, the exit code of the rule', async () => {
    // One table of 3,000 columns with long comments: the DDL (about 500 KB)
    // is far more than the first chunk and a pipe's buffer (64 KB each), so
    // writing goes on after the reader closed, and fails with EPIPE.
    const columns = 3000;
    const lines = ['id: e', 'name: E', 'physical:', '  name: T', 'attributes:'];
    for (let i = 0; i < columns; i += 1) {
      lines.push(
        `  - id: a${i}`,
        `    name: ${'설명'.repeat(50)}${i}`,
        '    type:',
        '      base: integer',
        '    physical:',
        `      name: C${i}`,
      );
    }
    const dir = await model(await folder(), {
      'model.yaml': MANIFEST,
      'entities/e.yaml': `${lines.join('\n')}\n`,
    });
    const whole = await run('export', 'ddl', dir, '--dialect', 'postgresql');
    expect(whole.code).toBe(0);
    expect(whole.stderr).toBe('');
    expect(whole.stdout.length).toBeGreaterThan(400_000);

    // Loaded before the CLI: notes the first stdout error, and the exit code
    // `main` had set by then (none while it runs).
    const probe = join(dir, '..', 'probe.mjs');
    const seen = join(dir, '..', 'seen.json');
    await writeFile(
      probe,
      [
        "import { writeFileSync } from 'node:fs';",
        'let first = true;',
        "process.stdout.on('error', (error) => {",
        '  if (!first) return;',
        '  first = false;',
        `  writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ code: error.code, exitCode: process.exitCode ?? null }));`,
        '});',
        '',
      ].join('\n'),
    );
    const child = spawn(
      process.execPath,
      [
        '--import',
        pathToFileURL(probe).href,
        bin,
        'export',
        'ddl',
        dir,
        '--dialect',
        'postgresql',
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let chunks = 0;
    child.stdout.on('data', () => {
      chunks += 1;
      child.stdout.destroy();
    });
    let stderr = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (text: string) => (stderr += text));
    const [code, signal] = await new Promise<[number | null, string | null]>(
      (done) => child.on('close', (...end) => done(end)),
    );
    expect(chunks).toBe(1);
    expect(stderr).not.toContain('node:events');
    expect(stderr).not.toMatch(/^\s*at /m);
    expect(stderr).toBe('');
    expect(signal).toBeNull();
    const { code: error, exitCode } = JSON.parse(
      await readFile(seen, 'utf8'),
    ) as { code: string; exitCode: number | null };
    expect(error).toBe('EPIPE');
    // The model is clean: main's 0 if it had returned when the pipe closed, 2 if not.
    expect(code).toBe(exitCode ?? 2);
  }, 60_000);
});

describe('export ddl: the issue line', () => {
  const issue: DdlIssue = {
    code: 'no-type',
    severity: 'error',
    file: 'entities/e.yaml',
    path: '/attributes/0',
    message: 'attribute "a" of entity "e": no type; give it a domain or a type',
  };

  test('an error with a position: file, line and column, no warning', () => {
    expect(ddlIssueLine({ ...issue, line: 7, column: 9 })).toBe(
      'entities/e.yaml:7:9: attribute "a" of entity "e": no type; give it a domain or a type [no-type]',
    );
  });

  test('a warning without one: the file alone, then warning', () => {
    expect(
      ddlIssueLine({
        ...issue,
        code: 'nullable-primary-key',
        severity: 'warning',
        message: 'x',
      }),
    ).toBe('entities/e.yaml: warning: x [nullable-primary-key]');
  });
});

describe('what the database must have first (U-05), and --help (U-25)', () => {
  test('a schema and a type of the user’s own are notes, with exit 0', async () => {
    const dir = join(base, 'needs');
    const sql = join(base, 'needs.sql');
    await writeFile(
      sql,
      'CREATE TABLE billing.invoice (id int PRIMARY KEY, s public.order_status);',
    );
    await run('import', 'ddl', sql, '--dialect', 'postgresql', '--out', dir);
    const result = await run('export', 'ddl', dir, '--dialect', 'postgresql');
    expect(result.code).toBe(0);
    expect(result.stderr.trim().split('\n')).toEqual([
      'note: the DDL does not make this schema; run first: CREATE SCHEMA IF NOT EXISTS "billing";',
      'note: the DDL does not make the type public.order_status; make it first',
    ]);
  });

  test('--help lists the commands on stdout', async () => {
    const result = await run('--help');
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout.toString()).toContain('  erdmaker validate <dir>\n');
  });
});
