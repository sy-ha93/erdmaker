import {
  createEditor,
  createMemoryFileSystem,
  loadModel,
  type Command,
  type ReadonlyModel,
} from '@erdmaker/core';
import { describe, expect, test } from 'vitest';
import { example } from '../testing/example';
import {
  attributeEdits,
  clearRolenameCommand,
  COUNT_ERROR,
  createRelationshipCommand,
  deleteRelationshipCommand,
  hasPrimaryKey,
  kindCommand,
  migratedPairs,
  parentKeyOptions,
  relationshipFieldCommand,
  relationshipOf,
  rolenameAsks,
  type RelationshipField,
} from './relationship-edit';

const shop = async (): Promise<ReadonlyModel> =>
  (await loadModel(createMemoryFileSystem(example()), '')).model;

const rel = (model: ReadonlyModel, id: string) => {
  const found = relationshipOf(model, id);
  if (found === undefined) throw new Error(`no ${id}`);
  return found;
};

const attribute = (model: ReadonlyModel, entity: string, id: string) =>
  model.entities
    .find((item) => item.data.id === entity)
    ?.data.attributes.find((item) => item.id === id);

/** Runs the commands in the core, each of which it must take. */
function run(model: ReadonlyModel, ...commands: (Command | null)[]) {
  const editor = createEditor(model);
  for (const command of commands) {
    if (command === null) throw new Error('no command');
    const result = editor.execute(command);
    if (!result.ok) throw new Error(result.message);
  }
  return editor.model;
}

const field = (
  model: ReadonlyModel,
  id: string,
  name: RelationshipField,
  value: string,
) => relationshipFieldCommand(rel(model, id), name, value);

describe('관계 만들기 (F11)', () => {
  test('a drawn relationship is non-identifying and migrates the parent’s key', async () => {
    const model = await shop();
    expect(
      rolenameAsks(model, {
        parent: 'tag',
        child: 'order',
        kind: 'non-identifying',
      }),
    ).toEqual([]);
    const after = run(model, createRelationshipCommand('tag', 'order'));
    expect(attribute(after, 'order', 'tag_no')?.migratedFrom).toEqual([
      { relationship: 'tag_order', attribute: 'tag_no' },
    ]);
  });

  test('a clash of names asks for a rolename with the core’s offer; a self reference with ours; the core takes both', async () => {
    const model = await shop();
    const self = {
      parent: 'tag',
      child: 'tag',
      kind: 'non-identifying',
    } as const;
    const [ask] = rolenameAsks(model, self);
    expect(ask).toMatchObject({
      attribute: 'tag_no',
      from: '태그번호',
      offer: { name: '상위태그번호', physicalName: 'PARENT_TAG_NO' },
    });
    const after = run(
      model,
      createRelationshipCommand('tag', 'tag', {
        tag_no: {
          name: ask.offer.name,
          physical: { name: ask.offer.physicalName },
        },
      }),
    );
    expect(
      after.entities
        .find((item) => item.data.id === 'tag')
        ?.data.attributes.some((item) => item.name === '상위태그번호'),
    ).toBe(true);

    // address has its own cust_no from customer already: another one clashes.
    const again = rolenameAsks(model, {
      parent: 'address',
      child: 'order',
      kind: 'non-identifying',
    });
    for (const each of again) expect(each.offer.name).not.toBe('');
  });

  test('hasPrimaryKey', async () => {
    const model = await shop();
    expect(hasPrimaryKey(model, 'order')).toBe(true);
    expect(hasPrimaryKey(model, 'nobody')).toBe(false);
  });
});

describe('종류 바꾸기 (F11)', () => {
  test('식별 ↔ 비식별 moves the child’s attribute in and out of its PK', async () => {
    const model = await shop();
    const pk = (now: ReadonlyModel) =>
      now.entities
        .find((item) => item.data.id === 'address')
        ?.data.keys?.find((key) => key.kind === 'primary')?.attributes;
    const on = run(
      model,
      kindCommand(rel(model, 'customer_has_address'), 'identifying'),
    );
    expect(pk(on)).toContain('cust_no');
    const off = run(
      on,
      kindCommand(rel(on, 'customer_has_address'), 'non-identifying'),
    );
    expect(pk(off)).not.toContain('cust_no');
  });

  test('an optional parent becomes required with 식별; the same kind gives none', async () => {
    const model = await shop();
    const bills = rel(model, 'order_bills_to');
    expect(kindCommand(bills, 'non-identifying')).toBeNull();
    expect(kindCommand(bills, 'identifying')).toEqual({
      type: 'relationship.update',
      id: 'order_bills_to',
      set: { kind: 'identifying' },
      unset: ['cardinality'],
    });
  });

  test('다대다 drops what it cannot hold, and back again migrates anew', async () => {
    const model = await shop();
    const places = rel(model, 'customer_places_order');
    const command = kindCommand(places, 'many-to-many');
    expect(command).toMatchObject({
      unset: ['referentialIntegrity', 'physical'],
    });
    const many = run(
      model,
      deleteRelationshipCommand('order_ships_to'),
      deleteRelationshipCommand('order_bills_to'),
      command,
    );
    expect(attribute(many, 'order', 'cust_no')).toBeUndefined();
    const back = run(
      many,
      kindCommand(rel(many, 'customer_places_order'), 'non-identifying'),
    );
    expect(attribute(back, 'order', 'cust_no')).toBeDefined();
    // The example's own one leaves its resolvedBy.
    expect(
      kindCommand(rel(model, 'product_has_tag'), 'non-identifying'),
    ).toMatchObject({ unset: ['resolvedBy'] });
  });
});

