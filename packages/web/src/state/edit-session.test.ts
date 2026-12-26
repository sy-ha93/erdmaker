import { createMemoryFileSystem, type FileSystemAdapter } from '@erdmaker/core';
import { afterEach, describe, expect, test } from 'vitest';
import type { WriteAccess } from '../fs/permission';
import {
  fakeHandle,
  setUpController,
  type Harness,
} from '../testing/controller';
import {
  createDeferredFileSystem,
  type DeferredFileSystem,
} from '../testing/deferred-fs';
import { example, replaceIn, tinyModel, under } from '../testing/example';
import { FOLDER_KEY, STATE_KEY, type RememberedState } from './memory';
import { createMemoryKeyValueStore } from './kv';

let harness: Harness | undefined;
afterEach(() => {
  harness?.tearDown();
  harness = undefined;
});

const setUp = (...args: Parameters<typeof setUpController>) => {
  harness = setUpController(...args);
  return harness;
};

interface Opened {
  root: FileSystemDirectoryHandle;
  /** What the controller reads and writes through. */
  fs: DeferredFileSystem;
  /** The files themselves, as another program sees them. */
  disk: FileSystemAdapter;
}

/** The example opened as a picked folder, over an adapter the test can hold and fail. */
async function openShop(
  h: Harness,
  files: Record<string, string> = example(),
  wrap?: (fs: DeferredFileSystem, disk: FileSystemAdapter) => FileSystemAdapter,
  access?: WriteAccess,
): Promise<Opened> {
  const disk = createMemoryFileSystem(files);
  const fs = createDeferredFileSystem(disk);
  const root = fakeHandle('shop');
  h.adapters.set(root, wrap?.(fs, disk) ?? fs);
  if (access !== undefined) h.writeAccess.set(root, access);
  await h.openPicked(root);
  return { root, fs, disk };
}

const app = (h: Harness) => h.store.getState();
const edit = (h: Harness) => h.store.getState().edit;
const kinds = (h: Harness) => app(h).notices.map((notice) => notice.kind);
const notice = (h: Harness, kind: string) =>
  app(h).notices.find((item) => item.kind === kind);

/** Lets settled promises run, without moving the clock. */
async function flush(h: Harness): Promise<void> {
  for (let i = 0; i < 20; i++) await h.clock.flush();
}

const rename = (name: string, id = 'order') => ({
  type: 'entity.update',
  id,
  set: { name },
});

const writesOf = (fs: DeferredFileSystem, path: string) =>
  fs.log.filter((line) => line === `writeText ${path}`).length;

const ORDER = 'entities/order.yaml';

describe('AC-17 저장 줄 (FR-06)', () => {
  test('W4: edits during a held write make one more write, never two at once', async () => {
    const h = setUp();
    const { fs, disk } = await openShop(h);
    fs.hold(ORDER, 'writeText');
    await app(h).execute(rename('가'));
    await flush(h);
    expect(fs.waiting()).toBe(1);
    expect(edit(h).save).toBe('saving');
    await app(h).execute(rename('나'));
    await app(h).execute(rename('다'));
    await flush(h);
    // The second write waits for the first: still one call held.
    expect(fs.waiting()).toBe(1);
    fs.release(ORDER, 'writeText');
    await h.settle();
    expect(writesOf(fs, ORDER)).toBe(2);
    expect(await disk.readText(ORDER)).toContain('name: 다\n');
    expect(edit(h)).toMatchObject({
      save: 'saved',
      pending: false,
      canUndo: true,
    });
  });

  test('W7: a first write that fails keeps the edit; "다시 시도" writes it', async () => {
    const h = setUp();
    const { fs, disk } = await openShop(h);
    const before = await disk.readText(ORDER);
    fs.failNext('writeText', ORDER, new Error('disk full'));
    await app(h).execute(rename('가'));
    await h.settle();
    expect(edit(h)).toMatchObject({ save: 'failed', pending: true });
    expect(notice(h, 'save-failed')).toEqual({
      kind: 'save-failed',
      reason: 'disk full',
    });
    expect(await disk.readText(ORDER)).toBe(before);
    expect(
      app(h).loaded?.model.entities.find((e) => e.data.id === 'order')?.data
        .name,
    ).toBe('가');

    await app(h).retrySave();
    await h.settle();
    expect(edit(h)).toMatchObject({ save: 'saved', pending: false });
    expect(kinds(h)).not.toContain('save-failed');
    expect(await disk.readText(ORDER)).toContain('name: 가\n');
  });

  test('W7: the next edit writes again after a failure', async () => {
    const h = setUp();
    const { fs, disk } = await openShop(h);
    fs.failNext('writeText', ORDER, new Error('disk full'));
    await app(h).execute(rename('가'));
    await h.settle();
    await app(h).execute(rename('나'));
    await h.settle();
    expect(edit(h)).toMatchObject({ save: 'saved', pending: false });
    expect(kinds(h)).not.toContain('save-failed');
    expect(await disk.readText(ORDER)).toContain('name: 나\n');
  });

  test('W7: a new file left by a failed write makes save-partial, not a retry that cannot succeed', async () => {
    const h = setUp();
    // The adapter failed after the file was made and could not remove it.
    await openShop(h, example(), (fs, disk) => ({
      ...fs,
      writeText: async (path, text) => {
        if (path === 'entities/zz_a.yaml') {
          await disk.writeText(path, '');
          throw new Error('cut off');
        }
        return fs.writeText(path, text);
      },
    }));
    await app(h).execute({ type: 'entity.create', id: 'zz_a', name: '가' });
    await h.settle();
    expect(kinds(h)).toContain('save-partial');
    expect(kinds(h)).not.toContain('save-failed');
    expect(edit(h)).toMatchObject({ pending: false, canUndo: false });
    expect(h.controller.commands().at(-1)).toMatchObject({
      kind: 'reset',
      reason: 'partial-save',
    });
  });

  test('W7b: undo back to the saved model after a failure: no band, the save state before it, no write', async () => {
    const h = setUp();
    const { fs } = await openShop(h);
    fs.failNext('writeText', ORDER, new Error('disk full'));
    await app(h).execute(rename('가'));
    await h.settle();
    expect(edit(h).save).toBe('failed');
    await app(h).undo();
    await h.settle();
    expect(edit(h)).toMatchObject({
      save: 'idle',
      pending: false,
      canUndo: false,
      canRedo: true,
    });
    expect(kinds(h)).not.toContain('save-failed');
    // Only the failed write was tried.
    expect(writesOf(fs, ORDER)).toBe(1);
  });

  test('W7b: after an earlier save the state goes back to saved', async () => {
    const h = setUp();
    const { fs } = await openShop(h);
    await app(h).execute(rename('가'));
    await h.settle();
    fs.failNext('writeText', ORDER, new Error('disk full'));
    await app(h).execute(rename('나'));
    await h.settle();
    expect(edit(h).save).toBe('failed');
    await app(h).undo();
    await h.settle();
    expect(edit(h)).toMatchObject({ save: 'saved', pending: false });
    expect(kinds(h)).not.toContain('save-failed');
  });

  test('W8: the second new file failing: save-partial, a reload at once and a new editor', async () => {
    const h = setUp();
    const { fs, disk } = await openShop(h);
    fs.failNext('writeText', 'entities/zz_b', new Error('cut off'));
    const result = await app(h).execute({
      type: 'batch',
      commands: [
        { type: 'entity.create', id: 'zz_a', name: '가' },
        { type: 'entity.create', id: 'zz_b', name: '나' },
      ],
    });
    expect(result).toMatchObject({ ok: true, changed: true });
    await h.settle();
    expect(notice(h, 'save-partial')).toEqual({
      kind: 'save-partial',
      reason: 'cut off',
    });
    expect(kinds(h)).not.toContain('save-failed');
    await expect(disk.readText('entities/zz_a.yaml')).resolves.toContain(
      'id: zz_a',
    );
    const ids = app(h).loaded?.model.entities.map((e) => e.data.id);
    expect(ids).toContain('zz_a');
    expect(ids).not.toContain('zz_b');
    expect(edit(h)).toMatchObject({
      save: 'idle',
      pending: false,
      canUndo: false,
      canRedo: false,
    });
    expect(h.controller.commands().at(-1)).toMatchObject({
      kind: 'reset',
      reason: 'partial-save',
      model: '',
    });
  });
});

const TAG = 'entities/tag.yaml';

/** A signal from the watcher, then until idle. */
async function signal(h: Harness, root: FileSystemDirectoryHandle) {
  h.watchOf(root).signal();
  await h.settle();
}

const entity = (h: Harness, id: string) =>
  app(h).loaded?.model.entities.find((item) => item.data.id === id);

/** Changes a file on disk as another program would. */
async function retext(
  disk: FileSystemAdapter,
  path: string,
  from: string,
  to: string,
) {
  const text = await disk.readText(path);
  expect(text).toContain(from);
  await disk.writeText(path, text.replace(from, to));
}

