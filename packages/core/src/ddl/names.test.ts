import { describe, expect, test } from 'vitest';
import type {
  AttributeData,
  EntityData,
  ManifestData,
  Model,
  RelationshipData,
} from '../model/types.js';
import {
  ddlModel,
  migratedFrom,
  primaryKey,
  relationship,
  table,
  typed,
} from '../testing/ddl/models.js';
import { exampleModel } from '../testing/editing.js';
import { validateModel } from '../validate/index.js';
import { ddlDialects } from './dialects/index.js';
import { exportDdl } from './export.js';
import type { DdlIssue } from './types.js';

const DIALECTS = ['postgresql', 'mysql'] as const;
const integer = { base: 'integer' } as const;

const oneTable = (attributes: AttributeData[], extra: Partial<EntityData>) =>
  ddlModel({ entities: [table('t', attributes, extra)] });

const keyIssue = (
  code: DdlIssue['code'],
  path: string,
  message: string,
): DdlIssue => ({
  code,
  severity: 'error',
  file: 'entities/t.yaml',
  path,
  message,
});

describe('키와 이름', () => {
  test('key-column: one for each logical attribute of a key that is not logical', () => {
    const model = oneTable(
      [
        typed('a', integer, { nullable: false }),
        typed('b', integer, { scope: 'logical' }),
        typed('c', integer, { scope: 'logical' }),
      ],
      {
        keys: [
          ...primaryKey('a')!,
          { id: 'ak', kind: 'alternate', attributes: ['b', 'a', 'c'] },
          {
            id: 'quiet',
            kind: 'inversion',
            attributes: ['b'],
            scope: 'logical',
          },
        ],
      },
    );
    for (const dialect of DIALECTS) {
      expect(exportDdl(model, ddlDialects[dialect])).toMatchObject({
        text: '',
        issues: [
          keyIssue(
            'key-column',
            '/keys/1/attributes/0',
            'key "ak" of entity "t": attribute "b" is logical only, so the key has no column for it',
          ),
          keyIssue(
            'key-column',
            '/keys/1/attributes/2',
            'key "ak" of entity "t": attribute "c" is logical only, so the key has no column for it',
          ),
        ],
      });
    }
  });

  test('key-type: a string without a length as the primary key is an error in mysql only', () => {
    const model = oneTable(
      [typed('a', { base: 'string' }, { nullable: false })],
      {
        keys: primaryKey('a'),
      },
    );
    expect(exportDdl(model, ddlDialects.mysql).issues).toEqual([
      keyIssue(
        'key-type',
        '/keys/0/attributes/0',
        'key "pk" of entity "t": mysql cannot index the type longtext of attribute "a"',
      ),
    ]);
    const pg = exportDdl(model, ddlDialects.postgresql);
    expect(pg.issues).toEqual([]);
    expect(pg.text).toContain('  CONSTRAINT "t_pk" PRIMARY KEY ("a")\n');
  });

  test('key-type: json in an alternate key is an error in both; a raw type is not looked at', () => {
    const model = oneTable(
      [
        typed('a', integer, { nullable: false }),
        typed('j', { base: 'json' }),
        typed(
          'r',
          { base: 'json' },
          {
            physical: {
              name: 'r',
              types: { postgresql: 'json', mysql: 'json' },
            },
          },
        ),
      ],
      {
        keys: [
          ...primaryKey('a')!,
          { id: 'ak', kind: 'alternate', attributes: ['a', 'j', 'r'] },
        ],
      },
    );
    for (const dialect of DIALECTS) {
      expect(exportDdl(model, ddlDialects[dialect]).issues).toEqual([
        keyIssue(
          'key-type',
          '/keys/1/attributes/1',
          `key "ak" of entity "t": ${dialect} cannot index the type json of attribute "j"`,
        ),
      ]);
    }
  });

  test('a logical key is left out and makes nothing NOT NULL', () => {
    const model = oneTable([typed('a', integer), typed('b', integer)], {
      keys: [
        { id: 'pk', kind: 'primary', attributes: ['a'], scope: 'logical' },
        { id: 'ak', kind: 'alternate', attributes: ['b'], scope: 'logical' },
        { id: 'ix', kind: 'inversion', attributes: ['b'], scope: 'logical' },
      ],
    });
    for (const dialect of DIALECTS) {
      const result = exportDdl(model, ddlDialects[dialect]);
      expect(result.issues).toEqual([]);
      expect(result.text).not.toContain('NOT NULL');
      expect(result.text).not.toContain('PRIMARY KEY');
      expect(result.text).not.toContain('UNIQUE');
      expect(result.text).not.toContain('INDEX');
      expect(result.counts).toMatchObject({
        primaryKeys: 0,
        uniqueKeys: 0,
        indexes: 0,
      });
    }
  });

  test('the key lines: postgresql names the primary key and writes the index after the table; mysql has no primary key name and the index inside', () => {
    const model = oneTable(
      [
        typed('a', integer, { nullable: false }),
        typed('b', integer, { nullable: false }),
        typed('c', integer),
      ],
      {
        physical: { name: 'T', schema: 's' },
        keys: [
          { id: 'ix', kind: 'inversion', attributes: ['c', 'a'] },
          {
            id: 'pk',
            kind: 'primary',
            attributes: ['b', 'a'],
            physical: { name: 'PK_T' },
          },
          { id: 'ak2', kind: 'alternate', attributes: ['c'] },
          {
            id: 'ak1',
            kind: 'alternate',
            attributes: ['c', 'b'],
            physical: { name: 'UQ' },
          },
          { id: 'ix2', kind: 'inversion', attributes: ['b'] },
        ],
      },
    );
    const pg = exportDdl(model, ddlDialects.postgresql);
    expect(pg.issues).toEqual([]);
    expect(pg.text).toBe(
      [
        '-- erdmaker DDL export',
        '-- model: m',
        '-- dialect: postgresql',
        '',
        'CREATE TABLE "s"."T" (',
        '  "a" integer NOT NULL,',
        '  "b" integer NOT NULL,',
        '  "c" integer,',
        '  CONSTRAINT "PK_T" PRIMARY KEY ("b", "a"),',
        '  CONSTRAINT "T_ak2" UNIQUE ("c"),',
        '  CONSTRAINT "UQ" UNIQUE ("c", "b")',
        ');',
        'CREATE INDEX "T_ix" ON "s"."T" ("c", "a");',
        'CREATE INDEX "T_ix2" ON "s"."T" ("b");',
        `COMMENT ON TABLE "s"."T" IS 't';`,
        `COMMENT ON COLUMN "s"."T"."a" IS 'a';`,
        `COMMENT ON COLUMN "s"."T"."b" IS 'b';`,
        `COMMENT ON COLUMN "s"."T"."c" IS 'c';`,
        '',
      ].join('\n'),
    );
    expect(pg.counts).toEqual({
      tables: 1,
      columns: 3,
      primaryKeys: 1,
      uniqueKeys: 2,
      indexes: 2,
      foreignKeys: 0,
    });
    const my = exportDdl(model, ddlDialects.mysql);
    expect(my.issues).toEqual([]);
    expect(my.text).toBe(
      [
        '-- erdmaker DDL export',
        '-- model: m',
        '-- dialect: mysql',
        '',
        'CREATE TABLE `s`.`T` (',
        "  `a` int NOT NULL COMMENT 'a',",
        "  `b` int NOT NULL COMMENT 'b',",
        "  `c` int COMMENT 'c',",
        '  PRIMARY KEY (`b`, `a`),',
        '  CONSTRAINT `T_ak2` UNIQUE (`c`),',
        '  CONSTRAINT `UQ` UNIQUE (`c`, `b`),',
        '  INDEX `T_ix` (`c`, `a`),',
        '  INDEX `T_ix2` (`b`)',
        ") COMMENT = 't';",
        '',
      ].join('\n'),
    );
    expect(my.counts).toEqual(pg.counts);
    expect(my.text).not.toContain('PK_T');
  });

  test('a key without a physical name is <table name>_<key id>; the logical key name is not used', () => {
    const model = oneTable([typed('a', integer, { nullable: false })], {
      physical: { name: 'ORDERS' },
      keys: [
        { id: 'pk', kind: 'primary', name: 'Logical', attributes: ['a'] },
        { id: 'ak_x', kind: 'alternate', name: 'Other', attributes: ['a'] },
      ],
    });
    const pg = exportDdl(model, ddlDialects.postgresql);
    expect(pg.text).toContain('  CONSTRAINT "ORDERS_pk" PRIMARY KEY ("a"),\n');
    expect(pg.text).toContain('  CONSTRAINT "ORDERS_ak_x" UNIQUE ("a")\n');
    expect(exportDdl(model, ddlDialects.mysql).text).toContain(
      '  CONSTRAINT `ORDERS_ak_x` UNIQUE (`a`)\n',
    );
    for (const dialect of DIALECTS) {
      const text = exportDdl(model, ddlDialects[dialect]).text;
      expect(text).not.toContain('Logical');
      expect(text).not.toContain('Other');
    }
  });

  test('a table without a physical name makes its key names from the entity id', () => {
    const model = ddlModel({
      entities: [
        table('t', [typed('a', integer, { nullable: false })], {
          physical: {},
          keys: primaryKey('a'),
        }),
      ],
    });
    expect(exportDdl(model, ddlDialects.postgresql).text).toContain(
      '  CONSTRAINT "t_pk" PRIMARY KEY ("a")\n',
    );
  });
});

