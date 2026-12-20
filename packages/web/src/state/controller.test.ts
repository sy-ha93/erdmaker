import { afterEach, describe, expect, test } from 'vitest';
import { createMemoryFileSystem } from '@erdmaker/core';
import { createDeferredFileSystem } from '../testing/deferred-fs';
import { folderFromDrop } from '../fs/open';
import { createFakeFolder } from '../fs/testing/fake-handle';
import { SCAN_INTERVAL, watchFolder } from '../fs/watch';
import {
  addFolder,
  fakeHandle,
  setUpController,
  type Harness,
} from '../testing/controller';
import {
  example,
  lines,
  replaceIn,
  tinyModel,
  under,
} from '../testing/example';
import { createMemoryKeyValueStore } from './kv';
import { FOLDER_KEY, STATE_KEY, type RememberedState } from './memory';

let harness: Harness | undefined;
const setUp = (...args: Parameters<typeof setUpController>) => {
  harness = setUpController(...args);
  return harness;
};
afterEach(() => {
  harness?.tearDown();
  harness = undefined;
});

const kinds = (h: Harness) => h.store.getState().notices.map((n) => n.kind);

describe('AC-22 열기와 읽기', () => {
  test('AC-22: opening the example reads the model shop, ready, with its default tab', async () => {
    const h = setUp({ example: example() });
    await h.store.getState().openExample();
    await h.settle();
    const state = h.store.getState();
    expect(state.status).toBe('ready');
    expect(state.folder).toEqual({ kind: 'opfs', name: 'example-shop' });
    expect(state.model).toBe('');
    expect(state.loaded?.model.manifest?.data.id).toBe('shop');
    expect(state.models).toEqual([{ dir: '', name: '쇼핑몰' }]);
    expect(state.tabs).toEqual(['catalog']);
    expect(state.activeTab).toBe('catalog');
    expect(state.issues).toEqual({ errors: 0, warnings: 0 });
    expect(state.watch).toBe('observer');
    expect(state.generation).toEqual({ folder: 1, model: 1 });
  });

  test('AC-22: a folder with no model and a living root is the no-model screen, still watched', async () => {
    const h = setUp();
    const { root } = addFolder(h, 'empty', { 'notes.txt': 'x' });
    await h.openPicked(root);
    expect(h.store.getState().status).toBe('no-model');
    expect(h.store.getState().folder).toEqual({
      kind: 'picked',
      name: 'empty',
    });
    expect(h.watchOf(root).stopped).toBe(false);
    expect(kinds(h)).toEqual([]);
  });

  test('AC-22: a folder with no model whose root is gone goes back to the start screen (P-09)', async () => {
    const h = setUp();
    const { root } = addFolder(h, 'gone', {});
    h.probes.set(root, 'missing');
    await h.openPicked(root);
    const state = h.store.getState();
    expect(state.status).toBe('start');
    expect(state.folder).toBeNull();
    expect(state.remembered).toMatchObject({ name: 'gone', access: 'missing' });
    expect(h.watches).toEqual([]);
  });

  test('AC-22: the first model in path order is chosen when nothing is remembered', async () => {
    const h = setUp();
    const { root } = addFolder(h, 'project', {
      ...under('b', tinyModel('b')),
      ...under('a', tinyModel('a')),
    });
    await h.openPicked(root);
    expect(h.store.getState().model).toBe('a');
    expect(h.store.getState().models).toEqual([
      { dir: 'a', name: 'a' },
      { dir: 'b' },
    ]);
  });

  test('AC-22: the remembered last model is chosen when it is still there', async () => {
    const root = fakeHandle('project');
    const kv = createMemoryKeyValueStore({
      [FOLDER_KEY]: { kind: 'picked', name: 'project', handle: root },
      [STATE_KEY]: {
        version: 1,
        lastModel: 'b',
        models: { a: { name: 'A', tabs: [] } },
      } satisfies RememberedState,
    });
    const h = setUp({ kv });
    h.adapters.set(
      root,
      createMemoryFileSystem({
        ...under('a', tinyModel('a')),
        ...under('b', tinyModel('b')),
      }),
    );
    await h.openPicked(root);
    expect(h.store.getState().model).toBe('b');
    expect(h.store.getState().models).toEqual([
      { dir: 'a', name: 'A' },
      { dir: 'b', name: 'b' },
    ]);
  });

  test('AC-22: a broken entity file is left out, the model still shows and the errors are counted', async () => {
    const files = replaceIn(
      example(),
      'entities/tag.yaml',
      'name: 태그\nphysical',
      'name: [태그\nphysical',
    );
    const h = setUp({ example: files });
    await h.store.getState().openExample();
    await h.settle();
    const state = h.store.getState();
    expect(state.status).toBe('ready');
    const ids = state.loaded?.model.entities.map((e) => e.data.id);
    expect(ids).not.toContain('tag');
    expect(ids).toHaveLength(9);
    expect(state.issues.errors).toBeGreaterThan(0);
    expect(
      state.loaded?.issues.some((i) => i.file === 'entities/tag.yaml'),
    ).toBe(true);
  });

  test('AC-22: a broken model.yaml is the model-error screen', async () => {
    const files = { ...example(), 'model.yaml': 'id: [shop\n' };
    const h = setUp({ example: files });
    await h.store.getState().openExample();
    await h.settle();
    const state = h.store.getState();
    expect(state.status).toBe('model-error');
    expect(state.loaded?.model.manifest).toBeUndefined();
    expect(state.issues.errors).toBeGreaterThan(0);
  });

  test('AC-22: a P02 inside the model is among its issues, after the others (P-13)', async () => {
    const h = setUp();
    const { root } = addFolder(h, 'project', {
      ...under('a', tinyModel('a')),
      ...under('a/inner', tinyModel('inner')),
      ...under('b', tinyModel('b')),
      ...under('b/inner', tinyModel('inner2')),
    });
    await h.openPicked(root);
    const issues = h.store.getState().loaded?.issues ?? [];
    expect(issues.map((i) => i.rule)).toEqual(['P02']);
    expect(issues[0].file).toBe('a/inner/model.yaml');
  });

  test('notation idef1x shows the notation notice', async () => {
    const h = setUp();
    const { root } = addFolder(
      h,
      'm',
      tinyModel('m', { manifest: 'notation: idef1x\n' }),
    );
    await h.openPicked(root);
    expect(h.store.getState().status).toBe('ready');
    expect(kinds(h)).toEqual(['notation']);
  });

  test('the example is copied again at each opening, its memory starting over', async () => {
    const h = setUp({ example: example() });
    await h.store.getState().openExample();
    await h.settle();
    h.store.getState().openTab('sales');
    await h.settle();
    expect(h.store.getState().tabs).toEqual(['catalog', 'sales']);
    await h.store.getState().openExample();
    await h.settle();
    expect(h.copies).toHaveLength(2);
    expect(h.store.getState().tabs).toEqual(['catalog']);
    expect(h.store.getState().generation.folder).toBe(2);
    const state = (await h.kv.get(STATE_KEY)) as RememberedState;
    expect(state.models[''].tabs).toEqual(['catalog']);
  });

  test('opening another folder drops the memory of the one before', async () => {
    const h = setUp();
    const a = addFolder(h, 'a', tinyModel('a'));
    const b = addFolder(h, 'b', tinyModel('b'));
    await h.openPicked(a.root);
    expect(
      ((await h.kv.get(STATE_KEY)) as RememberedState).models,
    ).toHaveProperty(['']);
    await h.openPicked(b.root);
    const state = (await h.kv.get(STATE_KEY)) as RememberedState;
    expect(state.models['']?.name).toBe('b');
    expect(await h.kv.get(FOLDER_KEY)).toMatchObject({
      kind: 'picked',
      name: 'b',
    });
  });

  test('picking the remembered folder again keeps its memory (P-08)', async () => {
    const h = setUp({ example: example() });
    const { root } = addFolder(h, 'shop', example());
    await h.openPicked(root);
    h.store.getState().openTab('sales');
    await h.settle();
    await h.openPicked(root);
    expect(h.store.getState().tabs).toEqual(['catalog', 'sales']);
    expect(h.store.getState().activeTab).toBe('sales');
  });

  test('a remembered OPFS folder opens at start with its tabs', async () => {
    const kv = createMemoryKeyValueStore({
      [FOLDER_KEY]: { kind: 'opfs', name: 'mine' },
      [STATE_KEY]: {
        version: 1,
        models: { '': { tabs: ['sales', '*'], activeTab: '*' } },
      },
    });
    const h = setUp({ kv });
    const { root } = addFolder(h, 'mine', example());
    h.opfs.set('mine', root);
    await h.controller.start();
    await h.settle();
    const state = h.store.getState();
    expect(state.status).toBe('ready');
    expect(state.folder).toEqual({ kind: 'opfs', name: 'mine' });
    expect(state.tabs).toEqual(['sales', '*']);
    expect(state.activeTab).toBe('*');
  });

  test('a remembered picked folder is asked about without a prompt: granted opens, prompt waits', async () => {
    const root = fakeHandle('shop');
    const kv = createMemoryKeyValueStore({
      [FOLDER_KEY]: { kind: 'picked', name: 'shop', handle: root },
    });
    const h = setUp({ kv });
    h.adapters.set(root, createMemoryFileSystem(example()));
    h.access.set(root, 'prompt');
    await h.controller.start();
    await h.settle();
    expect(h.store.getState().status).toBe('start');
    expect(h.store.getState().remembered).toMatchObject({
      name: 'shop',
      access: 'prompt',
    });
    h.access.set(root, 'granted');
    await h.store.getState().reopenRemembered();
    await h.settle();
    expect(h.store.getState().status).toBe('ready');
    expect(h.store.getState().folder).toEqual({ kind: 'picked', name: 'shop' });
  });

  test('a remembered picked folder that is gone or denied stays on the start screen', async () => {
    for (const [answer, access] of [
      ['missing', 'missing'],
      ['denied', 'denied'],
    ] as const) {
      const root = fakeHandle('shop');
      const kv = createMemoryKeyValueStore({
        [FOLDER_KEY]: { kind: 'picked', name: 'shop', handle: root },
      });
      const h = setUpController({ kv });
      h.adapters.set(root, createMemoryFileSystem(example()));
      h.probes.set(root, answer);
      await h.controller.start();
      await h.settle();
      expect(h.store.getState().status).toBe('start');
      expect(h.store.getState().remembered?.access).toBe(access);
      h.tearDown();
    }
  });

  test('closing the picker does nothing', async () => {
    const h = setUp();
    h.picks.push(null);
    await h.store.getState().openFolder();
    await h.settle();
    expect(h.store.getState().status).toBe('start');
    expect(h.store.getState().generation).toEqual({ folder: 0, model: 0 });
  });

  test('dropping only files opens nothing and asks for a folder (P-10)', async () => {
    const h = setUp();
    await h.store.getState().openDropped([]);
    await h.settle();
    expect(h.store.getState().status).toBe('start');
    expect(h.store.getState().dropRefused).toBe(true);
  });

  test('a dropped folder is opened as picked', async () => {
    const root = fakeHandle('dropped');
    const h = setUp({
      files: { folderFromDrop: () => Promise.resolve(root) },
    });
    h.adapters.set(root, createMemoryFileSystem(example()));
    await h.store.getState().openDropped([]);
    await h.settle();
    expect(h.store.getState().status).toBe('ready');
    expect(h.store.getState().folder).toEqual({
      kind: 'picked',
      name: 'dropped',
    });
    expect(await h.kv.get(FOLDER_KEY)).toMatchObject({
      kind: 'picked',
      handle: root,
    });
  });

  test('of dropped items, a dragged text is passed over and a file before the folder too (M32)', async () => {
    const trap = fakeHandle('text');
    const root = fakeHandle('dropped');
    const file = { kind: 'file', name: 'model.yaml' } as FileSystemHandle;
    const asked: string[] = [];
    const item = (kind: 'file' | 'string', handle: FileSystemHandle) =>
      ({
        kind,
        getAsFileSystemHandle: () => {
          asked.push(handle.name);
          return Promise.resolve(handle);
        },
      }) as unknown as DataTransferItem;
    // The controller's own file layer (`folderFromDrop` of src/fs/open.ts).
    const h = setUp({ files: { folderFromDrop } });
    h.adapters.set(root, createMemoryFileSystem(example()));
    h.adapters.set(trap, createMemoryFileSystem(example()));
    await h.store.getState().openDropped([item('file', file)]);
    await h.settle();
    expect(h.store.getState().status).toBe('start');
    expect(h.store.getState().dropRefused).toBe(true);
    await h.store
      .getState()
      .openDropped([
        item('string', trap),
        item('file', file),
        item('file', root),
      ]);
    await h.settle();
    expect(asked).toEqual(['model.yaml', 'model.yaml', 'dropped']);
    expect(h.store.getState().folder).toEqual({
      kind: 'picked',
      name: 'dropped',
    });
    expect(h.store.getState().dropRefused).toBe(false);
  });

  test('after dispose a signal reads nothing, and no timer or listener is left', async () => {
    const h = setUp({ example: example() });
    await h.store.getState().openExample();
    await h.settle();
    const watch = h.watchOf(h.opfs.get('example-shop')!);
    h.controller.dispose();
    watch.signal();
    await h.clock.advance(3_000);
    expect(h.store.getState().reloads).toBe(0);
    expect(watch.stopped).toBe(true);
    expect(h.clock.pending()).toBe(0);
    expect(h.doc.listeners() + h.win.listeners()).toBe(0);
  });
});