describe('AC-17 충돌 확인 (FR-07)', () => {
  /** An edit of `order` whose conflict check reads after the test changed the disk. */
  async function editOverChange(
    h: Harness,
    opened: Opened,
    change: () => Promise<void>,
  ) {
    opened.fs.hold(ORDER, 'readText');
    await app(h).execute(rename('가'));
    await flush(h);
    await change();
    opened.fs.release(ORDER, 'readText');
    await h.settle();
  }

  test('W5: the edited file changed before the write: the dialog, no write; "밖의 것 받기" shows theirs', async () => {
    const h = setUp();
    const opened = await openShop(h);
    await editOverChange(h, opened, () =>
      retext(opened.disk, ORDER, 'name: 주문\n', 'name: 밖의주문\n'),
    );
    expect(writesOf(opened.fs, ORDER)).toBe(0);
    expect(edit(h)).toMatchObject({ save: 'conflict', pending: true });
    expect(app(h).dialog).toEqual({ kind: 'conflict', paths: [ORDER] });

    app(h).resolveConflict('theirs');
    await h.settle();
    expect(app(h).dialog).toBeNull();
    expect(entity(h, 'order')?.data.name).toBe('밖의주문');
    expect(writesOf(opened.fs, ORDER)).toBe(0);
    expect(edit(h)).toMatchObject({
      save: 'idle',
      pending: false,
      canUndo: false,
    });
    expect(kinds(h)).toContain('external-change');
    expect(h.controller.commands().at(-1)).toMatchObject({
      kind: 'reset',
      reason: 'conflict',
    });
  });

  test('W5: no edit is taken while the dialog is up', async () => {
    const h = setUp();
    const opened = await openShop(h);
    await editOverChange(h, opened, () =>
      retext(opened.disk, ORDER, 'name: 주문\n', 'name: 밖의주문\n'),
    );
    await expect(app(h).execute(rename('나', 'tag'))).resolves.toMatchObject({
      ok: false,
      code: 'not-editable',
    });
  });

  test('W6: "내 편집으로 덮어쓰기" writes mine; the next reload is no outside change', async () => {
    const h = setUp();
    const opened = await openShop(h);
    await editOverChange(h, opened, () =>
      retext(opened.disk, ORDER, 'name: 주문\n', 'name: 밖의주문\n'),
    );
    app(h).resolveConflict('mine');
    await h.settle();
    expect(await opened.disk.readText(ORDER)).toContain('name: 가\n');
    expect(edit(h)).toMatchObject({ save: 'saved', pending: false });
    expect(app(h).dialog).toBeNull();
    const reloads = app(h).reloads;
    await signal(h, opened.root);
    expect(app(h).reloads).toBe(reloads + 1);
    expect(edit(h).canUndo).toBe(true);
    expect(kinds(h)).not.toContain('external-change');
  });

  test('AC-17 (나): only another file changed: written without the dialog; the next reload is an outside change', async () => {
    const h = setUp();
    const opened = await openShop(h);
    await editOverChange(h, opened, () =>
      retext(opened.disk, TAG, 'name: 태그\n', 'name: 꼬리표\n'),
    );
    expect(app(h).dialog).toBeNull();
    expect(edit(h)).toMatchObject({ save: 'saved', pending: false });
    expect(await opened.disk.readText(ORDER)).toContain('name: 가\n');
    await signal(h, opened.root);
    expect(entity(h, 'tag')?.data.name).toBe('꼬리표');
    expect(entity(h, 'order')?.data.name).toBe('가');
    expect(edit(h).canUndo).toBe(false);
    expect(kinds(h)).toContain('external-change');
    expect(h.controller.commands().at(-1)).toMatchObject({
      kind: 'reset',
      reason: 'external',
    });
  });

  test('W13: the conflict check and a dropped reload leave the record; the next reload sees the other file', async () => {
    const h = setUp();
    const opened = await openShop(h);
    const reloads = app(h).reloads;
    // A reload under way, held at the entities.
    opened.fs.hold('entities/', 'readText');
    h.watchOf(opened.root).signal();
    await h.clock.advance(300);
    await flush(h);
    expect(opened.fs.waiting()).toBeGreaterThan(0);
    // An edit whose conflict check waits behind the same hold.
    await app(h).execute(rename('가'));
    await flush(h);
    await retext(opened.disk, ORDER, 'name: 주문\n', 'name: 밖의주문\n');
    await retext(opened.disk, TAG, 'name: 태그\n', 'name: 꼬리표\n');
    opened.fs.release('entities/', 'readText');
    await h.settle();
    expect(app(h).dialog).toEqual({ kind: 'conflict', paths: [ORDER] });
    // The reload read the changed files, but its result was dropped.
    expect(app(h).reloads).toBe(reloads);
    expect(entity(h, 'tag')?.data.name).toBe('태그');

    app(h).resolveConflict('mine');
    await h.settle();
    expect(await opened.disk.readText(ORDER)).toContain('name: 가\n');
    // The reload owed since the dropped one ran once the edit was written.
    expect(app(h).reloads).toBe(reloads + 1);
    expect(entity(h, 'tag')?.data.name).toBe('꼬리표');
    expect(entity(h, 'order')?.data.name).toBe('가');
    expect(h.controller.commands().at(-1)).toMatchObject({
      kind: 'reset',
      reason: 'external',
    });
  });
});

describe('AC-18 쓰기 권한 (FR-05)', () => {
  test('W11: two edits at a prompt: one request, the second is not taken, the first runs once granted', async () => {
    const h = setUp();
    await openShop(h, example(), undefined, 'prompt');
    expect(edit(h).permission).toBe('prompt');
    const first = app(h).execute(rename('가'));
    // The request left within the first call, before any await.
    expect(h.writeRequests).toEqual(['shop']);
    const second = app(h).execute(rename('나', 'tag'));
    await expect(second).resolves.toMatchObject({
      ok: false,
      code: 'not-editable',
      message: 'the model cannot be edited now',
    });
    await expect(first).resolves.toMatchObject({ ok: true, changed: true });
    expect(h.writeRequests).toEqual(['shop']);
    expect(entity(h, 'order')?.data.name).toBe('가');
    expect(entity(h, 'tag')?.data.name).toBe('태그');
    expect(edit(h).permission).toBe('granted');
    await h.settle();
    expect(edit(h).save).toBe('saved');
  });

  test('W11b: a request that is not granted runs nothing, shows the band and stays prompt; the next edit asks again', async () => {
    const h = setUp();
    const { root } = await openShop(h, example(), undefined, 'prompt');
    h.writeAnswers.set(root, 'prompt');
    await expect(app(h).execute(rename('가'))).resolves.toEqual({
      ok: false,
      code: 'not-writable',
      message: 'no permission to write the folder',
    });
    expect(entity(h, 'order')?.data.name).toBe('주문');
    expect(edit(h)).toMatchObject({ permission: 'prompt', canUndo: false });
    expect(kinds(h)).toContain('permission');
    expect(h.controller.commands()).toHaveLength(1);

    h.writeAnswers.set(root, 'granted');
    await expect(app(h).execute(rename('가'))).resolves.toMatchObject({
      ok: true,
    });
    expect(h.writeRequests).toEqual(['shop', 'shop']);
    expect(kinds(h)).not.toContain('permission');
    expect(edit(h).permission).toBe('granted');
    await h.settle();
  });

  test('W11b: denied after the request: no edit is taken until the folder is opened again', async () => {
    const h = setUp();
    const { root } = await openShop(h, example(), undefined, 'prompt');
    h.writeAnswers.set(root, 'denied');
    await expect(app(h).execute(rename('가'))).resolves.toMatchObject({
      ok: false,
      code: 'not-writable',
    });
    expect(edit(h).permission).toBe('denied');
    await expect(app(h).execute(rename('가'))).resolves.toMatchObject({
      ok: false,
      code: 'not-editable',
    });
    expect(h.writeRequests).toEqual(['shop']);
  });

  test('denied when opened: not editable, nothing asked', async () => {
    const h = setUp();
    await openShop(h, example(), undefined, 'denied');
    expect(edit(h).permission).toBe('denied');
    await expect(app(h).execute(rename('가'))).resolves.toMatchObject({
      ok: false,
      code: 'not-editable',
    });
    expect(h.writeRequests).toEqual([]);
  });

  test('an OPFS folder is granted without a request', async () => {
    const h = setUp();
    const disk = createMemoryFileSystem(example());
    const root = fakeHandle('shop-opfs');
    h.adapters.set(root, disk);
    h.opfs.set('shop-opfs', root);
    h.writeAccess.set(root, 'prompt');
    await h.controller.openOpfsFolder('shop-opfs');
    await h.settle();
    expect(edit(h).permission).toBe('granted');
    await expect(app(h).execute(rename('가'))).resolves.toMatchObject({
      ok: true,
    });
    expect(h.writeRequests).toEqual([]);
    await h.settle();
    expect(await disk.readText(ORDER)).toContain('name: 가\n');
  });

  test('FR-05: a write refused with NotAllowedError: save-failed, prompt, and "다시 시도" asks within its click', async () => {
    const h = setUp();
    const { fs, disk, root } = await openShop(h);
    fs.failNext(
      'writeText',
      ORDER,
      new DOMException('The request is not allowed.', 'NotAllowedError'),
    );
    await app(h).execute(rename('가'));
    await h.settle();
    expect(edit(h)).toMatchObject({
      save: 'failed',
      permission: 'prompt',
      pending: true,
    });
    expect(kinds(h)).toContain('save-failed');
    h.writeAccess.set(root, 'prompt');
    const retried = app(h).retrySave();
    expect(h.writeRequests).toEqual(['shop']);
    await retried;
    await h.settle();
    expect(edit(h)).toMatchObject({
      save: 'saved',
      permission: 'granted',
      pending: false,
    });
    expect(await disk.readText(ORDER)).toContain('name: 가\n');
  });
});

describe('FR-04 편집 세션', () => {
  test('a change: model, revision, issues and saving; the editor is the one model on screen', async () => {
    const h = setUp();
    const { fs } = await openShop(h);
    const before = app(h);
    await expect(app(h).execute(rename('가'))).resolves.toEqual({
      ok: true,
      changed: true,
    });
    const after = app(h);
    expect(after.revision).toBe(before.revision + 1);
    expect(after.loaded?.model).not.toBe(before.loaded?.model);
    expect(entity(h, 'order')?.data.name).toBe('가');
    expect(edit(h)).toMatchObject({ canUndo: true, pending: true });
    await h.settle();
    expect(writesOf(fs, ORDER)).toBe(1);
    expect(h.controller.commands()).toEqual([
      { seq: 1, kind: 'reset', model: '', reason: 'open' },
      {
        seq: 2,
        kind: 'execute',
        origin: 'ui',
        model: '',
        command: rename('가'),
        ok: true,
        changed: true,
      },
    ]);
  });

  test('the same value: logged only; no revision, no write', async () => {
    const h = setUp();
    const { fs } = await openShop(h);
    const before = app(h);
    await expect(app(h).execute(rename('주문'))).resolves.toEqual({
      ok: true,
      changed: false,
    });
    await h.settle();
    expect(app(h).revision).toBe(before.revision);
    expect(app(h).loaded).toBe(before.loaded);
    expect(edit(h)).toMatchObject({ pending: false, save: 'idle' });
    expect(fs.log.filter((line) => line.startsWith('writeText'))).toEqual([]);
    expect(h.controller.commands().at(-1)).toMatchObject({
      kind: 'execute',
      ok: true,
      changed: false,
    });
  });

  test('the history keeps 100 steps; one more undo is nothing-to-undo, with no toast', async () => {
    const h = setUp();
    await openShop(h);
    for (let i = 0; i <= 100; i++) await app(h).execute(rename(`이름${i}`));
    for (let i = 0; i < 100; i++) {
      await expect(app(h).undo()).resolves.toMatchObject({ ok: true });
    }
    expect(entity(h, 'order')?.data.name).toBe('이름0');
    await expect(app(h).undo()).resolves.toMatchObject({
      ok: false,
      code: 'nothing-to-undo',
    });
    expect(app(h).toast).toBeNull();
    expect(edit(h)).toMatchObject({ canUndo: false, canRedo: true });
    await h.settle();
  });

  test('a gone entity or attribute lets the selection go (FR-04 4번)', async () => {
    const h = setUp();
    await openShop(h);
    app(h).openTab('*');
    app(h).select({ entity: 'tag', attribute: 'tag_nm' });
    await app(h).execute({
      type: 'key.delete',
      entity: 'tag',
      id: 'ak_tag_nm',
    });
    await app(h).execute({
      type: 'attribute.delete',
      entity: 'tag',
      id: 'tag_nm',
    });
    expect(app(h).selection).toEqual({ entity: 'tag' });
    await app(h).execute({ type: 'entity.delete', id: 'tag' });
    expect(app(h).selection).toBeNull();
    await h.settle();
  });

  test('decision 25: no edit while there is no model, a switch is read, or the folder is lost', async () => {
    const h = setUp();
    await expect(app(h).execute(rename('가'))).resolves.toMatchObject({
      code: 'not-editable',
    });
    const { root } = await openShop(h);
    h.store.setState({ switching: '' });
    await expect(app(h).execute(rename('가'))).resolves.toMatchObject({
      code: 'not-editable',
    });
    h.store.setState({ switching: null });
    h.probes.set(root, 'missing');
    h.watchOf(root).deps.onLost?.('missing');
    expect(app(h).folderLost).toBe(true);
    await expect(app(h).execute(rename('가'))).resolves.toMatchObject({
      code: 'not-editable',
    });
    expect(entity(h, 'order')?.data.name).toBe('주문');
  });

  test('a failing listReservedFiles still makes an editor', async () => {
    const h = setUp();
    let layouts = 0;
    await openShop(h, example(), (fs) => ({
      ...fs,
      list: (path) => {
        // The folder search, the model read, then listReservedFiles.
        if (path === 'layouts' && ++layouts === 3) {
          return Promise.reject(new Error('busy'));
        }
        return fs.list(path);
      },
    }));
    expect(layouts).toBe(3);
    expect(app(h).status).toBe('ready');
    await expect(app(h).execute(rename('가'))).resolves.toMatchObject({
      ok: true,
    });
    await h.settle();
    expect(edit(h).save).toBe('saved');
  });

  test("the issues after an edit: the read's loadModel issues, the editor's, then P02 (FR-04)", async () => {
    const h = setUp();
    const files: Record<string, string> = {
      ...under('m', tinyModel('m', { entities: ['thing', 'other'] })),
      'm/entities/bad.yaml': 'id: [\n',
      'm/inner/model.yaml': tinyModel('inner')['model.yaml'],
    };
    files['m/entities/other.yaml'] = files['m/entities/other.yaml'].replace(
      '    type:\n      base: integer\n',
      '    domain: nope\n',
    );
    const disk = createMemoryFileSystem(files);
    const root = fakeHandle('p');
    h.adapters.set(root, disk);
    await h.openPicked(root);
    const read = app(h).loaded!.issues;
    await app(h).execute(rename('새', 'thing'));
    const edited = app(h).loaded!.issues;
    const fileOrder = (issues: typeof read) => issues.map((i) => i.file);
    expect(fileOrder(edited)).toEqual(fileOrder(read));
    expect(edited[0]).toEqual(read[0]);
    expect(edited.at(-1)).toEqual(read.at(-1));
    expect(edited.at(-1)?.rule).toBe('P02');
    expect(app(h).issues).toEqual(
      expect.objectContaining({
        errors: read.filter((i) => i.severity === 'error').length,
      }),
    );
    await h.settle();
  });
});

