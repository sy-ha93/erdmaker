import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { EXAMPLE_DIR, exampleFiles } from '../../core/src/testing/example.ts';
import type { createHandleFileSystem } from '../src/fs/handle-fs.ts';
import { adapterBundle } from './support/adapter-bundle.ts';
import {
  makeOpfsFolders,
  readOpfsFiles,
  removeOpfsFolder,
  toNumbers,
  writeOpfsFiles,
} from './support/opfs.ts';

declare global {
  var __adapterUnderTest: {
    createHandleFileSystem: typeof createHandleFileSystem;
  };
}

/** One adapter call, as data, so a list of them crosses into the page. */
type Step =
  | { op: 'readText' | 'list' | 'remove'; path: string }
  | { op: 'writeText'; path: string; text: string };

/** What a call gave: its value, or the name and message of what it threw. */
type Outcome = { value: unknown } | { error: string; message: string };

/** Runs the steps one after another with the adapter over the OPFS folder `folder`. */
function run(page: Page, folder: string, steps: Step[]): Promise<Outcome[]> {
  return page.evaluate(
    async ({ folder, steps }) => {
      const opfs = await navigator.storage.getDirectory();
      const root = await opfs.getDirectoryHandle(folder, { create: true });
      const fs = globalThis.__adapterUnderTest.createHandleFileSystem(root);
      const outcomes: Outcome[] = [];
      for (const step of steps) {
        try {
          const value =
            step.op === 'writeText'
              ? await fs.writeText(step.path, step.text)
              : await fs[step.op](step.path);
          outcomes.push({ value });
        } catch (error) {
          const { name, message } = error as Error;
          outcomes.push({ error: name, message });
        }
      }
      return outcomes;
    },
    { folder, steps },
  );
}

/** The four byte samples of spec 7장 1. */
const BOM = [0xef, 0xbb, 0xbf];
const BOM_SAMPLES: Record<string, number[]> = {
  'crlf.yaml': [
    ...BOM,
    ...toNumbers('id: order\r\nname: 주문\r\nkind: 엔터티'),
  ],
  'bom-only.yaml': BOM,
  'two-boms.yaml': [...BOM, ...BOM, ...toNumbers('A')],
  'bad-bytes.yaml': [
    ...toNumbers('a'),
    0xff,
    0xfe,
    ...toNumbers('b'),
    0xe4,
    0xb8,
  ],
};

let bundle: string;

test.beforeAll(async () => {
  bundle = await adapterBundle();
});

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.addScriptTag({ content: bundle });
});

