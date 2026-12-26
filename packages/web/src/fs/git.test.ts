import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileNotFoundError } from '@erdmaker/core';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { openGitVersion, readGitVersions, readStoppedMerge } from './git';
import { createFakeFolder, type FakeFolder } from './testing/fake-handle';

let base = '';
const git = (...args: string[]) =>
  execFileSync('git', args, {
    cwd: base,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_SYSTEM: '/dev/null',
    },
  });
const commit = (message: string) => {
  git('add', '.');
  git(
    '-c',
    'user.name=t',
    '-c',
    'user.email=t@example.invalid',
    'commit',
    '-qm',
    message,
  );
};
const write = (path: string, text: string) => {
  mkdirSync(join(base, path, '..'), { recursive: true });
  writeFileSync(join(base, path), text);
};

/** The folder on disk, `.git` included, as a picked folder. */
function picked(): FakeFolder {
  const folder = createFakeFolder({});
  for (const name of readdirSync(base, { recursive: true }) as string[]) {
    const path = join(base, name);
    if (statSync(path).isFile()) folder.put(name, readFileSync(path));
  }
  return folder;
}

beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), 'erdmaker-web-git-'));
  git('init', '-q', '-b', 'main');
  write('models/shop/model.yaml', '# 하나\n');
  write('models/shop/entities/a.yaml', 'id: a\n');
  commit('one');
  // One commit in a pack, with a delta, the next in loose objects.
  git('gc', '-q');
  git('branch', 'feature/x');
  git('tag', 'v1');
  git(
    '-c',
    'user.name=t',
    '-c',
    'user.email=t@example.invalid',
    'tag',
    '-am',
    'n',
    'v2',
  );
  write('models/shop/model.yaml', '# 둘\n');
  commit('two');
  git('remote', 'add', 'origin', 'https://example.invalid/x.git');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD~1');
  write('models/shop/model.yaml', '# not committed\n');
});

afterAll(() => rmSync(base, { recursive: true, force: true }));

describe('Git, read only (F14)', () => {
  test('the branches, the remotes, the tags and the branch checked out', async () => {
    const versions = await readGitVersions(picked().root);
    expect(versions?.branch).toBe('main');
    expect(versions?.versions.map(({ ref }) => ref)).toEqual([
      'HEAD',
      'refs/heads/feature/x',
      'refs/heads/main',
      'refs/remotes/origin/main',
      'refs/tags/v1',
      'refs/tags/v2',
    ]);
  });

  test('a version from loose objects, from a pack and through a tag; nothing is written', async () => {
    const folder = picked();
    const before = folder.files();
    const text = async (ref: string) =>
      (await openGitVersion(folder.root, ref)).readText(
        'models/shop/model.yaml',
      );
    expect(await text('refs/heads/main')).toBe('# 둘\n');
    expect(await text('refs/remotes/origin/main')).toBe('# 하나\n');
    expect(await text('refs/tags/v2')).toBe('# 하나\n');
    const fs = await openGitVersion(folder.root, 'HEAD');
    expect(await fs.list('models/shop')).toEqual([
      { name: 'entities', kind: 'directory' },
      { name: 'model.yaml', kind: 'file' },
    ]);
    expect(await fs.list('nowhere')).toEqual([]);
    await expect(fs.readText('models/shop')).rejects.toThrow(FileNotFoundError);
    await expect(fs.readText('../x')).rejects.toThrow(FileNotFoundError);
    await expect(fs.writeText('a', 'b')).rejects.toThrow('not written');
    await expect(fs.remove('models/shop/model.yaml')).rejects.toThrow();
    expect(folder.files()).toEqual(before);
    expect(
      folder.calls.filter((call) => /readwrite|remove/.test(call)),
    ).toEqual([]);
  });

  test('no repository, a worktree, and one without a commit', async () => {
    expect(await readGitVersions(createFakeFolder({}).root)).toBeNull();
    const worktree = createFakeFolder({});
    worktree.put('.git', 'gitdir: /elsewhere\n');
    expect(await readGitVersions(worktree.root)).toBeNull();
    const empty = createFakeFolder({});
    empty.put('.git/HEAD', 'ref: refs/heads/main\n');
    empty.put('.git/config', '[core]\n');
    expect(await readGitVersions(empty.root)).toEqual({
      branch: 'main',
      versions: [],
    });
  });
});