describe('AC-10·AC-22 거부 토스트 (decision 24)', () => {
  const missing = { type: 'entity.update', id: 'nope', set: { name: '가' } };

  test('a core refusal: 고치지 못했습니다 and why, in Korean; logged with its code', async () => {
    const h = setUp();
    await openShop(h);
    const result = await app(h).execute(missing);
    expect(result).toMatchObject({ ok: false, code: 'not-found' });
    expect((result as { message: string }).message).toBe(
      'entity "nope" does not exist',
    );
    expect(app(h).toast).toEqual({
      message: '고치지 못했습니다: 없는 엔터티입니다: "nope"',
      seq: 1,
    });
    expect(h.controller.commands().at(-1)).toEqual({
      seq: 2,
      kind: 'execute',
      origin: 'ui',
      model: '',
      command: missing,
      ok: false,
      code: 'not-found',
    });
  });

  test("a batch's refusal says which command and gives the index", async () => {
    const h = setUp();
    await openShop(h);
    const result = await app(h).execute({
      type: 'batch',
      commands: [rename('가'), missing],
    });
    expect(result).toMatchObject({ ok: false, code: 'not-found', index: 1 });
    expect(app(h).toast?.message).toMatch(/^고치지 못했습니다: .* \(명령 2\)$/);
  });

  test('a new refusal replaces the toast and its timer; it goes 6 s after the last', async () => {
    const h = setUp();
    await openShop(h);
    await app(h).execute(missing);
    await h.clock.advance(5_000);
    await app(h).execute({ ...missing, id: 'nope2' });
    expect(app(h).toast?.seq).toBe(2);
    expect(app(h).toast?.message).toContain('nope2');
    await h.clock.advance(5_000);
    expect(app(h).toast?.seq).toBe(2);
    await h.clock.advance(1_000);
    expect(app(h).toast).toBeNull();
  });

  test('closing it clears it and its timer', async () => {
    const h = setUp();
    await openShop(h);
    await app(h).execute(missing);
    app(h).closeToast();
    expect(app(h).toast).toBeNull();
    expect(h.clock.pending()).toBe(0);
  });

  test('no toast for not-editable, not-writable or nothing to undo or redo', async () => {
    const h = setUp();
    const { root } = await openShop(h, example(), undefined, 'prompt');
    h.writeAnswers.set(root, 'prompt');
    await expect(app(h).execute(rename('가'))).resolves.toMatchObject({
      code: 'not-writable',
    });
    h.writeAnswers.set(root, 'granted');
    await app(h).undo();
    await app(h).redo();
    h.store.setState({ switching: '' });
    await app(h).execute(missing);
    expect(app(h).toast).toBeNull();
  });
});

describe('AC-16·AC-17 다시 읽기와 자기 쓰기 (FR-07)', () => {
  test('W1: the reload after its own write is no outside change', async () => {
    const h = setUp();
    const { root } = await openShop(h);
    await app(h).execute(rename('가'));
    await h.settle();
    const before = app(h);
    await signal(h, root);
    expect(app(h).reloads).toBe(before.reloads + 1);
    expect(app(h).revision).toBe(before.revision);
    expect(app(h).loaded?.model).toBe(before.loaded?.model);
    expect(edit(h).canUndo).toBe(true);
    expect(kinds(h)).not.toContain('external-change');
    expect(h.controller.commands().at(-1)?.kind).toBe('execute');
  });

  test('W2: another file changed after the write: a new editor, the band, the view kept', async () => {
    const h = setUp();
    const { root, disk } = await openShop(h);
    app(h).openTab('sales');
    app(h).select({ entity: 'order' });
    await app(h).execute(rename('가'));
    await h.settle();
    const before = app(h);
    await retext(disk, TAG, 'name: 태그\n', 'name: 꼬리표\n');
    await signal(h, root);
    expect(entity(h, 'tag')?.data.name).toBe('꼬리표');
    expect(app(h).revision).toBe(before.revision + 1);
    expect(edit(h)).toMatchObject({ canUndo: false, canRedo: false });
    expect(kinds(h)).toContain('external-change');
    expect(h.controller.commands().at(-1)).toMatchObject({
      kind: 'reset',
      reason: 'external',
    });
    expect(app(h).tabs).toEqual(before.tabs);
    expect(app(h).activeTab).toBe('sales');
    expect(app(h).selection).toEqual({ entity: 'order' });
  });

  test('W2: with no history the outside change shows no band (as F09)', async () => {
    const h = setUp();
    const { root, disk } = await openShop(h);
    await retext(disk, TAG, 'name: 태그\n', 'name: 꼬리표\n');
    await signal(h, root);
    expect(entity(h, 'tag')?.data.name).toBe('꼬리표');
    expect(kinds(h)).not.toContain('external-change');
    expect(h.controller.commands().at(-1)).toMatchObject({
      kind: 'reset',
      reason: 'external',
    });
  });

  test('W3: a reload begun before an edit is dropped; one more runs after the write and is no outside change', async () => {
    const h = setUp();
    const { root, fs } = await openShop(h);
    const reloads = app(h).reloads;
    fs.hold(TAG, 'readText');
    h.watchOf(root).signal();
    await h.clock.advance(300);
    await flush(h);
    expect(fs.waiting()).toBe(1);
    await app(h).execute(rename('가'));
    // The write does not wait for the reload.
    for (let i = 0; i < 5 && edit(h).pending; i++) await flush(h);
    expect(edit(h)).toMatchObject({ save: 'saved', pending: false });
    fs.release(TAG, 'readText');
    await h.settle();
    expect(app(h).reloads).toBe(reloads + 1);
    expect(edit(h).canUndo).toBe(true);
    expect(kinds(h)).not.toContain('external-change');
  });

  test('W3: a signal while edits are not written starts no reload; one runs once they are', async () => {
    const h = setUp();
    const { root, fs } = await openShop(h);
    const reloads = app(h).reloads;
    fs.hold(ORDER, 'writeText');
    await app(h).execute(rename('가'));
    h.watchOf(root).signal();
    await h.clock.advance(300);
    await flush(h);
    expect(app(h).reloads).toBe(reloads);
    fs.release(ORDER, 'writeText');
    await h.settle();
    expect(app(h).reloads).toBe(reloads + 1);
    expect(edit(h).canUndo).toBe(true);
  });

  test('W9: a file with a comment, edited and written in canonical form, is no outside change', async () => {
    const h = setUp();
    const files = example();
    files[ORDER] = `# 주문 엔터티\n${files[ORDER]}`;
    const { root, disk } = await openShop(h, files);
    await app(h).execute(rename('가'));
    await h.settle();
    expect(await disk.readText(ORDER)).not.toContain('# 주문 엔터티');
    await signal(h, root);
    expect(edit(h).canUndo).toBe(true);
    expect(kinds(h)).not.toContain('external-change');
  });
});

describe('AC-17 (바) 멈춘 저장과 신호 (FR-06·07)', () => {
  test('W12: signals while a write failed: no reload, none put back on the clock, whenIdle settles; undo back runs one', async () => {
    const h = setUp();
    const { root, fs } = await openShop(h);
    const reloads = app(h).reloads;
    fs.failNext('writeText', ORDER, new Error('disk full'));
    await app(h).execute(rename('가'));
    await h.settle();
    expect(edit(h).save).toBe('failed');
    for (let i = 0; i < 10; i++) {
      h.watchOf(root).signal();
      await h.clock.advance(2_500);
    }
    await h.settle();
    expect(app(h).reloads).toBe(reloads);
    expect(h.clock.pending()).toBe(0);
    await app(h).undo();
    await h.settle();
    expect(app(h).reloads).toBe(reloads + 1);
    expect(kinds(h)).not.toContain('save-failed');
    expect(h.clock.pending()).toBe(0);
  });
});

