import { describe, expect, test } from 'vitest';
// The core's own normalization, which is not a public name (FR-19 allows
// this one relative import for the comparison).
import { normalizePath as coreNormalizePath } from '../../../core/src/fs/path.ts';
import {
  isImpossibleName,
  locate,
  normalizePath,
  normalizeSegments,
  shownPath,
} from './path';

/** The core's samples (`packages/core/src/fs/path.test.ts`), copied. */
const CORE_SAMPLES: [string, string][] = [
  ['', ''],
  ['.', ''],
  ['a', 'a'],
  ['a/b', 'a/b'],
  ['a/./b', 'a/b'],
  ['a//b/', 'a/b'],
  ['a/../b', 'b'],
  ['a/b/../../c', 'c'],
  ['a/..', ''],
  ['..', '..'],
  ['../a', '../a'],
  ['../../a', '../../a'],
  ['a/../../b', '../b'],
  ['../a/../b', '../b'],
  ['./../a', '../a'],
];

/** Made inputs: empty segments, dots and climbs mixed in short paths. */
const MADE = [
  '/',
  '//',
  '/a',
  'a/',
  './a/../..',
  '../..',
  'a/b/../../..',
  'a/./../b/./c',
  '.../a',
  '..a/b',
  'a/.../..',
  './.',
  '/./../',
  'a/../..//b/../c',
  '..//..//a',
  'entities/order.yaml',
  '가/나/../다.yaml',
];

describe('경로', () => {
  test.each(CORE_SAMPLES)(
    "the core's sample %j normalizes to %j",
    (input, expected) => {
      expect(normalizePath(input)).toBe(expected);
      expect(coreNormalizePath(input)).toBe(expected);
    },
  );

  test.each(MADE)('the made input %j normalizes as the core does', (input) => {
    expect(normalizePath(input)).toBe(coreNormalizePath(input));
  });

  test('segments are the normalized path split at /', () => {
    expect(normalizeSegments('/a//./b/../c/')).toEqual(['a', 'c']);
    expect(normalizeSegments('')).toEqual([]);
    expect(normalizeSegments('a/../../x')).toEqual(['..', 'x']);
  });

  test('a path inside the opened folder gives its names; the folder itself is none', () => {
    expect(locate('a/./b//c.yaml', false)).toEqual({
      at: 'inside',
      names: ['a', 'b', 'c.yaml'],
    });
    expect(locate('', false)).toEqual({ at: 'inside', names: [] });
    expect(locate('.', true)).toEqual({ at: 'inside', names: [] });
    expect(locate('a/..', true)).toEqual({ at: 'inside', names: [] });
  });

  test.each(['..', '../x', 'a/../../x', './../a', '/../a', '../a/../b'])(
    '%j is outside the opened folder',
    (path) => {
      expect(locate(path, false)).toEqual({ at: 'outside' });
      expect(locate(path, true)).toEqual({ at: 'outside' });
    },
  );

  test('4,096 characters is a path, 4,097 is not; the message cuts the path to 200', () => {
    const path = `${'x'.repeat(127)}/`.repeat(32);
    expect(path).toHaveLength(4096);
    expect(locate(path, false).at).toBe('inside');
    const too = `y${path}`;
    const located = locate(too, false);
    expect(located.at).toBe('impossible');
    if (located.at !== 'impossible') return;
    expect(located.error).toBeInstanceOf(TypeError);
    expect(located.error.message).toBe(
      `Cannot write ${too.slice(0, 200)}…: its path is longer than 4096 characters`,
    );
  });

  test('a file may sit below 32 folders, not 33', () => {
    const file = (folders: number) => 'd/'.repeat(folders) + 'f.yaml';
    expect(locate(file(32), false).at).toBe('inside');
    const located = locate(file(33), false);
    expect(located.at).toBe('impossible');
    if (located.at !== 'impossible') return;
    expect(located.error).toBeInstanceOf(TypeError);
    expect(located.error.message).toBe(
      `Cannot write ${file(33)}: its path has more than 32 folders`,
    );
  });

  test('a listed folder may be 32 folders deep, not 33; depth counts after normalizing', () => {
    const folder = (n: number) => Array(n).fill('d').join('/');
    expect(locate(folder(32), true).at).toBe('inside');
    expect(locate(folder(33), true).at).toBe('impossible');
    expect(locate(`${folder(33)}/..`, true).at).toBe('inside');
  });

  test('a NUL anywhere makes the path impossible', () => {
    const located = locate('new/a\0b.yaml', false);
    expect(located.at).toBe('impossible');
    if (located.at !== 'impossible') return;
    expect(located.error).toBeInstanceOf(TypeError);
    expect(located.error.message).toBe(
      'A path cannot hold a NUL character: new/a\0b.yaml',
    );
  });

  test('a backslash makes the path impossible everywhere, not only on Windows', () => {
    const located = locate('a\\b.yaml', false);
    expect(located.at).toBe('impossible');
    if (located.at !== 'impossible') return;
    expect(located.error.message).toBe(
      'A path cannot hold a backslash: a\\b.yaml',
    );
  });

  test('a name of 255 UTF-8 bytes is a name, 256 bytes is not', () => {
    const name255 = '가'.repeat(85);
    expect(new TextEncoder().encode(name255)).toHaveLength(255);
    expect(locate(`a/${name255}`, false).at).toBe('inside');
    const name256 = `${name255}a`;
    const located = locate(`a/${name256}`, false);
    expect(located.at).toBe('impossible');
    if (located.at !== 'impossible') return;
    expect(located.error.message).toBe(
      `Cannot write a/${name256}: the name ${name256} is longer than 255 bytes`,
    );
  });

  test('a path that cannot exist is found before one outside the folder', () => {
    expect(locate('../a\0', false).at).toBe('impossible');
    expect(locate(`../${'x'.repeat(4097)}`, false).at).toBe('impossible');
  });

  test('an impossible name: NUL, backslash, more than 255 bytes', () => {
    expect(isImpossibleName('a\0')).toBe(true);
    expect(isImpossibleName('a\\b')).toBe(true);
    expect(isImpossibleName('x'.repeat(256))).toBe(true);
    expect(isImpossibleName('x'.repeat(255))).toBe(false);
    expect(isImpossibleName('주문.yaml')).toBe(false);
  });

  test('a path in a message is cut to 200 characters and …', () => {
    expect(shownPath('x'.repeat(200))).toBe('x'.repeat(200));
    expect(shownPath('x'.repeat(201))).toBe(`${'x'.repeat(200)}…`);
  });
});
