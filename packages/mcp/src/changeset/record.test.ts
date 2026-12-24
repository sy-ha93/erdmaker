import { createEditor, loadModel, type ReadonlyModel } from '@erdmaker/core';
import { beforeAll, describe, expect, test } from 'vitest';
import { exampleCopy, memoryFs } from '../../testing/files.js';
import {
  checkRecord,
  recordExpectedKeys,
  recordGenerated,
  recordGeneratedKeys,
} from './record.js';
import type { GeneratedAttribute, GeneratedKey } from './types.js';

type Commands = Record<string, unknown>[];

let example: ReadonlyModel;

beforeAll(async () => {
  example = (await loadModel(memoryFs(exampleCopy()), '')).model;
});

/** Runs `commands` as one batch with the core and gives the model it made. */
function run(model: ReadonlyModel, commands: Commands): ReadonlyModel {
  const result = createEditor(model).execute({ type: 'batch', commands });
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  return result.model;
}

/** The five commands of appendix D.6, ids written. */
const D6_COMMANDS: Commands = [
  {
    type: 'entity.create',
    name: '배송',
    physical: { name: 'DELIVERY' },
    id: 'delivery',
  },
  {
    type: 'attribute.create',
    entity: 'delivery',
    name: '배송번호',
    domain: 'number',
    nullable: false,
    physical: { name: 'DLVR_NO' },
    id: 'dlvr_no',
  },
  {
    type: 'attribute.create',
    entity: 'delivery',
    name: '배송일시',
    domain: 'datetime',
    physical: { name: 'DLVR_DTM' },
    id: 'dlvr_dtm',
  },
  {
    type: 'key.create',
    entity: 'delivery',
    kind: 'primary',
    attributes: ['dlvr_no'],
    id: 'pk',
  },
  {
    type: 'relationship.create',
    kind: 'non-identifying',
    parent: 'order',
    child: 'delivery',
    verbPhrase: { parentToChild: '배송된다' },
    id: 'order_delivery',
  },
];

/** A `delivery` without a primary key (appendix D, "키 ID의 충돌"). */
const KEYLESS_DELIVERY: Commands = [
  {
    type: 'entity.create',
    name: '배송',
    physical: { name: 'DELIVERY' },
    id: 'delivery',
  },
  {
    type: 'attribute.create',
    entity: 'delivery',
    name: '배송순번',
    id: 'seq',
    domain: 'number',
    nullable: false,
  },
];

const IDENTIFYING_ORDER_DELIVERY = {
  type: 'relationship.create',
  kind: 'identifying',
  parent: 'order',
  child: 'delivery',
  id: 'order_delivery',
};

const ORD_NO_TO_DELIVERY: GeneratedAttribute = {
  entity: 'delivery',
  attribute: 'ord_no',
  relationship: 'order_delivery',
  parentAttribute: 'ord_no',
};

const DELIVERY_PK: GeneratedKey = {
  entity: 'delivery',
  key: 'pk',
  kind: 'primary',
};

/** A `delivery` with only its first four commands of appendix D.6 in the files. */
const withDelivery = () => run(example, D6_COMMANDS.slice(0, 4));

