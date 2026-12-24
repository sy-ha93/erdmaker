import { createMemoryFileSystem, type FileSystemAdapter } from '@erdmaker/core';
import { afterEach, describe, expect, test } from 'vitest';
import { tinyModel, under } from '../testing/example';
import {
  fakeHandle,
  setUpController,
  type Harness,
} from '../testing/controller';
import type { RootState } from '../fs/probe';
import { createMemoryKeyValueStore } from './kv';
import { FOLDER_KEY } from './memory';

let harness: Harness | undefined;
afterEach(() => {
  harness?.tearDown();
  harness = undefined;
});
const nest = (k: number, f: () => void) => {
  if (k === 0) f();
  else queueMicrotask(() => nest(k - 1, f));
};
/** Adapter failing every call under `prefix` while `on()` is true. */
function failing(
  inner: FileSystemAdapter,
  prefix: string,
  on: () => boolean,
): FileSystemAdapter {
  const bad = (p: string) => on() && p.startsWith(prefix);
  return {
    readText: (p) =>
      bad(p) ? Promise.reject(new Error('busy')) : inner.readText(p),
    list: (p) => (bad(p) ? Promise.reject(new Error('busy')) : inner.list(p)),
    writeText: (p, t) => inner.writeText(p, t),
    remove: (p) => inner.remove(p),
  };
}

describe('세대의 틈 (단계 3·4 고침 리뷰)', () => {
  for (let n = 0; n < 12; n++) {
    test(`N1.${n}: switch whose read ends Lost; example opened n microtasks after its last check: no folder-lost on the example`, async () => {
      let armed = false;
      const h: Harness = (harness = setUpController({
        example: tinyModel('ex'),
        files: {
          probeRoot: () => {
            if (armed) {
              armed = false;
              nest(n, () => void h.store.getState().openExample());
              return Promise.resolve<RootState>('missing');
            }
            return Promise.resolve<RootState>('alive');
          },
        },
      }));
      const root = fakeHandle('p');
      let bOn = false;
      h.adapters.set(
        root,
        failing(
          createMemoryFileSystem({
            ...under('a', tinyModel('a')),
            ...under('b', tinyModel('b')),
          }),
          'b',
          () => bOn,
        ),
      );
      await h.openPicked(root);
      bOn = true;
      armed = true;
      await h.store.getState().selectModel('b');
      await h.settle();
      const s = h.store.getState();
      expect(s.folder?.name).toBe('example-shop');
      expect(s.status).toBe('ready');
      expect(s.notices.map((x) => x.kind)).not.toContain('folder-lost');
      expect(s.watch).toBe('observer');
    });
  }

  for (let n = 0; n < 12; n++) {
    test(`N2.${n}: first open Lost (missing); example opened n microtasks after the last check: example stays open`, async () => {
      let armed = false;
      const h: Harness = (harness = setUpController({
        example: tinyModel('ex'),
        files: {
          probeRoot: () => {
            if (armed) {
              armed = false;
              nest(n, () => void h.store.getState().openExample());
              return Promise.resolve<RootState>('missing');
            }
            return Promise.resolve<RootState>('alive');
          },
        },
      }));
      const root = fakeHandle('p');
      h.adapters.set(
        root,
        failing(
          createMemoryFileSystem(under('a', tinyModel('a'))),
          '',
          () => true,
        ),
      );
      armed = true;
      h.picks.push(root);
      await h.store.getState().openFolder();
      await h.settle();
      const s = h.store.getState();
      expect(s.folder?.name).toBe('example-shop');
      expect(s.status).toBe('ready');
      expect(s.remembered).toBeNull();
      expect(s.model).toBe('');
    });
  }

  for (let n = 0; n < 12; n++) {
    test(`N3.${n}: switch fails twice; a model-less example opened n microtasks after the last check: no reload-error band on it`, async () => {
      let probes = 0;
      let armed = false;
      const h: Harness = (harness = setUpController({
        example: { 'readme.txt': 'x' },
        files: {
          probeRoot: () => {
            if (armed && ++probes === 2) {
              armed = false;
              nest(n, () => void h.store.getState().openExample());
            }
            return Promise.resolve<RootState>('alive');
          },
        },
      }));
      const root = fakeHandle('p');
      let bOn = false;
      h.adapters.set(
        root,
        failing(
          createMemoryFileSystem({
            ...under('a', tinyModel('a')),
            ...under('b', tinyModel('b')),
          }),
          'b',
          () => bOn,
        ),
      );
      await h.openPicked(root);
      bOn = true;
      armed = true;
      const sw = h.store.getState().selectModel('b');
      await h.settle();
      await sw;
      const s = h.store.getState();
      expect(s.folder?.name).toBe('example-shop');
      expect(s.status).toBe('no-model');
      expect(s.notices.map((x) => x.kind)).not.toContain('reload-error');
    });
  }

  test('N4: whenIdle waits for the current folder memory write queued behind an older folder put', async () => {
    const base = createMemoryKeyValueStore();
    let hold: (() => void) | undefined;
    let hang = false;
    const kv = {
      get: (k: string) => base.get(k),
      put: (k: string, v: unknown) =>
        hang
          ? new Promise<boolean>((r) => {
              hang = false;
              hold = () => {
                void base.put(k, v).then(r);
              };
            })
          : base.put(k, v),
    };
    const h = (harness = setUpController({ kv }));
    const a = fakeHandle('A');
    h.adapters.set(a, createMemoryFileSystem(under('a', tinyModel('a'))));
    const b = fakeHandle('B');
    h.adapters.set(b, createMemoryFileSystem(under('b', tinyModel('b'))));
    await h.openPicked(a);
    h.store.getState().setRightPanelWidth(400);
    hang = true;
    await h.clock.advance(500); // A's write starts and is held
    expect(hold).toBeDefined();
    await h.openPicked(b);
    h.store.getState().setRightPanelWidth(500);
    let idle = false;
    void h.controller.whenIdle().then(() => {
      idle = true;
    });
    for (let i = 0; i < 20 && !idle; i++) await h.clock.advance(100);
    expect(idle).toBe(true); // R2: the old put must not hold whenIdle
    // ...but once idle, the current folder's memory must be written (appendix I.1)
    const bState = (await base.get('state')) as
      { lastModel?: string } | undefined;
    expect(bState?.lastModel).toBe('b');
    hold!();
    await h.settle();
  });
});

