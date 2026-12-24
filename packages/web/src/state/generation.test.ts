import { createMemoryFileSystem } from '@erdmaker/core';
import { afterEach, describe, expect, test } from 'vitest';
import {
  createDeferredFileSystem,
  createSnapshottingFileSystem,
  type DeferredFileSystem,
} from '../testing/deferred-fs';
import { lines, tinyModel, under } from '../testing/example';
import {
  fakeHandle,
  setUpController,
  type Harness,
} from '../testing/controller';
import { createMemoryKeyValueStore } from './kv';
import { FOLDER_KEY, STATE_KEY, type RememberedState } from './memory';

let harness: Harness | undefined;
afterEach(() => {
  harness?.tearDown();
  harness = undefined;
});

/** A project with models `a` (IDEF1X, so it has a notice) and `b`, behind a deferred adapter. */
function project(h: Harness, name = 'project') {
  const root = fakeHandle(name);
  const fs: DeferredFileSystem = createDeferredFileSystem(
    createMemoryFileSystem({
      ...under('a', tinyModel('a', { manifest: 'notation: idef1x\n' })),
      ...under('b', tinyModel('b')),
    }),
  );
  h.adapters.set(root, fs);
  return { root, fs };
}

const setUp = () => {
  harness = setUpController();
  return harness;
};

/** Lets promises run without moving the clock. */
const flush = async (h: Harness, turns = 5) => {
  for (let i = 0; i < turns; i++) await h.clock.flush();
};

/** Starts a reload of the current model: a signal and the 300 ms gathering. */
async function startReload(h: Harness, root: FileSystemDirectoryHandle) {
  h.watchOf(root).signal();
  await h.clock.advance(300);
}

