import { execFileSync } from 'node:child_process';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { main } from './main.js';

/** `docs/specs/ddl-alter.md` FR-05. */

const SHOP = fileURLToPath(
  new URL('../../../format/v0/examples/shop', import.meta.url),
);
const USAGE =
  'Usage: erdmaker export alter <a> [<b>] --dialect <mysql|postgresql>';

let repo = '';
let shop = '';

async function run(...args: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(['export', 'alter', ...args], {
    out: (line) => out.push(line),
    err: (line) => err.push(line),
  });
  return { code, out, err };
}

beforeAll(async () => {
  repo = await mkdtemp(join(tmpdir(), 'erdmaker-alter-'));
  shop = join(repo, 'shop');
  await cp(SHOP, shop, { recursive: true });
  const git = (...args: string[]) =>
    execFileSync('git', args, {
      cwd: repo,
      env: {
        ...process.env,
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_SYSTEM: '/dev/null',
      },
    });
  git('init', '-q', '-b', 'main');
  git('add', '.');
  git(
    '-c',
    'user.name=t',
    '-c',
    'user.email=t@example.invalid',
    'commit',
    '-qm',
    'one',
  );
  const file = join(shop, 'entities/customer.yaml');
  const text = await readFile(file, 'utf8');
  expect(text).toContain('length: 320');
  await writeFile(file, text.replace('length: 320', 'length: 100'));
});
afterAll(() => rm(repo, { recursive: true, force: true }));

describe('erdmaker export alter', () => {
  test('a Git version to the folder: the draft on stdout, its warnings on stderr', async () => {
    const { code, out, err } = await run(
      'main',
      shop,
      '--dialect',
      'postgresql',
    );
    expect(code).toBe(0);
    expect(out[0]).toBe('-- erdmaker ALTER draft');
    expect(out.filter((line) => /TYPE varchar\(100\)/.test(line))).toHaveLength(
      1,
    );
    expect(err).toHaveLength(1);
    expect(err[0]).toMatch(/^warning: .*varchar\(320\).*\[length-reduced\]$/);
  });

  test('two folders, and nothing to change', async () => {
    const { code, out, err } = await run(SHOP, SHOP, '--dialect=mysql');
    expect({ code, err }).toEqual({ code: 0, err: [] });
    expect(out.at(-1)).toBe('-- Nothing to change.');
  });

  test('a side with an error writes no draft', async () => {
    const bad = join(repo, 'bad');
    await cp(SHOP, bad, { recursive: true });
    const file = join(bad, 'entities/customer.yaml');
    await writeFile(
      file,
      (await readFile(file, 'utf8')).replace(/^id: .*$/m, 'id: 1'),
    );
    const { code, out, err } = await run(SHOP, bad, '--dialect', 'mysql');
    expect({ code, out }).toEqual({ code: 1, out: [] });
    expect(err.some((line) => line.startsWith(`${bad}: `))).toBe(true);
    expect(err.at(-1)).toMatch(/^\d+ error\(s\)$/);
  });

  test.each([
    [[], USAGE],
    [['main'], USAGE],
    [['a', 'b', 'c', '--dialect', 'mysql'], USAGE],
    [['--dialect', 'mysql'], USAGE],
    [['main', '--dialect', 'oracle'], `Unknown dialect: oracle. ${USAGE}`],
  ])('%j is a usage error', async (args, line) => {
    expect(await run(...args)).toEqual({ code: 2, out: [], err: [line] });
  });

  test('no such version', async () => {
    const { code, out, err } = await run('nowhere', shop, '--dialect', 'mysql');
    expect({ code, out }).toEqual({ code: 2, out: [] });
    expect(err).toHaveLength(1);
  });
});
