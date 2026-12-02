import { describe, expect, test } from 'vitest';
import { createIdbKeyValueStore } from './idb';

type OpenOutcome = 'success' | 'error' | 'blocked' | 'throws';

interface FakeOptions {
  open?: OpenOutcome;
  /** `database.transaction` throws, as on a closed database. */
  closed?: boolean;
  /** The `get` request fails. */
  getFails?: boolean;
  /** The write transaction aborts instead of completing. */
  abortWrites?: boolean;
}

/** Fires a request's or transaction's handler after the caller has set it. */
const later = (fire: () => void) => {
  setTimeout(fire, 0);
};

/**
 * Just enough of `IDBFactory` for the store: one database whose object
 * stores are maps. Values that cannot be cloned (functions) make `put`
 * throw `DataCloneError`, as the browser's structured clone does.
 */
function fakeFactory(options: FakeOptions = {}) {
  const stores = new Map<string, Map<string, unknown>>();
  const log: string[] = [];
  const database = {
    objectStoreNames: { contains: (name: string) => stores.has(name) },
    createObjectStore: (name: string) => {
      log.push(`create ${name}`);
      stores.set(name, new Map());
    },
    transaction: (name: string, mode: string) => {
      if (options.closed) {
        throw new DOMException('The database is closed.', 'InvalidStateError');
      }
      const store = stores.get(name);
      if (store === undefined) throw new DOMException('x', 'NotFoundError');
      const transaction: Record<string, unknown> = {
        objectStore: () => ({
          get: (key: string) => {
            const request: Record<string, unknown> = {};
            later(() => {
              if (options.getFails) {
                (request.onerror as () => void)();
              } else {
                request.result = store.get(key);
                (request.onsuccess as () => void)();
              }
            });
            return request;
          },
          put: (value: unknown, key: string) => {
            if (mode !== 'readwrite')
              throw new DOMException('x', 'ReadOnlyError');
            if (typeof value === 'function') {
              throw new DOMException('cannot clone', 'DataCloneError');
            }
            later(() => {
              if (options.abortWrites) {
                (transaction.onabort as () => void)();
              } else {
                store.set(key, value);
                (transaction.oncomplete as () => void)();
              }
            });
          },
        }),
      };
      return transaction;
    },
  };
  const factory = {
    open: (name: string, version: number) => {
      log.push(`open ${name} ${version}`);
      if (options.open === 'throws') {
        throw new DOMException('not allowed', 'SecurityError');
      }
      const request: Record<string, unknown> = { result: database };
      later(() => {
        switch (options.open ?? 'success') {
          case 'success':
            if (!database.objectStoreNames.contains('kv')) {
              (request.onupgradeneeded as () => void)();
            }
            (request.onsuccess as () => void)();
            break;
          case 'error':
            (request.onerror as () => void)();
            break;
          case 'blocked':
            (request.onblocked as () => void)();
            break;
        }
      });
      return request;
    },
  };
  return { factory: factory as unknown as IDBFactory, log, stores };
}

describe('IndexedDB의 기억', () => {
  test('keeps values in the store kv of the database erdmaker version 1, opened once', async () => {
    const fake = fakeFactory();
    const kv = createIdbKeyValueStore(fake.factory);
    await expect(kv.get('folder')).resolves.toBeUndefined();
    await kv.put('folder', { kind: 'opfs', name: 'example-shop' });
    await expect(kv.get('folder')).resolves.toEqual({
      kind: 'opfs',
      name: 'example-shop',
    });
    expect(fake.log).toEqual(['open erdmaker 1', 'create kv']);
  });

  test.each<[string, Parameters<typeof createIdbKeyValueStore>[0]]>([
    ['no factory', undefined],
    ['open throws', fakeFactory({ open: 'throws' }).factory],
    ['open fails', fakeFactory({ open: 'error' }).factory],
    ['open is blocked', fakeFactory({ open: 'blocked' }).factory],
    ['the database is closed', fakeFactory({ closed: true }).factory],
  ])(
    'without a usable database (%s) it runs without memory and never rejects',
    async (_, factory) => {
      const kv = createIdbKeyValueStore(factory);
      await expect(kv.put('state', { version: 1 })).resolves.toBeUndefined();
      await expect(kv.get('state')).resolves.toBeUndefined();
    },
  );

  test('a value that cannot be cloned is not kept and does not reject', async () => {
    const fake = fakeFactory();
    const kv = createIdbKeyValueStore(fake.factory);
    await expect(kv.put('state', () => undefined)).resolves.toBeUndefined();
    await expect(kv.get('state')).resolves.toBeUndefined();
  });

  test('a failed read is undefined and an aborted write resolves', async () => {
    const reads = createIdbKeyValueStore(
      fakeFactory({ getFails: true }).factory,
    );
    await expect(reads.get('folder')).resolves.toBeUndefined();
    const writes = fakeFactory({ abortWrites: true });
    const kv = createIdbKeyValueStore(writes.factory);
    await expect(kv.put('folder', { kind: 'opfs' })).resolves.toBeUndefined();
    expect(writes.stores.get('kv')?.size).toBe(0);
  });
});
