import { describe, expect, test } from 'vitest';
import { importDdl } from './import.js';
import type { DdlImportDialect, DdlImportOptions } from './types.js';

/** `importDdl` with arguments of any type, as a caller without types may give them. */
const call = (text: unknown, dialect: unknown, options?: unknown) =>
  (
    importDdl as unknown as (
      text: unknown,
      dialect: unknown,
      options?: unknown,
    ) => unknown
  )(text, dialect, options);

const thrown = (run: () => unknown): unknown => {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
};

/** The `TypeError` of FR-01 with its whole message. */
const expectTypeError = (run: () => unknown, message: string) => {
  const error = thrown(run);
  expect(error).toBeInstanceOf(TypeError);
  expect((error as TypeError).message).toBe(`Cannot import: ${message}`);
};

const LIMIT = 67_108_864;

const zeroCounts = {
  statements: { imported: 0, ignored: 0, unsupported: 0, unparsed: 0 },
  entities: 0,
  attributes: 0,
  primaryKeys: 0,
  alternateKeys: 0,
  inversionKeys: 0,
  relationships: 0,
  subjectAreas: 0,
};

describe('기준 DDL 가져오기: 인자', () => {
  test.each([
    [123, 'text is not a string'],
    [null, 'text is not a string'],
    [undefined, 'text is not a string'],
    [new String('x'), 'text is not a string'],
  ])('row 1: text %s is not a string', (text, message) => {
    expectTypeError(() => call(text, 'mysql'), message);
  });

  test.each([
    ['MySQL'],
    ['toString'],
    [undefined],
    ['pg'],
    [new String('mysql')],
  ])('row 2: dialect %s is unknown', (dialect) => {
    expectTypeError(() => call('', dialect), 'unknown dialect');
  });

  test.each([[null], ['x'], [1], [() => ({})], [[]], [true]])(
    'row 3: options %s is not an object',
    (options) => {
      expectTypeError(
        () => call('', 'postgresql', options),
        'options is not an object',
      );
    },
  );

  test.each([
    [''],
    ['A'],
    ['-a'],
    ['_a'],
    ['a.b'],
    ['a'.repeat(64)],
    [1],
    [null],
  ])('row 4: modelId %s is not an id', (modelId) => {
    expectTypeError(
      () => call('', 'mysql', { modelId }),
      'modelId is not an id',
    );
  });

  test.each([[''], [1], [null], [['x']]])(
    'row 5: modelName %s is not a non-empty string',
    (modelName) => {
      expectTypeError(
        () => call('', 'mysql', { modelName }),
        'modelName is not a non-empty string',
      );
    },
  );

  test.each([['true'], [1], [null], [0]])(
    'row 6: subjectAreas %s is not a boolean',
    (subjectAreas) => {
      expectTypeError(
        () => call('', 'mysql', { subjectAreas }),
        'subjectAreas is not a boolean',
      );
    },
  );

  test('two broken arguments give the upper row', () => {
    expectTypeError(() => call(1, 'x'), 'text is not a string');
    expectTypeError(() => call('', 'x', null), 'unknown dialect');
    expectTypeError(
      () => call('', 'mysql', { modelId: 'A', modelName: '', subjectAreas: 1 }),
      'modelId is not an id',
    );
    expectTypeError(
      () => call('', 'mysql', { modelName: '', subjectAreas: 1 }),
      'modelName is not a non-empty string',
    );
  });

  test('ids at the edges of the pattern are taken', () => {
    for (const modelId of ['a', '0', 'a'.repeat(63), 'a_b-c', '9-']) {
      expect(() => importDdl('', 'mysql', { modelId })).not.toThrow();
    }
  });

  test('a key whose value is undefined is a key not given', () => {
    expect(() =>
      importDdl('', 'postgresql', {
        modelId: undefined,
        modelName: undefined,
        subjectAreas: undefined,
      }),
    ).not.toThrow();
    expect(() => call('', 'postgresql', undefined)).not.toThrow();
  });

  test('an unknown key is ignored', () => {
    expect(() => call('', 'mysql', { dir: 'x', modelID: 'A' })).not.toThrow();
  });

  test('frozen options are taken and not changed', () => {
    const options: DdlImportOptions = Object.freeze({
      modelId: 'shop',
      modelName: 'Shop',
      subjectAreas: false,
    });
    const copy = { ...options };
    expect(() => importDdl('', 'postgresql', options)).not.toThrow();
    expect(options).toEqual(copy);
  });

  test('the three options are read once each, in that order', () => {
    const read: string[] = [];
    const options = {
      get modelId() {
        read.push('modelId');
        return 'm';
      },
      get modelName() {
        read.push('modelName');
        return 'M';
      },
      get subjectAreas() {
        read.push('subjectAreas');
        return true;
      },
      get other() {
        read.push('other');
        return 1;
      },
    };
    importDdl('', 'mysql', options);
    expect(read).toEqual(['modelId', 'modelName', 'subjectAreas']);
  });

  test('the result is new on every call', () => {
    const first = importDdl('x;', 'mysql');
    const copy = structuredClone(first);
    first.issues[0]!.message = 'changed';
    first.issues.pop();
    first.counts.statements.unparsed = 9;
    expect(importDdl('x;', 'mysql')).toEqual(copy);
  });
});

describe('기준 DDL 가져오기: 입력의 한도', () => {
  const dialects: DdlImportDialect[] = ['mysql', 'postgresql'];

  test.each(dialects)('%s: 67108864 code units are read', (dialect) => {
    const result = importDdl(' '.repeat(LIMIT), dialect);
    expect(result.issues.map((issue) => issue.code)).toEqual(['no-tables']);
  });

  test.each(dialects)(
    '%s: 67108865 code units give input-too-large alone',
    (dialect) => {
      const result = importDdl(' '.repeat(LIMIT + 1), dialect);
      expect(result).toEqual({
        issues: [
          {
            code: 'input-too-large',
            severity: 'error',
            message:
              'the input has 67108865 UTF-16 code units; the import reads at most 67108864',
          },
        ],
        counts: zeroCounts,
      });
      expect('model' in result).toBe(false);
    },
  );

  test('the byte order mark counts toward the limit (it is removed after)', () => {
    const result = importDdl(`\uFEFF${' '.repeat(LIMIT)}`, 'mysql');
    expect(result.issues).toEqual([
      {
        code: 'input-too-large',
        severity: 'error',
        message:
          'the input has 67108865 UTF-16 code units; the import reads at most 67108864',
      },
    ]);
  });
});
