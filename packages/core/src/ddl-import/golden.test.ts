import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { ddlDialects } from '../ddl/dialects/index.js';
import { exportDdl } from '../ddl/export.js';
import { serializeModel } from '../model/serialize.js';
import type { AttributeData, Model } from '../model/types.js';
import { exampleModel } from '../testing/editing.js';
import { validateModel } from '../validate/index.js';
import { importDdl } from './import.js';
import type { DdlImport, DdlImportDialect } from './types.js';

const both: DdlImportDialect[] = ['postgresql', 'mysql'];

const golden = (dialect: DdlImportDialect): string =>
  readFileSync(
    new URL(`../ddl/golden/shop.${dialect}.sql`, import.meta.url),
    'utf8',
  );

const shop = (dialect: DdlImportDialect): DdlImport =>
  importDdl(golden(dialect), dialect, { modelId: 'shop' });

const attributes = (model: Model): AttributeData[] =>
  model.entities.flatMap(({ data }) => data.attributes);

const countBy = (values: string[]): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const value of values) out[value] = (out[value] ?? 0) + 1;
  return out;
};

const fileOf = (dialect: DdlImportDialect, file: string): string =>
  serializeModel(shop(dialect).model!).find((f) => f.file === file)!.text;

// Appendix C: the expected values of the golden DDL.
const ENTITY_IDS = [
  'address',
  'category',
  'corporate_customer',
  'customer',
  'order_item',
  'orders',
  'personal_customer',
  'product',
  'product_tag',
  'tag',
];

const RELATIONSHIPS = [
  [
    'category_classifies_product',
    'non-identifying',
    'category',
    'product',
    undefined,
    undefined,
  ],
  [
    'category_has_subcategory',
    'non-identifying',
    'category',
    'category',
    { parent: 'zero-or-one' },
    undefined,
  ],
  [
    'customer_has_address',
    'non-identifying',
    'customer',
    'address',
    undefined,
    { parentDelete: 'cascade' },
  ],
  [
    'customer_is_corporate',
    'identifying',
    'customer',
    'corporate_customer',
    { child: 'zero-or-one' },
    undefined,
  ],
  [
    'customer_is_personal',
    'identifying',
    'customer',
    'personal_customer',
    { child: 'zero-or-one' },
    undefined,
  ],
  [
    'fk_orders_customer',
    'non-identifying',
    'customer',
    'orders',
    undefined,
    { parentUpdate: 'restrict', parentDelete: 'restrict' },
  ],
  [
    'order_bills_to',
    'non-identifying',
    'address',
    'orders',
    { parent: 'zero-or-one' },
    { parentDelete: 'set-null' },
  ],
  [
    'order_contains_item',
    'identifying',
    'orders',
    'order_item',
    undefined,
    { parentDelete: 'cascade' },
  ],
  [
    'order_ships_to',
    'non-identifying',
    'address',
    'orders',
    undefined,
    undefined,
  ],
  [
    'product_ordered_as_item',
    'non-identifying',
    'product',
    'order_item',
    undefined,
    undefined,
  ],
  [
    'product_tag_product',
    'identifying',
    'product',
    'product_tag',
    undefined,
    { parentDelete: 'cascade' },
  ],
  [
    'product_tag_tag',
    'identifying',
    'tag',
    'product_tag',
    undefined,
    { parentDelete: 'cascade' },
  ],
] as const;

// Appendix C as of 307e03e: prettier later turned the quotes to '0.1' (D-06).
const MODEL_YAML = (dialect: DdlImportDialect) => `formatVersion: "0.1"
id: shop
name: shop
targets:
  - dbms: ${dialect}
`;

const LAYOUT_JSON = `{
  "formatVersion": "0.1",
  "subjectArea": "all",
  "nodes": {
    "address": { "x": 40, "y": 40 },
    "category": { "x": 380, "y": 40 },
    "corporate_customer": { "x": 720, "y": 40 },
    "customer": { "x": 1060, "y": 40 },
    "order_item": { "x": 40, "y": 240 },
    "orders": { "x": 380, "y": 240 },
    "personal_customer": { "x": 720, "y": 240 },
    "product": { "x": 1060, "y": 240 },
    "product_tag": { "x": 40, "y": 480 },
    "tag": { "x": 380, "y": 480 }
  }
}
`;