const entityFile = (id: string) => `entities/${id}.yaml`;
const at = (
  code: DdlIssue['code'],
  severity: DdlIssue['severity'],
  file: string,
  path: string,
  message: string,
): DdlIssue => ({ code, severity, file, path, message });
const fail = (
  code: DdlIssue['code'],
  file: string,
  path: string,
  message: string,
) => at(code, 'error', file, path, message);
const warn = (
  code: DdlIssue['code'],
  file: string,
  path: string,
  message: string,
) => at(code, 'warning', file, path, message);

/** An entity `id` whose one attribute `c` (integer) has the physical name `columnName`. */
const named = (
  id: string,
  physical: { name?: string; schema?: string },
  extra: Partial<EntityData> = {},
  columnName = 'c',
): EntityData =>
  table(id, [typed('c', integer, { physical: { name: columnName } })], {
    physical,
    ...extra,
  });

/** One table `t` whose one attribute `c` has the physical name `name`. */
const columnNamed = (name: string) =>
  ddlModel({ entities: [named('t', { name: 't' }, {}, name)] });

/** `p` (primary key `pk` on `id`) and the children given, each with `pid` migrated through `r<child>`. */
function children(
  childIds: string[],
  extra: {
    child?: (id: string) => Partial<EntityData>;
    relationship?: (id: string) => Partial<RelationshipData>;
    parent?: Partial<EntityData>;
    pid?: Partial<AttributeData>;
    schemas?: ManifestData['schemas'];
  } = {},
): Model {
  const parts: Parameters<typeof ddlModel>[0] = {
    entities: [
      table('p', [typed('id', integer, { nullable: false })], {
        keys: primaryKey('id'),
        ...extra.parent,
      }),
      ...childIds.map((id) =>
        table(
          id,
          [
            typed('pid', integer, {
              rolenamed: true,
              migratedFrom: migratedFrom(`r${id}`, 'id'),
              ...extra.pid,
            }),
          ],
          extra.child?.(id) ?? {},
        ),
      ),
    ],
    relationships: childIds.map((id) =>
      relationship(`r${id}`, 'p', id, extra.relationship?.(id) ?? {}),
    ),
  };
  if (extra.schemas !== undefined) parts.schemas = extra.schemas;
  return ddlModel(parts);
}

const issuesOf = (model: Model, dialect: Dialect) =>
  exportDdl(model, ddlDialects[dialect]).issues;

type Dialect = (typeof DIALECTS)[number];

const A50 = 'a'.repeat(50);

describe('키와 이름: 예제의 이름', () => {
  /** The names the example's keys and foreign keys take, read from its data. */
  async function exampleNames() {
    const model = await exampleModel();
    const tables = new Map<string, string>();
    for (const { data } of model.entities) {
      tables.set(data.id, data.physical?.name ?? data.id);
    }
    const made: { name: string; primary: boolean }[] = [];
    const written: string[] = [];
    for (const { data } of model.entities) {
      for (const key of data.keys ?? []) {
        if (key.physical?.name !== undefined) written.push(key.physical.name);
        else {
          made.push({
            name: `${tables.get(data.id)}_${key.id}`,
            primary: key.kind === 'primary',
          });
        }
      }
    }
    for (const { data } of model.relationships) {
      if (data.kind === 'many-to-many') continue;
      if (data.physical?.name !== undefined) written.push(data.physical.name);
      else
        made.push({
          name: `${tables.get(data.child)}_${data.id}`,
          primary: false,
        });
    }
    for (const { data } of model.subtypes) {
      for (const member of data.members) {
        made.push({
          name: `${tables.get(member.entity)}_${member.id}`,
          primary: false,
        });
      }
    }
    return { model, made, written };
  }

  test('postgresql writes the 22 made names of the example, mysql the 13 that are not of a primary key', async () => {
    const { model, made } = await exampleNames();
    expect(made).toHaveLength(22);
    expect(made.map((one) => one.name)).toEqual(
      expect.arrayContaining([
        'ORDERS_pk',
        'CORPORATE_CUSTOMER_ak_biz_reg_no',
        'PERSONAL_CUSTOMER_customer_is_personal',
      ]),
    );
    const pg = exportDdl(model, ddlDialects.postgresql);
    expect(pg.issues).toEqual([]);
    for (const { name } of made) expect(pg.text).toContain(`"${name}"`);
    const my = exportDdl(model, ddlDialects.mysql);
    expect(my.issues).toEqual([]);
    const inMysql = made.filter((one) => !one.primary);
    expect(inMysql).toHaveLength(13);
    for (const { name } of inMysql) expect(my.text).toContain(`\`${name}\``);
    for (const { name } of made.filter((one) => one.primary)) {
      expect(my.text).not.toContain(name);
    }
  });

  test('the four written names come out as written; mysql has no PK_CUSTOMER', async () => {
    const { model, written } = await exampleNames();
    expect([...written].sort()).toEqual([
      'FK_ORDERS_CUSTOMER',
      'IX_ORDERS_CUST_DTM',
      'PK_CUSTOMER',
      'UK_CUSTOMER_EMAIL',
    ]);
    const pg = exportDdl(model, ddlDialects.postgresql).text;
    for (const name of written) expect(pg).toContain(`"${name}"`);
    const my = exportDdl(model, ddlDialects.mysql).text;
    expect(my).not.toContain('PK_CUSTOMER');
    for (const name of [
      'FK_ORDERS_CUSTOMER',
      'IX_ORDERS_CUST_DTM',
      'UK_CUSTOMER_EMAIL',
    ]) {
      expect(my).toContain(`\`${name}\``);
    }
  });
});

