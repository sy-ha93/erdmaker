import { describe, expect, test } from 'vitest';
import {
  copyExample,
  EXAMPLE_FOLDER,
  folderFromDrop,
  getOpfsRoot,
  isSupported,
  openOpfs,
  pickFolder,
  queryReadAccess,
  requestReadAccess,
  type ReadAccess,
} from './open';
import { createFakeFolder } from './testing/fake-handle';

const picker = () => Promise.resolve(createFakeFolder().root);

/** A handle that records the permission descriptors it is given. */
function permissionSpy(answer: ReadAccess) {
  const asked: string[] = [];
  const handle = {
    kind: 'directory',
    queryPermission: (descriptor: unknown) => {
      asked.push(`query ${JSON.stringify(descriptor)}`);
      return Promise.resolve(answer);
    },
    requestPermission: (descriptor: unknown) => {
      asked.push(`request ${JSON.stringify(descriptor)}`);
      return Promise.resolve(answer);
    },
  } as unknown as FileSystemDirectoryHandle;
  return { handle, asked };
}

/** A dropped item: a file or a folder handle, or a dragged text. */
function item(
  kind: 'file' | 'string',
  handle: FileSystemHandle | null | Error,
  log?: string[],
): DataTransferItem {
  return {
    kind,
    getAsFileSystemHandle: () => {
      log?.push('asked');
      return handle instanceof Error
        ? Promise.reject(handle)
        : Promise.resolve(handle);
    },
  } as unknown as DataTransferItem;
}

const fileHandle = () =>
  ({ kind: 'file', name: 'a.yaml' }) as unknown as FileSystemHandle;