/** The unhandled rejections told while `work` runs. */
async function unhandledDuring(work: () => Promise<void>): Promise<unknown[]> {
  const seen: unknown[] = [];
  const listen = (reason: unknown) => seen.push(reason);
  process.on('unhandledRejection', listen);
  try {
    await work();
    // Unhandled rejections are told after a turn of the event loop.
    await new Promise((resolve) => setTimeout(resolve, 0));
  } finally {
    process.off('unhandledRejection', listen);
  }
  return seen;
}

const kinds = (h: Harness) => h.store.getState().notices.map((n) => n.kind);

describe('거부와 옛 세대의 실패 (단계 3·4 고침 리뷰)', () => {
  test('F13: a refused picker opens nothing and shows no band', async () => {
    const h = (harness = setUpController({
      files: { pickFolder: () => Promise.reject(new Error('picker broke')) },
    }));
    await h.store.getState().openFolder();
    await h.settle();
    expect(h.store.getState().status).toBe('start');
    expect(h.store.getState().notices).toEqual([]);
  });

  test('F14: a refused drop is a drop of no folder, with no band', async () => {
    const h = (harness = setUpController({
      files: { folderFromDrop: () => Promise.reject(new Error('drop broke')) },
    }));
    await h.store.getState().openDropped([]);
    await h.settle();
    expect(h.store.getState().status).toBe('start');
    expect(h.store.getState().dropRefused).toBe(true);
    expect(h.store.getState().notices).toEqual([]);
  });

  test('F15: a refused permission request on a lost folder keeps only its band', async () => {
    const h = (harness = setUpController({
      files: {
        requestReadAccess: () => Promise.reject(new Error('request broke')),
      },
    }));
    const root = fakeHandle('p');
    h.adapters.set(root, createMemoryFileSystem(under('a', tinyModel('a'))));
    await h.openPicked(root);
    h.watchOf(root).deps.onLost?.('denied');
    await h.store.getState().reopenLost();
    await h.settle();
    expect(kinds(h)).toEqual(['folder-lost']);
    expect(h.store.getState().model).toBe('a');
  });

  test('F17: an opening that fails in an unforeseen way is model-error with the band', async () => {
    const h = (harness = setUpController());
    // No adapter for it: making the file access throws.
    h.picks.push(fakeHandle('p'));
    await h.store.getState().openFolder();
    await h.settle();
    expect(h.store.getState().status).toBe('model-error');
    expect(h.store.getState().notices).toEqual([
      { kind: 'reload-error', reason: 'No adapter for p' },
    ]);
  });

  test('F29: a granted remembered folder that fails in an unforeseen way leaves no unhandled rejection', async () => {
    const root = fakeHandle('shop');
    const h = (harness = setUpController({
      kv: createMemoryKeyValueStore({
        [FOLDER_KEY]: { kind: 'picked', name: 'shop', handle: root },
      }),
    }));
    h.access.set(root, 'prompt');
    await h.controller.start();
    await h.settle();
    h.access.set(root, 'granted');
    const seen = await unhandledDuring(async () => {
      await h.store.getState().reopenRemembered();
      await h.settle();
    });
    expect(seen).toEqual([]);
    expect(h.store.getState().status).toBe('model-error');
    expect(kinds(h)).toEqual(['reload-error']);
  });

  for (let n = 0; n < 12; n++) {
    test(`F26.${n}: a model list refused twice at opening, the example opened n microtasks after the last check: nothing written on it`, async () => {
      let probes = 0;
      let armed = true;
      const h: Harness = (harness = setUpController({
        example: tinyModel('ex'),
        files: {
          probeRoot: () => {
            if (armed && ++probes === 2) {
              armed = false;
              nest(n, () => void h.store.getState().openExample());
            }
            return Promise.resolve<RootState>('alive');
          },
        },
      }));
      const root = fakeHandle('p');
      h.adapters.set(
        root,
        failing(
          createMemoryFileSystem(under('a', tinyModel('a'))),
          '',
          () => true,
        ),
      );
      const shown: string[] = [];
      const unsubscribe = h.store.subscribe((state) => {
        if (state.folder?.name !== 'example-shop') return;
        shown.push(state.status, ...state.notices.map((x) => x.kind));
      });
      h.picks.push(root);
      void h.store.getState().openFolder();
      // The picker answers before the work is tracked.
      await h.clock.flush();
      await h.settle();
      unsubscribe();
      expect(probes).toBe(2);
      expect(shown).not.toContain('reload-error');
      expect(shown).not.toContain('model-error');
      const s = h.store.getState();
      expect(s.folder?.name).toBe('example-shop');
      expect(s.status).toBe('ready');
      expect(s.notices).toEqual([]);
    });
  }

  test('F27: an older example that fails after a folder was opened leaves that folder open', async () => {
    let fail!: (error: Error) => void;
    const h = (harness = setUpController({
      fetchExample: () =>
        new Promise((_resolve, reject) => {
          fail = reject;
        }),
    }));
    const opening = h.store.getState().openExample();
    const root = fakeHandle('p');
    h.adapters.set(root, createMemoryFileSystem(under('a', tinyModel('a'))));
    await h.openPicked(root);
    fail(new Error('offline'));
    await opening;
    await h.settle();
    const s = h.store.getState();
    expect(s.status).toBe('ready');
    expect(s.folder?.name).toBe('p');
    expect(s.exampleError).toBeNull();
  });

  for (let n = 0; n < 16; n++) {
    test(`failed.${n}: an action failing in an unforeseen way after the example began n microtasks before writes no band on it`, async () => {
      const h: Harness = (harness = setUpController({
        example: tinyModel('ex'),
      }));
      const root = fakeHandle('p');
      h.adapters.set(
        root,
        createMemoryFileSystem({
          ...under('a', tinyModel('a')),
          ...under('b', tinyModel('b')),
        }),
      );
      await h.openPicked(root);
      const history = (
        h.win as unknown as {
          history: { replaceState: (...args: unknown[]) => void };
        }
      ).history;
      const replace = history.replaceState;
      history.replaceState = () => {
        history.replaceState = replace;
        nest(n, () => void h.store.getState().openExample());
        throw new Error('address refused');
      };
      // What the example's folder ever showed, not only at the end.
      const shown: string[] = [];
      const unsubscribe = h.store.subscribe((state) => {
        if (state.folder?.name !== 'example-shop') return;
        shown.push(state.status, ...state.notices.map((x) => x.kind));
      });
      await h.store.getState().selectModel('b');
      await h.settle();
      unsubscribe();
      expect(shown).not.toContain('reload-error');
      expect(shown).not.toContain('model-error');
      const s = h.store.getState();
      expect(history.replaceState).toBe(replace);
      expect(s.folder?.name).toBe('example-shop');
      expect(s.status).toBe('ready');
      expect(s.notices).toEqual([]);
    });
  }
});

