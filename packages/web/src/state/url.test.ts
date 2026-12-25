import { createMemoryFileSystem } from '@erdmaker/core';
import { afterEach, describe, expect, test } from 'vitest';
import {
  setUpController,
  fakeHandle,
  type Harness,
} from '../testing/controller';
import {
  createDeferredFileSystem,
  createSnapshottingFileSystem,
} from '../testing/deferred-fs';
import { example, under } from '../testing/example';
import { createMemoryKeyValueStore, type KeyValueStore } from './kv';
import { STATE_KEY, type RememberedState } from './memory';
import { formatAddress, parseAddress } from './url';

const harnesses: Harness[] = [];
afterEach(() => {
  for (const h of harnesses.splice(0)) h.tearDown();
});

describe('AC-15 주소: 문법', () => {
  test('AC-15: the round-trip sample models/shop!()*’ keeps its punctuation', () => {
    const hash = formatAddress("models/shop!()*'", '*');
    expect(hash).toBe("#/m/models%2Fshop!()*'/all");
    expect(parseAddress(hash)).toEqual({
      kind: 'address',
      address: { model: "models/shop!()*'", tab: '*' },
    });
  });

  test.each(['', '#', '#/'])('AC-15: %j is no address', (hash) => {
    expect(parseAddress(hash)).toEqual({ kind: 'none' });
  });

  test.each([
    '#/m/%E0%A4%A/all',
    '#/x',
    '#/m/shop/area',
    '#/m/shop/table/A B',
    '#/m/shop/table/A%20B',
    '#/m/',
    '#/m/shop//',
    '#/m/shop/all/area/sales',
    '#/m/shop/table/order/all',
    '#/m/shop/area/Sales',
    '#/m/shop/extra',
    '#/m/sh%op/all',
    '#m/shop/all',
    // Well-formed escapes that are not UTF-8: decoding throws.
    '#/m/%FF/all',
    '#/m/%C0%80/all',
  ])('AC-15: %j is a wrong address', (hash) => {
    expect(parseAddress(hash)).toEqual({ kind: 'wrong' });
  });

  test.each([
    ['#/m/shop/area/catalog', { model: 'shop', tab: 'catalog' }],
    [
      '#/m/shop/area/sales/table/order',
      { model: 'shop', tab: 'sales', entity: 'order' },
    ],
    ['#/m/shop/table/order', { model: 'shop', entity: 'order' }],
    ['#/m/shop/all/table/tag', { model: 'shop', tab: '*', entity: 'tag' }],
    ['#/m/./all', { model: '', tab: '*' }],
    ['#/m/shop', { model: 'shop' }],
    ['#/m/shop/', { model: 'shop' }],
    ['#/m/shop/area/sales/', { model: 'shop', tab: 'sales' }],
    ['#/m/models%2Fshop/area/all', { model: 'models/shop', tab: 'all' }],
    ['#/m/%ED%95%9C/all', { model: '한', tab: '*' }],
  ])('AC-15: %j reads as %j', (hash, address) => {
    expect(parseAddress(hash)).toEqual({ kind: 'address', address });
  });

  test('AC-15: the address written always holds the tab; the whole model is /all, an area named all is /area/all', () => {
    expect(formatAddress('shop', 'sales')).toBe('#/m/shop/area/sales');
    expect(formatAddress('shop', 'sales', 'order')).toBe(
      '#/m/shop/area/sales/table/order',
    );
    expect(formatAddress('', '*')).toBe('#/m/./all');
    expect(formatAddress('', 'all')).toBe('#/m/./area/all');
    expect(formatAddress('models/shop', '*', 'tag')).toBe(
      '#/m/models%2Fshop/all/table/tag',
    );
  });
});

/** A project holding the example in `shop/` (appendix B's table). */
const project = () => fakeHandle('project');

async function open(
  hash: string,
  kv: KeyValueStore = createMemoryKeyValueStore(),
) {
  const h = setUpController({ hash, kv });
  harnesses.push(h);
  const root = project();
  h.adapters.set(root, createMemoryFileSystem(under('shop', example())));
  await h.openPicked(root);
  return h;
}

