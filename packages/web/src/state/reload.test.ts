import { createMemoryFileSystem, type FileSystemAdapter } from '@erdmaker/core';
import { afterEach, describe, expect, test } from 'vitest';
import { createHandleFileSystem } from '../fs/handle-fs';
import { probeRoot } from '../fs/probe';
import { createFakeFolder } from '../fs/testing/fake-handle';
import {
  addFolder,
  fakeHandle,
  setUpController,
  type Harness,
} from '../testing/controller';
import {
  createDeferredFileSystem,
  createSnapshottingFileSystem,
} from '../testing/deferred-fs';
import { example, lines, tinyModel, under } from '../testing/example';

let harness: Harness | undefined;
afterEach(() => {
  harness?.tearDown();
  harness = undefined;
});

const setUp = (...args: Parameters<typeof setUpController>) => {
  harness = setUpController(...args);
  return harness;
};

const kinds = (h: Harness) => h.store.getState().notices.map((n) => n.kind);

/** A signal from the watcher of `root`, then until idle. */
async function change(h: Harness, root: FileSystemDirectoryHandle) {
  h.watchOf(root).signal();
  await h.settle();
}

/** The example opened as a picked folder over a memory adapter. */
async function openExample(h: Harness) {
  const { root, fs } = addFolder(h, 'shop', example());
  await h.openPicked(root);
  return { root, fs };
}

const entityNames = (h: Harness) =>
  h.store.getState().loaded?.model.entities.map((e) => e.data.name);

