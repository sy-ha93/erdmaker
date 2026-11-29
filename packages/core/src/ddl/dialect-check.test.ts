import { describe, expect, test } from 'vitest';
import type { Model } from '../model/types.js';
import {
  ddlModel,
  migratedFrom,
  primaryKey,
  relationship,
  table,
  typed,
} from '../testing/ddl/models.js';
import { ddlDialects } from './dialects/index.js';
import { exportDdl } from './export.js';
import type { DdlDialect, DdlExport, DdlTable } from './types.js';

const ZERO = {
  tables: 0,
  columns: 0,
  primaryKeys: 0,
  uniqueKeys: 0,
  indexes: 0,
  foreignKeys: 0,
};

/** One table with one column of a logical type: `mapType` and `createTable` are called. */
const oneTable = (): Model =>
  ddlModel({ entities: [table('t', [typed('c', { base: 'integer' })])] });

/** A parent and a child whose migrated column has a raw type: `foreignKeyType` is called. */
const migrated = (): Model =>
  ddlModel({
    entities: [
      table(
        'p',
        [
          typed(
            'id',
            { base: 'integer' },
            {
              nullable: false,
              physical: { name: 'id', types: { postgresql: 'bigserial' } },
            },
          ),
        ],
        { keys: primaryKey('id') },
      ),
      table('c', [
        typed(
          'pid',
          { base: 'integer' },
          {
            physical: { name: 'pid', types: { postgresql: 'bigserial' } },
            rolenamed: true,
            migratedFrom: migratedFrom('r', 'id'),
          },
        ),
      ]),
    ],
    relationships: [relationship('r', 'p', 'c')],
  });

const internal = (message: string, file = 'model.yaml'): DdlExport => ({
  text: '',
  issues: [{ code: 'internal', severity: 'error', file, path: '', message }],
  counts: ZERO,
});

const malformed = (member: string) =>
  internal(`DDL export failed: the dialect is malformed (${member})`);

/** The built-in PostgreSQL dialect with some members replaced. */
const changed = (members: Record<string, unknown>): DdlDialect =>
  ({ ...ddlDialects.postgresql, ...members }) as unknown as DdlDialect;

const FUNCTIONS = [
  'nameKey',
  'identifierProblem',
  'mapType',
  'foreignKeyType',
  'comparableType',
  'referentialAction',
  'createTable',
  'addForeignKey',
] as const;

