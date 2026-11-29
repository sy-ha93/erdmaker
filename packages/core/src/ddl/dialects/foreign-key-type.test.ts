import { describe, expect, test } from 'vitest';
import type { AttributeData, Model } from '../../model/types.js';
import {
  column,
  columnType,
  ddlModel,
  migratedFrom,
  primaryKey,
  relationship,
  table,
} from '../../testing/ddl/models.js';
import { exportDdl } from '../export.js';
import type { DdlDialect } from '../types.js';
import { ddlDialects } from './index.js';

type Answer = { text: string; identity?: true };

/** The six white space characters of appendix B. */
const SPACES = ' \t\n\r\f\v';

/**
 * Appendix B, copied from the spec: what `foreignKeyType` gives for a raw
 * type in each dialect, by row.
 */
const POSTGRESQL: readonly [string, string, Answer][] = [
  ['row 2', 'smallserial', { text: 'smallint' }],
  ['row 2', 'serial2', { text: 'smallint' }],
  ['row 2', 'SmallSerial', { text: 'smallint' }],
  ['row 3', 'serial', { text: 'integer' }],
  ['row 3', 'SERIAL4', { text: 'integer' }],
  ['row 4', 'bigserial', { text: 'bigint' }],
  ['row 4', 'serial8', { text: 'bigint' }],
  ['row 4', 'BigSerial', { text: 'bigint' }],
  ['row 4', ' BIGSERIAL ', { text: 'bigint' }],
  ['row 4', `${SPACES}bigserial${SPACES}`, { text: 'bigint' }],
  [
    'row 7',
    'bigint GENERATED ALWAYS AS IDENTITY',
    { text: 'bigint GENERATED ALWAYS AS IDENTITY', identity: true },
  ],
  [
    'row 7',
    'bigserial NOT NULL',
    { text: 'bigserial NOT NULL', identity: true },
  ],
  ['row 7', 'big serial', { text: 'big serial', identity: true }],
  ['row 7', 'bigserial ', { text: 'bigserial ', identity: true }],
  ['row 7', 'bigint', { text: 'bigint' }],
  ['row 7', ' int8 ', { text: ' int8 ' }],
  [
    'row 7: no auto increment word of postgresql',
    'bigint AUTO_INCREMENT',
    { text: 'bigint AUTO_INCREMENT' },
  ],
  [
    'row 1',
    "bigint DEFAULT nextval('s')",
    { text: "bigint DEFAULT nextval('s')", identity: true },
  ],
  ['row 1', '"serial"', { text: '"serial"', identity: true }],
  ['row 1', 'serial -- x', { text: 'serial -- x', identity: true }],
  ['row 1', 'bigserial /* x */', { text: 'bigserial /* x */', identity: true }],
  ['row 1', 'serial # x', { text: 'serial # x', identity: true }],
  ['row 1', '`serial`', { text: '`serial`', identity: true }],
  ['row 1', "varchar(3) COLLATE 'x'", { text: "varchar(3) COLLATE 'x'" }],
];

const MYSQL: readonly [string, string, Answer][] = [
  ['row 5', 'serial', { text: 'bigint unsigned' }],
  ['row 5', ' SERIAL ', { text: 'bigint unsigned' }],
  ['row 6', 'bigint unsigned AUTO_INCREMENT', { text: 'bigint unsigned' }],
  ['row 6', ' bigint  unsigned AUTO_INCREMENT ', { text: 'bigint unsigned' }],
  ['row 6', 'bigint\tAUTO_INCREMENT', { text: 'bigint' }],
  [
    'row 6',
    `bigint\nauto_increment\r\f\vUnsigned${SPACES}`,
    { text: 'bigint Unsigned' },
  ],
  ['row 6', 'auto_increment bigint Auto_Increment', { text: 'bigint' }],
  [
    'row 6 with no word left: row 7',
    'AUTO_INCREMENT',
    { text: 'AUTO_INCREMENT', identity: true },
  ],
  [
    'row 6 with no word left: row 7',
    ' auto_increment  AUTO_INCREMENT ',
    { text: ' auto_increment  AUTO_INCREMENT ', identity: true },
  ],
  [
    'row 7',
    'bigint AUTO_INCREMENTx',
    { text: 'bigint AUTO_INCREMENTx', identity: true },
  ],
  ['row 7', 'bigserial', { text: 'bigserial', identity: true }],
  ['row 7', 'serial4', { text: 'serial4', identity: true }],
  ['row 7', 'BIGINT  Unsigned', { text: 'BIGINT  Unsigned' }],
  [
    'row 7: no auto increment word of mysql',
    'bigint GENERATED ALWAYS AS IDENTITY',
    { text: 'bigint GENERATED ALWAYS AS IDENTITY' },
  ],
  [
    'row 1',
    "enum('a AUTO_INCREMENT b')",
    { text: "enum('a AUTO_INCREMENT b')", identity: true },
  ],
  [
    'row 1',
    'int /* AUTO_INCREMENT */',
    { text: 'int /* AUTO_INCREMENT */', identity: true },
  ],
  ['row 1', "enum('a','b')", { text: "enum('a','b')" }],
  [
    'row 1',
    'int AUTO_INCREMENT -- x',
    { text: 'int AUTO_INCREMENT -- x', identity: true },
  ],
  [
    'row 1',
    'int AUTO_INCREMENT # x',
    { text: 'int AUTO_INCREMENT # x', identity: true },
  ],
  [
    'row 1',
    'int AUTO_INCREMENT `x`',
    { text: 'int AUTO_INCREMENT `x`', identity: true },
  ],
  [
    'row 1',
    'int AUTO_INCREMENT "x"',
    { text: 'int AUTO_INCREMENT "x"', identity: true },
  ],
  [
    'row 1',
    "serial COMMENT 'x'",
    { text: "serial COMMENT 'x'", identity: true },
  ],
];

