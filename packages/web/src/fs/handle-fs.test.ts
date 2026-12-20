import { FileNotFoundError } from '@erdmaker/core';
import { describe, expect, test } from 'vitest';
import { createHandleFileSystem } from './handle-fs';
import { createFakeFolder, type FakeFolder } from './testing/fake-handle';

const bytes = (...values: number[]) => new Uint8Array(values);
const utf8 = (text: string) => new TextEncoder().encode(text);
const concat = (...parts: Uint8Array[]) =>
  new Uint8Array(parts.flatMap((part) => [...part]));
const BOM = bytes(0xef, 0xbb, 0xbf);

/** The four byte samples of spec 7장 1. */
const BOM_SAMPLES: [string, Uint8Array][] = [
  [
    'BOM, CRLF, Korean, no final newline',
    concat(BOM, utf8('id: order\r\nname: 주문\r\nkind: 엔터티')),
  ],
  ['a BOM only', BOM],
  ['two BOMs and A', concat(BOM, BOM, utf8('A'))],
  [
    'bad bytes and a cut end',
    concat(utf8('a'), bytes(0xff, 0xfe), utf8('b'), bytes(0xe4, 0xb8)),
  ],
];

/** What Node's `readFile('utf8')` gives for the bytes. */
const nodeText = (data: Uint8Array) => Buffer.from(data).toString('utf8');

function setup(files: Record<string, string | Uint8Array> = {}) {
  const fake = createFakeFolder(files);
  return { fake, fs: createHandleFileSystem(fake.root) };
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('it did not reject');
}

async function expectNotFound(promise: Promise<unknown>, path: string) {
  const error = await rejection(promise);
  expect(error).toBeInstanceOf(FileNotFoundError);
  expect((error as FileNotFoundError).path).toBe(path);
}

const domError = (name: string) => new DOMException(name, name);

const isDomError = (error: unknown, name: string) =>
  error instanceof DOMException && error.name === name;

/** A path `folders` folders deep, each folder named `d`, ending in `last`. */
const deep = (folders: number, last = 'f.yaml') => 'd/'.repeat(folders) + last;

const removals = (fake: FakeFolder) =>
  fake.calls.filter((call) => call.startsWith('removeEntry'));

