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
import { openGitVersion, readGitVersions } from './git';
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
