import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createNodeFileSystem } from '@erdmaker/core/node';
import { main } from './main.js';

/** F15 (`docs/specs/export-docs.md`): the commands over the core's functions. */

const SHOP = fileURLToPath(
  new URL('../../../format/v0/examples/shop', import.meta.url),
);
let base = '';
beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'erdmaker-documents-'));
});
afterAll(() => rm(base, { recursive: true, force: true }));

async function run(...args: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(args, {
    out: (line) => out.push(line),
    err: (line) => err.push(line),
  });
  return { code, out: out.map((line) => `${line}\n`).join(''), err };
}

test('dbml out and in: the DDL of the new model is the DDL of the old', async () => {
  const dbml = await run('export', 'dbml', SHOP);
  expect([dbml.code, dbml.err]).toEqual([0, []]);
  const file = join(base, 'shop.dbml');
  await writeFile(file, dbml.out);
  const dir = join(base, 'shop');
  const made = await run('import', 'dbml', file, '--out', dir);
  expect([made.code, made.err]).toEqual([0, []]);
  expect(made.out).toBe(
    `Imported: 10 entities, 35 attributes, 12 relationships, 1 subject area(s) into ${dir}\n`,
  );
  expect((await run('validate', dir)).code).toBe(0);
  const ddl = (from: string) =>
    run('export', 'ddl', from, '--dialect', 'postgresql');
  expect((await ddl(dir)).out).toBe((await ddl(SHOP)).out);
  // Not over what is there.
  const again = await run('import', 'dbml', file, '--out', dir);
  expect(again).toEqual({
    code: 2,
    out: '',
    err: [`Output folder is not empty: ${dir}`],
  });
});

test('dbml in: a warning at its place, an error and no folder', async () => {
  const file = join(base, 'bad.dbml');
  await writeFile(file, 'TableGroup g { a }\n');
  const dir = join(base, 'none');
  const { code, err } = await run(
    'import',
    'dbml',
    file,
    '--out',
    dir,
    '--dialect=mysql',
  );
  expect(code).toBe(1);
  expect(err).toEqual([
    `${file}: no table was imported: the input has no Table the import could read [no-tables]`,
    `${file}:1:1: warning: TableGroup is not imported [unsupported-dbml]`,
    '',
    '1 error(s)',
  ]);
  await expect(stat(dir)).rejects.toThrow();
});

test('mermaid: logical, and physical when asked', async () => {
  const logical = await run('export', 'mermaid', SHOP);
  expect(logical.code).toBe(0);
  expect(logical.out).toContain('["고객"]');
  const physical = await run('export', 'mermaid', SHOP, '--names', 'physical');
  expect(physical.out).toContain('["CUSTOMER"]');
});

test('docs: the workbook, and with a template of its own', async () => {
  const file = join(base, 'docs.xlsx');
  const { code, out, err } = await run('export', 'docs', SHOP, '--out', file);
  expect([code, err]).toEqual([0, []]);
  expect(out).toBe(
    `Wrote: 10 tables, 35 columns, 9 entities, 4 terms to ${file}\n`,
  );
  const template = join(base, 'template.xlsx');
  expect((await run('export', 'template', '--out', template)).code).toBe(0);
  const own = join(base, 'own.xlsx');
  expect(
    (await run('export', 'docs', SHOP, '--template', template, '--out', own))
      .code,
  ).toBe(0);
  expect((await readFile(own)).equals(await readFile(file))).toBe(true);
});

test('docs: a template that is none is told and nothing is written', async () => {
  const template = join(base, 'text.xlsx');
  await writeFile(template, 'x');
  const file = join(base, 'not-made.xlsx');
  expect(
    await run('export', 'docs', SHOP, '--out', file, '--template', template),
  ).toEqual({
    code: 1,
    out: '',
    err: [`${template}: the template is not an .xlsx file`, '', '1 error(s)'],
  });
  expect(await readdir(base)).not.toContain('not-made.xlsx');
});