describe('AC-11·AC-24 다시 읽기', () => {
  test('AC-11: a reload that reads the same leaves the state and counts one reload', async () => {
    const h = setUp();
    const { root, fs } = await openExample(h);
    const before = h.store.getState();
    await fs.writeText(
      'entities/tag.yaml',
      await fs.readText('entities/tag.yaml'),
    );
    await change(h, root);
    const after = h.store.getState();
    expect(after.reloads).toBe(1);
    expect(after.revision).toBe(0);
    expect(after.loaded).toBe(before.loaded);
  });

  test('AC-11: a changed entity file replaces the model and the revision rises', async () => {
    const h = setUp();
    const { root, fs } = await openExample(h);
    const text = await fs.readText('entities/tag.yaml');
    await fs.writeText(
      'entities/tag.yaml',
      text.replace('name: 태그\n', 'name: 꼬리표\n'),
    );
    await change(h, root);
    expect(h.store.getState().revision).toBe(1);
    expect(h.store.getState().reloads).toBe(1);
    expect(entityNames(h)).toContain('꼬리표');
    expect(entityNames(h)).not.toContain('태그');
  });

  test('AC-11: a dot-named entity file is part of the model', async () => {
    const h = setUp();
    const { root, fs } = await openExample(h);
    await fs.writeText(
      'entities/.hidden.yaml',
      (await fs.readText('entities/tag.yaml'))
        .replace('id: tag\n', 'id: hidden\n')
        .replace('name: 태그\n', 'name: 숨은\n'),
    );
    await change(h, root);
    expect(entityNames(h)).toContain('숨은');
    await fs.remove('entities/.hidden.yaml');
    await change(h, root);
    expect(entityNames(h)).not.toContain('숨은');
    expect(h.store.getState().revision).toBe(2);
  });

  test('AC-11: tabs, selection, filter and names stay through a change', async () => {
    const h = setUp();
    const { root, fs } = await openExample(h);
    const app = h.store.getState();
    app.openTab('sales');
    app.setNames('physical');
    app.openTab('*');
    app.select({ entity: 'order', attribute: 'ord_no' });
    await h.settle();
    // The names went into sales's layout (F10 FR-12): one edit, written.
    expect(JSON.parse(await fs.readText('layouts/sales.json')).display).toEqual(
      { level: 'attribute', names: 'physical' },
    );
    expect(h.store.getState().revision).toBe(1);
    const text = await fs.readText('entities/tag.yaml');
    await fs.writeText(
      'entities/tag.yaml',
      text.replace('name: 태그\n', 'name: 꼬리표\n'),
    );
    await change(h, root);
    const state = h.store.getState();
    expect(state.revision).toBe(2);
    expect(state.tabs).toEqual(['catalog', 'sales', '*']);
    expect(state.activeTab).toBe('*');
    expect(state.selection).toEqual({ entity: 'order', attribute: 'ord_no' });
    // Read back from the layout after the outside change.
    h.store.getState().openTab('sales');
    expect(h.store.getState().names).toBe('physical');
  });

  test('AC-11: the tab of a removed area closes and the left neighbour opens', async () => {
    const h = setUp();
    const { root, fs } = await openExample(h);
    const app = h.store.getState();
    app.openTab('sales');
    app.openTab('party');
    await fs.remove('subject-areas/party.yaml');
    await change(h, root);
    expect(h.store.getState().tabs).toEqual(['catalog', 'sales']);
    // The left neighbour, not the default tab `catalog`.
    expect(h.store.getState().activeTab).toBe('sales');
    expect(h.store.getState().display).not.toHaveProperty('party');
  });

  test('AC-11: with no tab left of a removed one, the default tab opens', async () => {
    const h = setUp();
    const { root, fs } = await openExample(h);
    await fs.remove('subject-areas/catalog.yaml');
    await fs.remove('layouts/catalog.json');
    await change(h, root);
    // The tree's first area is now `party` (group master).
    expect(h.store.getState().tabs).toEqual(['party']);
    expect(h.store.getState().activeTab).toBe('party');
  });

  test('AC-11: the selection of a removed entity is let go', async () => {
    const h = setUp();
    const { root, fs } = await openExample(h);
    h.store.getState().select({ entity: 'tag' });
    await fs.remove('entities/tag.yaml');
    await change(h, root);
    expect(h.store.getState().revision).toBe(1);
    expect(h.store.getState().selection).toBeNull();
  });

  test('AC-11: the filter of a schema no longer there goes back to all', async () => {
    const h = setUp();
    const files = tinyModel('m', {
      manifest: lines('schemas:', '  - name: sales'),
      entities: ['a'],
    });
    files['entities/a.yaml'] += lines('physical:', '  schema: sales');
    const { root, fs } = addFolder(h, 'm', files);
    await h.openPicked(root);
    h.store.getState().setSchemaFilter('sales');
    await fs.writeText('model.yaml', tinyModel('m')['model.yaml']);
    await fs.writeText(
      'entities/a.yaml',
      tinyModel('m', { entities: ['a'] })['entities/a.yaml'],
    );
    await change(h, root);
    expect(h.store.getState().revision).toBe(1);
    expect(h.store.getState().schemaFilter).toBeUndefined();
  });

  test('AC-11: when the shown model’s folder is gone, the first model shows with a notice', async () => {
    const h = setUp();
    const { root, fs } = addFolder(h, 'p', {
      ...under('a', tinyModel('a')),
      ...under('b', tinyModel('b')),
    });
    await h.openPicked(root);
    await h.store.getState().selectModel('b');
    await h.settle();
    const generation = h.store.getState().generation.model;
    for (const path of Object.keys(under('b', tinyModel('b'))))
      await fs.remove(path);
    await change(h, root);
    const state = h.store.getState();
    expect(state.model).toBe('a');
    expect(state.status).toBe('ready');
    expect(state.notices).toEqual([
      { kind: 'model-moved', from: 'b', to: 'a' },
    ]);
    expect(state.generation.model).toBe(generation + 1);
    expect(state.models).toEqual([{ dir: 'a', name: 'a' }]);
  });

  test('AC-11: a read that fails once is tried again 300 ms later', async () => {
    const h = setUp();
    const root = (await openExample(h)).root;
    const fs = createDeferredFileSystem(h.adapters.get(root)!);
    h.adapters.set(root, fs);
    await h.openPicked(root);
    const reloads = h.store.getState().reloads;
    fs.failNext(
      'readText',
      'entities/',
      new Error('the file is being written'),
    );
    h.watchOf(root).signal();
    await h.clock.advance(300);
    expect(h.store.getState().reloads).toBe(reloads);
    expect(h.clock.pending()).toBe(1);
    await h.clock.advance(299);
    expect(h.store.getState().reloads).toBe(reloads);
    await h.clock.advance(1);
    expect(h.store.getState().reloads).toBe(reloads + 1);
    expect(kinds(h)).toEqual([]);
  });

  test('AC-11: a read that fails twice keeps the model and shows the reason; the next good read lowers it', async () => {
    const h = setUp();
    const { root, fs: inner } = await openExample(h);
    const fs = createDeferredFileSystem(inner);
    h.adapters.set(root, fs);
    await h.openPicked(root);
    const loaded = h.store.getState().loaded;
    fs.failNext('readText', 'entities/', new Error('busy'));
    fs.failNext('readText', 'entities/', new Error('still busy'));
    await change(h, root);
    expect(h.store.getState().notices).toEqual([
      { kind: 'reload-error', reason: 'still busy' },
    ]);
    expect(h.store.getState().loaded).toBe(loaded);
    expect(h.store.getState().status).toBe('ready');
    await change(h, root);
    expect(kinds(h)).toEqual([]);
    expect(h.store.getState().revision).toBe(0);
  });

  test('AC-11: the folder gone between the two probes drops what was read', async () => {
    const h = setUp();
    const { root, fs } = await openExample(h);
    const text = await fs.readText('entities/tag.yaml');
    await fs.writeText(
      'entities/tag.yaml',
      text.replace('name: 태그\n', 'name: 꼬리표\n'),
    );
    h.probes.set(root, ['alive', 'missing']);
    await change(h, root);
    expect(entityNames(h)).toContain('태그');
    expect(h.store.getState().revision).toBe(0);
    expect(h.store.getState().reloads).toBe(0);
    expect(kinds(h)).toEqual(['folder-lost']);
    expect(h.store.getState().watch).toBe('off');
    expect(h.watchOf(root).stopped).toBe(true);
  });

  test('AC-11: the watcher telling the folder is lost shows the band; opening it again lowers it', async () => {
    const h = setUp();
    const { root } = await openExample(h);
    h.watchOf(root).deps.onLost?.('missing');
    expect(kinds(h)).toEqual(['folder-lost']);
    expect(h.store.getState().status).toBe('ready');
    await h.store.getState().reopenLost();
    await h.settle();
    expect(kinds(h)).toEqual([]);
    expect(h.store.getState().watch).toBe('observer');
  });
});