/** Opens with `hash` after a session that left `sales` as the open tab. */
async function openRemembering(hash: string, tab: string) {
  const kv = createMemoryKeyValueStore();
  const memory: RememberedState = {
    version: 1,
    lastModel: 'shop',
    models: { shop: { tabs: ['catalog', tab], activeTab: tab } },
  };
  await kv.put(STATE_KEY, memory);
  const h = setUpController({ hash, kv });
  harnesses.push(h);
  const root = project();
  h.adapters.set(root, createMemoryFileSystem(under('shop', example())));
  // The same folder as remembered: its memory carries over.
  await kv.put('folder', { kind: 'picked', name: 'project', handle: root });
  await h.openPicked(root);
  return h;
}

const view = (h: Harness) => {
  const s = h.store.getState();
  return {
    model: s.model,
    activeTab: s.activeTab,
    selection: s.selection,
    names: s.names,
    notices: s.notices,
    hash: h.win.location.hash,
  };
};

describe('AC-15 주소: 부록 B의 표', () => {
  test('AC-15: #/m/shop/area/catalog opens catalog with no selection', async () => {
    const h = await open('#/m/shop/area/catalog');
    expect(view(h)).toMatchObject({
      model: 'shop',
      activeTab: 'catalog',
      selection: null,
      notices: [],
      hash: '#/m/shop/area/catalog',
    });
  });

  test('AC-15: #/m/shop/area/sales/table/order selects order in sales, centered at zoom 1', async () => {
    const h = await open('#/m/shop/area/sales/table/order');
    expect(view(h)).toMatchObject({
      activeTab: 'sales',
      selection: { entity: 'order' },
      hash: '#/m/shop/area/sales/table/order',
    });
    expect(h.store.getState().focus).toMatchObject({
      entity: 'order',
      zoom: 1,
    });
  });

  test('AC-15: #/m/shop/table/order goes to sales in a new session (party has order only as a ghost); the address gets the tab', async () => {
    const h = await open('#/m/shop/table/order');
    expect(view(h)).toMatchObject({
      activeTab: 'sales',
      selection: { entity: 'order' },
      hash: '#/m/shop/area/sales/table/order',
    });
  });

  test('AC-15: #/m/shop/table/order stays in a remembered party, which has order as a ghost', async () => {
    const h = await openRemembering('#/m/shop/table/order', 'party');
    expect(view(h)).toMatchObject({
      activeTab: 'party',
      selection: { entity: 'order' },
      hash: '#/m/shop/area/party/table/order',
    });
  });

  test('AC-15: #/m/shop/all/table/tag selects tag in the whole model', async () => {
    const h = await open('#/m/shop/all/table/tag');
    expect(view(h)).toMatchObject({
      activeTab: '*',
      selection: { entity: 'tag' },
      hash: '#/m/shop/all/table/tag',
    });
  });

  test('AC-15: #/m/shop/area/party/table/order keeps party and selects its ghost order', async () => {
    const h = await open('#/m/shop/area/party/table/order');
    expect(view(h)).toMatchObject({
      activeTab: 'party',
      selection: { entity: 'order' },
      hash: '#/m/shop/area/party/table/order',
    });
  });

  test('AC-15: #/m/shop/area/party/table/product is read as if it named no tab', async () => {
    const h = await open('#/m/shop/area/party/table/product');
    expect(view(h)).toMatchObject({
      activeTab: 'catalog',
      selection: { entity: 'product' },
      hash: '#/m/shop/area/catalog/table/product',
    });
    expect(h.store.getState().tabs).toEqual(['catalog']);
  });

  test('AC-15: #/m/shop/area/catalog/table/product_tag turns catalog to physical names in this browser only', async () => {
    const h = await open('#/m/shop/area/catalog/table/product_tag');
    expect(view(h)).toMatchObject({
      activeTab: 'catalog',
      names: 'physical',
      selection: { entity: 'product_tag' },
    });
    await h.settle();
    expect(h.store.getState().display).toEqual({
      catalog: { names: 'physical' },
    });
    const memory = (await h.kv.get(STATE_KEY)) as RememberedState;
    expect(memory.models.shop!.display).toEqual({
      catalog: { names: 'physical' },
    });
    expect(h.controller.commands().map((line) => line.kind)).toEqual(['reset']);
  });

  test('AC-15: #/m/shop/table/product_tag with a remembered sales turns sales physical and selects the ghost', async () => {
    const h = await openRemembering('#/m/shop/table/product_tag', 'sales');
    expect(view(h)).toMatchObject({
      activeTab: 'sales',
      names: 'physical',
      selection: { entity: 'product_tag' },
      hash: '#/m/shop/area/sales/table/product_tag',
    });
  });

  test('AC-15: #/m/shop/area/nope opens the default tab with the area band', async () => {
    const h = await open('#/m/shop/area/nope');
    expect(view(h)).toMatchObject({
      activeTab: 'catalog',
      notices: [{ kind: 'url', target: 'area' }],
      hash: '#/m/shop/area/catalog',
    });
  });

  test('AC-15: #/m/shop/area/nope keeps the remembered open tab (P-18)', async () => {
    const h = await openRemembering('#/m/shop/area/nope', 'party');
    expect(view(h)).toMatchObject({
      activeTab: 'party',
      notices: [{ kind: 'url', target: 'area' }],
    });
  });

  test('AC-15: #/m/shop/area/sales/table/nope opens sales with no selection and the entity band', async () => {
    const h = await open('#/m/shop/area/sales/table/nope');
    expect(view(h)).toMatchObject({
      activeTab: 'sales',
      selection: null,
      notices: [{ kind: 'url', target: 'entity' }],
      hash: '#/m/shop/area/sales',
    });
  });

  test('AC-15: #/m/nope/area/sales opens as with no address, with the model band', async () => {
    const h = await open('#/m/nope/area/sales');
    expect(view(h)).toMatchObject({
      model: 'shop',
      activeTab: 'catalog',
      notices: [{ kind: 'url', target: 'model' }],
      hash: '#/m/shop/area/catalog',
    });
  });

  test.each(['#/m/%E0%A4%A/all', '#/x', '#/m/shop/area', '#/m/shop/table/A B'])(
    'AC-15: the wrong address %j opens as with no address, with the model band',
    async (hash) => {
      const h = await open(hash);
      expect(view(h)).toMatchObject({
        model: 'shop',
        activeTab: 'catalog',
        selection: null,
        notices: [{ kind: 'url', target: 'model' }],
        hash: '#/m/shop/area/catalog',
      });
    },
  );

  test('AC-15: with both the area and the entity unknown, the first one names the band (P-20)', async () => {
    const h = await open('#/m/shop/area/nope/table/nope');
    expect(view(h).notices).toEqual([{ kind: 'url', target: 'area' }]);
  });
});