describe('AC-17 (사)·AC-23 모델과 주소의 전환 (FR-06, W10·W10b)', () => {
  const A_ORDER = 'a/entities/order.yaml';

  /** A project of three models, `a` (the example) shown. */
  async function openProject(h: Harness): Promise<Opened> {
    const disk = createMemoryFileSystem({
      ...under('a', example()),
      ...under('b', tinyModel('b')),
      ...under('c', tinyModel('c')),
    });
    const fs = createDeferredFileSystem(disk);
    const root = fakeHandle('project');
    h.adapters.set(root, fs);
    await h.openPicked(root);
    expect(app(h).model).toBe('a');
    return { root, fs, disk };
  }

  const modelGen = (h: Harness) => app(h).generation.model;
  const last = (h: Harness) => h.controller.commands().at(-1);

  test('W10: a switch waits for the write under way; the generation rises after it, then the model is read', async () => {
    const h = setUp();
    const { fs, disk } = await openProject(h);
    const gen = modelGen(h);
    fs.hold(A_ORDER, 'writeText');
    await app(h).execute(rename('가'));
    await flush(h);
    expect(fs.waiting()).toBe(1);
    void app(h).selectModel('b');
    await flush(h);
    expect(modelGen(h)).toBe(gen);
    expect(app(h)).toMatchObject({ model: 'a', switching: null });
    // Edits are stopped before the wait (analysis 5.4).
    await expect(app(h).execute(rename('나'))).resolves.toMatchObject({
      code: 'not-editable',
    });
    fs.release(A_ORDER, 'writeText');
    await h.settle();
    expect(await disk.readText(A_ORDER)).toContain('name: 가\n');
    expect(modelGen(h)).toBe(gen + 1);
    expect(app(h).model).toBe('b');
    expect(last(h)).toMatchObject({
      kind: 'reset',
      reason: 'switch',
      model: 'b',
    });
  });

  test('W10: whenIdle waits for the write and the switch behind it', async () => {
    const h = setUp();
    const { fs } = await openProject(h);
    fs.hold(A_ORDER, 'writeText');
    await app(h).execute(rename('가'));
    void app(h).selectModel('b');
    let idle = false;
    void h.controller.whenIdle().then(() => {
      idle = true;
    });
    await flush(h);
    expect(idle).toBe(false);
    fs.release(A_ORDER, 'writeText');
    await h.settle();
    expect(idle).toBe(true);
    expect(app(h).model).toBe('b');
  });

  test('W10: only the last of the switches asked while waiting is made', async () => {
    const h = setUp();
    const { fs } = await openProject(h);
    const gen = modelGen(h);
    fs.hold(A_ORDER, 'writeText');
    await app(h).execute(rename('가'));
    void app(h).selectModel('b');
    void app(h).selectModel('c');
    await flush(h);
    fs.release(A_ORDER, 'writeText');
    await h.settle();
    expect(app(h).model).toBe('c');
    expect(modelGen(h)).toBe(gen + 1);
    expect(fs.log.filter((line) => line.startsWith('readText b/'))).toEqual([]);
  });

  test('W10: an address naming another model waits the same way', async () => {
    const h = setUp();
    const { fs } = await openProject(h);
    const gen = modelGen(h);
    fs.hold(A_ORDER, 'writeText');
    await app(h).execute(rename('가'));
    h.goTo('#/m/b/all');
    await flush(h);
    expect(modelGen(h)).toBe(gen);
    expect(app(h).model).toBe('a');
    fs.release(A_ORDER, 'writeText');
    await h.settle();
    expect(app(h)).toMatchObject({ model: 'b', activeTab: '*' });
    expect(last(h)).toMatchObject({ kind: 'reset', reason: 'switch' });
  });

  test('W10: an address back to the model shown drops the switch waiting', async () => {
    const h = setUp();
    const { fs } = await openProject(h);
    const gen = modelGen(h);
    fs.hold(A_ORDER, 'writeText');
    await app(h).execute(rename('가'));
    void app(h).selectModel('b');
    await flush(h);
    h.goTo('#/m/a/area/sales');
    fs.release(A_ORDER, 'writeText');
    await h.settle();
    expect(app(h)).toMatchObject({ model: 'a', activeTab: 'sales' });
    expect(modelGen(h)).toBe(gen);
    // Taking edits again once the switch is dropped.
    await expect(app(h).execute(rename('나'))).resolves.toMatchObject({
      ok: true,
    });
  });

  test('W10: a reload that finds the model gone waits for the write; the generation rises after it', async () => {
    const h = setUp();
    const { root, fs, disk } = await openProject(h);
    const gen = modelGen(h);
    fs.hold(A_ORDER, 'writeText');
    await app(h).execute(rename('가'));
    await flush(h);
    await disk.remove('a/model.yaml');
    h.watchOf(root).signal();
    await h.clock.advance(1_000);
    await flush(h);
    expect(modelGen(h)).toBe(gen);
    expect(app(h).model).toBe('a');
    fs.release(A_ORDER, 'writeText');
    await h.settle();
    expect(await disk.readText(A_ORDER)).toContain('name: 가\n');
    expect(app(h).model).toBe('b');
    expect(modelGen(h)).toBeGreaterThan(gen);
    expect(kinds(h)).toContain('model-moved');
  });

  test('W10b: the write waited for fails: dialog-unsaved; "취소" keeps the model, the generation and the edit', async () => {
    const h = setUp();
    const { fs } = await openProject(h);
    const gen = modelGen(h);
    fs.hold(A_ORDER, 'writeText');
    fs.failNext('writeText', A_ORDER, new Error('disk full'));
    await app(h).execute(rename('가'));
    void app(h).selectModel('b');
    await flush(h);
    fs.release(A_ORDER, 'writeText');
    await h.settle();
    expect(app(h).dialog).toEqual({ kind: 'unsaved' });
    expect(edit(h)).toMatchObject({ save: 'failed', pending: true });
    // The dialog stops edits (decision 25).
    await expect(app(h).execute(rename('나'))).resolves.toMatchObject({
      code: 'not-editable',
    });
    app(h).resolveUnsaved('cancel');
    await h.settle();
    expect(app(h)).toMatchObject({ model: 'a', dialog: null });
    expect(modelGen(h)).toBe(gen);
    expect(entity(h, 'order')?.data.name).toBe('가');
    expect(edit(h).pending).toBe(true);
    expect(kinds(h)).toContain('save-failed');
    await expect(app(h).execute(rename('나'))).resolves.toMatchObject({
      ok: true,
    });
  });

  test('W10b: from save-failed, "버리고 옮기기" switches and drops the edit', async () => {
    const h = setUp();
    const { fs, disk } = await openProject(h);
    const before = await disk.readText(A_ORDER);
    const gen = modelGen(h);
    fs.failNext('writeText', A_ORDER, new Error('disk full'));
    await app(h).execute(rename('가'));
    await h.settle();
    expect(edit(h).save).toBe('failed');
    void app(h).selectModel('b');
    await h.settle();
    expect(app(h).dialog).toEqual({ kind: 'unsaved' });
    expect(modelGen(h)).toBe(gen);
    app(h).resolveUnsaved('discard');
    await h.settle();
    expect(app(h)).toMatchObject({ model: 'b', dialog: null });
    expect(modelGen(h)).toBe(gen + 1);
    expect(last(h)).toMatchObject({ kind: 'reset', reason: 'switch' });
    expect(edit(h)).toMatchObject({ save: 'idle', pending: false });
    expect(kinds(h)).not.toContain('save-failed');
    expect(await disk.readText(A_ORDER)).toBe(before);
  });

  test('W10b: a newer switch while the dialog is up takes it over; the last one is made', async () => {
    const h = setUp();
    const { fs } = await openProject(h);
    fs.failNext('writeText', A_ORDER, new Error('disk full'));
    await app(h).execute(rename('가'));
    await h.settle();
    void app(h).selectModel('b');
    await h.settle();
    void app(h).selectModel('c');
    await h.settle();
    expect(app(h).dialog).toEqual({ kind: 'unsaved' });
    app(h).resolveUnsaved('discard');
    await h.settle();
    expect(app(h).model).toBe('c');
  });

  test('W10b: "취소" from a conflict brings the conflict dialog back', async () => {
    const h = setUp();
    const { fs, disk } = await openProject(h);
    fs.hold(A_ORDER, 'readText');
    await app(h).execute(rename('가'));
    await flush(h);
    await retext(disk, A_ORDER, 'name: 주문', 'name: 밖');
    fs.release(A_ORDER, 'readText');
    await h.settle();
    expect(app(h).dialog).toMatchObject({ kind: 'conflict' });
    void app(h).selectModel('b');
    await h.settle();
    expect(app(h).dialog).toEqual({ kind: 'unsaved' });
    app(h).resolveUnsaved('cancel');
    await h.settle();
    expect(app(h).dialog).toMatchObject({
      kind: 'conflict',
      paths: [A_ORDER],
    });
    expect(app(h).model).toBe('a');
  });
});

