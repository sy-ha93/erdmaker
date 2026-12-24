import { createMemoryFileSystem } from '@erdmaker/core';
import { afterEach, describe, expect, test } from 'vitest';
import {
  fakeHandle,
  setUpController,
  type Harness,
} from '../testing/controller';
import { createFakeClock } from '../testing/clock';
import { example, tinyModel, under } from '../testing/example';
import { createMemoryKeyValueStore, type KeyValueStore } from './kv';
import {
  createMemoryWriter,
  FOLDER_KEY,
  parseRememberedFolder,
  parseRememberedState,
  STATE_KEY,
  type RememberedState,
} from './memory';

const harnesses: Harness[] = [];
afterEach(() => {
  for (const h of harnesses.splice(0)) h.tearDown();
});

const root = fakeHandle('project');
/** A project of two models: `a` (the example) and `b` (the example with another ID). */
const projectFiles = () => ({
  ...under('a', example()),
  ...under(
    'b',
    Object.fromEntries(
      Object.entries(example()).map(([path, text]) => [
        path,
        path === 'model.yaml' ? text.replace('id: shop', 'id: shop2') : text,
      ]),
    ),
  ),
});

/** A new app (as after a reload of the page) over `kv`, opening the remembered folder. */
async function startApp(
  kv: KeyValueStore,
  fs = createMemoryFileSystem(projectFiles()),
) {
  const h = setUpController({ kv });
  harnesses.push(h);
  h.adapters.set(root, fs);
  await h.controller.start();
  await h.settle();
  return h;
}

