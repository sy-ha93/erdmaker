import { compareCodeUnits } from '../../compare.js';
import type { EntityData, Model } from '../../model/types.js';

/**
 * What the database tests of FR-13 expect, written as values or read from
 * the model's data. Nothing here comes from the DDL code: no `DdlTable`,
 * no dialect function.
 */

export type DbDialect = 'postgresql' | 'mysql';

/** A column as the catalog shows it. */
export interface CatalogColumn {
  table: string;
  column: string;
  position: number;
  nullable: boolean;
  /** `format_type` (PostgreSQL), `column_type` (MySQL). */
  type: string;
}

/** A key, unique constraint or index: its name and columns in order. */
export interface CatalogKey {
  table: string;
  name: string;
  columns: string[];
}

/** A foreign key and its rules, as `referential_constraints` names them. */
export interface CatalogForeignKey {
  table: string;
  name: string;
  columns: string[];
  /** `<schema>.<table>` for a table of another schema. */
  references: string;
  referencedColumns: string[];
  deleteRule: string;
  updateRule: string;
}

/** A pair of catalog type texts, appendix A's "카탈로그" columns. */
type Types = Readonly<Record<DbDialect, string>>;

const BIGINT: Types = { postgresql: 'bigint', mysql: 'bigint' };
const INTEGER: Types = { postgresql: 'integer', mysql: 'int' };
const varchar = (n: number): Types => ({
  postgresql: `character varying(${n})`,
  mysql: `varchar(${n})`,
});
const AMOUNT: Types = { postgresql: 'numeric(15,2)', mysql: 'decimal(15,2)' };
const DATE: Types = { postgresql: 'date', mysql: 'date' };
const DATETIME: Types = {
  postgresql: 'timestamp without time zone',
  mysql: 'datetime',
};
// `SPEC`: the raw type `jsonb` in PostgreSQL, the logical `json` in MySQL.
const SPEC: Types = { postgresql: 'jsonb', mysql: 'json' };

type ExampleColumn = readonly [name: string, types: Types, nullable: boolean];

/**
 * The example's tables and their columns in order, from the files of
 * `format/v0/examples/shop` (types through the domains of its dictionary).
 */
const EXAMPLE_COLUMNS: Readonly<Record<string, readonly ExampleColumn[]>> = {
  ADDRESS: [
    ['ADDR_NO', BIGINT, false],
    ['CUST_NO', BIGINT, false],
    ['ZIP_CD', varchar(10), true],
    ['ADDR', varchar(200), false],
  ],
  CATEGORY: [
    ['CTGR_NO', BIGINT, false],
    ['CTGR_NM', varchar(100), false],
    ['PARENT_CTGR_NO', BIGINT, true],
  ],
  CORPORATE_CUSTOMER: [
    ['CUST_NO', BIGINT, false],
    ['BIZ_REG_NO', varchar(10), false],
  ],
  CUSTOMER: [
    ['CUST_NO', BIGINT, false],
    ['CUST_NM', varchar(100), false],
    ['CUST_TYPE_CD', varchar(1), false],
    ['EMAIL', varchar(320), true],
  ],
  ORDERS: [
    ['ORD_NO', BIGINT, false],
    ['CUST_NO', BIGINT, false],
    ['SHIP_ADDR_NO', BIGINT, false],
    ['BILL_ADDR_NO', BIGINT, true],
    ['ORD_DTM', DATETIME, false],
    ['CREATED_AT', DATETIME, false],
  ],
  ORDER_ITEM: [
    ['ORD_NO', BIGINT, false],
    ['LINE_NO', INTEGER, false],
    ['PROD_NO', BIGINT, false],
    ['QTY', INTEGER, false],
    ['UNIT_PRICE', AMOUNT, false],
  ],
  PERSONAL_CUSTOMER: [
    ['CUST_NO', BIGINT, false],
    ['BIRTH_DT', DATE, true],
  ],
  PRODUCT: [
    ['PROD_NO', BIGINT, false],
    ['PROD_NM', varchar(100), false],
    ['CTGR_NO', BIGINT, false],
    ['PRICE', AMOUNT, false],
    ['SPEC', SPEC, true],
  ],
  PRODUCT_TAG: [
    ['PROD_NO', BIGINT, false],
    ['TAG_NO', BIGINT, false],
  ],
  TAG: [
    ['TAG_NO', BIGINT, false],
    ['TAG_NM', varchar(100), false],
  ],
};