describe('AC-17·AC-23 폴더를 여는 길의 전환 (FR-06, W10·W10b·W10c)', () => {
  const folderGen = (h: Harness) => app(h).generation.folder;
  /** Whether the folder named `name` was remembered (a `folder` put). */
  const remembered = (h: Harness, name: string) =>
    h.puts.some(
      (put) =>
        put.key === FOLDER_KEY &&
        (put.value as { name?: string }).name === name,
    );

  /** The example opened, then an edit whose write fails: save-failed. */
  async function failedEdit(h: Harness): Promise<Opened> {
    const opened = await openShop(h);
    opened.fs.failNext('writeText', ORDER, new Error('disk full'));
    await app(h).execute(rename('가'));
    await h.settle();
    expect(edit(h).save).toBe('failed');
    return opened;
  }

  const other = (h: Harness) => {
    const root = fakeHandle('other');
    h.adapters.set(root, createMemoryFileSystem(tinyModel('other')));
    return root;
  };

  test('W10: "폴더 열기" asks for the folder at once, then waits for the write before the folder generation rises', async () => {
    const h = setUp();
    const { fs, disk } = await openShop(h);
    const gen = folderGen(h);
    fs.hold(ORDER, 'writeText');
    await app(h).execute(rename('가'));
    await flush(h);
    h.picks.push(other(h));
    void app(h).openFolder();
    // The picker was asked within the call (the click's activation).
    expect(h.picks).toHaveLength(0);
    await flush(h);
    expect(folderGen(h)).toBe(gen);
    expect(app(h).folder?.name).toBe('shop');
    fs.release(ORDER, 'writeText');
    await h.settle();
    expect(await disk.readText(ORDER)).toContain('name: 가\n');
    expect(folderGen(h)).toBe(gen + 1);
    expect(app(h)).toMatchObject({
      status: 'ready',
      folder: { name: 'other' },
    });
    expect(h.controller.commands()).toEqual([
      { seq: 1, kind: 'reset', model: '', reason: 'open' },
    ]);
    expect(remembered(h, 'other')).toBe(true);
  });

  test('W10c: from save-failed, "폴더 열기" then "취소": the folder is not begun, opened or remembered', async () => {
    const h = setUp();
    await failedEdit(h);
    const gen = folderGen(h);
    h.picks.push(other(h));
    void app(h).openFolder();
    expect(h.picks).toHaveLength(0);
    await h.settle();
    expect(app(h).dialog).toEqual({ kind: 'unsaved' });
    expect(folderGen(h)).toBe(gen);
    app(h).resolveUnsaved('cancel');
    await h.settle();
    expect(folderGen(h)).toBe(gen);
    expect(app(h)).toMatchObject({
      status: 'ready',
      folder: { name: 'shop' },
      dialog: null,
    });
    expect(edit(h).pending).toBe(true);
    expect(remembered(h, 'other')).toBe(false);
    expect(h.watches.map((watch) => watch.root.name)).toEqual(['shop']);
  });

  test('W10b: from save-failed, "폴더 열기" then "버리고 옮기기" opens the folder', async () => {
    const h = setUp();
    await failedEdit(h);
    const gen = folderGen(h);
    h.picks.push(other(h));
    void app(h).openFolder();
    await h.settle();
    app(h).resolveUnsaved('discard');
    await h.settle();
    expect(folderGen(h)).toBe(gen + 1);
    expect(app(h)).toMatchObject({ folder: { name: 'other' }, dialog: null });
    expect(edit(h)).toMatchObject({ pending: false, save: 'idle' });
    expect(kinds(h)).not.toContain('save-failed');
    expect(remembered(h, 'other')).toBe(true);
  });

  test('W10c: a dropped folder: the handle is taken within the drop event, then the dialog', async () => {
    let asked = 0;
    const h = setUp({
      files: {
        folderFromDrop: () => {
          asked += 1;
          return Promise.resolve(fakeHandle('other'));
        },
      },
    });
    await failedEdit(h);
    const gen = folderGen(h);
    void app(h).openDropped([]);
    expect(asked).toBe(1);
    await h.settle();
    expect(app(h).dialog).toEqual({ kind: 'unsaved' });
    app(h).resolveUnsaved('cancel');
    await h.settle();
    expect(folderGen(h)).toBe(gen);
    expect(app(h).folder?.name).toBe('shop');
    expect(remembered(h, 'other')).toBe(false);
  });

  test('W10b: openOpfsFolder waits the same way; "버리고 옮기기" opens it', async () => {
    const h = setUp();
    await failedEdit(h);
    const root = other(h);
    h.opfs.set('mine', root);
    const opening = h.controller.openOpfsFolder('mine');
    await h.settle();
    expect(app(h).dialog).toEqual({ kind: 'unsaved' });
    app(h).resolveUnsaved('discard');
    await opening;
    await h.settle();
    expect(app(h).folder).toEqual({ kind: 'opfs', name: 'mine' });
  });

  test('W10c: "예제 모델 열기" from save-failed: no copy until leaving; "취소" copies nothing', async () => {
    const h = setUp({ example: example() });
    await failedEdit(h);
    void app(h).openExample();
    await h.settle();
    expect(app(h).dialog).toEqual({ kind: 'unsaved' });
    expect(h.copies).toHaveLength(0);
    app(h).resolveUnsaved('cancel');
    await h.settle();
    expect(h.copies).toHaveLength(0);
    expect(app(h).folder?.name).toBe('shop');

    void app(h).openExample();
    await h.settle();
    app(h).resolveUnsaved('discard');
    await h.settle();
    expect(h.copies).toHaveLength(1);
    expect(app(h).folder).toEqual({ kind: 'opfs', name: 'example-shop' });
  });

  test('W10c: "다시 열기" of the lost folder asks for read access at once, then the dialog', async () => {
    const h = setUp();
    const { root } = await failedEdit(h);
    h.probes.set(root, 'denied');
    h.watchOf(root).deps.onLost?.('denied');
    expect(app(h).folderLost).toBe(true);
    const gen = folderGen(h);
    let asked = 0;
    h.access.set(root, 'granted');
    const request = h.access.get.bind(h.access);
    h.access.get = (key) => {
      asked += 1;
      return request(key);
    };
    h.probes.set(root, 'alive');
    void app(h).reopenLost();
    expect(asked).toBe(1);
    await h.settle();
    expect(app(h).dialog).toEqual({ kind: 'unsaved' });
    expect(folderGen(h)).toBe(gen);
    app(h).resolveUnsaved('discard');
    await h.settle();
    expect(folderGen(h)).toBe(gen + 1);
    expect(app(h)).toMatchObject({ folderLost: false, status: 'ready' });
  });

  test('W10: only the last of the folders asked while waiting is opened', async () => {
    const h = setUp();
    const { fs } = await openShop(h);
    const gen = folderGen(h);
    fs.hold(ORDER, 'writeText');
    await app(h).execute(rename('가'));
    await flush(h);
    const first = other(h);
    const second = fakeHandle('second');
    h.adapters.set(second, createMemoryFileSystem(tinyModel('second')));
    h.picks.push(first, second);
    void app(h).openFolder();
    void app(h).openFolder();
    await flush(h);
    fs.release(ORDER, 'writeText');
    await h.settle();
    expect(app(h).folder?.name).toBe('second');
    expect(folderGen(h)).toBe(gen + 1);
    expect(remembered(h, 'other')).toBe(false);
  });

  test('W10: a model switch asked after a folder waiting drops the folder', async () => {
    const h = setUp();
    const disk = createMemoryFileSystem({
      ...under('a', example()),
      ...under('b', tinyModel('b')),
    });
    const fs = createDeferredFileSystem(disk);
    const root = fakeHandle('project');
    h.adapters.set(root, fs);
    await h.openPicked(root);
    fs.hold('a/entities/order.yaml', 'writeText');
    await app(h).execute(rename('가'));
    await flush(h);
    h.picks.push(other(h));
    void app(h).openFolder();
    // The folder is picked, then a switch is asked while it waits.
    await flush(h);
    void app(h).selectModel('b');
    await flush(h);
    fs.release('a/entities/order.yaml', 'writeText');
    await h.settle();
    expect(app(h)).toMatchObject({ folder: { name: 'project' }, model: 'b' });
  });
});

describe('AC-15 표시 설정 (FR-12)', () => {
  const executes = (h: Harness) =>
    h.controller.commands().filter((line) => line.kind === 'execute');
  const shown = (h: Harness) => ({ names: app(h).names, level: app(h).level });

  test("a tab shows its layout's display, both as logical, else logical and attribute", async () => {
    const files = replaceIn(
      example(),
      'layouts/sales.json',
      '"level": "attribute",\n    "names": "logical"',
      '"level": "key",\n    "names": "physical"',
    );
    const h = setUp();
    await openShop(h, files);
    expect(app(h).activeTab).toBe('catalog');
    expect(shown(h)).toEqual({ names: 'logical', level: 'attribute' });
    app(h).openTab('sales');
    expect(shown(h)).toEqual({ names: 'physical', level: 'key' });
    expect(app(h).display).toEqual({});

    const both = replaceIn(
      example(),
      'layouts/sales.json',
      '"names": "logical"',
      '"names": "both"',
    );
    const h2 = setUpController();
    try {
      await openShop(h2, both);
      h2.store.getState().openTab('sales');
      expect(h2.store.getState().names).toBe('logical');
    } finally {
      h2.tearDown();
    }
  });

  test('the segments change this browser only, with write permission or without: no command, no request, remembered', async () => {
    for (const permission of ['prompt', 'granted'] as const) {
      const h = setUp();
      const { disk } = await openShop(h, example(), undefined, permission);
      const before = await disk.readText('layouts/catalog.json');
      app(h).setNames('physical');
      app(h).setLevel('key');
      expect(shown(h)).toEqual({ names: 'physical', level: 'key' });
      const display = { catalog: { names: 'physical', level: 'key' } };
      expect(app(h).display).toEqual(display);
      await h.settle();
      expect(executes(h)).toEqual([]);
      expect(app(h).edit.canUndo).toBe(false);
      expect(h.writeRequests).toEqual([]);
      expect(await disk.readText('layouts/catalog.json')).toBe(before);
      const memory = (await h.kv.get(STATE_KEY)) as RememberedState;
      expect(memory.models['']!.display).toEqual(display);
      // The layout's own value again leaves nothing to remember.
      app(h).setNames('logical');
      app(h).setLevel('attribute');
      expect(app(h).display).toEqual({});
    }
  });

  test('a closed tab opens again as it was shown', async () => {
    const h = setUp();
    await openShop(h);
    app(h).openTab('sales');
    app(h).setLevel('key');
    app(h).closeTab('sales');
    expect(shown(h)).toEqual({ names: 'logical', level: 'attribute' });
    app(h).openTab('sales');
    expect(shown(h)).toEqual({ names: 'logical', level: 'key' });
  });

  test('what is remembered is shown over the layout', async () => {
    const root = fakeHandle('shop');
    const kv = createMemoryKeyValueStore({
      [FOLDER_KEY]: { kind: 'picked', name: 'shop', handle: root },
      [STATE_KEY]: {
        version: 1,
        models: {
          '': {
            tabs: ['catalog', 'sales'],
            activeTab: 'sales',
            display: { sales: { names: 'physical', level: 'key' } },
          },
        },
      } satisfies RememberedState,
    });
    const h = setUp({ kv });
    h.adapters.set(root, createMemoryFileSystem(example()));
    await h.controller.start();
    await h.settle();
    expect(app(h)).toMatchObject({
      tabs: ['catalog', 'sales'],
      activeTab: 'sales',
      names: 'physical',
      level: 'key',
      display: { sales: { names: 'physical', level: 'key' } },
    });
  });

  test('the overrides go when another model or folder opens', async () => {
    const h = setUp();
    await openShop(h, example(), undefined, 'prompt');
    app(h).setNames('physical');
    const other = fakeHandle('other');
    h.adapters.set(other, createMemoryFileSystem(example()));
    await h.openPicked(other);
    expect(app(h)).toMatchObject({ names: 'logical', display: {} });
  });

  test('saveDisplay: one layout.update of what differs, and the browser keeps nothing of its own', async () => {
    const h = setUp();
    const { disk } = await openShop(h);
    app(h).setNames('physical');
    await app(h).saveDisplay();
    expect(executes(h)).toEqual([
      expect.objectContaining({
        origin: 'ui',
        ok: true,
        changed: true,
        command: {
          type: 'layout.update',
          subjectArea: 'catalog',
          set: { display: { names: 'physical' } },
        },
      }),
    ]);
    expect(shown(h)).toEqual({ names: 'physical', level: 'attribute' });
    expect(app(h).display).toEqual({});
    await h.settle();
    expect(
      JSON.parse(await disk.readText('layouts/catalog.json')).display,
    ).toEqual({ names: 'physical' });
    await app(h).undo();
    expect(app(h).names).toBe('logical');
  });

  test('saveDisplay whose file is not written keeps the browser’s own', async () => {
    const h = setUp();
    const { fs } = await openShop(h);
    app(h).setNames('physical');
    fs.failNext('writeText', 'layouts/catalog.json', new Error('disk full'));
    await app(h).saveDisplay();
    await h.settle();
    expect(edit(h)).toMatchObject({ save: 'failed' });
    expect(app(h).display).toEqual({ catalog: { names: 'physical' } });
    await app(h).retrySave();
    await h.settle();
    expect(edit(h)).toMatchObject({ save: 'saved' });
    expect(app(h).display).toEqual({});
  });

  test('saveDisplay clears its own tab, though another is open by then', async () => {
    const h = setUp();
    await openShop(h);
    app(h).setNames('physical');
    const saving = app(h).saveDisplay();
    app(h).openTab('party');
    await saving;
    await h.settle();
    expect(app(h).display).toEqual({});
    expect(app(h)).toMatchObject({ activeTab: 'party', names: 'logical' });
  });

  test('saveDisplay on party makes layouts/party.json with no nodes; the whole model has no subjectArea', async () => {
    const h = setUp();
    const { disk } = await openShop(h);
    app(h).openTab('party');
    app(h).setLevel('key');
    await app(h).saveDisplay();
    app(h).openTab('*');
    app(h).setNames('physical');
    await app(h).saveDisplay();
    await h.settle();
    expect(JSON.parse(await disk.readText('layouts/party.json'))).toMatchObject(
      { subjectArea: 'party', display: { level: 'key' }, nodes: {} },
    );
    expect(
      (executes(h).at(-1) as { command: object }).command,
    ).not.toHaveProperty('subjectArea');
    expect(
      JSON.parse(await disk.readText('layouts/_model.json')).display,
    ).toEqual({ names: 'physical' });
  });

  test('a reveal turns the names in this browser only', async () => {
    const h = setUp();
    const { disk } = await openShop(h);
    const before = await disk.readText('layouts/catalog.json');
    app(h).revealEntity('product_tag');
    expect(app(h).display).toEqual({ catalog: { names: 'physical' } });
    await h.settle();
    expect(executes(h)).toEqual([]);
    expect(await disk.readText('layouts/catalog.json')).toBe(before);
  });

  test('not editable (folder lost): the override only, even with write permission', async () => {
    const h = setUp();
    const { root } = await openShop(h);
    h.probes.set(root, 'missing');
    h.watchOf(root).deps.onLost?.('missing');
    app(h).setNames('physical');
    expect(app(h).names).toBe('physical');
    expect(executes(h)).toEqual([]);
  });
});

