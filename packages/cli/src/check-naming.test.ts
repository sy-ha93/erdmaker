import { execFile, spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkNaming, loadModel, type NamingViolation } from '@erdmaker/core';
import { createNodeFileSystem } from '@erdmaker/core/node';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { violationLine } from './main.js';

const PACKAGE_DIR = fileURLToPath(new URL('../', import.meta.url));
const REPO_DIR = fileURLToPath(new URL('../../../', import.meta.url));
const EXAMPLES = 'format/v0/examples';
const EXAMPLE_DIR = join(REPO_DIR, EXAMPLES, 'shop');

const NAMING =
  'Naming: 4 of 27 attributes comply (14.8%), 0 not assessable, 23 violation(s)';
const USAGE =
  'Usage: erdmaker <validate|check-naming> <dir> | erdmaker export ddl <dir> --dialect <mysql|postgresql> | erdmaker export dbml <dir> [--dialect <mysql|postgresql>] | erdmaker export mermaid <dir> [--names <logical|physical>] [--dialect <mysql|postgresql>] | erdmaker export docs <dir> --out <file.xlsx> [--template <file.xlsx>] [--dialect <mysql|postgresql>] | erdmaker export template --out <file.xlsx> | erdmaker export alter <a> [<b>] --dialect <mysql|postgresql> | erdmaker import ddl <file> --dialect <mysql|postgresql> --out <dir> [--no-subject-areas] | erdmaker import dbml <file> --out <dir> [--dialect <mysql|postgresql>] [--no-subject-areas] | erdmaker diff <a> [<b>] | erdmaker report <a> [<b>] [--dialect <mysql|postgresql>] | erdmaker merge [<dir>] [--take <what>=<ours|theirs>]... [--ours|--theirs] [--base <version>] [--overwrite]';
const COMMAND_USAGE = 'Usage: erdmaker check-naming <dir>';
const MANIFEST = 'formatVersion: "0.1"\nid: m\nname: M\n';

let bin = '';
let base = '';

beforeAll(async () => {
  const manifest = JSON.parse(
    await readFile(join(PACKAGE_DIR, 'package.json'), 'utf8'),
  ) as { bin: { erdmaker: string } };
  bin = join(PACKAGE_DIR, manifest.bin.erdmaker);
  base = await mkdtemp(join(tmpdir(), 'erdmaker-naming-'));
});

afterAll(async () => {
  await rm(base, { recursive: true, force: true });
});

interface Run {
  code: number | null;
  stdout: string;
  stderr: string;
}