describe('여는 길', () => {
  describe('지원 판정', () => {
    test('a secure context with the folder picker is supported', () => {
      const win = { isSecureContext: true, showDirectoryPicker: picker };
      expect(isSupported(win)).toBe(true);
    });

    test('an insecure context is not supported', () => {
      const win = { isSecureContext: false, showDirectoryPicker: picker };
      expect(isSupported(win)).toBe(false);
    });

    test('a window without the folder picker is not supported', () => {
      expect(isSupported({ isSecureContext: true })).toBe(false);
    });

    test('a folder picker that is not a function is not supported', () => {
      const win = { isSecureContext: true, showDirectoryPicker: true };
      expect(isSupported(win)).toBe(false);
    });
  });

  describe('고르기', () => {
    test('asks for a folder to read under the id erdmaker', async () => {
      const folder = createFakeFolder();
      const options: unknown[] = [];
      const win = {
        isSecureContext: true,
        showDirectoryPicker: (given: unknown) => {
          options.push(given);
          return Promise.resolve(folder.root);
        },
      };
      expect(await pickFolder(win)).toBe(folder.root);
      expect(options).toEqual([{ id: 'erdmaker', mode: 'read' }]);
    });

    test('closing the picker (AbortError) is null', async () => {
      const win = {
        isSecureContext: true,
        showDirectoryPicker: () =>
          Promise.reject(new DOMException('closed', 'AbortError')),
      };
      expect(await pickFolder(win)).toBeNull();
    });

    test('other failures of the picker reject', async () => {
      const win = {
        isSecureContext: true,
        showDirectoryPicker: () =>
          Promise.reject(new DOMException('no gesture', 'SecurityError')),
      };
      await expect(pickFolder(win)).rejects.toMatchObject({
        name: 'SecurityError',
      });
    });
  });

  describe('끌어놓기', () => {
    test('the first folder among the dropped items is opened', async () => {
      const first = createFakeFolder({}, 'first').root;
      const second = createFakeFolder({}, 'second').root;
      const items = [
        item('string', null),
        item('file', fileHandle()),
        item('file', new DOMException('gone', 'NotFoundError')),
        item('file', first),
        item('file', second),
      ];
      expect(await folderFromDrop(items)).toBe(first);
    });

    test('files only are not a folder', async () => {
      const items = [item('file', fileHandle()), item('file', null)];
      expect(await folderFromDrop(items)).toBe('not-folder');
      expect(await folderFromDrop([item('string', null)])).toBe('not-folder');
    });

    test('asks every item for its handle before waiting for any', () => {
      const log: string[] = [];
      const folder = createFakeFolder().root;
      const items = [
        item('file', fileHandle(), log),
        item('file', folder, log),
        item('file', folder, log),
      ];
      const opened = folderFromDrop(items);
      expect(log).toEqual(['asked', 'asked', 'asked']);
      return opened;
    });
  });

  describe('OPFS와 예제', () => {
    test('the OPFS root comes from the storage manager', async () => {
      const opfs = createFakeFolder();
      const root = await getOpfsRoot({
        getDirectory: () => Promise.resolve(opfs.root),
      });
      expect(root).toBe(opfs.root);
    });

    test('opens an OPFS folder that is there and rejects one that is not', async () => {
      const opfs = createFakeFolder({ 'made/model.yaml': 'id: made\n' });
      const folder = await openOpfs('made', opfs.root);
      expect(folder.kind).toBe('directory');
      expect(folder.name).toBe('made');
      await expect(openOpfs('missing', opfs.root)).rejects.toMatchObject({
        name: 'NotFoundError',
      });
      expect(opfs.files()).toEqual({
        'made/model.yaml': new TextEncoder().encode('id: made\n'),
      });
    });

    test('copies the example into example-shop through the adapter', async () => {
      const opfs = createFakeFolder();
      const folder = await copyExample(
        {
          'entities/order.yaml': 'id: order\n',
          'model.yaml': '﻿id: shop\n',
        },
        opfs.root,
      );
      expect(folder.name).toBe(EXAMPLE_FOLDER);
      expect(EXAMPLE_FOLDER).toBe('example-shop');
      expect(Object.keys(opfs.files())).toEqual([
        'example-shop/entities/order.yaml',
        'example-shop/model.yaml',
      ]);
      expect(opfs.text('example-shop/model.yaml')).toBe('﻿id: shop\n');
    });

    test('removes the earlier copy first, so nothing of it is left', async () => {
      const opfs = createFakeFolder({
        'example-shop/model.yaml': 'id: changed\n',
        'example-shop/entities/stale.yaml': 'id: stale\n',
        'other/model.yaml': 'id: other\n',
      });
      await copyExample({ 'model.yaml': 'id: shop\n' }, opfs.root);
      expect(Object.keys(opfs.files())).toEqual([
        'example-shop/model.yaml',
        'other/model.yaml',
      ]);
      expect(opfs.text('example-shop/model.yaml')).toBe('id: shop\n');
      expect(opfs.calls).toContain('removeEntry example-shop');
    });

    test('a failure to remove the earlier copy rejects', async () => {
      const opfs = createFakeFolder({ 'example-shop/model.yaml': 'x' });
      opfs.failNext(
        'removeEntry',
        new DOMException('busy', 'NoModificationAllowedError'),
      );
      await expect(
        copyExample({ 'model.yaml': 'id: shop\n' }, opfs.root),
      ).rejects.toMatchObject({ name: 'NoModificationAllowedError' });
    });
  });

  describe('권한', () => {
    test.each<ReadAccess>(['granted', 'prompt', 'denied'])(
      'queryReadAccess answers %s and asks for read access only',
      async (answer) => {
        const spy = permissionSpy(answer);
        expect(await queryReadAccess(spy.handle)).toBe(answer);
        expect(spy.asked).toEqual(['query {"mode":"read"}']);
      },
    );

    test.each<ReadAccess>(['granted', 'prompt', 'denied'])(
      'requestReadAccess answers %s and asks for read access only',
      async (answer) => {
        const spy = permissionSpy(answer);
        expect(await requestReadAccess(spy.handle)).toBe(answer);
        expect(spy.asked).toEqual(['request {"mode":"read"}']);
      },
    );

    test('requestReadAccess asks within the caller’s own call stack', async () => {
      const folder = createFakeFolder();
      folder.permission = 'prompt';
      const answer = requestReadAccess(folder.root);
      // Before the returned promise is awaited: the request has already left.
      expect(folder.calls).toEqual(['requestPermission']);
      expect(await answer).toBe('granted');
    });
  });
});