describe('AC-17 어댑터', () => {
  describe('readText', () => {
    test('a missing file rejects with FileNotFoundError and the path as given', async () => {
      const { fs } = setup({ 'a.yaml': 'x' });
      await expectNotFound(fs.readText('b.yaml'), 'b.yaml');
      await expectNotFound(fs.readText('gone/b.yaml'), 'gone/b.yaml');
    });

    test('a folder is not a file: FileNotFoundError', async () => {
      const { fs } = setup({ 'entities/a.yaml': 'x' });
      await expectNotFound(fs.readText('entities'), 'entities');
    });

    test('a path through a file is not a file: FileNotFoundError', async () => {
      const { fs } = setup({ 'a.yaml': 'x' });
      await expectNotFound(fs.readText('a.yaml/b.yaml'), 'a.yaml/b.yaml');
    });

    test("'' is the opened folder, not a file: FileNotFoundError", async () => {
      const { fs } = setup({ 'a.yaml': 'x' });
      await expectNotFound(fs.readText(''), '');
      await expectNotFound(fs.readText('.'), '.');
    });

    test('CRLF, Korean and a text without a final newline come back as written', async () => {
      const text = 'id: order\r\nname: 주문\r\nphysical: ORDERS';
      const { fs } = setup({ 'model.yaml': text });
      await expect(fs.readText('model.yaml')).resolves.toBe(text);
    });

    test.each(BOM_SAMPLES)(
      'the bytes "%s" read as Node reads them (the BOM stays)',
      async (_, data) => {
        const { fs } = setup({ 'x.yaml': data });
        await expect(fs.readText('x.yaml')).resolves.toBe(nodeText(data));
      },
    );

    test('a leading BOM is kept, a bad byte is U+FFFD', async () => {
      const { fs } = setup({
        'bom.yaml': concat(BOM, utf8('a')),
        'bad.yaml': bytes(0x61, 0xff),
      });
      await expect(fs.readText('bom.yaml')).resolves.toBe('﻿a');
      await expect(fs.readText('bad.yaml')).resolves.toBe('a�');
    });

    test('a leading /, empty segments and . read against the opened folder', async () => {
      const { fs } = setup({ 'a/b.yaml': 'ab' });
      await expect(fs.readText('/a//./b.yaml')).resolves.toBe('ab');
      await expect(fs.readText('a/b.yaml/')).resolves.toBe('ab');
    });

    test('a .. in the middle cancels the name before it', async () => {
      const { fs } = setup({ 'b.yaml': 'b' });
      await expect(fs.readText('a/../b.yaml')).resolves.toBe('b');
    });

    test('a path outside the opened folder is missing', async () => {
      const { fs, fake } = setup({ 'x.yaml': 'x' });
      await expectNotFound(fs.readText('../x.yaml'), '../x.yaml');
      await expectNotFound(fs.readText('a/../../x.yaml'), 'a/../../x.yaml');
      expect(fake.calls).toEqual([]);
    });

    test('a file the browser removes between the steps is missing, with the cause', async () => {
      const { fs, fake } = setup({ 'a.yaml': 'x' });
      fake.failNext('getFile', domError('NotFoundError'));
      const error = await rejection(fs.readText('a.yaml'));
      expect(error).toBeInstanceOf(FileNotFoundError);
      expect(isDomError((error as Error).cause, 'NotFoundError')).toBe(true);
    });

    test('a name the browser refuses (TypeError) is missing', async () => {
      const { fs, fake } = setup({ 'a.yaml': 'x' });
      fake.failNext('getFileHandle', new TypeError('Name is not allowed'));
      await expectNotFound(fs.readText('a.yaml'), 'a.yaml');
    });

    test('a path longer than 4,096 characters is missing', async () => {
      const { fs } = setup();
      const path = `${'x'.repeat(127)}/`.repeat(32) + 'y';
      await expectNotFound(fs.readText(path), path);
    });

    test('a file below 33 folders is missing even when it is there; below 32 it is read', async () => {
      const { fs, fake } = setup();
      fake.put(deep(33), 'deep');
      fake.put(deep(32), 'fits');
      await expectNotFound(fs.readText(deep(33)), deep(33));
      await expect(fs.readText(deep(32))).resolves.toBe('fits');
    });

    test('a name with NUL, a backslash or more than 255 bytes is missing even when it is there', async () => {
      const long = '가'.repeat(85) + 'a';
      const { fs } = setup({
        'a\0.yaml': 'nul',
        'a\\b.yaml': 'backslash',
        [long]: 'long',
        ['가'.repeat(85)]: 'fits',
      });
      await expectNotFound(fs.readText('a\0.yaml'), 'a\0.yaml');
      await expectNotFound(fs.readText('a\\b.yaml'), 'a\\b.yaml');
      await expectNotFound(fs.readText(long), long);
      await expect(fs.readText('가'.repeat(85))).resolves.toBe('fits');
    });

    test('withdrawn access rejects with NotAllowedError, unchanged', async () => {
      const { fs, fake } = setup({ 'a.yaml': 'x' });
      fake.permission = 'prompt';
      const error = await rejection(fs.readText('a.yaml'));
      expect(isDomError(error, 'NotAllowedError')).toBe(true);
    });

    test('a removed opened folder: every file is missing', async () => {
      const { fs, fake } = setup({ 'a.yaml': 'x' });
      fake.removeRoot();
      await expectNotFound(fs.readText('a.yaml'), 'a.yaml');
    });
  });

  describe('list', () => {
    test('entries directly below come back in code unit order with their kind', async () => {
      const { fs, fake } = setup();
      for (const name of ['b.yaml', '가.yaml', 'a.yaml', '_x', 'B.yaml']) {
        fake.put(name, name);
      }
      fake.makeFolder('c');
      fake.makeFolder('A');
      fake.put('c/inner.yaml', 'not listed');
      await expect(fs.list('')).resolves.toEqual([
        { name: 'A', kind: 'directory' },
        { name: 'B.yaml', kind: 'file' },
        { name: '_x', kind: 'file' },
        { name: 'a.yaml', kind: 'file' },
        { name: 'b.yaml', kind: 'file' },
        { name: 'c', kind: 'directory' },
        { name: '가.yaml', kind: 'file' },
      ]);
    });

    test('a folder listed by a path with /, . and .. is the same folder', async () => {
      const { fs } = setup({ 'e/b.yaml': 'b', 'e/a.yaml': 'a' });
      const want = [
        { name: 'a.yaml', kind: 'file' },
        { name: 'b.yaml', kind: 'file' },
      ];
      await expect(fs.list('e')).resolves.toEqual(want);
      await expect(fs.list('/e/./')).resolves.toEqual(want);
      await expect(fs.list('x/../e')).resolves.toEqual(want);
    });

    test('a missing folder is []', async () => {
      const { fs } = setup({ 'a.yaml': 'x' });
      await expect(fs.list('gone')).resolves.toEqual([]);
      await expect(fs.list('gone/deeper')).resolves.toEqual([]);
    });

    test('a file is not a folder: []', async () => {
      const { fs } = setup({ 'a.yaml': 'x' });
      await expect(fs.list('a.yaml')).resolves.toEqual([]);
      await expect(fs.list('a.yaml/b')).resolves.toEqual([]);
    });

    test('outside the opened folder is []', async () => {
      const { fs, fake } = setup({ 'a.yaml': 'x' });
      await expect(fs.list('..')).resolves.toEqual([]);
      await expect(fs.list('../x')).resolves.toEqual([]);
      expect(fake.calls).toEqual([]);
    });

    test('names no path can hold are left out', async () => {
      const { fs } = setup({
        'ok.yaml': 'x',
        'a\0.yaml': 'nul',
        'a\\b.yaml': 'backslash',
        [`${'가'.repeat(85)}a`]: 'long',
        ['가'.repeat(85)]: 'fits',
      });
      await expect(fs.list('')).resolves.toEqual([
        { name: 'ok.yaml', kind: 'file' },
        { name: '가'.repeat(85), kind: 'file' },
      ]);
    });

    test('a folder 32 deep lists its files but not its folders; 31 deep lists both', async () => {
      const { fs, fake } = setup();
      const folder = (n: number) => Array(n).fill('d').join('/');
      fake.put(`${folder(32)}/f.yaml`, 'x');
      fake.put(`${folder(31)}/g.yaml`, 'x');
      await expect(fs.list(folder(32))).resolves.toEqual([
        { name: 'f.yaml', kind: 'file' },
      ]);
      await expect(fs.list(folder(31))).resolves.toEqual([
        { name: 'd', kind: 'directory' },
        { name: 'g.yaml', kind: 'file' },
      ]);
    });

    test('a folder more than 32 deep is [] even when it is there', async () => {
      const { fs, fake } = setup();
      const folder = Array(33).fill('d').join('/');
      fake.put(`${folder}/f.yaml`, 'x');
      await expect(fs.list(folder)).resolves.toEqual([]);
    });

    test('an entry whose own path would pass 4,096 characters is left out', async () => {
      const { fs, fake } = setup();
      const folder = Array(20).fill('x'.repeat(200)).join('/');
      expect(folder).toHaveLength(4019);
      fake.put(`${folder}/${'s'.repeat(76)}`, 'fits');
      fake.put(`${folder}/${'t'.repeat(77)}`, 'too long');
      await expect(fs.list(folder)).resolves.toEqual([
        { name: 's'.repeat(76), kind: 'file' },
      ]);
    });

    test('withdrawn access rejects with NotAllowedError', async () => {
      const { fs, fake } = setup({ 'a.yaml': 'x' });
      fake.permission = 'denied';
      expect(isDomError(await rejection(fs.list('')), 'NotAllowedError')).toBe(
        true,
      );
    });

    test("a removed opened folder: list('') is [], as for a missing folder", async () => {
      const { fs, fake } = setup({ 'a.yaml': 'x' });
      fake.removeRoot();
      await expect(fs.list('')).resolves.toEqual([]);
    });
  });

  describe('writeText', () => {
    test('missing parent folders are made and the text is written as UTF-8', async () => {
      const { fs, fake } = setup();
      await fs.writeText('a/b/c.yaml', 'name: 주문\r\n');
      expect(fake.files()).toEqual({ 'a/b/c.yaml': utf8('name: 주문\r\n') });
      await expect(fs.readText('a/b/c.yaml')).resolves.toBe('name: 주문\r\n');
    });

    test('a BOM in the text is written as its bytes', async () => {
      const { fs, fake } = setup();
      await fs.writeText('x.yaml', '﻿x');
      expect(fake.files()['x.yaml']).toEqual(concat(BOM, utf8('x')));
    });

    test('writing over a longer file leaves only the new text', async () => {
      const { fs, fake } = setup({ 'a.yaml': 'a long old text' });
      await fs.writeText('a.yaml', 'new');
      expect(fake.text('a.yaml')).toBe('new');
    });

    test('a leading /, empty segments and . write against the opened folder', async () => {
      const { fs, fake } = setup();
      await fs.writeText('/a/./b//c.yaml', 'x');
      expect(Object.keys(fake.files())).toEqual(['a/b/c.yaml']);
    });

    test('over a folder: it is not a regular file, and the folder stays', async () => {
      const { fs, fake } = setup({ 'e/a.yaml': 'x' });
      const error = await rejection(fs.writeText('e', 'y'));
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toBe(
        'Cannot write e: it is not a regular file',
      );
      expect(fake.files()).toEqual({ 'e/a.yaml': utf8('x') });
    });

    test("'' is the opened folder: it is not a regular file", async () => {
      const { fs } = setup();
      expect(((await rejection(fs.writeText('', 'y'))) as Error).message).toBe(
        'Cannot write : it is not a regular file',
      );
    });

    test("through a file: the browser's TypeMismatchError as it is", async () => {
      const { fs, fake } = setup({ 'a.yaml': 'x' });
      const error = await rejection(fs.writeText('a.yaml/b.yaml', 'y'));
      expect(isDomError(error, 'TypeMismatchError')).toBe(true);
      expect(fake.files()).toEqual({ 'a.yaml': utf8('x') });
    });

    test.each(['../x.yaml', 'a/../../x.yaml', '..'])(
      '%j is outside the opened folder: refused, nothing made',
      async (path) => {
        const { fs, fake } = setup();
        const error = await rejection(fs.writeText(path, 'y'));
        expect(error).not.toBeInstanceOf(TypeError);
        expect((error as Error).message).toBe(
          `Cannot write ${path}: it is outside the opened folder`,
        );
        expect(fake.files()).toEqual({});
        expect(await fs.list('')).toEqual([]);
      },
    );

    test('a path longer than 4,096 characters: TypeError before any folder is made', async () => {
      const { fs } = setup();
      const path = `${'x'.repeat(127)}/`.repeat(32) + 'y';
      const error = await rejection(fs.writeText(path, 'z'));
      expect(error).toBeInstanceOf(TypeError);
      expect((error as Error).message).toBe(
        `Cannot write ${path.slice(0, 200)}…: its path is longer than 4096 characters`,
      );
      expect(await fs.list('')).toEqual([]);
    });

    test('below 33 folders: TypeError before any folder is made; below 32 it is written', async () => {
      const { fs, fake } = setup();
      const error = await rejection(fs.writeText(deep(33), 'z'));
      expect(error).toBeInstanceOf(TypeError);
      expect((error as Error).message).toBe(
        `Cannot write ${deep(33)}: its path has more than 32 folders`,
      );
      expect(await fs.list('')).toEqual([]);
      await fs.writeText(deep(32), 'fits');
      expect(fake.text(deep(32))).toBe('fits');
    });

    test.each([
      ['new/a\0b.yaml', 'A path cannot hold a NUL character: new/a\0b.yaml'],
      ['new/a\\b.yaml', 'A path cannot hold a backslash: new/a\\b.yaml'],
      [
        `new/${'가'.repeat(85)}a`,
        `Cannot write new/${'가'.repeat(85)}a: the name ${'가'.repeat(85)}a is longer than 255 bytes`,
      ],
    ])('%j: TypeError before any folder is made', async (path, message) => {
      const { fs } = setup();
      const error = await rejection(fs.writeText(path, 'z'));
      expect(error).toBeInstanceOf(TypeError);
      expect((error as Error).message).toBe(message);
      expect(await fs.list('')).toEqual([]);
    });

    test('a name of 255 bytes is written', async () => {
      const { fs, fake } = setup();
      await fs.writeText(`new/${'가'.repeat(85)}`, 'fits');
      expect(fake.text(`new/${'가'.repeat(85)}`)).toBe('fits');
    });

    test('a failed write is aborted and rejects with its error; the old text stays', async () => {
      const { fs, fake } = setup({ 'a.yaml': 'old' });
      const failure = domError('QuotaExceededError');
      fake.failNext('write', failure);
      expect(await rejection(fs.writeText('a.yaml', 'new'))).toBe(failure);
      expect(fake.calls).toEqual(['abort a.yaml']);
      expect(fake.text('a.yaml')).toBe('old');
    });

    test('a failed close is aborted and rejects with its error', async () => {
      const { fs, fake } = setup({ 'a.yaml': 'old' });
      const failure = domError('InvalidStateError');
      fake.failNext('close', failure);
      expect(await rejection(fs.writeText('a.yaml', 'new'))).toBe(failure);
      expect(fake.calls).toEqual(['abort a.yaml']);
      expect(fake.text('a.yaml')).toBe('old');
    });

    describe('W7 변형: a new file whose writing fails is removed again (분석 5.2)', () => {
      test.each(['createWritable', 'write', 'close'] as const)(
        'a failed %s: the file this call made is gone, the first error rejects',
        async (point) => {
          const { fs, fake } = setup({ 'a.yaml': 'a' });
          const failure = domError('QuotaExceededError');
          fake.failNext(point, failure);
          expect(await rejection(fs.writeText('e/new.yaml', 'new'))).toBe(
            failure,
          );
          expect(fake.text('e/new.yaml')).toBeUndefined();
          expect(removals(fake)).toEqual(['removeEntry e/new.yaml']);
          expect(fake.files()).toEqual({ 'a.yaml': utf8('a') });
        },
      );

      test('a failed removal still rejects with the first error', async () => {
        const { fs, fake } = setup();
        const failure = domError('QuotaExceededError');
        fake.failNext('write', failure);
        fake.failNext('removeEntry', domError('InvalidStateError'));
        expect(await rejection(fs.writeText('new.yaml', 'new'))).toBe(failure);
        expect(removals(fake)).toEqual(['removeEntry new.yaml']);
      });

      test('a file that was there is kept with its old text', async () => {
        const { fs, fake } = setup({ 'a.yaml': 'old' });
        fake.failNext('createWritable', domError('QuotaExceededError'));
        await rejection(fs.writeText('a.yaml', 'new'));
        expect(fake.text('a.yaml')).toBe('old');
        expect(removals(fake)).toEqual([]);
      });

      test('a written new file is not removed', async () => {
        const { fs, fake } = setup();
        await fs.writeText('new.yaml', 'new');
        expect(fake.text('new.yaml')).toBe('new');
        expect(removals(fake)).toEqual([]);
      });
    });

    test('withdrawn access rejects with NotAllowedError, unchanged', async () => {
      const { fs, fake } = setup();
      fake.permission = 'prompt';
      const error = await rejection(fs.writeText('a.yaml', 'x'));
      expect(isDomError(error, 'NotAllowedError')).toBe(true);
    });
  });

  describe('remove', () => {
    test('removes a file and nothing else', async () => {
      const { fs, fake } = setup({ 'e/a.yaml': 'a', 'e/b.yaml': 'b' });
      await fs.remove('e/a.yaml');
      expect(fake.files()).toEqual({ 'e/b.yaml': utf8('b') });
    });

    test('a missing file or folder on the way: nothing happens', async () => {
      const { fs, fake } = setup({ 'a.yaml': 'a' });
      await fs.remove('b.yaml');
      await fs.remove('gone/b.yaml');
      await fs.remove('a.yaml/b.yaml');
      expect(removals(fake)).toEqual([]);
      expect(Object.keys(fake.files())).toEqual(['a.yaml']);
    });

    test('a folder is refused without calling removeEntry, even an empty one', async () => {
      const { fs, fake } = setup();
      fake.makeFolder('empty');
      const error = await rejection(fs.remove('empty'));
      expect((error as Error).message).toBe(
        'Cannot remove empty: it is not a file',
      );
      expect(removals(fake)).toEqual([]);
      await expect(fs.list('')).resolves.toEqual([
        { name: 'empty', kind: 'directory' },
      ]);
    });

    test("'' is the opened folder: refused", async () => {
      const { fs, fake } = setup({ 'a.yaml': 'a' });
      expect(((await rejection(fs.remove(''))) as Error).message).toBe(
        'Cannot remove : it is not a file',
      );
      expect(removals(fake)).toEqual([]);
    });

    test('outside the opened folder or a path that cannot exist: nothing happens', async () => {
      const { fs, fake } = setup({ 'a.yaml': 'a', 'a\0.yaml': 'nul' });
      await fs.remove('../a.yaml');
      await fs.remove('a\0.yaml');
      await fs.remove(deep(33));
      expect(fake.calls).toEqual([]);
      expect(Object.keys(fake.files())).toEqual(['a\0.yaml', 'a.yaml']);
    });

    test('a leading / and . remove against the opened folder', async () => {
      const { fs, fake } = setup({ 'e/a.yaml': 'a' });
      await fs.remove('/./e//a.yaml');
      expect(fake.files()).toEqual({});
    });

    test('a file gone between the check and the removal: nothing happens', async () => {
      const { fs, fake } = setup({ 'a.yaml': 'a' });
      fake.failNext('removeEntry', domError('NotFoundError'));
      await expect(fs.remove('a.yaml')).resolves.toBeUndefined();
    });

    test('withdrawn access rejects with NotAllowedError', async () => {
      const { fs, fake } = setup({ 'a.yaml': 'a' });
      fake.permission = 'denied';
      const error = await rejection(fs.remove('a.yaml'));
      expect(isDomError(error, 'NotAllowedError')).toBe(true);
    });

    test('another failure of removeEntry rejects with it', async () => {
      const { fs, fake } = setup({ 'a.yaml': 'a' });
      const failure = domError('NoModificationAllowedError');
      fake.failNext('removeEntry', failure);
      expect(await rejection(fs.remove('a.yaml'))).toBe(failure);
    });
  });

  test('a write then a read gives the same text for every example-like text', async () => {
    const { fs } = setup();
    const texts = {
      'model.yaml': 'id: shop\nname: 쇼핑몰\n',
      'entities/order.yaml': 'id: order\r\n',
      'layouts/sales.json': '{\n  "nodes": []\n}\n',
    };
    for (const [path, text] of Object.entries(texts)) {
      await fs.writeText(path, text);
    }
    for (const [path, text] of Object.entries(texts)) {
      await expect(fs.readText(path)).resolves.toBe(text);
    }
    await expect(fs.list('')).resolves.toEqual([
      { name: 'entities', kind: 'directory' },
      { name: 'layouts', kind: 'directory' },
      { name: 'model.yaml', kind: 'file' },
    ]);
  });
});