describe('기록: generated (FR-04)', () => {
  test('the batch of appendix D gives one', () => {
    const after = run(example, D6_COMMANDS);
    expect(recordGenerated(example, after)).toEqual([ORD_NO_TO_DELIVERY]);
  });

  test('an identifying relationship from a new parent reaches the grandchild', () => {
    const after = run(example, [
      { type: 'entity.create', name: '지역', id: 'region' },
      {
        type: 'attribute.create',
        entity: 'region',
        name: '지역코드',
        id: 'region_cd',
        domain: 'number',
        nullable: false,
      },
      {
        type: 'key.create',
        entity: 'region',
        kind: 'primary',
        attributes: ['region_cd'],
        id: 'pk',
      },
      {
        type: 'relationship.create',
        kind: 'identifying',
        parent: 'region',
        child: 'order',
      },
    ]);
    expect(recordGenerated(example, after)).toEqual([
      {
        entity: 'order',
        attribute: 'region_cd',
        relationship: 'region_order',
        parentAttribute: 'region_cd',
      },
      {
        entity: 'order_item',
        attribute: 'region_cd',
        relationship: 'order_contains_item',
        parentAttribute: 'region_cd',
      },
    ]);
  });

  test('key.update that adds to the primary key of order makes order_item.ord_div', () => {
    const after = run(example, [
      {
        type: 'attribute.create',
        entity: 'order',
        name: '주문구분',
        id: 'ord_div',
        domain: 'number',
        nullable: false,
      },
      {
        type: 'key.update',
        entity: 'order',
        id: 'pk',
        set: { attributes: ['ord_no', 'ord_div'] },
      },
    ]);
    expect(recordGenerated(example, after)).toEqual([
      {
        entity: 'order_item',
        attribute: 'ord_div',
        relationship: 'order_contains_item',
        parentAttribute: 'ord_div',
      },
    ]);
  });

  test('an attribute made by a rolename', () => {
    const after = run(example, [
      {
        type: 'relationship.create',
        kind: 'non-identifying',
        parent: 'order',
        child: 'order',
        rolenames: {
          ord_no: {
            name: '원주문번호',
            id: 'org_ord_no',
            physical: { name: 'ORG_ORD_NO' },
          },
        },
      },
    ]);
    expect(recordGenerated(example, after)).toEqual([
      {
        entity: 'order',
        attribute: 'org_ord_no',
        relationship: 'order_order',
        parentAttribute: 'ord_no',
      },
    ]);
  });

  test('nothing when the run migrates nothing new', () => {
    const after = run(example, [
      { type: 'entity.update', id: 'tag', set: { name: '꼬리표' } },
    ]);
    expect(recordGenerated(example, after)).toEqual([]);
  });

  test('in code unit order of the four values', () => {
    const attribute = (
      id: string,
      migratedFrom: { relationship: string; attribute: string }[],
    ) => ({ id, name: id, migratedFrom });
    const model = (attributes: object[], other: object[]) =>
      ({
        dir: '',
        entities: [
          { file: 'entities/b.yaml', data: { id: 'b', name: 'b', attributes } },
          {
            file: 'entities/a.yaml',
            data: { id: 'a', name: 'a', attributes: other },
          },
        ],
        relationships: [],
        subtypes: [],
        subjectAreas: [],
        layouts: [],
        dictionaries: [],
      }) as unknown as ReadonlyModel;
    const before = model([], []);
    const after = model(
      [
        attribute('y', [
          { relationship: 'r_b', attribute: 'p' },
          { relationship: 'r_a', attribute: 'q' },
          { relationship: 'r_a', attribute: 'P' },
        ]),
        attribute('x', [{ relationship: 'r', attribute: 'p' }]),
      ],
      [attribute('z', [{ relationship: 'r', attribute: 'p' }])],
    );
    expect(recordGenerated(before, after)).toEqual([
      { entity: 'a', attribute: 'z', relationship: 'r', parentAttribute: 'p' },
      { entity: 'b', attribute: 'x', relationship: 'r', parentAttribute: 'p' },
      {
        entity: 'b',
        attribute: 'y',
        relationship: 'r_a',
        parentAttribute: 'P',
      },
      {
        entity: 'b',
        attribute: 'y',
        relationship: 'r_a',
        parentAttribute: 'q',
      },
      {
        entity: 'b',
        attribute: 'y',
        relationship: 'r_b',
        parentAttribute: 'p',
      },
    ]);
  });
});