describe('AC-11 다시 읽기 (단계 4 리뷰)', () => {
  test('AC-11: only the issues changing shows the new issues; the model and the revision stay (F10 FR-07 3번)', async () => {
    const h = setUp();
    const { root, fs } = addFolder(h, 'p', under('m', tinyModel('m')));
    await h.openPicked(root);
    const errors = h.store.getState().issues.errors;
    const model = h.store.getState().loaded?.model;
    // A model.yaml inside the model folder is a P02 of the model (P-13).
    await fs.writeText('m/inner/model.yaml', tinyModel('inner')['model.yaml']);
    await change(h, root);
    expect(h.store.getState().revision).toBe(0);
    expect(h.store.getState().loaded?.model).toBe(model);
    expect(h.store.getState().issues.errors).toBe(errors + 1);
  });

  test('AC-11: a model unreadable at opening (P-11) comes back with its remembered tabs', async () => {
    const h = setUp();
    const { root, fs } = await openExample(h);
    h.store.getState().openTab('sales');
    await h.settle();
    const flaky = createDeferredFileSystem(fs);
    flaky.failNext('readText', 'model.yaml', new Error('busy'));
    flaky.failNext('readText', 'model.yaml', new Error('busy'));
    h.adapters.set(root, flaky);
    h.picks.push(root);
    // Not awaited first: the second try waits 300 ms on the fake clock.
    const opening = h.store.getState().openFolder();
    await h.clock.flush();
    expect(h.store.getState().status).toBe('loading');
    await h.settle();
    await opening;
    expect(h.store.getState().status).toBe('model-error');
    expect(kinds(h)).toEqual(['reload-error']);
    await change(h, root);
    const state = h.store.getState();
    expect(state.status).toBe('ready');
    expect(state.tabs).toEqual(['catalog', 'sales']);
    expect(state.activeTab).toBe('sales');
    expect(kinds(h)).toEqual([]);
  });

  test('AC-11: a switch to c that vanishes keeps the shown model b, with no moved band', async () => {
    const h = setUp();
    const root = fakeHandle('p');
    const inner = createMemoryFileSystem({
      ...under('a', tinyModel('a')),
      ...under('b', tinyModel('b')),
      ...under('c', tinyModel('c')),
    });
    const fs = createSnapshottingFileSystem(inner);
    h.adapters.set(root, fs);
    await h.openPicked(root);
    await h.store.getState().selectModel('b');
    await h.settle();
    fs.arm('c/model.yaml');
    const switching = h.store.getState().selectModel('c');
    await h.clock.flush();
    await inner.remove('c/model.yaml');
    await inner.remove('c/entities/thing.yaml');
    await change(h, root);
    expect(h.store.getState().model).toBe('b');
    expect(h.store.getState().switching).toBeNull();
    expect(kinds(h)).toEqual([]);
    fs.go();
    await switching;
    await h.settle();
    // The dropped switch shows nothing of c.
    expect(h.store.getState().model).toBe('b');
    expect(h.store.getState().models.map((m) => m.dir)).toEqual(['a', 'b']);
  });
});

