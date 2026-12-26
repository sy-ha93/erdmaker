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
  'Usage: erdmaker merge [<dir>] [--take <what>=<ours|theirs>]... [--ours|--theirs] [--base <version>] [--overwrite]';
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

  test('a file settled in part, or changed after Git merged it, is not lost', async () => {
    const block = '\nnote: |\n  one\n';
    await edit('entities/customer.yaml', /\ndefinition: .*\n/, block);
    await length(100);
    commit('side');
    git('checkout', '-q', 'main');
    await edit(
      'entities/customer.yaml',
      /\ndefinition: .*\n/,
      block.replace('one', 'two'),
    );
    await length(200);
    await edit('entities/tag.yaml', /^name: .*$/m, 'name: 꼬리표');
    commit('main');
    stops('merge', 'side');
    const text = await read('entities/customer.yaml');
    expect(text.match(/<{7} /g)).toHaveLength(2);
    const half = text.replace(/<{7} [^]*?>{7} .*\n/, '  mine\n');
    await writeFile(file('entities/customer.yaml'), half);
    expect((await merge('--ours')).err[0]).toBe(
      'entities/customer.yaml: changed by hand',
    );
    await writeFile(file('entities/customer.yaml'), text);
    // Cleanly merged by Git, then changed and added.
    await edit('entities/tag.yaml', '꼬리표', '이름표');
    git('add', 'shop/entities/tag.yaml');
    expect((await merge('--ours')).err[0]).toBe(
      'entities/tag.yaml: changed by hand',
    );
    expect(await read('entities/tag.yaml')).toContain('이름표');
  });

  test('a comment only one side wrote stays', async () => {
    await writeFile(
      file('entities/tag.yaml'),
      `# why\n${await read('entities/tag.yaml')}`,
    );
    commit('side comment');
    await conflict();
    expect((await merge('--ours')).code).toBe(0);
    expect(await read('entities/tag.yaml')).toMatch(/^# why/);
  });

  /** `shop` and `store`, each with the same dictionary outside it. */
  async function twoModels() {
    git('checkout', '-q', 'main');
    await cp(file('dictionary'), join(repo, 'dictionary'), { recursive: true });
    await rm(file('dictionary'), { recursive: true });
    const own = (await read('model.yaml')).replace(
      /^dictionaries:\n(?: +- .*\n)+/m,
      '',
    );
    const shared = `${own.trimEnd()}\ndictionaries:\n  - ../dictionary\n`;
    await writeFile(file('model.yaml'), shared);
    await cp(shop, join(repo, 'store'), { recursive: true });
    await writeFile(
      join(repo, 'store/model.yaml'),
      shared.replace(/^id: .*$/m, 'id: store'),
    );
    commit('two');
    git('branch', '-f', 'side');
    git('checkout', '-q', 'side');
  }
  const store = (n: number) =>
    readFile(join(repo, 'store/entities/customer.yaml'), 'utf8').then((text) =>
      writeFile(
        join(repo, 'store/entities/customer.yaml'),
        text.replace(/length: \d+/, `length: ${n}`),
      ),
    );

  test('the same conflict in two models is two', async () => {
    await twoModels();
    await length(1);
    await store(2);
    commit('side');
    git('checkout', '-q', 'main');
    await length(3);
    await store(4);
    commit('main');
    stops('merge', 'side');
    const asked = await run('merge', repo);
    expect(asked.out[0]).toMatch(/^2 conflict/);
    expect(asked.out.join('\n')).toContain(`--take 'store::${TYPE}=`);
    expect((await run('merge', repo, '--take', `${TYPE}=ours`)).code).toBe(2);
    const one = await run('merge', repo, '--take', `shop::${TYPE}=ours`);
    expect(one.out[0]).toMatch(/^1 conflict/);
    const all = await run(
      'merge',
      repo,
      '--take',
      `shop::${TYPE}=ours`,
      '--take',
      `store::${TYPE}=theirs`,
    );
    expect(all.code).toBe(0);
    expect(await read('entities/customer.yaml')).toContain('length: 3');
    expect(
      await readFile(join(repo, 'store/entities/customer.yaml'), 'utf8'),
    ).toContain('length: 2');
  });

  test.each(['ours', 'theirs'])(
    'a shared dictionary %s stops listing is not touched',
    async (who) => {
      await twoModels();
      const words = join(repo, 'dictionary/standard.yaml');
      const unlist = async () => {
        await writeFile(
          file('model.yaml'),
          (await read('model.yaml')).replace('../dictionary', 'own'),
        );
        // Nothing may use what is not listed.
        for (const name of ['customer', 'product'])
          await edit(`entities/${name}.yaml`, /^name: .*$/m, `name: ${name}`);
      };
      const word = async () =>
        writeFile(
          words,
          (await readFile(words, 'utf8')).replace(
            /abbreviation: .*/,
            'abbreviation: AAA',
          ),
        );
      await length(1);
      await (who === 'theirs' ? unlist() : word());
      commit('side');
      git('checkout', '-q', 'main');
      await length(3);
      await (who === 'ours' ? unlist() : word());
      commit('main');
      const before = await readFile(words, 'utf8');
      stops('merge', 'side');
      const { out } = await run('merge', repo, '--ours');
      expect(out[0]).toMatch(/^Merged/);
      const text = await readFile(words, 'utf8');
      expect(text).toContain('abbreviation: AAA');
      expect(text.length).toBeGreaterThan(before.length - 10);
    },
  );

  test('two models of one id, and a folder that moved, are refused', async () => {
    await length(100);
    git('mv', 'shop', 'moved');
    commit('side');
    git('checkout', '-q', 'main');
    await length(200);
    commit('main');
    stops('merge', 'side');
    expect((await run('merge', repo, '--ours')).err.at(-1)).toContain(
      'A folder that moved is not merged',
    );
    git('reset', '-q', '--hard');
    await cp(shop, join(repo, 'copy'), { recursive: true });
    commit('copy');
    stops('merge', 'side');
    expect((await run('merge', repo, '--ours')).err.at(-1)).toContain(
      'ours has two models with the id shop',
    );
  });

  test('a commit picked while a rebase waits is the one merged', async () => {
    await length(100);
    commit('picked');
    git('branch', 'picked');
    git('reset', '-q', '--hard', 'main');
    await length(300);
    commit('mine');
    git('checkout', '-q', 'main');
    await edit('entities/tag.yaml', /^name: .*$/m, 'name: 꼬리표');
    commit('main');
    git('checkout', '-q', 'side');
    execFileSync(
      'git',
      ['-c', 'sequence.editor=sed -i s/^pick/edit/', 'rebase', '-qi', 'main'],
      {
        cwd: repo,
        stdio: 'ignore',
        env: {
          ...process.env,
          GIT_COMMITTER_NAME: 't',
          GIT_COMMITTER_EMAIL: 't@example.invalid',
        },
      },
    );
    stops('cherry-pick', 'picked');
    expect((await merge()).out[0]).toContain('the commit of the cherry-pick');
    expect((await merge('--theirs')).code).toBe(0);
    expect(await read('entities/customer.yaml')).toContain('length: 100');
  });

  test('a merge picked by its second parent', async () => {
    await length(100);
    commit('side');
    git('checkout', '-q', 'main');
    await edit('entities/tag.yaml', /^name: .*$/m, 'name: 꼬리표');
    commit('tag');
    git('merge', '-q', '--no-edit', 'side');
    git('branch', 'both');
    git('checkout', '-qb', 'other', 'side');
    await edit('entities/tag.yaml', /^name: .*$/m, 'name: 다른것');
    commit('other');
    stops('cherry-pick', '-m', '2', 'both');
    expect((await merge()).out.join('\n')).toContain('theirs: "꼬리표"');
    expect((await merge('--theirs')).code).toBe(0);
    expect(await read('entities/tag.yaml')).toContain('꼬리표');
  });

  test('several common versions: asked for one', async () => {
    await length(100);
    commit('a');
    git('branch', 'a');
    git('checkout', '-q', 'main');
    await edit('entities/tag.yaml', /^name: .*$/m, 'name: 꼬리표');
    commit('b');
    git('branch', 'b');
    git('merge', '-q', '--no-edit', 'a');
    await length(200);
    commit('m');
    git('checkout', '-q', 'side');
    git('merge', '-q', '--no-edit', 'b');
    await length(300);
    commit('s');
    stops('merge', 'main');
    const refused = await merge('--ours');
    expect(refused.code).toBe(2);
    expect(refused.err[0]).toContain('--base');
    expect((await merge('--ours', '--base', 'a')).code).toBe(0);
    expect(await read('entities/customer.yaml')).toContain('length: 300');
  });

  test.each([
    [['a', 'b']],
    [['--take']],
    [['--take', 'x']],
    [['--take', 'x=both']],
    [['--ours', '--theirs']],
    [['--base']],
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