/** The example's 35 columns as the catalog of `dialect` shows them. */
export function exampleColumns(dialect: DbDialect): CatalogColumn[] {
  const out: CatalogColumn[] = [];
  for (const [table, columns] of Object.entries(EXAMPLE_COLUMNS)) {
    columns.forEach(([column, types, nullable], i) => {
      out.push({
        table,
        column,
        position: i + 1,
        nullable,
        type: types[dialect],
      });
    });
  }
  return sortColumns(out);
}

/**
 * The example's primary keys: the key's physical name or `<table>_pk`
 * (FR-06). MySQL names every primary key `PRIMARY`.
 */
export function examplePrimaryKeys(dialect: DbDialect): CatalogKey[] {
  const keys: [string, string, string[]][] = [
    ['ADDRESS', 'ADDRESS_pk', ['ADDR_NO']],
    ['CATEGORY', 'CATEGORY_pk', ['CTGR_NO']],
    ['CORPORATE_CUSTOMER', 'CORPORATE_CUSTOMER_pk', ['CUST_NO']],
    ['CUSTOMER', 'PK_CUSTOMER', ['CUST_NO']],
    ['ORDERS', 'ORDERS_pk', ['ORD_NO']],
    ['ORDER_ITEM', 'ORDER_ITEM_pk', ['ORD_NO', 'LINE_NO']],
    ['PERSONAL_CUSTOMER', 'PERSONAL_CUSTOMER_pk', ['CUST_NO']],
    ['PRODUCT', 'PRODUCT_pk', ['PROD_NO']],
    ['PRODUCT_TAG', 'PRODUCT_TAG_pk', ['PROD_NO', 'TAG_NO']],
    ['TAG', 'TAG_pk', ['TAG_NO']],
  ];
  return sortKeys(
    keys.map(([table, name, columns]) => ({
      table,
      name: dialect === 'mysql' ? 'PRIMARY' : name,
      columns,
    })),
  );
}

/** The example's `alternate` keys. */
export const EXAMPLE_UNIQUE_KEYS: readonly CatalogKey[] = sortKeys([
  {
    table: 'CORPORATE_CUSTOMER',
    name: 'CORPORATE_CUSTOMER_ak_biz_reg_no',
    columns: ['BIZ_REG_NO'],
  },
  { table: 'CUSTOMER', name: 'UK_CUSTOMER_EMAIL', columns: ['EMAIL'] },
  { table: 'TAG', name: 'TAG_ak_tag_nm', columns: ['TAG_NM'] },
]);

/** The example's `inversion` key. */
export const EXAMPLE_INDEXES: readonly CatalogKey[] = [
  {
    table: 'ORDERS',
    name: 'IX_ORDERS_CUST_DTM',
    columns: ['CUST_NO', 'ORD_DTM'],
  },
];

/** The rule a referential action of the format becomes (FR-07). */
export const RULES: Readonly<Record<string, string>> = {
  cascade: 'CASCADE',
  restrict: 'RESTRICT',
  'set-null': 'SET NULL',
  'set-default': 'SET DEFAULT',
  none: 'NO ACTION',
};
const NO_ACTION = 'NO ACTION';

const fk = (
  table: string,
  name: string,
  columns: string[],
  references: string,
  referencedColumns: string[],
  deleteRule = NO_ACTION,
  updateRule = NO_ACTION,
): CatalogForeignKey => ({
  table,
  name,
  columns,
  references,
  referencedColumns,
  deleteRule,
  updateRule,
});

/**
 * The example's 12 foreign keys: eleven relationships less the
 * many-to-many one, and the two subtype members. Names are the physical
 * name or `<child table>_<link id>`; a link without a written action has
 * no clause, which the server keeps as `NO ACTION`.
 */
