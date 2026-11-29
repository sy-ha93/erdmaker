import { describe, expect, test } from 'vitest';
import type { DataType } from '../model/types.js';
import {
  column,
  columnType,
  DDL_DICTIONARY,
  ddlModel,
  table,
  typed,
} from '../testing/ddl/models.js';
import { ddlDialects } from './dialects/index.js';
import { exportDdl } from './export.js';
import type { DdlDialect, DdlTypeMapping } from './types.js';

type DialectId = 'postgresql' | 'mysql';

/** What appendix A says a dialect does with a type: text, or the reason of the error. */
type Row = DdlTypeMapping;

/**
 * Appendix A, row by row, copied from the spec: the type and what each
 * dialect writes (with `keyable` and `note`) or the reason it cannot.
 */
const APPENDIX_A: readonly [string, DataType, Row, Row][] = [
  [
    'string, length n',
    { base: 'string', length: 10 },
    { text: 'varchar(10)' },
    { text: 'varchar(10)' },
  ],
  [
    'string without a length',
    { base: 'string' },
    { text: 'text' },
    { text: 'longtext', keyable: false },
  ],
  ['integer', { base: 'integer' }, { text: 'integer' }, { text: 'int' }],
  [
    'decimal, precision and scale',
    { base: 'decimal', precision: 15, scale: 2 },
    { text: 'numeric(15,2)' },
    { text: 'decimal(15,2)' },
  ],
  [
    'decimal, precision only',
    { base: 'decimal', precision: 15 },
    { text: 'numeric(15)' },
    { text: 'decimal(15)' },
  ],
  [
    'decimal without either',
    { base: 'decimal' },
    { text: 'numeric' },
    {
      text: 'decimal',
      note: 'decimal without a precision is decimal(10,0) in mysql',
    },
  ],
  [
    'decimal, scale only',
    { base: 'decimal', scale: 2 },
    { unsupported: 'a scale needs a precision' },
    { unsupported: 'a scale needs a precision' },
  ],
  [
    'float without a precision',
    { base: 'float' },
    { text: 'double precision' },
    { text: 'double' },
  ],
  [
    'float, precision 10',
    { base: 'float', precision: 10 },
    { text: 'float(10)' },
    { text: 'float(10)' },
  ],
  [
    'float, precision 30',
    { base: 'float', precision: 30 },
    { text: 'float(30)' },
    { text: 'float(30)' },
  ],
  ['boolean', { base: 'boolean' }, { text: 'boolean' }, { text: 'tinyint(1)' }],
  ['date', { base: 'date' }, { text: 'date' }, { text: 'date' }],
  [
    'time without a precision',
    { base: 'time' },
    { text: 'time' },
    { text: 'time' },
  ],
  [
    'time, precision 3',
    { base: 'time', precision: 3 },
    { text: 'time(3)' },
    { text: 'time(3)' },
  ],
  [
    'datetime without a precision',
    { base: 'datetime' },
    { text: 'timestamp' },
    { text: 'datetime' },
  ],
  [
    'datetime, precision 6',
    { base: 'datetime', precision: 6 },
    { text: 'timestamp(6)' },
    { text: 'datetime(6)' },
  ],
  [
    'binary, length n',
    { base: 'binary', length: 16 },
    { text: 'bytea', note: 'bytea has no length; length 16 is not enforced' },
    { text: 'varbinary(16)' },
  ],
  [
    'binary without a length',
    { base: 'binary' },
    { text: 'bytea' },
    { text: 'longblob', keyable: false },
  ],
  [
    'json',
    { base: 'json' },
    { text: 'json', keyable: false },
    { text: 'json', keyable: false },
  ],
  ['uuid', { base: 'uuid' }, { text: 'uuid' }, { text: 'char(36)' }],
];