describe('AC-15 주소: 쓰기와 hashchange', () => {
  test('AC-15: no address is left as it is until a folder opens; then the state is written', async () => {
    const h = setUpController();
    harnesses.push(h);
    await h.controller.start();
    await h.settle();
    expect(h.replaced).toEqual([]);
    const root = project();
    h.adapters.set(root, createMemoryFileSystem(under('shop', example())));
    await h.openPicked(root);
    expect(h.win.location.hash).toBe('#/m/shop/area/catalog');
  });

  test('AC-15: an address changed before the folder opens is kept and used when it opens', async () => {
    const h = setUpController({ hash: '#/m/shop/area/party' });
    harnesses.push(h);
    h.goTo('#/m/shop/area/sales/table/order');
    expect(h.replaced).toEqual([]);
    const root = project();
    h.adapters.set(root, createMemoryFileSystem(under('shop', example())));
    await h.openPicked(root);
    expect(view(h)).toMatchObject({
      activeTab: 'sales',
      selection: { entity: 'order' },
    });
  });

  test('AC-15: the tab and the selection are written with replaceState as they change', async () => {
    const h = await open('');
    const s = h.store.getState();
    s.openTab('sales');
    expect(h.win.location.hash).toBe('#/m/shop/area/sales');
    h.store.getState().select({ entity: 'order' });
    expect(h.win.location.hash).toBe('#/m/shop/area/sales/table/order');
    h.store.getState().openTab('*');
    expect(h.win.location.hash).toBe('#/m/shop/all/table/order');
    h.store.getState().select(null);
    expect(h.win.location.hash).toBe('#/m/shop/all');
  });

  test('AC-15: a hashchange in the same model opens its tab and reveals its entity', async () => {
    const h = await open('');
    h.goTo('#/m/shop/area/party/table/order');
    expect(view(h)).toMatchObject({
      activeTab: 'party',
      selection: { entity: 'order' },
    });
    expect(h.store.getState().focus?.zoom).toBe(1);
  });

  test('AC-15: an empty hashchange writes the state back (P-20)', async () => {
    const h = await open('#/m/shop/area/sales');
    h.goTo('');
    expect(h.win.location.hash).toBe('#/m/shop/area/sales');
    expect(h.store.getState().notices).toEqual([]);
  });

  test('AC-15: a wrong hashchange shows the model band and writes the state back', async () => {
    const h = await open('#/m/shop/area/sales');
    h.goTo('#/nope');
    expect(view(h)).toMatchObject({
      activeTab: 'sales',
      notices: [{ kind: 'url', target: 'model' }],
      hash: '#/m/shop/area/sales',
    });
  });

  test('AC-15: a hashchange to another model switches to it and applies its tab', async () => {
    const h = setUpController({ hash: '#/m/a/area/sales' });
    harnesses.push(h);
    const root = project();
    h.adapters.set(
      root,
      createMemoryFileSystem({
        ...under('a', example()),
        ...under('b', example()),
      }),
    );
    await h.openPicked(root);
    expect(view(h)).toMatchObject({ model: 'a', activeTab: 'sales' });
    h.goTo('#/m/b/area/party/table/customer');
    await h.settle();
    expect(view(h)).toMatchObject({
      model: 'b',
      activeTab: 'party',
      selection: { entity: 'customer' },
      hash: '#/m/b/area/party/table/customer',
    });
  });

  test('AC-15: the opened folder itself is the model "."', async () => {
    const h = setUpController({ hash: '#/m/./all/table/tag' });
    harnesses.push(h);
    const root = fakeHandle('shop');
    h.adapters.set(root, createMemoryFileSystem(example()));
    await h.openPicked(root);
    expect(view(h)).toMatchObject({
      model: '',
      activeTab: '*',
      selection: { entity: 'tag' },
      hash: '#/m/./all/table/tag',
    });
  });

  test('AC-15: a second folder opened does not read the address the first one wrote', async () => {
    const h = await open('#/m/shop/area/sales');
    const other = fakeHandle('other');
    h.adapters.set(other, createMemoryFileSystem(under('x', example())));
    await h.openPicked(other);
    expect(view(h)).toMatchObject({
      model: 'x',
      activeTab: 'catalog',
      notices: [],
      hash: '#/m/x/area/catalog',
    });
  });
});

