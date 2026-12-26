import './buffer';
import {
  FileNotFoundError,
  type FileEntry,
  type FileSystemAdapter,
  type MergeLeft,
  type MergeVersions,
} from '@erdmaker/core';
import {
  currentBranch,
  listBranches,
  listRemotes,
  listTags,
  readBlob,
  readCommit,
  readTree,
  resolveRef,
} from 'isomorphic-git';
import { locate, normalizeSegments } from './path';

/** Whether an entry of a folder is the repository's own. */
export const isGitFolder = (name: string): boolean => name === '.git';

/** A version to compare with: a branch, a remote's branch or a tag. */
export interface GitVersion {
  /** The full name: `refs/heads/main`, or `HEAD`. */
  ref: string;
  /** What a person calls it: `main`, `origin/main`, `v1.0`. */
  name: string;
  kind: 'head' | 'branch' | 'remote' | 'tag';
}

export interface GitVersions {
  /** The branch checked out; `null` when none is (a detached `HEAD`). */
  branch: string | null;
  versions: GitVersion[];
}

const GITDIR = '/.git';

const failure = (code: string, path: string) =>
  Object.assign(new Error(`${code}: ${path}`), { code });

const MISSING = new Set(['NotFoundError', 'TypeMismatchError']);
const missing = (error: unknown) =>
  (error instanceof DOMException && MISSING.has(error.name)) ||
  error instanceof TypeError;

/**
 * The opened folder as isomorphic-git's file system, reading only: every
 * call that writes is refused, so nothing here can change the repository.
 * Folders are looked up once: one of these lives for one question.
 */
function readOnlyFiles(root: FileSystemDirectoryHandle) {
  const folders = new Map<string, Promise<FileSystemDirectoryHandle>>();
  const lists = new Map<string, Promise<string[]>>();
  const folderAt = (
    names: readonly string[],
  ): Promise<FileSystemDirectoryHandle> => {
    const key = names.join('/');
    let found = folders.get(key);
    if (found !== undefined) return found;
    found =
      names.length === 0
        ? Promise.resolve(root)
        : folderAt(names.slice(0, -1)).then((parent) =>
            parent.getDirectoryHandle(names[names.length - 1]),
          );
    folders.set(key, found);
    return found;
  };
  const at = async <T>(
    path: string,
    read: (names: string[]) => Promise<T>,
  ): Promise<T> => {
    try {
      return await read(normalizeSegments(path));
    } catch (error) {
      if (missing(error)) throw failure('ENOENT', path);
      throw error;
    }
  };
  const fileAt = async (names: string[]) => {
    const folder = await folderAt(names.slice(0, -1));
    const handle = await folder.getFileHandle(names[names.length - 1]);
    return handle.getFile();
  };
  const stat = (path: string) =>
    at(path, async (names) => {
      let file: File | undefined;
      try {
        if (names.length > 0) file = await fileAt(names);
      } catch (error) {
        if (!missing(error)) throw error;
      }
      if (file === undefined) await folderAt(names);
      const time = file?.lastModified ?? 0;
      return {
        type: file === undefined ? 'dir' : 'file',
        mode: file === undefined ? 0o40000 : 0o100644,
        size: file?.size ?? 0,
        ino: 0,
        dev: 0,
        uid: 0,
        gid: 0,
        mtimeMs: time,
        ctimeMs: time,
        isFile: () => file !== undefined,
        isDirectory: () => file === undefined,
        isSymbolicLink: () => false,
      };
    });
  const refuse = (path: string) => Promise.reject(failure('EROFS', path));
  return {
    promises: {
      readFile: (path: string, options?: string | { encoding?: string }) =>
        at(path, async (names) => {
          const bytes = new Uint8Array(
            await (await fileAt(names)).arrayBuffer(),
          );
          const encoding =
            typeof options === 'string' ? options : options?.encoding;
          return encoding === undefined
            ? bytes
            : new TextDecoder().decode(bytes);
        }),
      readdir: (path: string) =>
        at(path, (names) => {
          const key = names.join('/');
          const known = lists.get(key);
          if (known !== undefined) return known;
          const list = folderAt(names).then(async (folder) => {
            const found: string[] = [];
            for await (const [name] of folder.entries()) found.push(name);
            return found.sort();
          });
          lists.set(key, list);
          return list;
        }),
      stat,
      lstat: stat,
      readlink: refuse,
      writeFile: refuse,
      mkdir: refuse,
      rmdir: refuse,
      unlink: refuse,
      symlink: refuse,
      rm: refuse,
    },
  };
}

