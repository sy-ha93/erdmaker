import type { FileSystemAdapter } from '@erdmaker/core';

export type Operation = 'readText' | 'list' | 'writeText' | 'remove';

/** An adapter whose calls a test can hold back and make fail (appendix I.2). */
export interface DeferredFileSystem extends FileSystemAdapter {
  /**
   * Calls on paths starting with `prefix` (all calls for `''`) wait until
   * `release(prefix)`; with `operation`, only the calls of that operation
   * (then `release(prefix, operation)`).
   */
  hold(prefix: string, operation?: Operation): void;
  /** Lets the held calls under `prefix` (of `operation`, if given) and later ones go on. */
  release(prefix: string, operation?: Operation): void;
  /** Every call once its hold lifted, as `<operation> <path>`, in order; one made to fail included. */
  readonly log: string[];
  /** How many calls are waiting. */
  waiting(): number;
  /** The next call of `operation` on a path starting with `prefix` rejects with `error`. */
  failNext(operation: Operation, prefix: string, error: unknown): void;
}

/** Wraps an adapter (the core's `createMemoryFileSystem` in the tests). */
export function createDeferredFileSystem(
  inner: FileSystemAdapter,
): DeferredFileSystem {
  const gates = new Map<
    string,
    {
      prefix: string;
      operation?: Operation;
      promise: Promise<void>;
      open: () => void;
    }
  >();
  const faults: { operation: Operation; prefix: string; error: unknown }[] = [];
  const log: string[] = [];
  let waiting = 0;
  const gateKey = (prefix: string, operation?: Operation) =>
    `${operation ?? '*'} ${prefix}`;

  async function call<T>(
    operation: Operation,
    path: string,
    run: () => Promise<T>,
  ): Promise<T> {
    for (;;) {
      const gate = [...gates.values()].find(
        (item) =>
          path.startsWith(item.prefix) &&
          (item.operation === undefined || item.operation === operation),
      );
      if (gate === undefined) break;
      waiting += 1;
      await gate.promise;
      waiting -= 1;
    }
    const at = faults.findIndex(
      (fault) => fault.operation === operation && path.startsWith(fault.prefix),
    );
    log.push(`${operation} ${path}`);
    if (at >= 0) throw faults.splice(at, 1)[0].error;
    return run();
  }

  return {
    readText: (path) => call('readText', path, () => inner.readText(path)),
    list: (path) => call('list', path, () => inner.list(path)),
    writeText: (path, text) =>
      call('writeText', path, () => inner.writeText(path, text)),
    remove: (path) => call('remove', path, () => inner.remove(path)),
    hold(prefix, operation) {
      const key = gateKey(prefix, operation);
      if (gates.has(key)) return;
      let open = () => undefined as void;
      const promise = new Promise<void>((resolve) => {
        open = resolve;
      });
      gates.set(key, { prefix, operation, promise, open });
    },
    release(prefix, operation) {
      const key = gateKey(prefix, operation);
      gates.get(key)?.open();
      gates.delete(key);
    },
    log,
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