describe('AC-15 주소: 모델을 보이기 전의 hashchange (단계 5 리뷰)', () => {
  /** Starts opening `files` with reads under `held` held back until released. */
  async function opening(files: Record<string, string>, held: string) {
    const h = setUpController();
    harnesses.push(h);
    const root = fakeHandle('project');
    const fs = createDeferredFileSystem(createMemoryFileSystem(files));
    h.adapters.set(root, fs);
    fs.hold(held);
    h.picks.push(root);
    void h.store.getState().openFolder();
    for (let i = 0; i < 50 && fs.waiting() === 0; i++) await Promise.resolve();
    await h.clock.advance(0);
    expect(fs.waiting()).toBeGreaterThan(0);
    return { h, fs };
  }

  test('AC-15: an address changed while the first model is read is applied when it shows (R1)', async () => {
    const { h, fs } = await opening(under('shop', example()), 'shop/entities');
    h.goTo('#/m/shop/area/party');
    fs.release('shop/entities');
    await h.settle();
    expect(h.store.getState().activeTab).toBe('party');
    expect(h.win.location.hash).toBe('#/m/shop/area/party');
  });

  test('AC-15: an address changed while the chosen model’s files are read is applied when it shows', async () => {
    // Held past the model list: the address was already taken to choose the model.
    const { h, fs } = await opening(
      under('shop', example()),
      'shop/entities/order.yaml',
    );
    h.goTo('#/m/shop/area/sales/table/order');
    fs.release('shop/entities/order.yaml');
    await h.settle();
    expect(h.store.getState()).toMatchObject({
      activeTab: 'sales',
      selection: { entity: 'order' },
    });
    expect(h.win.location.hash).toBe('#/m/shop/area/sales/table/order');
  });

  test('AC-15: an address naming another model while the first is read switches to it', async () => {
    const { h, fs } = await opening(
      { ...under('a', example()), ...under('b', example()) },
      'a/entities/order.yaml',
    );
    h.goTo('#/m/b/area/party/table/customer');
    fs.release('a/entities/order.yaml');
    await h.settle();
    expect(h.store.getState()).toMatchObject({
      model: 'b',
      activeTab: 'party',
      selection: { entity: 'customer' },
    });
    expect(h.win.location.hash).toBe('#/m/b/area/party/table/customer');
  });

  test('AC-15: an address changed with no model is applied when a reload shows one', async () => {
    const h = setUpController();
    harnesses.push(h);
    const root = fakeHandle('project');
    const fs = createMemoryFileSystem({ 'notes.txt': 'x' });
    h.adapters.set(root, fs);
    await h.openPicked(root);
    expect(h.store.getState().status).toBe('no-model');
    h.goTo('#/m/shop/area/sales/table/order');
    for (const [path, text] of Object.entries(under('shop', example()))) {
      await fs.writeText(path, text);
    }
    h.watchOf(root).signal();
    await h.settle();
    expect(h.store.getState()).toMatchObject({
      model: 'shop',
      activeTab: 'sales',
      selection: { entity: 'order' },
    });
    expect(h.win.location.hash).toBe('#/m/shop/area/sales/table/order');
  });
});