/**
 * The versions the opened folder's repository has, or `null` when the folder
 * is not the top of one (no `.git` folder in it: a worktree's or a
 * submodule's is a file that points elsewhere, out of the page's reach).
 */
export async function readGitVersions(
  root: FileSystemDirectoryHandle,
): Promise<GitVersions | null> {
  const fs = readOnlyFiles(root);
  const repository = { fs, gitdir: GITDIR };
  try {
    if (!(await fs.promises.stat(`${GITDIR}/HEAD`)).isFile()) return null;
  } catch (error) {
    if ((error as { code?: unknown }).code === 'ENOENT') return null;
    throw error;
  }
  const versions: GitVersion[] = [];
  // A repository with no commit yet has nothing at `HEAD`.
  const head = await resolveRef({ ...repository, ref: 'HEAD' }).catch(
    () => undefined,
  );
  if (head !== undefined) {
    versions.push({ ref: 'HEAD', name: 'HEAD', kind: 'head' });
  }
  for (const name of await listBranches(repository)) {
    versions.push({ ref: `refs/heads/${name}`, name, kind: 'branch' });
  }
  for (const { remote } of await listRemotes(repository)) {
    for (const branch of await listBranches({ ...repository, remote })) {
      if (branch === 'HEAD') continue;
      const name = `${remote}/${branch}`;
      versions.push({ ref: `refs/remotes/${name}`, name, kind: 'remote' });
    }
  }
  for (const name of await listTags(repository)) {
    versions.push({ ref: `refs/tags/${name}`, name, kind: 'tag' });
  }
  const branch = await currentBranch({ ...repository, test: false });
  return { branch: branch ?? null, versions };
}

interface TreeItem {
  oid: string;
  kind: 'file' | 'directory';
}

/** The repository of `root`: its trees as folders, each read once. */
function openRepository(root: FileSystemDirectoryHandle) {
  const fs = readOnlyFiles(root);
  const repository = { fs, gitdir: GITDIR, cache: {} };
  const trees = new Map<string, Promise<Map<string, TreeItem>>>();
  const treeOf = (oid: string) => {
    let read = trees.get(oid);
    if (read === undefined) {
      read = readTree({ ...repository, oid }).then(({ tree }) => {
        const items = new Map<string, TreeItem>();
        for (const { path, mode, type, oid: id } of tree) {
          // Links and submodules are left out, as a folder's adapter does.
          if (type === 'tree') items.set(path, { oid: id, kind: 'directory' });
          else if (type === 'blob' && mode !== '120000') {
            items.set(path, { oid: id, kind: 'file' });
          }
        }
        return items;
      });
      trees.set(oid, read);
    }
    return read;
  };
  /** Every file of the tree, by its path. */
  const filesOf = async (tree: string, dir = ''): Promise<string[]> => {
    const found: string[] = [];
    for (const [name, { oid, kind }] of await treeOf(tree)) {
      if (kind === 'file') found.push(`${dir}${name}`);
      else {
        for (const path of await filesOf(oid, `${dir}${name}/`)) {
          found.push(path);
        }
      }
    }
    return found;
  };
  return {
    fs,
    repository,
    filesOf,
    folder: (tree: string) => treeFolder(repository, treeOf, tree),
  };
}

type Repository = ReturnType<typeof openRepository>;

/** The tree `root` as a folder, read only: only the folders and files asked for are read. */
function treeFolder(
  repository: Repository['repository'],
  treeOf: (oid: string) => Promise<Map<string, TreeItem>>,
  root: string,
): FileSystemAdapter {
  /** The items of the folder at `names`, or `undefined` when there is none. */
  const folderAt = async (names: readonly string[]) => {
    let items = await treeOf(root);
    for (const name of names) {
      const next = items.get(name);
      if (next?.kind !== 'directory') return undefined;
      items = await treeOf(next.oid);
    }
    return items;
  };
  const decoder = new TextDecoder('utf-8', { ignoreBOM: true });
  const refuse = () =>
    Promise.reject(new Error('A version in Git is not written'));
  return {
    async readText(path) {
      const located = locate(path, false);
      const names = located.at === 'inside' ? located.names : [];
      const item = (await folderAt(names.slice(0, -1)))?.get(
        names[names.length - 1] ?? '',
      );
      if (item?.kind !== 'file') throw new FileNotFoundError(path);
      const { blob } = await readBlob({ ...repository, oid: item.oid });
      return decoder.decode(blob);
    },
    async list(dir) {
      const located = locate(dir, true);
      if (located.at !== 'inside') return [];
      return [...((await folderAt(located.names)) ?? [])].map(
        ([name, { kind }]): FileEntry => ({ name, kind }),
      );
    },
    writeText: refuse,
    remove: refuse,
  };
}