describe('AC-02 기억', () => {
  test('AC-02: each model’s tabs, open tab and filter come back after a restart; the display from the layouts (F10 FR-12)', async () => {
    const kv = createMemoryKeyValueStore();
    const first = setUpController({ kv });
    harnesses.push(first);
    const fs = createMemoryFileSystem(projectFiles());
    first.adapters.set(root, fs);
    await first.openPicked(root);
    expect(first.store.getState().model).toBe('a');
    await first.store.getState().selectModel('b');
    await first.settle();
    let app = first.store.getState();
    app.openTab('sales');
    app.openTab('party');
    app.setLevel('key');
    await first.settle();
    await first.store.getState().selectModel('a');
    await first.settle();
    app = first.store.getState();
    app.openTab('*');
    app.setNames('physical');
    app.setSchemaFilter(null);
    await first.settle();

    const second = await startApp(kv, fs);
    let state = second.store.getState();
    expect(state.status).toBe('ready');
    expect(state.model).toBe('a');
    expect(state.tabs).toEqual(['catalog', '*']);
    expect(state.activeTab).toBe('*');
    expect(state.names).toBe('physical');
    expect(state.schemaFilter).toBeNull();
    await second.store.getState().selectModel('b');
    await second.settle();
    state = second.store.getState();
    expect(state.tabs).toEqual(['catalog', 'sales', 'party']);
    expect(state.activeTab).toBe('party');
    expect(state.level).toBe('key');
    expect(state.display).toEqual({});
    const memory = (await kv.get(STATE_KEY)) as RememberedState;
    expect(memory.models.a).not.toHaveProperty('display');
    expect(JSON.parse(await fs.readText('b/layouts/party.json'))).toMatchObject(
      { display: { level: 'key' } },
    );
    expect(state.models).toEqual([
      { dir: 'a', name: '쇼핑몰' },
      { dir: 'b', name: '쇼핑몰' },
    ]);
  });

  test('AC-02: the memory is written 500 ms after the last change, not before', async () => {
    const h = setUpController();
    harnesses.push(h);
    h.adapters.set(root, createMemoryFileSystem(projectFiles()));
    await h.openPicked(root);
    const before = h.puts.length;
    h.store.getState().openTab('sales');
    await h.clock.advance(300);
    h.store.getState().openTab('party');
    await h.clock.advance(499);
    expect(h.puts.length).toBe(before);
    await h.clock.advance(1);
    expect(h.puts.slice(before).map((put) => put.key)).toEqual([
      'folder',
      'state',
    ]);
    const state = h.puts.at(-1)!.value as RememberedState;
    expect(state.models.a.tabs).toEqual(['catalog', 'sales', 'party']);
  });

  test('AC-02: a remembered state of another version is dropped and the app starts afresh', async () => {
    const kv = createMemoryKeyValueStore({
      [FOLDER_KEY]: { kind: 'picked', name: 'project', handle: root },
      [STATE_KEY]: { version: 2, lastModel: 'b', models: {} },
    });
    const h = await startApp(kv);
    expect(h.store.getState().model).toBe('a');
    expect(h.store.getState().tabs).toEqual(['catalog']);
  });

  test('AC-02: a remembered state of the wrong shape is dropped', async () => {
    const kv = createMemoryKeyValueStore({
      [FOLDER_KEY]: { kind: 'picked', name: 'project', handle: root },
      [STATE_KEY]: {
        version: 1,
        lastModel: 'b',
        models: { b: { tabs: 'sales' } },
      },
    });
    const h = await startApp(kv);
    expect(h.store.getState().model).toBe('a');
  });

  test('AC-02: what the memory points to that is gone is dropped, item by item', async () => {
    const kv = createMemoryKeyValueStore({
      [FOLDER_KEY]: { kind: 'picked', name: 'project', handle: root },
      [STATE_KEY]: {
        version: 1,
        lastModel: 'a',
        models: {
          a: {
            tabs: ['nope', 'sales', '*'],
            activeTab: 'nope',
            schemaFilter: 'nowhere',
            display: { sales: { names: 'physical' }, nope: { level: 'key' } },
          },
        },
      } satisfies RememberedState,
    });
    const h = await startApp(kv);
    const state = h.store.getState();
    expect(state.tabs).toEqual(['sales', '*']);
    expect(state.activeTab).toBe('sales');
    // A remembered display is read and left aside (F10 FR-12).
    expect(state.names).toBe('logical');
    expect(state.schemaFilter).toBeUndefined();
    expect(state.display).toEqual({});
  });

  test('AC-02: a remembered last model no longer there falls back to the first', async () => {
    const kv = createMemoryKeyValueStore({
      [FOLDER_KEY]: { kind: 'picked', name: 'project', handle: root },
      [STATE_KEY]: { version: 1, lastModel: 'gone', models: {} },
    });
    const h = await startApp(kv);
    expect(h.store.getState().model).toBe('a');
  });

  test('AC-02: a store that refuses reads and writes leaves the app running without memory', async () => {
    const refusing: KeyValueStore = {
      get: () => Promise.reject(new Error('blocked')),
      put: () => Promise.reject(new Error('blocked')),
    };
    const h = setUpController({ kv: refusing });
    harnesses.push(h);
    h.adapters.set(root, createMemoryFileSystem(projectFiles()));
    await h.openPicked(root);
    h.store.getState().openTab('sales');
    await h.settle();
    expect(h.store.getState().status).toBe('ready');
    expect(h.store.getState().tabs).toEqual(['catalog', 'sales']);
  });

  test('AC-02: the right panel width is remembered with the folder', async () => {
    const kv = createMemoryKeyValueStore();
    const first = setUpController({ kv });
    harnesses.push(first);
    first.adapters.set(root, createMemoryFileSystem(projectFiles()));
    await first.openPicked(root);
    first.store.setState({ rightPanelWidth: 512 });
    await first.settle();
    const second = await startApp(kv);
    expect(second.store.getState().rightPanelWidth).toBe(512);
  });

  test('the closed right panel is remembered with the folder; open, nothing is written', async () => {
    const kv = createMemoryKeyValueStore();
    const first = setUpController({ kv });
    harnesses.push(first);
    first.adapters.set(root, createMemoryFileSystem(projectFiles()));
    await first.openPicked(root);
    first.store.getState().setRightPanelOpen(false);
    await first.settle();
    const second = await startApp(kv);
    expect(second.store.getState().rightPanelOpen).toBe(false);
    second.store.getState().setRightPanelOpen(true);
    await second.settle();
    expect(await kv.get(STATE_KEY)).not.toHaveProperty('rightPanelOpen');
  });

  test('AC-02: the names of models read are remembered for the model list', async () => {
    const kv = createMemoryKeyValueStore();
    const first = setUpController({ kv });
    harnesses.push(first);
    first.adapters.set(
      root,
      createMemoryFileSystem({
        ...under('a', tinyModel('a', { name: '가' })),
        ...under('b', tinyModel('b', { name: '나' })),
      }),
    );
    await first.openPicked(root);
    await first.store.getState().selectModel('b');
    await first.settle();
    await first.store.getState().selectModel('a');
    await first.settle();
    const state = (await kv.get(STATE_KEY)) as RememberedState;
    expect(state.models.a.name).toBe('가');
    expect(state.models.b.name).toBe('나');
    expect(state.lastModel).toBe('a');
  });
});