describe('기록: generatedKeys (FR-04)', () => {
  test('an identifying relationship to a child without a primary key gives one', () => {
    const before = run(example, KEYLESS_DELIVERY);
    const commands = [IDENTIFYING_ORDER_DELIVERY];
    const after = run(before, commands);
    expect(recordGeneratedKeys(before, after, commands)).toEqual([DELIVERY_PK]);
  });

  test('key.create with its id written gives none', () => {
    const after = run(example, D6_COMMANDS);
    expect(recordGeneratedKeys(example, after, D6_COMMANDS)).toEqual([]);
  });

  test('create_entity with primaryKey, then an identifying relationship, gives none', () => {
    const commands = [
      ...D6_COMMANDS.slice(0, 4),
      { ...IDENTIFYING_ORDER_DELIVERY },
    ];
    const after = run(example, commands);
    expect(recordGeneratedKeys(example, after, commands)).toEqual([]);
  });

  test('key.create without an id is written down', () => {
    const commands = [
      { type: 'entity.create', name: 'x', id: 'x' },
      {
        type: 'attribute.create',
        entity: 'x',
        name: 'x_no',
        id: 'x_no',
        domain: 'number',
        nullable: false,
      },
      {
        type: 'key.create',
        entity: 'x',
        kind: 'alternate',
        attributes: ['x_no'],
      },
    ];
    const after = run(example, commands);
    const key = after.entities
      .find((entity) => entity.data.id === 'x')
      ?.data.keys?.at(0);
    expect(recordGeneratedKeys(example, after, commands)).toEqual([
      { entity: 'x', key: key?.id, kind: 'alternate' },
    ]);
    expect(key?.id).toEqual(expect.any(String));
  });

  test('a key.create of another entity with the same id does not count', () => {
    const before = run(example, KEYLESS_DELIVERY);
    const commands = [
      IDENTIFYING_ORDER_DELIVERY,
      { type: 'entity.create', name: 'x', id: 'x' },
      {
        type: 'attribute.create',
        entity: 'x',
        name: 'x_no',
        id: 'x_no',
        domain: 'number',
        nullable: false,
      },
      {
        type: 'key.create',
        entity: 'x',
        kind: 'primary',
        attributes: ['x_no'],
        id: 'pk',
      },
    ];
    const after = run(before, commands);
    expect(recordGeneratedKeys(before, after, commands)).toEqual([DELIVERY_PK]);
  });

  test('none when the same batch deletes the relationship again', () => {
    const before = run(example, KEYLESS_DELIVERY);
    const commands = [
      IDENTIFYING_ORDER_DELIVERY,
      { type: 'relationship.delete', id: 'order_delivery' },
    ];
    const after = run(before, commands);
    expect(recordGeneratedKeys(before, after, commands)).toEqual([]);
  });

  test('relationship.update to identifying is written down', () => {
    const before = run(example, [
      ...KEYLESS_DELIVERY,
      { ...IDENTIFYING_ORDER_DELIVERY, kind: 'non-identifying' },
    ]);
    const commands = [
      {
        type: 'relationship.update',
        id: 'order_delivery',
        set: { kind: 'identifying' },
      },
    ];
    const after = run(before, commands);
    expect(recordGeneratedKeys(before, after, commands)).toEqual([DELIVERY_PK]);
  });

  test('a key id that any entity of that id had before is not new', () => {
    const entity = (file: string, keys: object[]) => ({
      file,
      data: { id: 'dup', name: 'dup', attributes: [], keys },
    });
    const model = (first: object[], second: object[]) =>
      ({
        dir: '',
        entities: [
          entity('entities/a.yaml', first),
          entity('entities/b.yaml', second),
        ],
        relationships: [],
        subtypes: [],
        subjectAreas: [],
        layouts: [],
        dictionaries: [],
      }) as unknown as ReadonlyModel;
    const pk = { id: 'pk', kind: 'primary', attributes: [] };
    const before = model([], [pk]);
    const after = model([pk], [pk]);
    expect(recordGeneratedKeys(before, after, [])).toEqual([]);
  });

  test('in code unit order of entity, then key', () => {
    const model = (keys: Record<string, string[]>) =>
      ({
        dir: '',
        entities: Object.entries(keys).map(([id, ids]) => ({
          file: `entities/${id}.yaml`,
          data: {
            id,
            name: id,
            attributes: [],
            keys: ids.map((key) => ({
              id: key,
              kind: 'alternate',
              attributes: [],
            })),
          },
        })),
        relationships: [],
        subtypes: [],
        subjectAreas: [],
        layouts: [],
        dictionaries: [],
      }) as unknown as ReadonlyModel;
    const before = model({ b: [], a: [] });
    const after = model({ b: ['k_b', 'K', 'k'], a: ['z'] });
    expect(recordGeneratedKeys(before, after, [])).toEqual([
      { entity: 'a', key: 'z', kind: 'alternate' },
      { entity: 'b', key: 'K', kind: 'alternate' },
      { entity: 'b', key: 'k', kind: 'alternate' },
      { entity: 'b', key: 'k_b', kind: 'alternate' },
    ]);
  });
});

