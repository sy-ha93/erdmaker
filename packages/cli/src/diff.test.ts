import { execFileSync } from 'node:child_process';
import {
  cp,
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
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { main } from './main.js';

const SHOP = fileURLToPath(
  new URL('../../../format/v0/examples/shop', import.meta.url),
);

let base = '';
let repo = '';
let shop = '';
const git = (...args: string[]) =>
  execFileSync('git', args, {
    cwd: repo,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_SYSTEM: '/dev/null',
    },
  });

async function run(...args: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(['diff', ...args], {
    out: (line) => out.push(line),
    err: (line) => err.push(line),
  });
  return { code, out, err };
}

const edit = async (file: string, from: string, to: string) => {
  const path = join(shop, file);
  const text = await readFile(path, 'utf8');
  expect(text).toContain(from);
  await writeFile(path, text.replace(from, to));
};

/** Every file of the repository, `.git` included, with its bytes' text and time. */
async function snapshot(): Promise<string[]> {
  const lines: string[] = [];
  for (const name of (await readdir(repo, { recursive: true })).sort()) {
    const path = join(repo, name);
    const info = await stat(path);
    if (info.isFile()) {
      lines.push(
        `${name} ${info.mtimeMs} ${(await readFile(path)).toString('base64')}`,
      );
    }
  }
  return lines;
}

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'erdmaker-diff-'));
  repo = join(base, 'repo');
  shop = join(repo, 'models', 'shop');
  await mkdir(repo);
  await cp(SHOP, shop, { recursive: true });
  // The dictionary beside the model, in the same repository.
  await cp(join(shop, 'dictionary'), join(repo, 'dictionary'), {
    recursive: true,
  });
  await rm(join(shop, 'dictionary'), { recursive: true });
  await writeFile(
    join(shop, 'model.yaml'),
    `${await readFile(join(shop, 'model.yaml'), 'utf8')}dictionaries:\n  - ../../dictionary\n`,
  );
  git('init', '-q', '-b', 'main');
  git('add', '.');
  git(
    '-c',
    'user.name=t',
    '-c',
    'user.email=t@example.invalid',
    'commit',
    '-q',
    '-m',
    'first',
  );
  await edit('entities/customer.yaml', 'length: 320', 'length: 100');
  await writeFile(
    join(shop, 'entities/coupon.yaml'),
    'id: coupon\nname: 쿠폰\nattributes:\n  - id: no\n    name: 번호\n',
  );
});

afterAll(() => rm(base, { recursive: true, force: true }));

const CHANGED = [
  'Summary: 1 entity added, 1 entity changed, 1 attribute changed (1 type)',
  '+ entity coupon "쿠폰" (1 attribute)',
  '~ entity customer "고객"',
  '  ~ attribute email "이메일"',
  '      type: string(320) -> string(100)',
];

describe('erdmaker diff (F14)', () => {
  test('a version of Git and the folder; nothing is written, Git included', async () => {
    const before = await snapshot();
    expect(await run('main', shop)).toEqual({ code: 0, out: CHANGED, err: [] });
    // The project folder: the model is found in it on both sides.
    expect((await run('HEAD', repo)).out).toEqual(CHANGED);
    expect(await snapshot()).toEqual(before);
  });

  test('two folders, and two versions', async () => {
    const old = join(base, 'old');
    await cp(SHOP, old, { recursive: true });
    expect((await run(old, SHOP)).out).toEqual(['Summary: no differences']);
    const cwd = process.cwd();
    process.chdir(shop);
    try {
      expect((await run('main')).out).toEqual(CHANGED);
      expect((await run('main', 'HEAD')).out).toEqual([
        'Summary: no differences',
      ]);
    } finally {
      process.chdir(cwd);
    }
  });

  test('a key: another attribute in it is no change of the order', async () => {
    const other = join(base, 'keys');
    await cp(SHOP, other, { recursive: true });
    const path = join(other, 'entities/customer.yaml');
    const text = await readFile(path, 'utf8');
    await writeFile(
      path,
      text.replace(
        'attributes:\n      - email',
        'attributes:\n      - cust_nm',
      ),
    );
    const { out } = await run(SHOP, other);
    expect(out).toContain('      attributes: ["email"] -> ["cust_nm"]');
  });

  test('a file that cannot be read: its line and 1', async () => {
    const broken = join(base, 'broken');
    await cp(SHOP, broken, { recursive: true });
    await writeFile(join(broken, 'entities/tag.yaml'), 'id: [');
    const result = await run(SHOP, broken);
    expect(result.code).toBe(1);
    expect(result.out).toEqual([]);
    expect(result.err[0]).toContain(`${broken}: entities/tag.yaml:`);
    expect(result.err.at(-1)).toMatch(/^\d+ error\(s\)$/);
  });

  test('what cannot run: 2, one line, nothing on stdout', async () => {
    const usage = 'Usage: erdmaker diff <a> [<b>]';
    const cases: [string[], string][] = [
      [[], usage],
      [['a', 'b', 'c'], usage],
      [['--output=x', shop], usage],
      [['nope', shop], 'Not a folder or a version Git has: nope'],
      [['main', base], `Not a folder, and ${base} is not in Git: main`],
    ];
    for (const [args, line] of cases) {
      expect(await run(...args)).toEqual({ code: 2, out: [], err: [line] });
    }
    const empty = join(base, 'empty');
    await mkdir(empty);
    expect((await run(empty, empty)).err).toEqual([
      `No model found in ${empty} or ${empty}`,
    ]);
  });
});

test('a partial clone is not filled by a comparison', async () => {
  const from = join(base, 'full');
  const partial = join(base, 'partial');
  execFileSync('cp', ['-r', repo, from]);
  const run2 = (cwd: string, ...args: string[]) =>
    execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' });
  run2(from, 'config', 'uploadpack.allowFilter', 'true');
  run2(from, 'config', 'uploadpack.allowAnySHA1InWant', 'true');
  execFileSync(
    'git',
    [
      'clone',
      '-q',
      '--no-checkout',
      '--filter=blob:none',
      `file://${from}`,
      partial,
    ],
    { stdio: 'pipe' },
  );
  const objects = async () =>
    (await readdir(join(partial, '.git/objects'), { recursive: true })).sort();
  const before = await objects();
  const { code, out, err } = await run('HEAD', partial);
  expect([code, out]).toEqual([2, []]);
  expect(err).toHaveLength(1);
  expect(await objects()).toEqual(before);
  // With the model's own files here, one of no concern missing stops nothing.
  await writeFile(join(from, 'other.json'), '{"a":1}\n');
  run2(from, 'add', '.');
  run2(
    from,
    '-c',
    'user.name=t',
    '-c',
    'user.email=t@example.com',
    'commit',
    '-qm',
    'other',
  );
  await writeFile(join(from, 'other.json'), '{"a":2}\n');
  run2(
    from,
    '-c',
    'user.name=t',
    '-c',
    'user.email=t@example.com',
    'commit',
    '-qam',
    'other again',
  );
  const second = join(base, 'partial2');
  execFileSync(
    'git',
    ['clone', '-q', '--filter=blob:none', `file://${from}`, second],
    { stdio: 'pipe' },
  );
  expect((await run('HEAD~1', second)).code).toBe(0);
});
