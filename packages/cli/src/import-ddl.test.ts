import { execFile, spawn } from 'node:child_process';
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  type DdlImportDialect,
  type DdlImportIssue,
  type FileSystemAdapter,
  FileNotFoundError,
  importDdl,
  serializeModel,
  slugify,
} from '@erdmaker/core';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { main } from './main.js';

const PACKAGE_DIR = fileURLToPath(new URL('../', import.meta.url));
const REPO_DIR = fileURLToPath(new URL('../../../', import.meta.url));
const EXAMPLE = 'format/v0/examples/shop';
const GOLDEN_DIR = join(REPO_DIR, 'packages/core/src/ddl/golden');

// FR-13's lines, as the spec writes them.
const IMPORT_USAGE =
  'Usage: erdmaker import ddl <file> --dialect <mysql|postgresql> --out <dir> [--no-subject-areas]';
const COMMANDS_USAGE =
  'Usage: erdmaker <validate|check-naming> <dir> | erdmaker export ddl <dir> --dialect <mysql|postgresql> | erdmaker export dbml <dir> [--dialect <mysql|postgresql>] | erdmaker export mermaid <dir> [--names <logical|physical>] [--dialect <mysql|postgresql>] | erdmaker export docs <dir> --out <file.xlsx> [--template <file.xlsx>] [--dialect <mysql|postgresql>] | erdmaker export template --out <file.xlsx> | erdmaker export alter <a> [<b>] --dialect <mysql|postgresql> | erdmaker import ddl <file> --dialect <mysql|postgresql> --out <dir> [--no-subject-areas] | erdmaker import dbml <file> --out <dir> [--dialect <mysql|postgresql>] [--no-subject-areas] | erdmaker diff <a> [<b>] | erdmaker report <a> [<b>] [--dialect <mysql|postgresql>] | erdmaker merge [<dir>] [--take <what>=<ours|theirs>]... [--ours|--theirs] [--base <version>] [--overwrite]';
const NO_TABLES =
  'no table was imported: the input has no CREATE TABLE statement the import could read [no-tables]';
const NOT_READ =
  'warning: statement: not a statement the import reads [unparsed-statement]';
// F02 FR-11, F05 FR-08: the example's lines before this feature.
const EXAMPLE_OK =
  'OK: 10 entities, 11 relationships, 1 subtype clusters, 3 subject areas, 2 layouts, 5 words, 4 terms, 8 domains\n';
const EXAMPLE_NAMING =
  'Naming: 4 of 27 attributes comply (14.8%), 0 not assessable, 23 violation(s)\n';

const isRoot = process.getuid?.() === 0;

let bin = '';
let base = '';
const golden: Record<DdlImportDialect, string> = {
  postgresql: '',
  mysql: '',
};

beforeAll(async () => {
  const manifest = JSON.parse(
    await readFile(join(PACKAGE_DIR, 'package.json'), 'utf8'),
  ) as { bin: { erdmaker: string } };
  bin = join(PACKAGE_DIR, manifest.bin.erdmaker);
  base = await mkdtemp(join(tmpdir(), 'erdmaker-import-'));
  for (const dialect of ['postgresql', 'mysql'] as const) {
    golden[dialect] = await readFile(
      join(GOLDEN_DIR, `shop.${dialect}.sql`),
      'utf8',
    );
  }
});

afterAll(async () => {
  await rm(base, { recursive: true, force: true });
});

interface Run {
  code: number | null;
  stdout: string;
  stderr: string;
}

