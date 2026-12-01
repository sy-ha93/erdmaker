import type { FileEntry, FileSystemAdapter } from '@erdmaker/core';

/** The four adapter methods. */
export type Op = 'readText' | 'writeText' | 'list' | 'remove';

/** An adapter that counts its calls, per method and as a list of `op path`. */
export interface CountingFs extends FileSystemAdapter {
  readonly counts: Record<Op, number>;
  /** Every call in order, as `<op> <path>`. */
  readonly calls: readonly string[];
  /** Calls of all kinds. */
  total(): number;
}

/**
 * `inner` with every call counted before it is made. `inner` is always an
 * adapter of the built `@erdmaker/core` (see `memoryFs`).
 */
export function countingFs(inner: FileSystemAdapter): CountingFs {
  const counts: Record<Op, number> = {
    readText: 0,
    writeText: 0,
    list: 0,
    remove: 0,
  };
  const calls: string[] = [];
  const note = (op: Op, path: string) => {
    counts[op] += 1;
    calls.push(`${op} ${path}`);
  };
  return {
    counts,
    calls,
    total: () => calls.length,
    async readText(path) {
      note('readText', path);
      return inner.readText(path);
    },
    async writeText(path, text) {
      note('writeText', path);
      return inner.writeText(path, text);
    },
    async list(dir) {
      note('list', dir);
      return inner.list(dir);
    },
    async remove(path) {
      note('remove', path);
      return inner.remove(path);
    },
  };
}

/**
 * A counting adapter whose `readText` and `list` throw: a call that must not
 * touch the files (input checks come before any read, FR-11) fails loudly.
 */
export function forbiddenFs(inner: FileSystemAdapter): CountingFs {
  const refuse: FileSystemAdapter = {
    ...inner,
    readText: (path) =>
      Promise.reject(new Error(`readText is forbidden here: ${path}`)),
    list: (dir) => Promise.reject(new Error(`list is forbidden here: ${dir}`)),
  };
  return countingFs(refuse);
}

/** `inner` with every listing in reverse order: nothing may lean on it. */
export function reversedFs(inner: FileSystemAdapter): FileSystemAdapter {
  return {
    readText: (path) => inner.readText(path),
    writeText: (path, text) => inner.writeText(path, text),
    remove: (path) => inner.remove(path),
    async list(dir) {
      return (await inner.list(dir)).reverse();
    },
  };
}

/**
 * `inner` whose listing of `dir` also holds `{ name: 42, kind: 'file' }`:
 * the adapter gives back a strange value and refuses nothing (plan 2.24).
 * On `entities` of a model, `findModels` and `listReservedFiles` still end
 * and `loadModel` and `validateProject` throw a `TypeError`.
 */
export function malformedListFs(
  inner: FileSystemAdapter,
  dir: string,
): FileSystemAdapter {
  return {
    readText: (path) => inner.readText(path),
    writeText: (path, text) => inner.writeText(path, text),
    remove: (path) => inner.remove(path),
    async list(at) {
      const entries = await inner.list(at);
      if (at !== dir) return entries;
      return [...entries, { name: 42, kind: 'file' } as unknown as FileEntry];
    },
  };
}
