import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { precacheVersion, writeServiceWorker } from '../build/sw.ts';

const TEMPLATE = readFileSync(
  resolve(import.meta.dirname, '../public/sw.js'),
  'utf8',
);
const bytes = (text: string) => new TextEncoder().encode(text);

let temporary: string | undefined;
afterEach(() => {
  if (temporary !== undefined)
    rmSync(temporary, { recursive: true, force: true });
  temporary = undefined;
});

/** A built `dist` in a temporary folder: path → text. */
function fakeDist(files: Record<string, string>): string {
  temporary = mkdtempSync(join(tmpdir(), 'erd-sw-'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(temporary, path, '..'), { recursive: true });
    writeFileSync(join(temporary, path), text);
  }
  return temporary;
}

const DIST = {
  'index.html': '<!doctype html><link rel="manifest">',
  'assets/index-abc.js': 'console.log(1)',
  'assets/index-abc.css': 'body{}',
  'example-shop.json': '{"model.yaml":"id: shop\\n"}',
  'manifest.webmanifest': '{}',
  'icon-192.png': 'png',
  'sw.js': TEMPLATE,
};

/** The worker's two constants, read back from the written file. */
function constants(worker: string): { version: string; files: unknown } {
  const version = /const VERSION = '([^']*)';/.exec(worker)?.[1];
  const files = /const FILES = (.*);/.exec(worker)?.[1];
  if (version === undefined || files === undefined) {
    throw new Error('no VERSION or FILES in the worker');
  }
  return { version, files: JSON.parse(files) };
}

describe('`AC-30` 버전', () => {
  const base = [
    { path: './', bytes: bytes('<html>') },
    { path: './example-shop.json', bytes: bytes('{"a":"태그"}') },
  ];

  test('is the first 16 hex digits of SHA-256 over path NUL byte count NUL bytes, in path order', () => {
    const expected = createHash('sha256')
      .update('./\u00006\u0000<html>')
      .update('./example-shop.json\u0000')
      .update(String(bytes('{"a":"태그"}').length))
      .update('\u0000{"a":"태그"}')
      .digest('hex')
      .slice(0, 16);
    expect(precacheVersion(base)).toBe(expected);
    expect(precacheVersion(base)).toMatch(/^[0-9a-f]{16}$/);
  });

  test('differs when one byte of one file differs', () => {
    const changed = [
      base[0],
      { path: './example-shop.json', bytes: bytes('{"a":"태그2"}') },
    ];
    const flipped = [
      base[0],
      {
        path: './example-shop.json',
        bytes: bytes('{"a":"태그"}'.replace('a', 'b')),
      },
    ];
    expect(precacheVersion(changed)).not.toBe(precacheVersion(base));
    expect(precacheVersion(flipped)).not.toBe(precacheVersion(base));
  });

  test('differs when only a path differs', () => {
    const moved = [base[0], { ...base[1], path: './example-shop2.json' }];
    expect(precacheVersion(moved)).not.toBe(precacheVersion(base));
  });

  test('does not depend on the order the files come in', () => {
    expect(precacheVersion([base[1], base[0]])).toBe(precacheVersion(base));
  });

  test('orders the paths by code unit, not by locale (./B before ./a)', () => {
    // A locale puts `a` before `B`; the version must not differ between
    // build machines with different locales.
    const files = [
      { path: './a', bytes: bytes('lower') },
      { path: './B', bytes: bytes('upper') },
    ];
    const expected = createHash('sha256')
      .update('./B\u00005\u0000upper')
      .update('./a\u00005\u0000lower')
      .digest('hex')
      .slice(0, 16);
    expect(precacheVersion(files)).toBe(expected);
    expect(precacheVersion([files[1], files[0]])).toBe(expected);
    const dist = fakeDist({ a: 'lower', B: 'upper', 'sw.js': TEMPLATE });
    expect(writeServiceWorker(dist, TEMPLATE).files).toEqual(['./B', './a']);
  });

  test('keeps the bytes of neighbouring files apart (count and NUL in the hash)', () => {
    const a = [
      { path: './a', bytes: bytes('xy') },
      { path: './b', bytes: bytes('') },
    ];
    const b = [
      { path: './a', bytes: bytes('x') },
      { path: './b', bytes: bytes('y') },
    ];
    expect(precacheVersion(a)).not.toBe(precacheVersion(b));
  });

  test('writeServiceWorker fills both placeholders: every built file but sw.js, index.html as ./', () => {
    const dist = fakeDist(DIST);
    const result = writeServiceWorker(dist, TEMPLATE);
    const worker = readFileSync(join(dist, 'sw.js'), 'utf8');
    expect(worker).not.toMatch(/__ERDMAKER_(VERSION|FILES)__/);
    const { version, files } = constants(worker);
    expect(files).toEqual([
      './',
      './assets/index-abc.css',
      './assets/index-abc.js',
      './example-shop.json',
      './icon-192.png',
      './manifest.webmanifest',
    ]);
    expect(result.files).toEqual(files);
    expect(version).toBe(result.version);
    expect(version).toBe(
      precacheVersion(
        Object.entries(DIST)
          .filter(([path]) => path !== 'sw.js')
          .map(([path, text]) => ({
            path: path === 'index.html' ? './' : `./${path}`,
            bytes: bytes(text),
          })),
      ),
    );
  });

  test('two builds that differ only in example-shop.json give different sw.js files', () => {
    const first = fakeDist(DIST);
    writeServiceWorker(first, TEMPLATE);
    const before = readFileSync(join(first, 'sw.js'), 'utf8');
    rmSync(first, { recursive: true });
    const second = fakeDist({
      ...DIST,
      'example-shop.json': DIST['example-shop.json'].replace('shop', 'shoq'),
    });
    writeServiceWorker(second, TEMPLATE);
    const after = readFileSync(join(second, 'sw.js'), 'utf8');
    expect(after).not.toBe(before);
    expect(constants(after).version).not.toBe(constants(before).version);
  });

  test('the same build gives the same sw.js, byte for byte, written again over itself', () => {
    const dist = fakeDist(DIST);
    writeServiceWorker(dist, TEMPLATE);
    const once = readFileSync(join(dist, 'sw.js'));
    writeServiceWorker(dist, TEMPLATE);
    expect(readFileSync(join(dist, 'sw.js'))).toEqual(once);
  });

  test('a template without a placeholder is refused', () => {
    const dist = fakeDist(DIST);
    expect(() =>
      writeServiceWorker(dist, TEMPLATE.replace("'__ERDMAKER_FILES__'", '[]')),
    ).toThrow(/__ERDMAKER_FILES__/);
  });
});