describe('a stopped merge, read only', () => {
  const dirs: string[] = [];
  afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  });
  const attempt = (...args: string[]) => {
    try {
      git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args);
      return true;
    } catch {
      return false;
    }
  };
  /** A new repository in the place of the one above, `a.yaml` in its `main`. */
  const fresh = () => {
    base = mkdtempSync(join(tmpdir(), 'erdmaker-web-merge-'));
    dirs.push(base);
    git('init', '-q', '-b', 'main');
    write('a.yaml', 'v: 0\n');
    commit('zero');
  };
  const id = (ref: string) => git('rev-parse', ref).trim();

  test('a merge: the three versions, and what Git left; nothing is written', async () => {
    fresh();
    expect(await readStoppedMerge(picked().root)).toBeNull();
    git('checkout', '-qb', 'side');
    write('a.yaml', 'v: 2\n');
    write('sub/b.yaml', 'b: 1\n');
    commit('theirs one');
    git('checkout', '-q', 'main');
    write('a.yaml', 'v: 1\n');
    commit('ours one');
    expect(attempt('merge', 'side')).toBe(false);
    const folder = picked();
    const before = folder.files();
    const found = (await readStoppedMerge(folder.root))!;
    expect(found).toMatchObject({
      kind: 'merge',
      branch: 'main',
      ours: { id: id('main'), subject: 'ours one' },
      theirs: { id: id('side'), subject: 'theirs one' },
      starts: [{ id: id('main~1'), subject: 'zero' }],
    });
    const { versions, left } = await found.open();
    expect(await versions.base!.readText('a.yaml')).toBe('v: 0\n');
    expect(await versions.ours.readText('a.yaml')).toBe('v: 1\n');
    expect(await versions.theirs.readText('a.yaml')).toBe('v: 2\n');
    expect(left.known).toBe(true);
    expect(await left.left('a.yaml')).toBe(
      readFileSync(join(base, 'a.yaml'), 'utf8'),
    );
    expect(await left.left('a.yaml')).toContain('<<<<<<<');
    expect(await left.left('none.yaml')).toBeUndefined();
    expect([...left.versions].sort()).toEqual(['a.yaml', 'sub/b.yaml']);
    expect(folder.files()).toEqual(before);
  });

  test('a rebase, a cherry-pick and a revert: what each starts from', async () => {
    fresh();
    git('checkout', '-qb', 'side');
    write('a.yaml', 'v: 2\n');
    commit('side');
    git('checkout', '-q', 'main');
    write('a.yaml', 'v: 1\n');
    commit('main one');
    write('a.yaml', 'v: 3\n');
    commit('main two');
    const texts = async () => {
      const found = (await readStoppedMerge(picked().root))!;
      const { versions } = await found.open();
      return [
        found.kind,
        ...(await Promise.all(
          [versions.base!, versions.ours, versions.theirs].map((one) =>
            one.readText('a.yaml'),
          ),
        )),
      ];
    };
    expect(attempt('cherry-pick', 'side')).toBe(false);
    expect(await texts()).toEqual([
      'cherry-pick',
      'v: 0\n',
      'v: 3\n',
      'v: 2\n',
    ]);
    git('cherry-pick', '--abort');
    expect(attempt('revert', '--no-edit', 'main~1')).toBe(false);
    expect(await texts()).toEqual(['revert', 'v: 1\n', 'v: 3\n', 'v: 0\n']);
    git('revert', '--abort');
    git('checkout', '-q', 'side');
    expect(attempt('rebase', 'main')).toBe(false);
    expect(await texts()).toEqual(['rebase', 'v: 0\n', 'v: 3\n', 'v: 2\n']);
    git('rebase', '--abort');
    expect(await readStoppedMerge(picked().root)).toBeNull();
  });

  test('two that merged each other: every common version, to choose from', async () => {
    fresh();
    git('checkout', '-qb', 'side');
    write('b.yaml', 'b: 1\n');
    commit('b');
    git('checkout', '-q', 'main');
    write('c.yaml', 'c: 1\n');
    commit('c');
    const [one, other] = [id('main'), id('side')];
    attempt('merge', '-qm', 'x', other);
    git('checkout', '-q', 'side');
    attempt('merge', '-qm', 'y', one);
    write('a.yaml', 'v: 2\n');
    commit('theirs');
    git('checkout', '-q', 'main');
    write('a.yaml', 'v: 1\n');
    commit('ours');
    expect(attempt('merge', 'side')).toBe(false);
    const found = (await readStoppedMerge(picked().root))!;
    expect(found.starts.map((start) => start.id).sort()).toEqual(
      [one, other].sort(),
    );
  });

  test('the common versions are those Git gives, whatever the history and the clocks', async () => {
    fresh();
    let seed = 7;
    const pick = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return Math.floor((seed / 2147483648) * n);
    };
    const tree = id('HEAD^{tree}');
    const ids = [id('HEAD')];
    for (let n = 0; n < 60; n += 1) {
      const recent = () => ids[Math.max(0, ids.length - 1 - pick(8))]!;
      const parents = new Set([recent(), ...(pick(3) === 0 ? [recent()] : [])]);
      const date = `${1_700_000_000 + n * 100 - pick(900)} +0000`;
      ids.push(
        execFileSync(
          'git',
          [
            'commit-tree',
            tree,
            '-m',
            `c${n}`,
            ...[...parents].flatMap((parent) => ['-p', parent]),
          ],
          {
            cwd: base,
            encoding: 'utf8',
            env: {
              ...process.env,
              GIT_AUTHOR_NAME: 't',
              GIT_AUTHOR_EMAIL: 't@example.invalid',
              GIT_COMMITTER_NAME: 't',
              GIT_COMMITTER_EMAIL: 't@example.invalid',
              GIT_AUTHOR_DATE: date,
              GIT_COMMITTER_DATE: date,
            },
          },
        ).trim(),
      );
    }
    const folder = picked();
    for (let n = 0; n < 40; n += 1) {
      const [ours, theirs] = [ids[pick(ids.length)]!, ids[pick(ids.length)]!];
      folder.put('.git/HEAD', `${ours}\n`);
      folder.put('.git/MERGE_HEAD', `${theirs}\n`);
      const found = await readStoppedMerge(folder.root);
      expect(found!.starts.map((start) => start.id).sort()).toEqual(
        git('merge-base', '--all', ours, theirs).trim().split('\n').sort(),
      );
    }
  });
});
