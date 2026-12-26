import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { main } from './main.js';

/** `docs/specs/model-merge.md`. */

const SHOP = fileURLToPath(
  new URL('../../../format/v0/examples/shop', import.meta.url),
);
const USAGE =
  'Usage: erdmaker merge [<dir>] [--take <what>=<ours|theirs>]... [--ours|--theirs] [--overwrite]';
const TYPE = 'entity:customer/attribute:email/type';

let repo = '';
let shop = '';
function git(...args: string[]): string {
  return execFileSync('git', args, {
    cwd: repo,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    env: {
      ...process.env,
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_SYSTEM: '/dev/null',
      GIT_AUTHOR_NAME: 't',
      GIT_AUTHOR_EMAIL: 't@example.invalid',
      GIT_COMMITTER_NAME: 't',
      GIT_COMMITTER_EMAIL: 't@example.invalid',
      GIT_EDITOR: 'true',
    },
  });
}
/** A Git command that stops in a conflict. */
const stops = (...args: string[]) => expect(() => git(...args)).toThrow();
const commit = (message: string) => {
  git('add', '-A');
  git('commit', '-qm', message);
};
const file = (path: string) => join(shop, path);
const read = (path: string) => readFile(file(path), 'utf8');
async function edit(path: string, from: string | RegExp, to: string) {
  const text = await read(path);
  expect(text).toMatch(from);
  await writeFile(file(path), text.replace(from, to));
}
const length = (n: number) =>
  edit('entities/customer.yaml', /length: \d+/, `length: ${n}`);

beforeEach(async () => {
  repo = await mkdtemp(join(tmpdir(), 'erdmaker-merge-'));
  shop = join(repo, 'shop');
  await cp(SHOP, shop, { recursive: true });
  git('init', '-q', '-b', 'main');
  commit('base');
  git('checkout', '-qb', 'side');
});
afterEach(() => rm(repo, { recursive: true, force: true }));

async function run(...args: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(args, {
    out: (line) => out.push(line),
    err: (line) => err.push(line),
  });
  return { code, out, err };
}
const merge = (...args: string[]) => run('merge', shop, ...args);

/** `side` and `main` give the email other lengths; `main` renames the customer too. */
async function conflict() {
  await length(100);
  await edit('entities/product.yaml', /^name: .*$/m, 'name: 물건');
  commit('side');
  git('checkout', '-q', 'main');
  await length(200);
  await edit('entities/customer.yaml', /^name: .*$/m, 'name: 손님');
  commit('main');
  stops('merge', 'side');
}