describe('기록 확인 (FR-04, 부록 C.2)', () => {
  test('passes when the files are as they were', () => {
    const before = withDelivery();
    const commands = [
      { ...IDENTIFYING_ORDER_DELIVERY, kind: 'non-identifying' },
      {
        type: 'attribute.update',
        entity: 'delivery',
        id: 'ord_no',
        set: { name: '배송주문번호' },
      },
    ];
    const after = run(before, commands);
    const record = {
      generated: recordGenerated(before, after),
      generatedKeys: recordGeneratedKeys(before, after, commands),
    };
    expect(record).toEqual({
      generated: [ORD_NO_TO_DELIVERY],
      generatedKeys: [],
    });
    expect(checkRecord('c1', record, before, run(before, commands))).toEqual({
      ok: true,
    });
  });

  test('an unrelated ord_no in delivery (appendix D "ID의 충돌")', () => {
    const commands = [
      { ...IDENTIFYING_ORDER_DELIVERY, kind: 'non-identifying' },
      {
        type: 'attribute.update',
        entity: 'delivery',
        id: 'ord_no',
        set: { name: '배송주문번호' },
      },
    ];
    const changed = run(withDelivery(), [
      {
        type: 'attribute.create',
        entity: 'delivery',
        id: 'ord_no',
        name: '다른번호',
        domain: 'number',
        physical: { name: 'OTHER_NO' },
      },
    ]);
    const after = run(changed, commands);
    expect(
      checkRecord(
        '20261201t093012z-3f9a1c',
        { generated: [ORD_NO_TO_DELIVERY], generatedKeys: [] },
        changed,
        after,
      ),
    ).toEqual({
      ok: false,
      message:
        'Changeset 20261201t093012z-3f9a1c no longer gives the same attribute ids: "delivery.ord_no" is not the attribute migrated from "ord_no" by "order_delivery"',
      generated: ORD_NO_TO_DELIVERY,
    });
  });

  test.each([
    [
      'add_attribute with primaryKey',
      [
        {
          type: 'attribute.create',
          entity: 'delivery',
          name: '배송구분',
          id: 'part',
          domain: 'number',
          nullable: false,
        },
        {
          type: 'key.update',
          entity: 'delivery',
          id: 'pk',
          set: { attributes: ['ord_no', 'part'] },
        },
      ],
    ],
    [
      'rename of the key',
      [
        {
          type: 'key.update',
          entity: 'delivery',
          id: 'pk',
          set: { name: '배송 PK' },
        },
      ],
    ],
  ])(
    'an alternate key pk added outside (appendix D "키 ID의 충돌"): %s',
    (_, more) => {
      const before = run(example, KEYLESS_DELIVERY);
      const commands = [IDENTIFYING_ORDER_DELIVERY, ...more];
      const after = run(before, commands);
      const record = {
        generated: recordGenerated(before, after),
        generatedKeys: recordGeneratedKeys(before, after, commands),
      };
      expect(record.generatedKeys).toEqual([DELIVERY_PK]);
      expect(checkRecord('c1', record, before, after)).toEqual({ ok: true });

      const changed = run(before, [
        {
          type: 'key.create',
          entity: 'delivery',
          id: 'pk',
          kind: 'alternate',
          attributes: ['seq'],
        },
      ]);
      expect(
        checkRecord('c1', record, changed, run(changed, commands)),
      ).toEqual({
        ok: false,
        message:
          'Changeset c1 no longer gives the same key ids: "delivery.pk" is not a primary key made by this changeset',
        generatedKey: DELIVERY_PK,
      });
    },
  );

  test('generated is checked before generatedKeys', () => {
    const missingAttribute = { ...ORD_NO_TO_DELIVERY, entity: 'nope' };
    const missingKey = { ...DELIVERY_PK, entity: 'nope' };
    expect(
      checkRecord(
        'c1',
        { generated: [missingAttribute], generatedKeys: [missingKey] },
        example,
        example,
      ),
    ).toEqual({
      ok: false,
      message:
        'Changeset c1 no longer gives the same attribute ids: "nope.ord_no" is not the attribute migrated from "ord_no" by "order_delivery"',
      generated: missingAttribute,
    });
  });

  test('the first item that does not hold, in the order written', () => {
    const holds = {
      entity: 'order_item',
      attribute: 'ord_no',
      relationship: 'order_contains_item',
      parentAttribute: 'ord_no',
    };
    const second = { ...holds, relationship: 'other' };
    const third = { ...holds, attribute: 'other' };
    expect(
      checkRecord(
        'c1',
        { generated: [holds, second, third] },
        example,
        example,
      ),
    ).toEqual({
      ok: false,
      message:
        'Changeset c1 no longer gives the same attribute ids: "order_item.ord_no" is not the attribute migrated from "ord_no" by "other"',
      generated: second,
    });
  });

  test('more sources and more new keys in the result than written are fine', () => {
    const before = run(example, KEYLESS_DELIVERY);
    const commands = [IDENTIFYING_ORDER_DELIVERY];
    const after = run(before, commands);
    expect(
      checkRecord('c1', { generated: [], generatedKeys: [] }, before, after),
    ).toEqual({ ok: true });
    const extra = run(before, [
      ...commands,
      {
        type: 'relationship.create',
        kind: 'non-identifying',
        parent: 'customer',
        child: 'delivery',
      },
    ]);
    expect(
      checkRecord(
        'c1',
        {
          generated: [ORD_NO_TO_DELIVERY],
          generatedKeys: [DELIVERY_PK],
        },
        before,
        extra,
      ),
    ).toEqual({ ok: true });
  });

  test('a changeset without a record is not checked', () => {
    const before = run(example, KEYLESS_DELIVERY);
    expect(checkRecord('c1', {}, before, example)).toEqual({ ok: true });
  });

  test('a key with another kind in the result does not hold', () => {
    const before = run(example, KEYLESS_DELIVERY);
    const after = run(before, [IDENTIFYING_ORDER_DELIVERY]);
    const alternate = { ...DELIVERY_PK, kind: 'alternate' };
    expect(
      checkRecord('c1', { generatedKeys: [alternate] }, before, after),
    ).toEqual({
      ok: false,
      message:
        'Changeset c1 no longer gives the same key ids: "delivery.pk" is not a alternate key made by this changeset',
      generatedKey: alternate,
    });
  });

  test('with two entities of one id, one that holds is enough', () => {
    const attribute = {
      id: 'a',
      name: 'a',
      migratedFrom: [{ relationship: 'r', attribute: 'p' }],
    };
    const model = (first: object[], keys: object[]) =>
      ({
        dir: '',
        entities: [
          {
            file: 'entities/x.yaml',
            data: { id: 'dup', name: 'x', attributes: [] },
          },
          {
            file: 'entities/y.yaml',
            data: { id: 'dup', name: 'y', attributes: first, keys },
          },
        ],
        relationships: [],
        subtypes: [],
        subjectAreas: [],
        layouts: [],
        dictionaries: [],
      }) as unknown as ReadonlyModel;
    const record = {
      generated: [
        {
          entity: 'dup',
          attribute: 'a',
          relationship: 'r',
          parentAttribute: 'p',
        },
      ],
      generatedKeys: [{ entity: 'dup', key: 'k', kind: 'primary' }],
    };
    const after = model(
      [attribute],
      [{ id: 'k', kind: 'primary', attributes: [] }],
    );
    expect(checkRecord('c1', record, model([], []), after)).toEqual({
      ok: true,
    });
  });
});