/**
 * The opened folder as the version `ref` has it, read only: the same paths
 * as the folder's own adapter.
 */
export async function openGitVersion(
  root: FileSystemDirectoryHandle,
  ref: string,
): Promise<FileSystemAdapter> {
  const { repository, folder } = openRepository(root);
  const { commit } = await readCommit({
    ...repository,
    oid: await resolveRef({ ...repository, ref }),
  });
  return folder(commit.tree);
}

/** A commit, as a person knows it. */
export interface GitCommit {
  id: string;
  /** The first line of its message. */
  subject: string;
}

export type StoppedKind = 'merge' | 'rebase' | 'cherry-pick' | 'revert';

/** What Git stopped in, waiting for the conflicts to be settled. */
export interface StoppedMerge {
  kind: StoppedKind;
  /** The branch checked out; `null` in a rebase, or without one. */
  branch: string | null;
  ours: GitCommit;
  /** The commit merged in, or the one picked, rebased or reverted. */
  theirs: GitCommit;
  /**
   * What it may start from: the common versions of the two of a merge, the
   * parents of the commit otherwise. With more than one a person says which.
   */
  starts: GitCommit[];
  /**
   * The three versions, from the start `start` (an id of `starts`), and what
   * Git left in the folder. Reads all of the repository's folders.
   */
  open(start?: string): Promise<{ versions: MergeVersions; left: MergeLeft }>;
}

/** What the walk back needs of a commit. */
interface Walked {
  id: string;
  time: number;
  parents: string[];
}

const [OURS, THEIRS, STALE] = [1, 2, 4];

/**
 * The best common ancestors of two commits, as `git merge-base --all` gives
 * them: those that are no ancestor of another.
 */
async function mergeBases(
  read: (id: string) => Promise<Walked>,
  ours: string,
  theirs: string,
): Promise<string[]> {
  /** Walks back from both, newest first, until all that is left is common. */
  const common = async (a: string, b: string): Promise<string[]> => {
    const flags = new Map<string, number>();
    const queue: Walked[] = [];
    const found = new Set<string>();
    const mark = async (id: string, flag: number) => {
      const had = flags.get(id) ?? 0;
      if ((had & flag) === flag) return;
      flags.set(id, had | flag);
      if (queue.some((one) => one.id === id)) return;
      const commit = await read(id);
      let at = queue.length;
      while (at > 0 && queue[at - 1]!.time < commit.time) at -= 1;
      queue.splice(at, 0, commit);
    };
    await mark(a, OURS);
    await mark(b, THEIRS);
    while (queue.some(({ id }) => !(flags.get(id)! & STALE))) {
      const { id, parents } = queue.shift()!;
      let flag = flags.get(id)!;
      if ((flag & (OURS | THEIRS)) === (OURS | THEIRS)) {
        if (!(flag & STALE)) found.add(id);
        flag |= STALE;
      }
      for (const parent of parents) await mark(parent, flag);
    }
    return [...found].filter((id) => !(flags.get(id)! & STALE));
  };
  if (ours === theirs) return [ours];
  const found = await common(ours, theirs);
  if (found.length < 2) return found;
  // Clocks that went back may leave one that is another's ancestor.
  const best: string[] = [];
  for (const one of found) {
    let isOld = false;
    for (const other of found) {
      if (other === one || isOld) continue;
      isOld = (await common(one, other)).includes(one);
    }
    if (!isOld) best.push(one);
  }
  return best;
}

/** Git is stopped in a merge that cannot be read here (objects in another repository, SHA-256). */
export class UnreadMerge extends Error {
  constructor(
    readonly kind: StoppedKind,
    readonly theirs: string,
    cause: unknown,
  ) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.name = 'UnreadMerge';
  }
}