describe('관계 폼의 필드 (F11)', () => {
  test('each value set is taken by the core; the model’s value gives none', async () => {
    const model = await shop();
    const id = 'customer_places_order';
    const cases: [RelationshipField, string, string][] = [
      ['name', '', '주문'],
      ['definition', '', '고객이 주문한다'],
      ['physical-name', 'FK_ORDERS_CUSTOMER', 'FK_X'],
      ['verb-down', '주문한다', ''],
      ['verb-up', '주문된다', '받는다'],
      ['parent-cardinality', 'one', 'zero-or-one'],
      ['child-cardinality', 'zero-or-more', 'exactly'],
      ['parent-key', '', ''],
      ['on-delete', 'restrict', ''],
      ['on-update', 'restrict', 'cascade'],
    ];
    for (const [name, now, next] of cases) {
      expect(field(model, id, name, now), name).toEqual({});
      if (now === next) continue;
      const { command } = field(model, id, name, next);
      expect(command, name).toBeDefined();
      const after = run(model, command!);
      expect(field(after, id, name, next), name).toEqual({});
    }
  });

  test('cardinality: the defaults are not written; 정확히 n starts at 1; the count is a positive integer', async () => {
    const model = await shop();
    const id = 'order_contains_item';
    expect(
      field(model, id, 'child-cardinality', 'zero-or-more').command,
    ).toEqual({
      type: 'relationship.update',
      id,
      unset: ['cardinality'],
    });
    const exactly = run(
      model,
      field(model, id, 'child-cardinality', 'exactly').command!,
    );
    expect(rel(exactly, id).cardinality).toEqual({
      child: 'exactly',
      count: 1,
    });
    for (const bad of ['0', '-1', '1.5', 'x', '']) {
      expect(field(exactly, id, 'count', bad), bad).toEqual({
        error: COUNT_ERROR,
      });
    }
    const three = run(exactly, field(exactly, id, 'count', ' 3 ').command!);
    expect(rel(three, id).cardinality?.count).toBe(3);
  });

  test('the optional parent makes the child’s attribute nullable', async () => {
    const model = await shop();
    const after = run(
      model,
      field(model, 'customer_places_order', 'parent-cardinality', 'zero-or-one')
        .command!,
    );
    expect(attribute(after, 'order', 'cust_no')?.nullable).not.toBe(false);
  });

  test('the parent’s keys: the PK, then the alternate ones, and one the parent lacks', async () => {
    const model = await shop();
    const made = run(model, createRelationshipCommand('tag', 'order'));
    expect(parentKeyOptions(made, rel(made, 'tag_order'), 'logical')).toEqual([
      ['', 'PK (태그번호)'],
      ['ak_tag_nm', 'AK (태그명)'],
    ]);
    const odd = { ...rel(made, 'tag_order'), parentKey: 'gone' };
    expect(parentKeyOptions(made, odd, 'logical').at(-1)).toEqual([
      'gone',
      'gone',
    ]);
  });
});

describe('이주된 속성 (F11)', () => {
  test('what the child may edit', async () => {
    const model = await shop();
    const edits = (entity: string, id: string) =>
      attributeEdits(model, attribute(model, entity, id)!);
    expect(edits('order', 'ord_dtm')).toEqual({
      names: true,
      notNull: true,
      rest: true,
    });
    expect(edits('order', 'cust_no')).toEqual({
      names: true,
      notNull: true,
      rest: false,
    });
    expect(edits('order_item', 'ord_no')).toEqual({
      names: true,
      notNull: false,
      rest: false,
    });
    // From a subtype: a member takes no rolename.
    expect(edits('corporate_customer', 'cust_no')).toEqual({
      names: false,
      notNull: false,
      rest: false,
    });
  });

  test('a rolename and back to the parent’s name', async () => {
    const model = await shop();
    const id = 'customer_places_order';
    const [pair] = migratedPairs(model, rel(model, id));
    expect(pair).toMatchObject({
      from: 'cust_no',
      attribute: { id: 'cust_no' },
    });
    const named = run(model, {
      type: 'attribute.update',
      entity: 'order',
      id: 'cust_no',
      set: { name: '주문고객번호' },
    });
    expect(attribute(named, 'order', 'cust_no')?.rolenamed).toBe(true);
    const back = run(named, clearRolenameCommand(id, 'cust_no'));
    expect(attribute(back, 'order', 'cust_no')?.name).toBe('고객번호');
  });
});