describe('기록: 코어가 만든 키의 다른 경우 (리뷰 단계 0·1)', () => {
  test('a pk made outside by another identifying relationship: changeset-stale with the key (spec ch. 8)', () => {
    const before = run(example, KEYLESS_DELIVERY);
    const commands = [IDENTIFYING_ORDER_DELIVERY];
    const after = run(before, commands);
    const record = {
      generated: recordGenerated(before, after),
      generatedKeys: recordGeneratedKeys(before, after, commands),
    };
    expect(record.generatedKeys).toEqual([DELIVERY_PK]);
    const changed = run(before, [
      {
        type: 'relationship.create',
        kind: 'identifying',
        parent: 'customer',
        child: 'delivery',
        id: 'customer_delivery',
      },
    ]);
    expect(checkRecord('c1', record, changed, run(changed, commands))).toEqual({
      ok: false,
      message:
        'Changeset c1 no longer gives the same key ids: "delivery.pk" is not a primary key made by this changeset',
      generatedKey: DELIVERY_PK,
    });
  });

  test('a key id the model had as another kind is not new (rule (a) looks at the id only)', () => {
    const before = run(example, [
      ...KEYLESS_DELIVERY,
      {
        type: 'key.create',
        entity: 'delivery',
        kind: 'alternate',
        attributes: ['seq'],
        id: 'pk',
      },
    ]);
    const commands = [
      {
        type: 'key.update',
        entity: 'delivery',
        id: 'pk',
        set: { kind: 'primary' },
      },
    ];
    const after = run(before, commands);
    const delivery = after.entities.find(
      (entity) => entity.data.id === 'delivery',
    );
    expect(delivery?.data.keys).toEqual([
      expect.objectContaining({ id: 'pk', kind: 'primary' }),
    ]);
    expect(recordGeneratedKeys(before, after, commands)).toEqual([]);
  });
});

