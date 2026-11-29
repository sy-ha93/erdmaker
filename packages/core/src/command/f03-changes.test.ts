import { describe, expect, test } from 'vitest';
import { loadModel } from '../model/load.js';
import type { Issue, Model, ReadonlyModel } from '../model/types.js';
import {
  adapterFiles,
  cachedExampleFiles,
  exampleModel,
  handModel,
  succeeded,
} from '../testing/editing.js';
import { attr, entity, from, rel, sub } from '../testing/link-models.js';
import {
  broken,
  entityOf,
  relationshipOf,
  scenario,
} from '../testing/link-scenario.js';
import { recordingFileSystem } from '../testing/recording-fs.js';
import { createEditor } from './editor.js';
import { writeChanges } from './write-changes.js';

/**
 * F04 appendix C, a test per row (AC-08): the F03 commands that now
 * propagate, keep their refusal or success, or mean something else.
 */

const error = (
  rule: Issue['rule'],
  file: string,
  path: string,
  message: string,
): Issue => ({ rule, severity: 'error', file, path, message });

/** The model `commands` make from `model`, each accepted. */
function made(model: Model, ...commands: unknown[]): Model {
  const editor = createEditor(model);
  for (const command of commands) succeeded(editor.execute(command));
  return editor.model as Model;
}

const batch = (...commands: unknown[]) => ({ type: 'batch', commands });

/** Runs `command` on the example, saved: what it wrote and removed, and the end; undo saves the example back. */
async function onExample(command: unknown) {
  const files = cachedExampleFiles();
  const fs = recordingFileSystem(files);
  const model = (await loadModel(fs, '')).model as Model;
  const before = await adapterFiles(fs);
  const { editor, result } = scenario(model, command);
  expect(succeeded(result).issues).toEqual([]);
  const end = editor.model;
  const save = await writeChanges(fs, model, end);
  succeeded(editor.undo());
  await writeChanges(fs, end, editor.model);
  expect(await adapterFiles(fs)).toEqual(before);
  return { save, end };
}

/** The refusal of the end check with `issues`, in F03's words. */
const f03Refusal = (issues: Issue[]) => ({
  ok: false,
  code: 'validation',
  message: broken(`${issues[0]!.file}: ${issues[0]!.message}`),
  issues,
});

/** A command on the example refused as F03 refused it; the model stays. */
async function refusedAsBefore(command: unknown, issues: Issue[]) {
  const model = await exampleModel();
  const { editor, result } = scenario(model, command);
  expect(result).toEqual(f03Refusal(issues));
  expect(editor.model).toBe(model);
}

/**
 * 합성 (appendix C): `p` (`a`, `b`, `n`, PK `[a, b]`, AK `ak` `[n]`), `c`
 * without attributes, non-identifying `r` (PK) and `q` (`parentKey: ak`),
 * their targets `c.a`, `c.b`, `c.n`. No error.
 */
const composite = (): Model =>
  made(
    handModel({
      entities: [
        entity(
          'p',
          ['a', 'b', 'n'],
          [
            ['pk', 'primary', ['a', 'b']],
            ['ak', 'alternate', ['n']],
          ],
        ),
        entity('c', []),
      ],
    }),
    {
      type: 'relationship.create',
      id: 'r',
      kind: 'non-identifying',
      parent: 'p',
      child: 'c',
    },
    {
      type: 'relationship.create',
      id: 'q',
      kind: 'non-identifying',
      parent: 'p',
      child: 'c',
      parentKey: 'ak',
    },
  );

/** 작은 모델: `p` (`id`), `c` without attributes, `r` (`p` → `c`), `p` with `keys`. */
const small = (pKeys: [string, 'primary', string[]][] = []): Model =>
  handModel({
    entities: [entity('p', ['id'], pKeys), entity('c', [])],
    relationships: [rel('r', 'non-identifying', 'p', 'c')],
  });

const ids = (model: ReadonlyModel, entityId: string) =>
  entityOf(model, entityId).attributes.map((a) => a.id);

const CUSTOMER_CHILDREN = [
  'address',
  'corporate_customer',
  'order',
  'personal_customer',
];

const custNo = (model: ReadonlyModel, entityId: string) =>
  entityOf(model, entityId).attributes.find((a) => a.id === 'cust_no')!;