/**
 * The merge, rebase, cherry-pick or revert the repository is stopped in, or
 * `null`. Throws `UnreadMerge` when it is in one that cannot be read.
 */
export async function readStoppedMerge(
  root: FileSystemDirectoryHandle,
): Promise<StoppedMerge | null> {
  const opened = openRepository(root);
  const { fs } = opened;
  /** The first line of a file of `.git`, or `undefined`. */
  const line = async (name: string) => {
    try {
      const text = await fs.promises.readFile(`${GITDIR}/${name}`, 'utf8');
      return String(text).split('\n')[0]!.trim() || undefined;
    } catch (error) {
      if ((error as { code?: unknown }).code === 'ENOENT') return undefined;
      throw error;
    }
  };
  const merging = await line('MERGE_HEAD');
  const picked = await line('CHERRY_PICK_HEAD');
  const reverted = await line('REVERT_HEAD');
  const theirs = merging ?? picked ?? reverted ?? (await line('REBASE_HEAD'));
  if (theirs === undefined) return null;
  const kind: StoppedKind =
    merging !== undefined
      ? 'merge'
      : picked !== undefined
        ? 'cherry-pick'
        : reverted !== undefined
          ? 'revert'
          : 'rebase';
  try {
    return await readStopped(opened, line, kind, theirs);
  } catch (error) {
    throw new UnreadMerge(kind, theirs, error);
  }
}

async function readStopped(
  { fs, repository, folder, filesOf }: Repository,
  line: (name: string) => Promise<string | undefined>,
  kind: StoppedKind,
  theirs: string,
): Promise<StoppedMerge> {
  const ours = await resolveRef({ ...repository, ref: 'HEAD' });
  // A shallow clone ends at these: their parents are not there.
  const ends = new Set(
    String(
      await fs.promises.readFile(`${GITDIR}/shallow`, 'utf8').catch(() => ''),
    ).split('\n'),
  );
  const commits = new Map<string, Promise<Walked & { subject: string }>>();
  const read = (id: string) => {
    let commit = commits.get(id);
    if (commit === undefined) {
      commit = readCommit({ ...repository, oid: id }).then(
        ({ commit: { parent, committer, message } }) => ({
          id,
          time: committer.timestamp,
          parents: ends.has(id) ? [] : parent,
          subject: message.trimStart().split('\n')[0]!,
        }),
      );
      commits.set(id, commit);
    }
    return commit;
  };
  const named = async (id: string): Promise<GitCommit> => ({
    id,
    subject: (await read(id)).subject,
  });
  const starts =
    kind === 'merge'
      ? await mergeBases(read, ours, theirs)
      : (await read(theirs)).parents;
  return {
    kind,
    branch: (await currentBranch({ ...repository, test: false })) ?? null,
    ours: await named(ours),
    theirs: await named(theirs),
    starts: await Promise.all(starts.map(named)),
    async open(start = starts[0]) {
      const treeOf = async (id: string) =>
        (await readCommit({ ...repository, oid: id })).commit.tree;
      if (start === undefined && kind === 'revert') {
        throw new Error('the first commit cannot be reverted');
      }
      // Reverting takes the commit away: from it to its parent.
      const [from, to] = kind === 'revert' ? [theirs, start!] : [start, theirs];
      const trees = { ours: await treeOf(ours), theirs: await treeOf(to) };
      const auto = await line('AUTO_MERGE');
      // One left of an older merge may be gone: then nothing is known of it.
      const all =
        auto === undefined
          ? undefined
          : await filesOf(auto).catch(() => undefined);
      const placed = all && folder(auto!);
      const files = (all ?? []).filter((path) =>
        /\.(?:ya?ml|json)$/.test(path),
      );
      const has = new Set(files);
      return {
        versions: {
          ...(from !== undefined && { base: folder(await treeOf(from)) }),
          ours: folder(trees.ours),
          theirs: folder(trees.theirs),
        },
        left: {
          known: placed !== undefined,
          files,
          versions: [
            ...new Set([
              ...(await filesOf(trees.ours)),
              ...(await filesOf(trees.theirs)),
            ]),
          ],
          left: (path) =>
            placed !== undefined && has.has(path)
              ? placed.readText(path)
              : undefined,
        },
      };
    },
  };
}