const ORDERS_YAML = (dialect: DdlImportDialect) => `id: orders
name: 주문
nameSource: comment
physical:
  name: ORDERS
attributes:
  - id: ord_no
    name: 주문번호
    type:
      base: integer
    nullable: false
    physical:
      name: ORD_NO
      types:
        ${dialect}: bigint
    nameSource: comment
  - id: cust_no
    name: 고객번호
    type:
      base: integer
    nullable: false
    physical:
      name: CUST_NO
      types:
        ${dialect}: bigint
    migratedFrom:
      - relationship: fk_orders_customer
        attribute: cust_no
    nameSource: comment
  - id: ship_addr_no
    name: 배송주소번호
    type:
      base: integer
    nullable: false
    physical:
      name: SHIP_ADDR_NO
      types:
        ${dialect}: bigint
    migratedFrom:
      - relationship: order_ships_to
        attribute: addr_no
    rolenamed: true
    nameSource: comment
  - id: bill_addr_no
    name: 청구주소번호
    type:
      base: integer
    physical:
      name: BILL_ADDR_NO
      types:
        ${dialect}: bigint
    migratedFrom:
      - relationship: order_bills_to
        attribute: addr_no
    rolenamed: true
    nameSource: comment
  - id: ord_dtm
    name: 주문일시
    type:
      base: datetime
    nullable: false
    physical:
      name: ORD_DTM
    nameSource: comment
  - id: created_at
    name: 생성일시
    type:
      base: datetime
    nullable: false
    default:
      expression: CURRENT_TIMESTAMP
    physical:
      name: CREATED_AT
    nameSource: comment
keys:
  - id: pk
    kind: primary
    attributes:
      - ord_no
  - id: ix_orders_cust_dtm
    kind: inversion
    attributes:
      - cust_no
      - ord_dtm
    physical:
      name: IX_ORDERS_CUST_DTM
`;