/** Starts `action` (not awaited: retries wait on the fake clock), then settles. */
async function run(h: Harness, action: () => Promise<void>) {
  const running = action();
  await h.clock.flush();
  await h.settle();
  await running;
}

/** Counts the unhandled rejections while `work` runs. */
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

describe('AC-22 열기와 읽기 (단계 4 리뷰)', () => {
  test('AC-22: the model list refused twice at opening is model-error with the band, and watched (R6)', async () => {
    const h = setUp();
    const { root, fs } = addFolder(h, 'p', under('a', tinyModel('a')));
    const deferred = createDeferredFileSystem(fs);
    h.adapters.set(root, deferred);
    deferred.failNext('list', '', new Error('changing'));
    deferred.failNext('list', '', new Error('changing'));
    h.picks.push(root);
    const seen = await unhandledDuring(() =>
      run(h, () => h.store.getState().openFolder()),
    );
    expect(seen).toEqual([]);
    const state = h.store.getState();
    expect(state.status).toBe('model-error');
    expect(state.notices).toEqual([
      { kind: 'reload-error', reason: 'changing' },
    ]);
    expect(state.watch).toBe('observer');
    // The next signal tries again and the model shows.
    h.watchOf(root).signal();
    await h.settle();
    expect(h.store.getState().status).toBe('ready');
    expect(h.store.getState().model).toBe('a');
    expect(h.store.getState().notices).toEqual([]);
  });

  test('AC-22: a model refused twice at opening is model-error with the reload band (P-11)', async () => {
    const h = setUp();
    const { root, fs } = addFolder(h, 'p', under('a', tinyModel('a')));
    const deferred = createDeferredFileSystem(fs);
    h.adapters.set(root, deferred);
    deferred.failNext('readText', 'a/model.yaml', new Error('busy'));
    deferred.failNext('readText', 'a/model.yaml', new Error('still busy'));
    h.picks.push(root);
    await run(h, () => h.store.getState().openFolder());
    expect(h.store.getState().status).toBe('model-error');
    expect(h.store.getState().notices).toEqual([
      { kind: 'reload-error', reason: 'still busy' },
    ]);
  });

  test('AC-22: a remembered picked folder denied at opening says so on the start screen (P-09)', async () => {
    const h = setUp();
    const { root } = addFolder(h, 'shut', {});
    h.probes.set(root, 'denied');
    await h.openPicked(root);
    expect(h.store.getState().status).toBe('start');
    expect(h.store.getState().remembered).toMatchObject({
      name: 'shut',
      access: 'denied',
    });
  });

  test('AC-22: a switch whose model is refused twice keeps the shown model with the band (P-11)', async () => {
    const h = setUp();
    const { root, fs } = addFolder(h, 'p', {
      ...under('a', tinyModel('a')),
      ...under('b', tinyModel('b')),
    });
    const deferred = createDeferredFileSystem(fs);
    h.adapters.set(root, deferred);
    await h.openPicked(root);
    const loaded = h.store.getState().loaded;
    deferred.failNext('readText', 'b/', new Error('busy'));
    deferred.failNext('readText', 'b/', new Error('still busy'));
    await run(h, () => h.store.getState().selectModel('b'));
    const state = h.store.getState();
    expect(state.model).toBe('a');
    expect(state.loaded).toBe(loaded);
    expect(state.switching).toBeNull();
    expect(state.notices).toEqual([
      { kind: 'reload-error', reason: 'still busy' },
    ]);
  });

  test('AC-22: the folder lost during a switch keeps the shown model with the lost band', async () => {
    const h = setUp();
    const { root, fs } = addFolder(h, 'p', {
      ...under('a', tinyModel('a')),
      ...under('b', tinyModel('b')),
    });
    const deferred = createDeferredFileSystem(fs);
    h.adapters.set(root, deferred);
    await h.openPicked(root);
    deferred.failNext('readText', 'b/', new Error('gone'));
    h.probes.set(root, 'missing');
    await run(h, () => h.store.getState().selectModel('b'));
    const state = h.store.getState();
    expect(state.model).toBe('a');
    expect(state.switching).toBeNull();
    expect(state.notices.map((n) => n.kind)).toEqual(['folder-lost']);
    expect(state.watch).toBe('off');
    expect(state.folderLost).toBe(true);
    // Opening a folder again: no longer lost (P-33).
    const other = addFolder(h, 'q', under('c', tinyModel('c')));
    await h.openPicked(other.root);
    expect(h.store.getState().folderLost).toBe(false);
  });

  test('AC-22: an example that cannot be fetched stays on the start screen with the reason (P-15)', async () => {
    const h = setUp({
      fetchExample: () => Promise.reject(new Error('offline')),
    });
    const seen = await unhandledDuring(() =>
      run(h, () => h.store.getState().openExample()),
    );
    expect(seen).toEqual([]);
    const state = h.store.getState();
    expect(state.status).toBe('start');
    expect(state.folder).toBeNull();
    expect(state.exampleError).toBe('offline');
    expect(state.notices).toEqual([]);
    // Opening a folder clears the line.
    const { root } = addFolder(h, 'p', under('a', tinyModel('a')));
    await h.openPicked(root);
    expect(h.store.getState().exampleError).toBeNull();
  });

  test('AC-22: opening a lost OPFS folder again that is still gone keeps the band, with no unhandled rejection', async () => {
    const h = setUp({ example: example() });
    await run(h, () => h.store.getState().openExample());
    h.watchOf(h.opfs.get('example-shop')!).deps.onLost?.('missing');
    h.opfs.delete('example-shop');
    const seen = await unhandledDuring(() =>
      run(h, () => h.store.getState().reopenLost()),
    );
    expect(seen).toEqual([]);
    expect(h.store.getState().notices.map((n) => n.kind)).toEqual([
      'folder-lost',
    ]);
    expect(h.store.getState().status).toBe('ready');
  });

  test('AC-22: an action failing in an unforeseen way shows the reload band and does not reject', async () => {
    let calls = 0;
    const h = setUp({
      files: {
        // Throws at once instead of rejecting: nothing inside catches it.
        requestReadAccess: () => {
          calls += 1;
          throw new TypeError('not a handle');
        },
      },
    });
    const { root } = addFolder(h, 'p', under('a', tinyModel('a')));
    await h.openPicked(root);
    h.watchOf(root).deps.onLost?.('denied');
    let rejected = false;
    await h.store
      .getState()
      .reopenLost()
      .catch(() => {
        rejected = true;
      });
    expect(calls).toBe(1);
    expect(rejected).toBe(false);
    expect(h.store.getState().notices).toEqual([
      { kind: 'folder-lost' },
      { kind: 'reload-error', reason: 'not a handle' },
    ]);
  });

  test('AC-22: the screen’s actions called with void never reject', async () => {
    const h = setUp({
      files: {
        pickFolder: () => Promise.reject(new Error('picker broke')),
        folderFromDrop: () => Promise.reject(new Error('drop broke')),
      },
    });
    const seen = await unhandledDuring(async () => {
      const app = h.store.getState();
      void app.openFolder();
      void app.openDropped([]);
      void app.selectModel('nowhere');
      void app.reopenLost();
      await h.settle();
    });
    expect(seen).toEqual([]);
    expect(h.store.getState().status).toBe('start');
  });
});