/**
 * A parent `p` whose key `id` has the raw type `parent` for `dialect`, and a
 * child `c` whose migrated `pid` has `child`, through relationship `r`.
 */
function migrated(
  dialect: string,
  parent: string,
  child: string,
  extra: Partial<AttributeData> = {},
): Model {
  return ddlModel({
    entities: [
      table(
        'p',
        [
          column('id', {
            type: { base: 'integer' },
            nullable: false,
            physical: { name: 'id', types: { [dialect]: parent } },
          }),
        ],
        {
          keys: primaryKey('id'),
        },
      ),
      table('c', [
        column('pid', {
          type: { base: 'integer' },
          physical: { name: 'pid', types: { [dialect]: child } },
          rolenamed: true,
          migratedFrom: migratedFrom('r', 'id'),
          ...extra,
        }),
      ]),
    ],
    relationships: [relationship('r', 'p', 'c')],
  });
}

const identityWarning = (written: string) => ({
  code: 'identity-on-foreign-key',
  severity: 'warning',
  file: 'entities/c.yaml',
  path: '/attributes/0',
  message: `attribute "pid" of entity "c": the type "${written}" generates values, but this column takes its value from the parent; it is exported as written`,
});

/** A dialect that records the texts `foreignKeyType` gets. */
function recording(dialect: DdlDialect) {
  const got: string[] = [];
  const spy: DdlDialect = {
    ...dialect,
    foreignKeyType: (text) => {
      got.push(text);
      return dialect.foreignKeyType(text);
    },
  };
  return { spy, got };
}