describe('키와 이름: 겹침', () => {
  test('column names A and a: duplicate-name in mysql at the second, naming the first; none in postgresql', () => {
    const model = ddlModel({
      entities: [
        table('t', [
          typed('a', integer, { physical: { name: 'A' } }),
          typed('b', integer, { physical: { name: 'a' } }),
        ]),
      ],
    });
    expect(issuesOf(model, 'mysql')).toEqual([
      fail(
        'duplicate-name',
        entityFile('t'),
        '/attributes/1',
        'attribute "b" of entity "t": column name "a" is already used by attribute "a"',
      ),
    ]);
    expect(issuesOf(model, 'postgresql')).toEqual([]);
  });

  test('the same column name three times: every one after the first, each naming the first', () => {
    const model = ddlModel({
      entities: [
        table('t', [
          typed('a', integer, { physical: { name: 'x' } }),
          typed('b', integer, { physical: { name: 'x' } }),
          typed('c', integer, { physical: { name: 'X' } }),
        ]),
      ],
    });
    const second = fail(
      'duplicate-name',
      entityFile('t'),
      '/attributes/1',
      'attribute "b" of entity "t": column name "x" is already used by attribute "a"',
    );
    expect(issuesOf(model, 'postgresql')).toEqual([second]);
    expect(issuesOf(model, 'mysql')).toEqual([
      second,
      fail(
        'duplicate-name',
        entityFile('t'),
        '/attributes/2',
        'attribute "c" of entity "t": column name "X" is already used by attribute "a"',
      ),
    ]);
  });

  test('logical attributes are no columns: they clash with nothing', () => {
    const model = ddlModel({
      entities: [
        table('t', [
          typed('a', integer, { physical: { name: 'x' } }),
          typed('b', integer, { physical: { name: 'x' }, scope: 'logical' }),
        ]),
      ],
    });
    for (const dialect of DIALECTS)
      expect(issuesOf(model, dialect)).toEqual([]);
  });

  test('tables SELECT and select: duplicate-name in mysql at the later in the text; none in postgresql', () => {
    const model = ddlModel({
      entities: [
        named('b', { name: 'select' }),
        named('a', { name: 'SELECT' }),
      ],
    });
    expect(issuesOf(model, 'mysql')).toEqual([
      fail(
        'duplicate-name',
        entityFile('b'),
        '',
        'entity "b": name "select" is already used by entity "a"',
      ),
    ]);
    expect(issuesOf(model, 'postgresql')).toEqual([]);
  });

  test('an entity t without a physical name and another named t pass validation and clash in both dialects', () => {
    const model = ddlModel({
      entities: [named('t', {}), named('u', { name: 't' })],
    });
    expect(validateModel(model)).toEqual([]);
    for (const dialect of DIALECTS) {
      expect(issuesOf(model, dialect)).toEqual([
        warn(
          'physical-name-missing',
          entityFile('t'),
          '',
          'entity "t": no physical name; exported as "t"',
        ),
        fail(
          'duplicate-name',
          entityFile('u'),
          '',
          'entity "u": name "t" is already used by entity "t"',
        ),
      ]);
    }
  });

  test('two entities whose physical name is T are R11: one invalid-model, no duplicate-name', () => {
    const model = ddlModel({
      entities: [named('a', { name: 'T' }), named('b', { name: 'T' })],
    });
    for (const dialect of DIALECTS) {
      const issues = issuesOf(model, dialect);
      expect(issues).toHaveLength(1);
      expect(issues[0]!.code).toBe('invalid-model');
    }
  });

  test('the same names in two schemas do not clash; mysql folds the schema names, postgresql does not', () => {
    const apart = ddlModel({
      entities: [
        named('a', { name: 'T', schema: 'x' }),
        named('b', { name: 'T', schema: 'y' }),
      ],
    });
    for (const dialect of DIALECTS)
      expect(issuesOf(apart, dialect)).toEqual([]);
    const folded = ddlModel({
      entities: [
        named('a', { name: 'T', schema: 's' }),
        named('b', { name: 'T', schema: 'S' }),
      ],
    });
    expect(issuesOf(folded, 'postgresql')).toEqual([]);
    expect(issuesOf(folded, 'mysql')).toEqual([
      fail(
        'duplicate-name',
        entityFile('a'),
        '',
        'entity "a": name "T" is already used by entity "b"',
      ),
    ]);
  });

  test('inversion keys of the same name on two tables: an error in postgresql, none in mysql', () => {
    const ix = (): Partial<EntityData> => ({
      keys: [
        {
          id: 'ix',
          kind: 'inversion',
          attributes: ['c'],
          physical: { name: 'IX' },
        },
      ],
    });
    const model = ddlModel({
      entities: [
        named('a', { name: 'a' }, ix()),
        named('b', { name: 'b' }, ix()),
      ],
    });
    expect(issuesOf(model, 'postgresql')).toEqual([
      fail(
        'duplicate-name',
        entityFile('b'),
        '/keys/0',
        'key "ix" of entity "b": name "IX" is already used by key "ix" of entity "a"',
      ),
    ]);
    expect(issuesOf(model, 'mysql')).toEqual([]);
  });

  test('an alternate and an inversion key of one table with the same name: an error at the inversion', () => {
    const model = ddlModel({
      entities: [
        named(
          't',
          { name: 't' },
          {
            keys: [
              {
                id: 'ix',
                kind: 'inversion',
                attributes: ['c'],
                physical: { name: 'K' },
              },
              {
                id: 'ak',
                kind: 'alternate',
                attributes: ['c'],
                physical: { name: 'k' },
              },
            ],
          },
        ),
      ],
    });
    // The alternate key comes first in the text, whatever the order of the list.
    expect(issuesOf(model, 'mysql')).toEqual([
      fail(
        'duplicate-name',
        entityFile('t'),
        '/keys/0',
        'key "ix" of entity "t": name "K" is already used by key "ak" of entity "t"',
      ),
    ]);
    expect(issuesOf(model, 'postgresql')).toEqual([]);
  });

  test('two foreign keys of one name: mysql even on two tables, postgresql only on the same table', () => {
    const apart = children(['c', 'd'], {
      relationship: () => ({ physical: { name: 'F' } }),
    });
    expect(issuesOf(apart, 'mysql')).toEqual([
      fail(
        'duplicate-name',
        'relationships/rd.yaml',
        '',
        'relationship "rd": name "F" is already used by relationship "rc"',
      ),
    ]);
    expect(issuesOf(apart, 'postgresql')).toEqual([]);
    const together = ddlModel({
      entities: [
        table('p', [typed('id', integer, { nullable: false })], {
          keys: primaryKey('id'),
        }),
        table('c', [
          typed('p1', integer, {
            rolenamed: true,
            migratedFrom: migratedFrom('r1', 'id'),
          }),
          typed('p2', integer, {
            rolenamed: true,
            migratedFrom: migratedFrom('r2', 'id'),
          }),
        ]),
      ],
      relationships: [
        relationship('r2', 'p', 'c', { physical: { name: 'F' } }),
        relationship('r1', 'p', 'c', { physical: { name: 'f' } }),
      ],
    });
    expect(issuesOf(together, 'postgresql')).toEqual([]);
    expect(issuesOf(together, 'mysql')).toEqual([
      fail(
        'duplicate-name',
        'relationships/r1.yaml',
        '',
        'relationship "r1": name "f" is already used by relationship "r2"',
      ),
    ]);
    const same = ddlModel({
      entities: together.entities.map((item) => item.data as EntityData),
      relationships: [
        relationship('r2', 'p', 'c', { physical: { name: 'F' } }),
        relationship('r1', 'p', 'c', { physical: { name: 'F' } }),
      ],
    });
    for (const dialect of DIALECTS) {
      expect(issuesOf(same, dialect)).toEqual([
        fail(
          'duplicate-name',
          'relationships/r2.yaml',
          '',
          'relationship "r2": name "F" is already used by relationship "r1"',
        ),
      ]);
    }
  });

  test('mysql: a foreign key named as an inversion key of its child table clashes; of another table it does not', () => {
    const ix = {
      keys: [
        {
          id: 'ix',
          kind: 'inversion' as const,
          attributes: ['pid'],
          physical: { name: 'F' },
        },
      ],
    };
    const own = children(['c'], {
      child: () => ix,
      relationship: () => ({ physical: { name: 'F' } }),
    });
    expect(issuesOf(own, 'mysql')).toEqual([
      fail(
        'duplicate-name',
        'relationships/rc.yaml',
        '',
        'relationship "rc": name "F" is already used by key "ix" of entity "c"',
      ),
    ]);
    expect(issuesOf(own, 'postgresql')).toEqual([]);
    const other = children(['c', 'd'], {
      child: (id) => (id === 'd' ? ix : {}),
      relationship: (id) => (id === 'c' ? { physical: { name: 'F' } } : {}),
    });
    expect(issuesOf(other, 'mysql')).toEqual([]);
  });

  test('postgresql: a table named as a key of another table of its schema clashes', () => {
    const model = ddlModel({
      entities: [
        table('a', [typed('c', integer, { nullable: false })], {
          keys: [
            {
              id: 'pk',
              kind: 'primary',
              attributes: ['c'],
              physical: { name: 'b' },
            },
          ],
        }),
        named('b', { name: 'b' }),
      ],
    });
    expect(issuesOf(model, 'postgresql')).toEqual([
      fail(
        'duplicate-name',
        entityFile('b'),
        '',
        'entity "b": name "b" is already used by key "pk" of entity "a"',
      ),
    ]);
    expect(issuesOf(model, 'mysql')).toEqual([]);
  });

  test('a made name clashes like a written one: the primary key of t and a table t_pk in postgresql', () => {
    const model = ddlModel({
      entities: [
        table('t', [typed('c', integer, { nullable: false })], {
          keys: primaryKey('c'),
        }),
        named('u', { name: 't_pk' }),
      ],
    });
    expect(issuesOf(model, 'postgresql')).toEqual([
      fail(
        'duplicate-name',
        entityFile('u'),
        '',
        'entity "u": name "t_pk" is already used by key "pk" of entity "t"',
      ),
    ]);
    expect(issuesOf(model, 'mysql')).toEqual([]);
  });

  test('a subtype member clashes with a relationship of its child table by its made name', () => {
    const model = ddlModel({
      entities: [
        table('p', [typed('id', integer, { nullable: false })], {
          keys: primaryKey('id'),
        }),
        table(
          's',
          [
            typed('id', integer, {
              nullable: false,
              migratedFrom: migratedFrom('m', 'id'),
            }),
            typed('pid', integer, {
              rolenamed: true,
              migratedFrom: migratedFrom('r', 'id'),
            }),
          ],
          { keys: primaryKey('id') },
        ),
      ],
      relationships: [
        relationship('r', 'p', 's', { physical: { name: 's_m' } }),
      ],
      subtypes: [
        { id: 'st', supertype: 'p', members: [{ id: 'm', entity: 's' }] },
      ],
    });
    // FR-07: same child table and name, so the link id orders them: m before r.
    for (const dialect of DIALECTS) {
      expect(issuesOf(model, dialect)).toEqual([
        fail(
          'duplicate-name',
          'relationships/r.yaml',
          '',
          'relationship "r": name "s_m" is already used by subtype member "m"',
        ),
      ]);
    }
  });

  test('D-05 Q3: a foreign key that is not written for a logical pair still has its name checked and clashes', () => {
    const model = ddlModel({
      entities: [
        table('p', [typed('id', integer, { nullable: false })], {
          keys: primaryKey('id'),
        }),
        table('c', [
          typed('cid', integer),
          typed('pid', integer, {
            rolenamed: true,
            scope: 'logical',
            migratedFrom: migratedFrom('rc', 'id'),
          }),
        ]),
        table('d', [
          typed('pid', integer, {
            rolenamed: true,
            migratedFrom: migratedFrom('rd', 'id'),
          }),
        ]),
      ],
      relationships: [
        relationship('rc', 'p', 'c', {
          physical: { name: `F${'f'.repeat(64)}` },
        }),
        relationship('rd', 'p', 'd', {
          physical: { name: `F${'f'.repeat(64)}` },
        }),
      ],
    });
    const long = `F${'f'.repeat(49)}…`;
    const notPhysical = fail(
      'foreign-key-not-physical',
      'relationships/rc.yaml',
      '',
      'relationship "rc": attribute "c.pid" is logical only, so the foreign key has no column for "p.id"',
    );
    expect(issuesOf(model, 'mysql')).toEqual([
      notPhysical,
      fail(
        'identifier-too-long',
        'relationships/rc.yaml',
        '',
        `relationship "rc": name "${long}" is 65 characters long; mysql allows 64`,
      ),
      fail(
        'duplicate-name',
        'relationships/rd.yaml',
        '',
        `relationship "rd": name "${long}" is already used by relationship "rc"`,
      ),
      fail(
        'identifier-too-long',
        'relationships/rd.yaml',
        '',
        `relationship "rd": name "${long}" is 65 characters long; mysql allows 64`,
      ),
    ]);
  });

  test('a link whose referenced key is logical has no foreign key: its name is not checked and clashes with nothing', () => {
    const model = children(['c', 'd'], {
      parent: {
        keys: [
          { id: 'pk', kind: 'primary', attributes: ['id'], scope: 'logical' },
        ],
      },
      relationship: () => ({ physical: { name: 'F' } }),
    });
    expect(issuesOf(model, 'mysql')).toEqual(
      ['c', 'd'].map((id) =>
        fail(
          'foreign-key-not-physical',
          `relationships/r${id}.yaml`,
          '',
          `relationship "r${id}": key "pk" of entity "p" is logical only, so there is nothing to reference`,
        ),
      ),
    );
  });

  test('a table of no columns still takes part in the name checks', () => {
    const model = ddlModel({
      entities: [
        table('a', [], { physical: { name: 'T' } }),
        named('b', { name: 't' }),
      ],
    });
    expect(issuesOf(model, 'mysql')).toEqual([
      fail(
        'no-columns',
        entityFile('a'),
        '',
        'entity "a": no physical attributes; the export does not write a table without columns',
      ),
      fail(
        'duplicate-name',
        entityFile('b'),
        '',
        'entity "b": name "t" is already used by entity "a"',
      ),
    ]);
  });
});

