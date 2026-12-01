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

/** A write the test holds back until it lets it go. */
export interface Gate {
  /** Settles when the held write has been asked for. */
  reached: Promise<void>;
  /** Lets the held write go on. */
  release(): void;
}

/** An adapter whose `writeText` of a gated path waits for the test. */
export interface GatedFs extends CountingFs {
  /** Holds the next `writeText` of `path` until `release()`. */
  gate(path: string): Gate;
}

/**
 * A counting adapter over `inner` whose next `writeText` of a gated path
 * waits until the test releases it (FR-14 "함께 쓰는 대기열").
 */
export function gatedFs(inner: FileSystemAdapter): GatedFs {
  const gates = new Map<string, { reach(): void; released: Promise<void> }>();
  const counted = countingFs({
    ...inner,
    readText: (path) => inner.readText(path),
    list: (dir) => inner.list(dir),
    remove: (path) => inner.remove(path),
    async writeText(path, text) {
      const gate = gates.get(path);
      if (gate !== undefined) {
        gates.delete(path);
        gate.reach();
        await gate.released;
      }
      return inner.writeText(path, text);
    },
  });
  return Object.assign(counted, {
    gate(path: string): Gate {
      let reach = () => {};
      let release = () => {};
      const reached = new Promise<void>((resolve) => {
        reach = resolve;
      });
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      gates.set(path, { reach, released });
      return { reached, release };
    },
  });
}

/** An adapter whose `writeText` and `remove` fail on the paths switched on. */
export interface FaultyFs extends CountingFs {
  /** Paths whose `writeText` rejects with `EACCES`. */
  readonly failWrite: Set<string>;
  /** Paths whose `remove` rejects with `EACCES`. */
  readonly failRemove: Set<string>;
}

/** The error the Node adapter passes on for a permission failure. */
export const deniedError = (op: string, path: string): Error =>
  Object.assign(new Error(`EACCES: permission denied, ${op} '${path}'`), {
    code: 'EACCES',
  });

/** A counting adapter over `inner` with per-path write and remove faults. */
export function faultyFs(inner: FileSystemAdapter): FaultyFs {
  const failWrite = new Set<string>();
  const failRemove = new Set<string>();
  const counted = countingFs({
    readText: (path) => inner.readText(path),
    list: (dir) => inner.list(dir),
    async writeText(path, text) {
      if (failWrite.has(path)) throw deniedError('open', path);
      return inner.writeText(path, text);
    },
    async remove(path) {
      if (failRemove.has(path)) throw deniedError('unlink', path);
      return inner.remove(path);
    },
  });
  return Object.assign(counted, { failWrite, failRemove });
}

/** A file that appears in `inner` just before a given adapter call. */
export interface Stray {
  /** The call it appears before: `<op> <path>` and which of those calls (1 for the first). */
  before: string;
  nth: number;
  path: string;
  text: string;
}

/**
 * A counting adapter over `inner` where `stray.path` is written into
 * `inner` right before the `nth` call `stray.before`: a file someone else
 * put there after the server read the model.
 */
export function strayFs(inner: FileSystemAdapter, stray: Stray): CountingFs {
  let seen = 0;
  const watch = async (call: string) => {
    if (call !== stray.before) return;
    seen += 1;
    if (seen === stray.nth) await inner.writeText(stray.path, stray.text);
  };
  return countingFs({
    async readText(path) {
      await watch(`readText ${path}`);
      return inner.readText(path);
    },
    async list(dir) {
      await watch(`list ${dir}`);
      return inner.list(dir);
    },
    writeText: (path, text) => inner.writeText(path, text),
    remove: (path) => inner.remove(path),
  });
}
