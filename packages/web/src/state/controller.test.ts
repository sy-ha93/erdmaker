import { afterEach, describe, expect, test } from 'vitest';
import { createMemoryFileSystem } from '@erdmaker/core';
import { folderFromDrop } from '../fs/open';
import {
  addFolder,
  fakeHandle,
  setUpController,
  type Harness,
} from '../testing/controller';
import { example, replaceIn, tinyModel, under } from '../testing/example';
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