describe('기준 DDL 가져오기', () => {
  test.each(both)('%s: no issues and the counts of AC-01', (dialect) => {
    const result = shop(dialect);
    expect(result.issues).toEqual([]);
    expect(result.counts).toEqual({
      statements: {
        imported: dialect === 'mysql' ? 22 : 68,
        ignored: 0,
        unsupported: 0,
        unparsed: 0,
      },
      entities: 10,
      attributes: 35,
      primaryKeys: 10,
      alternateKeys: 3,
      inversionKeys: 1,
      relationships: 12,
      subjectAreas: 1,
    });
  });

  test.each(both)(
    '%s: the entities, with the logical names of the example',
    async (dialect) => {
      const model = shop(dialect).model!;
      expect(model.entities.map((e) => e.data.id)).toEqual(ENTITY_IDS);
      const example = await exampleModel();
      for (const { data } of model.entities) {
        expect(data.nameSource).toBe('comment');
        expect(data.physical?.schema).toBeUndefined();
        const same = example.entities.find(
          (e) => e.data.physical?.name === data.physical?.name,
        )!;
        expect(data.name).toBe(same.data.name);
      }
      expect(
        model.entities.find((e) => e.data.id === 'orders')!.data.name,
      ).toBe('주문');
    },
  );

  test.each(both)('%s: the numbers of the attributes', (dialect) => {
    const all = attributes(shop(dialect).model!);
    expect(all).toHaveLength(35);
    expect(all.filter((a) => a.nullable === false)).toHaveLength(29);
    expect(all.filter((a) => a.nameSource === 'comment')).toHaveLength(35);
    expect(countBy(all.map((a) => a.type!.base))).toEqual({
      integer: 20,
      string: 9,
      datetime: 2,
      decimal: 2,
      date: 1,
      json: 1,
    });
    const types = all.flatMap((a) =>
      a.physical?.types === undefined ? [] : [a.physical.types],
    );
    expect(types.every((t) => Object.keys(t).join() === dialect)).toBe(true);
    expect(countBy(types.map((t) => t[dialect]!))).toEqual(
      dialect === 'postgresql' ? { bigint: 18, jsonb: 1 } : { bigint: 18 },
    );
    const migrated = all.filter((a) => a.migratedFrom !== undefined);
    expect(migrated).toHaveLength(12);
    expect(migrated.every((a) => a.migratedFrom!.length === 1)).toBe(true);
  });

  test.each(both)('%s: the defaults and the role names', (dialect) => {
    const model = shop(dialect).model!;
    const where = (pick: (a: AttributeData) => boolean) =>
      model.entities.flatMap(({ data }) =>
        data.attributes.filter(pick).map((a) => `${data.id}.${a.id}`),
      );
    expect(
      model.entities.flatMap(({ data }) =>
        data.attributes
          .filter((a) => a.default !== undefined)
          .map((a) => [`${data.id}.${a.id}`, a.default]),
      ),
    ).toEqual([
      ['order_item.qty', 1],
      ['orders.created_at', { expression: 'CURRENT_TIMESTAMP' }],
    ]);
    expect(where((a) => a.rolenamed === true).sort()).toEqual([
      'category.parent_ctgr_no',
      'orders.bill_addr_no',
      'orders.ship_addr_no',
    ]);
  });

  test.each(both)('%s: the keys', (dialect) => {
    const model = shop(dialect).model!;
    const keys = model.entities.flatMap(({ data }) =>
      (data.keys ?? []).map((k) => [
        data.id,
        k.kind,
        k.id,
        k.physical?.name ?? null,
      ]),
    );
    const pg = dialect === 'postgresql';
    expect(keys.filter((k) => k[1] === 'primary')).toEqual(
      ENTITY_IDS.map((id) =>
        id === 'customer' && pg
          ? [id, 'primary', 'pk_customer', 'PK_CUSTOMER']
          : [id, 'primary', 'pk', null],
      ),
    );
    expect(keys.filter((k) => k[1] !== 'primary').sort()).toEqual([
      ['corporate_customer', 'alternate', 'ak_biz_reg_no', null],
      ['customer', 'alternate', 'uk_customer_email', 'UK_CUSTOMER_EMAIL'],
      ['orders', 'inversion', 'ix_orders_cust_dtm', 'IX_ORDERS_CUST_DTM'],
      ['tag', 'alternate', 'ak_tag_nm', null],
    ]);
    expect(keys.filter((k) => k[3] !== null)).toHaveLength(pg ? 3 : 2);
  });

  test.each(both)('%s: the twelve relationships', (dialect) => {
    const model = shop(dialect).model!;
    expect(
      model.relationships.map(({ data }) => [
        data.id,
        data.kind,
        data.parent,
        data.child,
        data.cardinality,
        data.referentialIntegrity,
      ]),
    ).toEqual(RELATIONSHIPS.map((row) => [...row]));
    expect(
      model.relationships.flatMap(({ data }) =>
        data.physical === undefined ? [] : [[data.id, data.physical]],
      ),
    ).toEqual([['fk_orders_customer', { name: 'FK_ORDERS_CUSTOMER' }]]);
  });

  test('the other eleven relationship ids are ids of the example', async () => {
    const example = await exampleModel();
    const ids = new Set([
      ...example.relationships.map((r) => r.data.id),
      ...example.subtypes.flatMap((s) => s.data.members.map((m) => m.id)),
    ]);
    for (const [id] of RELATIONSHIPS) {
      if (id !== 'fk_orders_customer') expect(ids.has(id)).toBe(true);
    }
  });

  test.each(both)('%s: the 25 files', (dialect) => {
    expect(serializeModel(shop(dialect).model!).map((f) => f.file)).toEqual(
      [
        'model.yaml',
        ...ENTITY_IDS.map((id) => `entities/${id}.yaml`),
        ...RELATIONSHIPS.map(([id]) => `relationships/${id}.yaml`),
        'subject-areas/all.yaml',
        'layouts/all.json',
      ].sort(),
    );
  });

  test.each(both)('%s: model.yaml is the text of appendix C', (dialect) => {
    expect(fileOf(dialect, 'model.yaml')).toBe(MODEL_YAML(dialect));
  });

  test.each(both)(
    '%s: entities/orders.yaml is the text of appendix C',
    (dialect) => {
      expect(fileOf(dialect, 'entities/orders.yaml')).toBe(
        ORDERS_YAML(dialect),
      );
    },
  );

  test.each(both)(
    '%s: layouts/all.json is the text of appendix C',
    (dialect) => {
      expect(fileOf(dialect, 'layouts/all.json')).toBe(LAYOUT_JSON);
    },
  );

  test.each(both)('%s: one area all with the ten entities', (dialect) => {
    const model = shop(dialect).model!;
    expect(
      model.subjectAreas.map(({ file, data }) => ({ file, data })),
    ).toEqual([
      {
        file: 'subject-areas/all.yaml',
        data: { id: 'all', name: '전체', entities: ENTITY_IDS },
      },
    ]);
    expect(model.manifest!.data.schemas).toBeUndefined();
    expect(model.manifest!.data.areaGroups).toBeUndefined();
  });

  test.each(both)('%s: validateModel has no issue', (dialect) => {
    expect(validateModel(shop(dialect).model!)).toEqual([]);
  });

  test.each(both)(
    '%s: changing a result does not change the next one',
    (dialect) => {
      const first = shop(dialect);
      const copy = structuredClone(first);
      first.model!.entities.pop();
      first.model!.manifest!.data.name = 'changed';
      first.issues.push({ code: 'internal', severity: 'error', message: 'x' });
      first.counts.statements.imported = 0;
      expect(shop(dialect)).toEqual(copy);
    },
  );

  test.each(both)(
    '%s: the exported DDL is the golden file to the byte (FR-11)',
    (dialect) => {
      const text = golden(dialect);
      const exported = exportDdl(shop(dialect).model!, ddlDialects[dialect]);
      expect(exported.issues.filter((i) => i.severity === 'error')).toEqual([]);
      expect(
        Buffer.from(exported.text, 'utf8').equals(Buffer.from(text, 'utf8')),
      ).toBe(true);
      expect(Buffer.byteLength(exported.text, 'utf8')).toBe(
        dialect === 'postgresql' ? 6560 : 4767,
      );
    },
  );

  test.each(both)(
    '%s: without modelId only the second line differs',
    (dialect) => {
      const text = golden(dialect);
      const model = importDdl(text, dialect).model!;
      const exported = exportDdl(model, ddlDialects[dialect]).text.split('\n');
      const lines = text.split('\n');
      expect(exported).toHaveLength(lines.length);
      expect(exported[1]).toBe('-- model: imported');
      expect(lines[1]).toBe('-- model: shop');
      expect(exported.filter((line, k) => line !== lines[k])).toEqual([
        '-- model: imported',
      ]);
    },
  );
});
