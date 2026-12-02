import { afterEach, describe, expect, test } from 'vitest';
import { installDebug, type ErdDebug } from './debug';
import { setUpController, type Harness } from './testing/controller';
import { example } from './testing/example';

let harness: Harness | undefined;
afterEach(() => {
  harness?.tearDown();
  harness = undefined;
});

/** The example opened, with `__erd` put on a plain object standing for the window. */
async function setUp(): Promise<{ h: Harness; erd: ErdDebug }> {
  const h = (harness = setUpController({ example: example() }));
  const host: { __erd?: ErdDebug } = {};
  installDebug(host, h.controller);
  await host.__erd!.whenIdle();
  await h.store.getState().openExample();
  await h.settle();
  return { h, erd: host.__erd! };
}

describe('window.__erd', () => {
  test('has version 1 and the six names of appendix F', async () => {
    const { erd } = await setUp();
    expect(erd.version).toBe(1);
    expect(Object.keys(erd).sort()).toEqual(
      [
        'issues',
        'model',
        'openOpfsFolder',
        'state',
        'version',
        'view',
        'whenIdle',
      ].sort(),
    );
    expect(Object.isFrozen(erd)).toBe(true);
  });

  test('state() has exactly the fields of appendix F, notices as their kinds', async () => {
    const { h, erd } = await setUp();
    h.store.getState().select({ entity: 'order' });
    const state = erd.state();
    expect(Object.keys(state).sort()).toEqual(
      [
        'activeTab',
        'folder',
        'generation',
        'issues',
        'level',
        'model',
        'models',
        'names',
        'notices',
        'reloads',
        'revision',
        'schemaFilter',
        'selection',
        'status',
        'tabs',
        'tier',
        'watch',
        'zoom',
      ].sort(),
    );
    expect(state).toMatchObject({
      status: 'ready',
      folder: { kind: 'opfs', name: 'example-shop' },
      models: [{ dir: '', name: '쇼핑몰' }],
      model: '',
      tabs: ['catalog'],
      activeTab: 'catalog',
      selection: { entity: 'order' },
      names: 'logical',
      level: 'attribute',
      watch: 'observer',
      issues: { errors: 0, warnings: 0 },
      notices: [],
    });
    expect(state.schemaFilter).toBeUndefined();
    h.store.setState({ notices: [{ kind: 'reload-error', reason: 'x' }] });
    expect(erd.state().notices).toEqual(['reload-error']);
  });

  test('returns frozen copies: changing them changes nothing in the app', async () => {
    const { h, erd } = await setUp();
    const state = erd.state();
    expect(Object.isFrozen(state)).toBe(true);
    expect(Object.isFrozen(state.tabs)).toBe(true);
    expect(() => (state.tabs as string[]).push('x')).toThrow(TypeError);
    const model = erd.model()!;
    expect(Object.isFrozen(model.entities[0].data)).toBe(true);
    expect(model).not.toBe(h.store.getState().loaded?.model);
    expect(model).toEqual(h.store.getState().loaded?.model);
    expect(h.store.getState().tabs).toEqual(['catalog']);
    expect(Object.isFrozen(erd.issues())).toBe(true);
  });

  test('model() and issues() are those of the model shown, null and empty before', async () => {
    const h = (harness = setUpController());
    const host: { __erd?: ErdDebug } = {};
    const erd = installDebug(host, h.controller);
    expect(host.__erd).toBe(erd);
    expect(erd.model()).toBeNull();
    expect(erd.issues()).toEqual([]);
    expect(erd.state().status).toBe('start');
    expect(erd.state().folder).toBeNull();
  });

  test('generation counts folders and models opened', async () => {
    const { h, erd } = await setUp();
    expect(erd.state().generation).toEqual({ folder: 1, model: 1 });
    await h.store.getState().openExample();
    await h.settle();
    expect(erd.state().generation).toEqual({ folder: 2, model: 2 });
  });

  test('reloads and revision follow the reloads of the folder', async () => {
    const { h, erd } = await setUp();
    const root = h.opfs.get('example-shop')!;
    h.watchOf(root).signal();
    await h.settle();
    expect(erd.state()).toMatchObject({ reloads: 1, revision: 0 });
    const fs = h.copies[0];
    const text = await fs.readText('entities/tag.yaml');
    await fs.writeText(
      'entities/tag.yaml',
      text.replace('name: 태그\n', 'name: 꼬리표\n'),
    );
    h.watchOf(root).signal();
    await h.settle();
    expect(erd.state()).toMatchObject({ reloads: 2, revision: 1 });
  });

  test('openOpfsFolder opens that OPFS folder as an opfs folder', async () => {
    const { h, erd } = await setUp();
    h.opfs.set('mine', h.opfs.get('example-shop')!);
    await erd.openOpfsFolder('mine');
    await h.settle();
    expect(erd.state().folder).toEqual({ kind: 'opfs', name: 'mine' });
    await expect(erd.openOpfsFolder('nowhere')).rejects.toMatchObject({
      name: 'NotFoundError',
    });
  });

  test('view() is the open tab’s nodes and lines from src/view, follows the tab, names and level, and is frozen', async () => {
    const { h, erd } = await setUp();
    h.store.getState().openTab('sales');
    const view = erd.view();
    expect(Object.isFrozen(view.nodes[0])).toBe(true);
    expect(view.tab).toBe('sales');
    expect(view.nodes.find((node) => node.id === 'order')).toMatchObject({
      kind: 'entity',
      x: 380,
      y: 40,
      width: 240,
      height: 177,
      title: '주문',
    });
    expect(
      view.edges.find((edge) => edge.id === 'order_ships_to')?.points[0],
    ).toEqual({ x: 236, y: 406 });
    h.store.getState().setNames('physical');
    h.store.getState().setLevel('entity');
    expect(erd.view().nodes.find((node) => node.id === 'order')).toMatchObject({
      title: 'ORDERS',
      height: 32,
      rows: [],
    });
    h.store.getState().openTab('*');
    expect(erd.view().nodes.some((node) => node.kind === 'ghost')).toBe(false);
    expect(erd.view().tab).toBe('*');
  });

  test('view() is empty with no model shown', () => {
    const h = (harness = setUpController());
    const erd = installDebug({}, h.controller);
    expect(erd.view()).toEqual({ tab: null, nodes: [], edges: [] });
  });
});