describe('단계 2 리뷰 1회차: 권한 요청, 버리기, 떠나기의 차례', () => {
  const A_ORDER = 'a/entities/order.yaml';
  const notAllowed = () =>
    new DOMException('The request is not allowed.', 'NotAllowedError');

  /** Write permission requests the test answers by hand. */
  function heldAsks() {
    const asks: { root: string; answer: (access: WriteAccess) => void }[] = [];
    const askWritePermission = (root: FileSystemDirectoryHandle) =>
      new Promise<WriteAccess>((answer) => {
        asks.push({ root: root.name, answer });
      });
    return { asks, files: { askWritePermission } };
  }

  /** A project of two models, `a` (the example) shown. */
  async function openProject(h: Harness): Promise<Opened> {
    const disk = createMemoryFileSystem({
      ...under('a', example()),
      ...under('b', tinyModel('b')),
    });
    const fs = createDeferredFileSystem(disk);
    const root = fakeHandle('project');
    h.adapters.set(root, fs);
    await h.openPicked(root);
    expect(app(h).model).toBe('a');
    return { root, fs, disk };
  }

  /** An edit of `a`'s order whose write is refused for permission: save-failed, prompt. */
  async function refusedWrite(h: Harness, opened: Opened) {
    opened.fs.failNext('writeText', A_ORDER, notAllowed());
    await app(h).execute(rename('가'));
    await h.settle();
    expect(edit(h)).toMatchObject({ save: 'failed', permission: 'prompt' });
  }

  test('#1: a retry whose permission answer comes after "버리고 옮기기" writes nothing', async () => {
    const held = heldAsks();
    const h = setUp({ files: held.files });
    const opened = await openProject(h);
    const before = await opened.disk.readText(A_ORDER);
    await refusedWrite(h, opened);
    const retried = app(h).retrySave();
    expect(held.asks).toHaveLength(1);
    void app(h).selectModel('b');
    await flush(h);
    expect(app(h).dialog).toEqual({ kind: 'unsaved' });
    app(h).resolveUnsaved('discard');
    held.asks[0].answer('granted');
    await retried;
    await h.settle();
    expect(app(h).model).toBe('b');
    expect(writesOf(opened.fs, A_ORDER)).toBe(1);
    expect(await opened.disk.readText(A_ORDER)).toBe(before);
  });

  test("#2: a late answer for the folder left does not become the next folder's permission", async () => {
    const held = heldAsks();
    const h = setUp({ files: held.files });
    await openShop(h, example(), undefined, 'prompt');
    const asked = app(h).execute(rename('가'));
    expect(held.asks).toHaveLength(1);
    const other = fakeHandle('other');
    h.adapters.set(other, createMemoryFileSystem(tinyModel('other')));
    h.writeAccess.set(other, 'denied');
    await h.openPicked(other);
    expect(edit(h).permission).toBe('denied');
    held.asks[0].answer('granted');
    await expect(asked).resolves.toMatchObject({ ok: false });
    await h.settle();
    expect(edit(h).permission).toBe('denied');
    expect(kinds(h)).toContain('permission');
  });

  test('#2: a request of the folder left does not stop edits in the next folder', async () => {
    const held = heldAsks();
    const h = setUp({ files: held.files });
    await openShop(h, example(), undefined, 'prompt');
    void app(h).execute(rename('가'));
    const other = fakeHandle('other');
    const disk = createMemoryFileSystem(example());
    h.adapters.set(other, disk);
    await h.openPicked(other);
    expect(edit(h).permission).toBe('granted');
    await expect(app(h).execute(rename('나'))).resolves.toMatchObject({
      ok: true,
    });
    await h.settle();
    expect(await disk.readText(ORDER)).toContain('name: 나\n');
    held.asks[0].answer('granted');
    await h.settle();
    expect(entity(h, 'order')?.data.name).toBe('나');
  });

  test('#3: "버리고 옮기기" from save-failed, the switch read fails: the edits are gone, editing goes on', async () => {
    const h = setUp();
    const opened = await openProject(h);
    const before = await opened.disk.readText(A_ORDER);
    opened.fs.failNext('writeText', A_ORDER, new Error('disk full'));
    await app(h).execute(rename('가'));
    await h.settle();
    void app(h).selectModel('b');
    await h.settle();
    expect(app(h).dialog).toEqual({ kind: 'unsaved' });
    opened.fs.failNext('readText', 'b/', new Error('cannot read b'));
    opened.fs.failNext('readText', 'b/', new Error('cannot read b'));
    app(h).resolveUnsaved('discard');
    await h.settle();
    expect(app(h)).toMatchObject({ model: 'a', switching: null, dialog: null });
    expect(kinds(h)).toContain('reload-error');
    expect(kinds(h)).not.toContain('save-failed');
    expect(edit(h)).toMatchObject({ pending: false });
    expect(edit(h).save).not.toBe('failed');
    expect(entity(h, 'order')?.data.name).toBe('주문');
    await expect(app(h).execute(rename('나', 'tag'))).resolves.toMatchObject({
      ok: true,
    });
    await h.settle();
    // Only the new edit is written: the dropped one never reaches the disk.
    expect(await opened.disk.readText(A_ORDER)).toBe(before);
    expect(await opened.disk.readText('a/entities/tag.yaml')).toContain(
      'name: 나\n',
    );
  });

  test('#3: "버리고 옮기기" from a conflict, the switch read fails: edits are taken and outside changes read', async () => {
    const h = setUp();
    const opened = await openProject(h);
    opened.fs.hold(A_ORDER, 'readText');
    await app(h).execute(rename('가'));
    await flush(h);
    await retext(opened.disk, A_ORDER, 'name: 주문', 'name: 밖');
    opened.fs.release(A_ORDER, 'readText');
    await h.settle();
    expect(app(h).dialog).toMatchObject({ kind: 'conflict' });
    void app(h).selectModel('b');
    await h.settle();
    expect(app(h).dialog).toEqual({ kind: 'unsaved' });
    opened.fs.failNext('readText', 'b/', new Error('cannot read b'));
    opened.fs.failNext('readText', 'b/', new Error('cannot read b'));
    app(h).resolveUnsaved('discard');
    await h.settle();
    expect(app(h)).toMatchObject({ model: 'a', dialog: null });
    expect(edit(h).save).not.toBe('conflict');
    const reloads = app(h).reloads;
    await signal(h, opened.root);
    expect(app(h).reloads).toBe(reloads + 1);
    expect(entity(h, 'order')?.data.name).toBe('밖');
    await expect(app(h).execute(rename('나', 'tag'))).resolves.toMatchObject({
      ok: true,
    });
    await h.settle();
    expect(edit(h)).toMatchObject({ save: 'saved', pending: false });
  });

  test('#3: "버리고 옮기기", then an address back to the model shown drops the switch: the edits stay dropped', async () => {
    const h = setUp();
    const opened = await openProject(h);
    const before = await opened.disk.readText(A_ORDER);
    opened.fs.failNext('writeText', A_ORDER, new Error('disk full'));
    await app(h).execute(rename('가'));
    await h.settle();
    void app(h).selectModel('b');
    await h.settle();
    opened.fs.hold('b/');
    app(h).resolveUnsaved('discard');
    await flush(h);
    expect(app(h).switching).toBe('b');
    h.goTo('#/m/a/all');
    opened.fs.release('b/');
    await h.settle();
    expect(app(h)).toMatchObject({ model: 'a', switching: null });
    expect(edit(h).pending).toBe(false);
    expect(kinds(h)).not.toContain('save-failed');
    await app(h).execute(rename('나', 'tag'));
    await h.settle();
    expect(await opened.disk.readText(A_ORDER)).toBe(before);
  });

  test('#4: a write under way fails after an undo back to the saved model: no failure, the owed reload runs', async () => {
    const h = setUp();
    const { root, fs } = await openShop(h);
    fs.hold(ORDER, 'writeText');
    fs.failNext('writeText', ORDER, new Error('disk full'));
    await app(h).execute(rename('가'));
    await flush(h);
    await app(h).undo();
    h.watchOf(root).signal();
    await h.clock.advance(1_000);
    await flush(h);
    const reloads = app(h).reloads;
    fs.release(ORDER, 'writeText');
    await h.settle();
    expect(edit(h)).toMatchObject({ save: 'idle', pending: false });
    expect(kinds(h)).not.toContain('save-failed');
    expect(app(h).reloads).toBe(reloads + 1);
  });

  test('#5: whenIdle waits for the permission request of "다시 시도" and the write behind it', async () => {
    const held = heldAsks();
    const h = setUp({ files: held.files });
    const { fs, disk } = await openShop(h);
    fs.failNext('writeText', ORDER, notAllowed());
    await app(h).execute(rename('가'));
    await h.settle();
    void app(h).retrySave();
    let idle = false;
    void h.controller.whenIdle().then(() => {
      idle = true;
    });
    await flush(h);
    await h.clock.advance(1_000);
    expect(idle).toBe(false);
    held.asks[0].answer('granted');
    await h.settle();
    expect(idle).toBe(true);
    expect(edit(h)).toMatchObject({ save: 'saved', pending: false });
    expect(await disk.readText(ORDER)).toContain('name: 가\n');
  });

  test('#6: "다시 시도" clicked again while asking joins the request; edits wait for its answer', async () => {
    const held = heldAsks();
    const h = setUp({ files: held.files });
    const { fs } = await openShop(h);
    fs.failNext('writeText', ORDER, notAllowed());
    await app(h).execute(rename('가'));
    await h.settle();
    const first = app(h).retrySave();
    const second = app(h).retrySave();
    expect(held.asks).toHaveLength(1);
    await flush(h);
    await expect(app(h).execute(rename('나', 'tag'))).resolves.toMatchObject({
      code: 'not-editable',
    });
    held.asks[0].answer('granted');
    await first;
    await second;
    await h.settle();
    expect(held.asks).toHaveLength(1);
    expect(edit(h)).toMatchObject({ save: 'saved', permission: 'granted' });
    expect(writesOf(fs, ORDER)).toBe(2);
  });

  /** A batch whose second new file fails after the first was made: save-partial. */
  async function partialWrite(h: Harness, opened: Opened) {
    opened.fs.failNext('writeText', 'a/entities/zz_b', new Error('cut off'));
    await app(h).execute({
      type: 'batch',
      commands: [
        { type: 'entity.create', id: 'zz_a', name: '가' },
        { type: 'entity.create', id: 'zz_b', name: '나' },
      ],
    });
  }

  test('#7: after save-partial a switch asks nothing: the edits are already dropped', async () => {
    const h = setUp();
    const opened = await openProject(h);
    await partialWrite(h, opened);
    await flush(h);
    expect(kinds(h)).toContain('save-partial');
    expect(edit(h).pending).toBe(false);
    void app(h).selectModel('b');
    await h.settle();
    expect(app(h)).toMatchObject({ model: 'b', dialog: null });
  });

  test('#7: a switch waiting for a write that ends in save-partial goes on without the dialog', async () => {
    const h = setUp();
    const opened = await openProject(h);
    opened.fs.hold('a/entities/zz_a', 'writeText');
    await partialWrite(h, opened);
    await flush(h);
    void app(h).selectModel('b');
    await flush(h);
    opened.fs.release('a/entities/zz_a', 'writeText');
    await h.settle();
    expect(app(h)).toMatchObject({ model: 'b', dialog: null });
  });

  test('#8: an earlier "폴더 열기" whose picker answers late does not override a later one', async () => {
    const picks: ((handle: FileSystemDirectoryHandle | null) => void)[] = [];
    const h = setUp({
      files: {
        pickFolder: () =>
          new Promise<FileSystemDirectoryHandle | null>((resolve) => {
            picks.push(resolve);
          }),
      },
    });
    const first = fakeHandle('first');
    h.adapters.set(first, createMemoryFileSystem(tinyModel('first')));
    const second = fakeHandle('second');
    h.adapters.set(second, createMemoryFileSystem(tinyModel('second')));
    const one = app(h).openFolder();
    const two = app(h).openFolder();
    expect(picks).toHaveLength(2);
    picks[1](second);
    await h.settle();
    expect(app(h).folder?.name).toBe('second');
    picks[0](first);
    await one;
    await two;
    await h.settle();
    expect(app(h).folder?.name).toBe('second');
  });

  test('#8: a picker answering late does not drop a model switch asked after it', async () => {
    let pick: (handle: FileSystemDirectoryHandle | null) => void = () => {};
    const h = setUp({
      files: {
        pickFolder: () =>
          h.picks.length > 0
            ? Promise.resolve(h.picks.shift()!)
            : new Promise<FileSystemDirectoryHandle | null>((resolve) => {
                pick = resolve;
              }),
      },
    });
    const opened = await openProject(h);
    opened.fs.hold(A_ORDER, 'writeText');
    await app(h).execute(rename('가'));
    await flush(h);
    void app(h).openFolder();
    void app(h).selectModel('b');
    const other = fakeHandle('other');
    h.adapters.set(other, createMemoryFileSystem(tinyModel('other')));
    pick(other);
    await flush(h);
    opened.fs.release(A_ORDER, 'writeText');
    await h.settle();
    expect(app(h)).toMatchObject({ folder: { name: 'project' }, model: 'b' });
  });

  test('#10: an address naming the model shown keeps a folder open waiting for the write', async () => {
    const h = setUp();
    const { fs } = await openShop(h);
    fs.hold(ORDER, 'writeText');
    await app(h).execute(rename('가'));
    await flush(h);
    const other = fakeHandle('other');
    h.adapters.set(other, createMemoryFileSystem(tinyModel('other')));
    h.picks.push(other);
    void app(h).openFolder();
    await flush(h);
    h.goTo('#/m/./table/order');
    fs.release(ORDER, 'writeText');
    await h.settle();
    expect(app(h).folder?.name).toBe('other');
  });

  test('#11: the reload-error reason of a failed switch is one line', async () => {
    const h = setUp();
    const opened = await openProject(h);
    opened.fs.failNext('readText', 'b/', new Error('cannot\nread b'));
    opened.fs.failNext('readText', 'b/', new Error('cannot\nread b'));
    void app(h).selectModel('b');
    await h.settle();
    expect(notice(h, 'reload-error')).toEqual({
      kind: 'reload-error',
      reason: 'cannot\\nread b',
    });
  });
});