/** The limits of appendix A: the largest value that passes and the reason one more gives. */
const LIMITS: readonly [DialectId, DataType, string, DataType, string][] = [
  [
    'postgresql',
    { base: 'string', length: 10485760 },
    'varchar(10485760)',
    { base: 'string', length: 10485761 },
    'length is over 10485760',
  ],
  [
    'postgresql',
    { base: 'decimal', precision: 1000 },
    'numeric(1000)',
    { base: 'decimal', precision: 1001 },
    'precision is over 1000',
  ],
  [
    'postgresql',
    { base: 'decimal', precision: 1000, scale: 1000 },
    'numeric(1000,1000)',
    { base: 'decimal', precision: 1000, scale: 1001 },
    'scale is over 1000',
  ],
  [
    'postgresql',
    { base: 'float', precision: 53 },
    'float(53)',
    { base: 'float', precision: 54 },
    'precision is over 53',
  ],
  [
    'postgresql',
    { base: 'time', precision: 6 },
    'time(6)',
    { base: 'time', precision: 7 },
    'precision is over 6',
  ],
  [
    'postgresql',
    { base: 'datetime', precision: 6 },
    'timestamp(6)',
    { base: 'datetime', precision: 7 },
    'precision is over 6',
  ],
  [
    'mysql',
    { base: 'string', length: 16383 },
    'varchar(16383)',
    { base: 'string', length: 16384 },
    'length is over 16383',
  ],
  [
    'mysql',
    { base: 'decimal', precision: 65 },
    'decimal(65)',
    { base: 'decimal', precision: 66 },
    'precision is over 65',
  ],
  [
    'mysql',
    { base: 'decimal', precision: 65, scale: 30 },
    'decimal(65,30)',
    { base: 'decimal', precision: 65, scale: 31 },
    'scale is over 30',
  ],
  [
    'mysql',
    { base: 'decimal', precision: 5, scale: 5 },
    'decimal(5,5)',
    { base: 'decimal', precision: 5, scale: 6 },
    'scale is over the precision',
  ],
  [
    'mysql',
    { base: 'float', precision: 53 },
    'float(53)',
    { base: 'float', precision: 54 },
    'precision is over 53',
  ],
  [
    'mysql',
    { base: 'time', precision: 6 },
    'time(6)',
    { base: 'time', precision: 7 },
    'precision is over 6',
  ],
  [
    'mysql',
    { base: 'datetime', precision: 6 },
    'datetime(6)',
    { base: 'datetime', precision: 7 },
    'precision is over 6',
  ],
  [
    'mysql',
    { base: 'binary', length: 65532 },
    'varbinary(65532)',
    { base: 'binary', length: 65533 },
    'length is over 65532',
  ],
];

/** `decimal(precision 70, scale 80)` as the message of `unsupported-type` writes a type. */
function described(type: DataType): string {
  const parts: string[] = [];
  if (type.length !== undefined) parts.push(`length ${type.length}`);
  if (type.precision !== undefined) parts.push(`precision ${type.precision}`);
  if (type.scale !== undefined) parts.push(`scale ${type.scale}`);
  return parts.length === 0 ? type.base : `${type.base}(${parts.join(', ')})`;
}

/** One entity `t` with one attribute `c` of `type`. */
const oneColumn = (type: DataType) =>
  ddlModel({ entities: [table('t', [typed('c', type)])] });

const unsupported = (
  dialect: DialectId,
  type: DataType,
  reason: string,
  path = '/attributes/0/type',
) => ({
  code: 'unsupported-type',
  severity: 'error',
  file: 'entities/t.yaml',
  path,
  message: `attribute "c" of entity "t": ${dialect} cannot express ${described(type)}: ${reason}`,
});

const ROWS = APPENDIX_A.flatMap(([name, type, postgresql, mysql]) => [
  [name, 'postgresql', type, postgresql] as const,
  [name, 'mysql', type, mysql] as const,
]);

/** A dialect that records the types `mapType` gets. */
function recording(dialect: DdlDialect) {
  const got: unknown[] = [];
  const spy: DdlDialect = {
    ...dialect,
    mapType: (type) => {
      got.push(type);
      return dialect.mapType(type);
    },
  };
  return { spy, got };
}

