import type { FileSystemAdapter } from '@erdmaker/core';

type Operation = 'readText' | 'list' | 'writeText' | 'remove';

/** An adapter whose calls a test can hold back and make fail (appendix I.2). */
export interface DeferredFileSystem extends FileSystemAdapter {
  /** Calls on paths starting with `prefix` (all calls for `''`) wait until `release(prefix)`. */
  hold(prefix: string): void;
  /** Lets the held calls under `prefix` and later ones go on. */
  release(prefix: string): void;
  /** How many calls are waiting. */
  waiting(): number;
  /** The next call of `operation` on a path starting with `prefix` rejects with `error`. */
  failNext(operation: Operation, prefix: string, error: unknown): void;
}

/** Wraps an adapter (the core's `createMemoryFileSystem` in the tests). */
export function createDeferredFileSystem(
  inner: FileSystemAdapter,
): DeferredFileSystem {
  const gates = new Map<string, { promise: Promise<void>; open: () => void }>();
  const faults: { operation: Operation; prefix: string; error: unknown }[] = [];
  let waiting = 0;

  async function call<T>(
    operation: Operation,
    path: string,
    run: () => Promise<T>,
  ): Promise<T> {
    for (;;) {
      const gate = [...gates].find(([prefix]) => path.startsWith(prefix));
      if (gate === undefined) break;
      waiting += 1;
      await gate[1].promise;
      waiting -= 1;
    }
    const at = faults.findIndex(
      (fault) => fault.operation === operation && path.startsWith(fault.prefix),
    );
    if (at >= 0) throw faults.splice(at, 1)[0].error;
    return run();
  }

  return {
    readText: (path) => call('readText', path, () => inner.readText(path)),
    list: (path) => call('list', path, () => inner.list(path)),
    writeText: (path, text) =>
      call('writeText', path, () => inner.writeText(path, text)),
    remove: (path) => call('remove', path, () => inner.remove(path)),
    hold(prefix) {
      if (gates.has(prefix)) return;
      let open = () => undefined as void;
      const promise = new Promise<void>((resolve) => {
        open = resolve;
      });
      gates.set(prefix, { promise, open });
    },
    release(prefix) {
      gates.get(prefix)?.open();
      gates.delete(prefix);
    },
    waiting: () => waiting,
    failNext(operation, prefix, error) {
      faults.push({ operation, prefix, error });
    },
  };
}

/**
 * An adapter that, armed for one path, reads that file at once but gives the
 * text only when `go()` is called: the reader then holds what the file said
 * before any change made meanwhile (a read overtaken by the disk).
 */
export function createSnapshottingFileSystem(
  inner: FileSystemAdapter,
): FileSystemAdapter & { arm(path: string): void; go(): void } {
  let armed: string | undefined;
  let release: () => void = () => undefined;
  return {
    readText: async (path) => {
      if (path !== armed) return inner.readText(path);
      armed = undefined;
      const before = await inner.readText(path);
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return before;
    },
    list: (path) => inner.list(path),
    writeText: (path, text) => inner.writeText(path, text),
    remove: (path) => inner.remove(path),
    arm(path) {
      armed = path;
    },
    go() {
      release();
    },
  };
}