describe('단계 2 리뷰 2회차: 떠나기의 차례, 권한, 버린 뒤의 상태, 다시 읽기', () => {
  const A_ORDER = 'a/entities/order.yaml';
  const notAllowed = () =>
    new DOMException('The request is not allowed.', 'NotAllowedError');

  /** Write permission requests the test answers by hand. */
  function heldAsks() {
    const asks: { root: string; answer: (access: WriteAccess) => void }[] = [];
    const askWritePermission = (root: FileSystemDirectoryHandle) =>
      new Promise<WriteAccess>((answer) => {
        asks.push({ root: root.name, answer });
      });
    return { asks, files: { askWritePermission } };
  }

  /** A project of two models, `a` (the example) shown. */
  async function openProject(h: Harness): Promise<Opened> {
    const disk = createMemoryFileSystem({
      ...under('a', example()),
      ...under('b', tinyModel('b')),
    });
    const fs = createDeferredFileSystem(disk);
    const root = fakeHandle('project');
    h.adapters.set(root, fs);
    await h.openPicked(root);
    expect(app(h).model).toBe('a');
    return { root, fs, disk };
  }

  /** Folders `A` and `B`, each holding a tiny model of its name. */
  function twoFolders(h: Harness) {
    const a = fakeHandle('A');
    h.adapters.set(a, createMemoryFileSystem(tinyModel('a')));
    const b = fakeHandle('B');
    h.adapters.set(b, createMemoryFileSystem(tinyModel('b')));
    return { a, b };
  }

  for (const order of [
    ['A', 'B'],
    ['B', 'A'],
  ] as const) {
    test(`#1: drops A then B whose handles come ${order.join(' then ')}: B is opened`, async () => {
      const handed: ((handle: FileSystemDirectoryHandle) => void)[] = [];
      const h = setUp({
        files: {
          folderFromDrop: () =>
            new Promise<FileSystemDirectoryHandle>((resolve) => {
              handed.push(resolve);
            }),
        },
      });
      await openShop(h);
      const { a, b } = twoFolders(h);
      const dropA = app(h).openDropped([]);
      const dropB = app(h).openDropped([]);
      expect(handed).toHaveLength(2);
      const give = { A: () => handed[0](a), B: () => handed[1](b) };
      give[order[0]]();
      await h.settle();
      give[order[1]]();
      await dropA;
      await dropB;
      await h.settle();
      expect(app(h)).toMatchObject({
        status: 'ready',
        folder: { name: 'B' },
      });
    });

    test(`#1: openOpfsFolder A then B whose folders come ${order.join(' then ')}: B is opened`, async () => {
      const handed = new Map<string, () => void>();
      const roots: Record<string, FileSystemDirectoryHandle> = {};
      const h = setUp({
        files: {
          openOpfs: (name) =>
            new Promise<FileSystemDirectoryHandle>((resolve) => {
              handed.set(name, () => resolve(roots[name]));
            }),
        },
      });
      await openShop(h);
      const { a, b } = twoFolders(h);
      roots.A = a;
      roots.B = b;
      const openA = h.controller.openOpfsFolder('A');
      const openB = h.controller.openOpfsFolder('B');
      handed.get(order[0])!();
      await h.settle();
      handed.get(order[1])!();
      await openA;
      await openB;
      await h.settle();
      expect(app(h).folder).toEqual({ kind: 'opfs', name: 'B' });
    });
  }

  test('#2: granted, an undo back to the saved model, then the write fails with NotAllowedError: permission drops to prompt', async () => {
    const held = heldAsks();
    const h = setUp({ files: held.files });
    const { fs } = await openShop(h);
    expect(edit(h).permission).toBe('granted');
    fs.hold(ORDER, 'writeText');
    fs.failNext('writeText', ORDER, notAllowed());
    await app(h).execute(rename('가'));
    await flush(h);
    await app(h).undo();
    fs.release(ORDER, 'writeText');
    await h.settle();
    expect(edit(h)).toMatchObject({
      permission: 'prompt',
      save: 'idle',
      pending: false,
    });
    expect(kinds(h)).not.toContain('save-failed');
    // The next edit asks first.
    void app(h).execute(rename('나'));
    expect(held.asks).toHaveLength(1);
  });

  test('#2: a partial save ending in NotAllowedError drops permission to prompt', async () => {
    const h = setUp();
    const opened = await openProject(h);
    opened.fs.failNext('writeText', 'a/entities/zz_b', notAllowed());
    await app(h).execute({
      type: 'batch',
      commands: [
        { type: 'entity.create', id: 'zz_a', name: '가' },
        { type: 'entity.create', id: 'zz_b', name: '나' },
      ],
    });
    await h.settle();
    expect(kinds(h)).toContain('save-partial');
    expect(edit(h).permission).toBe('prompt');
  });

  test('#3: "다시 시도" with permission denied neither writes nor asks', async () => {
    const held = heldAsks();
    const h = setUp({ files: held.files });
    const { fs } = await openShop(h);
    fs.failNext('writeText', ORDER, notAllowed());
    await app(h).execute(rename('가'));
    await h.settle();
    expect(edit(h)).toMatchObject({ save: 'failed', permission: 'prompt' });
    const first = app(h).retrySave();
    expect(held.asks).toHaveLength(1);
    held.asks[0].answer('denied');
    await first;
    await h.settle();
    expect(edit(h)).toMatchObject({ save: 'failed', permission: 'denied' });
    const writes = writesOf(fs, ORDER);
    await app(h).retrySave();
    await h.settle();
    expect(held.asks).toHaveLength(1);
    expect(writesOf(fs, ORDER)).toBe(writes);
    expect(edit(h)).toMatchObject({ save: 'failed', permission: 'denied' });
  });

  test('#4: "버리고 옮기기" after an earlier save, the switch fails: the status is still saved', async () => {
    const h = setUp();
    const opened = await openProject(h);
    await app(h).execute(rename('가'));
    await h.settle();
    expect(edit(h).save).toBe('saved');
    opened.fs.failNext('writeText', A_ORDER, new Error('disk full'));
    await app(h).execute(rename('나'));
    await h.settle();
    expect(edit(h).save).toBe('failed');
    void app(h).selectModel('b');
    await h.settle();
    opened.fs.failNext('readText', 'b/', new Error('cannot read b'));
    opened.fs.failNext('readText', 'b/', new Error('cannot read b'));
    app(h).resolveUnsaved('discard');
    await h.settle();
    expect(app(h).model).toBe('a');
    expect(edit(h)).toMatchObject({ save: 'saved', pending: false });
    expect(entity(h, 'order')?.data.name).toBe('가');
  });

  test('#4: "버리고 옮기기" with no save before, the switch fails: the status is idle', async () => {
    const h = setUp();
    const opened = await openProject(h);
    opened.fs.failNext('writeText', A_ORDER, new Error('disk full'));
    await app(h).execute(rename('가'));
    await h.settle();
    void app(h).selectModel('b');
    await h.settle();
    opened.fs.failNext('readText', 'b/', new Error('cannot read b'));
    opened.fs.failNext('readText', 'b/', new Error('cannot read b'));
    app(h).resolveUnsaved('discard');
    await h.settle();
    expect(edit(h)).toMatchObject({ save: 'idle', pending: false });
  });

  test('#5: a reload begun before an edit whose read then fails shows no reload-error; the owed reload runs', async () => {
    const h = setUp();
    const { root, fs } = await openShop(h);
    const reloads = app(h).reloads;
    fs.hold(TAG, 'readText');
    h.watchOf(root).signal();
    await h.clock.advance(300);
    await flush(h);
    expect(fs.waiting()).toBe(1);
    await app(h).execute(rename('가'));
    for (let i = 0; i < 5 && edit(h).pending; i++) await flush(h);
    expect(edit(h)).toMatchObject({ save: 'saved', pending: false });
    fs.failNext('readText', TAG, new Error('cannot read'));
    fs.failNext('readText', TAG, new Error('cannot read'));
    fs.release(TAG, 'readText');
    await h.settle();
    expect(kinds(h)).not.toContain('reload-error');
    expect(app(h).reloads).toBe(reloads + 1);
    expect(entity(h, 'order')?.data.name).toBe('가');
    expect(edit(h).canUndo).toBe(true);
  });

  test('#6: "버리고 옮기기" logs reset (switch) for the model left, then the new model\'s reset', async () => {
    const h = setUp();
    const opened = await openProject(h);
    opened.fs.failNext('writeText', A_ORDER, new Error('disk full'));
    await app(h).execute(rename('가'));
    await h.settle();
    void app(h).selectModel('b');
    await h.settle();
    app(h).resolveUnsaved('discard');
    await h.settle();
    expect(app(h).model).toBe('b');
    expect(h.controller.commands()).toEqual([
      { seq: 1, kind: 'reset', model: 'a', reason: 'open' },
      {
        seq: 2,
        kind: 'execute',
        origin: 'ui',
        model: 'a',
        command: rename('가'),
        ok: true,
        changed: true,
      },
      { seq: 3, kind: 'reset', model: 'a', reason: 'switch' },
      { seq: 4, kind: 'reset', model: 'b', reason: 'switch' },
    ]);
  });
});

