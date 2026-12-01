import type { FileSystemAdapter } from '@erdmaker/core';
import { describe, expect, test } from 'vitest';
import { compareCodeUnits as coreCompare } from '../../../core/src/compare.js';
import { joinPath as coreJoinPath } from '../../../core/src/fs/path.js';
import { memoryFs, readAll } from '../../testing/files.js';
import { countingFs, reversedFs } from '../../testing/fs.js';
import { serializeChangeset } from './envelope.js';
import { changesetPath, gitignorePath } from './paths.js';
import {
  listChangesetIds,
  readChangesetText,
  removeChangeset,
  writeChangeset,
} from './store.js';
import type { Changeset } from './types.js';
import { compareCodeUnits, joinPath } from './util.js';

const CHANGESET: Changeset = {
  version: 1,
  model: 'shop',
  createdAt: '2026-12-01T09:30:12Z',
  commands: [{ type: 'entity.delete', id: 'tag' }],
  generated: [],
  generatedKeys: [],
};

/** A changeset folder with names that are and are not changesets. */
const MIXED = {
  'shop/.erdmaker/changesets/b.json': '{}',
  'shop/.erdmaker/changesets/a.json': '{}',
  'shop/.erdmaker/changesets/20261201t093012z-3f9a1c.json': '{}',
  'shop/.erdmaker/changesets/X.json': '{}',
  'shop/.erdmaker/changesets/-x.json': '{}',
  'shop/.erdmaker/changesets/a.txt': '{}',
  'shop/.erdmaker/changesets/.json': '{}',
  'shop/.erdmaker/changesets/c.json.bak': '{}',
  'shop/.erdmaker/changesets/sub/c.json': '{}',
  'shop/.erdmaker/changesets/d.json/e.json': '{}',
  'shop/.erdmaker/f.json': '{}',
};

/** An error as the Node adapter gives on a permission failure. */
const denied = () =>
  Object.assign(new Error("EACCES: permission denied, open 'x'"), {
    code: 'EACCES',
  });

describe('변경안 파일: 자리 (FR-03)', () => {
  test('the changeset file under a model folder and as the opened folder', () => {
    expect(changesetPath('shop', '20261201t093012z-3f9a1c')).toBe(
      'shop/.erdmaker/changesets/20261201t093012z-3f9a1c.json',
    );
    expect(changesetPath('', 'fix-order')).toBe(
      '.erdmaker/changesets/fix-order.json',
    );
  });

  test('no path from what is not a changeset id: a TypeError', () => {
    for (const id of ['../../evil', 'a/b', 'Fix', '', 'a'.repeat(64)]) {
      expect(() => changesetPath('m', id)).toThrow(TypeError);
    }
    expect(() => changesetPath('m', '../../evil')).toThrow(
      'Not a changeset id: "../../evil"',
    );
  });

  test('the .gitignore of the changeset folder', () => {
    expect(gitignorePath('shop')).toBe('shop/.erdmaker/.gitignore');
    expect(gitignorePath('')).toBe('.erdmaker/.gitignore');
  });
});

describe('변경안 파일: 나열 (FR-03)', () => {
  test('only .json files whose names are changeset ids, in code unit order', async () => {
    expect(await listChangesetIds(memoryFs(MIXED), 'shop')).toEqual([
      '20261201t093012z-3f9a1c',
      'a',
      'b',
    ]);
  });

  test('the same order when the adapter lists in reverse', async () => {
    expect(await listChangesetIds(reversedFs(memoryFs(MIXED)), 'shop')).toEqual(
      ['20261201t093012z-3f9a1c', 'a', 'b'],
    );
  });

  test('code unit order, not locale order', async () => {
    const fs = reversedFs(
      memoryFs({
        '.erdmaker/changesets/a_b.json': '{}',
        '.erdmaker/changesets/a0.json': '{}',
        '.erdmaker/changesets/a-b.json': '{}',
      }),
    );
    expect(await listChangesetIds(fs, '')).toEqual(['a-b', 'a0', 'a_b']);
  });

  test('an empty list when there is no changeset folder', async () => {
    expect(await listChangesetIds(memoryFs({ 'model.yaml': 'x' }), '')).toEqual(
      [],
    );
  });
});

