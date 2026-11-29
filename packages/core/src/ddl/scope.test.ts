import { afterEach, describe, expect, test, vi } from 'vitest';
import { noteWork } from '../command/work.js';
import type { EntityData } from '../model/types.js';
import { zeroDdlWork } from '../testing/ddl-work.js';
import {
  column,
  ddlModel,
  migratedFrom,
  primaryKey,
  relationship,
  table,
  typed,
} from '../testing/ddl/models.js';
import { ddlDialects } from './dialects/index.js';
import { exportDdl } from './export.js';
import type { DdlDialect } from './types.js';

vi.mock('../command/work.js', () => ({ noteWork: vi.fn() }));

afterEach(() => {
  vi.mocked(noteWork).mockReset();
});

const integer = { base: 'integer' } as const;
const DIALECTS = ['postgresql', 'mysql'] as const;

/** The quoted names after `CREATE TABLE`, in the order of the text. */
const createdTables = (text: string): string[] =>
  text
    .split('\n')
    .filter((line) => line.startsWith('CREATE TABLE '))
    .map((line) => line.slice('CREATE TABLE '.length, line.lastIndexOf(' (')));

const ZERO = {
  tables: 0,
  columns: 0,
  primaryKeys: 0,
  uniqueKeys: 0,
  indexes: 0,
  foreignKeys: 0,
};

