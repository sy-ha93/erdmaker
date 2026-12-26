import { execFileSync } from 'node:child_process';
import {
  cp,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { main } from './main.js';

/** `docs/specs/pr-report.md`. */

const SHOP = fileURLToPath(
  new URL('../../../format/v0/examples/shop', import.meta.url),
);
const USAGE = 'Usage: erdmaker report <a> [<b>] [--dialect <mysql|postgresql>]';

let repo = '';
let shop = '';
beforeEach(async () => {
  repo = await mkdtemp(join(tmpdir(), 'erdmaker-report-'));
  shop = join(repo, 'shop');
  await cp(SHOP, shop, { recursive: true });
});
afterEach(() => rm(repo, { recursive: true, force: true }));

async function run(...args: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(['report', ...args], {
    out: (line) => out.push(line),
    err: (line) => err.push(line),
  });
  return { code, text: out.join('\n'), err };
}
const edit = async (file: string, from: string | RegExp, to: string) => {
  const path = join(shop, file);
  const text = await readFile(path, 'utf8');
  expect(text).toMatch(from);
  await writeFile(path, text.replace(from, to));
};

describe('erdmaker report', () => {
  test('nothing changed: one line for the model', async () => {
    const { code, text, err } = await run(SHOP, shop);
    expect({ code, err }).toEqual({ code: 0, err: [] });
    expect(text.split('\n')[0]).toBe('<!-- erdmaker-report -->');
    expect(text).toContain('✅ 1 model without changes.');
    expect(text).not.toContain('###');
  });

  test('a changed type: the change, the diagram, the draft and its warning', async () => {
    await edit('entities/customer.yaml', 'length: 320', 'length: 100');
    const { code, text } = await run(SHOP, shop, '--dialect', 'postgresql');
    expect(code).toBe(0);
    expect(text).toContain(
      '✅ **Validation**: 0 errors, 0 warnings\n\n**Changes**: 1 entity changed, 1 attribute changed (1 type)',
    );
    expect(text).toContain('      type: string(320) -> string(100)');
    expect(text).toMatch(/```mermaid\nerDiagram\n {2}"customer"/);
    expect(text).toContain('⚠️ 1 thing to check before running it.');
    expect(text).toContain('[length-reduced]');
    expect(text).toMatch(/```sql\n-- erdmaker ALTER draft/);
    expect(text).toContain('0 new violations');
  });

  test('a Git version, and the DBMS the model names', async () => {
    const git = (...args: string[]) =>
      execFileSync('git', args, {
        cwd: repo,
        env: {
          ...process.env,
          GIT_CONFIG_GLOBAL: '/dev/null',
          GIT_CONFIG_SYSTEM: '/dev/null',
          GIT_AUTHOR_NAME: 't',
          GIT_AUTHOR_EMAIL: 't@example.invalid',
          GIT_COMMITTER_NAME: 't',
          GIT_COMMITTER_EMAIL: 't@example.invalid',
        },
      });
    git('init', '-q', '-b', 'main');
    git('add', '.');
    git('commit', '-qm', 'one');
    await edit('entities/customer.yaml', 'length: 320', 'length: 400');
    const { code, text } = await run('main', shop);
    expect(code).toBe(0);
    const manifest = await readFile(join(shop, 'model.yaml'), 'utf8');
    for (const dialect of ['mysql', 'postgresql']) {
      expect(text.includes(`**ALTER (${dialect})**`)).toBe(
        manifest.includes(`dbms: ${dialect}`),
      );
    }
  });

  test('an error of this version: told, no draft, and 1', async () => {
    await edit('entities/customer.yaml', 'length: 320', 'length: -1');
    const { code, text } = await run(SHOP, shop);
    expect(code).toBe(1);
    expect(text).toMatch(/❌ \*\*Validation\*\*: \d+ errors?/);
    expect(text).toContain('entities/customer.yaml:');
    expect(text).toContain('not compared, as this version has files');
    expect(text).not.toContain('ALTER');
  });

  test('an error of the earlier version alone does not fail', async () => {
    await edit('entities/customer.yaml', 'length: 320', 'length: -1');
    const { code, text } = await run(shop, SHOP);
    expect(code).toBe(0);
    expect(text).toContain('not compared, as the earlier version has files');
  });

  test('a new and a removed model', async () => {
    await cp(shop, join(repo, 'more'), { recursive: true });
    await writeFile(
      join(repo, 'more/model.yaml'),
      (await readFile(join(shop, 'model.yaml'), 'utf8')).replace(
        /^id: .*$/m,
        'id: more',
      ),
    );
    const one = join(repo, 'one');
    await cp(shop, join(one, 'shop'), { recursive: true });
    const two = join(repo, 'two');
    await cp(shop, join(two, 'shop'), { recursive: true });
    await cp(join(repo, 'more'), join(two, 'more'), { recursive: true });
    const added = (await run(one, two)).text;
    expect(added).toContain('### `more` (`more`)');
    expect(added).toContain('**Changes**: new model, 10 entities added');
    expect(added).toMatch(/\*\*ALTER \(postgresql\)\*\*: \d+ statements/);
    expect(added).toContain('✅ 1 model without changes.');
    expect((await run(two, one)).text).toContain(
      '### `more`\n\n**Changes**: model removed',
    );
  });

  /** A project of the example under several ids, each in a folder of its name. */
  const project = async (name: string, ids: readonly string[]) => {
    const dir = join(repo, name);
    for (const id of ids) {
      await cp(SHOP, join(dir, id), { recursive: true });
      const file = join(dir, id, 'model.yaml');
      const text = await readFile(file, 'utf8');
      await writeFile(file, text.replace(/^id: .*$/m, `id: ${id}`));
    }
    return dir;
  };
  const change = async (dir: string, from: string, to: string) => {
    const file = join(dir, 'entities/customer.yaml');
    await writeFile(file, (await readFile(file, 'utf8')).replace(from, to));
  };

  test('a model with an error comes first, however many changed', async () => {
    const ids = Array.from({ length: 53 }, (_, n) => `m${n + 10}`);
    const one = await project('one', ids);
    const two = await project('two', ids);
    for (const id of ids) {
      await change(
        join(two, id),
        'length: 320',
        id === 'm62' ? 'length: -1' : 'length: 100',
      );
    }
    const { code, text } = await run(one, two);
    expect(code).toBe(1);
    expect(text).toMatch(/❌ \d+ errors? in this version\./);
    expect(text.indexOf('### `m62`')).toBeLessThan(text.indexOf('### `m10`'));
    expect(text).toContain('<summary>Problems</summary>');
    expect(text).toContain('… 3 more models with changes.');
    expect(text.length).toBeLessThan(60_001);
  }, 30_000);

  test('a model.yaml that cannot be read is not a removed model', async () => {
    const one = await project('one', ['a', 'b']);
    const two = await project('two', ['a', 'b']);
    await writeFile(join(two, 'b/model.yaml'), 'id: [');
    const broken = (await run(one, two)).text;
    expect(broken).not.toContain('model removed');
    expect(broken).toContain('not compared, as this version has files');
    expect((await run(two, one)).text).not.toContain('new model');
  });

  test('old violations are not new because the earlier version had an error', async () => {
    const bad = join(repo, 'bad');
    await cp(SHOP, bad, { recursive: true });
    const [link] = (await readdir(join(bad, 'relationships'))).sort();
    const file = join(bad, 'relationships', link!);
    await writeFile(
      file,
      (await readFile(file, 'utf8')).replace(/^parent: .*$/m, 'parent: nobody'),
    );
    const { code, text } = await run(bad, SHOP);
    expect(code).toBe(0);
    expect(text).toContain('What is new is not known');
    expect(text).not.toContain('new violation');
  });

  test('an entity of the physical model alone is drawn by its physical name', async () => {
    const file = join(shop, 'entities/product_tag.yaml');
    const text = await readFile(file, 'utf8');
    expect(text).toContain('scope: physical');
    await writeFile(file, `${text.trimEnd()}\nnote: changed\n`);
    expect((await run(SHOP, shop)).text).toMatch(
      /changed entities \(1\)<\/summary>\n\n```mermaid\nerDiagram\n {2}"product_tag"/,
    );
  });

  test('text of the model is not read as Markdown, and a long report is cut', async () => {
    const name = '```\n@someone </details> <!-- x';
    await edit(
      'entities/customer.yaml',
      /^name: .*$/m,
      `name: ${JSON.stringify(name)}`,
    );
    const { text } = await run(SHOP, shop);
    expect(text).toContain('````diff\n');
    // Outside the fences nothing of it is left.
    const outside = text.replace(/^(`{3,})[a-z]+\n[^]*?\n\1$/gm, '');
    expect(outside).not.toContain('@someone');

    await edit(
      'entities/customer.yaml',
      /^attributes:$/m,
      `attributes:\n${Array.from(
        { length: 250 },
        (_, n) =>
          `  - id: more_${n}\n    name: ${'가'.repeat(300)}${n}\n    type:\n      base: integer`,
      ).join('\n')}`,
    );
    const long = (await run(SHOP, shop)).text;
    expect(long.length).toBeLessThan(65_000);
    expect(long).toContain('left out, as the report is too long.');
  });

  test.each([
    [[], USAGE],
    [['a', 'b', 'c'], USAGE],
    [['a', '--what'], USAGE],
    [['a', '--dialect', 'oracle'], `Unknown dialect: oracle. ${USAGE}`],
  ])('%j is a usage error', async (args, line) => {
    expect(await run(...args)).toEqual({ code: 2, text: '', err: [line] });
  });

  test('no such version', async () => {
    expect(await run('nowhere', shop)).toMatchObject({ code: 2, text: '' });
  });
});