export const EXAMPLE_FOREIGN_KEYS: readonly CatalogForeignKey[] = sortKeys([
  fk(
    'ADDRESS',
    'ADDRESS_customer_has_address',
    ['CUST_NO'],
    'CUSTOMER',
    ['CUST_NO'],
    'CASCADE',
  ),
  fk(
    'CATEGORY',
    'CATEGORY_category_has_subcategory',
    ['PARENT_CTGR_NO'],
    'CATEGORY',
    ['CTGR_NO'],
  ),
  fk(
    'CORPORATE_CUSTOMER',
    'CORPORATE_CUSTOMER_customer_is_corporate',
    ['CUST_NO'],
    'CUSTOMER',
    ['CUST_NO'],
  ),
  fk(
    'ORDERS',
    'FK_ORDERS_CUSTOMER',
    ['CUST_NO'],
    'CUSTOMER',
    ['CUST_NO'],
    'RESTRICT',
    'RESTRICT',
  ),
  fk(
    'ORDERS',
    'ORDERS_order_bills_to',
    ['BILL_ADDR_NO'],
    'ADDRESS',
    ['ADDR_NO'],
    'SET NULL',
  ),
  fk('ORDERS', 'ORDERS_order_ships_to', ['SHIP_ADDR_NO'], 'ADDRESS', [
    'ADDR_NO',
  ]),
  fk(
    'ORDER_ITEM',
    'ORDER_ITEM_order_contains_item',
    ['ORD_NO'],
    'ORDERS',
    ['ORD_NO'],
    'CASCADE',
  ),
  fk(
    'ORDER_ITEM',
    'ORDER_ITEM_product_ordered_as_item',
    ['PROD_NO'],
    'PRODUCT',
    ['PROD_NO'],
  ),
  fk(
    'PERSONAL_CUSTOMER',
    'PERSONAL_CUSTOMER_customer_is_personal',
    ['CUST_NO'],
    'CUSTOMER',
    ['CUST_NO'],
  ),
  fk(
    'PRODUCT',
    'PRODUCT_category_classifies_product',
    ['CTGR_NO'],
    'CATEGORY',
    ['CTGR_NO'],
  ),
  fk(
    'PRODUCT_TAG',
    'PRODUCT_TAG_product_tag_product',
    ['PROD_NO'],
    'PRODUCT',
    ['PROD_NO'],
    'CASCADE',
  ),
  fk(
    'PRODUCT_TAG',
    'PRODUCT_TAG_product_tag_tag',
    ['TAG_NO'],
    'TAG',
    ['TAG_NO'],
    'CASCADE',
  ),
]);

/**
 * The table model's foreign keys (`testing/ddl/table-model.ts`): the
 * links of its model, named `<child table>_<link id>`, columns in the
 * order of the referenced key. `linked` is the linked schema's name.
 */
export function tableModelForeignKeys(
  dialect: DbDialect,
  linked: string,
): CatalogForeignKey[] {
  const actions =
    dialect === 'postgresql'
      ? ['cascade', 'restrict', 'set-null', 'set-default', 'none']
      : ['cascade', 'restrict', 'set-null', 'none'];
  const out: CatalogForeignKey[] = [];
  for (const action of actions) {
    const table = `act_${action.replace('-', '_')}`;
    const rule = RULES[action]!;
    out.push(
      fk(
        table,
        `${table}_${table}_ref`,
        ['pid'],
        'act_parent',
        ['id'],
        rule,
        rule,
      ),
    );
  }
  out.push(
    fk('ak_child', 'ak_child_ak_ref', ['pcode'], 'ak_parent', ['code']),
    fk('auto_child', 'auto_child_auto_ref', ['parent_id'], 'auto_parent', [
      'id',
    ]),
    fk('lv2', 'lv2_lv1_lv2', ['k1'], 'lv1', ['k1']),
    fk('lv3', 'lv3_lv2_lv3', ['k1', 'k2'], 'lv2', ['k1', 'k2']),
    fk('mut_a', 'mut_a_mut_ba', ['b_id'], 'mut_b', ['id']),
    fk('mut_b', 'mut_b_mut_ab', ['a_id'], 'mut_a', ['id']),
    fk('node', 'node_node_up', ['up'], 'node', ['id']),
    fk('uni_c', 'uni_c_uni_ac', ['id'], 'uni_a', ['id']),
    fk('uni_c', 'uni_c_uni_bc', ['id'], 'uni_b', ['id']),
    fk('uses_ext', 'uses_ext_ext_ref', ['ext_id'], `${linked}.EXT`, ['ext_id']),
  );
  return sortKeys(out);
}

/** Appendix A's "카탈로그" text for each column of the table `types`. */
export const TABLE_MODEL_TYPES: Readonly<
  Record<DbDialect, Readonly<Record<string, string>>>
