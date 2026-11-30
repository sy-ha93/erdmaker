import { describe, expect, test } from 'vitest';
import { idProblem, type IdSpace } from '../command/ids.js';
import { fileSpace, InitialPaths } from '../command/paths.js';
import { IdNamespace, WINDOWS_RESERVED } from './ids.js';

const ID = /^[a-z0-9][a-z0-9_-]{0,62}$/;

/** The 24 names of plan decision 4 (`command/ids.ts` lines 108-109). */
const RESERVED = ['con', 'prn', 'aux', 'nul'];
for (let n = 0; n <= 9; n += 1) RESERVED.push(`com${n}`, `lpt${n}`);
const NOT_RESERVED = ['con1', 'lpt', 'com10', 'lpt10'];

/** An entity namespace of the editor with no item, as `command/ids.ts` asks it. */
const editorSpace = (): IdSpace => ({
  kind: 'entity',
  hasId: () => false,
  physicalsOf: () => [],
  files: fileSpace({
    dir: '',
    folder: 'entities',
    used: new Set<string>(),
    initial: new InitialPaths([]),
    dictionaryFolders: ['dictionary'],
  }),
});

describe('테이블과 이름: ID 주기', () => {
  test('the reserved names are the 24 names of the editor', () => {
    expect([...WINDOWS_RESERVED].sort()).toEqual([...RESERVED].sort());
    expect(RESERVED).toHaveLength(24);
  });

  test.each(RESERVED)('%s is refused by idProblem as a Windows name', (id) => {
    expect(idProblem(editorSpace(), id)).toBe(
      `entity id "${id}" cannot be used: it is a reserved file name on Windows`,
    );
  });

  test.each(NOT_RESERVED)('%s is not a reserved name', (id) => {
    expect(idProblem(editorSpace(), id)).toBeUndefined();
    expect(WINDOWS_RESERVED.has(id)).toBe(false);
    expect(new IdNamespace(true).give(id)).toBe(id);
  });

  test.each(RESERVED)(
    '%s becomes <name>_2 in a namespace of files (entities, relationships, subject areas)',
    (id) => {
      const space = new IdNamespace(true);
      expect(space.give(id)).toBe(`${id}_2`);
      expect(space.give(id)).toBe(`${id}_3`);
    },
  );

  test.each(RESERVED)(
    '%s is kept in a namespace that is not files (attributes, keys)',
    (id) => {
      const space = new IdNamespace(false);
      expect(space.give(id)).toBe(id);
      expect(space.give(id)).toBe(`${id}_2`);
    },
  );

  test('the base, then _2, _3 in order', () => {
    const space = new IdNamespace(true);
    expect(['a', 'a', 'b', 'a', 'a_2'].map((b) => space.give(b))).toEqual([
      'a',
      'a_2',
      'b',
      'a_3',
      'a_2_2',
    ]);
  });

  test('two slugs of 63 characters: the second is its first 61 and _2', () => {
    const base = 'x'.repeat(63);
    const space = new IdNamespace(false);
    expect(space.give(base)).toBe(base);
    expect(space.give(base)).toBe(`${'x'.repeat(61)}_2`);
    expect(space.give(base)).toBe(`${'x'.repeat(61)}_3`);
  });

  test('the cut end of the base loses its _', () => {
    const base = `${'a'.repeat(60)}_bc`;
    const space = new IdNamespace(false);
    expect(space.give(base)).toBe(base);
    expect(space.give(base)).toBe(`${'a'.repeat(60)}_2`);
  });

  test('ten suffixes of 63 characters fit and match the id pattern', () => {
    const space = new IdNamespace(true);
    const base = `${'b'.repeat(62)}c`;
    const ids = Array.from({ length: 12 }, () => space.give(base));
    expect(ids[10]).toBe(`${'b'.repeat(60)}_11`);
    expect(new Set(ids).size).toBe(12);
    for (const id of ids) expect(id).toMatch(ID);
  });

  test('an id taken beforehand is skipped', () => {
    const space = new IdNamespace(false);
    space.take('pk');
    expect(space.give('pk')).toBe('pk_2');
    expect(space.has('pk')).toBe(true);
  });
});

describe('테이블과 이름: 단계 5 리뷰', () => {
  test('the second group with a blocked id does not scan again for each id (K1)', () => {
    const ids = new IdNamespace(false);
    const blocked = new Set(['ak_2']);
    const N = 10_000;
    const given: string[] = [];
    for (let k = 0; k < N; k += 1) given.push(ids.give('ak', blocked));
    expect(given.slice(0, 4)).toEqual(['ak', 'ak_3', 'ak_4', 'ak_5']);
    expect(new Set(given).size).toBe(N);
    expect(ids.candidatesTried).toBeLessThanOrEqual(4 * N);
    // The blocked id is still free for a call that does not block it.
    expect(ids.give('ak')).toBe('ak_2');
    expect(ids.give('ak')).toBe(`ak_${N + 2}`);
  });
});

describe('테이블과 이름: 단계 7 리뷰', () => {
  test('bases cut to the same stem share one tail space, scanned once (A1)', () => {
    const ids = new IdNamespace(true);
    const letters = 'abcdefghijklmnopqrstuvwxyz';
    const N = 600;
    const given: string[] = [];
    for (let k = 0; k < N; k += 1) {
      const base = `${'s'.repeat(61)}${letters[Math.floor(k / 26)]}${letters[k % 26]}`;
      for (let t = 0; t < 3; t += 1) given.push(ids.give(base));
    }
    // The first base, then the shared tails: 's' x 61 for one digit, 's' x 60 for two and three.
    expect(given.slice(0, 3)).toEqual([
      `${'s'.repeat(61)}aa`,
      `${'s'.repeat(61)}_2`,
      `${'s'.repeat(61)}_3`,
    ]);
    expect(given[3 * 5 - 1]).toBe(`${'s'.repeat(60)}_11`);
    expect(new Set(given).size).toBe(3 * N);
    for (const id of given) expect(id).toMatch(ID);
    expect(ids.candidatesTried).toBeLessThanOrEqual(5 * 3 * N);
  });

  test('one base given many times does not scan from 2 each time (M23)', () => {
    const ids = new IdNamespace(false);
    const N = 5000;
    for (let k = 0; k < N; k += 1) ids.give('p_c');
    expect(ids.candidatesTried).toBeLessThanOrEqual(4 * N);
    expect(ids.give('p_c')).toBe(`p_c_${N + 1}`);
  });
});

describe('테이블과 이름: 단계 8 리뷰', () => {
  test('a base whose one-digit tails are all blocked moves on without scanning them again (F13)', () => {
    const ids = new IdNamespace(false);
    const blocked = new Set(Array.from({ length: 8 }, (_, k) => `ak_${k + 2}`));
    const N = 10_000;
    const given: string[] = [];
    for (let k = 0; k < N; k += 1) given.push(ids.give('ak', blocked));
    expect(given.slice(0, 3)).toEqual(['ak', 'ak_10', 'ak_11']);
    expect(new Set(given).size).toBe(N);
    expect(ids.candidatesTried).toBeLessThanOrEqual(5 * N);
  });
});