describe('늦게 풀린 여는 길 (단계 5 리뷰)', () => {
  test('a drop that resolves after the example was opened does not replace it (R2)', async () => {
    let resolveDrop: (handle: FileSystemDirectoryHandle) => void = () =>
      undefined;
    const dropped = fakeHandle('dropped');
    const h = (harness = setUpController({
      example: tinyModel('ex'),
      files: {
        folderFromDrop: () =>
          new Promise<FileSystemDirectoryHandle>((resolve) => {
            resolveDrop = resolve;
          }),
      },
    }));
    h.adapters.set(dropped, createMemoryFileSystem(tinyModel('dd')));
    const dropping = h.store
      .getState()
      .openDropped([] as unknown as DataTransferItem[]);
    await h.store.getState().openExample();
    await h.settle();
    expect(h.store.getState().folder?.name).toBe('example-shop');
    resolveDrop(dropped);
    await dropping;
    await h.settle();
    expect(h.store.getState().folder?.name).toBe('example-shop');
  });

  test('an OPFS folder found after the example was opened does not replace it', async () => {
    let resolveOpfs: (handle: FileSystemDirectoryHandle) => void = () =>
      undefined;
    const mine = fakeHandle('mine');
    const h = (harness = setUpController({
      example: tinyModel('ex'),
      files: {
        openOpfs: () =>
          new Promise<FileSystemDirectoryHandle>((resolve) => {
            resolveOpfs = resolve;
          }),
      },
    }));
    h.adapters.set(mine, createMemoryFileSystem(tinyModel('mm')));
    const opening = h.controller.openOpfsFolder('mine');
    await h.store.getState().openExample();
    await h.settle();
    resolveOpfs(mine);
    await opening;
    await h.settle();
    expect(h.store.getState().folder).toEqual({
      kind: 'opfs',
      name: 'example-shop',
    });
  });
});