/** Runs the declared bin file as a child process, from the repository root. */
function run(...args: string[]): Promise<Run> {
  return new Promise((done) => {
    execFile(
      process.execPath,
      [bin, ...args],
      { cwd: REPO_DIR, maxBuffer: 64 * 1024 * 1024 },
      (error, stdout, stderr) => {
        const code =
          error === null
            ? 0
            : typeof error.code === 'number'
              ? error.code
              : null;
        done({ code, stdout, stderr });
      },
    );
  });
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

/**
 * The violation lines of the model at `dir` opened at `root`, made here
 * from the core's `checkNaming` with the positions of `loadModel`.
 */
async function violationLines(root: string, dir = ''): Promise<string> {
  const loaded = await loadModel(createNodeFileSystem(root), dir);
  const lines = checkNaming(loaded.model, loaded.positions).violations.map(
    (one: NamingViolation) =>
      `${one.file}:${one.line}:${one.column}: warning: ${one.message} [${one.kind}]\n`,
  );
  return lines.join('');
}

/** The example's lines of a kind, by the end of each stderr line. */
const ofKind = (stderr: string, kind: string) =>
  stderr.split('\n').filter((line) => line.endsWith(` [${kind}]`));

describe('check-naming', () => {
  test('the example: 0, the naming line, and its 23 violations', async () => {
    const result = await run('check-naming', `${EXAMPLES}/shop`);
    expect(result.code).toBe(0);
    expect(result.stdout).toBe(`${NAMING}\n`);
    const lines = result.stderr.split('\n');
    expect(lines).toHaveLength(24);
    expect(lines[23]).toBe('');
    expect(lines[0]).toBe(
      'entities/address.yaml:7:5: warning: attribute "addr_no": name "주소번호" has parts that are not dictionary words: "주소" [unknown-word]',
    );
    expect(ofKind(result.stderr, 'unknown-word')).toHaveLength(23);
    expect(result.stderr).toBe(await violationLines(EXAMPLE_DIR));
  });

  test('the examples folder: the naming line after the model folder, the files under it', async () => {
    const result = await run('check-naming', EXAMPLES);
    expect(result.code).toBe(0);
    expect(result.stdout).toBe(`shop: ${NAMING}\n`);
    expect(result.stderr).toBe(
      await violationLines(join(REPO_DIR, EXAMPLES), 'shop'),
    );
    expect(result.stderr.split('\n')[0]).toBe(
      'shop/entities/address.yaml:7:5: warning: attribute "addr_no": name "주소번호" has parts that are not dictionary words: "주소" [unknown-word]',
    );
  });

  test('a model without attributes: no attributes to check', async () => {
    const dir = await model(await folder(), { 'model.yaml': MANIFEST });
    expect(await run('check-naming', dir)).toEqual({
      code: 0,
      stdout:
        'Naming: no attributes to check, 0 not assessable, 0 violation(s)\n',
      stderr: '',
    });
  });

  test('every attribute complies: the rate with one decimal, 100.0', async () => {
    const dir = await model(await folder(), {
      'model.yaml': MANIFEST,
      'dictionary/standard.yaml': await readFile(
        join(EXAMPLE_DIR, 'dictionary/standard.yaml'),
        'utf8',
      ),
      'entities/e.yaml':
        'id: e\nname: E\nattributes:\n  - id: a\n    name: 고객번호\n    domain: number\n    physical:\n      name: CUST_NO\n',
    });
    expect(await run('check-naming', dir)).toEqual({
      code: 0,
      stdout:
        'Naming: 1 of 1 attributes comply (100.0%), 0 not assessable, 0 violation(s)\n',
      stderr: '',
    });
  });

  test('an attribute that follows a term with a name only: 1 not assessable, its line, the violations as before', async () => {
    const dir = await example(
      await folder(),
      {
        file: 'dictionary/standard.yaml',
        search: 'terms:\n',
        replace: 'terms:\n  - id: spec_note\n    name: 사양비고\n',
      },
      {
        file: 'entities/product.yaml',
        search: 'keys:\n',
        replace:
          '  - id: spec_note\n    name: 사양비고\n    term: spec_note\n    type:\n      base: string\n    physical:\n      name: SPEC_NOTE\nkeys:\n',
      },
    );
    expect((await run('validate', dir)).code).toBe(0);
    const result = await run('check-naming', dir);
    expect(result.code).toBe(0);
    expect(result.stdout).toBe(
      'Naming: 4 of 27 attributes comply (14.8%), 1 not assessable, 23 violation(s)\n',
    );
    expect(ofKind(result.stderr, 'unassessable')).toHaveLength(1);
    expect(ofKind(result.stderr, 'unknown-word')).toHaveLength(23);
    expect(result.stderr).toBe(await violationLines(dir));
  });

  test('the term check counts in the violations, not in the attributes', async () => {
    const dir = await example(await folder(), {
      file: 'dictionary/standard.yaml',
      search: 'abbreviation: CUST\n',
      replace: 'abbreviation: CUSTOMER\n',
    });
    const result = await run('check-naming', dir);
    expect(result.code).toBe(0);
    expect(result.stdout).toBe(
      'Naming: 4 of 27 attributes comply (14.8%), 0 not assessable, 25 violation(s)\n',
    );
    const terms = ofKind(result.stderr, 'abbreviation');
    expect(terms).toHaveLength(2);
    for (const line of terms) {
      expect(line.startsWith('dictionary/standard.yaml:')).toBe(true);
    }
    expect(result.stderr).toBe(await violationLines(dir));
  });

  test('a schema error in an entity file: 1, the error and the count, no naming check', async () => {
    const dir = await model(await folder(), {
      'model.yaml': MANIFEST,
      'entities/e.yaml': 'id: e\nname: E\nattributes: 3\n',
      'entities/f.yaml':
        'id: f\nname: F\nattributes:\n  - id: a\n    name: 모름\n    type:\n      base: string\n',
    });
    const validate = await run('validate', dir);
    const result = await run('check-naming', dir);
    expect(result).toEqual({ code: 1, stdout: '', stderr: validate.stderr });
    expect(result.stderr).toMatch(
      /^entities\/e\.yaml:3:\d+: [^\n]* \[schema\]\n\n1 error\(s\)\n$/,
    );
    expect(result.stderr).not.toContain('[unknown-word]');
  });

  test('a rule error: 1, the error, no naming line and no violations', async () => {
    const dir = await example(await folder(), {
      file: 'entities/tag.yaml',
      search: '    domain: name\n',
      replace: '    domain: namex\n',
    });
    expect(await run('check-naming', dir)).toEqual({
      code: 1,
      stdout: '',
      stderr:
        'entities/tag.yaml:14:5: attribute "tag_nm": unknown domain "namex" [R02]\n' +
        '\n' +
        '1 error(s)\n',
    });
  });

  test('a warning alone does not stop the check: the warning, then the violations, 0', async () => {
    const dir = await example(await folder(), {
      file: 'entities/tag.yaml',
      search: 'id: tag\n',
      replace: 'id: tag\n# a comment\n',
    });
    const validate = await run('validate', dir);
    expect(validate.code).toBe(0);
    expect(validate.stderr).toContain('warning: ');
    const result = await run('check-naming', dir);
    expect(result.code).toBe(0);
    expect(result.stdout).toBe(`${NAMING}\n`);
    expect(result.stderr).toBe(validate.stderr + (await violationLines(dir)));
  });

  test('a project of a model without errors and one with: 1, the error, the naming line and violations of the first only', async () => {
    const project = await folder();
    await example(join(project, 'a'), {
      file: 'entities/tag.yaml',
      search: '    domain: name\n',
      replace: '    domain: namex\n',
    });
    await example(join(project, 'b'), {
      file: 'model.yaml',
      search: 'id: shop\n',
      replace: 'id: shop_b\n',
    });
    expect(await run('check-naming', project)).toEqual({
      code: 1,
      stdout: `b: ${NAMING}\n`,
      stderr:
        'a/entities/tag.yaml:14:5: attribute "tag_nm": unknown domain "namex" [R02]\n' +
        (await violationLines(project, 'b')) +
        '\n' +
        '1 error(s)\n',
    });
  });

  test('a project of two models without errors: the violations and the naming line of each, in model order', async () => {
    const project = await folder();
    await example(join(project, 'a'), {
      file: 'model.yaml',
      search: 'id: shop\n',
      replace: 'id: shop_a\n',
    });
    await example(join(project, 'b'), {
      file: 'model.yaml',
      search: 'id: shop\n',
      replace: 'id: shop_b\n',
    });
    expect(await run('check-naming', project)).toEqual({
      code: 0,
      stdout: `a: ${NAMING}\nb: ${NAMING}\n`,
      stderr:
        (await violationLines(project, 'a')) +
        (await violationLines(project, 'b')),
    });
  });

  test('two models of one id: 1, P01 twice, no naming line and no violations', async () => {
    const project = await folder();
    await example(join(project, 'a'));
    await example(join(project, 'b'));
    expect(await run('check-naming', project)).toEqual({
      code: 1,
      stdout: '',
      stderr:
        'a/model.yaml:2:1: duplicate model id "shop" (also in b/model.yaml) [P01]\n' +
        'b/model.yaml:2:1: duplicate model id "shop" (also in a/model.yaml) [P01]\n' +
        '\n' +
        '2 error(s)\n',
    });
  });

  test('a model folder with a model.yaml inside: 1, P02, no naming line', async () => {
    const dir = await example(await folder());
    await model(dir, { 'notes/model.yaml': MANIFEST });
    expect(await run('check-naming', dir)).toEqual({
      code: 1,
      stdout: '',
      stderr:
        'notes/model.yaml:1:1: model.yaml inside another model (model.yaml) [P02]\n' +
        '\n' +
        '1 error(s)\n',
    });
  });

  test.each([
    ['no arguments', [], `${USAGE}\n`],
    [
      'an unknown command',
      ['check', 'a'],
      `Unknown command: check. ${USAGE}\n`,
    ],
    ['check-naming without a folder', ['check-naming'], `${COMMAND_USAGE}\n`],
    [
      'check-naming with two folders',
      ['check-naming', 'a', 'b'],
      `${COMMAND_USAGE}\n`,
    ],
  ])('%s: 2 and the usage', async (_name, args, stderr) => {
    expect(await run(...args)).toEqual({ code: 2, stdout: '', stderr });
  });

  test.each([
    ['a folder without models', async () => folder(), 'No model found in'],
    [
      'a missing path',
      async () => join(await folder(), 'missing'),
      'Not a folder:',
    ],
  ])('%s: 2 and the reason, as validate', async (_name, make, reason) => {
    const dir = await make();
    const result = await run('check-naming', dir);
    expect(result).toEqual({
      code: 2,
      stdout: '',
      stderr: `${reason} ${dir}\n`,
    });
    expect(await run('validate', dir)).toEqual(result);
  });

  test('a name with a newline: its violation is one line, the newline escaped', async () => {
    const dir = await model(await folder(), {
      'model.yaml': MANIFEST,
      'entities/e.yaml':
        'id: e\nname: E\nattributes:\n  - id: a\n    name: "첫\\n둘"\n    type:\n      base: string\n',
    });
    expect(await run('check-naming', dir)).toEqual({
      code: 0,
      stdout:
        'Naming: 0 of 1 attributes comply (0.0%), 0 not assessable, 1 violation(s)\n',
      stderr:
        'entities/e.yaml:5:5: warning: attribute "a": name "첫\\n둘" has parts that are not dictionary words: "첫둘" [unknown-word]\n',
    });
  });

  test('validate prints and exits on the example as before', async () => {
    expect(await run('validate', `${EXAMPLES}/shop`)).toEqual({
      code: 0,
      stdout:
        'OK: 10 entities, 11 relationships, 1 subtype clusters, 3 subject areas, 2 layouts, 5 words, 4 terms, 8 domains\n',
      stderr: '',
    });
  });
});

describe('check-naming: closed output', () => {
  test('stdout closed after the first chunk while the CLI still writes: no stack, nothing on stderr', async () => {
    // Long folder names: the naming lines (about 450 KB) are far more than a
    // pipe's buffer, so writing goes on after the reader closed.
    const project = await folder();
    for (let i = 0; i < 900; i += 1) {
      const dir = join(project, `m${i}-${'x'.repeat(240)}`, 'y'.repeat(240));
      await model(dir, {
        'model.yaml': MANIFEST.replace('id: m\n', `id: m${i}\n`),
      });
    }
    const child = spawn(process.execPath, [bin, 'check-naming', project], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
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
    expect(stderr).toBe('');
    expect(signal).toBeNull();
    // Every model is clean: 0 if main had returned when the pipe closed, 2 if not.
    expect([0, 2]).toContain(code);
  }, 60_000);
});

describe('check-naming: the violation line', () => {
  const violation: NamingViolation = {
    kind: 'abbreviation',
    severity: 'warning',
    file: 'entities/e.yaml',
    path: '/attributes/0/physical/name',
    message: 'attribute "a": physical name "X" is not the standard: "A"',
  };

  test('with a position: file, line and column', () => {
    expect(violationLine({ ...violation, line: 7, column: 9 })).toBe(
      'entities/e.yaml:7:9: warning: attribute "a": physical name "X" is not the standard: "A" [abbreviation]',
    );
  });

  test('without one: the file alone', () => {
    expect(violationLine(violation)).toBe(
      'entities/e.yaml: warning: attribute "a": physical name "X" is not the standard: "A" [abbreviation]',
    );
  });
});