describe('바뀐 F03 명령', () => {
  test('entity.delete tag: its relationships go, product_tag loses tag_no and its key is [prod_no]', async () => {
    const { save, end } = await onExample({ type: 'entity.delete', id: 'tag' });
    expect(save).toEqual({
      written: [
        'entities/product_tag.yaml',
        'layouts/catalog.json',
        'subject-areas/catalog.yaml',
      ],
      removed: [
        'entities/tag.yaml',
        'relationships/product_has_tag.yaml',
        'relationships/product_tag_tag.yaml',
      ],
    });
    expect(entityOf(end, 'product_tag').keys).toEqual([
      { id: 'pk', kind: 'primary', attributes: ['prod_no'] },
    ]);
    expect(ids(end, 'product_tag')).toEqual(['prod_no']);
  });

  test('entity.delete customer: the subtype file and two relationships go; four entities lose cust_no', async () => {
    const { save, end } = await onExample({
      type: 'entity.delete',
      id: 'customer',
    });
    expect(save.removed).toEqual([
      'entities/customer.yaml',
      'relationships/customer_has_address.yaml',
      'relationships/customer_places_order.yaml',
      'subtypes/customer_type.yaml',
    ]);
    for (const id of CUSTOMER_CHILDREN) {
      expect(ids(end, id)).not.toContain('cust_no');
    }
    expect(end.subtypes).toEqual([]);
    expect(entityOf(end, 'order').keys).toContainEqual({
      id: 'ie_ord_dtm',
      kind: 'inversion',
      attributes: ['ord_dtm'],
      physical: { name: 'IX_ORDERS_CUST_DTM' },
    });
  });

  test('entity.delete product_tag: product_has_tag loses resolvedBy', async () => {
    const { save, end } = await onExample({
      type: 'entity.delete',
      id: 'product_tag',
    });
    expect(save.removed).toEqual([
      'entities/product_tag.yaml',
      'relationships/product_tag_product.yaml',
      'relationships/product_tag_tag.yaml',
    ]);
    expect(save.written).toContain('relationships/product_has_tag.yaml');
    expect('resolvedBy' in relationshipOf(end, 'product_has_tag')!).toBe(false);
  });

  test('customer.cust_no renamed 고객ID: the four targets that are no rolename follow; five entity files are written', async () => {
    const { save, end } = await onExample({
      type: 'attribute.update',
      entity: 'customer',
      id: 'cust_no',
      set: { name: '고객ID' },
    });
    expect(save).toEqual({
      written: [
        'entities/address.yaml',
        'entities/corporate_customer.yaml',
        'entities/customer.yaml',
        'entities/order.yaml',
        'entities/personal_customer.yaml',
      ],
      removed: [],
    });
    for (const id of CUSTOMER_CHILDREN) {
      expect(custNo(end, id).name).toBe('고객ID');
    }
  });

  test('customer.cust_no to domain code, and to the physical name CUSTOMER_NO: the four follow', async () => {
    const domain = await onExample({
      type: 'attribute.update',
      entity: 'customer',
      id: 'cust_no',
      set: { domain: 'code' },
    });
    const physical = await onExample({
      type: 'attribute.update',
      entity: 'customer',
      id: 'cust_no',
      set: { physical: { name: 'CUSTOMER_NO' } },
    });
    for (const id of CUSTOMER_CHILDREN) {
      expect(custNo(domain.end, id).domain).toBe('code');
      expect(custNo(physical.end, id).physical).toEqual({
        name: 'CUSTOMER_NO',
      });
    }
  });

  test('order.pk [ord_no, ord_dtm]: order_item gets ord_dtm at the end of its primary key', async () => {
    const { end } = await onExample({
      type: 'key.update',
      entity: 'order',
      id: 'pk',
      set: { attributes: ['ord_no', 'ord_dtm'] },
    });
    expect(ids(end, 'order_item')).toEqual([
      'ord_no',
      'line_no',
      'prod_no',
      'qty',
      'unit_price',
      'ord_dtm',
    ]);
    expect(entityOf(end, 'order_item').keys).toEqual([
      {
        id: 'pk',
        kind: 'primary',
        attributes: ['ord_no', 'line_no', 'ord_dtm'],
      },
    ]);
  });

  test('order.pk [ord_dtm]: order_item.ord_no goes and ord_dtm comes; the key is [line_no, ord_dtm]', async () => {
    const { end } = await onExample({
      type: 'key.update',
      entity: 'order',
      id: 'pk',
      set: { attributes: ['ord_dtm'] },
    });
    expect(ids(end, 'order_item')).toEqual([
      'line_no',
      'prod_no',
      'qty',
      'unit_price',
      'ord_dtm',
    ]);
    expect(entityOf(end, 'order_item').keys).toEqual([
      { id: 'pk', kind: 'primary', attributes: ['line_no', 'ord_dtm'] },
    ]);
  });

  test('order.pk [nope]: refused as before, order_item as it was; with attribute.create nope after it the batch propagates', async () => {
    const toNope = {
      type: 'key.update',
      entity: 'order',
      id: 'pk',
      set: { attributes: ['nope'] },
    };
    await refusedAsBefore(toNope, [
      error(
        'R02',
        'entities/order.yaml',
        '/keys/0/attributes/0',
        'key "pk": unknown attribute "nope"',
      ),
      error(
        'R04',
        'entities/order_item.yaml',
        '/attributes/0/migratedFrom/0/attribute',
        'attribute "ord_no": order.ord_no is not part of the key that "order_contains_item" migrates',
      ),
      error(
        'R04',
        'relationships/order_contains_item.yaml',
        '',
        '"order_contains_item": order.nope must migrate to exactly one attribute of "order_item" (found 0)',
      ),
    ]);
    const { end } = await onExample(
      batch(toNope, {
        type: 'attribute.create',
        entity: 'order',
        id: 'nope',
        name: '없음',
      }),
    );
    expect(ids(end, 'order_item')).toEqual([
      'line_no',
      'prod_no',
      'qty',
      'unit_price',
      'nope',
    ]);
  });

  test('합성: attribute.delete p.b and key.update p.pk [a] each take c.b away', () => {
    for (const command of [
      { type: 'attribute.delete', entity: 'p', id: 'b' },
      { type: 'key.update', entity: 'p', id: 'pk', set: { attributes: ['a'] } },
    ]) {
      const { editor, result } = scenario(composite(), command);
      expect(succeeded(result).issues).toEqual([]);
      expect(ids(editor.model, 'c')).toEqual(['a', 'n']);
    }
  });

  test('order.ord_no deleted (the one attribute of the key), and order.cust_no deleted (migrated): refused as before', async () => {
    await refusedAsBefore(
      { type: 'attribute.delete', entity: 'order', id: 'ord_no' },
      [
        error(
          'R02',
          'entities/order_item.yaml',
          '/attributes/0/migratedFrom/0/attribute',
          'attribute "ord_no": parent "order" has no attribute "ord_no"',
        ),
        error(
          'R04',
          'relationships/order_contains_item.yaml',
          '',
          '"order_contains_item": parent "order" has no primary key to migrate',
        ),
      ],
    );
    await refusedAsBefore(
      { type: 'attribute.delete', entity: 'order', id: 'cust_no' },
      [
        error(
          'R04',
          'relationships/customer_places_order.yaml',
          '',
          '"customer_places_order": customer.cust_no must migrate to exactly one attribute of "order" (found 0)',
        ),
      ],
    );
  });

  test('order.pk deleted or made alternate: refused as before; made again in the batch it is fine', async () => {
    const noKey = [
      error(
        'R04',
        'relationships/order_contains_item.yaml',
        '',
        '"order_contains_item": parent "order" has no primary key to migrate',
      ),
    ];
    const remove = { type: 'key.delete', entity: 'order', id: 'pk' };
    await refusedAsBefore(remove, noKey);
    await refusedAsBefore(
      {
        type: 'key.update',
        entity: 'order',
        id: 'pk',
        set: { kind: 'alternate' },
      },
      noKey,
    );
    const model = await exampleModel();
    const { editor, result } = scenario(
      model,
      batch(remove, {
        type: 'key.create',
        entity: 'order',
        id: 'pk',
        kind: 'primary',
        attributes: ['ord_no'],
      }),
    );
    expect(succeeded(result).issues).toEqual([]);
    expect(entityOf(editor.model, 'order_item')).toBe(
      entityOf(model, 'order_item'),
    );
  });

  test('합성: p.ak deleted, made an inversion key, or its one attribute deleted: refused as before', () => {
    const cases: [unknown, Issue[]][] = [
      [
        { type: 'key.delete', entity: 'p', id: 'ak' },
        [
          error(
            'R02',
            'relationships/q.yaml',
            '/parentKey',
            '"q": parent "p" has no key "ak" to migrate',
          ),
        ],
      ],
      [
        {
          type: 'key.update',
          entity: 'p',
          id: 'ak',
          set: { kind: 'inversion' },
        },
        [
          error(
            'R04',
            'relationships/q.yaml',
            '/parentKey',
            '"q": parentKey "ak" must be an alternate key of "p"',
          ),
        ],
      ],
      [
        { type: 'attribute.delete', entity: 'p', id: 'n' },
        [
          error(
            'R02',
            'entities/c.yaml',
            '/attributes/2/migratedFrom/0/attribute',
            'attribute "n": parent "p" has no attribute "n"',
          ),
          error(
            'R02',
            'relationships/q.yaml',
            '/parentKey',
            '"q": parent "p" has no key "ak" to migrate',
          ),
        ],
      ],
    ];
    for (const [command, issues] of cases) {
      const start = composite();
      const { editor, result } = scenario(start, command);
      expect(result).toEqual(f03Refusal(issues));
      expect(editor.model).toBe(start);
    }
  });

  test('작은 모델: key.create of the primary key, attribute.create of the attribute it names, entity.create of the child: c gets its target, no error', () => {
    const cases: [Model, unknown, string][] = [
      [
        small(),
        {
          type: 'key.create',
          entity: 'p',
          id: 'pk',
          kind: 'primary',
          attributes: ['id'],
        },
        'id',
      ],
      [
        small([['pk', 'primary', ['nid']]]),
        { type: 'attribute.create', entity: 'p', id: 'nid', name: 'nid' },
        'nid',
      ],
    ];
    for (const [start, command, target] of cases) {
      const { editor, result } = scenario(start, command);
      expect(succeeded(result).issues).toEqual([]);
      expect(entityOf(editor.model, 'c').attributes).toEqual([
        {
          id: target,
          name: target,
          ...(target === 'id' ? { type: { base: 'integer' } } : {}),
          nullable: false,
          migratedFrom: [from('r', target)],
        },
      ]);
    }
    const noChild = handModel({
      entities: [entity('p', ['id'], [['pk', 'primary', ['id']]])],
      relationships: [rel('r', 'non-identifying', 'p', 'c')],
    });
    const { editor, result } = scenario(noChild, {
      type: 'entity.create',
      id: 'c',
      name: 'c',
    });
    expect(succeeded(result).issues).toEqual([]);
    expect(entityOf(editor.model, 'c').attributes).toEqual([
      attr('id', { nullable: false, migratedFrom: [from('r', 'id')] }),
    ]);
  });

  test('작은 모델 without p: entity.create p succeeds and the R04 of a parent with no key stays', () => {
    const noParent = handModel({
      entities: [entity('c', [])],
      relationships: [rel('r', 'non-identifying', 'p', 'c')],
    });
    const { result } = scenario(noParent, {
      type: 'entity.create',
      id: 'p',
      name: 'p',
    });
    expect(succeeded(result).issues).toEqual([
      error(
        'R04',
        'relationships/r.yaml',
        '',
        '"r": parent "p" has no primary key to migrate',
      ),
    ]);
  });

  test('order.cust_no to domain code: refused with the type-field message', async () => {
    const model = await exampleModel();
    const { result } = scenario(model, {
      type: 'attribute.update',
      entity: 'order',
      id: 'cust_no',
      set: { domain: 'code' },
    });
    expect(result).toEqual({
      ok: false,
      code: 'validation',
      message: broken(
        'attribute "cust_no" of entity "order" is migrated: its type follows the parent attribute and its scope follows its relationship',
      ),
      issues: [],
    });
  });

  test('order.cust_no named X: rolenamed, its term and physical name kept as its own', async () => {
    const { end } = await onExample({
      type: 'attribute.update',
      entity: 'order',
      id: 'cust_no',
      set: { name: 'X' },
    });
    expect(custNo(end, 'order')).toEqual({
      id: 'cust_no',
      name: 'X',
      term: 'cust_no',
      domain: 'number',
      nullable: false,
      physical: { name: 'CUST_NO' },
      migratedFrom: [from('customer_places_order', 'cust_no')],
      rolenamed: true,
    });
  });

  test('order.cust_no’s physical name CUSTOMER_NO: rolenamed, and the rename of customer.cust_no no longer reaches it', async () => {
    const model = await exampleModel();
    const editor = createEditor(model);
    succeeded(
      editor.execute({
        type: 'attribute.update',
        entity: 'order',
        id: 'cust_no',
        set: { physical: { name: 'CUSTOMER_NO' } },
      }),
    );
    expect(custNo(editor.model, 'order')).toMatchObject({
      name: '고객번호',
      physical: { name: 'CUSTOMER_NO' },
      rolenamed: true,
    });
    succeeded(
      editor.execute({
        type: 'attribute.update',
        entity: 'customer',
        id: 'cust_no',
        set: { name: '고객ID' },
      }),
    );
    expect(custNo(editor.model, 'order').name).toBe('고객번호');
    expect(custNo(editor.model, 'address').name).toBe('고객ID');
  });

  test('order.cust_no nullable: customer_places_order gets cardinality.parent zero-or-one; two files are written; definition and move are as before', async () => {
    const { save, end } = await onExample({
      type: 'attribute.update',
      entity: 'order',
      id: 'cust_no',
      set: { nullable: true },
    });
    expect(save).toEqual({
      written: [
        'entities/order.yaml',
        'relationships/customer_places_order.yaml',
      ],
      removed: [],
    });
    expect(relationshipOf(end, 'customer_places_order')!.cardinality).toEqual({
      parent: 'zero-or-one',
    });
    expect('nullable' in custNo(end, 'order')).toBe(false);
    for (const command of [
      {
        type: 'attribute.update',
        entity: 'order',
        id: 'cust_no',
        set: { definition: '주문한 고객.' },
      },
      { type: 'attribute.move', entity: 'order', id: 'cust_no' },
    ]) {
      const { save: one } = await onExample(command);
      expect(one).toEqual({ written: ['entities/order.yaml'], removed: [] });
    }
  });

  test('order_item.pk without ord_no, or deleted: refused as before (R05)', async () => {
    const issues = [
      error(
        'R05',
        'relationships/order_contains_item.yaml',
        '',
        '"order_contains_item": order_item.ord_no must be part of the child\'s primary key',
      ),
    ];
    await refusedAsBefore(
      {
        type: 'key.update',
        entity: 'order_item',
        id: 'pk',
        set: { attributes: ['line_no'] },
      },
      issues,
    );
    await refusedAsBefore(
      { type: 'key.delete', entity: 'order_item', id: 'pk' },
      issues,
    );
  });

  test('customer.cust_type_cd deleted (the discriminator): refused as before', async () => {
    await refusedAsBefore(
      { type: 'attribute.delete', entity: 'customer', id: 'cust_type_cd' },
      [
        error(
          'R02',
          'subtypes/customer_type.yaml',
          '/discriminator',
          'supertype "customer" has no attribute "cust_type_cd"',
        ),
      ],
    );
  });

  test('the five other rows of F03 appendix D are refused, by the rules they were', async () => {
    const cases: [unknown, string][] = [
      [
        {
          type: 'entity.update',
          id: 'product',
          set: { physical: { name: 'ORDERS' } },
        },
        'R11',
      ],
      [
        { type: 'entity.update', id: 'order', set: { scope: 'logical' } },
        'R08',
      ],
      [
        {
          type: 'key.create',
          entity: 'order',
          kind: 'primary',
          attributes: ['ord_dtm'],
        },
        'R03',
      ],
      [
        {
          type: 'attribute.update',
          entity: 'order',
          id: 'ord_dtm',
          set: { domain: 'nope' },
        },
        'R02',
      ],
      [
        { type: 'subjectArea.update', id: 'catalog', set: { group: 'nope' } },
        'R12',
      ],
    ];
    for (const [command, rule] of cases) {
      const model = await exampleModel();
      const { editor, result } = scenario(model, command);
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      expect(result.code).toBe('validation');
      expect(new Set(result.issues.map((issue) => issue.rule))).toEqual(
        new Set([rule]),
      );
      expect(editor.model).toBe(model);
    }
  });

  test('sales taken out of a subject area, or deleted: as before, the edges of the layouts left stay', async () => {
    for (const command of [
      {
        type: 'subjectArea.removeEntities',
        id: 'sales',
        entities: ['order'],
      },
      { type: 'subjectArea.delete', id: 'sales' },
    ]) {
      const model = await exampleModel();
      const { editor, result } = scenario(model, command);
      expect(succeeded(result).issues).toEqual([]);
      expect(editor.model.entities).toBe(model.entities);
      expect(editor.model.relationships).toBe(model.relationships);
    }
  });
});

