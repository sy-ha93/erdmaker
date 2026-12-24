import type { KeyValueStore } from '../state/kv';

const DATABASE = 'erdmaker';
const VERSION = 1;
const STORE = 'kv';

/** A request's result, or `undefined` when it fails. */
function settle<T>(request: IDBRequest<T>): Promise<T | undefined> {
  return new Promise((resolve) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(undefined);
  });
}

/**
 * The remembered values in IndexedDB: database `erdmaker` version 1, object
 * store `kv` with text keys (appendix C, decision 4). Without IndexedDB (no
 * factory, opening refused or blocked) the app runs without memory: `get`
 * gives `undefined` and `put` gives `false`. Neither ever rejects.
 */
export function createIdbKeyValueStore(
  factory: IDBFactory | undefined = globalThis.indexedDB,
): KeyValueStore {
  let opened: Promise<IDBDatabase | undefined> | undefined;
  const open = () => {
    opened ??= new Promise((resolve) => {
      if (factory === undefined) {
        resolve(undefined);
        return;
      }
      let request: IDBOpenDBRequest;
      try {
        request = factory.open(DATABASE, VERSION);
      } catch {
        resolve(undefined);
        return;
      }
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE)) {
          request.result.createObjectStore(STORE);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(undefined);
      request.onblocked = () => resolve(undefined);
    });
    return opened;
  };

  return {
    async get(key) {
      const database = await open();
      if (database === undefined) return undefined;
      try {
        const store = database
          .transaction(STORE, 'readonly')
          .objectStore(STORE);
        return await settle(store.get(key));
      } catch {
        return undefined;
      }
    },
    async put(key, value) {
      const database = await open();
      if (database === undefined) return false;
      try {
        const transaction = database.transaction(STORE, 'readwrite');
        transaction.objectStore(STORE).put(value, key);
        return await new Promise<boolean>((resolve) => {
          transaction.oncomplete = () => resolve(true);
          transaction.onerror = () => resolve(false);
          transaction.onabort = () => resolve(false);
        });
      } catch {
        // A value that cannot be cloned or a closed database: not remembered.
        return false;
      }
    },
  };
}