describe('타입', () => {
  test.each(ROWS)(
    'appendix A, %s, %s: what mapType gives',
    (_, dialect, type, row) => {
      expect(ddlDialects[dialect].mapType({ ...type })).toEqual(row);
    },
  );

  test.each(ROWS)(
    'appendix A, %s, %s: the column and the issues',
    (_, dialect, type, row) => {
      const result = exportDdl(oneColumn(type), ddlDialects[dialect]);
      if ('unsupported' in row) {
        expect(result.text).toBe('');
        expect(result.issues).toEqual([
          unsupported(dialect, type, row.unsupported),
        ]);
        return;
      }
      expect(columnType(result.text, dialect, 'c')).toBe(row.text);
      expect(result.issues).toEqual(
        row.note === undefined
          ? []
          : [
              {
                code: 'type-approximated',
                severity: 'warning',
                file: 'entities/t.yaml',
                path: '/attributes/0/type',
                message: `attribute "c" of entity "t": ${row.note}`,
              },
            ],
      );
    },
  );

  test.each(LIMITS)(
    '%s: the limit passes, one over it is an error (%j)',
    (dialect, at, text, over, reason) => {
      const passing = exportDdl(oneColumn(at), ddlDialects[dialect]);
      expect(passing.issues).toEqual([]);
      expect(columnType(passing.text, dialect, 'c')).toBe(text);
      expect(exportDdl(oneColumn(over), ddlDialects[dialect])).toEqual({
        text: '',
        issues: [unsupported(dialect, over, reason)],
        counts: {
          tables: 0,
          columns: 0,
          primaryKeys: 0,
          uniqueKeys: 0,
          indexes: 0,
          foreignKeys: 0,
        },
      });
    },
  );

  test.each([
    [
      'mysql',
      { base: 'decimal', precision: 70, scale: 80 },
      'precision is over 65',
    ],
    [
      'mysql',
      { base: 'decimal', precision: 10, scale: 40 },
      'scale is over 30',
    ],
    [
      'mysql',
      { base: 'decimal', precision: 10, scale: 20 },
      'scale is over the precision',
    ],
    [
      'postgresql',
      { base: 'decimal', precision: 1001, scale: 1001 },
      'precision is over 1000',
    ],
  ] as const)(
    '%s: several limits broken give one reason, the first in order (%j)',
    (dialect, type, reason) => {
      expect(exportDdl(oneColumn(type), ddlDialects[dialect]).issues).toEqual([
        unsupported(dialect, type, reason),
      ]);
    },
  );

  test('postgresql writes a scale over the precision', () => {
    const result = exportDdl(
      oneColumn({ base: 'decimal', precision: 70, scale: 80 }),
      ddlDialects.postgresql,
    );
    expect(result.issues).toEqual([]);
    expect(columnType(result.text, 'postgresql', 'c')).toBe('numeric(70,80)');
  });

  test('integer with a length and a scale: two type-parameter-ignored, and mapType gets neither', () => {
    for (const dialect of ['postgresql', 'mysql'] as const) {
      const { spy, got } = recording(ddlDialects[dialect]);
      const result = exportDdl(
        oneColumn({ base: 'integer', length: 3, scale: 2 }),
        spy,
      );
      expect(result.issues).toEqual([
        {
          code: 'type-parameter-ignored',
          severity: 'warning',
          file: 'entities/t.yaml',
          path: '/attributes/0/type',
          message:
            'attribute "c" of entity "t": length does not apply to integer; ignored',
        },
        {
          code: 'type-parameter-ignored',
          severity: 'warning',
          file: 'entities/t.yaml',
          path: '/attributes/0/type',
          message:
            'attribute "c" of entity "t": scale does not apply to integer; ignored',
        },
      ]);
      expect(got).toEqual([{ base: 'integer' }]);
      expect(columnType(result.text, dialect, 'c')).toBe(
        dialect === 'postgresql' ? 'integer' : 'int',
      );
    }
  });

  test.each([
    [
      { base: 'boolean', length: 1, precision: 2, scale: 3 },
      { base: 'boolean' },
      ['length', 'precision', 'scale'],
    ],
    [
      { base: 'string', length: 5, precision: 2, scale: 1 },
      { base: 'string', length: 5 },
      ['precision', 'scale'],
    ],
    [
      { base: 'binary', length: 5, precision: 2 },
      { base: 'binary', length: 5 },
      ['precision'],
    ],
    [
      { base: 'float', length: 4, precision: 10, scale: 1 },
      { base: 'float', precision: 10 },
      ['length', 'scale'],
    ],
    [
      { base: 'time', length: 4, precision: 3, scale: 1 },
      { base: 'time', precision: 3 },
      ['length', 'scale'],
    ],
    [
      { base: 'datetime', length: 4, precision: 3 },
      { base: 'datetime', precision: 3 },
      ['length'],
    ],
    [
      { base: 'decimal', length: 4, precision: 10, scale: 1 },
      { base: 'decimal', precision: 10, scale: 1 },
      ['length'],
    ],
    [{ base: 'uuid', precision: 4 }, { base: 'uuid' }, ['precision']],
  ] as const)(
    '%j: mapType gets %j, and each other parameter is ignored',
    (type, kept, ignored) => {
      const { spy, got } = recording(ddlDialects.postgresql);
      const result = exportDdl(oneColumn(type), spy);
      expect(got).toEqual([kept]);
      expect(
        result.issues
          .filter((one) => one.code === 'type-parameter-ignored')
          .map((one) => one.message),
      ).toEqual(
        ignored.map(
          (name) =>
            `attribute "c" of entity "t": ${name} does not apply to ${type.base}; ignored`,
        ),
      );
    },
  );

  test('an ignored parameter does not hide unsupported-type, and the type of the message has only the kept ones', () => {
    const type = { base: 'string', length: 10485761, scale: 2 } as const;
    expect(exportDdl(oneColumn(type), ddlDialects.postgresql).issues).toEqual([
      {
        code: 'type-parameter-ignored',
        severity: 'warning',
        file: 'entities/t.yaml',
        path: '/attributes/0/type',
        message:
          'attribute "c" of entity "t": scale does not apply to string; ignored',
      },
      unsupported(
        'postgresql',
        { base: 'string', length: 10485761 },
        'length is over 10485760',
      ),
    ]);
  });

  test('mapType gets a copy, never the object of the model', () => {
    const model = oneColumn({ base: 'string', length: 9 });
    const { spy, got } = recording(ddlDialects.mysql);
    exportDdl(model, spy);
    expect(got).toEqual([{ base: 'string', length: 9 }]);
    expect(got[0]).not.toBe(model.entities[0]!.data.attributes[0]!.type);
  });

  test('a raw type is written as it is and mapType is not called for it', () => {
    const model = ddlModel({
      entities: [
        table('t', [
          typed(
            'c',
            { base: 'json' },
            { physical: { name: 'c', types: { postgresql: 'jsonb' } } },
          ),
          column('d', { domain: 'big' }),
        ]),
      ],
      domains: [
        {
          id: 'big',
          name: 'Big',
          type: { base: 'integer' },
          physicalTypes: { postgresql: 'int8' },
        },
      ],
    });
    const pg = recording(ddlDialects.postgresql);
    const postgresql = exportDdl(model, pg.spy);
    expect(pg.got).toEqual([]);
    expect(postgresql.issues).toEqual([]);
    expect(columnType(postgresql.text, 'postgresql', 'c')).toBe('jsonb');
    expect(columnType(postgresql.text, 'postgresql', 'd')).toBe('int8');
    const my = recording(ddlDialects.mysql);
    const mysql = exportDdl(model, my.spy);
    expect(my.got).toEqual([{ base: 'json' }, { base: 'integer' }]);
    expect(columnType(mysql.text, 'mysql', 'c')).toBe('json');
    expect(columnType(mysql.text, 'mysql', 'd')).toBe('int');
  });

  test('an attribute without a type: no-type and nothing else, and mapType is not called', () => {
    const model = ddlModel({
      entities: [table('t', [typed('a', { base: 'integer' }), column('c')])],
    });
    for (const dialect of ['postgresql', 'mysql'] as const) {
      const { spy, got } = recording(ddlDialects[dialect]);
      expect(exportDdl(model, spy)).toEqual({
        text: '',
        issues: [
          {
            code: 'no-type',
            severity: 'error',
            file: 'entities/t.yaml',
            path: '/attributes/1',
            message:
              'attribute "c" of entity "t": no type; give it a domain or a type',
          },
        ],
        counts: {
          tables: 0,
          columns: 0,
          primaryKeys: 0,
          uniqueKeys: 0,
          indexes: 0,
          foreignKeys: 0,
        },
      });
      expect(got).toEqual([{ base: 'integer' }]);
    }
  });

  test('an attribute without a type that is logical only has no issue and no column', () => {
    const model = ddlModel({
      entities: [
        table('t', [
          typed('a', { base: 'integer' }),
          column('c', { scope: 'logical' }),
          typed('d', { base: 'string', length: 70000 }, { scope: 'logical' }),
        ]),
      ],
    });
    for (const dialect of ['postgresql', 'mysql'] as const) {
      const result = exportDdl(model, ddlDialects[dialect]);
      expect(result.issues).toEqual([]);
      expect(columnType(result.text, dialect, 'c')).toBeUndefined();
      expect(columnType(result.text, dialect, 'd')).toBeUndefined();
      expect(result.counts.columns).toBe(1);
    }
  });

  test("a domain's type: the issues are at /attributes/<i>/domain", () => {
    const model = ddlModel({
      entities: [
        table('t', [
          typed('a', { base: 'integer' }),
          column('c', { domain: 'long' }),
        ]),
      ],
      domains: [
        {
          id: 'long',
          name: 'Long',
          type: { base: 'string', length: 20000, scale: 1 },
        },
      ],
    });
    expect(exportDdl(model, ddlDialects.mysql).issues).toEqual([
      {
        code: 'type-parameter-ignored',
        severity: 'warning',
        file: 'entities/t.yaml',
        path: '/attributes/1/domain',
        message:
          'attribute "c" of entity "t": scale does not apply to string; ignored',
      },
      unsupported(
        'mysql',
        { base: 'string', length: 20000 },
        'length is over 16383',
        '/attributes/1/domain',
      ),
    ]);
    const approximated = ddlModel({
      entities: [table('t', [column('c', { domain: 'amount' })])],
      domains: [{ id: 'amount', name: 'Amount', type: { base: 'decimal' } }],
    });
    expect(exportDdl(approximated, ddlDialects.mysql).issues).toEqual([
      {
        code: 'type-approximated',
        severity: 'warning',
        file: 'entities/t.yaml',
        path: '/attributes/0/domain',
        message:
          'attribute "c" of entity "t": decimal without a precision is decimal(10,0) in mysql',
      },
    ]);
    expect(approximated.dictionaries[0]!.file).toBe(DDL_DICTIONARY);
  });

  test('each attribute gets its own issue, and the error of one hides the text of all', () => {
    const model = ddlModel({
      entities: [
        table('t', [
          typed('a', { base: 'decimal' }),
          typed('b', { base: 'decimal', scale: 1 }),
          typed('c', { base: 'decimal' }),
        ]),
      ],
    });
    const result = exportDdl(model, ddlDialects.mysql);
    expect(result.text).toBe('');
    expect(result.issues.map((one) => [one.code, one.path])).toEqual([
      ['type-approximated', '/attributes/0/type'],
      ['unsupported-type', '/attributes/1/type'],
      ['type-approximated', '/attributes/2/type'],
    ]);
  });

  test('the built-in dialects are frozen, with their members', () => {
    expect(Object.isFrozen(ddlDialects)).toBe(true);
    for (const dialect of [ddlDialects.postgresql, ddlDialects.mysql]) {
      expect(Object.isFrozen(dialect)).toBe(true);
      expect(Object.isFrozen(dialect.identifierLimit)).toBe(true);
      expect(Object.isFrozen(dialect.nameGroups)).toBe(true);
    }
    expect(ddlDialects.postgresql.id).toBe('postgresql');
    expect(ddlDialects.mysql.id).toBe('mysql');
  });

  test('a mapType of a third dialect may answer anything allowed, and its note is the message', () => {
    const third: DdlDialect = {
      ...ddlDialects.postgresql,
      id: 'third',
      mapType: (type) =>
        type.base === 'uuid'
          ? { unsupported: 'no uuid here' }
          : { text: `T_${type.base}`, note: `about ${type.base}` },
    };
    const model = ddlModel({
      entities: [table('t', [typed('c', { base: 'integer' })])],
    });
    const result = exportDdl(model, third);
    expect(result.issues.map((one) => one.message)).toEqual([
      'attribute "c" of entity "t": about integer',
    ]);
    expect(columnType(result.text, 'postgresql', 'c')).toBe('T_integer');
    expect(exportDdl(oneColumn({ base: 'uuid' }), third).issues).toEqual([
      unsupported('third' as DialectId, { base: 'uuid' }, 'no uuid here'),
    ]);
  });

  describe('매개변수 거르기의 격자', () => {
    /** FR-04: the bases on which each parameter means something, copied from the spec. */
    const APPLIES = {
      length: ['string', 'binary'],
      precision: ['decimal', 'float', 'time', 'datetime'],
      scale: ['decimal'],
    } as const;
    const VALUES = { length: 5, precision: 3, scale: 2 } as const;
    const BASES = [
      'string',
      'integer',
      'decimal',
      'float',
      'boolean',
      'date',
      'time',
      'datetime',
      'binary',
      'json',
      'uuid',
    ] as const;
    const GRID: [
      DataType['base'],
      'length' | 'precision' | 'scale',
      DialectId,
    ][] = [];
    for (const base of BASES) {
      for (const parameter of ['length', 'precision', 'scale'] as const) {
        for (const dialect of ['postgresql', 'mysql'] as const) {
          GRID.push([base, parameter, dialect]);
        }
      }
    }

    test.each(GRID)(
      '%s with %s alone, %s: type-parameter-ignored or not, and what mapType gets',
      (base, parameter, dialect) => {
        const value = VALUES[parameter];
        const applies = (APPLIES[parameter] as readonly string[]).includes(
          base,
        );
        const { spy, got } = recording(ddlDialects[dialect]);
        const result = exportDdl(
          oneColumn({ base, [parameter]: value } as DataType),
          spy,
        );
        expect(got).toEqual([
          applies ? { base, [parameter]: value } : { base },
        ]);
        expect(
          result.issues.filter((one) => one.code === 'type-parameter-ignored'),
        ).toEqual(
          applies
            ? []
            : [
                {
                  code: 'type-parameter-ignored',
                  severity: 'warning',
                  file: 'entities/t.yaml',
                  path: '/attributes/0/type',
                  message: `attribute "c" of entity "t": ${parameter} does not apply to ${base}; ignored`,
                },
              ],
        );
      },
    );
  });

  test.each([
    ['postgresql', 0],
    ['postgresql', 40],
    ['postgresql', 1001],
    ['mysql', 0],
    ['mysql', 40],
    ['mysql', 1001],
  ] as const)(
    'decimal with a scale only, %s, scale %s: a scale needs a precision, whatever the scale (D-05)',
    (dialect, scale) => {
      const type: DataType = { base: 'decimal', scale };
      expect(exportDdl(oneColumn(type), ddlDialects[dialect])).toEqual({
        text: '',
        issues: [unsupported(dialect, type, 'a scale needs a precision')],
        counts: {
          tables: 0,
          columns: 0,
          primaryKeys: 0,
          uniqueKeys: 0,
          indexes: 0,
          foreignKeys: 0,
        },
      });
    },
  );

  test('a mapType of a third dialect that gives text and unsupported together: the text is the type, with no issue (D-05)', () => {
    const third = {
      ...ddlDialects.postgresql,
      id: 'third',
      mapType: () => ({ text: 'X', unsupported: 'y' }),
    } as unknown as DdlDialect;
    const result = exportDdl(oneColumn({ base: 'integer' }), third);
    expect(result.issues).toEqual([]);
    expect(columnType(result.text, 'postgresql', 'c')).toBe('X');
  });
});