test.describe('AC-17 OPFS의 어댑터', () => {
  test('writes the 29 example files and reads back the same texts and bytes', async ({
    page,
  }) => {
    const files = exampleFiles();
    expect(Object.keys(files)).toHaveLength(29);
    const steps: Step[] = [
      ...Object.entries(files).map(([path, text]): Step => ({
        op: 'writeText',
        path,
        text,
      })),
      ...Object.keys(files).map((path): Step => ({ op: 'readText', path })),
    ];
    const outcomes = await run(page, 'example', steps);
    expect(outcomes.slice(0, 29)).toEqual(
      Object.keys(files).map(() => ({ value: undefined })),
    );
    expect(outcomes.slice(29)).toEqual(
      Object.values(files).map((text) => ({ value: text })),
    );
    const bytes = await readOpfsFiles(page, 'example');
    expect(Object.keys(bytes).sort()).toEqual(Object.keys(files).sort());
    for (const path of Object.keys(files)) {
      expect(bytes[path], path).toEqual(
        toNumbers(readFileSync(join(EXAMPLE_DIR, path))),
      );
    }
    await removeOpfsFolder(page, 'example');
  });

  test('reads the four BOM samples as Node reads them', async ({ page }) => {
    await writeOpfsFiles(page, 'bom', BOM_SAMPLES);
    const outcomes = await run(
      page,
      'bom',
      Object.keys(BOM_SAMPLES).map((path) => ({ op: 'readText', path })),
    );
    const temporary = mkdtempSync(join(tmpdir(), 'erdmaker-web-bom-'));
    try {
      const want = Object.entries(BOM_SAMPLES).map(([name, data]) => {
        writeFileSync(join(temporary, name), new Uint8Array(data));
        return { value: readFileSync(join(temporary, name), 'utf8') };
      });
      expect(outcomes).toEqual(want);
      expect(outcomes[1]).toEqual({ value: '﻿' });
    } finally {
      rmSync(temporary, { recursive: true, force: true });
    }
  });

  test('lists entries made in reverse order in code unit order', async ({
    page,
  }) => {
    await makeOpfsFolders(page, 'order', ['c', 'A']);
    await writeOpfsFiles(page, 'order', {
      '가.yaml': toNumbers('x'),
      'b.yaml': toNumbers('x'),
      'a.yaml': toNumbers('x'),
      _x: toNumbers('x'),
      'B.yaml': toNumbers('x'),
      'c/z.yaml': toNumbers('x'),
      'c/Y.yaml': toNumbers('x'),
    });
    const [root, inner] = await run(page, 'order', [
      { op: 'list', path: '' },
      { op: 'list', path: '/c/.' },
    ]);
    expect(root).toEqual({
      value: [
        { name: 'A', kind: 'directory' },
        { name: 'B.yaml', kind: 'file' },
        { name: '_x', kind: 'file' },
        { name: 'a.yaml', kind: 'file' },
        { name: 'b.yaml', kind: 'file' },
        { name: 'c', kind: 'directory' },
        { name: '가.yaml', kind: 'file' },
      ],
    });
    expect(inner).toEqual({
      value: [
        { name: 'Y.yaml', kind: 'file' },
        { name: 'z.yaml', kind: 'file' },
      ],
    });
  });

  test('answers the rows of appendix A as the fake handle does', async ({
    page,
  }) => {
    await makeOpfsFolders(page, 'rows', ['empty']);
    await writeOpfsFiles(page, 'rows', {
      'a.yaml': toNumbers('a'),
      'e/b.yaml': toNumbers('b'),
    });
    const notFound = (path: string) => ({
      error: 'FileNotFoundError',
      message: `File not found: ${path}`,
    });
    const outcomes = await run(page, 'rows', [
      { op: 'readText', path: 'e' },
      { op: 'readText', path: 'a.yaml/b.yaml' },
      { op: 'readText', path: '' },
      { op: 'readText', path: '../a.yaml' },
      { op: 'readText', path: 'a\0.yaml' },
      { op: 'readText', path: '/./e//b.yaml' },
      { op: 'readText', path: 'x/../a.yaml' },
      { op: 'list', path: 'a.yaml' },
      { op: 'list', path: 'gone' },
      { op: 'list', path: '../x' },
      { op: 'writeText', path: 'e', text: 'y' },
      { op: 'writeText', path: 'a.yaml/b.yaml', text: 'y' },
      { op: 'writeText', path: '../x.yaml', text: 'y' },
      { op: 'writeText', path: 'new/a\\b.yaml', text: 'y' },
      { op: 'writeText', path: 'new/a\0b.yaml', text: 'y' },
      { op: 'remove', path: 'empty' },
      { op: 'remove', path: 'gone.yaml' },
      { op: 'remove', path: 'a.yaml/x' },
      { op: 'writeText', path: 'n/m/c.yaml', text: '주문\r\n' },
      { op: 'readText', path: 'n/m/c.yaml' },
      { op: 'list', path: '' },
    ]);
    expect(outcomes).toEqual([
      notFound('e'),
      notFound('a.yaml/b.yaml'),
      notFound(''),
      notFound('../a.yaml'),
      notFound('a\0.yaml'),
      { value: 'b' },
      { value: 'a' },
      { value: [] },
      { value: [] },
      { value: [] },
      { error: 'Error', message: 'Cannot write e: it is not a regular file' },
      { error: 'TypeMismatchError', message: expect.any(String) },
      {
        error: 'Error',
        message: 'Cannot write ../x.yaml: it is outside the opened folder',
      },
      {
        error: 'TypeError',
        message: 'A path cannot hold a backslash: new/a\\b.yaml',
      },
      {
        error: 'TypeError',
        message: 'A path cannot hold a NUL character: new/a\0b.yaml',
      },
      { error: 'Error', message: 'Cannot remove empty: it is not a file' },
      { value: undefined },
      { value: undefined },
      { value: undefined },
      { value: '주문\r\n' },
      {
        value: [
          { name: 'a.yaml', kind: 'file' },
          { name: 'e', kind: 'directory' },
          { name: 'empty', kind: 'directory' },
          { name: 'n', kind: 'directory' },
        ],
      },
    ]);
  });

  test("a removed opened folder: list('') is [] and its files are missing", async ({
    page,
  }) => {
    await writeOpfsFiles(page, 'gone', { 'a.yaml': toNumbers('a') });
    const outcomes = await page.evaluate(async () => {
      const opfs = await navigator.storage.getDirectory();
      const root = await opfs.getDirectoryHandle('gone');
      const fs = globalThis.__adapterUnderTest.createHandleFileSystem(root);
      await opfs.removeEntry('gone', { recursive: true });
      const listed = await fs.list('');
      const read = await fs.readText('a.yaml').then(
        () => 'read',
        (error: Error) => error.name,
      );
      return { listed, read };
    });
    expect(outcomes).toEqual({ listed: [], read: 'FileNotFoundError' });
  });
});
