import { describe, expect, test } from 'vitest';
import {
  readAbbreviation,
  readDataType,
  readEntryId,
  readPhysicalName,
  readPhysicalType,
  readScope,
  readTermWords,
  readText,
} from './read.js';
import { normalizeName, pointsOf } from './text.js';

describe('사전 읽기', () => {
  test('a word or a term reads when it is an object with a string id and name; a domain needs the id only', () => {
    expect(readEntryId('word', { id: 'w', name: '가' })).toBe('w');
    expect(readEntryId('term', { id: 't', name: '' })).toBe('t');
    expect(readEntryId('domain', { id: 'd' })).toBe('d');
    for (const kind of ['word', 'term'] as const) {
      expect(readEntryId(kind, { id: 'w' })).toBeUndefined();
      expect(readEntryId(kind, { id: 'w', name: 3 })).toBeUndefined();
      expect(readEntryId(kind, { id: 5, name: '가' })).toBeUndefined();
    }
    for (const kind of ['word', 'term', 'domain'] as const) {
      expect(readEntryId(kind, 3)).toBeUndefined();
      expect(readEntryId(kind, null)).toBeUndefined();
      expect(readEntryId(kind, ['w'])).toBeUndefined();
      expect(readEntryId(kind, { id: null, name: 'x' })).toBeUndefined();
    }
    // A getter is never called: the entry has no id.
    const getter = {
      get id(): string {
        throw new Error('called');
      },
      name: '가',
    };
    expect(readEntryId('word', getter)).toBeUndefined();
  });

  test('an abbreviation is a string of 1 to 100 code units', () => {
    expect(readAbbreviation({ abbreviation: 'A' })).toBe('A');
    expect(readAbbreviation({ abbreviation: 'A'.repeat(100) })).toBe(
      'A'.repeat(100),
    );
    expect(readAbbreviation({ abbreviation: 'A'.repeat(101) })).toBeUndefined();
    // Code units, not code points: 50 astral characters are 100 units.
    expect(readAbbreviation({ abbreviation: '𝐀'.repeat(50) })).toBe(
      '𝐀'.repeat(50),
    );
    expect(readAbbreviation({ abbreviation: '𝐀'.repeat(51) })).toBeUndefined();
    expect(readAbbreviation({ abbreviation: '' })).toBeUndefined();
    expect(readAbbreviation({ abbreviation: 7 })).toBeUndefined();
    expect(readAbbreviation({})).toBeUndefined();
  });

  test("a term's words are an array of one or more strings", () => {
    expect(readTermWords({ words: ['a', 'a'] })).toEqual(['a', 'a']);
    expect(readTermWords({ words: [] })).toBeUndefined();
    expect(readTermWords({ words: 'cust' })).toBeUndefined();
    expect(readTermWords({ words: ['cust', 7] })).toBeUndefined();
    // eslint-disable-next-line no-sparse-arrays
    expect(readTermWords({ words: ['a', , 'b'] })).toBeUndefined();
    expect(readTermWords({})).toBeUndefined();
  });

  test('a physical name is a string that is not empty; the other texts are any string', () => {
    expect(readPhysicalName({ physicalName: 'CUST_NO' })).toBe('CUST_NO');
    expect(readPhysicalName({ physicalName: '' })).toBeUndefined();
    expect(readPhysicalName({ physicalName: 3 })).toBeUndefined();
    expect(readText({ domain: '' }, 'domain')).toBe('');
    expect(readText({ domain: 5 }, 'domain')).toBeUndefined();
    expect(readText({ term: ['t'] }, 'term')).toBeUndefined();
  });

  test('a type keeps its base and the counts that are in range; every other key is dropped', () => {
    expect(readDataType({ base: 'integer' })).toEqual({ base: 'integer' });
    expect(
      readDataType({ base: 'decimal', precision: 15, scale: 0, extra: 1 }),
    ).toEqual({ base: 'decimal', precision: 15, scale: 0 });
    expect(readDataType({ base: 'string', length: 0, extra: 1 })).toEqual({
      base: 'string',
    });
    expect(
      readDataType({ base: 'string', length: 1.5, precision: -1, scale: -1 }),
    ).toEqual({ base: 'string' });
    expect(
      readDataType({ base: 'string', length: 2 ** 53, scale: '2' }),
    ).toEqual({ base: 'string' });
    expect(readDataType({ base: 'text' })).toBeUndefined();
    expect(readDataType({ base: 'toString' })).toBeUndefined();
    expect(readDataType(7)).toBeUndefined();
    expect(readDataType(['integer'])).toBeUndefined();
    expect(readDataType(null)).toBeUndefined();
    const source = { base: 'json' };
    expect(readDataType(source)).not.toBe(source);
  });

  test('a DBMS text is an own data property holding a string that is not empty', () => {
    expect(readPhysicalType({ postgresql: 'bigint' }, 'postgresql')).toBe(
      'bigint',
    );
    expect(
      readPhysicalType({ postgresql: null }, 'postgresql'),
    ).toBeUndefined();
    expect(readPhysicalType({ postgresql: '' }, 'postgresql')).toBeUndefined();
    expect(readPhysicalType({}, 'constructor')).toBeUndefined();
    expect(readPhysicalType({}, '__proto__')).toBeUndefined();
    expect(readPhysicalType(JSON.parse('{"__proto__":"x"}'), '__proto__')).toBe(
      'x',
    );
    expect(
      readPhysicalType(Object.create({ mysql: 'int' }), 'mysql'),
    ).toBeUndefined();
    expect(readPhysicalType('bigint', 'length')).toBeUndefined();
    expect(readPhysicalType(['bigint'], '0')).toBeUndefined();
  });

  test('a scope is one of the three', () => {
    expect(readScope('both')).toBe('both');
    expect(readScope('logical')).toBe('logical');
    expect(readScope('physical')).toBe('physical');
    expect(readScope('Logical')).toBeUndefined();
    expect(readScope(3)).toBeUndefined();
    expect(readScope(undefined)).toBeUndefined();
  });

  test('a name is NFC with every white space code point dropped, by code points, case kept', () => {
    const one = normalizeName(' 부\t서\n장\u3000');
    expect(one).toMatchObject({ text: '부서장', length: 3 });
    // Decomposed Hangul becomes the composed syllables.
    expect(normalizeName('부서장'.normalize('NFD'))).toMatchObject({
      text: '부서장',
      length: 3,
    });
    expect(normalizeName('Ab')).toMatchObject({ text: 'Ab' });
    const astral = normalizeName('𝐀b');
    expect(astral).toMatchObject({ text: '𝐀b', length: 2 });
    if (typeof astral !== 'string') {
      expect(pointsOf(astral, 0, 1)).toBe('𝐀');
      expect(pointsOf(astral, 1, 2)).toBe('b');
    }
    // Every ECMAScript white space: no-break space, BOM, line and paragraph separators, hair space, ideographic space.
    expect(
      normalizeName('가\u00a0\ufeff\u2028\u2029\u200a\u3000\v\f나'),
    ).toMatchObject({ text: '가나' });
    // A zero-width space is not white space in ECMAScript.
    expect(normalizeName('가\u200b나')).toMatchObject({ length: 3 });
  });

  test('a name is blank, or too long past 400 raw code units or 100 code points', () => {
    expect(normalizeName('')).toBe('blank');
    expect(normalizeName(' \t\n')).toBe('blank');
    expect(normalizeName(3)).toBe('blank');
    expect(normalizeName(null)).toBe('blank');
    expect(normalizeName('가'.repeat(100))).toMatchObject({ length: 100 });
    expect(normalizeName('가'.repeat(101))).toBe('too-long');
    // 100 astral code points are 200 code units and still a name.
    expect(normalizeName('𝐀'.repeat(100))).toMatchObject({ length: 100 });
    expect(normalizeName('𝐀'.repeat(101))).toBe('too-long');
    expect(normalizeName(`${' '.repeat(399)}가`)).toMatchObject({ text: '가' });
    expect(normalizeName(`${' '.repeat(400)}가`)).toBe('too-long');
    // The raw limit is before normalizing: NFD of 134 syllables is 402 units.
    const decomposed = '각'.repeat(134).normalize('NFD');
    expect(decomposed.length).toBe(402);
    expect(normalizeName(decomposed)).toBe('too-long');
  });
});
