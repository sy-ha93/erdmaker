import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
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
/** Git may stop at it by itself, or not. */
const attempt = (...args: string[]) => {
  try {
    git(...args);
  } catch {
    // It is in the middle of the merge either way.
  }
};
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

  test('own dictionaries of two models, one in the folder of the project', async () => {
    git('checkout', '-q', 'main');
    // `.` lists dictionary/, `shop` its own shop/dictionary/ and the shared one.
    await cp(shop, join(repo, 'store'), { recursive: true });
    const manifest = await read('model.yaml');
    await writeFile(
      join(repo, 'store/model.yaml'),
      manifest.replace(/^id: .*$/m, 'id: store'),
    );
    await mkdir(join(repo, 'dictionary'));
    await writeFile(
      join(repo, 'dictionary/standard.yaml'),
      'words:\n  - id: extra\n    name: 추가\n    abbreviation: EXT\n',
    );
    const both = `${manifest.replace(/^dictionaries:\n(?: +- .*\n)+/m, '').trimEnd()}\ndictionaries:\n  - dictionary\n  - ../dictionary\n`;
    await writeFile(file('model.yaml'), both);
    commit('two');
    git('branch', '-f', 'side');
    const words = (dir: string) => join(repo, dir, 'dictionary/standard.yaml');
    const set = async (dir: string, to: string) =>
      writeFile(
        words(dir),
        (await readFile(words(dir), 'utf8')).replace(
          /abbreviation: .*/,
          `abbreviation: ${to}`,
        ),
      );
    git('checkout', '-q', 'side');
    for (const dir of ['shop', 'store', '.']) await set(dir, 'AAA');
    commit('side');
    git('checkout', '-q', 'main');
    for (const dir of ['shop', 'store', '.']) await set(dir, 'BBB');
    commit('main');
    stops('merge', 'side');
    const asked = await run('merge', repo);
    const keys = asked.out.flatMap(
      (line) => /--take '(.*)=</.exec(line)?.[1] ?? [],
    );
    expect(keys.map((key) => key.split('::')[0]).sort()).toEqual([
      'dictionary/standard.yaml',
      'shop/dictionary/standard.yaml',
      'store/dictionary/standard.yaml',
    ]);
    const one = await run('merge', repo, '--take', `${keys[0]!}=ours`);
    expect(one.out[0]).toMatch(/^2 conflict/);
    const done = await run(
      'merge',
      repo,
      ...keys.flatMap((key) => [
        '--take',
        `${key}=${key.startsWith('shop') ? 'theirs' : 'ours'}`,
      ]),
    );
    expect(done.code).toBe(0);
    expect(await readFile(words('shop'), 'utf8')).toContain('AAA');
    expect(await readFile(words('store'), 'utf8')).toContain('BBB');
    expect(await readFile(words('.'), 'utf8')).toContain('BBB');
  });

  test('--theirs brings a shared domain back for every model', async () => {
    await twoModels();
    const words = join(repo, 'dictionary/standard.yaml');
    const text = await readFile(words, 'utf8');
    const extra = `${text.trimEnd()}\n`.replace(
      /^domains:\n/m,
      'domains:\n  - id: extra\n    name: 추가\n    type:\n      base: string\n      length: 5\n',
    );
    await writeFile(words, extra);
    commit('extra');
    git('branch', '-f', 'main', 'side');
    await writeFile(
      words,
      extra.replace(/abbreviation: .*/, 'abbreviation: AAA'),
    );
    await edit(
      'entities/customer.yaml',
      /type:\n +base: string\n +length: \d+/,
      'domain: extra',
    );
    commit('side');
    git('checkout', '-q', 'main');
    await writeFile(
      words,
      text.replace(/abbreviation: .*/, 'abbreviation: BBB'),
    );
    commit('main');
    stops('merge', 'side');
    expect(await run('merge', repo, '--theirs')).toMatchObject({
      code: 0,
      err: [],
    });
    expect(await readFile(words, 'utf8')).toContain('id: extra');
  });

  test('a folder both have moved is merged', async () => {
    git('checkout', '-q', 'main');
    for (const [branch, n] of [
      ['side', 100],
      ['main', 200],
    ] as const) {
      git('checkout', '-q', branch);
      await length(n);
      git('add', '-A');
      git('mv', 'shop', 'store');
      commit(branch);
    }
    stops('merge', 'side');
    expect((await run('merge', repo, '--theirs')).code).toBe(0);
    expect(
      await readFile(join(repo, 'store/entities/customer.yaml'), 'utf8'),
    ).toContain('length: 100');
  });

  test('a revert of a merge: its parent is asked for, and must be one', async () => {
    await edit('entities/tag.yaml', /^name: .*$/m, 'name: 꼬리표');
    commit('side');
    git('checkout', '-q', 'main');
    await edit('entities/product.yaml', /^name: .*$/m, 'name: 물건');
    commit('main');
    git('merge', '-q', '--no-edit', 'side');
    await edit('entities/product.yaml', '물건', '상품들');
    commit('later');
    // Against the second parent: what `main` did goes.
    stops('revert', '--no-edit', '-m', '2', 'HEAD~1');
    expect((await merge('--base', 'HEAD')).err[0]).toContain(
      'Not a parent of the commit of the revert',
    );
    const done = await merge('--theirs', '--base', 'side');
    expect(done.code).toBe(0);
    expect(await read('entities/product.yaml')).not.toMatch(/물건|상품들/);
    expect(await read('entities/tag.yaml')).toContain('꼬리표');
  });

  test('random changes in two models and three dictionaries: every value is the one asked for', async () => {
    git('checkout', '-q', 'main');
    await cp(shop, join(repo, 'store'), { recursive: true });
    const manifest = await read('model.yaml');
    const lists = `${manifest.replace(/^dictionaries:\n(?: +- .*\n)+/m, '').trimEnd()}\ndictionaries:\n  - dictionary\n  - ../dictionary\n`;
    await writeFile(file('model.yaml'), lists);
    await writeFile(
      join(repo, 'store/model.yaml'),
      lists.replace(/^id: .*$/m, 'id: store'),
    );
    await mkdir(join(repo, 'dictionary'));
    await writeFile(
      join(repo, 'dictionary/standard.yaml'),
      'words:\n  - id: extra\n    name: 추가\n    abbreviation: EXT\n  - id: more\n    name: 더\n    abbreviation: MORE\n',
    );
    commit('two');
    git('tag', 'start');
    const slots = [
      ...['shop', 'store'].flatMap((dir) => [
        {
          path: `${dir}/entities/customer.yaml`,
          what: /length: \d+/g,
          n: 0,
          to: (v: number) => `length: ${v}`,
        },
        {
          path: `${dir}/entities/tag.yaml`,
          what: /^name: .*$/gm,
          n: 0,
          to: (v: number) => `name: N${v}`,
        },
      ]),
      ...['shop/', 'store/', ''].flatMap((dir) =>
        [0, 1].map((n) => ({
          path: `${dir}dictionary/standard.yaml`,
          what: /abbreviation: .*/g,
          n,
          to: (v: number) => `abbreviation: A${v}`,
        })),
      ),
    ];
    const text = (path: string) => readFile(join(repo, path), 'utf8');
    const get = async ({ path, what, n }: (typeof slots)[number]) =>
      [...(await text(path)).matchAll(what)][n]![0];
    let seed = 7;
    const random = (below: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % below;
    };
    for (let round = 0; round < 6; round += 1) {
      git('checkout', '-q', '-f', '-B', 'main', 'start');
      git('clean', '-qfd');
      const before = await Promise.all(slots.map(get));
      const sides: Record<string, string[]> = {};
      for (const [side, base] of [
        ['side', 100],
        ['main', 200],
      ] as const) {
        git('checkout', '-q', '-B', side, 'start');
        for (const [at, slot] of slots.entries()) {
          // The first differs always, so that Git stops.
          if (at > 0 && random(3) === 0) continue;
          let seen = -1;
          const changed = (await text(slot.path)).replace(slot.what, (old) =>
            (seen += 1) === slot.n ? slot.to(base + at) : old,
          );
          await writeFile(join(repo, slot.path), changed);
        }
        sides[side] = await Promise.all(slots.map(get));
        commit(side);
      }
      stops('merge', 'side');
      const asked = await run('merge', repo);
      const takes: string[] = [];
      const chosen = new Map<string, string>();
      for (const line of asked.out) {
        const key = /--take '(.*)=</.exec(line)?.[1];
        if (key === undefined) continue;
        const take = random(2) === 0 ? 'ours' : 'theirs';
        takes.push('--take', `${key}=${take}`);
        chosen.set(key, take);
      }
      const differ = slots.filter(
        (_, at) =>
          sides.main![at] !== before[at] && sides.side![at] !== before[at],
      );
      expect(chosen.size).toBe(differ.length);
      expect(await run('merge', repo, ...takes)).toMatchObject({
        code: 0,
        err: [],
      });
      for (const [at, slot] of slots.entries()) {
        const [was, main, side] = [
          before[at]!,
          sides.main![at]!,
          sides.side![at]!,
        ];
        let expected = main === was ? side : main;
        if (main !== was && side !== was) {
          const dir = slot.path.split('/')[0]!;
          const word = [...(await text(slot.path)).matchAll(/- id: (.*)/g)][
            slot.n
          ]?.[1];
          const key = slot.path.includes('dictionary/')
            ? `${slot.path}::word:${word!}/abbreviation`
            : slot.path.endsWith('tag.yaml')
              ? `${dir}::entity:tag/name`
              : `${dir}::${TYPE}`;
          expect([...chosen.keys()]).toContain(key);
          expected = chosen.get(key) === 'ours' ? main : side;
        }
        expect({
          round,
          slot: slot.path,
          n: slot.n,
          value: await get(slot),
        }).toEqual({
          round,
          slot: slot.path,
          n: slot.n,
          value: expected,
        });
      }
    }
  }, 60_000);

  test.each(['side', 'main'])(
    'a folder both moved, its dictionary used by another model: what %s removed stays removed',
    async (who) => {
      git('checkout', '-q', 'main');
      const text = (await read('dictionary/standard.yaml')).replace(
        /^domains:\n/m,
        'domains:\n  - id: extra\n    name: 추가\n    type:\n      base: string\n      length: 5\n',
      );
      await writeFile(file('dictionary/standard.yaml'), text);
      await cp(shop, join(repo, 'store'), { recursive: true });
      await rm(join(repo, 'store/dictionary'), { recursive: true });
      const manifest = await read('model.yaml');
      const listing = (folder: string) =>
        writeFile(
          join(repo, 'store/model.yaml'),
          `${manifest
            .replace(/^id: .*$/m, 'id: store')
            .replace(/^dictionaries:\n(?: +- .*\n)+/m, '')
            .trimEnd()}\ndictionaries:\n  - ../${folder}/dictionary\n`,
        );
      await listing('shop');
      commit('two');
      git('branch', '-f', 'side');
      const words = join(repo, 'moved/dictionary/standard.yaml');
      for (const [branch, n] of [
        ['side', 100],
        ['main', 200],
      ] as const) {
        git('checkout', '-q', branch);
        await length(n);
        git('mv', 'shop', 'moved');
        await listing('moved');
        const now = await readFile(words, 'utf8');
        await writeFile(
          words,
          branch === who
            ? now.replace(/ {2}- id: extra\n(?: {4}.*\n)+/, '')
            : now.replace(/abbreviation: .*/, 'abbreviation: AAA'),
        );
        commit(branch);
      }
      stops('merge', 'side');
      const asked = await run('merge', repo);
      expect(asked.out[0]).toMatch(/^1 conflict/);
      expect((await run('merge', repo, '--ours')).code).toBe(0);
      const merged = await readFile(words, 'utf8');
      expect(merged).not.toContain('extra');
      expect(merged).toContain('abbreviation: AAA');
    },
  );

  /** `list` as the dictionaries of the model, its own dictionary in `std/` when that is there. */
  const listing = async (folder: string, ...list: string[]) =>
    writeFile(
      join(repo, folder, 'model.yaml'),
      `${(await readFile(join(repo, folder, 'model.yaml'), 'utf8')).trimEnd()}\ndictionaries:\n${list
        .map((one) => `  - ${one}\n`)
        .join('')}`,
    );
  const word = (id: string, name = id) =>
    `  - id: ${id}\n    name: ${name}\n    abbreviation: ${id.toUpperCase()}\n`;

  test.each(['true', 'false'])(
    'a dictionary folder renamed and a file or a word there (directory renames: %s)',
    async (guess) => {
      git('config', 'merge.directoryRenames', guess);
      git('checkout', '-q', 'main');
      await writeFile(
        file('dictionary/extra.yaml'),
        `words:\n${word('extra')}${word('more')}`,
      );
      commit('extra');
      git('checkout', '-qB', 'side');
      git('mv', 'shop/dictionary/extra.yaml', 'shop/dictionary/words2.yaml');
      await edit(
        'dictionary/standard.yaml',
        /^terms:/m,
        `${word('fresh')}terms:`,
      );
      commit('side');
      git('checkout', '-q', 'main');
      git('mv', 'shop/dictionary', 'shop/std');
      await listing('shop', 'std');
      commit('main');
      for (const [on, other] of [
        ['main', 'side'],
        ['side', 'main'],
      ] as const) {
        git('checkout', '-qf', on);
        attempt('merge', '--no-commit', '--no-ff', other);
        expect(await merge()).toMatchObject({ code: 0, err: [] });
        const [ok] = (await run('validate', shop)).out;
        expect(ok).toContain('8 words');
        expect(await read('std/standard.yaml')).toContain('id: fresh');
        const left = existsSync(file('dictionary'))
          ? readdirSync(file('dictionary'))
          : [];
        expect(left).toEqual([]);
        git('reset', '-q', '--hard');
        git('clean', '-qfd');
      }
    },
  );

  test.each(['last', 'order', 'edited', 'apart'])(
    'a word moved between a shared dictionary and one of a model: %s',
    async (how) => {
      git('checkout', '-q', 'main');
      const own = join(repo, 'a/dictionary/standard.yaml');
      const common = join(repo, 'shared/s.yaml');
      for (const name of ['a', 'b']) {
        await cp(shop, join(repo, name), { recursive: true });
        await writeFile(
          join(repo, name, 'model.yaml'),
          (await read('model.yaml')).replace(/^id: .*$/m, `id: ${name}`),
        );
        await listing(name, 'dictionary', '../shared');
      }
      await rm(shop, { recursive: true });
      await mkdir(join(repo, 'shared'));
      const plain = await readFile(own, 'utf8');
      const having = plain.replace(/^terms:/m, `${word('w1')}terms:`);
      const domains =
        'domains:\n  - id: d1\n    name: d1\n    type:\n      base: integer\n';
      const start =
        how === 'last' || how === 'apart'
          ? `words:\n${word('w1')}${domains}`
          : `words:\n${word('old')}`;
      await writeFile(common, start);
      if (how === 'order' || how === 'edited') await writeFile(own, having);
      commit('two');
      git('checkout', '-qB', 'side');
      if (how === 'last' || how === 'apart') {
        await writeFile(common, domains);
        await writeFile(own, having);
      } else {
        await writeFile(
          common,
          `${start}${how === 'order' ? word('zz') : ''}${word('w1')}`,
        );
        await writeFile(own, plain);
      }
      commit('side');
      git('checkout', '-q', 'main');
      if (how === 'last') {
        await writeFile(common, start.replace('name: d1', 'name: OURS'));
      } else if (how === 'apart') {
        await writeFile(common, domains);
        await writeFile(join(repo, 'b/dictionary/standard.yaml'), having);
      } else if (how === 'order') {
        await writeFile(common, `${start}${word('yy')}`);
      } else
        await writeFile(
          own,
          plain.replace(/^terms:/m, `${word('w1', 'OURS')}terms:`),
        );
      commit('main');
      attempt('merge', '--no-commit', '--no-ff', 'side');
      if (how === 'apart') {
        // Moved into `a` by one and into `b` by the other.
        const { code, err } = await run('merge', repo);
        expect(code).toBe(2);
        expect(err[0]).toContain('moved word w1 to dictionaries of different');
        return;
      }
      expect(await run('merge', repo)).toMatchObject({ code: 0, err: [] });
      const [mine, both] = [
        await readFile(own, 'utf8'),
        await readFile(common, 'utf8'),
      ];
      expect(mine.includes('id: w1')).toBe(how === 'last');
      expect(both.includes('id: w1')).toBe(how !== 'last');
      if (how === 'order') {
        expect(both).toContain('id: yy');
        expect(both).toContain('id: zz');
      } else expect(both).toContain('name: OURS');
    },
  );

  test('words moved into a folder the other renamed go along, and what it says', async () => {
    git('checkout', '-q', 'main');
    await mkdir(file('old'));
    await writeFile(file('old/o.yaml'), `words:\n${word('o1')}${word('o2')}`);
    const manifest = await read('model.yaml');
    await listing('shop', 'dictionary', 'old');
    commit('old');
    git('checkout', '-qB', 'side');
    git('mv', 'shop/dictionary', 'shop/std');
    await writeFile(file('model.yaml'), manifest);
    await listing('shop', 'std', 'old');
    commit('side');
    git('checkout', '-q', 'main');
    git('rm', '-q', 'shop/old/o.yaml');
    await writeFile(file('model.yaml'), manifest);
    await listing('shop', 'dictionary');
    await edit(
      'dictionary/standard.yaml',
      /^terms:/m,
      `${word('o1')}${word('o2')}terms:`,
    );
    await writeFile(
      file('dictionary/standard.yaml'),
      `${await read('dictionary/standard.yaml')}ext:\n  owner: me\n`,
    );
    commit('main');
    for (const [on, other] of [
      ['main', 'side'],
      ['side', 'main'],
    ] as const) {
      git('checkout', '-qf', on);
      attempt('merge', '--no-commit', '--no-ff', other);
      const asked = await merge();
      expect(asked).toMatchObject({ code: 0, err: [] });
      expect((await run('validate', shop)).out[0]).toContain('7 words');
      expect(await read('std/standard.yaml')).toContain('owner: me');
      git('reset', '-q', '--hard');
      git('clean', '-qfd');
    }
  });

  test('two models with a dictionary each: one word gone in both, an answer in a renamed folder', async () => {
    git('checkout', '-q', 'main');
    await writeFile(file('dictionary/x.yaml'), `words:\n${word('x1')}`);
    for (const name of ['m', 'n']) {
      await cp(shop, join(repo, name), { recursive: true });
      await edit(`../${name}/model.yaml`, /^id: .*$/m, `id: ${name}`);
    }
    await rm(shop, { recursive: true });
    commit('two');
    git('checkout', '-qB', 'side');
    await rm(join(repo, 'n/dictionary/x.yaml'));
    commit('n');
    git('checkout', '-q', 'main');
    await rm(join(repo, 'm/dictionary/x.yaml'));
    commit('m');
    git('merge', '--no-commit', '--no-ff', 'side');
    expect(await run('merge', repo)).toMatchObject({ code: 0, err: [] });
    git('reset', '-q', '--hard');

    git('checkout', '-qB', 'side', 'main~1');
    await edit('../m/dictionary/x.yaml', 'name: x1', 'name: 바꿈');
    commit('edited');
    git('checkout', '-qB', 'main', 'main~1');
    git('rm', '-q', 'm/dictionary/x.yaml');
    git('mv', 'm/dictionary', 'm/std');
    await listing('m', 'std');
    commit('renamed');
    attempt('merge', '--no-commit', '--no-ff', 'side');
    const key = 'm/std/x.yaml::word:x1';
    expect((await run('merge', repo)).out.join('\n')).toContain(key);
    expect(await run('merge', repo, '--take', `${key}=theirs`)).toMatchObject({
      code: 0,
      err: [],
    });
    expect(await readFile(join(repo, 'm/std/x.yaml'), 'utf8')).toContain(
      '바꿈',
    );
  });

  test('files Git moved with a renamed folder that are no dictionary merged here are left', async () => {
    git('checkout', '-q', 'main');
    git('config', 'merge.directoryRenames', 'true');
    await mkdir(file('words'));
    await writeFile(file('words/one.yaml'), `words:\n${word('one')}`);
    commit('words');
    git('checkout', '-qB', 'side');
    await writeFile(file('dictionary/seed.json'), '{}\n');
    await writeFile(file('dictionary/n.yml'), 'a: 1\n');
    await writeFile(file('words/new.yaml'), `words:\n${word('new')}`);
    commit('side');
    git('checkout', '-q', 'main');
    git('mv', 'shop/dictionary', 'shop/std');
    git('mv', 'shop/words', 'shop/glossary');
    await listing('shop', 'std', 'glossary');
    commit('main');
    attempt('merge', '--no-commit', '--no-ff', 'side');
    const placed = ['std/seed.json', 'std/n.yml', 'glossary/new.yaml'];
    for (const path of placed) expect(existsSync(file(path))).toBe(true);
    expect((await merge()).code).toBe(0);
    for (const path of placed) expect(existsSync(file(path))).toBe(true);
  });

  test('a file Git moved in from outside the folder is left', async () => {
    git('checkout', '-q', 'main');
    git('config', 'merge.directoryRenames', 'true');
    await mkdir(join(repo, 'gloss'));
    for (const name of ['x', 'y']) {
      await writeFile(
        join(repo, `gloss/${name}.yaml`),
        `words:\n${word(name.repeat(2))}`,
      );
    }
    commit('gloss');
    git('checkout', '-qB', 'side');
    // The name of a dictionary of the model.
    await writeFile(
      join(repo, 'gloss/standard.yaml'),
      `words:\n${word('new1')}`,
    );
    commit('side');
    git('checkout', '-q', 'main');
    git('mv', 'gloss', 'shop/gloss');
    await listing('shop', 'dictionary', 'gloss');
    commit('main');
    attempt('merge', '--no-commit', '--no-ff', 'side');
    expect(await read('gloss/standard.yaml')).toContain('new1');
    expect((await merge()).code).toBe(0);
    expect(await read('gloss/standard.yaml')).toContain('new1');
  });

  test('a dictionary Git moved of a model only one version has is left', async () => {
    git('checkout', '-q', 'main');
    await cp(shop, join(repo, 'old/one'), { recursive: true });
    await edit('../old/one/model.yaml', /^id: .*$/m, 'id: one');
    commit('one');
    git('checkout', '-qB', 'side');
    await cp(shop, join(repo, 'old/two'), { recursive: true });
    await edit('../old/two/model.yaml', /^id: .*$/m, 'id: two');
    commit('two');
    git('checkout', '-q', 'main');
    git('rm', '-qr', 'old/one');
    await length(100);
    commit('main');
    git('config', 'merge.directoryRenames', 'true');
    git('merge', '--no-commit', '--no-ff', 'side');
    expect((await run('merge', repo)).code).toBe(0);
    expect(existsSync(join(repo, 'old/two/dictionary/standard.yaml'))).toBe(
      true,
    );
  });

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
    expect((await merge('--ours', '--base', 'main')).err[0]).toBe(
      'Not a version both have: main',
    );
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