describe('방언이 맡는 것: 방언의 잘못', () => {
  test.each([
    ['an id outside the dbms pattern', { id: 'My-SQL' }, 'id'],
    ['an id that is not a string', { id: 42 }, 'id'],
    ['an empty id', { id: '' }, 'id'],
    [
      'an identifier limit of 0',
      { identifierLimit: { max: 0, unit: 'bytes' } },
      'identifierLimit',
    ],
    [
      'an identifier limit without a max',
      { identifierLimit: { unit: 'bytes' } },
      'identifierLimit',
    ],
    [
      'an identifier limit that is not an integer',
      { identifierLimit: { max: 1.5, unit: 'bytes' } },
      'identifierLimit',
    ],
    [
      'an identifier limit over the safe integers',
      { identifierLimit: { max: 2 ** 53, unit: 'bytes' } },
      'identifierLimit',
    ],
    [
      'an identifier limit of another unit',
      { identifierLimit: { max: 63, unit: 'words' } },
      'identifierLimit',
    ],
    [
      'an identifier limit that is not an object',
      { identifierLimit: 63 },
      'identifierLimit',
    ],
    [
      'a comment limit of 0',
      { commentLimit: { table: 0, column: 10 } },
      'commentLimit',
    ],
    [
      'a comment limit without a column',
      { commentLimit: { table: 10 } },
      'commentLimit',
    ],
    ['a comment limit of null', { commentLimit: null }, 'commentLimit'],
    ['name groups that are not an array', { nameGroups: {} }, 'nameGroups'],
    [
      'a name group within a database',
      { nameGroups: [{ within: 'database', kinds: ['table'] }] },
      'nameGroups',
    ],
    [
      'a name group of an unknown kind',
      { nameGroups: [{ within: 'table', kinds: ['column'] }] },
      'nameGroups',
    ],
    [
      'a name group whose kinds are not an array',
      { nameGroups: [{ within: 'table', kinds: 'index' }] },
      'nameGroups',
    ],
    [
      'a name group that is not an object',
      { nameGroups: [null] },
      'nameGroups',
    ],
  ])('%s is malformed', (_, members, member) => {
    expect(exportDdl(oneTable(), changed(members))).toEqual(malformed(member));
  });

  test.each(FUNCTIONS)('%s that is not a function is malformed', (name) => {
    expect(exportDdl(oneTable(), changed({ [name]: 'x' }))).toEqual(
      malformed(name),
    );
  });

  test('the member named is the first wrong one in the order of the interface', () => {
    expect(
      exportDdl(oneTable(), changed({ mapType: 1, nameGroups: 1 })),
    ).toEqual(malformed('nameGroups'));
    expect(
      exportDdl(oneTable(), changed({ addForeignKey: 1, id: 'X' })),
    ).toEqual(malformed('id'));
    expect(
      exportDdl(oneTable(), changed({ createTable: 1, foreignKeyType: 1 })),
    ).toEqual(malformed('foreignKeyType'));
  });

  test('a dialect that is not an object, or whose member throws when read, is malformed', () => {
    expect(exportDdl(oneTable(), null as unknown as DdlDialect)).toEqual(
      malformed('id'),
    );
    const throwing = Object.defineProperty(
      { ...ddlDialects.mysql },
      'commentLimit',
      {
        get() {
          throw new Error('no');
        },
      },
    );
    expect(exportDdl(oneTable(), throwing)).toEqual(malformed('commentLimit'));
  });

  test('a dialect without a comment limit is not malformed, and the built-in dialects pass', () => {
    const without: Record<string, unknown> = { ...ddlDialects.mysql };
    delete without.commentLimit;
    expect(
      exportDdl(oneTable(), without as unknown as DdlDialect).issues,
    ).toEqual([]);
    expect(exportDdl(oneTable(), ddlDialects.mysql).issues).toEqual([]);
    expect(exportDdl(oneTable(), ddlDialects.postgresql).issues).toEqual([]);
  });

  test.each([
    ['the text x', 'x'],
    ['undefined', undefined],
    ['an object', { message: 'no' }],
    ['an error', new Error('the reason')],
  ])(
    'createTable that throws %s: one internal issue without what it threw',
    (_, thrown) => {
      const dialect = changed({
        createTable: () => {
          throw thrown;
        },
      });
      expect(exportDdl(oneTable(), dialect)).toEqual(
        internal('DDL export failed: createTable threw'),
      );
    },
  );

  test.each([
    ['42', 42],
    ['an empty array', []],
    ['an empty statement', ['']],
    ['a statement that is not text', ['CREATE TABLE x', 3]],
    ['text, not an array', 'CREATE TABLE x'],
  ])('createTable that returns %s: unexpected value', (_, value) => {
    expect(
      exportDdl(oneTable(), changed({ createTable: () => value })),
    ).toEqual(
      internal('DDL export failed: createTable returned an unexpected value'),
    );
  });

  test.each([
    ['an empty text', { text: '' }],
    ['a note that is not text', { text: 'x', note: 1 }],
    ['keyable true', { text: 'x', keyable: true }],
    ['an unsupported reason that is not text', { unsupported: 1 }],
    ['an object with neither', {}],
    ['null', null],
    ['text, not an object', 'integer'],
  ])('mapType that returns %s: unexpected value', (_, value) => {
    expect(exportDdl(oneTable(), changed({ mapType: () => value }))).toEqual(
      internal('DDL export failed: mapType returned an unexpected value'),
    );
  });

  test('mapType that throws, and mapType results of every allowed shape', () => {
    expect(
      exportDdl(
        oneTable(),
        changed({
          mapType: () => {
            throw undefined;
          },
        }),
      ),
    ).toEqual(internal('DDL export failed: mapType threw'));
    for (const value of [
      { text: 'x' },
      { text: 'x', keyable: false },
      { text: 'x', note: 'n' },
    ]) {
      expect(
        exportDdl(oneTable(), changed({ mapType: () => value })).text,
      ).not.toBe('');
    }
    expect(
      exportDdl(oneTable(), changed({ mapType: () => ({ unsupported: 'r' }) }))
        .issues[0]!.code,
    ).toBe('unsupported-type');
  });

  test.each([
    ['an empty text', { text: '' }],
    ['identity false', { text: 'x', identity: false }],
    ['text, not an object', 'bigint'],
  ])('foreignKeyType that returns %s: unexpected value', (_, value) => {
    expect(
      exportDdl(migrated(), changed({ foreignKeyType: () => value })),
    ).toEqual(
      internal(
        'DDL export failed: foreignKeyType returned an unexpected value',
      ),
    );
  });

  test('foreignKeyType that throws', () => {
    const dialect = changed({
      foreignKeyType: () => {
        throw new Error('x');
      },
    });
    expect(exportDdl(migrated(), dialect)).toEqual(
      internal('DDL export failed: foreignKeyType threw'),
    );
  });

  test.each([
    ['comparableType', () => 1],
    ['comparableType', () => undefined],
    ['addForeignKey', () => []],
    ['addForeignKey', () => ['']],
    ['addForeignKey', () => 'ALTER TABLE x'],
  ])('%s that returns a wrong shape: unexpected value', (name, fn) => {
    expect(exportDdl(migrated(), changed({ [name]: fn }))).toEqual(
      internal(`DDL export failed: ${name} returned an unexpected value`),
    );
  });

  test.each(['comparableType', 'addForeignKey'])('%s that throws', (name) => {
    const dialect = changed({
      [name]: () => {
        throw 'x';
      },
    });
    expect(exportDdl(migrated(), dialect)).toEqual(
      internal(`DDL export failed: ${name} threw`),
    );
  });

  /** `migrated` with an action on delete: `referentialAction` is called. */
  const withAction = (): Model =>
    ddlModel({
      entities: [
        table('p', [typed('id', { base: 'integer' }, { nullable: false })], {
          keys: primaryKey('id'),
        }),
        table('c', [
          typed(
            'pid',
            { base: 'integer' },
            {
              rolenamed: true,
              migratedFrom: migratedFrom('r', 'id'),
            },
          ),
        ]),
      ],
      relationships: [
        relationship('r', 'p', 'c', {
          referentialIntegrity: { parentDelete: 'cascade' },
        }),
      ],
    });

  test.each([
    ['an empty text', { text: '' }],
    ['a note that is not text', { text: 'X', note: 1 }],
    ['text, not an object', 'CASCADE'],
    ['null', null],
  ])('referentialAction that returns %s: unexpected value', (_, value) => {
    expect(
      exportDdl(withAction(), changed({ referentialAction: () => value })),
    ).toEqual(
      internal(
        'DDL export failed: referentialAction returned an unexpected value',
      ),
    );
  });

  test('referentialAction that throws, and the shapes it may return', () => {
    expect(
      exportDdl(
        withAction(),
        changed({
          referentialAction: () => {
            throw new Error('x');
          },
        }),
      ),
    ).toEqual(internal('DDL export failed: referentialAction threw'));
    expect(
      exportDdl(
        withAction(),
        changed({ referentialAction: () => ({ text: 'X' }) }),
      ).text,
    ).toContain('\n  ON DELETE X;\n');
    expect(
      exportDdl(
        withAction(),
        changed({ referentialAction: () => ({ text: 'X', note: 'n' }) }),
      ).issues.map((issue) => [issue.code, issue.message]),
    ).toEqual([['referential-action-limited', 'relationship "r": n']]);
    expect(
      exportDdl(
        withAction(),
        changed({ referentialAction: () => undefined }),
      ).issues.map((issue) => issue.code),
    ).toEqual(['unsupported-action']);
  });

  test('addForeignKey: what it returns is written, each statement with ; and LF', () => {
    const dialect = changed({ addForeignKey: () => ['A', 'B'] });
    expect(exportDdl(migrated(), dialect).text.endsWith('\n\nA;\nB;\n')).toBe(
      true,
    );
  });

  test.each([
    ['a primary key', (table: DdlTable) => table.primaryKey !== undefined],
    ['an index', (table: DdlTable) => table.indexes.length > 0],
    ['a unique key', (table: DdlTable) => table.uniqueKeys.length > 0],
    [
      'a default',
      (table: DdlTable) =>
        table.columns.some((column) => column.default !== undefined),
    ],
    [
      'a NOT NULL column',
      (table: DdlTable) => table.columns.some((column) => column.notNull),
    ],
  ])(
    'createTable that throws on a table with %s: one internal issue',
    (_, when) => {
      const model = ddlModel({
        entities: [
          table(
            't',
            [
              typed('a', { base: 'integer' }, { nullable: false }),
              typed('b', { base: 'integer' }, { default: 1 }),
            ],
            {
              keys: [
                ...primaryKey('a')!,
                { id: 'ak', kind: 'alternate', attributes: ['b'] },
                { id: 'ix', kind: 'inversion', attributes: ['b'] },
              ],
            },
          ),
        ],
      });
      const dialect = changed({
        createTable: (one: DdlTable) => {
          if (when(one)) throw new Error('no');
          return ['x'];
        },
      });
      expect(exportDdl(model, dialect)).toEqual(
        internal('DDL export failed: createTable threw'),
      );
    },
  );

  test('createTable is not called when the export has an error: the error is the answer', () => {
    const model = ddlModel({
      entities: [
        table('t', [typed('c', { base: 'integer' }, { default: true })]),
      ],
    });
    const dialect = changed({
      createTable: () => {
        throw new Error('no');
      },
    });
    expect(exportDdl(model, dialect).issues.map((issue) => issue.code)).toEqual(
      ['default-type'],
    );
  });

  test("the comment limit of a dialect is its own: the dialect's id and limits are in the message", () => {
    const dialect = changed({
      id: 'tiny',
      commentLimit: { table: 3, column: 2 },
    });
    const model = ddlModel({
      entities: [
        table('t', [typed('c', { base: 'integer' }, { name: 'abc' })], {
          name: 'abcd',
        }),
      ],
    });
    expect(exportDdl(model, dialect).issues).toEqual([
      {
        code: 'comment-too-long',
        severity: 'error',
        file: 'entities/t.yaml',
        path: '/attributes/0/name',
        message:
          'attribute "c" of entity "t": the name is 3 characters long; tiny allows a comment of 2',
      },
      {
        code: 'comment-too-long',
        severity: 'error',
        file: 'entities/t.yaml',
        path: '/name',
        message:
          'entity "t": the name is 4 characters long; tiny allows a comment of 3',
      },
    ]);
  });

  test('a malformed dialect on a model without model.yaml: internal at the model folder', () => {
    const model = ddlModel({
      dir: 'sub/m',
      noManifest: true,
      entities: [],
    });
    expect(exportDdl(model, changed({ id: 'X' }))).toEqual(
      internal(
        'DDL export failed: the dialect is malformed (id)',
        'sub/m/model.yaml',
      ),
    );
  });

  test('the dialect is checked before the model: a model with validation errors gives internal', () => {
    const model = ddlModel({
      entities: [table('t', [typed('c', { base: 'integer' })]), table('t', [])],
    });
    expect(exportDdl(model, ddlDialects.mysql).issues[0]!.code).toBe(
      'invalid-model',
    );
    expect(exportDdl(model, changed({ mapType: 1 }))).toEqual(
      malformed('mapType'),
    );
  });

  test('a fault of the dialect hides every other issue', () => {
    const model = ddlModel({
      entities: [
        table('t', [typed('c', { base: 'integer' }, { physical: {} })]),
      ],
    });
    expect(exportDdl(model, ddlDialects.mysql).issues).toHaveLength(1);
    expect(
      exportDdl(
        model,
        changed({
          mapType: () => {
            throw 'x';
          },
        }),
      ),
    ).toEqual(internal('DDL export failed: mapType threw'));
  });

  test.each([
    ['nameKey', 'undefined', () => undefined],
    ['nameKey', 'a number', () => 1],
    ['nameKey', 'an object', () => ({ key: 'x' })],
    ['identifierProblem', 'a number', () => 1],
    ['identifierProblem', 'null', () => null],
    ['identifierProblem', 'an object', () => ({ reason: 'x' })],
  ])('%s that returns %s: unexpected value', (name, _, fn) => {
    expect(exportDdl(oneTable(), changed({ [name]: fn }))).toEqual(
      internal(`DDL export failed: ${name} returned an unexpected value`),
    );
  });

  test.each(['nameKey', 'identifierProblem'])('%s that throws', (name) => {
    const dialect = changed({
      [name]: () => {
        throw new Error('x');
      },
    });
    expect(exportDdl(oneTable(), dialect)).toEqual(
      internal(`DDL export failed: ${name} threw`),
    );
  });

  test('what identifierProblem gives is the reason of identifier-not-allowed, for each kind of name it is asked about', () => {
    const asked: string[] = [];
    const dialect = changed({
      identifierProblem: (name: string, kind: string) => {
        asked.push(`${kind} ${name}`);
        return name === 'c' ? 'is odd' : undefined;
      },
    });
    expect(exportDdl(oneTable(), dialect).issues).toEqual([
      {
        code: 'identifier-not-allowed',
        severity: 'error',
        file: 'entities/t.yaml',
        path: '/attributes/0',
        message:
          'attribute "c" of entity "t": postgresql does not allow the name "c": it is odd',
      },
    ]);
    expect([...asked].sort()).toEqual(['column c', 'table t']);
  });

  test('a dialect that folds every name to one key: the names clash as it says', () => {
    const model = ddlModel({
      entities: [
        table('t', [
          typed('a', { base: 'integer' }),
          typed('b', { base: 'integer' }),
        ]),
      ],
    });
    expect(exportDdl(model, changed({ nameKey: () => 'same' })).issues).toEqual(
      [
        {
          code: 'duplicate-name',
          severity: 'error',
          file: 'entities/t.yaml',
          path: '/attributes/1',
          message:
            'attribute "b" of entity "t": column name "b" is already used by attribute "a"',
        },
      ],
    );
  });
});