describe('키와 이름: 여러 묶음', () => {
  test('mysql: an inversion key f of B and the relationships of A and B both named f: one duplicate-name, at the relationship of B, naming the index', () => {
    const model = ddlModel({
      entities: [
        table('p', [typed('id', integer, { nullable: false })], {
          keys: primaryKey('id'),
          physical: { name: 'P' },
        }),
        table(
          'a',
          [
            typed('pid', integer, {
              rolenamed: true,
              migratedFrom: migratedFrom('ra', 'id'),
            }),
          ],
          { physical: { name: 'A' } },
        ),
        table(
          'b',
          [
            typed('pid', integer, {
              rolenamed: true,
              migratedFrom: migratedFrom('rb', 'id'),
            }),
          ],
          {
            physical: { name: 'B' },
            keys: [
              {
                id: 'k',
                kind: 'inversion',
                attributes: ['pid'],
                physical: { name: 'f' },
              },
            ],
          },
        ),
      ],
      relationships: [
        relationship('ra', 'p', 'a', { physical: { name: 'f' } }),
        relationship('rb', 'p', 'b', { physical: { name: 'f' } }),
      ],
    });
    expect(issuesOf(model, 'mysql')).toEqual([
      fail(
        'duplicate-name',
        'relationships/rb.yaml',
        '',
        'relationship "rb": name "f" is already used by key "k" of entity "b"',
      ),
    ]);
    expect(issuesOf(model, 'postgresql')).toEqual([]);
  });

  test('mysql: a foreign key that clashes in one group is still in its other groups', () => {
    const child = (id: string, link: string, extra: Partial<EntityData> = {}) =>
      table(
        id,
        [
          typed('pid', integer, {
            rolenamed: true,
            migratedFrom: migratedFrom(link, 'id'),
          }),
        ],
        { physical: { name: id.toUpperCase() }, ...extra },
      );
    const model = ddlModel({
      entities: [
        table('p', [typed('id', integer, { nullable: false })], {
          keys: primaryKey('id'),
          physical: { name: 'P' },
        }),
        child('b', 'rb', {
          keys: [
            {
              id: 'k',
              kind: 'inversion',
              attributes: ['pid'],
              physical: { name: 'f' },
            },
          ],
        }),
        child('c', 'rc'),
      ],
      relationships: [
        relationship('rb', 'p', 'b', { physical: { name: 'f' } }),
        relationship('rc', 'p', 'c', { physical: { name: 'f' } }),
      ],
    });
    expect(issuesOf(model, 'mysql')).toEqual([
      fail(
        'duplicate-name',
        'relationships/rb.yaml',
        '',
        'relationship "rb": name "f" is already used by key "k" of entity "b"',
      ),
      fail(
        'duplicate-name',
        'relationships/rc.yaml',
        '',
        'relationship "rc": name "f" is already used by relationship "rb"',
      ),
    ]);
  });

  test('postgresql: a primary key and an alternate key of one table with the same name: one duplicate-name', () => {
    const model = ddlModel({
      entities: [
        table('t', [typed('c', integer, { nullable: false })], {
          keys: [
            {
              id: 'pk',
              kind: 'primary',
              attributes: ['c'],
              physical: { name: 'K' },
            },
            {
              id: 'ak',
              kind: 'alternate',
              attributes: ['c'],
              physical: { name: 'K' },
            },
          ],
        }),
      ],
    });
    expect(issuesOf(model, 'postgresql')).toEqual([
      fail(
        'duplicate-name',
        entityFile('t'),
        '/keys/1',
        'key "ak" of entity "t": name "K" is already used by key "pk" of entity "t"',
      ),
    ]);
    expect(issuesOf(model, 'mysql')).toEqual([]);
  });

  test('the one named is the first in the text, whichever group finds it first', () => {
    // mysql: the foreign key of b clashes with the foreign key of a (a schema group) and the index of b (a table group).
    const model = ddlModel({
      entities: [
        table('p', [typed('id', integer, { nullable: false })], {
          keys: primaryKey('id'),
          physical: { name: 'P' },
        }),
        table(
          'a',
          [
            typed('pid', integer, {
              rolenamed: true,
              migratedFrom: migratedFrom('ra', 'id'),
            }),
          ],
          {
            physical: { name: 'A' },
            keys: [
              {
                id: 'k',
                kind: 'inversion',
                attributes: ['pid'],
                physical: { name: 'x' },
              },
            ],
          },
        ),
        table(
          'b',
          [
            typed('pid', integer, {
              rolenamed: true,
              migratedFrom: migratedFrom('rb', 'id'),
            }),
          ],
          {
            physical: { name: 'B' },
            keys: [
              {
                id: 'k',
                kind: 'alternate',
                attributes: ['pid'],
                physical: { name: 'F' },
              },
            ],
          },
        ),
      ],
      relationships: [
        relationship('ra', 'p', 'a', { physical: { name: 'f' } }),
        relationship('rb', 'p', 'b', { physical: { name: 'F' } }),
      ],
    });
    expect(issuesOf(model, 'mysql')).toEqual([
      fail(
        'duplicate-name',
        'relationships/rb.yaml',
        '',
        'relationship "rb": name "F" is already used by key "k" of entity "b"',
      ),
    ]);
  });
});

