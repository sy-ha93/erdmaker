import { createMemoryFileSystem, loadModel } from '@erdmaker/core';
import { afterEach, describe, expect, test } from 'vitest';
import {
  addFolder,
  fakeHandle,
  setUpController,
  type Harness,
} from '../testing/controller';
import { createDeferredFileSystem } from '../testing/deferred-fs';
import { example, lines, tinyModel, under } from '../testing/example';
import {
  closeNotice,
  leftModelNotices,
  modelNotices,
  noticeReason,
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

describe('F10 알림 띠의 이유와 수명 (FR-16, 부록 E.2)', () => {
  test('the reason: the message, else the value as text, first 200 characters, on one line', () => {
    expect(noticeReason(new Error('disk full'))).toBe('disk full');
    expect(noticeReason('gone')).toBe('gone');
    expect(noticeReason(new DOMException('no', 'NotAllowedError'))).toBe('no');
    expect(noticeReason(new Error('x'.repeat(250)))).toBe('x'.repeat(200));
    expect(noticeReason(new Error('a\nb\tc\r\u202ed\u0000'))).toBe(
      'a\\nb\\tc\\r\\u{202e}d\\u{0}',
    );
    // Cut before escaping, by code point: a pair is not split.
    expect(noticeReason(new Error(`${'x'.repeat(199)}😀z`))).toBe(
      `${'x'.repeat(199)}😀`,
    );
    const hostile = {
      toString() {
        throw new Error('no');
      },
    };
    expect(noticeReason(hostile)).toBe('unknown error');
  });

  test("a new model drops the bands of the one left; the folder's stay", () => {
    expect(
      leftModelNotices([
        { kind: 'external-change' },
        { kind: 'save-partial', reason: 'r' },
        { kind: 'save-failed', reason: 'r' },
        { kind: 'drop-readonly' },
        { kind: 'permission' },
        { kind: 'folder-lost' },
      ]),
    ).toEqual([{ kind: 'permission' }, { kind: 'folder-lost' }]);
  });

  /** A project of two models, `a` (the example) shown, over an adapter the test can fail. */
  async function project(h: Harness) {
    const fs = createDeferredFileSystem(
      createMemoryFileSystem({
        ...under('a', example()),
        ...under('b', tinyModel('b')),
      }),
    );
    const root = fakeHandle('project');
    h.adapters.set(root, fs);
    await h.openPicked(root);
    return { root, fs };
  }

  const rename = (name: string) => ({
    type: 'entity.update',
    id: 'order',
    set: { name },
  });
  const kinds = (h: Harness) =>
    h.store.getState().notices.map((notice) => notice.kind);

  test('save-partial and external-change stay through a reload and go when another model opens', async () => {
    const h = (harness = setUpController());
    const { root, fs } = await project(h);
    h.store.setState({
      notices: [
        { kind: 'save-partial', reason: 'r' },
        { kind: 'external-change' },
      ],
    });
    h.watchOf(root).signal();
    await h.settle();
    expect(kinds(h)).toEqual(['save-partial', 'external-change']);
    await h.store.getState().selectModel('b');
    await h.settle();
    expect(kinds(h)).toEqual([]);
    expect(fs.log.length).toBeGreaterThan(0);
  });

  test('save-failed: a second failure replaces the reason in place; a new folder clears the bands', async () => {
    const h = (harness = setUpController());
    const { fs } = await project(h);
    fs.failNext('writeText', 'a/entities/order.yaml', new Error('one\ntwo'));
    await h.store.getState().execute(rename('가'));
    await h.settle();
    fs.failNext('writeText', 'a/entities/order.yaml', new Error('three'));
    await h.store.getState().execute(rename('나'));
    await h.settle();
    expect(h.store.getState().notices).toEqual([
      { kind: 'save-failed', reason: 'three' },
    ]);
    await h.store.getState().undo();
    await h.store.getState().undo();
    await h.settle();
    expect(kinds(h)).toEqual([]);

    fs.failNext('writeText', 'a/entities/order.yaml', new Error('one\ntwo'));
    await h.store.getState().execute(rename('다'));
    await h.settle();
    expect(h.store.getState().notices).toEqual([
      { kind: 'save-failed', reason: 'one\\ntwo' },
    ]);
    const other = addFolder(h, 'other', tinyModel('other')).root;
    h.picks.push(other);
    void h.store.getState().openFolder();
    await h.settle();
    h.store.getState().resolveUnsaved('discard');
    await h.settle();
    expect(h.store.getState().folder?.name).toBe('other');
    expect(kinds(h)).toEqual([]);
  });
});
