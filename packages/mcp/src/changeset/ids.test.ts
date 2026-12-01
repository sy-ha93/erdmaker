import { describe, expect, test } from 'vitest';
import { memoryFs } from '../../testing/files.js';
import {
  CHANGESET_ID,
  changesetIdPrefix,
  formatTimestamp,
  isChangesetId,
} from './ids.js';
import { ChangesetIdError, chooseChangesetId } from './store.js';

const NOW = new Date('2026-12-01T09:30:12Z');

/** Gives `values` in turn, and records how many it gave. */
function sequence(...values: string[]) {
  let given = 0;
  const random = () => {
    const value = values[given];
    if (value === undefined) throw new Error('no more random values');
    given += 1;
    return value;
  };
  return { random, given: () => given };
}

describe('변경안 ID (FR-03, 결정 6)', () => {
  test('the time of createdAt and the id prefix of appendix D', () => {
    expect(formatTimestamp(NOW)).toBe('2026-12-01T09:30:12Z');
    expect(changesetIdPrefix(NOW)).toBe('20261201t093012z-');
  });

  test('pads every field with zeros, in UTC', () => {
    const date = new Date('2027-01-02T03:04:05.678Z');
    expect(formatTimestamp(date)).toBe('2027-01-02T03:04:05Z');
    expect(changesetIdPrefix(date)).toBe('20270102t030405z-');
  });

  test('the pattern of the format', () => {
    expect(CHANGESET_ID.source).toBe('^[a-z0-9][a-z0-9_-]{0,62}$');
  });

  test.each([
    '20261201t093012z-3f9a1c',
    'fix-order',
    'a',
    '0_-',
    'a'.repeat(63),
  ])('takes %s', (id) => {
    expect(isChangesetId(id)).toBe(true);
  });

  test.each(['Fix', '-a', '_a', 'a'.repeat(64), '', 'a.json', 'a b', '배송'])(
    'does not take %j',
    (id) => {
      expect(isChangesetId(id)).toBe(false);
    },
  );

  test('the first name when it is free', async () => {
    const fs = memoryFs({});
    const { random, given } = sequence('3f9a1c');
    expect(await chooseChangesetId(fs, '', NOW, random)).toBe(
      '20261201t093012z-3f9a1c',
    );
    expect(given()).toBe(1);
  });

  test('asks for another random value while the name is taken', async () => {
    const fs = memoryFs({
      'shop/.erdmaker/changesets/20261201t093012z-000001.json': '{}',
      'shop/.erdmaker/changesets/20261201t093012z-000002.json': '{}',
    });
    const { random, given } = sequence('000001', '000002', '000003');
    expect(await chooseChangesetId(fs, 'shop', NOW, random)).toBe(
      '20261201t093012z-000003',
    );
    expect(given()).toBe(3);
  });

  test('the fifth taken name throws ChangesetIdError', async () => {
    const taken: Record<string, string> = {};
    for (let i = 1; i <= 5; i += 1) {
      taken[`.erdmaker/changesets/20261201t093012z-00000${i}.json`] = '{}';
    }
    const { random, given } = sequence(
      '000001',
      '000002',
      '000003',
      '000004',
      '000005',
      '000006',
    );
    const chosen = chooseChangesetId(memoryFs(taken), '', NOW, random);
    await expect(chosen).rejects.toBeInstanceOf(ChangesetIdError);
    await expect(chosen).rejects.toHaveProperty(
      'message',
      'Cannot choose a changeset id: 5 names were taken',
    );
    expect(given()).toBe(5);
  });

  test('the fifth try may succeed', async () => {
    const taken: Record<string, string> = {};
    for (let i = 1; i <= 4; i += 1) {
      taken[`.erdmaker/changesets/20261201t093012z-00000${i}.json`] = '{}';
    }
    const { random } = sequence('000001', '000002', '000003', '000004', 'aa');
    expect(await chooseChangesetId(memoryFs(taken), '', NOW, random)).toBe(
      '20261201t093012z-aa',
    );
  });

  test('a folder of that name is taken too: the next random value', async () => {
    const fs = memoryFs({
      '.erdmaker/changesets/20261201t093012z-aaaaaa.json/x': '{}',
    });
    const { random, given } = sequence('aaaaaa', 'bbbbbb');
    expect(await chooseChangesetId(fs, '', NOW, random)).toBe(
      '20261201t093012z-bbbbbb',
    );
    expect(given()).toBe(2);
  });

  test('a random value that makes no changeset id: a TypeError, nothing asked again', async () => {
    const { random, given } = sequence('ZZ/../../x', '3f9a1c');
    await expect(
      chooseChangesetId(memoryFs({}), 'shop', NOW, random),
    ).rejects.toThrow(
      new TypeError('Not a changeset id: "20261201t093012z-ZZ/../../x"'),
    );
    expect(given()).toBe(1);
  });

  test('a date past the year 9999 makes no changeset id: a TypeError', async () => {
    const { random } = sequence('3f9a1c');
    await expect(
      chooseChangesetId(
        memoryFs({}),
        '',
        new Date(Date.UTC(10000, 0, 1)),
        random,
      ),
    ).rejects.toBeInstanceOf(TypeError);
  });
});
