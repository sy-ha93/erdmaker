import { createMemoryFileSystem, loadModel } from '@erdmaker/core';
import { afterEach, describe, expect, test } from 'vitest';
import {
  addFolder,
  setUpController,
  type Harness,
} from '../testing/controller';
import { example, lines, tinyModel, under } from '../testing/example';
import {
  closeNotice,
  modelNotices,
  outsideDictionaries,
  showNotice,
  withModelNotices,
} from './notices';

let harness: Harness | undefined;
afterEach(() => {
  harness?.tearDown();
  harness = undefined;
});

/** The example as a model of a project whose dictionary sits beside it (appendix H5). */
function sharedDictionaryProject(): Record<string, string> {
  const shop = example();
  const dictionary = shop['dictionary/standard.yaml'];
  const model: Record<string, string> = {};
  for (const [path, text] of Object.entries(shop)) {
    if (path.startsWith('dictionary/')) continue;
    model[path] =
      path === 'model.yaml'
        ? text + lines('dictionaries:', '  - ../dictionary')
        : text;
  }
  return { ...under('shop', model), 'dictionary/standard.yaml': dictionary };
}

/** Only the files below `dir/`, as when that folder itself is opened. */
const inside = (files: Record<string, string>, dir: string) =>
  Object.fromEntries(
    Object.entries(files)
      .filter(([path]) => path.startsWith(`${dir}/`))
      .map(([path, text]) => [path.slice(dir.length + 1), text]),
  );

describe('AC-23 공용 사전', () => {
  test('AC-23: opening the model folder of ../dictionary shows the band with the path as written', async () => {
    const h = (harness = setUpController());
    const { root } = addFolder(
      h,
      'shop',
      inside(sharedDictionaryProject(), 'shop'),
    );
    await h.openPicked(root);
    const state = h.store.getState();
    expect(state.status).toBe('ready');
    expect(state.notices).toEqual([
      { kind: 'dictionary', paths: ['../dictionary'] },
    ]);
    expect(state.loaded?.model.dictionaries).toEqual([]);
  });

  test('AC-23: opening the project folder shows no band and the dictionary is read', async () => {
    const h = (harness = setUpController());
    const { root } = addFolder(h, 'project', sharedDictionaryProject());
    await h.openPicked(root);
    const state = h.store.getState();
    expect(state.model).toBe('shop');
    expect(state.notices).toEqual([]);
    expect(state.loaded?.model.dictionaries.length).toBeGreaterThan(0);
  });

  test('AC-23: in a project an entry still pointing outside it shows the band', async () => {
    const h = (harness = setUpController());
    const { root } = addFolder(h, 'project', {
      ...under(
        'm',
        tinyModel('m', {
          manifest: lines(
            'dictionaries:',
            '  - ../dictionary',
            '  - ../../shared',
          ),
        }),
      ),
      'dictionary/standard.yaml': example()['dictionary/standard.yaml'],
    });
    await h.openPicked(root);
    expect(h.store.getState().notices).toEqual([
      { kind: 'dictionary', paths: ['../../shared'] },
    ]);
  });

  test('AC-23: a closed band stays closed through reloads of the same folder (P-12)', async () => {
    const h = (harness = setUpController());
    const { root, fs } = addFolder(
      h,
      'shop',
      inside(sharedDictionaryProject(), 'shop'),
    );
    await h.openPicked(root);
    h.store.getState().closeNotice('dictionary');
    await fs.writeText(
      'entities/zz.yaml',
      tinyModel('m', { entities: ['zz'] })['entities/zz.yaml'],
    );
    h.watchOf(root).signal();
    await h.settle();
    expect(h.store.getState().revision).toBe(1);
    expect(h.store.getState().notices).toEqual([]);
    await h.openPicked(root);
    expect(h.store.getState().notices.map((n) => n.kind)).toEqual([
      'dictionary',
    ]);
  });

  test('AC-23: entries are judged by the model folder joined with them', async () => {
    const files = tinyModel('m', {
      manifest: lines(
        'dictionaries:',
        '  - dictionary',
        '  - ./x/../../dictionary',
        '  - ../m/dictionary',
        '  - sub/../../../up',
      ),
    });
    const atRoot = await loadModel(createMemoryFileSystem(files), '');
    expect(outsideDictionaries(atRoot.model)).toEqual([
      './x/../../dictionary',
      '../m/dictionary',
      'sub/../../../up',
    ]);
    const below = await loadModel(
      createMemoryFileSystem(under('m', files)),
      'm',
    );
    expect(outsideDictionaries(below.model)).toEqual(['sub/../../../up']);
  });

  test('the bands: one per kind, replaced in place, closed by kind, the model’s recomputed', async () => {
    let notices = showNotice([], { kind: 'reload-error', reason: 'one' });
    notices = showNotice(notices, { kind: 'folder-lost' });
    notices = showNotice(notices, { kind: 'reload-error', reason: 'two' });
    expect(notices).toEqual([
      { kind: 'reload-error', reason: 'two' },
      { kind: 'folder-lost' },
    ]);
    expect(closeNotice(notices, 'folder-lost')).toEqual([
      { kind: 'reload-error', reason: 'two' },
    ]);
    const idef1x = await loadModel(
      createMemoryFileSystem(
        tinyModel('m', { manifest: 'notation: idef1x\n' }),
      ),
      '',
    );
    expect(modelNotices(idef1x.model, new Set())).toEqual([
      { kind: 'notation' },
    ]);
    expect(modelNotices(idef1x.model, new Set(['notation']))).toEqual([]);
    expect(
      withModelNotices(
        [{ kind: 'notation' }, { kind: 'folder-lost' }],
        [{ kind: 'dictionary', paths: ['../d'] }],
      ),
    ).toEqual([
      { kind: 'folder-lost' },
      { kind: 'dictionary', paths: ['../d'] },
    ]);
  });
});