/** Opens `root` where a read waits 300 ms for its one more try. */
async function openWaiting(h: Harness, root: FileSystemDirectoryHandle) {
  h.picks.push(root);
  const opening = h.store.getState().openFolder();
  await h.clock.flush();
  await h.settle();
  await opening;
}

describe('AC-15 주소: 마지막 Codex 리뷰', () => {
  test('state 1: an address of the same model with no entity lets go of the selection', async () => {
    const h = await open('#/m/shop/area/sales/table/order');
    expect(view(h).selection).toEqual({ entity: 'order' });
    h.goTo('#/m/shop/area/sales');
    expect(view(h)).toMatchObject({
      activeTab: 'sales',
      selection: null,
      notices: [],
      hash: '#/m/shop/area/sales',
    });
  });

  test('state 1: an address naming an unknown entity lets go of the selection, with the entity band', async () => {
    const h = await open('#/m/shop/area/sales/table/order');
    h.goTo('#/m/shop/area/sales/table/nope');
    expect(view(h)).toMatchObject({
      activeTab: 'sales',
      selection: null,
      notices: [{ kind: 'url', target: 'entity' }],
      hash: '#/m/shop/area/sales',
    });
  });

  test('state 1: an empty address still changes nothing, the selection included', async () => {
    const h = await open('#/m/shop/area/sales/table/order');
    h.goTo('');
    expect(view(h)).toMatchObject({
      selection: { entity: 'order' },
      hash: '#/m/shop/area/sales/table/order',
    });
  });

  /** Models `a` and `b` (the example each), `a` shown, reads of `b/` held. */
  async function twoModels() {
    const h = setUpController({ hash: '#/m/a/area/sales' });
    harnesses.push(h);
    const root = project();
    const fs = createDeferredFileSystem(
      createMemoryFileSystem({
        ...under('a', example()),
        ...under('b', example()),
      }),
    );
    h.adapters.set(root, fs);
    await h.openPicked(root);
    fs.hold('b/');
    h.goTo('#/m/b/area/party');
    for (let i = 0; i < 50 && fs.waiting() === 0; i++) await Promise.resolve();
    expect(h.store.getState().switching).toBe('b');
    return { h, fs };
  }

  test('state 2: an address of the shown model drops the switch under way (its read ends after)', async () => {
    const { h, fs } = await twoModels();
    const before = h.store.getState().generation.model;
    h.goTo('#/m/a/area/catalog');
    expect(h.store.getState().switching).toBeNull();
    expect(h.store.getState().generation.model).toBe(before + 1);
    fs.release('b/');
    await h.settle();
    expect(view(h)).toMatchObject({
      model: 'a',
      activeTab: 'catalog',
      hash: '#/m/a/area/catalog',
    });
  });

  test('state 2: the same, with the switch’s read let go just before the address', async () => {
    const { h, fs } = await twoModels();
    fs.release('b/');
    h.goTo('#/m/a/area/catalog');
    await h.settle();
    expect(view(h)).toMatchObject({
      model: 'a',
      activeTab: 'catalog',
      hash: '#/m/a/area/catalog',
    });
    expect(h.store.getState().switching).toBeNull();
  });

  test('state 3: a reload that takes over an address-driven switch applies its tab and entity', async () => {
    const h = setUpController({ hash: '#/m/a/area/catalog' });
    harnesses.push(h);
    const root = project();
    const inner = createMemoryFileSystem({
      ...under('a', example()),
      ...under('b', example()),
    });
    const fs = createSnapshottingFileSystem(inner);
    h.adapters.set(root, fs);
    await h.openPicked(root);
    fs.arm('b/model.yaml');
    h.goTo('#/m/b/area/sales/table/order');
    await h.clock.flush();
    expect(h.store.getState().switching).toBe('b');
    // A reload reads b first and shows it; the switch's own read is held.
    h.watchOf(root).signal();
    await h.clock.advance(300);
    for (let i = 0; i < 20; i++) await h.clock.flush();
    expect(view(h)).toMatchObject({
      model: 'b',
      activeTab: 'sales',
      selection: { entity: 'order' },
      hash: '#/m/b/area/sales/table/order',
    });
    expect(h.store.getState().focus).toMatchObject({
      entity: 'order',
      zoom: 1,
    });
    fs.go();
    await h.settle();
    expect(view(h)).toMatchObject({
      model: 'b',
      activeTab: 'sales',
      selection: { entity: 'order' },
    });
  });

  test('state 7: an initial address outlives a failed first read and applies when a reload shows the model', async () => {
    const h = setUpController({ hash: '#/m/shop/area/sales/table/order' });
    harnesses.push(h);
    const root = project();
    const fs = createDeferredFileSystem(
      createMemoryFileSystem(under('shop', example())),
    );
    h.adapters.set(root, fs);
    // Both tries of the first read fail (FR-07's one more try).
    fs.failNext('readText', 'shop/model.yaml', new Error('busy'));
    fs.failNext('readText', 'shop/model.yaml', new Error('busy'));
    await openWaiting(h, root);
    expect(h.store.getState().status).toBe('model-error');
    h.watchOf(root).signal();
    await h.settle();
    expect(view(h)).toMatchObject({
      model: 'shop',
      activeTab: 'sales',
      selection: { entity: 'order' },
      hash: '#/m/shop/area/sales/table/order',
    });
  });

  test('state 7: a newer folder choice drops the address the failed folder took', async () => {
    const h = setUpController({ hash: '#/m/shop/area/sales' });
    harnesses.push(h);
    const root = project();
    const fs = createDeferredFileSystem(
      createMemoryFileSystem(under('shop', example())),
    );
    h.adapters.set(root, fs);
    fs.failNext('readText', 'shop/model.yaml', new Error('busy'));
    fs.failNext('readText', 'shop/model.yaml', new Error('busy'));
    await openWaiting(h, root);
    expect(h.store.getState().status).toBe('model-error');
    const other = fakeHandle('other');
    h.adapters.set(other, createMemoryFileSystem(under('shop', example())));
    await h.openPicked(other);
    expect(view(h)).toMatchObject({
      model: 'shop',
      activeTab: 'catalog',
      notices: [],
      hash: '#/m/shop/area/catalog',
    });
  });
});