describe('키와 이름: 스키마의 모호함', () => {
  test('T without a schema and public.T: no error, one ambiguous-schema at the one without', () => {
    const model = ddlModel({
      entities: [
        named('v', { name: 'T', schema: 'public' }),
        named('u', { name: 'T' }),
      ],
    });
    for (const dialect of DIALECTS) {
      const result = exportDdl(model, ddlDialects[dialect]);
      expect(result.issues).toEqual([
        warn(
          'ambiguous-schema',
          entityFile('u'),
          '',
          'entity "u": name "T" is also used by entity "v" in schema "public"; they clash if "public" is the default schema of the connection',
        ),
      ]);
      expect(result.text).not.toBe('');
    }
  });

  test('with a primary key without a name on both, postgresql warns twice: the made name T_pk is also in the schema', () => {
    const pk = (id: string): EntityData =>
      table(id, [typed('c', integer, { nullable: false })], {
        physical: id === 'v' ? { name: 'T', schema: 'public' } : { name: 'T' },
        keys: primaryKey('c'),
      });
    const model = ddlModel({ entities: [pk('u'), pk('v')] });
    const tableWarning = warn(
      'ambiguous-schema',
      entityFile('u'),
      '',
      'entity "u": name "T" is also used by entity "v" in schema "public"; they clash if "public" is the default schema of the connection',
    );
    expect(issuesOf(model, 'postgresql')).toEqual([
      tableWarning,
      warn(
        'ambiguous-schema',
        entityFile('u'),
        '/keys/0',
        'key "pk" of entity "u": name "T_pk" is also used by key "pk" of entity "v" in schema "public"; they clash if "public" is the default schema of the connection',
      ),
    ]);
    expect(issuesOf(model, 'mysql')).toEqual([tableWarning]);
  });

  test('postgresql: the primary key X of T without a schema and a table public.X: a warning at the key; none in mysql', () => {
    const model = ddlModel({
      entities: [
        table('u', [typed('c', integer, { nullable: false })], {
          physical: { name: 'T' },
          keys: [
            {
              id: 'pk',
              kind: 'primary',
              attributes: ['c'],
              physical: { name: 'X' },
            },
          ],
        }),
        named('x', { name: 'X', schema: 'public' }),
      ],
    });
    expect(issuesOf(model, 'postgresql')).toEqual([
      warn(
        'ambiguous-schema',
        entityFile('u'),
        '/keys/0',
        'key "pk" of entity "u": name "X" is also used by entity "x" in schema "public"; they clash if "public" is the default schema of the connection',
      ),
    ]);
    expect(issuesOf(model, 'mysql')).toEqual([]);
  });

  test('mysql: foreign keys of one name on a table without a schema and on one of s: a warning at the one without', () => {
    const model = children(['c', 'd'], {
      child: (id) =>
        id === 'd' ? { physical: { name: 'd', schema: 's' } } : {},
      relationship: () => ({ physical: { name: 'f' } }),
    });
    expect(issuesOf(model, 'mysql')).toEqual([
      warn(
        'ambiguous-schema',
        'relationships/rc.yaml',
        '',
        'relationship "rc": name "f" is also used by relationship "rd" in schema "s"; they clash if "s" is the default schema of the connection',
      ),
    ]);
    expect(issuesOf(model, 'postgresql')).toEqual([]);
  });

  test('the one named is the first in the text: of schema a before b', () => {
    const model = ddlModel({
      entities: [
        named('v', { name: 'T', schema: 'b' }),
        named('w', { name: 'T', schema: 'a' }),
        named('u', { name: 't' }),
      ],
    });
    expect(issuesOf(model, 'mysql')).toEqual([
      warn(
        'ambiguous-schema',
        entityFile('u'),
        '',
        'entity "u": name "t" is also used by entity "w" in schema "a"; they clash if "a" is the default schema of the connection',
      ),
    ]);
    expect(issuesOf(model, 'postgresql')).toEqual([]);
  });

  test('every object without a schema warns: two tables without a schema that clash with each other and with s.T', () => {
    const model = ddlModel({
      entities: [
        named('a', { name: 'T' }),
        named('b', { name: 't' }),
        named('c', { name: 'T', schema: 's' }),
      ],
    });
    const ambiguous = (id: string, name: string) =>
      warn(
        'ambiguous-schema',
        entityFile(id),
        '',
        `entity "${id}": name "${name}" is also used by entity "c" in schema "s"; they clash if "s" is the default schema of the connection`,
      );
    expect(issuesOf(model, 'mysql')).toEqual([
      ambiguous('a', 'T'),
      ambiguous('b', 't'),
      fail(
        'duplicate-name',
        entityFile('b'),
        '',
        'entity "b": name "t" is already used by entity "a"',
      ),
    ]);
    expect(issuesOf(model, 'postgresql')).toEqual([ambiguous('a', 'T')]);
  });

  test('D-05 Q2: a linked table is neither checked nor named: CUSTOMER without a schema and the linked ext.CUSTOMER', () => {
    const model = ddlModel({
      schemas: [{ name: 'ext', role: 'linked' }],
      entities: [
        table('ext_customer', [typed('id', integer, { nullable: false })], {
          physical: { name: 'CUSTOMER', schema: 'ext' },
          keys: primaryKey('id'),
        }),
        named('customer', { name: 'CUSTOMER' }),
        table(
          'orders',
          [
            typed('cid', integer, {
              rolenamed: true,
              migratedFrom: migratedFrom('r', 'id'),
            }),
          ],
          {
            physical: { name: 'ORDERS' },
          },
        ),
      ],
      relationships: [
        relationship('r', 'ext_customer', 'orders', {
          physical: { name: 'CUSTOMER' },
        }),
      ],
    });
    expect(validateModel(model)).toEqual([]);
    for (const dialect of DIALECTS) {
      const result = exportDdl(model, ddlDialects[dialect]);
      expect(result.issues).toEqual([]);
      expect(result.text).toContain('CUSTOMER');
    }
  });
});

