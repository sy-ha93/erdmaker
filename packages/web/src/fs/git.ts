import './buffer';
import {
  FileNotFoundError,
  type FileEntry,
  type FileSystemAdapter,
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

/** A version to compare with: a branch, a remote's branch or a tag. */
/** Whether an entry of a folder is the repository's own. */
export const isGitFolder = (name: string): boolean => name === '.git';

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

/**
 * The opened folder as the version `ref` has it, read only: the same paths
 * as the folder's own adapter. Only the folders and files asked for are read.
 */
export async function openGitVersion(
  root: FileSystemDirectoryHandle,
  ref: string,
): Promise<FileSystemAdapter> {
  const repository = {
    fs: readOnlyFiles(root),
    gitdir: GITDIR,
    cache: {},
  };
  const { commit } = await readCommit({
    ...repository,
    oid: await resolveRef({ ...repository, ref }),
  });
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
  /** The items of the folder at `names`, or `undefined` when there is none. */
  const folderAt = async (names: readonly string[]) => {
    let items = await treeOf(commit.tree);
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
