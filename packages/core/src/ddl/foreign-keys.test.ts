import { describe, expect, test } from 'vitest';
import type {
  AttributeData,
  DataType,
  EntityData,
  Model,
  RelationshipData,
  SubtypeData,
} from '../model/types.js';
import { validateModel } from '../validate/index.js';
import {
  column,
  ddlModel,
  migratedFrom,
  primaryKey,
  relationship,
  table,
  typed,
} from '../testing/ddl/models.js';
import { cachedExampleFiles, loadFiles } from '../testing/editing.js';
import { replaceOnce } from '../testing/example.js';
import { ddlDialects } from './dialects/index.js';
import { exportDdl } from './export.js';
import type { DdlDialect, DdlIssue, DdlTable } from './types.js';

const DIALECTS = ['postgresql', 'mysql'] as const;
type Dialect = (typeof DIALECTS)[number];
const integer = { base: 'integer' } as const;
const QUOTES: Record<Dialect, string> = { postgresql: '"', mysql: '`' };

/** `name` quoted as the built-in dialect `dialect` quotes it. */
const q = (dialect: Dialect, name: string): string =>
  `${QUOTES[dialect]}${name}${QUOTES[dialect]}`;

/** The statements of the text that add a foreign key, without their `;`. */
const foreignKeys = (text: string): string[] =>
  text
    .split('\n\n')
    .filter((block) => block.startsWith('ALTER TABLE '))
    .map((block) => block.replace(/;\n?$/, ''));

/** The names after `ADD CONSTRAINT`, in the order of the text. */
const constraintNames = (text: string): string[] =>
  text
    .split('\n')
    .filter((line) => line.startsWith('  ADD CONSTRAINT '))
    .map((line) =>
      line.slice('  ADD CONSTRAINT '.length, line.indexOf(' FOREIGN KEY ')),
    );

/** A foreign key statement of a built-in dialect, as FR-09 writes it. */
function statement(
  dialect: Dialect,
  child: string,
  name: string,
  columns: string[],
  parent: string,
  referenced: string[],
  ...actions: string[]
): string {
  const list = (names: string[]) =>
    names.map((one) => q(dialect, one)).join(', ');
  return [
    `ALTER TABLE ${child}`,
    `  ADD CONSTRAINT ${q(dialect, name)} FOREIGN KEY (${list(columns)})`,
    `  REFERENCES ${parent} (${list(referenced)})`,
    ...actions.map((action) => `  ${action}`),
  ].join('\n');
}

const error = (
  code: DdlIssue['code'],
  file: string,
  path: string,
  message: string,
): DdlIssue => ({ code, severity: 'error', file, path, message });

const warning = (
  code: DdlIssue['code'],
  file: string,
  path: string,
  message: string,
): DdlIssue => ({ code, severity: 'warning', file, path, message });

const ZERO = {
  tables: 0,
  columns: 0,
  primaryKeys: 0,
  uniqueKeys: 0,
  indexes: 0,
  foreignKeys: 0,
};

/** What `parentChild` changes in its model. */
interface ParentChild {
  /** More of the relationship `r`. */
  relationship?: Partial<RelationshipData>;
  /** More of the parent's key attribute `id`. */
  parent?: Partial<AttributeData>;
  /** More of the child's migrated attribute `pid`. */
  child?: Partial<AttributeData>;
  /** More of the parent entity `p`. */
  parentEntity?: Partial<EntityData>;
  /** More of the child entity `c`. */
  childEntity?: Partial<EntityData>;
  schemas?: { name: string; role?: 'main' | 'linked' }[];
}

/**
 * `p` with the primary key `pk` on `id` (integer, NOT NULL) and `c` with
 * its own key `cid` and `pid` migrated from `p.id` through the
 * non-identifying relationship `r`.
 */
function parentChild(parts: ParentChild = {}): Model {
  const model: Parameters<typeof ddlModel>[0] = {
    entities: [
      table('p', [typed('id', integer, { nullable: false, ...parts.parent })], {
        keys: primaryKey('id'),
        ...parts.parentEntity,
      }),
      table(
        'c',
        [
          typed('cid', integer, { nullable: false }),
          typed('pid', integer, {
            rolenamed: true,
            migratedFrom: migratedFrom('r', 'id'),
            ...parts.child,
          }),
        ],
        { keys: primaryKey('cid'), ...parts.childEntity },
      ),
    ],
    relationships: [relationship('r', 'p', 'c', parts.relationship)],
  };
  if (parts.schemas !== undefined) model.schemas = parts.schemas;
  return ddlModel(model);
}

/** `e` whose `up` refers to its own `id` through `self` (`parentUpdate`, `parentDelete` as given). */
const selfReference = (
  referentialIntegrity: RelationshipData['referentialIntegrity'],
): Model =>
  ddlModel({
    entities: [
      table(
        'e',
        [
          typed('id', integer, { nullable: false }),
          typed('up', integer, {
            rolenamed: true,
            migratedFrom: migratedFrom('self', 'id'),
          }),
        ],
        { keys: primaryKey('id') },
      ),
    ],
    relationships: [
      relationship(
        'self',
        'e',
        'e',
        referentialIntegrity === undefined ? {} : { referentialIntegrity },
      ),
    ],
  });

/** A dialect that records the texts `comparableType` gets and the tables `createTable` gets. */
function recording(base: DdlDialect = ddlDialects.postgresql) {
  const compared: string[] = [];
  const tables: DdlTable[] = [];
  const dialect: DdlDialect = {
    ...base,
    comparableType: (text) => {
      compared.push(text);
      return base.comparableType(text);
    },
    createTable: (one) => {
      tables.push(one);
      return base.createTable(one);
    },
  };
  return { dialect, compared, tables };
}

/** The example with `search` in `file` replaced once. */
const exampleWith = (file: string, search: string, replacement: string) =>
  loadFiles(replaceOnce(cachedExampleFiles(), file, search, replacement));

/** FR-07: the foreign keys of the example in their order (appendix C). */
const EXAMPLE_ORDER = [
  'ADDRESS_customer_has_address',
  'CATEGORY_category_has_subcategory',
  'CORPORATE_CUSTOMER_customer_is_corporate',
  'FK_ORDERS_CUSTOMER',
  'ORDERS_order_bills_to',
  'ORDERS_order_ships_to',
  'ORDER_ITEM_order_contains_item',
  'ORDER_ITEM_product_ordered_as_item',
  'PERSONAL_CUSTOMER_customer_is_personal',
  'PRODUCT_category_classifies_product',
  'PRODUCT_TAG_product_tag_product',
  'PRODUCT_TAG_product_tag_tag',
];

/** Appendix C: the three foreign keys of `ORDERS`, one after the other. */
const ORDERS_FOREIGN_KEYS: Record<Dialect, string> = {
  postgresql: `ALTER TABLE "ORDERS"
  ADD CONSTRAINT "FK_ORDERS_CUSTOMER" FOREIGN KEY ("CUST_NO")
  REFERENCES "CUSTOMER" ("CUST_NO")
  ON DELETE RESTRICT
  ON UPDATE RESTRICT;

ALTER TABLE "ORDERS"
  ADD CONSTRAINT "ORDERS_order_bills_to" FOREIGN KEY ("BILL_ADDR_NO")
  REFERENCES "ADDRESS" ("ADDR_NO")
  ON DELETE SET NULL;

ALTER TABLE "ORDERS"
  ADD CONSTRAINT "ORDERS_order_ships_to" FOREIGN KEY ("SHIP_ADDR_NO")
  REFERENCES "ADDRESS" ("ADDR_NO");
`,
  mysql: `ALTER TABLE \`ORDERS\`
  ADD CONSTRAINT \`FK_ORDERS_CUSTOMER\` FOREIGN KEY (\`CUST_NO\`)
  REFERENCES \`CUSTOMER\` (\`CUST_NO\`)
  ON DELETE RESTRICT
  ON UPDATE RESTRICT;

ALTER TABLE \`ORDERS\`
  ADD CONSTRAINT \`ORDERS_order_bills_to\` FOREIGN KEY (\`BILL_ADDR_NO\`)
  REFERENCES \`ADDRESS\` (\`ADDR_NO\`)
  ON DELETE SET NULL;

ALTER TABLE \`ORDERS\`
  ADD CONSTRAINT \`ORDERS_order_ships_to\` FOREIGN KEY (\`SHIP_ADDR_NO\`)
  REFERENCES \`ADDRESS\` (\`ADDR_NO\`);
`,
};