describe('키와 이름: 길이', () => {
  test.each([
    [63, 'postgresql', undefined],
    [63, 'mysql', undefined],
    [64, 'postgresql', '64 bytes long; postgresql allows 63'],
    [64, 'mysql', undefined],
    [65, 'postgresql', '65 bytes long; postgresql allows 63'],
    [65, 'mysql', '65 characters long; mysql allows 64'],
  ] as const)('an ASCII column name of %i in %s', (length, dialect, tail) => {
    const issues = issuesOf(columnNamed('a'.repeat(length)), dialect);
    expect(issues).toEqual(
      tail === undefined
        ? []
        : [
            fail(
              'identifier-too-long',
              entityFile('t'),
              '/attributes/0',
              `attribute "c" of entity "t": name "${A50}…" is ${tail}`,
            ),
          ],
    );
  });

  test('postgresql: a lone surrogate counts 3 bytes, so 61 ASCII and one is 64', () => {
    const name = `${'a'.repeat(61)}\ud800`;
    const model = ddlModel({
      entities: [table('t', [typed('c', integer)], { physical: { name } })],
    });
    expect(issuesOf(model, 'postgresql')).toEqual([
      fail(
        'identifier-too-long',
        entityFile('t'),
        '',
        `entity "t": name "${A50}…" is 64 bytes long; postgresql allows 63`,
      ),
      fail(
        'unencodable-text',
        entityFile('t'),
        '/physical/name',
        'entity "t": physical/name holds a character that cannot be written to DDL',
      ),
    ]);
  });

  test('a Hangul name of 21 passes postgresql, of 22 is 66 bytes; mysql takes both', () => {
    expect(issuesOf(columnNamed('가'.repeat(21)), 'postgresql')).toEqual([]);
    expect(issuesOf(columnNamed('가'.repeat(22)), 'postgresql')).toEqual([
      fail(
        'identifier-too-long',
        entityFile('t'),
        '/attributes/0',
        `attribute "c" of entity "t": name "${'가'.repeat(22)}" is 66 bytes long; postgresql allows 63`,
      ),
    ]);
    expect(issuesOf(columnNamed('가'.repeat(64)), 'mysql')).toEqual([]);
  });

  test('a table name of 61 and a primary key without a name: the made name is 64 bytes in postgresql; mysql has no problem', () => {
    const name = 'T'.repeat(61);
    const model = ddlModel({
      entities: [
        table('t', [typed('c', integer, { nullable: false })], {
          physical: { name },
          keys: primaryKey('c'),
        }),
      ],
    });
    expect(issuesOf(model, 'postgresql')).toEqual([
      fail(
        'identifier-too-long',
        entityFile('t'),
        '/keys/0',
        `key "pk" of entity "t": name "${'T'.repeat(50)}…" is 64 bytes long; postgresql allows 63; it is made of the table name and the id: give it a physical name`,
      ),
    ]);
    expect(issuesOf(model, 'mysql')).toEqual([]);
  });

  test('a table name of one letter and a subtype member id of 63: the made name of 65 is an error in both', () => {
    const member = `m${'x'.repeat(62)}`;
    const model = ddlModel({
      entities: [
        table('p', [typed('id', integer, { nullable: false })], {
          keys: primaryKey('id'),
        }),
        table(
          's',
          [
            typed('id', integer, {
              nullable: false,
              migratedFrom: migratedFrom(member, 'id'),
            }),
          ],
          { keys: primaryKey('id') },
        ),
      ],
      subtypes: [
        { id: 'st', supertype: 'p', members: [{ id: member, entity: 's' }] },
      ],
    });
    const made = `s_m${'x'.repeat(47)}…`;
    const cited = `m${'x'.repeat(49)}…`;
    expect(issuesOf(model, 'postgresql')).toEqual([
      fail(
        'identifier-too-long',
        'subtypes/st.yaml',
        '/members/0',
        `subtype member "${cited}": name "${made}" is 65 bytes long; postgresql allows 63; it is made of the table name and the member id, and a member has no physical name`,
      ),
    ]);
    expect(issuesOf(model, 'mysql')).toEqual([
      fail(
        'identifier-too-long',
        'subtypes/st.yaml',
        '/members/0',
        `subtype member "${cited}": name "${made}" is 65 characters long; mysql allows 64; it is made of the table name and the member id, and a member has no physical name`,
      ),
    ]);
  });

  test('a relationship without a name: the made name of 65 is an error in both, made of the table name and the id', () => {
    const id = `r${'x'.repeat(62)}`;
    const model = ddlModel({
      entities: [
        table('p', [typed('id', integer, { nullable: false })], {
          keys: primaryKey('id'),
        }),
        table('c', [
          typed('pid', integer, {
            rolenamed: true,
            migratedFrom: migratedFrom(id, 'id'),
          }),
        ]),
      ],
      relationships: [relationship(id, 'p', 'c')],
    });
    const cited = `r${'x'.repeat(49)}…`;
    const made = `c_r${'x'.repeat(47)}…`;
    for (const [dialect, tail] of [
      ['postgresql', '65 bytes long; postgresql allows 63'],
      ['mysql', '65 characters long; mysql allows 64'],
    ] as const) {
      expect(issuesOf(model, dialect)).toEqual([
        fail(
          'identifier-too-long',
          `relationships/${id}.yaml`,
          '',
          `relationship "${cited}": name "${made}" is ${tail}; it is made of the table name and the id: give it a physical name`,
        ),
      ]);
    }
  });

  test('a written key name over the limit has no tail; a written relationship name neither', () => {
    const model = children(['c'], {
      child: () => ({
        keys: [
          {
            id: 'ak',
            kind: 'alternate',
            attributes: ['pid'],
            physical: { name: 'k'.repeat(64) },
          },
        ],
      }),
      relationship: () => ({ physical: { name: 'r'.repeat(64) } }),
    });
    expect(issuesOf(model, 'postgresql')).toEqual([
      fail(
        'identifier-too-long',
        entityFile('c'),
        '/keys/0',
        `key "ak" of entity "c": name "${'k'.repeat(50)}…" is 64 bytes long; postgresql allows 63`,
      ),
      fail(
        'identifier-too-long',
        'relationships/rc.yaml',
        '',
        `relationship "rc": name "${'r'.repeat(50)}…" is 64 bytes long; postgresql allows 63`,
      ),
    ]);
  });

  test('a table name over the limit is at the entity; mysql checks a made index name but no primary key name', () => {
    const name = 'T'.repeat(62);
    const model = ddlModel({
      entities: [
        table('t', [typed('c', integer, { nullable: false })], {
          physical: { name: `${name}TTT` },
          keys: [
            ...primaryKey('c')!,
            { id: 'ix', kind: 'inversion', attributes: ['c'] },
          ],
        }),
      ],
    });
    const cited = `${'T'.repeat(50)}…`;
    expect(issuesOf(model, 'mysql')).toEqual([
      fail(
        'identifier-too-long',
        entityFile('t'),
        '',
        `entity "t": name "${cited}" is 65 characters long; mysql allows 64`,
      ),
      fail(
        'identifier-too-long',
        entityFile('t'),
        '/keys/1',
        `key "ix" of entity "t": name "${cited}" is 68 characters long; mysql allows 64; it is made of the table name and the id: give it a physical name`,
      ),
    ]);
  });

  test('a schema name over the limit written by two entities: one error for each, at its /physical/schema', () => {
    const schema = 's'.repeat(65);
    const model = ddlModel({
      entities: [
        named('a', { name: 'a', schema }),
        named('b', { name: 'b', schema }),
      ],
    });
    const cited = `${'s'.repeat(50)}…`;
    for (const [dialect, tail] of [
      ['postgresql', '65 bytes long; postgresql allows 63'],
      ['mysql', '65 characters long; mysql allows 64'],
    ] as const) {
      expect(issuesOf(model, dialect)).toEqual(
        ['a', 'b'].map((id) =>
          fail(
            'identifier-too-long',
            entityFile(id),
            '/physical/schema',
            `entity "${id}": name "${cited}" is ${tail}`,
          ),
        ),
      );
    }
  });

  test('a referenced linked table: its schema name, table name and referenced column name are checked', () => {
    const long = 'L'.repeat(65);
    const model = children(['c'], {
      schemas: [{ name: long, role: 'linked' }],
      parent: {
        physical: { name: long, schema: long },
        attributes: [
          typed('id', integer, { nullable: false, physical: { name: long } }),
        ],
      },
    });
    const cited = `${'L'.repeat(50)}…`;
    for (const [dialect, tail] of [
      ['postgresql', '65 bytes long; postgresql allows 63'],
      ['mysql', '65 characters long; mysql allows 64'],
    ] as const) {
      expect(issuesOf(model, dialect)).toEqual([
        fail(
          'identifier-too-long',
          entityFile('p'),
          '',
          `entity "p": name "${cited}" is ${tail}`,
        ),
        fail(
          'identifier-too-long',
          entityFile('p'),
          '/attributes/0',
          `attribute "id" of entity "p": name "${cited}" is ${tail}`,
        ),
        fail(
          'identifier-too-long',
          entityFile('p'),
          '/physical/schema',
          `entity "p": name "${cited}" is ${tail}`,
        ),
      ]);
    }
  });

  test('a linked table that no foreign key references is not read', () => {
    const long = 'L'.repeat(65);
    const model = ddlModel({
      schemas: [{ name: long, role: 'linked' }],
      entities: [named('p', { name: long, schema: long }, {}, long)],
    });
    for (const dialect of DIALECTS)
      expect(issuesOf(model, dialect)).toEqual([]);
  });
});