describe('AC-29 세대', () => {
  test('AC-29 G1: a reload of a, overtaken by switching to b, is dropped and b is read once more', async () => {
    const h = setUp();
    const { root, fs } = project(h);
    await h.openPicked(root);
    expect(h.store.getState().model).toBe('a');
    expect(h.store.getState().notices.map((n) => n.kind)).toEqual(['notation']);

    // Held once a's model is being read: the model list is already found.
    fs.hold('a/model.yaml');
    await startReload(h, root);
    expect(fs.waiting()).toBe(1);
    await h.store.getState().selectModel('b');
    expect(h.store.getState().model).toBe('b');
    expect(h.store.getState().reloads).toBe(0);

    fs.release('a/model.yaml');
    await h.settle();
    const state = h.store.getState();
    expect(state.model).toBe('b');
    expect(state.loaded?.model.manifest?.data.id).toBe('b');
    expect(state.notices).toEqual([]);
    expect(state.issues).toEqual({ errors: 0, warnings: 0 });
    // The dropped reload did not count; the signal it stood for read b once.
    expect(state.reloads).toBe(1);
    expect(state.revision).toBe(0);
    const memory = (await h.kv.get(STATE_KEY)) as RememberedState;
    expect(memory.lastModel).toBe('b');
  });

  test('AC-29 G1 address: the dropped reload of a writes no address; the address stays b’s', async () => {
    const h = setUp();
    const { root, fs } = project(h);
    await h.openPicked(root);
    expect(h.win.location.hash).toBe('#/m/a/all');

    fs.hold('a/model.yaml');
    await startReload(h, root);
    await h.store.getState().selectModel('b');
    expect(h.win.location.hash).toBe('#/m/b/all');
    const switched = h.replaced.length;

    fs.release('a/model.yaml');
    await h.settle();
    expect(h.store.getState().model).toBe('b');
    expect(h.win.location.hash).toBe('#/m/b/all');
    // Nothing of a was written once b was chosen.
    expect(
      h.replaced.slice(switched).filter((hash) => hash.startsWith('#/m/a')),
    ).toEqual([]);
  });

  test('AC-29 G2: of two switches under way, the last chosen wins in either order', async () => {
    for (const first of ['b', 'a'] as const) {
      const h = setUpController();
      const { root, fs } = project(h);
      await h.openPicked(root);
      fs.hold('a/');
      fs.hold('b/');
      const toA = h.store.getState().selectModel('a');
      const toB = h.store.getState().selectModel('b');
      await flush(h);
      fs.release(`${first}/`);
      await flush(h, 20);
      fs.release(first === 'b' ? 'a/' : 'b/');
      await Promise.all([toA, toB]);
      await h.settle();
      expect(h.store.getState().model).toBe('b');
      expect(h.store.getState().loaded?.model.manifest?.data.id).toBe('b');
      expect(h.store.getState().switching).toBeNull();
      expect(h.store.getState().generation.model).toBe(3);
      h.tearDown();
    }
  });

  test('AC-29 G3: folder A read late after B was opened changes nothing; the memory is B’s', async () => {
    const h = setUp();
    const a = project(h, 'A');
    const b = fakeHandle('B');
    h.adapters.set(b, createMemoryFileSystem(under('beta', tinyModel('beta'))));
    a.fs.hold('');
    h.picks.push(a.root);
    const openingA = h.store.getState().openFolder();
    await flush(h);
    expect(a.fs.waiting()).toBe(1);
    await h.openPicked(b);
    a.fs.release('');
    await openingA;
    await h.settle();
    const state = h.store.getState();
    expect(state.folder).toEqual({ kind: 'picked', name: 'B' });
    expect(state.model).toBe('beta');
    expect(state.models).toEqual([{ dir: 'beta', name: 'beta' }]);
    expect(await h.kv.get(FOLDER_KEY)).toMatchObject({ name: 'B' });
    const memory = (await h.kv.get(STATE_KEY)) as RememberedState;
    expect(Object.keys(memory.models)).toEqual(['beta']);
    expect(
      h.puts.some((put) => JSON.stringify(put.value).includes('"A"')),
    ).toBe(false);
  });

  test('AC-29 G4: a memory write of A waiting its 500 ms is dropped when B opens', async () => {
    const h = setUp();
    const a = project(h, 'A');
    const b = fakeHandle('B');
    const bfs = createDeferredFileSystem(
      createMemoryFileSystem(under('beta', tinyModel('beta'))),
    );
    h.adapters.set(b, bfs);
    await h.openPicked(a.root);
    const before = h.puts.length;
    // A change of A's view: its memory write waits 500 ms.
    h.store.getState().setRightPanelWidth(400);
    expect(h.clock.pending()).toBe(1);
    await h.clock.advance(100);
    // B is still being read when A's write would have been due.
    bfs.hold('');
    h.picks.push(b);
    const opening = h.store.getState().openFolder();
    await h.clock.advance(0);
    expect(h.store.getState().status).toBe('loading');
    // A's waiting write is gone the moment B begins, not only checked later.
    expect(h.clock.pending()).toBe(0);
    await h.clock.advance(1_000);
    expect(h.puts.slice(before)).toEqual([]);
    bfs.release('');
    await opening;
    await h.settle();
    const after = h.puts.slice(before);
    // A's memory holds its model `a`; nothing of it is written after B opens.
    expect(after.some((put) => JSON.stringify(put.value).includes('"a"'))).toBe(
      false,
    );
    expect(after.map((put) => put.key)).toEqual(['folder', 'state']);
    expect(after[0].value).toMatchObject({ name: 'B' });
  });

  test('AC-29 G5: after B opens, A’s watch callback and gathering timer start no reload', async () => {
    const h = setUp();
    const a = project(h, 'A');
    const b = fakeHandle('B');
    h.adapters.set(b, createMemoryFileSystem(under('beta', tinyModel('beta'))));
    await h.openPicked(a.root);
    const watchA = h.watchOf(a.root);
    watchA.signal();
    await h.clock.advance(100);
    await h.openPicked(b);
    expect(watchA.stopped).toBe(true);
    watchA.signal();
    await h.clock.advance(3_000);
    await h.settle();
    expect(h.store.getState().reloads).toBe(0);
    expect(h.store.getState().model).toBe('beta');
  });

  test('AC-29 G6: whenIdle waits for the gathering timer, the reload and two frames', async () => {
    const h = setUp();
    const { root } = project(h);
    await h.openPicked(root);
    h.frames.setManual(true);

    h.watchOf(root).signal();
    let idle = false;
    void h.controller.whenIdle().then(() => {
      idle = true;
    });
    await flush(h);
    expect(idle).toBe(false);
    await h.clock.advance(299);
    expect(idle).toBe(false);
    expect(h.store.getState().reloads).toBe(0);
    await h.clock.advance(1);
    expect(h.store.getState().reloads).toBe(1);
    await flush(h);
    expect(idle).toBe(false);
    expect(h.frames.waiting()).toBe(1);
    h.frames.release();
    await flush(h);
    expect(idle).toBe(true);
  });

  test('AC-29 G7: a signal during a reload makes whenIdle wait for the second reload too', async () => {
    const h = setUp();
    const { root, fs } = project(h);
    await h.openPicked(root);
    fs.hold('a/');
    await startReload(h, root);
    h.watchOf(root).signal();
    let idle = false;
    let reloadsWhenIdle = -1;
    void h.controller.whenIdle().then(() => {
      idle = true;
      reloadsWhenIdle = h.store.getState().reloads;
    });
    await h.clock.advance(1_000);
    expect(idle).toBe(false);
    fs.release('a/');
    await h.settle();
    expect(idle).toBe(true);
    expect(reloadsWhenIdle).toBe(2);
  });

  test('AC-29 G8: a switch while whenIdle waits makes it wait for the new model', async () => {
    const h = setUp();
    const { root, fs } = project(h);
    await h.openPicked(root);
    h.watchOf(root).signal();
    let idle = false;
    void h.controller.whenIdle().then(() => {
      idle = true;
    });
    fs.hold('b/');
    void h.store.getState().selectModel('b');
    await h.clock.advance(2_000);
    expect(idle).toBe(false);
    expect(h.store.getState().switching).toBe('b');
    fs.release('b/');
    await h.settle();
    expect(idle).toBe(true);
    expect(h.store.getState().model).toBe('b');
    expect(h.store.getState().switching).toBeNull();
  });
});