describe('erdmaker merge', () => {
  test('asks what both changed, then writes the whole model', async () => {
    await conflict();
    const before = await read('entities/customer.yaml');
    expect(before).toContain('<<<<<<<');
    const asked = await merge();
    expect(asked.code).toBe(1);
    expect(asked.err).toEqual([]);
    expect(asked.out).toEqual([
      '1 conflict(s) to decide; nothing written (ours: HEAD, theirs: the branch merged in)',
      '  entity customer "손님", attribute email "이메일", type',
      '    base: {"base":"string","length":320}',
      '    ours: {"base":"string","length":200}',
      '    theirs: {"base":"string","length":100}',
      `    --take '${TYPE}=<ours|theirs>'`,
      'Give --take for each, or --ours or --theirs for all of them.',
    ]);
    expect(await read('entities/customer.yaml')).toBe(before);

    const done = await merge('--take', `${TYPE}=theirs`);
    expect(done).toMatchObject({ code: 0, err: [] });
    expect(done.out[0]).toBe('Merged: 1 file(s) written, 0 removed');
    const text = await read('entities/customer.yaml');
    expect(text).toContain('name: 손님');
    expect(text).toContain('length: 100');
    expect(await read('entities/product.yaml')).toContain('name: 물건');
    expect((await run('validate', shop)).code).toBe(0);
    // Git is as it was: the file is still to be added.
    expect(git('ls-files', '-u')).not.toBe('');
    // Asked again it is done; another answer would lose what is there.
    expect((await merge('--theirs')).out[0]).toBe(
      'Merged: 0 file(s) written, 0 removed',
    );
    expect((await merge('--ours')).code).toBe(2);
    commit('merged');
    expect((await merge()).err).toEqual([
      `Git is not in the middle of a merge: ${shop}`,
    ]);
  });

  test('a rebase and a cherry-pick', async () => {
    await length(100);
    commit('side');
    git('checkout', '-q', 'main');
    await length(200);
    commit('main');
    stops('cherry-pick', 'side');
    expect((await merge()).out[0]).toContain('the commit of the cherry-pick');
    expect((await merge('--theirs')).code).toBe(0);
    expect(await read('entities/customer.yaml')).toContain('length: 100');
    git('checkout', '-qf', 'side');
    stops('rebase', 'main');
    expect((await merge()).out[0]).toContain('the branch rebased onto');
    expect((await merge('--ours')).code).toBe(0);
    expect(await read('entities/customer.yaml')).toContain('length: 200');
  });

  test('a merged model with errors is written and told', async () => {
    await conflict();
    git('merge', '--abort');
    await rm(file('entities/tag.yaml'));
    commit('gone');
    stops('merge', 'side');
    const { code, err, out } = await merge('--ours');
    // Broken in ours already: told, and written.
    expect(code).toBe(1);
    expect(out[0]).toMatch(/^Merged: /);
    expect(err.at(-1)).toMatch(/error\(s\): the merged model is not right/);
  });

  test('what someone settled or wrote by hand is not lost', async () => {
    await conflict();
    const mine = (await read('entities/customer.yaml')).replace(
      /<{7}[^]*?>{7}.*\n/,
      '      length: 150\n',
    );
    await writeFile(file('entities/customer.yaml'), mine);
    const refused = await merge('--ours');
    expect(refused.code).toBe(2);
    expect(refused.err[0]).toBe('entities/customer.yaml: changed by hand');
    git('add', '-A');
    expect((await merge('--ours')).code).toBe(2);
    expect(await read('entities/customer.yaml')).toBe(mine);
    expect((await merge('--ours', '--overwrite')).code).toBe(0);
    expect(await read('entities/customer.yaml')).toContain('length: 200');
  });

  test('a file changed and not committed before the merge is not lost', async () => {
    await length(100);
    commit('side');
    git('checkout', '-q', 'main');
    await length(200);
    commit('main');
    await edit('entities/tag.yaml', /^name: .*$/m, 'name: 꼬리표');
    stops('merge', 'side');
    const refused = await merge('--ours');
    expect(refused.err[0]).toBe('entities/tag.yaml: changed by hand');
    expect(await read('entities/tag.yaml')).toContain('꼬리표');
  });

  test('two models with a shared dictionary, and one only one side has', async () => {
    git('checkout', '-q', 'main');
    await mkdir(join(repo, 'dictionary'));
    await cp(file('dictionary'), join(repo, 'dictionary'), { recursive: true });
    await rm(file('dictionary'), { recursive: true });
    const manifest = await read('model.yaml');
    const shared = manifest.includes('dictionaries:')
      ? manifest.replace(
          /dictionaries:\n(?: {2}- .*\n)+/,
          'dictionaries:\n  - ../dictionary\n',
        )
      : `${manifest.trimEnd()}\ndictionaries:\n  - ../dictionary\n`;
    await writeFile(file('model.yaml'), shared);
    await cp(shop, join(repo, 'other'), { recursive: true });
    await writeFile(
      join(repo, 'other/model.yaml'),
      shared.replace(/^id: .*$/m, 'id: other'),
    );
    commit('two');
    git('branch', '-f', 'side');
    const words = join(repo, 'dictionary/standard.yaml');
    const text = await readFile(words, 'utf8');
    const name = /abbreviation: .*/;
    git('checkout', '-q', 'side');
    await writeFile(words, text.replace(name, 'abbreviation: AAA'));
    commit('side');
    git('checkout', '-q', 'main');
    await writeFile(words, text.replace(name, 'abbreviation: BBB'));
    commit('main');
    stops('merge', 'side');
    const asked = await run('merge', repo);
    expect(asked.out[0]).toMatch(/^1 conflict\(s\)/);
    expect((await run('merge', repo, '--theirs')).code).toBe(0);
    expect(await readFile(words, 'utf8')).toContain('abbreviation: AAA');
    expect((await run('validate', repo)).code).toBe(0);
  });

  test.each([
    [['a', 'b']],
    [['--take']],
    [['--take', 'x']],
    [['--take', 'x=both']],
    [['--ours', '--theirs']],
    [['--what']],
  ])('%j is a usage error', async (args) => {
    expect(await run('merge', ...args)).toEqual({
      code: 2,
      out: [],
      err: [USAGE],
    });
  });

  test('not in a merge, not in Git, a name nothing has', async () => {
    expect((await merge()).code).toBe(2);
    const plain = await mkdtemp(join(tmpdir(), 'erdmaker-merge-'));
    expect((await run('merge', plain)).err).toEqual([`Not in Git: ${plain}`]);
    await rm(plain, { recursive: true });
    await conflict();
    expect((await merge('--take', 'entity:nobody=ours')).err).toEqual([
      'Nothing is named entity:nobody',
    ]);
  });
});