describe('키와 이름: 글자', () => {
  test.each(['tableoid', 'xmin', 'cmin', 'xmax', 'cmax', 'ctid'])(
    'postgresql: the column name %s is a system column name; mysql takes it',
    (name) => {
      expect(issuesOf(columnNamed(name), 'postgresql')).toEqual([
        fail(
          'identifier-not-allowed',
          entityFile('t'),
          '/attributes/0',
          `attribute "c" of entity "t": postgresql does not allow the name "${name}": it is a system column name`,
        ),
      ]);
      expect(issuesOf(columnNamed(name), 'mysql')).toEqual([]);
    },
  );

  test('postgresql: CTID as a column, ctid as a table, a schema or a key name pass', () => {
    expect(issuesOf(columnNamed('CTID'), 'postgresql')).toEqual([]);
    const model = ddlModel({
      entities: [
        named(
          't',
          { name: 'ctid', schema: 'xmin' },
          {
            keys: [
              {
                id: 'ak',
                kind: 'alternate',
                attributes: ['c'],
                physical: { name: 'cmin' },
              },
            ],
          },
        ),
      ],
    });
    expect(issuesOf(model, 'postgresql')).toEqual([]);
  });

  const BMP = 'has a character outside the Basic Multilingual Plane';

  /** The names a case of the character table gives; the rest are plain. */
  type Names = Partial<Record<'table' | 'column' | 'schema' | 'key', string>>;

  test.each<[string, Names, string, ...string[]]>([
    ['a table name', { table: '😀' }, '', 'entity "t"'],
    [
      'a column name',
      { column: '😀' },
      '/attributes/0',
      'attribute "c" of entity "t"',
    ],
    ['a schema name', { schema: 'x😀' }, '/physical/schema', 'entity "t"'],
    [
      'an alternate key name',
      { key: '😀' },
      '/keys/0',
      'key "ak" of entity "t"',
    ],
  ])(
    'mysql: %s outside the Basic Multilingual Plane; postgresql takes it',
    (_, names, path, object) => {
      const model = ddlModel({
        entities: [
          named(
            't',
            names.schema === undefined
              ? { name: names.table ?? 't' }
              : { name: 't', schema: names.schema },
            names.key === undefined
              ? {}
              : {
                  keys: [
                    {
                      id: 'ak',
                      kind: 'alternate',
                      attributes: ['c'],
                      physical: { name: names.key },
                    },
                  ],
                },
            names.column ?? 'c',
          ),
        ],
      });
      const name = names.table ?? names.column ?? names.schema ?? names.key;
      expect(issuesOf(model, 'mysql')).toEqual([
        fail(
          'identifier-not-allowed',
          entityFile('t'),
          path,
          `${object}: mysql does not allow the name "${name}": it ${BMP}`,
        ),
      ]);
      expect(issuesOf(model, 'postgresql')).toEqual([]);
    },
  );

  test('mysql: a relationship name outside the Basic Multilingual Plane', () => {
    const model = children(['c'], {
      relationship: () => ({ physical: { name: '𝔣' } }),
    });
    expect(issuesOf(model, 'mysql')).toEqual([
      fail(
        'identifier-not-allowed',
        'relationships/rc.yaml',
        '',
        `relationship "rc": mysql does not allow the name "𝔣": it ${BMP}`,
      ),
    ]);
  });

  test.each<[string, Names, string, ...string[]]>([
    [
      'a column name',
      { column: 'x ' },
      '/attributes/0',
      'attribute "c" of entity "t"',
      'x ',
    ],
    ['a table name', { table: 't ' }, '', 'entity "t"', 't '],
    ['a schema name', { schema: 's ' }, '/physical/schema', 'entity "t"', 's '],
  ])('mysql: %s that ends with a space', (_, names, path, object, name) => {
    const model = ddlModel({
      entities: [
        named(
          't',
          names.schema === undefined
            ? { name: names.table ?? 't' }
            : { name: 't', schema: names.schema },
          {},
          names.column ?? 'c',
        ),
      ],
    });
    expect(issuesOf(model, 'mysql')).toEqual([
      fail(
        'identifier-not-allowed',
        entityFile('t'),
        path,
        `${object}: mysql does not allow the name "${name}": it ends with a space`,
      ),
    ]);
    expect(issuesOf(model, 'postgresql')).toEqual([]);
  });

  test('mysql: a schema name that ends with a space, written by two entities: one error for each', () => {
    const model = ddlModel({
      entities: [
        named('a', { name: 'a', schema: 's ' }),
        named('b', { name: 'b', schema: 's ' }),
      ],
    });
    expect(issuesOf(model, 'mysql')).toEqual(
      ['a', 'b'].map((id) =>
        fail(
          'identifier-not-allowed',
          entityFile(id),
          '/physical/schema',
          `entity "${id}": mysql does not allow the name "s ": it ends with a space`,
        ),
      ),
    );
  });

  test('mysql: a name that starts with a space, and a key name that ends with one, pass', () => {
    const model = ddlModel({
      entities: [
        named(
          't',
          { name: ' t', schema: ' s' },
          {
            keys: [
              {
                id: 'ix',
                kind: 'inversion',
                attributes: ['c'],
                physical: { name: 'i ' },
              },
            ],
          },
          ' c',
        ),
      ],
    });
    expect(issuesOf(model, 'mysql')).toEqual([]);
  });

  test('mysql: an inversion key, an alternate key and a relationship named primary in any case are reserved', () => {
    const model = children(['c'], {
      child: () => ({
        keys: [
          {
            id: 'ix',
            kind: 'inversion',
            attributes: ['pid'],
            physical: { name: 'Primary' },
          },
          {
            id: 'ak',
            kind: 'alternate',
            attributes: ['pid'],
            physical: { name: 'PRIMARY' },
          },
        ],
      }),
      relationship: () => ({ physical: { name: 'primary' } }),
    });
    const reserved = (
      file: string,
      path: string,
      object: string,
      name: string,
    ) =>
      fail(
        'identifier-not-allowed',
        file,
        path,
        `${object}: mysql does not allow the name "${name}": it is reserved for the primary key`,
      );
    const issues = issuesOf(model, 'mysql');
    expect(
      issues.filter((one) => one.code === 'identifier-not-allowed'),
    ).toEqual([
      reserved(entityFile('c'), '/keys/0', 'key "ix" of entity "c"', 'Primary'),
      reserved(entityFile('c'), '/keys/1', 'key "ak" of entity "c"', 'PRIMARY'),
      reserved('relationships/rc.yaml', '', 'relationship "rc"', 'primary'),
    ]);
    expect(
      issuesOf(model, 'postgresql').filter(
        (one) => one.code === 'identifier-not-allowed',
      ),
    ).toEqual([]);
  });

  test('mysql: a column or a table named PRIMARY, and a primary key named primary or 😀, pass', () => {
    const model = ddlModel({
      entities: [
        table(
          't',
          [
            typed('c', integer, {
              nullable: false,
              physical: { name: 'PRIMARY' },
            }),
          ],
          {
            physical: { name: 'primary' },
            keys: [
              {
                id: 'pk',
                kind: 'primary',
                attributes: ['c'],
                physical: { name: '😀' },
              },
            ],
          },
        ),
        table('u', [typed('c', integer, { nullable: false })], {
          keys: [
            {
              id: 'pk',
              kind: 'primary',
              attributes: ['c'],
              physical: { name: 'primary' },
            },
          ],
        }),
      ],
    });
    expect(issuesOf(model, 'mysql')).toEqual([]);
  });

  test('D-05 Q1: mysql: a name outside the Basic Multilingual Plane that also ends with a space has the first reason', () => {
    expect(issuesOf(columnNamed('😀 '), 'mysql')).toEqual([
      fail(
        'identifier-not-allowed',
        entityFile('t'),
        '/attributes/0',
        `attribute "c" of entity "t": mysql does not allow the name "😀 ": it ${BMP}`,
      ),
    ]);
  });

  test('a name both too long and not allowed has both errors', () => {
    const name = `😀${'a'.repeat(64)}`;
    expect(issuesOf(columnNamed(name), 'mysql')).toEqual([
      fail(
        'identifier-not-allowed',
        entityFile('t'),
        '/attributes/0',
        `attribute "c" of entity "t": mysql does not allow the name "😀${'a'.repeat(49)}…": it ${BMP}`,
      ),
      fail(
        'identifier-too-long',
        entityFile('t'),
        '/attributes/0',
        `attribute "c" of entity "t": name "😀${'a'.repeat(49)}…" is 65 characters long; mysql allows 64`,
      ),
    ]);
  });

  test('postgresql: a referenced column of a linked table named ctid is not allowed', () => {
    const model = children(['c'], {
      schemas: [{ name: 'ext', role: 'linked' }],
      parent: {
        physical: { name: 'p', schema: 'ext' },
        attributes: [
          typed('id', integer, { nullable: false, physical: { name: 'ctid' } }),
        ],
      },
    });
    expect(issuesOf(model, 'postgresql')).toEqual([
      fail(
        'identifier-not-allowed',
        entityFile('p'),
        '/attributes/0',
        'attribute "id" of entity "p": postgresql does not allow the name "ctid": it is a system column name',
      ),
    ]);
  });
});