describe('바뀐 F03 명령: entity.delete의 연쇄', () => {
  test('entity.delete address: its three relationships go, with the edge of order_bills_to and the emptied edges', async () => {
    const { save, end } = await onExample({
      type: 'entity.delete',
      id: 'address',
    });
    expect(save.removed).toEqual([
      'entities/address.yaml',
      'relationships/customer_has_address.yaml',
      'relationships/order_bills_to.yaml',
      'relationships/order_ships_to.yaml',
    ]);
    expect(save.written).toContain('layouts/sales.json');
    const sales = end.layouts.find(
      (item) => item.data.subjectArea === 'sales',
    )!.data;
    expect('edges' in sales).toBe(false);
    expect(ids(end, 'order')).not.toContain('ship_addr_no');
    expect(ids(end, 'order')).not.toContain('bill_addr_no');
  });

  test('entity.delete of a member entity takes the member out; the subtype stays with the other; both, and it goes', async () => {
    const one = await onExample({
      type: 'entity.delete',
      id: 'personal_customer',
    });
    expect(one.save).toEqual({
      written: ['subject-areas/party.yaml', 'subtypes/customer_type.yaml'],
      removed: ['entities/personal_customer.yaml'],
    });
    expect(one.end.subtypes[0]!.data.members).toEqual([
      {
        id: 'customer_is_corporate',
        entity: 'corporate_customer',
        discriminatorValue: 'C',
      },
    ]);
    const both = await onExample(
      batch(
        { type: 'entity.delete', id: 'personal_customer' },
        { type: 'entity.delete', id: 'corporate_customer' },
      ),
    );
    expect(both.save.removed).toContain('subtypes/customer_type.yaml');
    expect(both.end.subtypes).toEqual([]);
  });

  test('entity.delete of a parent whose identifying link has a target another broken link freezes: refused (FR-07 (2))', () => {
    // c.x comes from p (r1, identifying) and q (r2, which cannot be synced).
    const start = handModel({
      entities: [
        entity('p', ['x'], [['pk', 'primary', ['x']]]),
        entity('q', ['x']),
        entity(
          'c',
          [
            attr('x', {
              nullable: false,
              migratedFrom: [from('r1', 'x'), from('r2', 'x')],
            }),
          ],
          [['pk', 'primary', ['x']]],
        ),
      ],
      relationships: [
        rel('r1', 'identifying', 'p', 'c'),
        rel('r2', 'non-identifying', 'q', 'c'),
      ],
    });
    const { editor, result } = scenario(start, {
      type: 'entity.delete',
      id: 'p',
    });
    expect(result).toEqual({
      ok: false,
      code: 'validation',
      message: broken(
        'attribute "x" of entity "c" cannot be changed while relationship "r2" is broken: repair or remove it first',
      ),
      issues: [],
    });
    expect(editor.model).toBe(start);
  });

  test('entity.delete of a self-referencing entity and of a supertype: one cascade each', () => {
    const start = made(
      handModel({
        entities: [
          entity('p', ['id'], [['pk', 'primary', ['id']]]),
          entity('m', []),
        ],
      }),
      {
        type: 'relationship.create',
        id: 'pp',
        kind: 'non-identifying',
        parent: 'p',
        child: 'p',
        rolenames: { id: { name: 'up' } },
      },
      {
        type: 'subtype.create',
        id: 's',
        supertype: 'p',
        members: [{ entity: 'm', id: 'pm' }],
      },
    );
    const { editor, result } = scenario(start, {
      type: 'entity.delete',
      id: 'p',
    });
    expect(succeeded(result).issues).toEqual([]);
    expect(editor.model.relationships).toEqual([]);
    expect(editor.model.subtypes).toEqual([]);
    expect(entityOf(editor.model, 'm')).toEqual({
      id: 'm',
      name: 'm',
      attributes: [],
    });
  });
});

