import { afterEach, describe, expect, test } from 'vitest';
import { installDebug, type ErdDebug } from './debug';
import { createMemoryFileSystem } from '@erdmaker/core';
import {
  fakeHandle,
  setUpController,
  type Harness,
} from './testing/controller';
import { LOG_LIMIT } from './state/edit';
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
  test('has version 1, the six names of F09 appendix F and the four of F10', async () => {
    const { erd } = await setUp();
    expect(erd.version).toBe(1);
    expect(Object.keys(erd).sort()).toEqual(
      [
        'commands',
        'execute',
        'redo',
        'undo',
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
        'edit',
        'folder',
        'generation',
        'issues',
        'level',
        'model',
        'models',
        'names',
        'notices',
        'relationship',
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
      edit: {
        permission: 'granted',
        save: 'idle',
        pending: false,
        canUndo: false,
        canRedo: false,
      },
    });
    expect(Object.keys(state.edit).sort()).toEqual(
      ['canRedo', 'canUndo', 'pending', 'permission', 'save'].sort(),
    );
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
      height: 149,
      title: '주문',
    });
    expect(
      view.edges.find((edge) => edge.id === 'order_ships_to')?.points[0],
    ).toEqual({ x: 200, y: 395 });
    h.store.getState().setNames('physical');
    h.store.getState().setLevel('entity');
    expect(erd.view().nodes.find((node) => node.id === 'order')).toMatchObject({
      title: 'ORDERS',
      height: 26,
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

describe('window.__erd 편집 (F10 FR-18, 부록 F)', () => {
  const rename = (name: string) => ({
    type: 'entity.update',
    id: 'order',
    set: { name },
  });

  test('AC-19: execute runs the command as debug; state, revision and the log follow; whenIdle waits for the write', async () => {
    const { h, erd } = await setUp();
    const result = await erd.execute(rename('가'));
    expect(result).toEqual({ ok: true, changed: true });
    expect(erd.state()).toMatchObject({
      revision: 1,
      edit: { pending: true, canUndo: true, save: 'saving' },
    });
    await erd.whenIdle();
    // Settled right after the write: the file says it.
    expect(await h.copies[0].readText('entities/order.yaml')).toContain(
      'name: 가\n',
    );
    expect(erd.state().edit).toMatchObject({ save: 'saved', pending: false });
    expect(erd.commands()).toEqual([
      { seq: 1, kind: 'reset', model: '', reason: 'open' },
      {
        seq: 2,
        kind: 'execute',
        origin: 'debug',
        model: '',
        command: rename('가'),
        ok: true,
        changed: true,
      },
    ]);
  });

  test('AC-19: undo and redo as debug; nothing to redo is a refusal logged without a toast', async () => {
    const { h, erd } = await setUp();
    await erd.execute(rename('가'));
    await expect(erd.undo()).resolves.toEqual({ ok: true, changed: true });
    await expect(erd.redo()).resolves.toEqual({ ok: true, changed: true });
    await expect(erd.redo()).resolves.toMatchObject({
      ok: false,
      code: 'nothing-to-redo',
    });
    expect(erd.commands().slice(-3)).toEqual([
      { seq: 3, kind: 'undo', origin: 'debug', model: '', ok: true },
      { seq: 4, kind: 'redo', origin: 'debug', model: '', ok: true },
      {
        seq: 5,
        kind: 'redo',
        origin: 'debug',
        model: '',
        ok: false,
        code: 'nothing-to-redo',
      },
    ]);
    expect(h.store.getState().toast).toBeNull();
    await h.settle();
  });

  test("AC-19: a wrong command is invalid-command with the core's words, and logged", async () => {
    const { erd } = await setUp();
    const result = await erd.execute({ type: 'entity.nope' });
    expect(result).toMatchObject({ ok: false, code: 'invalid-command' });
    expect((result as { message: string }).message.length).toBeGreaterThan(0);
    expect(erd.commands().at(-1)).toEqual({
      seq: 2,
      kind: 'execute',
      origin: 'debug',
      model: '',
      command: { type: 'entity.nope' },
      ok: false,
      code: 'invalid-command',
    });
  });

  test('an input that cannot be cloned is logged as null and refused by the core', async () => {
    const { erd } = await setUp();
    const odd = { type: 'entity.update', id: 'order', set: { name: () => 1 } };
    await expect(erd.execute(odd)).resolves.toMatchObject({
      ok: false,
      code: 'invalid-command',
    });
    expect(erd.commands().at(-1)).toMatchObject({
      kind: 'execute',
      command: null,
      ok: false,
    });
  });

  test('commands() is a frozen copy; the log keeps the last 1,000 lines', async () => {
    const { erd } = await setUp();
    const log = erd.commands();
    expect(Object.isFrozen(log)).toBe(true);
    expect(Object.isFrozen(log[0])).toBe(true);
    expect(Object.isFrozen(log)).toBe(true);
    expect(() => (log as unknown[]).push(1)).toThrow(TypeError);
    for (let i = 0; i < LOG_LIMIT; i++) {
      await erd.execute({ type: 'entity.nope' });
    }
    const kept = erd.commands();
    expect(kept).toHaveLength(LOG_LIMIT);
    expect(kept[0].seq).toBe(2);
    expect(kept.at(-1)!.seq).toBe(LOG_LIMIT + 1);
    expect(Object.isFrozen((kept[0] as { command: object }).command)).toBe(
      true,
    );
  });

  test('another folder starts the log again at 1', async () => {
    const { h, erd } = await setUp();
    await erd.execute(rename('가'));
    await h.settle();
    await h.store.getState().openExample();
    await h.settle();
    expect(erd.commands()).toEqual([
      { seq: 1, kind: 'reset', model: '', reason: 'open' },
    ]);
  });

  test('AC-23: not editable and not writable are answered, not logged (AC-03: a replay could not give them)', async () => {
    const h = (harness = setUpController());
    const erd = installDebug({}, h.controller);
    await expect(erd.execute(rename('가'))).resolves.toEqual({
      ok: false,
      code: 'not-editable',
      message: 'the model cannot be edited now',
    });
    const root = fakeHandle('shop');
    h.adapters.set(root, createMemoryFileSystem(example()));
    h.writeAccess.set(root, 'prompt');
    h.writeAnswers.set(root, 'prompt');
    await h.openPicked(root);
    // No user activation: the request is refused (FR-18).
    await expect(erd.execute(rename('가'))).resolves.toEqual({
      ok: false,
      code: 'not-writable',
      message: 'no permission to write the folder',
    });
    expect(erd.commands().map((line) => line.kind)).toEqual(['reset']);
    expect(erd.state().edit.permission).toBe('prompt');
  });
});

describe('단계 2 리뷰 1회차: 기록의 사본', () => {
  test('#9: a command holding a typed array is refused, logged, and commands() still reads', async () => {
    const { erd } = await setUp();
    const odd = {
      type: 'entity.update',
      id: 'order',
      set: { name: new Uint8Array([1, 2]) },
    };
    await expect(erd.execute(odd)).resolves.toMatchObject({
      ok: false,
      code: 'invalid-command',
    });
    const log = erd.commands();
    const last = log.at(-1) as { command: { set: { name: unknown } } };
    expect(last).toMatchObject({ kind: 'execute', ok: false });
    expect(Object.isFrozen(last)).toBe(true);
    expect(Object.isFrozen(last.command)).toBe(true);
    expect(Object.isFrozen(last.command.set)).toBe(true);
    expect([...(last.command.set.name as Uint8Array)]).toEqual([1, 2]);
    // What a caller does to the copy never reaches the log.
    (last.command.set.name as Uint8Array)[0] = 9;
    const again = erd.commands().at(-1) as typeof last;
    expect([...(again.command.set.name as Uint8Array)]).toEqual([1, 2]);
  });
});