describe('탭 닫기와 필터의 선택 (단계 5 리뷰)', () => {
  test('closing the open tab opens its left neighbour', async () => {
    const h = setUp({ example: example() });
    await run(h, () => h.store.getState().openExample());
    const state = () => h.store.getState();
    state().openTab('sales');
    state().openTab('party');
    state().openTab('sales');
    expect(state()).toMatchObject({
      tabs: ['catalog', 'sales', 'party'],
      activeTab: 'sales',
    });
    state().closeTab('sales');
    expect(state()).toMatchObject({
      tabs: ['catalog', 'party'],
      activeTab: 'catalog',
    });
    // Only overrides are kept by tab, and none was made (F10 FR-12).
    expect(state().display).toEqual({});
  });

  test('the last tab is not closed', async () => {
    const h = setUp({ example: example() });
    await run(h, () => h.store.getState().openExample());
    h.store.getState().closeTab('catalog');
    expect(h.store.getState()).toMatchObject({
      tabs: ['catalog'],
      activeTab: 'catalog',
    });
  });

  test('a filter that hides the selected entity lets the selection go (FR-12)', async () => {
    const h = setUp({ example: example() });
    await run(h, () => h.store.getState().openExample());
    h.store.getState().select({ entity: 'product' });
    h.store.getState().setSchemaFilter(null);
    expect(h.store.getState().selection).toEqual({ entity: 'product' });
    h.store.getState().setSchemaFilter('other');
    expect(h.store.getState().selection).toBeNull();
  });
});