describe('바뀐 F03 명령: 단계 7 리뷰', () => {
  const deleteOf = (id: string) => ({ type: 'entity.delete', id });

  test('entity.delete checks FR-07 (2) once, after every link is gone: a target of a relationship and a member both from it is removed', () => {
    // e has two primary keys (R03): l1 and the member m cannot be synced.
    // c.id comes from both; once both are gone nothing freezes it.
    const start = handModel({
      entities: [
        entity(
          'e',
          ['id'],
          [
            ['pk', 'primary', ['id']],
            ['pk2', 'primary', ['id']],
          ],
        ),
        entity(
          'c',
          [
            attr('id', {
              nullable: false,
              migratedFrom: [from('l1', 'id'), from('m', 'id')],
            }),
          ],
          [['pk', 'primary', ['id']]],
        ),
      ],
      relationships: [rel('l1', 'identifying', 'e', 'c')],
      subtypes: [sub('st', 'e', [['m', 'c']])],
    });
    const { editor, result } = scenario(start, deleteOf('e'));
    expect(result.ok).toBe(true);
    expect(entityOf(editor.model, 'c')).toEqual({
      id: 'c',
      name: 'c',
      attributes: [],
    });
    expect(editor.model.relationships).toEqual([]);
    expect(editor.model.subtypes).toEqual([]);
  });

  test('entity.delete checks only its identifying links: a frozen target of a non-identifying one is no refusal', () => {
    // c.x comes from e (l2, non-identifying) and q (no primary key, so
    // frozen). e.y names an unknown domain: the error goes with e, so the
    // stale origin (l2, x) left on the frozen c.x does not raise the count.
    const start = handModel({
      entities: [
        entity(
          'e',
          ['x', { id: 'y', name: 'y', domain: 'nope' }],
          [['pk', 'primary', ['x']]],
        ),
        entity('q', ['x']),
        entity('c', [
          attr('x', {
            nullable: false,
            migratedFrom: [from('l2', 'x'), from('q', 'x')],
          }),
        ]),
      ],
      relationships: [
        rel('l2', 'non-identifying', 'e', 'c'),
        rel('q', 'non-identifying', 'q', 'c'),
      ],
    });
    const before = createEditor(start).issues.length;
    const { editor, result } = scenario(start, deleteOf('e'));
    expect(result.ok).toBe(true);
    expect(before).toBe(2);
    expect(editor.issues).toEqual([
      error(
        'R02',
        'entities/c.yaml',
        '/attributes/0/migratedFrom/0/relationship',
        'attribute "x": unknown relationship "l2"',
      ),
      error(
        'R04',
        'relationships/q.yaml',
        '',
        '"q": parent "q" has no primary key to migrate',
      ),
    ]);
    // Frozen: untouched, its origins as they were.
    expect(entityOf(editor.model, 'c').attributes).toEqual(
      entityOf(start, 'c').attributes,
    );
  });

  test('entity.delete refusing by FR-07 (2) names the first hit in member order', () => {
    // Members m1 → c1 and m2 → c2 of the supertype e; c1.x is frozen by q1,
    // c2.x by q2 (neither q has a primary key).
    const frozenChild = (id: string, member: string, broken: string) =>
      entity(
        id,
        [
          attr('x', {
            nullable: false,
            migratedFrom: [from(member, 'x'), from(broken, 'x')],
          }),
        ],
        [['pk', 'primary', ['x']]],
      );
    const start = handModel({
      entities: [
        entity('e', ['x'], [['pk', 'primary', ['x']]]),
        entity('q1', ['x']),
        entity('q2', ['x']),
        frozenChild('c1', 'm1', 'q1'),
        frozenChild('c2', 'm2', 'q2'),
      ],
      relationships: [
        rel('q1', 'non-identifying', 'q1', 'c1'),
        rel('q2', 'non-identifying', 'q2', 'c2'),
      ],
      subtypes: [
        sub('st', 'e', [
          ['m1', 'c1'],
          ['m2', 'c2'],
        ]),
      ],
    });
    const { editor, result } = scenario(start, deleteOf('e'));
    expect(result).toEqual({
      ok: false,
      code: 'validation',
      message: broken(
        'attribute "x" of entity "c1" cannot be changed while relationship "q1" is broken: repair or remove it first',
      ),
      issues: [],
    });
    expect(editor.model).toBe(start);
  });

  test('entity.delete of the entity of every member of a subtype deletes the subtype (FR-06, the last member)', () => {
    const start = made(
      handModel({
        entities: [
          entity('s', ['id'], [['pk', 'primary', ['id']]]),
          entity('e', []),
        ],
      }),
      {
        type: 'subtype.create',
        id: 'st',
        supertype: 's',
        members: [
          { id: 'm1', entity: 'e' },
          { id: 'm2', entity: 'e' },
        ],
      },
    );
    expect(start.subtypes[0]!.data.members).toHaveLength(2);
    const { editor, result } = scenario(start, deleteOf('e'));
    expect(succeeded(result).issues).toEqual([]);
    expect(editor.model.subtypes).toEqual([]);
  });
});