describe('세대의 틈 (단계 4 리뷰)', () => {
  /** Models `a` and `b` (named `old`), `b/model.yaml` read early and given late. */
  async function switchOverTaken() {
    const h = setUp();
    const root = fakeHandle('p');
    const inner = createMemoryFileSystem({
      ...under('a', tinyModel('a')),
      ...under('b', tinyModel('b', { name: 'old' })),
    });
    const fs = createSnapshottingFileSystem(inner);
    h.adapters.set(root, fs);
    await h.openPicked(root);
    fs.arm('b/model.yaml');
    const switching = h.store.getState().selectModel('b');
    await flush(h);
    await inner.writeText(
      'b/model.yaml',
      lines('formatVersion: "0.1"', 'id: b', 'name: new'),
    );
    return { h, root, fs, switching };
  }
  const shownName = (h: Harness) =>
    h.store.getState().loaded?.model.manifest?.data.name;

  test('R1: a switch that read b before a change, ending after the reload, does not cover the newer b', async () => {
    const { h, root, fs, switching } = await switchOverTaken();
    h.watchOf(root).signal();
    await h.clock.advance(300);
    await flush(h, 20);
    expect(h.store.getState().model).toBe('b');
    expect(shownName(h)).toBe('new');
    expect(h.store.getState().switching).toBeNull();
    fs.go();
    await switching;
    await h.settle();
    expect(shownName(h)).toBe('new');
  });

  test('R1: the same switch ending before the reload is written over by the newer b', async () => {
    const { h, root, fs, switching } = await switchOverTaken();
    fs.go();
    await switching;
    expect(shownName(h)).toBe('old');
    h.watchOf(root).signal();
    await h.settle();
    expect(shownName(h)).toBe('new');
    expect(h.store.getState().revision).toBe(1);
  });

  test('a state change while whenIdle waits for the frames makes it wait two more', async () => {
    const h = setUp();
    const { root } = project(h);
    await h.openPicked(root);
    h.frames.setManual(true);
    let idle = false;
    void h.controller.whenIdle().then(() => {
      idle = true;
    });
    await flush(h);
    expect(h.frames.waiting()).toBe(1);
    // Not remembered, so no memory write: only the change itself counts.
    h.store.getState().select({ entity: 'thing' });
    h.frames.release();
    await flush(h);
    expect(idle).toBe(false);
    expect(h.frames.waiting()).toBe(1);
    h.frames.release();
    await flush(h);
    expect(idle).toBe(true);
  });

  test('R2: whenIdle does not wait for a memory write of an older folder that never ends', async () => {
    const base = createMemoryKeyValueStore();
    let hang = false;
    harness = setUpController({
      kv: {
        get: (key) => base.get(key),
        put: (key, value) =>
          hang ? new Promise<boolean>(() => undefined) : base.put(key, value),
      },
    });
    const h = harness;
    const a = fakeHandle('A');
    h.adapters.set(a, createMemoryFileSystem(under('a', tinyModel('a'))));
    const b = fakeHandle('B');
    h.adapters.set(b, createMemoryFileSystem(under('b', tinyModel('b'))));
    await h.openPicked(a);
    h.store.getState().setLevel('key');
    hang = true;
    await h.clock.advance(500);
    hang = false;
    // settle() throws when the app never goes idle.
    await h.openPicked(b);
    expect(h.store.getState().model).toBe('b');
  });

  for (let n = 0; n < 14; n++) {
    test(`R3.${n}: the example opened ${n} microtask(s) after a reload's second probe: the reload writes nothing`, async () => {
      let armed = false;
      let probes = 0;
      const nest = (k: number, run: () => void) => {
        if (k === 0) run();
        else queueMicrotask(() => nest(k - 1, run));
      };
      const h = (harness = setUpController({
        example: tinyModel('ex'),
        files: {
          probeRoot: () => {
            if (armed && ++probes === 2) {
              armed = false;
              nest(n, () => void h.store.getState().openExample());
            }
            return Promise.resolve('alive');
          },
        },
      }));
      const root = fakeHandle('p');
      h.adapters.set(root, createMemoryFileSystem(under('a', tinyModel('a'))));
      await h.openPicked(root);
      armed = true;
      h.watchOf(root).signal();
      await h.clock.advance(300);
      await h.settle();
      const state = h.store.getState();
      expect(state.folder?.name).toBe('example-shop');
      expect(state.model).toBe('');
      expect(state.status).toBe('ready');
      expect(state.reloads).toBe(0);
    });
  }
});