describe('타입: 이주된 컬럼의 날것 타입', () => {
  test.each(POSTGRESQL)('postgresql, %s: %j', (_, text, answer) => {
    expect(ddlDialects.postgresql.foreignKeyType(text)).toEqual(answer);
  });

  test.each(MYSQL)('mysql, %s: %j', (_, text, answer) => {
    expect(ddlDialects.mysql.foreignKeyType(text)).toEqual(answer);
  });

  test('comparableType is the text of foreignKeyType in both dialects, for every row', () => {
    for (const [dialect, rows] of [
      [ddlDialects.postgresql, POSTGRESQL],
      [ddlDialects.mysql, MYSQL],
    ] as const) {
      for (const [, text] of rows) {
        expect(dialect.comparableType(text)).toBe(
          dialect.foreignKeyType(text).text,
        );
      }
    }
  });

  test('postgresql: the migrated bigserial is written bigint, the parent keeps bigserial, silently', () => {
    const result = exportDdl(
      migrated('postgresql', 'BigSerial', 'BigSerial'),
      ddlDialects.postgresql,
    );
    expect(result.issues).toEqual([]);
    expect(columnType(result.text, 'postgresql', 'id')).toBe('BigSerial');
    expect(columnType(result.text, 'postgresql', 'pid')).toBe('bigint');
  });

  test('mysql: AUTO_INCREMENT words are taken out of the migrated column only', () => {
    for (const [written, out] of [
      [' bigint  unsigned AUTO_INCREMENT ', 'bigint unsigned'],
      ['bigint\tAUTO_INCREMENT', 'bigint'],
      ['serial', 'bigint unsigned'],
    ]) {
      const result = exportDdl(
        migrated('mysql', written!, written!),
        ddlDialects.mysql,
      );
      expect(result.issues).toEqual([]);
      expect(columnType(result.text, 'mysql', 'pid')).toBe(out);
      expect(result.text).toContain(`\n  \`id\` ${written}`);
    }
  });

  test('mysql: quotes and comment marks leave the text as written, with a warning when it looks like auto increment', () => {
    for (const written of [
      "enum('a AUTO_INCREMENT b')",
      'int /* AUTO_INCREMENT */',
    ]) {
      const result = exportDdl(
        migrated('mysql', written, written),
        ddlDialects.mysql,
      );
      expect(result.issues).toEqual([identityWarning(written)]);
      expect(result.text).toContain(`\n  \`pid\` ${written}`);
    }
    const plain = exportDdl(
      migrated('mysql', "enum('a','b')", "enum('a','b')"),
      ddlDialects.mysql,
    );
    expect(plain.issues).toEqual([]);
    expect(columnType(plain.text, 'mysql', 'pid')).toBe("enum('a','b')");
  });

  test('postgresql: identity, nextval and serial with more words are written as they are, with the warning', () => {
    for (const written of [
      'bigint GENERATED ALWAYS AS IDENTITY',
      "bigint DEFAULT nextval('s')",
      'bigserial NOT NULL',
    ]) {
      const result = exportDdl(
        migrated('postgresql', written, written),
        ddlDialects.postgresql,
      );
      expect(result.issues).toEqual([identityWarning(written)]);
      expect(result.text).not.toBe('');
      expect(result.text).toContain(`\n  "pid" ${written}`);
    }
  });

  test('the warning cites the type to 50 code points and does not cut a surrogate pair', () => {
    const written = `${'x'.repeat(49)}😀 serial`;
    const result = exportDdl(
      migrated('mysql', written, written),
      ddlDialects.mysql,
    );
    expect(result.issues).toEqual([identityWarning(`${'x'.repeat(49)}😀…`)]);
    expect(columnType(result.text, 'mysql', 'pid')).toBe(written);
  });

  test("a domain's physicalTypes bigserial: the parent bigserial, the child bigint", () => {
    const model = ddlModel({
      entities: [
        table('p', [column('id', { domain: 'serial', nullable: false })], {
          keys: primaryKey('id'),
        }),
        table('c', [
          column('pid', {
            domain: 'serial',
            rolenamed: true,
            migratedFrom: migratedFrom('r', 'id'),
          }),
        ]),
      ],
      relationships: [relationship('r', 'p', 'c')],
      domains: [
        {
          id: 'serial',
          name: 'Serial',
          type: { base: 'integer' },
          physicalTypes: { postgresql: 'bigserial' },
        },
      ],
    });
    const result = exportDdl(model, ddlDialects.postgresql);
    expect(result.issues).toEqual([]);
    expect(columnType(result.text, 'postgresql', 'id')).toBe('bigserial');
    expect(columnType(result.text, 'postgresql', 'pid')).toBe('bigint');
  });

  test('foreignKeyType is called once for each migrated raw type, and never for a parent or a logical type', () => {
    const model = ddlModel({
      entities: [
        table(
          'p',
          [
            column('id', {
              type: { base: 'integer' },
              nullable: false,
              physical: {
                name: 'id',
                types: { mysql: 'bigint AUTO_INCREMENT' },
              },
            }),
            column('k', { type: { base: 'integer' }, nullable: false }),
          ],
          {
            keys: [{ id: 'pk', kind: 'primary', attributes: ['id', 'k'] }],
          },
        ),
        table('c', [
          column('pid', {
            type: { base: 'integer' },
            physical: {
              name: 'pid',
              types: { mysql: 'bigint AUTO_INCREMENT' },
            },
            rolenamed: true,
            migratedFrom: migratedFrom('r', 'id'),
          }),
          column('pk', {
            type: { base: 'integer' },
            rolenamed: true,
            migratedFrom: migratedFrom('r', 'k'),
          }),
          column('own', {
            type: { base: 'integer' },
            physical: {
              name: 'own',
              types: { mysql: 'bigint AUTO_INCREMENT' },
            },
          }),
        ]),
      ],
      relationships: [relationship('r', 'p', 'c')],
    });
    const { spy, got } = recording(ddlDialects.mysql);
    const result = exportDdl(model, spy);
    expect(got).toEqual(['bigint AUTO_INCREMENT']);
    expect(result.issues).toEqual([]);
    expect(columnType(result.text, 'mysql', 'id')).toBe(
      'bigint AUTO_INCREMENT',
    );
    expect(columnType(result.text, 'mysql', 'pid')).toBe('bigint');
    expect(columnType(result.text, 'mysql', 'pk')).toBe('int');
    expect(columnType(result.text, 'mysql', 'own')).toBe(
      'bigint AUTO_INCREMENT',
    );
    const pg = recording(ddlDialects.postgresql);
    exportDdl(model, pg.spy);
    expect(pg.got).toEqual([]);
  });
});