test.each([
  [['export', 'dbml'], /^Usage: erdmaker export dbml /],
  [['export', 'dbml', SHOP, '--out', 'x'], /^Usage: erdmaker export dbml /],
  [
    ['export', 'dbml', SHOP, '--dialect', 'oracle'],
    /^Unknown dialect: oracle\. Usage/,
  ],
  [['export', 'mermaid', SHOP, '--names=both'], /^Unknown names: both\. Usage/],
  [['export', 'docs', SHOP], /^Usage: erdmaker export docs /],
  [
    ['export', 'docs', SHOP, '--out', 'a', '--out', 'b'],
    /^Usage: erdmaker export docs /,
  ],
  [
    ['export', 'docs', SHOP, '--out', 'a', '--template', '/no/such'],
    /^Not a file: \/no\/such$/,
  ],
  [['export', 'docs', SHOP, '--out', '/no/such/a.xlsx'], /^Cannot write /],
  [['export', 'template'], /^Usage: erdmaker export template /],
  [['export', 'mermaid', '/no/such'], /^Not a folder: /],
  [['import', 'dbml', 'x'], /^Usage: erdmaker import dbml /],
  [['import', 'dbml', '/no/such', '--out', 'x'], /^Not a file: /],
])('%j: exit 2 and one line', async (args, line) => {
  const { code, out, err } = await run(...args);
  expect([code, out, err.length]).toEqual([2, '', 1]);
  expect(err[0]).toMatch(line);
});

test('two imports to one empty folder: one writes, the other is refused', async () => {
  const [a, b] = [join(base, 'a.dbml'), join(base, 'b.dbml')];
  await writeFile(a, 'Table t { id int [pk] }\nTable only_a { id int [pk] }\n');
  await writeFile(b, 'Table t { x int [pk] }\nTable only_b { id int [pk] }\n');
  for (let round = 0; round < 5; round += 1) {
    const dir = join(base, `both${round}`);
    const made = await Promise.all(
      [a, b].map((file) => run('import', 'dbml', file, '--out', dir)),
    );
    expect(made.map(({ code }) => code).sort()).toEqual([0, 2]);
    expect(made.find(({ code }) => code === 2)!.err.at(-1)).toBe(
      `Output folder is not empty: ${dir}`,
    );
    const names = await readdir(join(dir, 'entities'));
    expect(names).toHaveLength(2);
    expect(await readdir(dir)).not.toContain('.erdmaker-import');
  }
});

test('what is exported is what was checked: each file is read once', async () => {
  const seen = new Map<string, number>();
  const out: string[] = [];
  const code = await main(
    ['export', 'mermaid', SHOP],
    { out: (line) => out.push(line), err: () => undefined },
    (dir) => {
      const fs = createNodeFileSystem(dir);
      return {
        ...fs,
        list: (path) => fs.list(path),
        readText: (path) => {
          seen.set(path, (seen.get(path) ?? 0) + 1);
          return fs.readText(path);
        },
      };
    },
  );
  expect(code).toBe(0);
  expect([...seen.values()].every((times) => times === 1)).toBe(true);
});

test('an output path through a link is looked at where it is written', async () => {
  const base = await mkdtemp(join(tmpdir(), 'erdmaker-link-'));
  await mkdir(join(base, 'nested/child'), { recursive: true });
  await symlink(join(base, 'nested/child'), join(base, 'link'));
  await mkdir(join(base, 'out'));
  await writeFile(join(base, 'out/model.yaml'), 'mine');
  const file = join(base, 'a.dbml');
  await writeFile(file, 'Table a { id int [pk] }');
  const code = await main(
    ['import', 'dbml', file, '--out', `${base}/link/../out`],
    { out: () => undefined, err: () => undefined },
    createNodeFileSystem,
  );
  expect(code).toBe(2);
  expect(await readFile(join(base, 'out/model.yaml'), 'utf8')).toBe('mine');
  await rm(base, { recursive: true });
});
