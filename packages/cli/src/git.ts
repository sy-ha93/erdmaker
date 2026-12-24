import { spawn } from 'node:child_process';
import { posix } from 'node:path';
import {
  type FileEntry,
  FileNotFoundError,
  type FileSystemAdapter,
} from '@erdmaker/core';

interface GitRun {
  code: number;
  stdout: Buffer;
  stderr: string;
}

/**
 * Runs the system's `git` in `dir`. Only commands that read are given, and
 * `GIT_OPTIONAL_LOCKS=0` keeps Git from refreshing its index on the way.
 * Rejects when `git` cannot be started.
 */
function git(dir: string, args: string[], input = ''): Promise<GitRun> {
  return new Promise((resolve, reject) => {
    const child = spawn('git', args, {
      cwd: dir,
      env: {
        ...process.env,
        GIT_OPTIONAL_LOCKS: '0',
        // A partial clone would fetch what it lacks and write it: Git 2.45
        // has a switch, and with no protocol allowed an older one fails too.
        GIT_NO_LAZY_FETCH: '1',
        GIT_ALLOW_PROTOCOL: 'none',
        LC_ALL: 'C',
      },
      windowsHide: true,
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on('data', (part: Buffer) => out.push(part));
    child.stderr.on('data', (part: Buffer) => err.push(part));
    child.on('error', reject);
    // Git may end before it read everything; its exit code tells why.
    child.stdin.on('error', () => undefined);
    child.on('close', (code) =>
      resolve({
        code: code ?? 1,
        stdout: Buffer.concat(out),
        stderr: Buffer.concat(err).toString('utf8').trim(),
      }),
    );
    child.stdin.end(input);
  });
}

const FAILED = 'git cat-file gave an answer that cannot be read';

/** The contents of `ids`, in that order, by one `git cat-file --batch`. */
async function readBlobs(
  dir: string,
  ids: string[],
): Promise<(Buffer | undefined)[]> {
  const { code, stdout, stderr } = await git(
    dir,
    ['cat-file', '--batch'],
    ids.map((id) => `${id}\n`).join(''),
  );
  if (code !== 0) throw new Error(stderr || FAILED);
  const contents: (Buffer | undefined)[] = [];
  let at = 0;
  for (const id of ids) {
    // `<id> blob <size>`, a line feed, the content, a line feed.
    const end = stdout.indexOf(10, at);
    const head = end < 0 ? [] : stdout.toString('utf8', at, end).split(' ');
    if (head[0] === id && head[1] === 'missing') {
      // A partial clone: told only when this very file is asked for.
      contents.push(undefined);
      at = end + 1;
      continue;
    }
    const size = Number(head[2]);
    if (head[0] !== id || head[1] !== 'blob' || !Number.isInteger(size)) {
      throw new Error(FAILED);
    }
    contents.push(stdout.subarray(end + 1, end + 1 + size));
    at = end + 1 + size + 1;
  }
  return contents;
}

/**
 * The folder `dir` as the version `ref` of its repository has it, read only.
 * A path may leave the folder (`../dictionary`) but not the repository. A
 * folder's files are read together the first time one of them is asked for.
 */
export async function openGitVersion(
  dir: string,
  ref: string,
): Promise<{ fs: FileSystemAdapter } | { problem: string }> {
  let where: GitRun;
  try {
    where = await git(dir, ['rev-parse', '--show-prefix']);
  } catch (error) {
    return {
      problem:
        (error as { code?: unknown }).code === 'ENOENT'
          ? `Not a folder, and git is not installed: ${ref}`
          : `Cannot run git: ${String((error as Error).message)}`,
    };
  }
  if (where.code !== 0) {
    return { problem: `Not a folder, and ${dir} is not in Git: ${ref}` };
  }
  const prefix = where.stdout.toString('utf8').replace(/\n$/, '');
  const commit = await git(dir, [
    'rev-parse',
    '--verify',
    '--quiet',
    '--end-of-options',
    `${ref}^{commit}`,
  ]);
  if (commit.code !== 0) {
    return { problem: `Not a folder or a version Git has: ${ref}` };
  }
  const tree = await git(dir, [
    'ls-tree',
    '-r',
    '-z',
    '--full-tree',
    commit.stdout.toString('utf8').trim(),
  ]);
  if (tree.code !== 0) return { problem: `Cannot read ${ref}: ${tree.stderr}` };

  /** Folder → name → a file's blob, or `undefined` for a folder. */
  const folders = new Map<string, Map<string, string | undefined>>();
  const folder = (path: string): Map<string, string | undefined> => {
    let entries = folders.get(path);
    if (entries === undefined) {
      entries = new Map();
      folders.set(path, entries);
      if (path !== '') {
        const at = path.lastIndexOf('/');
        folder(path.slice(0, Math.max(at, 0))).set(
          path.slice(at + 1),
          undefined,
        );
      }
    }
    return entries;
  };
  for (const line of tree.stdout.toString('utf8').split('\0')) {
    // `<mode> <type> <id>`, a tab, the path. Links and submodules are left
    // out, as the adapters of a folder leave links out.
    const [, mode, id, path] =
      /^(\d+) blob ([0-9a-f]+)\t([\s\S]+)$/.exec(line) ?? [];
    if (id === undefined || path === undefined || mode === '120000') continue;
    const at = path.lastIndexOf('/');
    folder(path.slice(0, Math.max(at, 0))).set(path.slice(at + 1), id);
  }

  /** The path in the repository, or `undefined` outside it. */
  const inRepository = (path: string): string | undefined => {
    const full = posix.normalize(posix.join(prefix, path)).replace(/\/$/, '');
    if (full === '..' || full.startsWith('../')) return undefined;
    return full === '.' ? '' : full;
  };
  type Texts = Map<string, string | undefined>;
  const texts = new Map<string, Promise<Texts>>();
  const textsOf = (path: string): Promise<Texts> => {
    let read = texts.get(path);
    if (read === undefined) {
      const files = [...(folders.get(path) ?? [])].filter(
        (entry): entry is [string, string] =>
          entry[1] !== undefined && /\.(?:ya?ml|json)$/.test(entry[0]),
      );
      read = readBlobs(
        dir,
        files.map(([, id]) => id),
      ).then(
        (contents) =>
          new Map(
            files.map(([name], n) => [name, contents[n]?.toString('utf8')]),
          ),
      );
      texts.set(path, read);
    }
    return read;
  };
  const readOnly = () =>
    Promise.reject(new Error('A version in Git is not written'));
  return {
    fs: {
      async readText(path) {
        const full = inRepository(path);
        const at = full?.lastIndexOf('/') ?? -1;
        if (full === undefined) throw new FileNotFoundError(path);
        const known = await textsOf(full.slice(0, Math.max(at, 0)));
        const name = full.slice(at + 1);
        if (!known.has(name)) throw new FileNotFoundError(path);
        const text = known.get(name);
        if (text === undefined) throw new Error(FAILED);
        return text;
      },
      list(path) {
        const full = inRepository(path);
        const entries = full === undefined ? undefined : folders.get(full);
        return Promise.resolve(
          [...(entries ?? [])].map(([name, id]): FileEntry => ({
            name,
            kind: id === undefined ? 'directory' : 'file',
          })),
        );
      },
      writeText: readOnly,
      remove: readOnly,
    },
  };
}