describe('늦게 풀린 권한 (마지막 Codex 리뷰)', () => {
  /** A remembered picked folder A whose permission request waits for `grant()`. */
  async function askingForA() {
    let grant: (access: 'granted') => void = () => undefined;
    const a = fakeHandle('A');
    const h = (harness = setUpController({
      kv: createMemoryKeyValueStore({
        [FOLDER_KEY]: { kind: 'picked', name: 'A', handle: a },
      }),
      files: {
        requestReadAccess: () =>
          new Promise((resolve) => {
            grant = resolve;
          }),
      },
    }));
    h.adapters.set(a, createMemoryFileSystem(under('a', tinyModel('a'))));
    h.access.set(a, 'prompt');
    await h.controller.start();
    await h.settle();
    expect(h.store.getState().remembered).toMatchObject({ access: 'prompt' });
    const asking = h.store.getState().reopenRemembered();
    return { h, asking, grant: () => grant('granted') };
  }

  test('state 4: a grant for A that comes after B was opened does not open A', async () => {
    const { h, asking, grant } = await askingForA();
    const b = fakeHandle('B');
    h.adapters.set(b, createMemoryFileSystem(under('b', tinyModel('b'))));
    await h.openPicked(b);
    const generation = h.store.getState().generation;
    grant();
    await asking;
    await h.settle();
    expect(h.store.getState()).toMatchObject({
      folder: { kind: 'picked', name: 'B' },
      model: 'b',
      generation,
    });
    expect(await h.kv.get(FOLDER_KEY)).toMatchObject({ name: 'B' });
  });

  test('state 4: a grant that comes after dispose opens nothing', async () => {
    const { h, asking, grant } = await askingForA();
    h.controller.dispose();
    grant();
    await asking;
    await h.clock.flush();
    expect(h.store.getState()).toMatchObject({ status: 'start', folder: null });
    expect(h.watches).toEqual([]);
  });
});
