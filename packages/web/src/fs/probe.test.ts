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