describe('범위와 순서', () => {
  test('logical entities, attributes, keys, relationships and subtypes are not in the text', () => {
    const model = ddlModel({
      entities: [
        table(
          'kept',
          [
            typed('a', integer, { nullable: false }),
            typed('hidden_attr', integer, { scope: 'logical' }),
          ],
          {
            keys: [
              {
                id: 'pk',
                kind: 'primary',
                attributes: ['a'],
                scope: 'logical',
                physical: { name: 'hidden_pk' },
              },
              {
                id: 'ak',
                kind: 'alternate',
                attributes: ['a'],
                scope: 'logical',
                physical: { name: 'hidden_ak' },
              },
            ],
          },
        ),
        table('hidden_entity', [typed('b', integer, { nullable: false })], {
          scope: 'logical',
          keys: primaryKey('b'),
        }),
        table(
          'other',
          [
            typed('d', integer),
            typed('hidden_b', integer, {
              scope: 'logical',
              rolenamed: true,
              migratedFrom: [
                { relationship: 'hidden_rel', attribute: 'b' },
                { relationship: 'hidden_member', attribute: 'b' },
              ],
            }),
          ],
          {
            keys: [
              {
                id: 'pk',
                kind: 'primary',
                attributes: ['hidden_b'],
                scope: 'logical',
              },
            ],
          },
        ),
      ],
      relationships: [
        relationship('hidden_rel', 'hidden_entity', 'other', {
          kind: 'identifying',
          scope: 'logical',
          physical: { name: 'hidden_fk' },
        }),
      ],
      subtypes: [
        {
          id: 'hidden_sub',
          supertype: 'hidden_entity',
          scope: 'logical',
          members: [{ id: 'hidden_member', entity: 'other' }],
        },
      ],
    });
    for (const dialect of DIALECTS) {
      const result = exportDdl(model, ddlDialects[dialect]);
      expect(result.issues).toEqual([]);
      expect(result.text).not.toBe('');
      expect(result.text).not.toContain('hidden');
      expect(result.counts.tables).toBe(2);
      expect(result.counts.columns).toBe(2);
    }
  });

  test('scope: physical writes the same text as both', () => {
    const make = (scope: 'physical' | 'both' | undefined) => {
      const extra = scope === undefined ? {} : { scope };
      return ddlModel({
        entities: [
          table(
            't',
            [
              typed('a', integer, extra),
              typed('b', { base: 'string', length: 3 }),
            ],
            extra,
          ),
        ],
      });
    };
    for (const dialect of DIALECTS) {
      const both = exportDdl(make('both'), ddlDialects[dialect]);
      expect(both.issues).toEqual([]);
      expect(exportDdl(make('physical'), ddlDialects[dialect])).toEqual(both);
      expect(exportDdl(make(undefined), ddlDialects[dialect])).toEqual(both);
    }
  });

  test('the tables are in the order of schema (none first) and table name, whatever the order of the list', () => {
    const entities: EntityData[] = [
      table('t1', [typed('a', integer)], {
        physical: { name: 'T', schema: 'b' },
      }),
      table('u1', [typed('a', integer)], {
        physical: { name: 'U', schema: 'a' },
      }),
      table('a1', [typed('a', integer)], {
        physical: { name: 'A', schema: 'b' },
      }),
      table('z1', [typed('a', integer)], { physical: { name: 'Z' } }),
      table('y0', [typed('a', integer)], {
        physical: { name: 'Y', schema: '' },
      }),
      table('y1', [typed('a', integer)], { physical: { name: 'ORDER_ITEM' } }),
      table('y2', [typed('a', integer)], { physical: { name: 'ORDERS' } }),
    ];
    for (const list of [entities, [...entities].reverse()]) {
      const model = ddlModel({ entities: list });
      expect(
        createdTables(exportDdl(model, ddlDialects.postgresql).text),
      ).toEqual([
        '"ORDERS"',
        '"ORDER_ITEM"',
        '"Y"',
        '"Z"',
        '"a"."U"',
        '"b"."A"',
        '"b"."T"',
      ]);
      expect(createdTables(exportDdl(model, ddlDialects.mysql).text)).toEqual([
        '`ORDERS`',
        '`ORDER_ITEM`',
        '`Y`',
        '`Z`',
        '`a`.`U`',
        '`b`.`A`',
        '`b`.`T`',
      ]);
    }
  });

  test('AC-04: b.T, a.U and Z without a schema come as Z, a.U, b.T', () => {
    const custom: DdlDialect = {
      ...ddlDialects.postgresql,
      createTable: (one) => [`T ${one.schema ?? '-'} ${one.name}`],
    };
    const model = ddlModel({
      entities: [
        table('t', [typed('a', integer)], {
          physical: { name: 'T', schema: 'b' },
        }),
        table('u', [typed('a', integer)], {
          physical: { name: 'U', schema: 'a' },
        }),
        table('z', [typed('a', integer)], { physical: { name: 'Z' } }),
      ],
    });
    expect(exportDdl(model, custom).text).toBe(
      '-- erdmaker DDL export\n-- model: m\n-- dialect: postgresql\n\nT - Z;\n\nT a U;\n\nT b T;\n',
    );
  });

  test('without a physical name the id is the name, with one warning for each', () => {
    const model = ddlModel({
      entities: [
        table(
          'my_t',
          [typed('col-1', integer, { physical: {} }), typed('b', integer)],
          {
            physical: {},
          },
        ),
      ],
    });
    for (const dialect of DIALECTS) {
      const result = exportDdl(model, ddlDialects[dialect]);
      const q = dialect === 'postgresql' ? '"' : '`';
      expect(createdTables(result.text)).toEqual([`${q}my_t${q}`]);
      expect(result.text).toContain(`\n  ${q}col-1${q} `);
      expect(result.issues).toEqual([
        {
          code: 'physical-name-missing',
          severity: 'warning',
          file: 'entities/my_t.yaml',
          path: '',
          message: 'entity "my_t": no physical name; exported as "my_t"',
        },
        {
          code: 'physical-name-missing',
          severity: 'warning',
          file: 'entities/my_t.yaml',
          path: '/attributes/0',
          message:
            'attribute "col-1" of entity "my_t": no physical name; exported as "col-1"',
        },
      ]);
    }
  });

  test('a table without columns is no-columns: no attributes, or only logical ones', () => {
    const model = ddlModel({
      entities: [
        table('empty', []),
        table('logical', [typed('a', integer, { scope: 'logical' })]),
        table('fine', [typed('a', integer)]),
      ],
    });
    for (const dialect of DIALECTS) {
      expect(exportDdl(model, ddlDialects[dialect])).toEqual({
        text: '',
        issues: ['empty', 'logical'].map((id) => ({
          code: 'no-columns',
          severity: 'error',
          file: `entities/${id}.yaml`,
          path: '',
          message: `entity "${id}": no physical attributes; the export does not write a table without columns`,
        })),
        counts: ZERO,
      });
    }
  });

  test('linked: no CREATE TABLE, not counted, and an entity no foreign key references is not read', () => {
    const model = ddlModel({
      schemas: [{ name: 'main' }, { name: 'ext', role: 'linked' }],
      entities: [
        table('mine', [typed('a', integer)], {
          physical: { name: 'MINE', schema: 'main' },
        }),
        table('other', [typed('b', integer)]),
        table(
          'theirs',
          [
            column('untyped'),
            typed('x', integer, { physical: { name: 'SAME' } }),
            typed('y', integer, { physical: { name: 'SAME' } }),
            typed('long', { base: 'string', length: 99999999 }),
            typed('nameless', integer, { physical: {} }),
          ],
          { physical: { schema: 'ext' } },
        ),
        table('empty', [], { physical: { name: 'EMPTY', schema: 'ext' } }),
      ],
    });
    for (const dialect of DIALECTS) {
      const result = exportDdl(model, ddlDialects[dialect]);
      const q = dialect === 'postgresql' ? '"' : '`';
      expect(result.issues).toEqual([]);
      expect(createdTables(result.text)).toEqual([
        `${q}other${q}`,
        `${q}main${q}.${q}MINE${q}`,
      ]);
      expect(result.text).not.toContain('ext');
      expect(result.text).not.toContain('SAME');
      expect(result.counts).toEqual({ ...ZERO, tables: 2, columns: 2 });
    }
  });

  test('a schema called linked in another model is not linked here: the role decides', () => {
    const model = ddlModel({
      schemas: [
        { name: 'ext', role: 'main' },
        { name: 'shared', role: 'linked' },
      ],
      entities: [
        table('t', [typed('a', integer)], {
          physical: { name: 'T', schema: 'ext' },
        }),
      ],
    });
    expect(
      createdTables(exportDdl(model, ddlDialects.postgresql).text),
    ).toEqual(['"ext"."T"']);
  });

  test('a linked parent is not created; its child table is (the foreign key comes later)', () => {
    const model = ddlModel({
      schemas: [{ name: 'ext', role: 'linked' }],
      entities: [
        table('p', [typed('id', integer, { nullable: false })], {
          physical: { name: 'P', schema: 'ext' },
          keys: primaryKey('id'),
        }),
        table('c', [
          typed('pid', integer, {
            rolenamed: true,
            migratedFrom: migratedFrom('r', 'id'),
          }),
        ]),
      ],
      relationships: [relationship('r', 'p', 'c')],
    });
    for (const dialect of DIALECTS) {
      const result = exportDdl(model, ddlDialects[dialect]);
      const q = dialect === 'postgresql' ? '"' : '`';
      expect(result.issues).toEqual([]);
      expect(createdTables(result.text)).toEqual([`${q}c${q}`]);
      expect(result.counts.tables).toBe(1);
    }
  });

  test('linked: a foreign key to a linked table is written, a foreign key from one is not', () => {
    const model = ddlModel({
      schemas: [{ name: 'ext', role: 'linked' }],
      entities: [
        table('p', [typed('id', integer, { nullable: false })], {
          physical: { name: 'P', schema: 'ext' },
          keys: primaryKey('id'),
        }),
        table('c', [typed('cid', integer, { nullable: false })], {
          keys: primaryKey('cid'),
        }),
        table(
          'l',
          [
            typed('cid', integer, {
              migratedFrom: migratedFrom('to_linked', 'cid'),
            }),
          ],
          { physical: { name: 'L', schema: 'ext' } },
        ),
        table('d', [
          typed('pid', integer, {
            rolenamed: true,
            migratedFrom: migratedFrom('from_linked', 'id'),
          }),
        ]),
      ],
      relationships: [
        relationship('from_linked', 'p', 'd'),
        relationship('to_linked', 'c', 'l'),
      ],
    });
    for (const dialect of DIALECTS) {
      const result = exportDdl(model, ddlDialects[dialect]);
      const q = dialect === 'postgresql' ? '"' : '`';
      expect(result.issues).toEqual([]);
      expect(createdTables(result.text)).toEqual([`${q}c${q}`, `${q}d${q}`]);
      expect(result.text).not.toContain('to_linked');
      expect(result.text).toContain(
        `\n\nALTER TABLE ${q}d${q}\n  ADD CONSTRAINT ${q}d_from_linked${q} FOREIGN KEY (${q}pid${q})\n  REFERENCES ${q}ext${q}.${q}P${q} (${q}id${q});\n`,
      );
      expect(result.counts.foreignKeys).toBe(1);
    }
  });

  test('linked: the link of a linked child is not checked (its actions, its types)', () => {
    const model = ddlModel({
      schemas: [{ name: 'ext', role: 'linked' }],
      entities: [
        table('p', [typed('id', integer, { nullable: false })], {
          keys: primaryKey('id'),
        }),
        table(
          'l',
          [
            typed('pid', integer, {
              rolenamed: true,
              nullable: false,
              migratedFrom: migratedFrom('r', 'id'),
              physical: { name: 'pid', types: { mysql: 'varchar(3)' } },
            }),
          ],
          { physical: { name: 'L', schema: 'ext' } },
        ),
      ],
      relationships: [
        relationship('r', 'p', 'l', {
          referentialIntegrity: {
            parentDelete: 'set-default',
            parentUpdate: 'set-null',
            childInsert: 'restrict',
          },
        }),
      ],
    });
    const result = exportDdl(model, ddlDialects.mysql);
    expect(result.issues).toEqual([]);
    expect(result.text).not.toContain('ALTER TABLE');
    expect(result.counts).toEqual({
      ...ZERO,
      tables: 1,
      columns: 1,
      primaryKeys: 1,
    });
  });

  test('linked: a referenced linked entity and attribute without a physical name warn once each; what is not referenced is not read', () => {
    const model = ddlModel({
      schemas: [{ name: 'ext', role: 'linked' }],
      entities: [
        table(
          'p',
          [
            typed('other', integer, { physical: {} }),
            typed('id', integer, { nullable: false, physical: {} }),
          ],
          { physical: { schema: 'ext' }, keys: primaryKey('id') },
        ),
        table('c', [
          typed('pid1', integer, {
            rolenamed: true,
            migratedFrom: migratedFrom('r1', 'id'),
          }),
          typed('pid2', integer, {
            rolenamed: true,
            migratedFrom: migratedFrom('r2', 'id'),
          }),
        ]),
      ],
      relationships: [
        relationship('r1', 'p', 'c'),
        relationship('r2', 'p', 'c'),
      ],
    });
    for (const dialect of DIALECTS) {
      const result = exportDdl(model, ddlDialects[dialect]);
      const q = dialect === 'postgresql' ? '"' : '`';
      expect(result.issues).toEqual([
        {
          code: 'physical-name-missing',
          severity: 'warning',
          file: 'entities/p.yaml',
          path: '',
          message: 'entity "p": no physical name; exported as "p"',
        },
        {
          code: 'physical-name-missing',
          severity: 'warning',
          file: 'entities/p.yaml',
          path: '/attributes/1',
          message:
            'attribute "id" of entity "p": no physical name; exported as "id"',
        },
      ]);
      expect(result.text).toContain(
        `\n  REFERENCES ${q}ext${q}.${q}p${q} (${q}id${q});\n`,
      );
      expect(result.counts.foreignKeys).toBe(2);
    }
  });

  test('linked: the names read from a referenced linked entity are checked for text DDL cannot hold, once each', () => {
    const model = ddlModel({
      schemas: [{ name: 'e\u0000x', role: 'linked' }],
      entities: [
        table(
          'p',
          [
            typed('id', integer, {
              nullable: false,
              physical: { name: 'i\ud800d' },
            }),
            typed('n', integer, {
              name: 'x\u0000',
              physical: { name: 'n\u0000' },
            }),
          ],
          {
            name: 'p\u0000',
            physical: { name: 'P\u0000', schema: 'e\u0000x' },
            keys: primaryKey('id'),
          },
        ),
        table('c', [
          typed('pid1', integer, {
            rolenamed: true,
            migratedFrom: migratedFrom('r1', 'id'),
          }),
          typed('pid2', integer, {
            rolenamed: true,
            migratedFrom: migratedFrom('r2', 'id'),
          }),
        ]),
      ],
      relationships: [
        relationship('r1', 'p', 'c'),
        relationship('r2', 'p', 'c'),
      ],
    });
    const unencodable = (path: string, object: string, field: string) => ({
      code: 'unencodable-text',
      severity: 'error',
      file: 'entities/p.yaml',
      path,
      message: `${object}: ${field} holds a character that cannot be written to DDL`,
    });
    expect(exportDdl(model, ddlDialects.postgresql)).toEqual({
      text: '',
      issues: [
        unencodable(
          '/attributes/0/physical/name',
          'attribute "id" of entity "p"',
          'physical/name',
        ),
        unencodable('/physical/name', 'entity "p"', 'physical/name'),
        unencodable('/physical/schema', 'entity "p"', 'physical/schema'),
      ],
      counts: ZERO,
    });
  });

  test('an empty model and a model whose entities are all logical: the three header lines', () => {
    const empty = ddlModel({ id: 'shop' });
    expect(exportDdl(empty, ddlDialects.mysql)).toEqual({
      text: '-- erdmaker DDL export\n-- model: shop\n-- dialect: mysql\n',
      issues: [],
      counts: ZERO,
    });
    const logical = ddlModel({
      entities: [table('t', [typed('a', integer)], { scope: 'logical' })],
    });
    expect(exportDdl(logical, ddlDialects.postgresql)).toEqual({
      text: '-- erdmaker DDL export\n-- model: m\n-- dialect: postgresql\n',
      issues: [],
      counts: ZERO,
    });
  });

  test('the frame: the header, a blank line, each statement of a table with ; and LF, a blank line between tables', () => {
    const custom: DdlDialect = {
      ...ddlDialects.mysql,
      id: 'mine',
      createTable: (one) => [`A ${one.name}`, `B\n${one.name}`],
    };
    const model = ddlModel({
      entities: [
        table('t', [typed('a', integer)]),
        table('u', [typed('a', integer)]),
      ],
    });
    expect(exportDdl(model, custom)).toEqual({
      text: '-- erdmaker DDL export\n-- model: m\n-- dialect: mine\n\nA t;\nB\nt;\n\nA u;\nB\nu;\n',
      issues: [],
      counts: { ...ZERO, tables: 2, columns: 2 },
    });
  });

  test('a table of the built-in dialects lists its columns with their types', () => {
    const model = ddlModel({
      entities: [
        table(
          't',
          [typed('a', integer), typed('b', { base: 'string', length: 5 })],
          {
            physical: { name: 'T', schema: 's' },
          },
        ),
      ],
    });
    const lines = (dialect: 'postgresql' | 'mysql') =>
      exportDdl(model, ddlDialects[dialect]).text.split('\n');
    expect(lines('postgresql').slice(0, 7)).toEqual([
      '-- erdmaker DDL export',
      '-- model: m',
      '-- dialect: postgresql',
      '',
      'CREATE TABLE "s"."T" (',
      '  "a" integer,',
      '  "b" varchar(5)',
    ]);
    expect(lines('mysql').slice(4, 7)).toEqual([
      'CREATE TABLE `s`.`T` (',
      "  `a` int COMMENT 'a',",
      "  `b` varchar(5) COMMENT 'b'",
    ]);
  });

  test('no DDL work kind is reported with no cell, and the work is reported', () => {
    const zero = zeroDdlWork();
    vi.mocked(noteWork).mockImplementation(zero.note);
    exportDdl(ddlModel(), ddlDialects.postgresql);
    exportDdl(ddlModel({ entities: [table('t', [])] }), ddlDialects.mysql);
    exportDdl(
      ddlModel({ entities: [table('t', [typed('a', integer)])] }),
      ddlDialects.mysql,
    );
    expect(zero.seen).toEqual([]);
    const kinds = new Set(vi.mocked(noteWork).mock.calls.map(([kind]) => kind));
    expect(kinds).toContain('ddl-object');
    expect(kinds).toContain('ddl-name');
    expect(kinds).toContain('ddl-text');
    expect(kinds).toContain('ddl-issue');
  });
});