describe('기억의 모양', () => {
  test('a state of version 1 and the right shape is read as it is', () => {
    const value = {
      version: 1,
      lastModel: '',
      rightPanelWidth: 400,
      models: {
        '': {
          name: 'x',
          tabs: ['*'],
          activeTab: '*',
          schemaFilter: null,
          display: { '*': { names: 'physical', level: 'key' } },
        },
      },
    };
    expect(parseRememberedState(value)).toEqual(value);
  });

  test('a wrong field anywhere drops the whole state', () => {
    const good = { version: 1, models: { a: { tabs: [] } } };
    expect(parseRememberedState(good)).toEqual(good);
    for (const bad of [
      null,
      [],
      { version: 1 },
      { version: '1', models: {} },
      { version: 1, models: [] },
      { version: 1, lastModel: 3, models: {} },
      { version: 1, rightPanelWidth: 'wide', models: {} },
      { version: 1, rightPanelOpen: 'no', models: {} },
      { version: 1, models: { a: { tabs: [1] } } },
      { version: 1, models: { a: { tabs: [], schemaFilter: 3 } } },
      {
        version: 1,
        models: { a: { tabs: [], display: { x: { names: 'both' } } } },
      },
      {
        version: 1,
        models: { a: { tabs: [], display: { x: { level: 'all' } } } },
      },
    ]) {
      expect(parseRememberedState(bad), JSON.stringify(bad)).toBeUndefined();
    }
  });

  test('a remembered folder is opfs with a name or picked with a folder handle', () => {
    expect(parseRememberedFolder({ kind: 'opfs', name: 'x' })).toEqual({
      kind: 'opfs',
      name: 'x',
    });
    const handle = fakeHandle('x');
    expect(
      parseRememberedFolder({ kind: 'picked', name: 'x', handle }),
    ).toEqual({
      kind: 'picked',
      name: 'x',
      handle,
    });
    expect(
      parseRememberedFolder({ kind: 'picked', name: 'x' }),
    ).toBeUndefined();
    expect(parseRememberedFolder({ kind: 'opfs' })).toBeUndefined();
    expect(parseRememberedFolder('example-shop')).toBeUndefined();
  });
});

describe('기억 쓰기의 바쁨 (단계 5 리뷰)', () => {
  test('a put of the current folder under way is busy; once it ends, not', async () => {
    const clock = createFakeClock();
    let release: () => void = () => undefined;
    const puts: string[] = [];
    const kv: KeyValueStore = {
      get: () => Promise.resolve(undefined),
      put: (key) => {
        puts.push(key);
        return key === FOLDER_KEY
          ? new Promise<boolean>((resolve) => {
              release = () => resolve(true);
            })
          : Promise.resolve(true);
      },
    };
    const writer = createMemoryWriter({
      kv,
      clock,
      folderGeneration: () => 1,
      read: () => ({
        folder: { kind: 'opfs', name: 'x' },
        state: { models: {} } as unknown as RememberedState,
      }),
      onSettled: () => undefined,
    });
    writer.schedule(1);
    expect(writer.busy()).toBe(true);
    await clock.advance(500);
    expect(puts).toEqual([FOLDER_KEY]);
    // The timer is gone; the put still runs.
    expect(clock.pending()).toBe(0);
    expect(writer.busy()).toBe(true);
    release();
    await clock.flush();
    expect(puts).toEqual([FOLDER_KEY, STATE_KEY]);
    expect(writer.busy()).toBe(false);
    writer.stop();
  });
});
