import { describe, expect, test } from 'vitest';
import { createHandleFileSystem } from './handle-fs';
import { askWritePermission, writePermission } from './permission';
import { createFakeFolder } from './testing/fake-handle';

const notAllowed = () =>
  new DOMException('The request is not allowed.', 'NotAllowedError');

describe('AC-18 쓰기 권한 (FR-05)', () => {
  describe('the fake folder keeps read and readwrite apart', () => {
    test('readwrite answers the write permission while reading is granted', async () => {
      const fake = createFakeFolder();
      fake.writePermission = 'prompt';
      await expect(fake.root.queryPermission({ mode: 'read' })).resolves.toBe(
        'granted',
      );
      await expect(
        fake.root.queryPermission({ mode: 'readwrite' }),
      ).resolves.toBe('prompt');
      expect(fake.calls).toEqual([
        'queryPermission',
        'queryPermission readwrite',
      ]);
    });

    test('without read access readwrite answers the read permission', async () => {
      const fake = createFakeFolder();
      fake.permission = 'denied';
      await expect(
        fake.root.queryPermission({ mode: 'readwrite' }),
      ).resolves.toBe('denied');
    });

    test('reading works and writing is refused while only reading is granted', async () => {
      const fake = createFakeFolder({ 'a.yaml': 'a' });
      fake.writePermission = 'prompt';
      const fs = createHandleFileSystem(fake.root);
      await expect(fs.readText('a.yaml')).resolves.toBe('a');
      await expect(fs.writeText('b.yaml', 'b')).rejects.toMatchObject({
        name: 'NotAllowedError',
      });
      await expect(fs.remove('a.yaml')).rejects.toMatchObject({
        name: 'NotAllowedError',
      });
      expect(fake.text('a.yaml')).toBe('a');
      expect(fake.text('b.yaml')).toBeUndefined();
    });
  });

  describe('writePermission', () => {
    test.each(['granted', 'prompt', 'denied'] as const)(
      'a picked folder: what readwrite answers (%s), without asking',
      async (answer) => {
        const fake = createFakeFolder();
        fake.writePermission = answer;
        await expect(writePermission(fake.root)).resolves.toBe(answer);
        expect(fake.calls).toEqual(['queryPermission readwrite']);
      },
    );

    test('an OPFS folder is always granted and the folder is not asked', async () => {
      const fake = createFakeFolder();
      fake.writePermission = 'prompt';
      await expect(writePermission(fake.root, { opfs: true })).resolves.toBe(
        'granted',
      );
      expect(fake.calls).toEqual([]);
    });

    test('a failing query is prompt: the next edit asks', async () => {
      const fake = createFakeFolder();
      const root = {
        ...fake.root,
        queryPermission: () => Promise.reject(new Error('gone')),
      } as unknown as FileSystemDirectoryHandle;
      await expect(writePermission(root)).resolves.toBe('prompt');
    });
  });

  describe('askWritePermission', () => {
    test('the request leaves within the call, before any await', () => {
      const fake = createFakeFolder();
      fake.writePermission = 'prompt';
      void askWritePermission(fake.root);
      expect(fake.calls).toEqual(['requestPermission readwrite']);
    });

    test('granted: writes then work', async () => {
      const fake = createFakeFolder();
      fake.writePermission = 'prompt';
      await expect(askWritePermission(fake.root)).resolves.toBe('granted');
      await createHandleFileSystem(fake.root).writeText('a.yaml', 'a');
      expect(fake.text('a.yaml')).toBe('a');
    });

    test('W11b: a refused request is what the query says afterwards, not denied', async () => {
      const fake = createFakeFolder();
      fake.writePermission = 'prompt';
      fake.failNext('requestPermission', notAllowed());
      await expect(askWritePermission(fake.root)).resolves.toBe('prompt');
      expect(fake.calls).toEqual([
        'requestPermission readwrite',
        'queryPermission readwrite',
      ]);
    });

    test('W11b: a closed prompt stays prompt', async () => {
      const fake = createFakeFolder();
      fake.writePermission = 'prompt';
      fake.writeRequestAnswer = 'prompt';
      await expect(askWritePermission(fake.root)).resolves.toBe('prompt');
    });

    test('a refusal the browser keeps is denied', async () => {
      const fake = createFakeFolder();
      fake.writePermission = 'prompt';
      fake.writeRequestAnswer = 'denied';
      await expect(askWritePermission(fake.root)).resolves.toBe('denied');
    });

    test('an OPFS folder is granted without a request', async () => {
      const fake = createFakeFolder();
      fake.writePermission = 'prompt';
      await expect(askWritePermission(fake.root, { opfs: true })).resolves.toBe(
        'granted',
      );
      expect(fake.calls).toEqual([]);
    });
  });
});