describe('마지막 Codex 리뷰', () => {
  /** A store that keeps a copy of the memory, as IndexedDB does; handles as given. */
  function cloningKv() {
    const base = createMemoryKeyValueStore();
    return {
      get: (key: string) => base.get(key),
      put: (key: string, value: unknown) =>
        base.put(
          key,
          key === STATE_KEY
            ? (JSON.parse(JSON.stringify(value)) as unknown)
            : value,
        ),
    };
  }

  test('state 5: the same folder opened again before the memory is written keeps the view in hand (P-08)', async () => {
    const h = setUp({ kv: cloningKv() });
    const { root } = addFolder(h, 'shop', example());
    await h.openPicked(root);
    expect(h.store.getState().activeTab).toBe('catalog');
    // Within the 500 ms before the memory is written.
    h.store.getState().openTab('sales');
    h.store.getState().setNames('physical');
    await h.openPicked(root);
    expect(h.store.getState()).toMatchObject({
      tabs: ['catalog', 'sales'],
      activeTab: 'sales',
      names: 'physical',
    });
    await h.settle();
    expect(
      (
        h.puts.filter((put) => put.key === STATE_KEY).at(-1)
          ?.value as RememberedState
      ).models[''].activeTab,
    ).toBe('sales');
  });

  test('state 5: another folder or the example opened at once still starts from nothing', async () => {
    const h = setUp({ kv: cloningKv(), example: example() });
    const { root } = addFolder(h, 'shop', example());
    const { root: other } = addFolder(h, 'other', example());
    await h.openPicked(root);
    h.store.getState().openTab('sales');
    await h.openPicked(other);
    expect(h.store.getState()).toMatchObject({
      tabs: ['catalog'],
      activeTab: 'catalog',
    });
    h.store.getState().openTab('party');
    await h.store.getState().openExample();
    await h.settle();
    expect(h.store.getState()).toMatchObject({
      folder: { kind: 'opfs', name: 'example-shop' },
      tabs: ['catalog'],
      activeTab: 'catalog',
    });
  });

  /** A model whose areas are `a` (first in the tree) and `constructor`. */
  function inheritedNames() {
    const files = tinyModel('m', { entities: ['one', 'constructor'] });
    files['subject-areas/a.yaml'] = lines(
      'id: a',
      'name: 가',
      'order: 1',
      'entities:',
      '  - one',
    );
    files['subject-areas/constructor.yaml'] = lines(
      'id: constructor',
      'name: 나',
      'order: 2',
      'entities:',
      '  - constructor',
    );
    return files;
  }

  test('state 6: an area ID constructor is a tab of its own, not what an object inherits', async () => {
    const h = setUp({ kv: cloningKv() });
    const { root } = addFolder(h, 'p', inheritedNames());
    await h.openPicked(root);
    expect(h.store.getState().activeTab).toBe('a');
    h.store.getState().openTab('constructor');
    expect(h.store.getState()).toMatchObject({
      activeTab: 'constructor',
      names: 'logical',
      level: 'attribute',
    });
    // Saved into the layout of the area constructor (F10 FR-12), read back below.
    h.store.getState().setLevel('key');
    expect(h.store.getState().display).toEqual({});
    h.store.getState().openTab('a');
    h.store.getState().revealEntity('constructor');
    expect(h.store.getState()).toMatchObject({
      activeTab: 'constructor',
      level: 'key',
      selection: { entity: 'constructor' },
    });
    await h.settle();
    // The memory was written and reads back the same tabs; the level is the layout's.
    await h.openPicked(root);
    expect(h.store.getState()).toMatchObject({
      tabs: ['a', 'constructor'],
      activeTab: 'constructor',
      level: 'key',
    });
    expect(h.win.location.hash).toBe('#/m/./area/constructor');
  });

  test('state 6: a model folder named constructor or __proto__ has no name until it is read', async () => {
    const h = setUp({ kv: cloningKv() });
    const { root } = addFolder(h, 'p', {
      ...under('a', tinyModel('a', { name: '에이' })),
      ...under('constructor', tinyModel('c', { name: '씨' })),
      ...under('__proto__', tinyModel('p', { name: '피' })),
    });
    await h.openPicked(root);
    expect(h.store.getState().models).toEqual([
      { dir: '__proto__', name: '피' },
      { dir: 'a' },
      { dir: 'constructor' },
    ]);
    await h.store.getState().selectModel('a');
    await h.settle();
    await h.store.getState().selectModel('constructor');
    await h.settle();
    expect(h.store.getState().models).toEqual([
      { dir: '__proto__', name: '피' },
      { dir: 'a', name: '에이' },
      { dir: 'constructor', name: '씨' },
    ]);
    const memory = h.puts.filter((put) => put.key === STATE_KEY).at(-1)
      ?.value as RememberedState;
    expect(Object.keys(memory.models).sort()).toEqual([
      '__proto__',
      'a',
      'constructor',
    ]);
  });

  /**
   * A controller watching through the real watcher, scanning (no observer),
   * over a fake folder whose reads the test can make fail; the model is read
   * through a memory adapter of the same files.
   */
  function withRealWatcher(
    files: Record<string, string>,
    doc?: DocumentVisibilityState,
  ) {
    const h = setUp({
      files: {
        watch: (root, onSignal, deps) =>
          watchFolder(root, onSignal, { ...deps, observer: undefined }),
      },
    });
    if (doc !== undefined) h.doc.setVisibility(doc);
    const folder = createFakeFolder(files, 'shop');
    h.adapters.set(folder.root, createMemoryFileSystem(files));
    return { h, folder };
  }

  const unreadable = () => new DOMException('busy', 'NotReadableError');

  test('FR-18: opened while hidden, whenIdle does not wait for the first scan; once visible it reads again', async () => {
    const { h, folder } = withRealWatcher(example(), 'hidden');
    await h.openPicked(folder.root);
    expect(h.store.getState()).toMatchObject({
      status: 'ready',
      watch: 'polling',
      reloads: 0,
    });
    h.doc.setVisibility('visible');
    await h.settle();
    // Becoming visible is one reload (FR-07), the first scan's signal another.
    await h.clock.advance(SCAN_INTERVAL);
    await h.settle();
    expect(h.store.getState()).toMatchObject({ status: 'ready', reloads: 2 });
  });

  test('FR-18: first scans that keep failing on a living folder do not hold whenIdle; the first that succeeds reads again', async () => {
    const { h, folder } = withRealWatcher(example());
    for (let i = 0; i < 3; i++) folder.failNext('getFile', unreadable());
    await h.openPicked(folder.root);
    expect(h.store.getState()).toMatchObject({
      status: 'ready',
      watch: 'polling',
      reloads: 0,
      folderLost: false,
    });
    // The second and third scans fail too; whenIdle still answers.
    await h.clock.advance(SCAN_INTERVAL * 2);
    await h.settle();
    expect(h.store.getState().reloads).toBe(0);
    await h.clock.advance(SCAN_INTERVAL);
    await h.settle();
    expect(h.store.getState()).toMatchObject({
      status: 'ready',
      reloads: 1,
      folderLost: false,
    });
  });

  test('FR-18: a folder with no model is idle while its first scan fails; the first that succeeds reads again', async () => {
    const { h, folder } = withRealWatcher({ 'notes.txt': 'x' });
    folder.failNext('getFile', unreadable());
    await h.openPicked(folder.root);
    expect(h.store.getState()).toMatchObject({
      status: 'no-model',
      watch: 'polling',
      reloads: 0,
    });
    await h.clock.advance(SCAN_INTERVAL);
    await h.settle();
    expect(h.store.getState()).toMatchObject({
      status: 'no-model',
      reloads: 1,
    });
  });
});