describe('단계 2 리뷰 3회차: 다시 열기와 시작의 차례는 번호만', () => {
  type Name = 'A' | 'B';
  const orders = [
    ['A', 'B'],
    ['B', 'A'],
  ] as const;

  /** Folders `A` and `B`, each holding a tiny model of its name. */
  function twoFolders(h: Harness) {
    const a = fakeHandle('A');
    h.adapters.set(a, createMemoryFileSystem(tinyModel('a')));
    const b = fakeHandle('B');
    h.adapters.set(b, createMemoryFileSystem(tinyModel('b')));
    return { a, b };
  }

  /** Answers handed out by hand: the read permission asks and the picker. */
  function heldAnswers() {
    const grants: ((access: 'granted') => void)[] = [];
    const picks: ((handle: FileSystemDirectoryHandle) => void)[] = [];
    return {
      grants,
      picks,
      files: {
        requestReadAccess: () =>
          new Promise<'granted'>((resolve) => {
            grants.push(resolve);
          }),
        pickFolder: () =>
          new Promise<FileSystemDirectoryHandle>((resolve) => {
            picks.push(resolve);
          }),
      },
    };
  }

  for (const asked of orders) {
    for (const answered of orders) {
      test(`#1: "다시 열기" of A and "폴더 열기" of B asked ${asked.join(' then ')}, answered ${answered.join(' then ')}: ${asked[1]} is opened`, async () => {
        const held = heldAnswers();
        const a = fakeHandle('A');
        const h = setUp({
          kv: createMemoryKeyValueStore({
            [FOLDER_KEY]: { kind: 'picked', name: 'A', handle: a },
          }),
          files: {
            ...held.files,
            queryReadAccess: () => Promise.resolve('prompt'),
          },
        });
        h.adapters.set(a, createMemoryFileSystem(tinyModel('a')));
        const b = fakeHandle('B');
        h.adapters.set(b, createMemoryFileSystem(tinyModel('b')));
        await h.controller.start();
        await h.settle();
        expect(app(h).remembered).toMatchObject({ access: 'prompt' });
        const ask = {
          A: () => app(h).reopenRemembered(),
          B: () => app(h).openFolder(),
        };
        const first = ask[asked[0]]();
        const second = ask[asked[1]]();
        expect(held.grants).toHaveLength(1);
        expect(held.picks).toHaveLength(1);
        const answer = {
          A: () => held.grants[0]('granted'),
          B: () => held.picks[0](b),
        };
        answer[answered[0]]();
        await h.settle();
        answer[answered[1]]();
        await first;
        await second;
        await h.settle();
        expect(app(h)).toMatchObject({
          status: 'ready',
          folder: { name: asked[1] },
        });
      });
    }
  }

  for (const asked of orders) {
    for (const answered of orders) {
      const winner: Name = asked[1];
      test(`#2: "다시 열기" of the lost picked A and "폴더 열기" of B asked ${asked.join(' then ')}, answered ${answered.join(' then ')}: ${winner} is opened`, async () => {
        const held = heldAnswers();
        const h = setUp({ files: held.files });
        const { a, b } = twoFolders(h);
        const opening = app(h).openFolder();
        held.picks[0](a);
        await opening;
        await h.settle();
        expect(app(h).folder?.name).toBe('A');
        h.probes.set(a, 'denied');
        h.watchOf(a).deps.onLost?.('denied');
        expect(app(h).folderLost).toBe(true);
        h.probes.set(a, 'alive');
        const ask = {
          A: () => app(h).reopenLost(),
          B: () => app(h).openFolder(),
        };
        const first = ask[asked[0]]();
        const second = ask[asked[1]]();
        expect(held.grants).toHaveLength(1);
        expect(held.picks).toHaveLength(2);
        const answer = {
          A: () => held.grants[0]('granted'),
          B: () => held.picks[1](b),
        };
        answer[answered[0]]();
        await h.settle();
        answer[answered[1]]();
        await first;
        await second;
        await h.settle();
        expect(app(h)).toMatchObject({
          status: 'ready',
          folderLost: false,
          folder: { name: winner },
        });
      });

      test(`#2: "다시 열기" of the lost OPFS A and openOpfsFolder B asked ${asked.join(' then ')}, answered ${answered.join(' then ')}: ${winner} is opened`, async () => {
        const handed: { name: string; give: () => void }[] = [];
        const roots: Record<string, FileSystemDirectoryHandle> = {};
        const h = setUp({
          files: {
            openOpfs: (name) =>
              new Promise<FileSystemDirectoryHandle>((resolve) => {
                handed.push({ name, give: () => resolve(roots[name]) });
              }),
          },
        });
        const { a, b } = twoFolders(h);
        roots.A = a;
        roots.B = b;
        const opening = h.controller.openOpfsFolder('A');
        handed[0].give();
        await opening;
        await h.settle();
        expect(app(h).folder).toEqual({ kind: 'opfs', name: 'A' });
        h.watchOf(a).deps.onLost?.('missing');
        expect(app(h).folderLost).toBe(true);
        const ask = {
          A: () => app(h).reopenLost(),
          B: () => h.controller.openOpfsFolder('B'),
        };
        const first = ask[asked[0]]();
        const second = ask[asked[1]]();
        expect(handed.map((item) => item.name)).toEqual(['A', ...asked]);
        const answer = (name: Name) =>
          handed.find((item, i) => i > 0 && item.name === name)!.give();
        answer(answered[0]);
        await h.settle();
        answer(answered[1]);
        await first;
        await second;
        await h.settle();
        expect(app(h)).toMatchObject({
          status: 'ready',
          folderLost: false,
          folder: { kind: 'opfs', name: winner },
        });
      });
    }
  }

  for (const answered of orders) {
    test(`#2: start() with remembered OPFS A, then openOpfsFolder B, answered ${answered.join(' then ')}: B is opened`, async () => {
      const handed = new Map<string, () => void>();
      const roots: Record<string, FileSystemDirectoryHandle> = {};
      const h = setUp({
        kv: createMemoryKeyValueStore({
          [FOLDER_KEY]: { kind: 'opfs', name: 'A' },
        }),
        files: {
          openOpfs: (name) =>
            new Promise<FileSystemDirectoryHandle>((resolve) => {
              handed.set(name, () => resolve(roots[name]));
            }),
        },
      });
      const { a, b } = twoFolders(h);
      roots.A = a;
      roots.B = b;
      const starting = h.controller.start();
      const opening = h.controller.openOpfsFolder('B');
      await flush(h);
      expect([...handed.keys()].sort()).toEqual(['A', 'B']);
      handed.get(answered[0])!();
      await h.settle();
      handed.get(answered[1])!();
      await starting;
      await opening;
      await h.settle();
      expect(app(h)).toMatchObject({
        status: 'ready',
        folder: { kind: 'opfs', name: 'B' },
      });
    });
  }
});