describe('FK와 참조 동작', () => {
  describe('예제', () => {
    test.each(DIALECTS)(
      '%s: the twelve foreign keys come after every table, in the order of FR-07',
      async (dialect) => {
        const result = exportDdl(
          await loadFiles(cachedExampleFiles()),
          ddlDialects[dialect],
        );
        expect(result.issues).toEqual([]);
        expect(result.counts.foreignKeys).toBe(12);
        expect(constraintNames(result.text)).toEqual(
          EXAMPLE_ORDER.map((name) => q(dialect, name)),
        );
        const fks = foreignKeys(result.text);
        expect(fks).toHaveLength(12);
        const firstForeignKey = result.text.indexOf('\nALTER TABLE ');
        expect(result.text.lastIndexOf('CREATE ')).toBeLessThan(
          firstForeignKey,
        );
      },
    );

    test.each(DIALECTS)(
      '%s: the three foreign keys of ORDERS are those of appendix C',
      async (dialect) => {
        const { text } = exportDdl(
          await loadFiles(cachedExampleFiles()),
          ddlDialects[dialect],
        );
        expect(text).toContain(`\n\n${ORDERS_FOREIGN_KEYS[dialect]}\n`);
      },
    );

    test.each(DIALECTS)(
      '%s: the text ends with the last foreign key, a subtype member without ON clauses',
      async (dialect) => {
        const { text } = exportDdl(
          await loadFiles(cachedExampleFiles()),
          ddlDialects[dialect],
        );
        expect(
          text.endsWith(
            `\n\n${statement(
              dialect,
              q(dialect, 'PRODUCT_TAG'),
              'PRODUCT_TAG_product_tag_tag',
              ['TAG_NO'],
              q(dialect, 'TAG'),
              ['TAG_NO'],
              'ON DELETE CASCADE',
            )};\n`,
          ),
        ).toBe(true);
        expect(foreignKeys(text)[8]).toBe(
          statement(
            dialect,
            q(dialect, 'PERSONAL_CUSTOMER'),
            'PERSONAL_CUSTOMER_customer_is_personal',
            ['CUST_NO'],
            q(dialect, 'CUSTOMER'),
            ['CUST_NO'],
          ),
        );
      },
    );
  });

  describe('참조 동작', () => {
    test.each(DIALECTS)(
      '%s: parentUpdate cascade alone writes only the ON UPDATE line',
      (dialect) => {
        const result = exportDdl(
          parentChild({
            relationship: { referentialIntegrity: { parentUpdate: 'cascade' } },
          }),
          ddlDialects[dialect],
        );
        expect(result.issues).toEqual([]);
        expect(foreignKeys(result.text)).toEqual([
          statement(
            dialect,
            q(dialect, 'c'),
            'c_r',
            ['pid'],
            q(dialect, 'p'),
            ['id'],
            'ON UPDATE CASCADE',
          ),
        ]);
        expect(result.counts.foreignKeys).toBe(1);
      },
    );

    test.each(DIALECTS)(
      '%s: without referentialIntegrity there is no ON clause',
      (dialect) => {
        const result = exportDdl(parentChild(), ddlDialects[dialect]);
        expect(result.issues).toEqual([]);
        expect(foreignKeys(result.text)).toEqual([
          statement(dialect, q(dialect, 'c'), 'c_r', ['pid'], q(dialect, 'p'), [
            'id',
          ]),
        ]);
        expect(result.text).not.toContain('NO ACTION');
      },
    );

    test.each(DIALECTS)('%s: none writes NO ACTION', (dialect) => {
      const result = exportDdl(
        parentChild({
          relationship: {
            referentialIntegrity: {
              parentDelete: 'none',
              parentUpdate: 'none',
            },
          },
        }),
        ddlDialects[dialect],
      );
      expect(result.issues).toEqual([]);
      expect(foreignKeys(result.text)).toEqual([
        statement(
          dialect,
          q(dialect, 'c'),
          'c_r',
          ['pid'],
          q(dialect, 'p'),
          ['id'],
          'ON DELETE NO ACTION',
          'ON UPDATE NO ACTION',
        ),
      ]);
    });

    test.each([
      ['cascade', 'CASCADE'],
      ['restrict', 'RESTRICT'],
      ['set-null', 'SET NULL'],
    ] as const)(
      '%s is %s on delete and on update in both dialects',
      (action, text) => {
        for (const dialect of DIALECTS) {
          const result = exportDdl(
            parentChild({
              relationship: {
                referentialIntegrity: {
                  parentDelete: action,
                  parentUpdate: action,
                },
              },
            }),
            ddlDialects[dialect],
          );
          expect(result.issues).toEqual([]);
          expect(foreignKeys(result.text)[0]!.split('\n').slice(3)).toEqual([
            `  ON DELETE ${text}`,
            `  ON UPDATE ${text}`,
          ]);
        }
      },
    );

    test('set-default is SET DEFAULT in postgresql', () => {
      const result = exportDdl(
        parentChild({
          relationship: {
            referentialIntegrity: {
              parentDelete: 'set-default',
              parentUpdate: 'set-default',
            },
          },
        }),
        ddlDialects.postgresql,
      );
      expect(result.issues).toEqual([]);
      expect(foreignKeys(result.text)[0]!.split('\n').slice(3)).toEqual([
        '  ON DELETE SET DEFAULT',
        '  ON UPDATE SET DEFAULT',
      ]);
    });

    test('set-default is unsupported-action in mysql, once for each action', () => {
      const result = exportDdl(
        parentChild({
          relationship: {
            referentialIntegrity: {
              parentDelete: 'set-default',
              parentUpdate: 'set-default',
            },
          },
        }),
        ddlDialects.mysql,
      );
      expect(result).toEqual({
        text: '',
        issues: [
          error(
            'unsupported-action',
            'relationships/r.yaml',
            '/referentialIntegrity/parentDelete',
            'relationship "r": mysql has no set-default action for parentDelete',
          ),
          error(
            'unsupported-action',
            'relationships/r.yaml',
            '/referentialIntegrity/parentUpdate',
            'relationship "r": mysql has no set-default action for parentUpdate',
          ),
        ],
        counts: ZERO,
      });
    });

    test('a self reference with parentUpdate cascade warns in mysql and is written', () => {
      const model = selfReference({ parentUpdate: 'cascade' });
      const mysql = exportDdl(model, ddlDialects.mysql);
      expect(mysql.issues).toEqual([
        warning(
          'referential-action-limited',
          'relationships/self.yaml',
          '/referentialIntegrity/parentUpdate',
          'relationship "self": mysql refuses the update instead of cascading it on a self-referencing foreign key',
        ),
      ]);
      expect(foreignKeys(mysql.text)).toEqual([
        statement(
          'mysql',
          '`e`',
          'e_self',
          ['up'],
          '`e`',
          ['id'],
          'ON UPDATE CASCADE',
        ),
      ]);
      const postgresql = exportDdl(model, ddlDialects.postgresql);
      expect(postgresql.issues).toEqual([]);
      expect(foreignKeys(postgresql.text)).toHaveLength(1);
    });

    test('a self reference with parentUpdate set-null warns in mysql and is written', () => {
      const model = selfReference({ parentUpdate: 'set-null' });
      const mysql = exportDdl(model, ddlDialects.mysql);
      expect(mysql.issues).toEqual([
        warning(
          'referential-action-limited',
          'relationships/self.yaml',
          '/referentialIntegrity/parentUpdate',
          'relationship "self": mysql refuses the update instead of setting NULL on a self-referencing foreign key',
        ),
      ]);
      expect(mysql.text).toContain('\n  ON UPDATE SET NULL;\n');
      expect(exportDdl(model, ddlDialects.postgresql).issues).toEqual([]);
    });

    test('a self reference with parentDelete cascade or set-null, and parentUpdate cascade between two tables, are quiet in mysql', () => {
      for (const action of ['cascade', 'set-null'] as const) {
        const result = exportDdl(
          selfReference({ parentDelete: action }),
          ddlDialects.mysql,
        );
        expect(result.issues).toEqual([]);
        expect(result.counts.foreignKeys).toBe(1);
      }
      expect(
        exportDdl(
          parentChild({
            relationship: { referentialIntegrity: { parentUpdate: 'cascade' } },
          }),
          ddlDialects.mysql,
        ).issues,
      ).toEqual([]);
      expect(
        exportDdl(
          parentChild({
            relationship: {
              referentialIntegrity: { parentUpdate: 'set-null' },
            },
          }),
          ddlDialects.mysql,
        ).issues,
      ).toEqual([]);
    });

    test('the four other keys: one referential-action-not-expressed listing those written in the order of the format', () => {
      const result = exportDdl(
        parentChild({
          relationship: {
            referentialIntegrity: {
              childDelete: 'cascade',
              parentDelete: 'restrict',
              childUpdate: 'none',
              childInsert: 'restrict',
              parentInsert: 'none',
            },
          },
        }),
        ddlDialects.postgresql,
      );
      expect(result.issues).toEqual([
        warning(
          'referential-action-not-expressed',
          'relationships/r.yaml',
          '/referentialIntegrity',
          'relationship "r": parentInsert, childInsert, childUpdate, childDelete cannot be expressed in DDL',
        ),
      ]);
      expect(foreignKeys(result.text)[0]!.split('\n').slice(3)).toEqual([
        '  ON DELETE RESTRICT',
      ]);
    });

    test.each(DIALECTS)(
      '%s: childInsert restrict alone is one warning, and the foreign key is written',
      (dialect) => {
        const result = exportDdl(
          parentChild({
            relationship: { referentialIntegrity: { childInsert: 'restrict' } },
          }),
          ddlDialects[dialect],
        );
        expect(result.issues).toEqual([
          warning(
            'referential-action-not-expressed',
            'relationships/r.yaml',
            '/referentialIntegrity',
            'relationship "r": childInsert cannot be expressed in DDL',
          ),
        ]);
        expect(foreignKeys(result.text)).toEqual([
          statement(dialect, q(dialect, 'c'), 'c_r', ['pid'], q(dialect, 'p'), [
            'id',
          ]),
        ]);
      },
    );

    test('set-null on a nullable column is quiet; on NOT NULL columns it is one error for each action and column', () => {
      const twoColumns = (nullable: boolean | undefined) =>
        ddlModel({
          entities: [
            table(
              'p',
              [
                typed('a', integer, { nullable: false }),
                typed('b', integer, { nullable: false }),
              ],
              { keys: primaryKey('a', 'b') },
            ),
            table(
              'c',
              [
                typed('cid', integer, { nullable: false }),
                typed('pa', integer, {
                  rolenamed: true,
                  migratedFrom: migratedFrom('r', 'a'),
                  ...(nullable === undefined ? {} : { nullable }),
                }),
                typed('pb', integer, {
                  rolenamed: true,
                  migratedFrom: migratedFrom('r', 'b'),
                  ...(nullable === undefined ? {} : { nullable }),
                }),
              ],
              { keys: primaryKey('cid') },
            ),
          ],
          relationships: [
            relationship('r', 'p', 'c', {
              referentialIntegrity: {
                parentDelete: 'set-null',
                parentUpdate: 'set-null',
              },
            }),
          ],
        });
      for (const dialect of DIALECTS) {
        expect(
          exportDdl(twoColumns(undefined), ddlDialects[dialect]).issues,
        ).toEqual([]);
        expect(
          exportDdl(twoColumns(true), ddlDialects[dialect]).issues,
        ).toEqual([]);
        const notNull = (action: string, name: string) =>
          error(
            'set-null-not-null',
            'relationships/r.yaml',
            `/referentialIntegrity/${action}`,
            `relationship "r": ${action} is set-null, but column "${name}" of entity "c" is NOT NULL`,
          );
        expect(exportDdl(twoColumns(false), ddlDialects[dialect])).toEqual({
          text: '',
          issues: [
            notNull('parentDelete', 'pa'),
            notNull('parentDelete', 'pb'),
            notNull('parentUpdate', 'pa'),
            notNull('parentUpdate', 'pb'),
          ],
          counts: ZERO,
        });
      }
    });

    test('set-null-not-null also takes a foreign key column that is NOT NULL because it is in the primary key, by its column name', () => {
      const model = ddlModel({
        entities: [
          table('p', [typed('id', integer, { nullable: false })], {
            keys: primaryKey('id'),
          }),
          table(
            'c',
            [
              typed('pid', integer, {
                rolenamed: true,
                migratedFrom: migratedFrom('r', 'id'),
                physical: { name: 'P_ID' },
              }),
              typed('seq', integer, { nullable: false }),
            ],
            { keys: primaryKey('pid', 'seq') },
          ),
        ],
        relationships: [
          relationship('r', 'p', 'c', {
            kind: 'identifying',
            referentialIntegrity: { parentDelete: 'set-null' },
          }),
        ],
      });
      expect(exportDdl(model, ddlDialects.postgresql).issues).toEqual([
        warning(
          'nullable-primary-key',
          'entities/c.yaml',
          '/attributes/0',
          'attribute "pid" of entity "c": in the primary key but allows NULL; exported as NOT NULL',
        ),
        error(
          'set-null-not-null',
          'relationships/r.yaml',
          '/referentialIntegrity/parentDelete',
          'relationship "r": parentDelete is set-null, but column "P_ID" of entity "c" is NOT NULL',
        ),
      ]);
    });

    test('a subtype member has no referential action: its foreign key has no ON clause', () => {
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
            ],
            { keys: primaryKey('id') },
          ),
        ],
        subtypes: [
          { id: 'st', supertype: 'p', members: [{ id: 'm', entity: 's' }] },
        ],
      });
      for (const dialect of DIALECTS) {
        const result = exportDdl(model, ddlDialects[dialect]);
        expect(result.issues).toEqual([]);
        expect(foreignKeys(result.text)).toEqual([
          statement(dialect, q(dialect, 's'), 's_m', ['id'], q(dialect, 'p'), [
            'id',
          ]),
        ]);
      }
    });
  });

  describe('컬럼과 이름', () => {
    test.each(DIALECTS)(
      '%s: a two-attribute key: the columns are in the order of the key, not of the attributes',
      (dialect) => {
        const model = ddlModel({
          entities: [
            table(
              'p',
              [
                typed('a', integer, { nullable: false }),
                typed('b', integer, { nullable: false }),
              ],
              { keys: primaryKey('b', 'a') },
            ),
            table('c', [
              typed('pa', integer, {
                rolenamed: true,
                migratedFrom: migratedFrom('r', 'a'),
              }),
              typed('pb', integer, {
                rolenamed: true,
                migratedFrom: migratedFrom('r', 'b'),
              }),
            ]),
          ],
          relationships: [relationship('r', 'p', 'c')],
        });
        const result = exportDdl(model, ddlDialects[dialect]);
        expect(result.issues).toEqual([]);
        expect(foreignKeys(result.text)).toEqual([
          statement(
            dialect,
            q(dialect, 'c'),
            'c_r',
            ['pb', 'pa'],
            q(dialect, 'p'),
            ['b', 'a'],
          ),
        ]);
      },
    );

    test.each(DIALECTS)(
      '%s: parentKey names an alternate key: the foreign key references its columns',
      (dialect) => {
        const model = ddlModel({
          entities: [
            table(
              'p',
              [
                typed('id', integer, { nullable: false }),
                typed(
                  'code',
                  { base: 'string', length: 5 },
                  { nullable: false },
                ),
              ],
              {
                keys: [
                  ...primaryKey('id')!,
                  { id: 'ak', kind: 'alternate', attributes: ['code'] },
                ],
              },
            ),
            table('c', [
              typed(
                'pcode',
                { base: 'string', length: 5 },
                {
                  rolenamed: true,
                  migratedFrom: migratedFrom('r', 'code'),
                },
              ),
            ]),
          ],
          relationships: [relationship('r', 'p', 'c', { parentKey: 'ak' })],
        });
        const result = exportDdl(model, ddlDialects[dialect]);
        expect(result.issues).toEqual([]);
        expect(foreignKeys(result.text)).toEqual([
          statement(
            dialect,
            q(dialect, 'c'),
            'c_r',
            ['pcode'],
            q(dialect, 'p'),
            ['code'],
          ),
        ]);
      },
    );

    test.each(DIALECTS)(
      '%s: the names: the physical name of the relationship, else <child table>_<link id>; schemas qualify both tables',
      (dialect) => {
        const model = parentChild({
          parentEntity: { physical: { name: 'P', schema: 'a' } },
          childEntity: { physical: { name: 'C', schema: 'b' } },
          child: { physical: { name: 'P_ID' } },
          parent: { physical: { name: 'ID' } },
        });
        const made = exportDdl(model, ddlDialects[dialect]);
        expect(made.issues).toEqual([]);
        expect(foreignKeys(made.text)).toEqual([
          statement(
            dialect,
            `${q(dialect, 'b')}.${q(dialect, 'C')}`,
            'C_r',
            ['P_ID'],
            `${q(dialect, 'a')}.${q(dialect, 'P')}`,
            ['ID'],
          ),
        ]);
        const written = parentChild({
          relationship: { physical: { name: 'FK_C_P' } },
        });
        expect(
          constraintNames(exportDdl(written, ddlDialects[dialect]).text),
        ).toEqual([q(dialect, 'FK_C_P')]);
      },
    );

    test('the order of the foreign keys: child schema (none first), child table name, foreign key name; not the link id or the parent', () => {
      const parent = (id: string, name: string) =>
        table(id, [typed('id', integer, { nullable: false })], {
          physical: { name },
          keys: primaryKey('id'),
        });
      const fk = (
        id: string,
        link: string,
        extra: Partial<AttributeData> = {},
      ) =>
        typed(id, integer, {
          rolenamed: true,
          migratedFrom: migratedFrom(link, 'id'),
          ...extra,
        });
      const entities: EntityData[] = [
        parent('z', 'Z'),
        parent('a', 'A'),
        table('c', [fk('z_id', 'r2'), fk('a_id', 'r1')], {
          physical: { name: 'C' },
        }),
        table('b', [fk('z_id', 'r0')], { physical: { name: 'B' } }),
        // AA sorts before B and C, and is no name of a table without a schema (ambiguous-schema).
        table('s', [fk('a_id', 'r3')], {
          physical: { name: 'AA', schema: 's' },
        }),
      ];
      const relationships: RelationshipData[] = [
        relationship('r3', 'a', 's', { physical: { name: 'AAA' } }),
        relationship('r2', 'z', 'c', { physical: { name: 'FK_A' } }),
        relationship('r1', 'a', 'c', { physical: { name: 'FK_B' } }),
        relationship('r0', 'z', 'b', { physical: { name: 'FK_Z' } }),
      ];
      for (const list of [relationships, [...relationships].reverse()]) {
        const model = ddlModel({ entities, relationships: list });
        for (const dialect of DIALECTS) {
          const result = exportDdl(model, ddlDialects[dialect]);
          expect(result.issues).toEqual([]);
          expect(constraintNames(result.text)).toEqual(
            ['FK_Z', 'FK_A', 'FK_B', 'AAA'].map((name) => q(dialect, name)),
          );
          expect(result.counts.foreignKeys).toBe(4);
        }
      }
    });

    test.each(DIALECTS)(
      '%s: a self reference and two tables that refer to each other come out without an error',
      (dialect) => {
        const self = exportDdl(selfReference(undefined), ddlDialects[dialect]);
        expect(self.issues).toEqual([]);
        expect(foreignKeys(self.text)).toEqual([
          statement(
            dialect,
            q(dialect, 'e'),
            'e_self',
            ['up'],
            q(dialect, 'e'),
            ['id'],
          ),
        ]);
        const cycle = ddlModel({
          entities: [
            table(
              'a',
              [
                typed('id', integer, { nullable: false }),
                typed('b_id', integer, {
                  rolenamed: true,
                  migratedFrom: migratedFrom('ab', 'id'),
                }),
              ],
              { keys: primaryKey('id') },
            ),
            table(
              'b',
              [
                typed('id', integer, { nullable: false }),
                typed('a_id', integer, {
                  rolenamed: true,
                  migratedFrom: migratedFrom('ba', 'id'),
                }),
              ],
              { keys: primaryKey('id') },
            ),
          ],
          relationships: [
            relationship('ab', 'b', 'a'),
            relationship('ba', 'a', 'b'),
          ],
        });
        const result = exportDdl(cycle, ddlDialects[dialect]);
        expect(result.issues).toEqual([]);
        expect(foreignKeys(result.text)).toEqual([
          statement(
            dialect,
            q(dialect, 'a'),
            'a_ab',
            ['b_id'],
            q(dialect, 'b'),
            ['id'],
          ),
          statement(
            dialect,
            q(dialect, 'b'),
            'b_ba',
            ['a_id'],
            q(dialect, 'a'),
            ['id'],
          ),
        ]);
      },
    );

    test.each(DIALECTS)(
      '%s: one attribute that two relationships migrate is in both foreign keys',
      (dialect) => {
        const parent = (id: string) =>
          table(id, [typed('id', integer, { nullable: false })], {
            keys: primaryKey('id'),
          });
        const model = ddlModel({
          entities: [
            parent('p1'),
            parent('p2'),
            table('c', [
              typed('x', integer, {
                rolenamed: true,
                migratedFrom: [
                  { relationship: 'r1', attribute: 'id' },
                  { relationship: 'r2', attribute: 'id' },
                ],
              }),
            ]),
          ],
          relationships: [
            relationship('r1', 'p1', 'c'),
            relationship('r2', 'p2', 'c'),
          ],
        });
        expect(validateModel(model)).toEqual([]);
        const result = exportDdl(model, ddlDialects[dialect]);
        expect(result.issues).toEqual([]);
        expect(foreignKeys(result.text)).toEqual([
          statement(dialect, q(dialect, 'c'), 'c_r1', ['x'], q(dialect, 'p1'), [
            'id',
          ]),
          statement(dialect, q(dialect, 'c'), 'c_r2', ['x'], q(dialect, 'p2'), [
            'id',
          ]),
        ]);
      },
    );

    test.each(DIALECTS)(
      '%s: three levels of identifying relationships: each foreign key takes the whole key of its parent, in its order',
      (dialect) => {
        const from = (link: string, attribute: string) => ({
          migratedFrom: migratedFrom(link, attribute),
        });
        const model = ddlModel({
          entities: [
            table('g', [typed('g1', integer, { nullable: false })], {
              keys: primaryKey('g1'),
            }),
            table(
              'p',
              [
                typed('p1', integer, { nullable: false }),
                typed('g1', integer, { nullable: false, ...from('gp', 'g1') }),
              ],
              { keys: primaryKey('g1', 'p1') },
            ),
            table(
              'c',
              [
                typed('c1', integer, { nullable: false }),
                typed('p1', integer, { nullable: false, ...from('pc', 'p1') }),
                typed('g1', integer, { nullable: false, ...from('pc', 'g1') }),
              ],
              { keys: primaryKey('g1', 'p1', 'c1') },
            ),
          ],
          relationships: [
            relationship('gp', 'g', 'p', { kind: 'identifying' }),
            relationship('pc', 'p', 'c', { kind: 'identifying' }),
          ],
        });
        expect(validateModel(model)).toEqual([]);
        const result = exportDdl(model, ddlDialects[dialect]);
        expect(result.issues).toEqual([]);
        expect(foreignKeys(result.text)).toEqual([
          statement(
            dialect,
            q(dialect, 'c'),
            'c_pc',
            ['g1', 'p1'],
            q(dialect, 'p'),
            ['g1', 'p1'],
          ),
          statement(dialect, q(dialect, 'p'), 'p_gp', ['g1'], q(dialect, 'g'), [
            'g1',
          ]),
        ]);
      },
    );

    test('a written foreign key name with U+0000 is unencodable-text at the relationship', () => {
      const result = exportDdl(
        parentChild({ relationship: { physical: { name: 'f\u0000k' } } }),
        ddlDialects.mysql,
      );
      expect(result).toEqual({
        text: '',
        issues: [
          error(
            'unencodable-text',
            'relationships/r.yaml',
            '/physical/name',
            'relationship "r": physical/name holds a character that cannot be written to DDL',
          ),
        ],
        counts: ZERO,
      });
    });
  });

  describe('foreign-key-not-physical', () => {
    test.each(DIALECTS)(
      '%s: a logical primary key of the parent: one error at the link',
      (dialect) => {
        const model = parentChild({
          parentEntity: {
            keys: [
              {
                id: 'pk',
                kind: 'primary',
                attributes: ['id'],
                scope: 'logical',
              },
            ],
          },
        });
        expect(exportDdl(model, ddlDialects[dialect])).toEqual({
          text: '',
          issues: [
            error(
              'foreign-key-not-physical',
              'relationships/r.yaml',
              '',
              'relationship "r": key "pk" of entity "p" is logical only, so there is nothing to reference',
            ),
          ],
          counts: ZERO,
        });
      },
    );

    test('a logical key whose attributes are logical too: still one at the link', () => {
      const model = parentChild({
        parent: { scope: 'logical' },
        parentEntity: {
          attributes: [
            typed('id', integer, { nullable: false, scope: 'logical' }),
            typed('n', integer),
            typed('m', integer, { scope: 'logical' }),
          ],
          keys: [
            {
              id: 'pk',
              kind: 'primary',
              attributes: ['id', 'm'],
              scope: 'logical',
            },
          ],
        },
        child: {},
        childEntity: {
          attributes: [
            typed('cid', integer, { nullable: false }),
            typed('pid', integer, {
              rolenamed: true,
              migratedFrom: migratedFrom('r', 'id'),
            }),
            typed('pm', integer, {
              rolenamed: true,
              scope: 'logical',
              migratedFrom: migratedFrom('r', 'm'),
            }),
          ],
        },
      });
      for (const dialect of DIALECTS) {
        expect(exportDdl(model, ddlDialects[dialect]).issues).toEqual([
          error(
            'foreign-key-not-physical',
            'relationships/r.yaml',
            '',
            'relationship "r": key "pk" of entity "p" is logical only, so there is nothing to reference',
          ),
        ]);
      }
    });

    test('a logical key: no foreign-key-type and no set-null-not-null for its link', () => {
      const model = parentChild({
        parentEntity: {
          keys: [
            { id: 'pk', kind: 'primary', attributes: ['id'], scope: 'logical' },
          ],
        },
        child: {
          nullable: false,
          physical: {
            name: 'pid',
            types: { postgresql: 'int8', mysql: 'bigint' },
          },
        },
        relationship: {
          referentialIntegrity: {
            parentDelete: 'set-null',
            parentUpdate: 'set-null',
          },
        },
      });
      for (const dialect of DIALECTS) {
        expect(exportDdl(model, ddlDialects[dialect]).issues).toEqual([
          error(
            'foreign-key-not-physical',
            'relationships/r.yaml',
            '',
            'relationship "r": key "pk" of entity "p" is logical only, so there is nothing to reference',
          ),
        ]);
      }
    });

    test('D-05 (가): a logical key: no referential action of its link is looked at either', () => {
      const model = ddlModel({
        entities: [
          table(
            'e',
            [
              typed('id', integer, { nullable: false }),
              typed('up', integer, {
                rolenamed: true,
                migratedFrom: migratedFrom('self', 'id'),
              }),
            ],
            {
              keys: [
                {
                  id: 'pk',
                  kind: 'primary',
                  attributes: ['id'],
                  scope: 'logical',
                },
              ],
            },
          ),
        ],
        relationships: [
          relationship('self', 'e', 'e', {
            referentialIntegrity: {
              parentDelete: 'set-default',
              parentUpdate: 'cascade',
              childInsert: 'restrict',
            },
          }),
        ],
      });
      expect(validateModel(model)).toEqual([]);
      expect(exportDdl(model, ddlDialects.mysql)).toEqual({
        text: '',
        issues: [
          error(
            'foreign-key-not-physical',
            'relationships/self.yaml',
            '',
            'relationship "self": key "pk" of entity "e" is logical only, so there is nothing to reference',
          ),
        ],
        counts: ZERO,
      });
    });

    test('D-05 (라): a logical key: the names of a linked parent are not read', () => {
      const long = `P${'x'.repeat(70)}\u0000`;
      const model = (physical: { name?: string; schema: string }) =>
        parentChild({
          schemas: [{ name: 'ext', role: 'linked' }],
          parentEntity: {
            physical,
            keys: [
              {
                id: 'pk',
                kind: 'primary',
                attributes: ['id'],
                scope: 'logical',
              },
            ],
          },
        });
      const only = [
        error(
          'foreign-key-not-physical',
          'relationships/r.yaml',
          '',
          'relationship "r": key "pk" of entity "p" is logical only, so there is nothing to reference',
        ),
      ];
      for (const dialect of DIALECTS) {
        // Over the limit and unencodable: no identifier-too-long, no unencodable-text.
        expect(
          exportDdl(model({ name: long, schema: 'ext' }), ddlDialects[dialect])
            .issues,
        ).toEqual(only);
        // Without a physical name: no physical-name-missing.
        expect(
          exportDdl(model({ schema: 'ext' }), ddlDialects[dialect]).issues,
        ).toEqual(only);
      }
    });

    test('D-05 (나): a pair whose parent and child attributes are both logical is one error, in the words of the parent', () => {
      const model = parentChild({
        parent: { scope: 'logical' },
        parentEntity: {
          attributes: [
            typed('id', integer, { nullable: false, scope: 'logical' }),
            typed('n', integer),
          ],
        },
        child: { scope: 'logical' },
      });
      expect(validateModel(model)).toEqual([]);
      for (const dialect of DIALECTS) {
        expect(exportDdl(model, ddlDialects[dialect]).issues).toEqual([
          error(
            'key-column',
            'entities/p.yaml',
            '/keys/0/attributes/0',
            'key "pk" of entity "p": attribute "id" is logical only, so the key has no column for it',
          ),
          error(
            'foreign-key-not-physical',
            'relationships/r.yaml',
            '',
            'relationship "r": attribute "p.id" is logical only, so there is no column to reference',
          ),
        ]);
      }
    });

    test('D-05 (다): with one logical pair the other pairs are still compared and checked for set-null', () => {
      const model = ddlModel({
        entities: [
          table(
            'p',
            [
              typed('a', integer, { nullable: false, scope: 'logical' }),
              typed('b', integer, { nullable: false }),
            ],
            { keys: primaryKey('a', 'b') },
          ),
          table('c', [
            typed('pa', integer, {
              rolenamed: true,
              migratedFrom: migratedFrom('r', 'a'),
            }),
            typed('pb', integer, {
              rolenamed: true,
              nullable: false,
              migratedFrom: migratedFrom('r', 'b'),
              physical: { name: 'pb', types: { mysql: 'bigint' } },
            }),
          ]),
        ],
        relationships: [
          relationship('r', 'p', 'c', {
            referentialIntegrity: { parentDelete: 'set-null' },
          }),
        ],
      });
      expect(validateModel(model)).toEqual([]);
      expect(exportDdl(model, ddlDialects.mysql)).toEqual({
        text: '',
        issues: [
          warning(
            'foreign-key-type',
            'entities/c.yaml',
            '/attributes/1',
            'relationship "r": column "pb" of entity "c" has the type "bigint", but the referenced column "b" of entity "p" has "int"; the export cannot tell whether mysql accepts this',
          ),
          error(
            'key-column',
            'entities/p.yaml',
            '/keys/0/attributes/0',
            'key "pk" of entity "p": attribute "a" is logical only, so the key has no column for it',
          ),
          error(
            'foreign-key-not-physical',
            'relationships/r.yaml',
            '',
            'relationship "r": attribute "p.a" is logical only, so there is no column to reference',
          ),
          error(
            'set-null-not-null',
            'relationships/r.yaml',
            '/referentialIntegrity/parentDelete',
            'relationship "r": parentDelete is set-null, but column "pb" of entity "c" is NOT NULL',
          ),
        ],
        counts: ZERO,
      });
    });

    test('a logical attribute of the parent key (the key is not logical): one error for the pair', () => {
      const model = parentChild({
        parent: { scope: 'logical' },
        parentEntity: {
          attributes: [
            typed('id', integer, { nullable: false, scope: 'logical' }),
            typed('n', integer),
          ],
        },
      });
      for (const dialect of DIALECTS) {
        expect(exportDdl(model, ddlDialects[dialect])).toEqual({
          text: '',
          issues: [
            error(
              'key-column',
              'entities/p.yaml',
              '/keys/0/attributes/0',
              'key "pk" of entity "p": attribute "id" is logical only, so the key has no column for it',
            ),
            error(
              'foreign-key-not-physical',
              'relationships/r.yaml',
              '',
              'relationship "r": attribute "p.id" is logical only, so there is no column to reference',
            ),
          ],
          counts: ZERO,
        });
      }
    });

    test('a logical migrated attribute of the child (written by hand): one error for the pair', () => {
      const model = parentChild({ child: { scope: 'logical' } });
      expect(validateModel(model)).toEqual([]);
      for (const dialect of DIALECTS) {
        expect(exportDdl(model, ddlDialects[dialect]).issues).toEqual([
          error(
            'foreign-key-not-physical',
            'relationships/r.yaml',
            '',
            'relationship "r": attribute "c.pid" is logical only, so the foreign key has no column for "p.id"',
          ),
        ]);
      }
    });

    test('a logical primary key of the supertype: one error for each member, at the member', () => {
      const member = (id: string, link: string) =>
        table(
          id,
          [
            typed('id', integer, {
              nullable: false,
              migratedFrom: migratedFrom(link, 'id'),
            }),
          ],
          { keys: primaryKey('id') },
        );
      const model = ddlModel({
        entities: [
          table('p', [typed('id', integer, { nullable: false })], {
            keys: [
              {
                id: 'pk',
                kind: 'primary',
                attributes: ['id'],
                scope: 'logical',
              },
            ],
          }),
          member('s1', 'm1'),
          member('s2', 'm2'),
        ],
        subtypes: [
          {
            id: 'st',
            supertype: 'p',
            members: [
              { id: 'm1', entity: 's1' },
              { id: 'm2', entity: 's2' },
            ],
          },
        ],
      });
      expect(exportDdl(model, ddlDialects.postgresql).issues).toEqual([
        error(
          'foreign-key-not-physical',
          'subtypes/st.yaml',
          '/members/0',
          'subtype member "m1": key "pk" of entity "p" is logical only, so there is nothing to reference',
        ),
        error(
          'foreign-key-not-physical',
          'subtypes/st.yaml',
          '/members/1',
          'subtype member "m2": key "pk" of entity "p" is logical only, so there is nothing to reference',
        ),
      ]);
    });

    test('logical relationships and subtypes have no foreign key; their migrated columns stay', () => {
      const model = ddlModel({
        entities: [
          table('p', [typed('id', integer, { nullable: false })], {
            keys: primaryKey('id'),
          }),
          table('c', [
            typed('pid', integer, {
              rolenamed: true,
              migratedFrom: migratedFrom('r', 'id'),
              physical: { name: 'pid', types: { postgresql: 'bigserial' } },
            }),
          ]),
          table(
            's',
            [
              typed('id', integer, {
                nullable: false,
                migratedFrom: migratedFrom('m', 'id'),
              }),
            ],
            { keys: primaryKey('id') },
          ),
        ],
        relationships: [relationship('r', 'p', 'c', { scope: 'logical' })],
        subtypes: [
          {
            id: 'st',
            supertype: 'p',
            scope: 'logical',
            members: [{ id: 'm', entity: 's' }],
          } satisfies SubtypeData,
        ],
      });
      const result = exportDdl(model, ddlDialects.postgresql);
      expect(result.issues).toEqual([]);
      expect(foreignKeys(result.text)).toEqual([]);
      expect(result.counts).toEqual({
        ...ZERO,
        tables: 3,
        columns: 3,
        primaryKeys: 2,
      });
      expect(result.text).toContain('\n  "pid" bigint\n');
    });
  });

  describe('타입 견주기', () => {
    test.each([
      ['mysql', 'int'],
      ['postgresql', 'text'],
    ] as const)(
      'the example with physical.types on address.cust_no: %s warns once and writes DDL',
      async (dialect, type) => {
        const model = await exampleWith(
          'entities/address.yaml',
          '      name: CUST_NO\n    migratedFrom',
          '      name: CUST_NO\n      types:\n        mysql: int\n        postgresql: text\n    migratedFrom',
        );
        expect(validateModel(model)).toEqual([]);
        const result = exportDdl(model, ddlDialects[dialect]);
        expect(result.issues).toEqual([
          warning(
            'foreign-key-type',
            'entities/address.yaml',
            '/attributes/1',
            `relationship "customer_has_address": column "CUST_NO" of entity "address" has the type "${type}", but the referenced column "CUST_NO" of entity "customer" has "bigint"; the export cannot tell whether ${dialect} accepts this`,
          ),
        ]);
        expect(result.counts.foreignKeys).toBe(12);
        expect(result.text).toContain(
          `\n  ${q(dialect, 'CUST_NO')} ${type} NOT NULL`,
        );
      },
    );

    test('a parent " BIGSERIAL " and a child int8: the message of FR-07', () => {
      const model = parentChild({
        parent: {
          physical: { name: 'id', types: { postgresql: ' BIGSERIAL ' } },
        },
        child: { physical: { name: 'pid', types: { postgresql: 'int8' } } },
      });
      const result = exportDdl(model, ddlDialects.postgresql);
      expect(result.issues).toEqual([
        warning(
          'foreign-key-type',
          'entities/c.yaml',
          '/attributes/1',
          'relationship "r": column "pid" of entity "c" has the type "int8", but the referenced column "id" of entity "p" has "bigint"; the export cannot tell whether postgresql accepts this',
        ),
      ]);
      expect(result.text).toContain('\n  "id"  BIGSERIAL  NOT NULL');
      expect(result.text).toContain('\n  "pid" int8,\n');
    });

    test('bigserial on both sides, and BIGINT on the child: no warning, and the child is written bigint', () => {
      for (const child of ['bigserial', 'BIGINT']) {
        const result = exportDdl(
          parentChild({
            parent: {
              physical: { name: 'id', types: { postgresql: 'bigserial' } },
            },
            child: { physical: { name: 'pid', types: { postgresql: child } } },
          }),
          ddlDialects.postgresql,
        );
        expect(result.issues).toEqual([]);
        expect(result.text).toContain('\n  "id" bigserial NOT NULL');
        expect(result.text).toContain(
          `\n  "pid" ${child === 'bigserial' ? 'bigint' : 'BIGINT'},\n`,
        );
      }
    });

    test('the message has the compared forms: white space made one space and ASCII letters lower case', () => {
      const result = exportDdl(
        parentChild({
          child: {
            physical: {
              name: 'pid',
              types: { mysql: ' BIGINT \t Unsigned\n' },
            },
          },
        }),
        ddlDialects.mysql,
      );
      expect(result.issues).toEqual([
        warning(
          'foreign-key-type',
          'entities/c.yaml',
          '/attributes/1',
          'relationship "r": column "pid" of entity "c" has the type "bigint unsigned", but the referenced column "id" of entity "p" has "int"; the export cannot tell whether mysql accepts this',
        ),
      ]);
      expect(result.text).toContain('\n  `pid`  BIGINT \t Unsigned\n COMMENT');
    });

    test('a known type on the child and a raw type on a parent that is not migrated: comparableType gets the parent, and the parent is written as it is', () => {
      const { dialect, compared, tables } = recording();
      const result = exportDdl(
        parentChild({
          parent: {
            physical: { name: 'id', types: { postgresql: 'bigserial' } },
          },
        }),
        dialect,
      );
      expect(compared).toEqual(['bigserial']);
      expect(result.issues).toEqual([
        warning(
          'foreign-key-type',
          'entities/c.yaml',
          '/attributes/1',
          'relationship "r": column "pid" of entity "c" has the type "integer", but the referenced column "id" of entity "p" has "bigint"; the export cannot tell whether postgresql accepts this',
        ),
      ]);
      expect(tables.map((one) => one.columns.map((c) => c.type))).toEqual([
        ['integer', 'integer'],
        ['bigserial'],
      ]);
    });

    test('two known types are not compared: comparableType is not called', () => {
      const { dialect, compared } = recording();
      expect(exportDdl(parentChild(), dialect).issues).toEqual([]);
      expect(compared).toEqual([]);
    });

    test('what comparableType returns does not change the type createTable gets', () => {
      const { dialect, tables } = recording({
        ...ddlDialects.postgresql,
        comparableType: () => 'same',
      });
      const result = exportDdl(
        parentChild({
          parent: {
            physical: { name: 'id', types: { postgresql: 'bigserial' } },
          },
          child: {
            physical: { name: 'pid', types: { postgresql: 'serial8' } },
          },
        }),
        dialect,
      );
      expect(result.issues).toEqual([]);
      expect(tables.map((one) => one.columns.map((c) => c.type))).toEqual([
        ['integer', 'bigint'],
        ['bigserial'],
      ]);
    });

    test('comparableType gets the raw type as resolved, before foreignKeyType, once for each raw side', () => {
      const { dialect, compared } = recording();
      exportDdl(
        parentChild({
          parent: {
            physical: { name: 'id', types: { postgresql: 'serial4' } },
          },
          child: { physical: { name: 'pid', types: { postgresql: 'serial' } } },
        }),
        dialect,
      );
      expect([...compared].sort()).toEqual(['serial', 'serial4']);
    });

    test('a parent written GENERATED ALWAYS AS IDENTITY is compared as written; identity is no warning of the comparison', () => {
      const result = exportDdl(
        parentChild({
          parent: {
            physical: {
              name: 'id',
              types: { postgresql: 'bigint GENERATED ALWAYS AS IDENTITY' },
            },
          },
          child: { physical: { name: 'pid', types: { postgresql: 'bigint' } } },
        }),
        ddlDialects.postgresql,
      );
      expect(result.issues).toEqual([
        warning(
          'foreign-key-type',
          'entities/c.yaml',
          '/attributes/1',
          'relationship "r": column "pid" of entity "c" has the type "bigint", but the referenced column "id" of entity "p" has "bigint generated always as identity"; the export cannot tell whether postgresql accepts this',
        ),
      ]);
    });

    test('the types in the message are cited to 50 code points', () => {
      const long = `x${'y'.repeat(60)}`;
      const result = exportDdl(
        parentChild({
          child: { physical: { name: 'pid', types: { postgresql: long } } },
        }),
        ddlDialects.postgresql,
      );
      expect(result.issues.map((issue) => issue.message)).toEqual([
        `relationship "r": column "pid" of entity "c" has the type "x${'y'.repeat(49)}…", but the referenced column "id" of entity "p" has "integer"; the export cannot tell whether postgresql accepts this`,
      ]);
    });

    test('a side without a type, or with an unsupported type, is not compared', () => {
      const untyped = parentChild({
        child: {
          type: undefined,
          physical: { name: 'pid', types: { postgresql: 'text' } },
        },
      });
      expect(validateModel(untyped).length).toBeGreaterThan(0);
      const unsupported = ddlModel({
        entities: [
          table(
            'p',
            [
              typed(
                'id',
                { base: 'string', length: 20000 },
                {
                  nullable: false,
                  physical: { name: 'id', types: { mysql: 'text' } },
                },
              ),
            ],
            { keys: primaryKey('id') },
          ),
          table('c', [
            typed(
              'pid',
              { base: 'string', length: 20000 },
              {
                rolenamed: true,
                migratedFrom: migratedFrom('r', 'id'),
              },
            ),
          ]),
        ],
        relationships: [relationship('r', 'p', 'c')],
      });
      expect(
        exportDdl(unsupported, ddlDialects.mysql).issues.map(
          (issue) => issue.code,
        ),
      ).toEqual(['unsupported-type']);
      const noType = ddlModel({
        entities: [
          table('p', [column('id', { nullable: false })], {
            keys: primaryKey('id'),
          }),
          table('c', [
            column('pid', {
              rolenamed: true,
              migratedFrom: migratedFrom('r', 'id'),
              physical: { name: 'pid', types: { postgresql: 'int8' } },
            }),
          ]),
        ],
        relationships: [relationship('r', 'p', 'c')],
      });
      expect(
        exportDdl(noType, ddlDialects.postgresql).issues.map(
          (issue) => issue.code,
        ),
      ).toEqual(['no-type']);
    });

    test('the pairs of a subtype member are compared, at the member', () => {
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
                physical: { name: 'ID', types: { mysql: 'bigint' } },
              }),
            ],
            { keys: primaryKey('id') },
          ),
        ],
        subtypes: [
          { id: 'st', supertype: 'p', members: [{ id: 'm', entity: 's' }] },
        ],
      });
      expect(exportDdl(model, ddlDialects.mysql).issues).toEqual([
        warning(
          'foreign-key-type',
          'entities/s.yaml',
          '/attributes/0',
          'subtype member "m": column "ID" of entity "s" has the type "bigint", but the referenced column "id" of entity "p" has "int"; the export cannot tell whether mysql accepts this',
        ),
      ]);
    });
  });

  describe('참조만 되는 부모', () => {
    const linkedParent = (
      parent: Partial<AttributeData>,
      child: Partial<AttributeData>,
    ) =>
      parentChild({
        schemas: [{ name: 'ext', role: 'linked' }],
        parentEntity: { physical: { name: 'P', schema: 'ext' } },
        parent,
        child,
      });

    test('the raw type of a referenced parent is compared the same way', () => {
      const result = exportDdl(
        linkedParent(
          { physical: { name: 'ID', types: { postgresql: 'int8' } } },
          {},
        ),
        ddlDialects.postgresql,
      );
      expect(result.issues).toEqual([
        warning(
          'foreign-key-type',
          'entities/c.yaml',
          '/attributes/1',
          'relationship "r": column "pid" of entity "c" has the type "integer", but the referenced column "ID" of entity "p" has "int8"; the export cannot tell whether postgresql accepts this',
        ),
      ]);
      expect(foreignKeys(result.text)).toEqual([
        statement('postgresql', '"c"', 'c_r', ['pid'], '"ext"."P"', ['ID']),
      ]);
    });

    test('the logical type of a referenced parent: mapType is only for comparing, with no issue of its own', () => {
      const uuid = { base: 'uuid' } as DataType;
      const dialect = (answer: object): DdlDialect => ({
        ...ddlDialects.postgresql,
        mapType: (type) =>
          type.base === 'uuid'
            ? (answer as ReturnType<DdlDialect['mapType']>)
            : ddlDialects.postgresql.mapType(type),
      });
      const model = linkedParent(
        { type: uuid },
        {
          type: uuid,
          physical: { name: 'pid', types: { postgresql: 'char(36)' } },
        },
      );
      expect(
        exportDdl(model, dialect({ unsupported: 'no uuid' })).issues,
      ).toEqual([]);
      expect(
        exportDdl(model, dialect({ text: 'UUID', note: 'roughly' })).issues,
      ).toEqual([
        warning(
          'foreign-key-type',
          'entities/c.yaml',
          '/attributes/1',
          'relationship "r": column "pid" of entity "c" has the type "char(36)", but the referenced column "id" of entity "p" has "uuid"; the export cannot tell whether postgresql accepts this',
        ),
      ]);
      expect(
        exportDdl(model, dialect({ text: 'char(36)', keyable: false })).issues,
      ).toEqual([]);
    });

    test('the logical type of a referenced parent is not mapped when the child is known too', () => {
      const types: string[] = [];
      const dialect: DdlDialect = {
        ...ddlDialects.postgresql,
        mapType: (type) => {
          types.push(type.base);
          return ddlDialects.postgresql.mapType(type);
        },
      };
      const model = linkedParent({}, {});
      expect(exportDdl(model, dialect).issues).toEqual([]);
      expect(types).toEqual(['integer', 'integer']);
    });
  });

  describe('다대다', () => {
    /** a and b, each with a key id, and x whose key is made of both through ra and rb; m is many-to-many between a and b. */
    function manyToMany(
      parts: {
        m?: Partial<RelationshipData>;
        x?: Partial<EntityData>;
        ra?: Partial<RelationshipData> | false;
        rb?: Partial<RelationshipData> | false;
        schemas?: { name: string; role?: 'main' | 'linked' }[];
      } = {},
    ): Model {
      const end = (id: string) =>
        table(id, [typed('id', integer, { nullable: false })], {
          keys: primaryKey('id'),
        });
      const relationships: RelationshipData[] = [
        relationship(
          'm',
          'a',
          'b',
          Object.fromEntries(
            Object.entries({
              kind: 'many-to-many',
              resolvedBy: 'x',
              ...parts.m,
            }).filter(([, value]) => value !== undefined),
          ),
        ),
      ];
      const attributes: AttributeData[] = [
        typed('seq', integer, { nullable: false }),
      ];
      const key = ['seq'];
      if (parts.ra !== false) {
        relationships.push(
          relationship('ra', 'a', 'x', { kind: 'identifying', ...parts.ra }),
        );
        attributes.push(
          typed('aid', integer, {
            rolenamed: true,
            nullable: false,
            migratedFrom: migratedFrom('ra', 'id'),
          }),
        );
        key.push('aid');
      }
      if (parts.rb !== false) {
        relationships.push(
          relationship('rb', 'b', 'x', { kind: 'identifying', ...parts.rb }),
        );
        attributes.push(
          typed('bid', integer, {
            rolenamed: true,
            nullable: false,
            migratedFrom: migratedFrom('rb', 'id'),
          }),
        );
        key.push('bid');
      }
      const model: Parameters<typeof ddlModel>[0] = {
        entities: [
          end('a'),
          end('b'),
          table('x', attributes, { keys: primaryKey(...key), ...parts.x }),
        ],
        relationships,
      };
      if (parts.schemas !== undefined) model.schemas = parts.schemas;
      return ddlModel(model);
    }

    const unresolved = (path: string, message: string) =>
      error('many-to-many-unresolved', 'relationships/m.yaml', path, message);

    test('a physical many-to-many resolved by an entity with a relationship from each end: no issue, and no foreign key of its own', () => {
      const model = manyToMany();
      expect(validateModel(model)).toEqual([]);
      for (const dialect of DIALECTS) {
        const result = exportDdl(model, ddlDialects[dialect]);
        expect(result.issues).toEqual([]);
        expect(constraintNames(result.text)).toEqual([
          q(dialect, 'x_ra'),
          q(dialect, 'x_rb'),
        ]);
      }
    });

    test('a logical many-to-many is not looked at', () => {
      const model = manyToMany({
        m: { scope: 'logical', resolvedBy: undefined },
        ra: false,
      });
      expect(exportDdl(model, ddlDialects.postgresql).issues).toEqual([]);
    });

    test('no resolvedBy: the first message, at the relationship', () => {
      const model = manyToMany({ m: { resolvedBy: undefined } });
      for (const dialect of DIALECTS) {
        expect(exportDdl(model, ddlDialects[dialect])).toEqual({
          text: '',
          issues: [
            unresolved(
              '',
              'relationship "m": a many-to-many relationship has no table of its own; name an association entity in resolvedBy or set scope: logical',
            ),
          ],
          counts: ZERO,
        });
      }
    });

    test('a logical association entity: the second message, at resolvedBy', () => {
      const model = manyToMany({
        x: { scope: 'logical' },
        ra: { scope: 'logical' },
        rb: { scope: 'logical' },
      });
      expect(validateModel(model)).toEqual([]);
      expect(exportDdl(model, ddlDialects.mysql).issues).toEqual([
        unresolved(
          '/resolvedBy',
          'relationship "m": association entity "x" is logical only',
        ),
      ]);
    });

    test('no physical relationship from one end: the third message, the parent end looked at first', () => {
      expect(
        exportDdl(manyToMany({ ra: false }), ddlDialects.postgresql).issues,
      ).toEqual([
        unresolved(
          '/resolvedBy',
          'relationship "m": association entity "x" has no physical relationship from entity "a"',
        ),
      ]);
      expect(
        exportDdl(manyToMany({ rb: false }), ddlDialects.postgresql).issues,
      ).toEqual([
        unresolved(
          '/resolvedBy',
          'relationship "m": association entity "x" has no physical relationship from entity "b"',
        ),
      ]);
      expect(
        exportDdl(manyToMany({ ra: false, rb: false }), ddlDialects.postgresql)
          .issues,
      ).toEqual([
        unresolved(
          '/resolvedBy',
          'relationship "m": association entity "x" has no physical relationship from entity "a"',
        ),
      ]);
    });

    test('a logical relationship from an end does not count', () => {
      const model = manyToMany({ rb: { scope: 'logical' } });
      expect(validateModel(model)).toEqual([]);
      expect(exportDdl(model, ddlDialects.postgresql).issues).toEqual([
        unresolved(
          '/resolvedBy',
          'relationship "m": association entity "x" has no physical relationship from entity "b"',
        ),
      ]);
    });

    test('a relationship from an end to another entity does not count', () => {
      const model = ddlModel({
        entities: [
          table('a', [typed('id', integer, { nullable: false })], {
            keys: primaryKey('id'),
          }),
          table('b', [typed('id', integer, { nullable: false })], {
            keys: primaryKey('id'),
          }),
          table('x', [typed('n', integer)]),
          table('y', [
            typed('aid', integer, {
              rolenamed: true,
              migratedFrom: migratedFrom('ay', 'id'),
            }),
            typed('bid', integer, {
              rolenamed: true,
              migratedFrom: migratedFrom('by', 'id'),
            }),
          ]),
        ],
        relationships: [
          relationship('m', 'a', 'b', {
            kind: 'many-to-many',
            resolvedBy: 'x',
          }),
          relationship('ay', 'a', 'y'),
          relationship('by', 'b', 'y'),
        ],
      });
      expect(exportDdl(model, ddlDialects.postgresql).issues).toEqual([
        unresolved(
          '/resolvedBy',
          'relationship "m": association entity "x" has no physical relationship from entity "a"',
        ),
      ]);
    });

    test('both ends the same entity: two different relationships are needed', () => {
      const model = (two: boolean) => {
        const attributes: AttributeData[] = [
          typed('seq', integer, { nullable: false }),
          typed('p1', integer, {
            rolenamed: true,
            nullable: false,
            migratedFrom: migratedFrom('r1', 'id'),
          }),
        ];
        const relationships: RelationshipData[] = [
          relationship('m', 'a', 'a', {
            kind: 'many-to-many',
            resolvedBy: 'x',
          }),
          relationship('r1', 'a', 'x', { kind: 'identifying' }),
        ];
        if (two) {
          attributes.push(
            typed('p2', integer, {
              rolenamed: true,
              nullable: false,
              migratedFrom: migratedFrom('r2', 'id'),
            }),
          );
          relationships.push(
            relationship('r2', 'a', 'x', { kind: 'identifying' }),
          );
        }
        return ddlModel({
          entities: [
            table('a', [typed('id', integer, { nullable: false })], {
              keys: primaryKey('id'),
            }),
            table('x', attributes, {
              keys: primaryKey('seq', 'p1', ...(two ? ['p2'] : [])),
            }),
          ],
          relationships,
        });
      };
      expect(validateModel(model(true))).toEqual([]);
      expect(exportDdl(model(true), ddlDialects.mysql).issues).toEqual([]);
      expect(exportDdl(model(false), ddlDialects.mysql).issues).toEqual([
        unresolved(
          '/resolvedBy',
          'relationship "m": association entity "x" has no physical relationship from entity "a"',
        ),
      ]);
    });

    test('a linked association entity resolves it: no table and no foreign keys of it, and no issue', () => {
      const model = manyToMany({
        schemas: [{ name: 'ext', role: 'linked' }],
        x: { physical: { name: 'x', schema: 'ext' } },
      });
      expect(validateModel(model)).toEqual([]);
      const result = exportDdl(model, ddlDialects.postgresql);
      expect(result.issues).toEqual([]);
      expect(result.text).not.toContain('"x"');
      expect(foreignKeys(result.text)).toEqual([]);
      expect(result.counts).toEqual({
        ...ZERO,
        tables: 2,
        columns: 2,
        primaryKeys: 2,
      });
    });

    test('the example with product_has_tag as scope: both, and then with product_tag in a linked schema: no issue', async () => {
      const both = await exampleWith(
        'relationships/product_has_tag.yaml',
        'scope: logical',
        'scope: both',
      );
      expect(validateModel(both)).toEqual([]);
      for (const dialect of DIALECTS) {
        const result = exportDdl(both, ddlDialects[dialect]);
        expect(result.issues).toEqual([]);
        expect(result.counts.foreignKeys).toBe(12);
      }
      const files = replaceOnce(
        replaceOnce(
          replaceOnce(
            cachedExampleFiles(),
            'relationships/product_has_tag.yaml',
            'scope: logical',
            'scope: both',
          ),
          'entities/product_tag.yaml',
          '  name: PRODUCT_TAG\n',
          '  name: PRODUCT_TAG\n  schema: ext\n',
        ),
        'model.yaml',
        'areaGroups:',
        'schemas:\n  - name: ext\n    role: linked\nareaGroups:',
      );
      const linked = await loadFiles(files);
      expect(validateModel(linked)).toEqual([]);
      for (const dialect of DIALECTS) {
        const result = exportDdl(linked, ddlDialects[dialect]);
        expect(result.issues).toEqual([]);
        expect(result.text).not.toContain('PRODUCT_TAG');
        expect(result.counts.tables).toBe(9);
        expect(result.counts.foreignKeys).toBe(10);
      }
    });
  });
});