describe('바뀐 F03 명령: 최종 리뷰', () => {
  /** The example with an entity `extra` without attributes, and `more` done to it. */
  const withExtra = async (more: (model: Model) => void): Promise<Model> => {
    const model = await exampleModel();
    model.entities.push(entity('extra', []));
    more(model);
    return model;
  };
  const deleteExtra = { type: 'entity.delete', id: 'extra' };

  test('entity.delete takes a relationship with no id that names the entity (FR-06)', async () => {
    const start = await withExtra((model) =>
      model.relationships.push({
        file: 'relationships/noid.yaml',
        data: {
          kind: 'non-identifying',
          parent: 'extra',
          child: 'order',
        } as unknown as Model['relationships'][number]['data'],
      }),
    );
    const { editor, result } = scenario(start, deleteExtra);
    expect(result.ok).toBe(true);
    expect(editor.model.relationships.map((one) => one.file)).not.toContain(
      'relationships/noid.yaml',
    );
    expect(editor.model.relationships).toHaveLength(11);
  });

  test('entity.delete takes a subtype whose supertype it is, though it has no member (FR-06)', async () => {
    const start = await withExtra((model) =>
      model.subtypes.push(sub('extra_type', 'extra', [])),
    );
    const { editor, result } = scenario(start, deleteExtra);
    expect(result.ok).toBe(true);
    expect(editor.model.subtypes.map((one) => one.data.id)).toEqual([
      'customer_type',
    ]);
  });

  test('entity.delete takes a member with no id of the entity out of a subtype that stays', async () => {
    const start = await withExtra((model) => {
      const at = model.subtypes.findIndex(
        (one) => one.data.id === 'customer_type',
      );
      const data = model.subtypes[at]!.data;
      model.subtypes[at] = {
        ...model.subtypes[at]!,
        data: {
          ...data,
          members: [
            ...data.members,
            { entity: 'extra' } as unknown as (typeof data.members)[number],
          ],
        },
      };
    });
    const { editor, result } = scenario(start, deleteExtra);
    expect(result.ok).toBe(true);
    expect(
      editor.model.subtypes[0]!.data.members.map((one) => one.entity),
    ).toEqual(['personal_customer', 'corporate_customer']);
  });

  test('entity.delete leaves the resolvedBy of a relationship that is not many-to-many as it is', async () => {
    const start = await withExtra((model) => {
      const at = model.relationships.findIndex(
        (one) => one.data.id === 'customer_places_order',
      );
      model.relationships[at] = {
        ...model.relationships[at]!,
        data: { ...model.relationships[at]!.data, resolvedBy: 'extra' },
      };
    });
    const { editor, result } = scenario(start, deleteExtra);
    expect(result.ok).toBe(true);
    expect(
      relationshipOf(editor.model, 'customer_places_order')!.resolvedBy,
    ).toBe('extra');
  });

  test.each(['p2', 'c2'])(
    'entity.delete of %s takes a many-to-many relationship it is an end of and also resolves',
    async (resolvedBy) => {
      const start = await exampleModel();
      const { editor, result } = scenario(start, {
        type: 'batch',
        commands: [
          { type: 'entity.create', id: 'p2', name: 'P2' },
          { type: 'entity.create', id: 'c2', name: 'C2' },
          {
            type: 'relationship.create',
            id: 'p2_c2',
            kind: 'many-to-many',
            parent: 'p2',
            child: 'c2',
            resolvedBy,
          },
        ],
      });
      expect(result.ok).toBe(true);
      const gone = editor.execute({ type: 'entity.delete', id: resolvedBy });
      expect(gone).toMatchObject({ ok: true, issues: [] });
      expect(relationshipOf(editor.model, 'p2_c2')).toBeUndefined();
      editor.undo();
      expect(relationshipOf(editor.model, 'p2_c2')!.resolvedBy).toBe(
        resolvedBy,
      );
    },
  );

  test('entity.delete passes over a layout whose nodes are not a record (F03 gave internal)', async () => {
    const start = await exampleModel();
    const at = start.layouts.findIndex(
      (one) => one.file === 'layouts/sales.json',
    );
    start.layouts[at] = {
      ...start.layouts[at]!,
      data: {
        ...start.layouts[at]!.data,
        nodes: null as unknown as Model['layouts'][number]['data']['nodes'],
      },
    };
    const { editor, result } = scenario(start, {
      type: 'entity.delete',
      id: 'tag',
    });
    expect(result.ok).toBe(true);
    expect(editor.model.layouts[at]).toBe(start.layouts[at]);
    expect(editor.model.entities.map((one) => one.data.id)).not.toContain(
      'tag',
    );
  });
});

describe('바뀐 F03 명령: 최종 리뷰 (배치)', () => {
  test('entity.delete takes the edge out of a layout whose nodes are not a record, and keeps those nodes as they are', async () => {
    const start = await exampleModel();
    const at = start.layouts.findIndex(
      (one) => one.file === 'layouts/sales.json',
    );
    start.layouts[at] = {
      ...start.layouts[at]!,
      data: {
        ...start.layouts[at]!.data,
        nodes: null as unknown as Model['layouts'][number]['data']['nodes'],
      },
    };
    const { editor, result } = scenario(start, {
      type: 'entity.delete',
      id: 'address',
    });
    expect(result.ok).toBe(true);
    const sales = editor.model.layouts[at]!.data;
    expect(sales.nodes).toBeNull();
    expect('edges' in sales).toBe(false);
  });
});