describe('AC-24 폴더를 잃음과 모델 없음 (가짜 핸들)', () => {
  /** The example in a fake folder, read through the real adapter and probe. */
  async function openFake() {
    const folder = createFakeFolder(example(), 'shop');
    const h = setUp({
      files: {
        fsFor: (root): FileSystemAdapter => createHandleFileSystem(root),
        probeRoot,
      },
    });
    await h.openPicked(folder.root);
    expect(h.store.getState().status).toBe('ready');
    return { h, folder };
  }

  test('AC-24 (가): a reload ending in a permission error shows notice-folder-lost and keeps the model', async () => {
    const { h, folder } = await openFake();
    const loaded = h.store.getState().loaded;
    folder.failNext(
      'getFile',
      new DOMException('The request is not allowed.', 'NotAllowedError'),
    );
    await change(h, folder.root);
    expect(kinds(h)).toEqual(['folder-lost']);
    expect(h.store.getState().status).toBe('ready');
    expect(h.store.getState().loaded).toBe(loaded);
    expect(h.store.getState().watch).toBe('off');
  });

  test('AC-24 (나): the opened folder removed is the same band, still ready, not no-model', async () => {
    const { h, folder } = await openFake();
    folder.removeRoot();
    await change(h, folder.root);
    expect(kinds(h)).toEqual(['folder-lost']);
    expect(h.store.getState().status).toBe('ready');
    expect(h.store.getState().model).toBe('');
  });

  test('AC-24 (다): every model.yaml removed is the no-model screen, without the band', async () => {
    const { h, folder } = await openFake();
    folder.delete('model.yaml');
    await change(h, folder.root);
    expect(h.store.getState().status).toBe('no-model');
    expect(kinds(h)).toEqual([]);
    expect(h.store.getState().loaded).toBeNull();
    expect(h.watchOf(folder.root).stopped).toBe(false);
  });

  test('AC-24: a model.yaml made again in a watched empty folder opens the model', async () => {
    const { h, folder } = await openFake();
    const manifest = folder.text('model.yaml')!;
    folder.delete('model.yaml');
    await change(h, folder.root);
    folder.put('model.yaml', manifest);
    await change(h, folder.root);
    expect(h.store.getState().status).toBe('ready');
    expect(h.store.getState().model).toBe('');
    expect(h.store.getState().tabs).toEqual(['catalog']);
  });
});
