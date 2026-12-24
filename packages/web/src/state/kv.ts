/**
 * Where the app keeps what it remembers (appendix C). The browser's store is
 * `createIdbKeyValueStore` in `src/fs/idb.ts`; tests give the memory one.
 */
export interface KeyValueStore {
  /** The value under `key`, or `undefined` when there is none. */
  get(key: string): Promise<unknown>;
  /** `false` when it could not be kept: what was there may still be. */
  put(key: string, value: unknown): Promise<boolean>;
}

/**
 * A store over a `Map`. Values are kept as given, not cloned: a test's fake
 * folder handle must come back as the same object, as a real handle comes
 * back from IndexedDB as a working handle.
 */
export function createMemoryKeyValueStore(
  entries: Readonly<Record<string, unknown>> = {},
): KeyValueStore {
  const values = new Map<string, unknown>(Object.entries(entries));
  return {
    get: (key) => Promise.resolve(values.get(key)),
    put: (key, value) => {
      values.set(key, value);
      return Promise.resolve(true);
    },
  };
}
