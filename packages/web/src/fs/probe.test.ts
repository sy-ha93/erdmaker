import { describe, expect, test } from 'vitest';
import { createHandleFileSystem } from './handle-fs';
import { probeRoot } from './probe';
import { createFakeFolder } from './testing/fake-handle';

describe('루트의 생사', () => {
  test('a living folder is alive', async () => {
    const fake = createFakeFolder({ 'model.yaml': 'id: shop\n' });
    await expect(probeRoot(fake.root)).resolves.toBe('alive');
  });

  test('an empty living folder is alive', async () => {
    await expect(probeRoot(createFakeFolder().root)).resolves.toBe('alive');
  });

  test('a removed folder is missing, though its access is still granted', async () => {
    const fake = createFakeFolder({ 'model.yaml': 'x' });
    fake.removeRoot();
    expect(fake.permission).toBe('granted');
    await expect(probeRoot(fake.root)).resolves.toBe('missing');
    // The adapter cannot tell: its list is [] for both.
    await expect(createHandleFileSystem(fake.root).list('')).resolves.toEqual(
      [],
    );
  });

  test('a folder made again with the same name is alive again', async () => {
    const fake = createFakeFolder({ 'model.yaml': 'x' });
    fake.removeRoot();
    fake.restoreRoot();
    await expect(probeRoot(fake.root)).resolves.toBe('alive');
  });

  test('a missing folder below a living one: the opened folder is alive', async () => {
    const fake = createFakeFolder({ 'model.yaml': 'x' });
    const fs = createHandleFileSystem(fake.root);
    await expect(fs.list('gone')).resolves.toEqual([]);
    await expect(probeRoot(fake.root)).resolves.toBe('alive');
  });

  test.each(['prompt', 'denied'] as const)(
    'read access %s is denied, without listing',
    async (permission) => {
      const fake = createFakeFolder({ 'model.yaml': 'x' });
      fake.permission = permission;
      fake.failNext('entries', new DOMException('x', 'NotFoundError'));
      await expect(probeRoot(fake.root)).resolves.toBe('denied');
      expect(fake.calls).toEqual(['queryPermission']);
    },
  );

  test('read access not granted is denied even when the folder could be listed', async () => {
    const fake = createFakeFolder({ 'model.yaml': 'x' });
    let listed = 0;
    // A handle whose access says prompt while its listing still works.
    const root = {
      queryPermission: () => Promise.resolve('prompt' as PermissionState),
      entries: () => {
        listed += 1;
        return fake.root.entries();
      },
    } as unknown as FileSystemDirectoryHandle;
    await expect(probeRoot(root)).resolves.toBe('denied');
    expect(listed).toBe(0);
  });

  test('closes the listing after its first step', async () => {
    const fake = createFakeFolder({ 'a.yaml': 'a', 'b.yaml': 'b' });
    let closed = 0;
    const root = {
      queryPermission: () => fake.root.queryPermission({ mode: 'read' }),
      entries: () => {
        const listing = fake.root.entries();
        return {
          next: () => listing.next(),
          return: (value: unknown) => {
            closed += 1;
            return listing.return?.(value as undefined);
          },
        };
      },
    } as unknown as FileSystemDirectoryHandle;
    await expect(probeRoot(root)).resolves.toBe('alive');
    expect(closed).toBe(1);
  });

  test('a listing refused with NotAllowedError is denied', async () => {
    const fake = createFakeFolder({ 'model.yaml': 'x' });
    fake.failNext('entries', new DOMException('x', 'NotAllowedError'));
    await expect(probeRoot(fake.root)).resolves.toBe('denied');
  });

  test('a listing that fails otherwise is alive', async () => {
    const fake = createFakeFolder({ 'model.yaml': 'x' });
    fake.failNext('entries', new DOMException('x', 'InvalidStateError'));
    await expect(probeRoot(fake.root)).resolves.toBe('alive');
  });

  test('a folder whose model.yaml files are all removed is alive', async () => {
    const fake = createFakeFolder({ 'model.yaml': 'x', 'm/model.yaml': 'y' });
    fake.delete('model.yaml');
    fake.delete('m/model.yaml');
    await expect(probeRoot(fake.root)).resolves.toBe('alive');
  });
});