describe('기록: 일의 양이 엔터티 수에 비례한다 (리뷰 단계 0·1)', () => {
  /**
   * A model of `n` entities whose `entities` list counts the items read
   * from it. With sources and keys, it is the model after a run; without,
   * the model before.
   */
  function counted(n: number, made: boolean) {
    const reads = { count: 0 };
    const entities = Array.from({ length: n }, (_, i) => ({
      file: `entities/e${i}.yaml`,
      data: {
        id: `e${i}`,
        name: `e${i}`,
        attributes: [
          {
            id: 'a',
            name: 'a',
            ...(made
              ? { migratedFrom: [{ relationship: `r${i}`, attribute: 'p' }] }
              : {}),
          },
        ],
        keys: made ? [{ id: 'k', kind: 'primary', attributes: ['a'] }] : [],
      },
    }));
    const model = {
      dir: '',
      entities: new Proxy(entities, {
        get(target, key, receiver) {
          if (typeof key === 'string' && /^\d+$/.test(key)) reads.count += 1;
          return Reflect.get(target, key, receiver) as unknown;
        },
      }),
      relationships: [],
      subtypes: [],
      subjectAreas: [],
      layouts: [],
      dictionaries: [],
    } as unknown as ReadonlyModel;
    return { model, reads };
  }

  /** The entities read to record a run of `n` entities and check that record. */
  function work(n: number): number {
    const before = counted(n, false);
    const after = counted(n, true);
    const commands = Array.from({ length: n }, (_, i) => ({
      type: 'key.create',
      entity: `e${i}`,
      kind: 'alternate',
      attributes: ['a'],
      id: 'other',
    }));
    const generated = recordGenerated(before.model, after.model);
    const generatedKeys = recordGeneratedKeys(
      before.model,
      after.model,
      commands,
    );
    expect(generated).toHaveLength(n);
    expect(generatedKeys).toHaveLength(n);
    expect(
      checkRecord(
        'c1',
        { generated, generatedKeys },
        before.model,
        after.model,
      ),
    ).toEqual({ ok: true });
    return before.reads.count + after.reads.count;
  }

  test('recording and checking read each entity a fixed number of times', () => {
    const small = work(200);
    const large = work(400);
    expect(small).toBeLessThanOrEqual(4 * 200);
    expect(large).toBeLessThanOrEqual(2 * small);
  });
});

describe('expectedKeys: a key replaced as a whole', () => {
  const commands: Commands = [
    {
      type: 'attribute.create',
      entity: 'order',
      id: 'part',
      name: '구분',
      domain: 'number',
      nullable: false,
    },
    {
      type: 'key.update',
      entity: 'order',
      id: 'pk',
      set: { attributes: ['ord_no', 'part'] },
    },
    { type: 'key.update', entity: 'customer', id: 'pk', set: { name: 'PK' } },
  ];
  const expected = [
    { entity: 'order', key: 'pk', kind: 'primary', attributes: ['ord_no'] },
  ];

  test('only those whose attributes are set, as they are in the model', () => {
    expect(recordExpectedKeys(example, commands)).toEqual(expected);
    expect(
      recordExpectedKeys(example, [
        { type: 'key.delete', entity: 'order', id: 'pk' },
        { type: 'key.delete', entity: 'order', id: 'nope' },
      ]),
    ).toEqual(expected);
  });

  test('the key given another attribute meanwhile: stale, or that one would be lost', () => {
    const meanwhile = run(example, [
      {
        type: 'attribute.create',
        entity: 'order',
        id: 'seq',
        name: '순번',
        domain: 'number',
        nullable: false,
      },
      {
        type: 'key.update',
        entity: 'order',
        id: 'pk',
        set: { attributes: ['ord_no', 'seq'] },
      },
    ]);
    const check = (before: ReadonlyModel) =>
      checkRecord(
        'c1',
        { expectedKeys: expected },
        before,
        run(before, commands),
      );
    expect(check(example)).toEqual({ ok: true });
    expect(
      checkRecord(
        'c1',
        { expectedKeys: [{ ...expected[0]!, kind: 'alternate' }] },
        example,
        example,
      ),
    ).toMatchObject({ ok: false });
    expect(check(meanwhile)).toEqual({
      ok: false,
      message:
        'Changeset c1 was made when the key "order.pk" was another: applying it would undo that change',
    });
  });
});