describe('변경안 파일: 읽기와 지우기', () => {
  test('reads the text of a changeset', async () => {
    const fs = memoryFs({ 'shop/.erdmaker/changesets/a.json': '{ "x": 1 }' });
    expect(await readChangesetText(fs, 'shop', 'a')).toBe('{ "x": 1 }');
  });

  test('undefined when there is no such file', async () => {
    expect(await readChangesetText(memoryFs(MIXED), 'shop', 'zz')).toBe(
      undefined,
    );
  });

  test('passes any other failure on as it is', async () => {
    const error = denied();
    const fs: FileSystemAdapter = {
      ...memoryFs(),
      readText: () => Promise.reject(error),
    };
    await expect(readChangesetText(fs, 'shop', 'a')).rejects.toBe(error);
  });

  test('removes only that changeset file', async () => {
    const fs = memoryFs({
      '.erdmaker/.gitignore': '*\n',
      '.erdmaker/changesets/a.json': '{}',
      '.erdmaker/changesets/b.json': '{}',
    });
    await removeChangeset(fs, '', 'a');
    expect(await readAll(fs)).toEqual({
      '.erdmaker/.gitignore': '*\n',
      '.erdmaker/changesets/b.json': '{}',
    });
  });
});

describe('변경안 파일: 쓰기와 .gitignore (FR-03, 결정 8)', () => {
  test('writes .gitignore as "*" when it is missing, before the changeset', async () => {
    const fs = countingFs(memoryFs({ 'shop/model.yaml': 'm' }));
    await writeChangeset(fs, 'shop', 'a', CHANGESET);
    expect(fs.calls.filter((call) => call.startsWith('writeText '))).toEqual([
      'writeText shop/.erdmaker/.gitignore',
      'writeText shop/.erdmaker/changesets/a.json',
    ]);
    expect(await readAll(fs)).toEqual({
      'shop/.erdmaker/.gitignore': '*\n',
      'shop/.erdmaker/changesets/a.json': serializeChangeset(CHANGESET),
      'shop/model.yaml': 'm',
    });
  });

  test('leaves a .gitignore that is there as it is, to the byte', async () => {
    const mine = '# mine\r\n!keep.json';
    const fs = countingFs(memoryFs({ '.erdmaker/.gitignore': mine }));
    await writeChangeset(fs, '', 'a', CHANGESET);
    expect(fs.calls.filter((call) => call.startsWith('writeText '))).toEqual([
      'writeText .erdmaker/changesets/a.json',
    ]);
    expect(await readAll(fs)).toEqual({
      '.erdmaker/.gitignore': mine,
      '.erdmaker/changesets/a.json': serializeChangeset(CHANGESET),
    });
  });

  test('an empty .gitignore is there too', async () => {
    const fs = memoryFs({ '.erdmaker/.gitignore': '' });
    await writeChangeset(fs, '', 'a', CHANGESET);
    expect(await fs.readText('.erdmaker/.gitignore')).toBe('');
  });

  test('a failure to read .gitignore other than a missing file writes nothing', async () => {
    const error = denied();
    const inner = memoryFs();
    const fs = countingFs({
      ...inner,
      readText: () => Promise.reject(error),
    });
    await expect(writeChangeset(fs, '', 'a', CHANGESET)).rejects.toBe(error);
    expect(fs.counts.writeText).toBe(0);
  });

  test('writes over the changeset file that is there', async () => {
    const fs = memoryFs({
      '.erdmaker/.gitignore': '*\n',
      '.erdmaker/changesets/a.json': 'old',
    });
    await writeChangeset(fs, '', 'a', CHANGESET);
    expect(await fs.readText('.erdmaker/changesets/a.json')).toBe(
      serializeChangeset(CHANGESET),
    );
  });
});

describe('변경안 파일: 옮겨 적은 코어 함수의 동기화', () => {
  test.each([
    [['a', 'b']],
    [['', '.erdmaker/changesets/x.json']],
    [['shop', '.erdmaker/changesets', 'x.json']],
    [['a/b', '..', 'c']],
    [['..', 'a']],
    [['a', '..', '..', 'b']],
    [['a', '', 'b']],
    [['.', 'a', './b']],
    [['/a', 'b/']],
    [['a//b', '/./c/..']],
    [['']],
    [[]],
  ])('joinPath(%j) as the core has it', (parts) => {
    expect(joinPath(...parts)).toBe(coreJoinPath(...parts));
  });

  test('compareCodeUnits as the core has it, surrogate pairs included', () => {
    const words = [
      'b',
      'a',
      'B',
      '',
      'a-b',
      'a_b',
      'a0',
      '\u{1F600}',
      'ｚ',
      '퟿',
      'aa',
      '가',
    ];
    for (const a of words) {
      for (const b of words) {
        expect(compareCodeUnits(a, b)).toBe(coreCompare(a, b));
      }
    }
    expect(compareCodeUnits('\u{1F600}', 'ｚ')).toBe(-1);
    expect(compareCodeUnits('a', 'a')).toBe(0);
  });
});