> = {
  postgresql: {
    id: 'integer',
    s10: 'character varying(10)',
    s_none: 'text',
    i: 'integer',
    d15_2: 'numeric(15,2)',
    d15: 'numeric(15,0)',
    d_none: 'numeric',
    f_none: 'double precision',
    f10: 'real',
    f30: 'double precision',
    b: 'boolean',
    dt: 'date',
    t_none: 'time without time zone',
    t3: 'time(3) without time zone',
    ts_none: 'timestamp without time zone',
    ts6: 'timestamp(6) without time zone',
    bin16: 'bytea',
    bin_none: 'bytea',
    j: 'json',
    u: 'uuid',
  },
  mysql: {
    id: 'int',
    s10: 'varchar(10)',
    s_none: 'longtext',
    i: 'int',
    d15_2: 'decimal(15,2)',
    d15: 'decimal(15,0)',
    d_none: 'decimal(10,0)',
    f_none: 'double',
    f10: 'float',
    f30: 'double',
    b: 'tinyint(1)',
    dt: 'date',
    t_none: 'time',
    t3: 'time(3)',
    ts_none: 'datetime',
    ts6: 'datetime(6)',
    bin16: 'varbinary(16)',
    bin_none: 'longblob',
    j: 'json',
    u: 'char(36)',
  },
};

const isLinked = (model: Model, entity: EntityData): boolean => {
  const schema = entity.physical?.schema;
  return (
    schema !== undefined &&
    (model.manifest?.data.schemas ?? []).some(
      (one) => one.name === schema && one.role === 'linked',
    )
  );
};

/** The entities the DDL makes tables of: not `logical`, not `linked`. */
export const tableEntities = (model: Model): EntityData[] =>
  model.entities
    .map((item) => item.data)
    .filter((entity) => entity.scope !== 'logical' && !isLinked(model, entity));

/** The physical name of each table entity, in code unit order. */
export const modelTables = (model: Model): string[] =>
  tableEntities(model)
    .map((entity) => entity.physical!.name!)
    .sort(compareCodeUnits);

/**
 * The comments the model gives: each table's entity name and each
 * column's attribute name, keyed `<table>` and `<table>.<column>`.
 * A name that only repeats the physical one has none, which the database
 * tells as `none` (U-14).
 */
export function modelComments<None extends string | null>(
  model: Model,
  none: None,
): Record<string, string | None> {
  const out: Record<string, string | None> = {};
  const commentOf = (logical: string, physical: string) =>
    logical === physical ? none : logical;
  for (const entity of tableEntities(model)) {
    const table = entity.physical!.name!;
    out[table] = commentOf(entity.name, table);
    for (const attribute of entity.attributes) {
      if (attribute.scope === 'logical') continue;
      const column = attribute.physical!.name!;
      out[`${table}.${column}`] = commentOf(attribute.name, column);
    }
  }
  return out;
}

/** The columns of each table in the model's order: `<table>` → names. */
export function modelColumns(model: Model): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const entity of tableEntities(model)) {
    out[entity.physical!.name!] = entity.attributes
      .filter((attribute) => attribute.scope !== 'logical')
      .map((attribute) => attribute.physical!.name!);
  }
  return out;
}

/** The primary key columns of each table that has one: `<table>` → names. */
export function modelPrimaryKeys(model: Model): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const entity of tableEntities(model)) {
    const key = (entity.keys ?? []).find((one) => one.kind === 'primary');
    if (key === undefined) continue;
    out[entity.physical!.name!] = key.attributes.map(
      (id) =>
        entity.attributes.find((attribute) => attribute.id === id)!.physical!
          .name!,
    );
  }
  return out;
}

/** The entity whose table is `table`. */
export const entityOf = (model: Model, table: string): EntityData =>
  tableEntities(model).find((entity) => entity.physical!.name === table)!;

const columnOrder = (a: CatalogColumn, b: CatalogColumn): number =>
  compareCodeUnits(a.table, b.table) || a.position - b.position;

export const sortColumns = <T extends CatalogColumn>(columns: T[]): T[] =>
  columns.sort(columnOrder);

export function sortKeys<T extends { table: string; name: string }>(
  keys: T[],
): T[] {
  return keys.sort(
    (a, b) =>
      compareCodeUnits(a.table, b.table) || compareCodeUnits(a.name, b.name),
  );
}