/** Runs the declared bin file as a child process, from `cwd` (the repository root by default). */
function runIn(cwd: string, ...args: string[]): Promise<Run> {
  return new Promise((done) => {
    execFile(
      process.execPath,
      [bin, ...args],
      { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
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

const run = (...args: string[]) => runIn(REPO_DIR, ...args);

/** A new empty folder under the test's temporary folder. */
const folder = () => mkdtemp(join(base, 'case-'));

/** `text` in a new file `name` of a new folder; its path. */
async function file(text: string | Uint8Array, name = 'in.sql') {
  const path = join(await folder(), name);
  await writeFile(path, text);
  return path;
}

/** Every file under `dir`, `path → text`, paths relative to it with `/`. */
async function filesIn(dir: string): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  for (const entry of await readdir(dir, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    files[
      path
        .slice(dir.length + 1)
        .split('\\')
        .join('/')
    ] = await readFile(path, 'utf8');
  }
  return files;
}

/** What `importDdl` gives as files, `path → text`. */
function expectedFiles(
  text: string,
  dialect: DdlImportDialect,
  options: Parameters<typeof importDdl>[2],
): Record<string, string> {
  const result = importDdl(text, dialect, options);
  expect(result.model).toBeDefined();
  return Object.fromEntries(
    serializeModel(result.model!).map((one) => [one.file, one.text]),
  );
}

const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

/** FR-13's stderr line of one issue. */
function issueLine(path: string, issue: DdlImportIssue): string {
  const place =
    issue.line === undefined ? '' : `:${issue.line}:${issue.column}`;
  const warning = issue.severity === 'warning' ? 'warning: ' : '';
  return `${path}${place}: ${warning}${issue.message} [${issue.code}]`;
}

/** Exit 2 with `line` on stderr, nothing on stdout. */
function expectExit2(result: Run, line: string): void {
  expect(result).toEqual({ code: 2, stdout: '', stderr: `${line}\n` });
}

const TABLE = 'CREATE TABLE t (id int PRIMARY KEY);\n';

describe('import ddl', () => {
  describe('기준 DDL', () => {
    test.each([
      ['postgresql', 68],
      ['mysql', 22],
    ] as const)(
      '%s: exit 0, no stderr, the two lines, the 25 files of importDdl, and validate passes',
      async (dialect, imported) => {
        const out = join(await folder(), 'shop');
        const path = join(GOLDEN_DIR, `shop.${dialect}.sql`);
        const result = await run(
          'import',
          'ddl',
          path,
          '--dialect',
          dialect,
          '--out',
          out,
        );
        expect(result).toEqual({
          code: 0,
          stderr: '',
          stdout:
            `Imported: 10 entities, 35 attributes, 12 relationships, 1 subject area(s) into ${out}\n` +
            `Statements: ${imported} imported, 0 ignored, 0 unsupported, 0 not read\n`,
        });
        const files = await filesIn(out);
        expect(Object.keys(files)).toHaveLength(25);
        expect(files).toEqual(
          expectedFiles(golden[dialect], dialect, {
            modelId: 'shop',
            modelName: 'shop',
          }),
        );
        const validated = await run('validate', out);
        expect(validated.code).toBe(0);
        expect(validated.stderr).toBe('');
        expect(validated.stdout).toMatch(
          /^OK: 10 entities, 12 relationships, /,
        );
      },
    );

    test('--dialect=mysql and --out=<dir> in another order', async () => {
      const out = join(await folder(), 'shop');
      const result = await run(
        'import',
        'ddl',
        `--out=${out}`,
        '--dialect=mysql',
        join(GOLDEN_DIR, 'shop.mysql.sql'),
      );
      expect(result.code).toBe(0);
      expect(result.stderr).toBe('');
      expect(await filesIn(out)).toEqual(
        expectedFiles(golden.mysql, 'mysql', {
          modelId: 'shop',
          modelName: 'shop',
        }),
      );
    });

    test('the options before the file', async () => {
      const out = join(await folder(), 'shop');
      const result = await run(
        'import',
        'ddl',
        '--no-subject-areas',
        '--out',
        out,
        '--dialect',
        'postgresql',
        join(GOLDEN_DIR, 'shop.postgresql.sql'),
      );
      expect(result.code).toBe(0);
      expect(result.stderr).toBe('');
      expect(await filesIn(out)).toEqual(
        expectedFiles(golden.postgresql, 'postgresql', {
          modelId: 'shop',
          modelName: 'shop',
          subjectAreas: false,
        }),
      );
    });

    test('--no-subject-areas writes the model importDdl gives without the area drafts', async () => {
      const out = join(await folder(), 'shop');
      const result = await run(
        'import',
        'ddl',
        join(GOLDEN_DIR, 'shop.mysql.sql'),
        '--dialect',
        'mysql',
        '--out',
        out,
        '--no-subject-areas',
      );
      const expected = expectedFiles(golden.mysql, 'mysql', {
        modelId: 'shop',
        modelName: 'shop',
        subjectAreas: false,
      });
      const counts = importDdl(golden.mysql, 'mysql', {
        subjectAreas: false,
      }).counts;
      expect(result).toEqual({
        code: 0,
        stderr: '',
        stdout:
          `Imported: 10 entities, 35 attributes, 12 relationships, ${counts.subjectAreas} subject area(s) into ${out}\n` +
          'Statements: 22 imported, 0 ignored, 0 unsupported, 0 not read\n',
      });
      expect(await filesIn(out)).toEqual(expected);
    });
  });

  describe('문제', () => {
    test('a warning with a place: exit 0, <file>:<line>:<column>: warning: … [<code>]', async () => {
      const path = await file(`${TABLE}CREATE VIEW v AS SELECT 1;\n`);
      const out = join(await folder(), 'm');
      const result = await run(
        'import',
        'ddl',
        path,
        '--dialect',
        'postgresql',
        '--out',
        out,
      );
      expect(result.code).toBe(0);
      expect(result.stderr).toBe(
        `${path}:2:1: warning: CREATE VIEW is not imported [unsupported-statement]\n`,
      );
      expect(result.stdout.split('\n')[1]).toBe(
        'Statements: 1 imported, 0 ignored, 1 unsupported, 0 not read',
      );
      expect(await exists(join(out, 'model.yaml'))).toBe(true);
    });

    test('a statement not read is a warning: exit 0, counted as not read only', async () => {
      const path = await file(`${TABLE}CREATE VIEW v AS SELECT 1;\nhello;\n`);
      const out = join(await folder(), 'm');
      const result = await run(
        'import',
        'ddl',
        path,
        '--dialect',
        'mysql',
        '--out',
        out,
      );
      expect(result.code).toBe(0);
      expect(result.stderr).toBe(
        `${path}:2:1: warning: CREATE VIEW is not imported [unsupported-statement]\n` +
          `${path}:3:1: ${NOT_READ}\n`,
      );
      expect(result.stdout.split('\n')[1]).toBe(
        'Statements: 1 imported, 0 ignored, 1 unsupported, 1 not read',
      );
    });

    test('no table: exit 1, <file>: … [no-tables], an empty line, 1 error(s), and no folder', async () => {
      const path = await file('-- nothing here\n');
      const out = join(await folder(), 'm');
      const result = await run(
        'import',
        'ddl',
        path,
        '--dialect',
        'postgresql',
        '--out',
        out,
      );
      expect(result).toEqual({
        code: 1,
        stdout: '',
        stderr: `${path}: ${NO_TABLES}\n\n1 error(s)\n`,
      });
      expect(await exists(out)).toBe(false);
    });

    test('no table and warnings: the place-less error first, warnings not counted as errors', async () => {
      const path = await file('hello world; 1 2 3;');
      const out = join(await folder(), 'a', 'b');
      const result = await run(
        'import',
        'ddl',
        path,
        '--dialect',
        'mysql',
        '--out',
        out,
      );
      expect(result).toEqual({
        code: 1,
        stdout: '',
        stderr: [
          `${path}: ${NO_TABLES}`,
          `${path}:1:1: ${NOT_READ}`,
          `${path}:1:14: ${NOT_READ}`,
          '',
          '1 error(s)',
          '',
        ].join('\n'),
      });
      expect(await exists(join(out, '..'))).toBe(false);
    });

    test('two BOMs: the text reaches importDdl as it is, so the lines are those of importDdl', async () => {
      const text = '\uFEFF\uFEFFCREATE TABLE t (a int);\nhello;\n';
      const path = await file(text);
      const out = join(await folder(), 'm');
      const result = await run(
        'import',
        'ddl',
        path,
        '--dialect',
        'postgresql',
        '--out',
        out,
      );
      const issues = importDdl(text, 'postgresql').issues;
      expect(issues.length).toBeGreaterThan(0);
      const errors = issues.filter((one) => one.severity === 'error').length;
      const lines = issues.map((one) => `${issueLine(path, one)}\n`).join('');
      expect(result.stderr).toBe(
        errors > 0 ? `${lines}\n${errors} error(s)\n` : lines,
      );
      expect(result.code).toBe(errors > 0 ? 1 : 0);
    });

    test('one BOM is the text without it', async () => {
      const path = await file(`\uFEFF${TABLE}hello;\n`);
      const out = join(await folder(), 'm');
      const result = await run(
        'import',
        'ddl',
        path,
        '--dialect',
        'postgresql',
        '--out',
        out,
      );
      expect(result.code).toBe(0);
      expect(result.stderr).toBe(`${path}:2:1: ${NOT_READ}\n`);
    });
  });

  describe('사용법', () => {
    test.each([
      ['import ddl', ['import', 'ddl']],
      [
        'import ddl f --dialect mysql',
        ['import', 'ddl', 'f', '--dialect', 'mysql'],
      ],
      ['import ddl f --out d', ['import', 'ddl', 'f', '--out', 'd']],
      [
        'import ddl f g --dialect mysql --out d',
        ['import', 'ddl', 'f', 'g', '--dialect', 'mysql', '--out', 'd'],
      ],
      [
        'import ddl f --dialect mysql --out d --out e',
        [
          'import',
          'ddl',
          'f',
          '--dialect',
          'mysql',
          '--out',
          'd',
          '--out',
          'e',
        ],
      ],
      [
        'import ddl f --dialect mysql --out d --force',
        ['import', 'ddl', 'f', '--dialect', 'mysql', '--out', 'd', '--force'],
      ],
      [
        'import ddl --dialect mysql --out d (no file)',
        ['import', 'ddl', '--dialect', 'mysql', '--out', 'd'],
      ],
      [
        'import ddl f --dialect mysql --dialect mysql --out d',
        [
          'import',
          'ddl',
          'f',
          '--dialect',
          'mysql',
          '--dialect',
          'mysql',
          '--out',
          'd',
        ],
      ],
      [
        'import ddl f --out d --dialect (last)',
        ['import', 'ddl', 'f', '--out', 'd', '--dialect'],
      ],
      [
        'import ddl f --dialect mysql --out (last)',
        ['import', 'ddl', 'f', '--dialect', 'mysql', '--out'],
      ],
      [
        'import ddl f --dialect mysql --out=',
        ['import', 'ddl', 'f', '--dialect', 'mysql', '--out='],
      ],
      [
        'import ddl f --dialect= --out d',
        ['import', 'ddl', 'f', '--dialect=', '--out', 'd'],
      ],
      [
        'import ddl f --dialect mysql --out d --no-subject-areas --no-subject-areas',
        [
          'import',
          'ddl',
          'f',
          '--dialect',
          'mysql',
          '--out',
          'd',
          '--no-subject-areas',
          '--no-subject-areas',
        ],
      ],
      [
        'import ddl f --dialect mysql --out d --no-subject-areas=yes',
        [
          'import',
          'ddl',
          'f',
          '--dialect',
          'mysql',
          '--out',
          'd',
          '--no-subject-areas=yes',
        ],
      ],
    ])('%s: the usage of import ddl', async (_, args) => {
      expectExit2(await run(...args), IMPORT_USAGE);
    });

    test.each([[['import']], [['import', 'sql', 'f']]])(
      '%j: the usage of each kind of import',
      async (args) => {
        expectExit2(
          await run(...args),
          `${IMPORT_USAGE} | erdmaker import dbml <file> --out <dir> [--dialect <mysql|postgresql>] [--no-subject-areas]`,
        );
      },
    );

    test.each(['oracle', 'toString', 'MySQL', '-x'])(
      '--dialect %s: Unknown dialect',
      async (name) => {
        expectExit2(
          await run('import', 'ddl', 'f', '--dialect', name, '--out', 'd'),
          `Unknown dialect: ${name}. ${IMPORT_USAGE}`,
        );
      },
    );

    test('no command: the usage of all commands', async () => {
      expectExit2(await run(), COMMANDS_USAGE);
    });

    test('an unknown command: Unknown command and the usage of all commands', async () => {
      expectExit2(
        await run('imports', 'ddl'),
        `Unknown command: imports. ${COMMANDS_USAGE}`,
      );
    });

    test('validate with two folders keeps its own usage', async () => {
      expectExit2(
        await run('validate', 'a', 'b'),
        'Usage: erdmaker validate <dir>',
      );
    });
  });

  describe('파일과 폴더', () => {
    test('a missing file: Not a file', async () => {
      const path = join(await folder(), 'none.sql');
      expectExit2(
        await run('import', 'ddl', path, '--dialect', 'mysql', '--out', 'd'),
        `Not a file: ${path}`,
      );
    });

    test('a folder as the file: Not a file', async () => {
      const path = await folder();
      expectExit2(
        await run('import', 'ddl', path, '--dialect', 'mysql', '--out', 'd'),
        `Not a file: ${path}`,
      );
    });

    test.skipIf(isRoot)(
      'a file that cannot be read: Cannot read <file>: <reason>',
      async () => {
        const path = await file(TABLE);
        await chmod(path, 0o000);
        expectExit2(
          await run('import', 'ddl', path, '--dialect', 'mysql', '--out', 'd'),
          `Cannot read ${path}: EACCES: permission denied, open '${path}'`,
        );
      },
    );

    test('a byte 0xff: not UTF-8 text', async () => {
      const path = await file(
        Buffer.concat([
          Buffer.from('CREATE TABLE t (a int); -- '),
          Buffer.from([0xff]),
        ]),
      );
      const out = join(await folder(), 'm');
      expectExit2(
        await run('import', 'ddl', path, '--dialect', 'mysql', '--out', out),
        `Cannot read ${path}: it is not UTF-8 text`,
      );
      expect(await exists(out)).toBe(false);
    });

    test('a file as <dir>: Not a folder', async () => {
      const path = await file(TABLE);
      const out = await file('x', 'out');
      expectExit2(
        await run('import', 'ddl', path, '--dialect', 'mysql', '--out', out),
        `Not a folder: ${out}`,
      );
      expect(await readFile(out, 'utf8')).toBe('x');
    });

    test('a <dir> with one dot file: Output folder is not empty, nothing written', async () => {
      const path = await file(TABLE);
      const out = await folder();
      await writeFile(join(out, '.keep'), '');
      expectExit2(
        await run('import', 'ddl', path, '--dialect', 'mysql', '--out', out),
        `Output folder is not empty: ${out}`,
      );
      expect(await readdir(out)).toEqual(['.keep']);
    });

    test('an empty folder that is there is written to', async () => {
      const path = await file(TABLE);
      const out = await folder();
      const result = await run(
        'import',
        'ddl',
        path,
        '--dialect',
        'mysql',
        '--out',
        out,
      );
      expect(result.code).toBe(0);
      expect(result.stderr).toBe('');
      expect(await exists(join(out, 'model.yaml'))).toBe(true);
    });

    test('a <dir> under folders that are not there: they are made', async () => {
      const path = await file(TABLE);
      const out = join(await folder(), 'a', 'b', 'c');
      const result = await run(
        'import',
        'ddl',
        path,
        '--dialect',
        'postgresql',
        '--out',
        out,
      );
      expect(result.code).toBe(0);
      expect(await exists(join(out, 'model.yaml'))).toBe(true);
    });

    test('--out -x is the folder -x', async () => {
      const cwd = await folder();
      const path = await file(TABLE);
      const result = await runIn(
        cwd,
        'import',
        'ddl',
        path,
        '--out',
        '-x',
        '--dialect',
        'mysql',
      );
      expect(result.code).toBe(0);
      expect(result.stdout.split('\n')[0]).toMatch(/ into -x$/);
      expect(await exists(join(cwd, '-x', 'model.yaml'))).toBe(true);
    });

    test('a file starting with - is given as ./-x', async () => {
      const cwd = await folder();
      await writeFile(join(cwd, '-x.sql'), TABLE);
      const result = await runIn(
        cwd,
        'import',
        'ddl',
        './-x.sql',
        '--dialect',
        'mysql',
        '--out',
        'm',
      );
      expect(result.code).toBe(0);
      expect(result.stderr).toBe('');
    });

    test.skipIf(isRoot)(
      'a <dir> that cannot be listed: Cannot write <dir>: <reason>, before importing',
      async () => {
        const path = await file('-- no table\n');
        const parent = await folder();
        const out = join(parent, 'locked');
        await mkdir(out);
        await chmod(out, 0o000);
        try {
          expectExit2(
            await run(
              'import',
              'ddl',
              path,
              '--dialect',
              'mysql',
              '--out',
              out,
            ),
            `Cannot write ${out}: EACCES: permission denied, scandir '${out}'`,
          );
        } finally {
          await chmod(out, 0o700);
        }
      },
    );

    test('a <dir> under a file: imported, then Cannot write <dir>, exit 2', async () => {
      const path = await file(TABLE);
      const blocker = await file('x', 'f');
      const out = join(blocker, 'm');
      const result = await run(
        'import',
        'ddl',
        path,
        '--dialect',
        'mysql',
        '--out',
        out,
      );
      expect(result.code).toBe(2);
      expect(result.stdout).toBe('');
      expect(result.stderr).toMatch(
        new RegExp(`^Cannot write ${escape(out)}: [^\\n]+\\n$`),
      );
    });

    test('a <dir> under a file and no table: exit 1 from the import', async () => {
      const path = await file('-- no table\n');
      const blocker = await file('x', 'f');
      const out = join(blocker, 'm');
      const result = await run(
        'import',
        'ddl',
        path,
        '--dialect',
        'mysql',
        '--out',
        out,
      );
      expect(result).toEqual({
        code: 1,
        stdout: '',
        stderr: `${path}: ${NO_TABLES}\n\n1 error(s)\n`,
      });
    });
  });

  describe('검사의 차례', () => {
    test('an unknown dialect comes before a missing file', async () => {
      expectExit2(
        await run(
          'import',
          'ddl',
          'none.sql',
          '--dialect',
          'oracle',
          '--out',
          'd',
        ),
        `Unknown dialect: oracle. ${IMPORT_USAGE}`,
      );
    });

    test('a missing file comes before a folder that is not empty', async () => {
      const out = await folder();
      await writeFile(join(out, 'a'), '');
      const path = join(await folder(), 'none.sql');
      expectExit2(
        await run('import', 'ddl', path, '--dialect', 'mysql', '--out', out),
        `Not a file: ${path}`,
      );
    });

    test('a folder that is not empty comes before a text with no table', async () => {
      const path = await file('-- no table\n');
      const out = await folder();
      await writeFile(join(out, 'a'), '');
      expectExit2(
        await run('import', 'ddl', path, '--dialect', 'mysql', '--out', out),
        `Output folder is not empty: ${out}`,
      );
    });
  });

  describe('쓰기 실패', () => {
    test('a write that fails: Cannot write <dir>: <reason>, exit 2, nothing on stdout', async () => {
      const path = await file(TABLE);
      const out = join(await folder(), 'm');
      const lines = { out: [] as string[], err: [] as string[] };
      const failing: FileSystemAdapter = {
        readText: (name) => Promise.reject(new FileNotFoundError(name)),
        writeText: () => Promise.reject(new Error('disk\nfull')),
        list: () => Promise.resolve([]),
        remove: () => Promise.resolve(),
      };
      const opened: string[] = [];
      const code = await main(
        ['import', 'ddl', path, '--dialect', 'mysql', '--out', out],
        {
          out: (line) => lines.out.push(line),
          err: (line) => lines.err.push(line),
        },
        (dir) => {
          opened.push(dir);
          return failing;
        },
      );
      expect(code).toBe(2);
      expect(opened).toEqual([out]);
      expect(lines).toEqual({
        out: [],
        err: [`Cannot write ${out}: disk\\nfull`],
      });
    });
  });

  describe('한 줄과 모델 이름', () => {
    test('a file and a folder with line breaks are printed on one line each', async () => {
      const path = await file('-- no table\n', 'a\nb.sql');
      const shown = path.replace('\n', '\\n');
      const out = join(await folder(), 'm');
      const failed = await run(
        'import',
        'ddl',
        path,
        '--dialect',
        'mysql',
        '--out',
        out,
      );
      expect(failed.stderr).toBe(`${shown}: ${NO_TABLES}\n\n1 error(s)\n`);

      const good = await file(TABLE);
      const odd = join(await folder(), 'c\rd');
      const written = await run(
        'import',
        'ddl',
        good,
        '--dialect',
        'mysql',
        '--out',
        odd,
      );
      expect(written.code).toBe(0);
      expect(written.stdout.split('\n')[0]).toMatch(/ into .*c\\rd$/);
      expect(written.stdout.split('\n')).toHaveLength(3);
    });

    test('modelName is the base name of the resolved <dir>, modelId its slug (--out .)', async () => {
      const parent = await folder();
      const cwd = join(parent, 'My Shop');
      await mkdir(cwd);
      const path = await file(TABLE);
      const result = await runIn(
        cwd,
        'import',
        'ddl',
        path,
        '--dialect',
        'postgresql',
        '--out',
        '.',
      );
      expect(result.code).toBe(0);
      expect(result.stdout.split('\n')[0]).toMatch(/ into \.$/);
      expect(await filesIn(cwd)).toEqual(
        expectedFiles(TABLE, 'postgresql', {
          modelId: 'my_shop',
          modelName: 'My Shop',
        }),
      );
    });

    test('a <dir> ending in / names the model after its last folder', async () => {
      const parent = await folder();
      const path = await file(TABLE);
      const out = `${join(parent, '주문 관리')}/`;
      const result = await run(
        'import',
        'ddl',
        path,
        '--dialect',
        'mysql',
        '--out',
        out,
      );
      expect(result.code).toBe(0);
      const written = await readFile(join(out, 'model.yaml'), 'utf8');
      expect(written).toBe(
        expectedFiles(TABLE, 'mysql', {
          modelId: slugify('주문 관리'),
          modelName: '주문 관리',
        })['model.yaml'],
      );
    });

    test('a base name with no slug letters gives the id model', async () => {
      const parent = await folder();
      const path = await file(TABLE);
      const out = join(parent, '--');
      const result = await run(
        'import',
        'ddl',
        path,
        '--dialect',
        'mysql',
        '--out',
        out,
      );
      expect(result.code).toBe(0);
      expect(await readFile(join(out, 'model.yaml'), 'utf8')).toBe(
        expectedFiles(TABLE, 'mysql', { modelId: 'model', modelName: '--' })[
          'model.yaml'
        ],
      );
    });
  });

  describe('닫힌 출력', () => {
    test('stderr closed after the first chunk while the CLI still writes: no stack, the exit code of the rule', async () => {
      const dir = await folder();
      // Some 40,000 warning lines, far more than a pipe's buffer.
      const path = join(dir, 'many.sql');
      await writeFile(path, `${TABLE}${'hello;\n'.repeat(40_000)}`);
      const probe = join(dir, 'probe.mjs');
      const seen = join(dir, 'seen.json');
      await writeFile(
        probe,
        [
          "import { writeFileSync } from 'node:fs';",
          'let first = true;',
          "process.stderr.on('error', (error) => {",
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
          'import',
          'ddl',
          path,
          '--dialect',
          'mysql',
          '--out',
          join(dir, 'm'),
        ],
        { stdio: ['ignore', 'pipe', 'pipe'] },
      );
      let chunks = 0;
      child.stderr.on('data', () => {
        chunks += 1;
        child.stderr.destroy();
      });
      let stdout = '';
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (text: string) => (stdout += text));
      const [code, signal] = await new Promise<[number | null, string | null]>(
        (done) => child.on('close', (...end) => done(end)),
      );
      expect(chunks).toBe(1);
      expect(stdout).not.toContain('node:events');
      expect(stdout).not.toMatch(/^\s*at /m);
      expect(signal).toBeNull();
      const { code: error, exitCode } = JSON.parse(
        await readFile(seen, 'utf8'),
      ) as { code: string; exitCode: number | null };
      expect(error).toBe('EPIPE');
      // No error in the text: main's 0 if it had returned when the pipe closed, 2 if not.
      expect(code).toBe(exitCode ?? 2);
    }, 60_000);
  });

  describe('다른 명령은 그대로', () => {
    test('validate on the example', async () => {
      expect(await run('validate', EXAMPLE)).toEqual({
        code: 0,
        stdout: EXAMPLE_OK,
        stderr: '',
      });
    });

    test('check-naming on the example', async () => {
      const result = await run('check-naming', EXAMPLE);
      expect(result.code).toBe(0);
      expect(result.stdout).toBe(EXAMPLE_NAMING);
      expect(result.stderr.trimEnd().split('\n')).toHaveLength(23);
    });

    test.each(['postgresql', 'mysql'] as const)(
      'export ddl --dialect %s on the example',
      async (dialect) => {
        expect(
          await run('export', 'ddl', EXAMPLE, '--dialect', dialect),
        ).toEqual({ code: 0, stdout: golden[dialect], stderr: '' });
      },
    );
  });
  // Stage 10 review (D-06): inputs that tell apart what the golden DDL and
  // the cases above cannot.
  describe('단계 10 리뷰', () => {
    const TWO_SCHEMAS =
      'CREATE TABLE s0.p (id int PRIMARY KEY);\nCREATE TABLE s1.q (id int PRIMARY KEY);\n';

    test('two schemas give two subject areas, and --no-subject-areas gives the one area', async () => {
      const path = await file(TWO_SCHEMAS);
      const out = join(await folder(), 'm');
      const result = await run(
        'import',
        'ddl',
        path,
        '--dialect',
        'postgresql',
        '--out',
        out,
      );
      expect(result).toEqual({
        code: 0,
        stderr: '',
        stdout:
          `Imported: 2 entities, 2 attributes, 0 relationships, 2 subject area(s) into ${out}\n` +
          'Statements: 2 imported, 0 ignored, 0 unsupported, 0 not read\n',
      });
      const areas = Object.keys(await filesIn(out))
        .filter((one) => one.startsWith('subject-areas/'))
        .sort();
      expect(areas).toEqual(['subject-areas/s0.yaml', 'subject-areas/s1.yaml']);

      const none = join(await folder(), 'm');
      const without = await run(
        'import',
        'ddl',
        path,
        '--dialect',
        'postgresql',
        '--out',
        none,
        '--no-subject-areas',
      );
      expect(without).toEqual({
        code: 0,
        stderr: '',
        stdout:
          `Imported: 2 entities, 2 attributes, 0 relationships, 1 subject area(s) into ${none}\n` +
          'Statements: 2 imported, 0 ignored, 0 unsupported, 0 not read\n',
      });
      expect(
        Object.keys(await filesIn(none)).filter((one) =>
          one.startsWith('subject-areas/'),
        ),
      ).toEqual(['subject-areas/all.yaml']);
    });

    test.each([
      ['--out', ['--dialect', 'mysql', '--out', '']],
      ['--dialect', ['--dialect', '', '--out', 'd']],
    ])(
      'an empty value after %s: the usage of import ddl, nothing written',
      async (_, options) => {
        const cwd = await folder();
        const path = join(cwd, 'in.sql');
        await writeFile(path, TABLE);
        expectExit2(
          await runIn(cwd, 'import', 'ddl', path, ...options),
          IMPORT_USAGE,
        );
        expect(await readdir(cwd)).toEqual(['in.sql']);
      },
    );

    test('a path through a file: Not a file', async () => {
      const path = join(await file(TABLE), 'x');
      expectExit2(
        await run('import', 'ddl', path, '--dialect', 'mysql', '--out', 'd'),
        `Not a file: ${path}`,
      );
    });

    test('a device as the file: Not a file', async () => {
      expectExit2(
        await run(
          'import',
          'ddl',
          '/dev/null',
          '--dialect',
          'mysql',
          '--out',
          'nn',
        ),
        'Not a file: /dev/null',
      );
    });

    test('a file name that starts with -: the usage of import ddl', async () => {
      expectExit2(
        await run(
          'import',
          'ddl',
          '-x.sql',
          '--dialect',
          'mysql',
          '--out',
          'd',
        ),
        IMPORT_USAGE,
      );
    });
  });
});

/** `text` as a literal part of a regular expression. */
function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
