import {
  createEditor,
  createMemoryFileSystem,
  loadModel,
  type ReadonlyModel,
} from '@erdmaker/core';
import { describe, expect, test } from 'vitest';
import { ALL_TAB } from '../state/tabs';
import { example, lines, replaceIn } from '../testing/example';
import {
  addAttributeCommand,
  areaCommand,
  attributeFieldCommand,
  attributeNameCommand,
  deleteAttributeCommand,
  deleteChoice,
  deleteCommand,
  entityFieldCommand,
  LOST_TEXT_LIMIT,
  lostDraftMessage,
  moveCommand,
  newEntityBatch,
  notNullCommand,
  pkCommand,
  placeNodesCommand,
  typeCommand,
} from './edit-commands';
import type { Entity } from './names';
import { buildView, gridPlaces } from './view';

const read = async (files: Record<string, string>): Promise<ReadonlyModel> =>
  (await loadModel(createMemoryFileSystem(files), '')).model;

const entityOf = (model: ReadonlyModel, id: string): Entity => {
  const found = model.entities.find((item) => item.data.id === id)?.data;
  if (found === undefined) throw new Error(`no ${id}`);
  return found;
};

const attributeOf = (model: ReadonlyModel, entity: string, id: string) => {
  const found = entityOf(model, entity).attributes.find(
    (item) => item.id === id,
  );
  if (found === undefined) throw new Error(`no ${entity}.${id}`);
  return found;
};

/** The example with `memo`, an entity of no key whose `body` is nullable. */
const withoutKey = (): Record<string, string> => ({
  ...example(),
  'entities/memo.yaml': lines(
    'id: memo',
    'name: 메모',
    'attributes:',
    '  - id: body',
    '    name: 본문',
    '    type:',
    '      base: string',
  ),
});

describe('PK 칸의 명령 (FR-13, AC-09, 부록 C.2)', () => {
  test('on, with no primary key: key.create, in a batch with NOT NULL when nullable', async () => {
    const model = await read(withoutKey());
    const memo = entityOf(model, 'memo');
    expect(pkCommand(memo, 'body', true)).toEqual({
      type: 'batch',
      commands: [
        {
          type: 'key.create',
          entity: 'memo',
          kind: 'primary',
          attributes: ['body'],
        },
        {
          type: 'attribute.update',
          entity: 'memo',
          id: 'body',
          set: { nullable: false },
        },
      ],
    });
  });

  test('on, with a primary key: key.update with the attribute last', async () => {
    const model = await read(example());
    const order = entityOf(model, 'order');
    // ord_dtm is NOT NULL already: the key command alone.
    expect(pkCommand(order, 'ord_dtm', true)).toEqual({
      type: 'key.update',
      entity: 'order',
      id: 'pk',
      set: { attributes: ['ord_no', 'ord_dtm'] },
    });
    // total_amt is nullable: the key and NOT NULL together.
    expect(pkCommand(order, 'total_amt', true)).toEqual({
      type: 'batch',
      commands: [
        {
          type: 'key.update',
          entity: 'order',
          id: 'pk',
          set: { attributes: ['ord_no', 'total_amt'] },
        },
        {
          type: 'attribute.update',
          entity: 'order',
          id: 'total_amt',
          set: { nullable: false },
        },
      ],
    });
  });

  test('off, with others in the key: key.update without it', async () => {
    const model = await read(example());
    const item = entityOf(model, 'order_item');
    const primary = item.keys!.find((key) => key.kind === 'primary')!;
    expect(primary.attributes.length).toBeGreaterThan(1);
    const [first, ...rest] = primary.attributes;
    expect(pkCommand(item, first!, false)).toEqual({
      type: 'key.update',
      entity: 'order_item',
      id: primary.id,
      set: { attributes: rest },
    });
  });

  test('off, the last attribute of the key: key.delete', async () => {
    const model = await read(example());
    expect(pkCommand(entityOf(model, 'order'), 'ord_no', false)).toEqual({
      type: 'key.delete',
      entity: 'order',
      id: 'pk',
    });
  });

  test('the same state gives no command', async () => {
    const model = await read(example());
    const order = entityOf(model, 'order');
    expect(pkCommand(order, 'ord_no', true)).toBeNull();
    expect(pkCommand(order, 'ord_dtm', false)).toBeNull();
    const memo = entityOf(await read(withoutKey()), 'memo');
    expect(pkCommand(memo, 'body', false)).toBeNull();
  });

  test('the commands run in the core and give the key the screen expects', async () => {
    const model = await read(example());
    const editor = createEditor(model);
    const command = pkCommand(entityOf(model, 'order'), 'total_amt', true)!;
    expect(editor.execute(command)).toMatchObject({ ok: true });
    const order = entityOf(editor.model, 'order');
    expect(order.keys!.find((key) => key.id === 'pk')!.attributes).toEqual([
      'ord_no',
      'total_amt',
    ]);
    expect(attributeOf(editor.model, 'order', 'total_amt').nullable).toBe(
      false,
    );
    const off = pkCommand(entityOf(editor.model, 'order'), 'ord_no', false)!;
    expect(editor.execute(off)).toMatchObject({ ok: true });
    expect(
      entityOf(editor.model, 'order').keys!.find((key) => key.id === 'pk')!
        .attributes,
    ).toEqual(['total_amt']);
  });
});

describe('NOT NULL 칸의 명령 (FR-13, 부록 C.2)', () => {
  test('on sets nullable false, off unsets it, the same state gives none', async () => {
    const model = await read(example());
    const total = attributeOf(model, 'order', 'total_amt');
    expect(notNullCommand('order', total, true)).toEqual({
      type: 'attribute.update',
      entity: 'order',
      id: 'total_amt',
      set: { nullable: false },
    });
    expect(notNullCommand('order', total, false)).toBeNull();
    const dtm = attributeOf(model, 'order', 'ord_dtm');
    expect(notNullCommand('order', dtm, false)).toEqual({
      type: 'attribute.update',
      entity: 'order',
      id: 'ord_dtm',
      unset: ['nullable'],
    });
    expect(notNullCommand('order', dtm, true)).toBeNull();
  });
});

describe('속성 순서의 명령 (FR-15, 부록 C.2)', () => {
  test('up goes before the one above; down before the one two below', async () => {
    const model = await read(example());
    const order = entityOf(model, 'order');
    const ids = order.attributes.map((each) => each.id);
    expect(ids.slice(0, 3)).toEqual(['ord_no', 'cust_no', 'ship_addr_no']);
    expect(moveCommand(order, 'cust_no', 'up')).toEqual({
      type: 'attribute.move',
      entity: 'order',
      id: 'cust_no',
      before: 'ord_no',
    });
    expect(moveCommand(order, 'ord_no', 'down')).toEqual({
      type: 'attribute.move',
      entity: 'order',
      id: 'ord_no',
      before: 'ship_addr_no',
    });
  });

  test('down from the last but one has no before; the ends give none', async () => {
    const model = await read(example());
    const order = entityOf(model, 'order');
    const ids = order.attributes.map((each) => each.id);
    const last = ids.at(-1)!;
    const lastButOne = ids.at(-2)!;
    expect(moveCommand(order, lastButOne, 'down')).toEqual({
      type: 'attribute.move',
      entity: 'order',
      id: lastButOne,
    });
    expect(moveCommand(order, ids[0]!, 'up')).toBeNull();
    expect(moveCommand(order, last, 'down')).toBeNull();
    expect(moveCommand(order, 'nowhere', 'up')).toBeNull();
  });

  test('the moves run in the core', async () => {
    const model = await read(example());
    const editor = createEditor(model);
    editor.execute(moveCommand(entityOf(model, 'order'), 'ord_no', 'down')!);
    expect(
      entityOf(editor.model, 'order')
        .attributes.slice(0, 2)
        .map((each) => each.id),
    ).toEqual(['cust_no', 'ord_no']);
    const order = entityOf(editor.model, 'order');
    const lastButOne = order.attributes.at(-2)!.id;
    editor.execute(moveCommand(order, lastButOne, 'down')!);
    expect(entityOf(editor.model, 'order').attributes.at(-1)!.id).toBe(
      lastButOne,
    );
  });
});

describe('속성 더하기·지우기의 명령 (FR-15, 부록 C.2)', () => {
  test('add: the name in the logical view; the same text as the physical name too in the physical view', () => {
    expect(addAttributeCommand('order', 'logical', '배송 메모')).toEqual({
      type: 'attribute.create',
      entity: 'order',
      name: '배송 메모',
    });
    expect(addAttributeCommand('order', 'physical', 'SHIP_MEMO')).toEqual({
      type: 'attribute.create',
      entity: 'order',
      name: 'SHIP_MEMO',
      physical: { name: 'SHIP_MEMO' },
    });
  });

  test('add: blank text (spaces only too) gives no command; the text is not trimmed', () => {
    expect(addAttributeCommand('order', 'logical', '')).toBeNull();
    expect(addAttributeCommand('order', 'logical', '   ')).toBeNull();
    expect(addAttributeCommand('order', 'logical', ' 메모 ')).toMatchObject({
      name: ' 메모 ',
    });
  });

  test('delete: attribute.delete; the core makes the ID of an added one', async () => {
    expect(deleteAttributeCommand('order', 'ord_dtm')).toEqual({
      type: 'attribute.delete',
      entity: 'order',
      id: 'ord_dtm',
    });
    const editor = createEditor(await read(example()));
    const made = editor.execute(
      addAttributeCommand('order', 'physical', 'SHIP_MEMO')!,
    );
    expect(made).toMatchObject({ ok: true });
    const id = (made as { id: string }).id;
    expect(attributeOf(editor.model, 'order', id).physical?.name).toBe(
      'SHIP_MEMO',
    );
    expect(editor.execute(deleteAttributeCommand('order', id))).toMatchObject({
      ok: true,
    });
    expect(
      entityOf(editor.model, 'order').attributes.some((each) => each.id === id),
    ).toBe(false);
  });
});

describe('지우기의 선택과 연쇄 수 (FR-10, AC-11, 부록 E.3)', () => {
  test('an area tab and an entity of the area: remove from the area or delete', async () => {
    const model = await read(example());
    expect(deleteChoice(model, 'sales', 'order')).toEqual({
      kind: 'area',
      area: 'sales',
      relationships: 4,
      subtypes: 0,
      areas: 1,
    });
  });

  test('FR-10: the subject areas it is a member of are counted (its places there go too)', async () => {
    const model = await read(example());
    // customer is in party and sales; category only in catalog.
    expect(deleteChoice(model, 'sales', 'customer').areas).toBe(2);
    expect(deleteChoice(model, ALL_TAB, 'category').areas).toBe(1);
    const none = await read({
      ...example(),
      'entities/memo.yaml': lines('id: memo', 'name: 메모', 'attributes: []'),
    });
    expect(deleteChoice(none, ALL_TAB, 'memo').areas).toBe(0);
  });

  test('an area tab and an outside box: delete only', async () => {
    const model = await read(example());
    // `category` is not in `sales` (a box of another area).
    expect(deleteChoice(model, 'sales', 'category')).toMatchObject({
      kind: 'outside',
    });
    expect(deleteChoice(model, 'sales', 'category')).not.toHaveProperty('area');
  });

  test('the whole tab: delete only; subtypes whose supertype it is are counted', async () => {
    const model = await read(example());
    expect(deleteChoice(model, ALL_TAB, 'customer')).toEqual({
      kind: 'all',
      relationships: 2,
      subtypes: 1,
      areas: 2,
    });
    // A member of a subtype is not its supertype.
    expect(deleteChoice(model, ALL_TAB, 'personal_customer')).toEqual({
      kind: 'all',
      relationships: 0,
      subtypes: 0,
      areas: 1,
    });
  });

  test('a recursive relationship counts once', async () => {
    const model = await read(example());
    const recursive = model.relationships.filter(
      (each) =>
        each.data.parent === 'category' || each.data.child === 'category',
    ).length;
    expect(deleteChoice(model, ALL_TAB, 'category').relationships).toBe(
      recursive,
    );
  });

  test('the commands: entity.delete, or subjectArea.removeEntities of the tab', () => {
    expect(deleteCommand('order', 'model')).toEqual({
      type: 'entity.delete',
      id: 'order',
    });
    expect(deleteCommand('order', 'area', 'sales')).toEqual({
      type: 'subjectArea.removeEntities',
      id: 'sales',
      entities: ['order'],
    });
  });
});

describe('이름·타입 칸의 명령 (FR-13, 부록 C.2)', () => {
  test('the logical name: set name; blank is an error, the same text nothing', async () => {
    const model = await read(example());
    const dtm = attributeOf(model, 'order', 'ord_dtm');
    expect(attributeNameCommand('order', dtm, 'logical', ' 주문 일시')).toEqual(
      {
        command: {
          type: 'attribute.update',
          entity: 'order',
          id: 'ord_dtm',
          set: { name: ' 주문 일시' },
        },
      },
    );
    expect(attributeNameCommand('order', dtm, 'logical', '  ')).toEqual({
      error: '논리명은 비울 수 없습니다',
    });
    expect(attributeNameCommand('order', dtm, 'logical', '주문일시')).toEqual(
      {},
    );
  });

  test('the physical name: set physical.name; blank unsets it', async () => {
    const model = await read(example());
    const dtm = attributeOf(model, 'order', 'ord_dtm');
    expect(attributeNameCommand('order', dtm, 'physical', 'ORDER_DTM')).toEqual(
      {
        command: {
          type: 'attribute.update',
          entity: 'order',
          id: 'ord_dtm',
          set: { physical: { name: 'ORDER_DTM' } },
        },
      },
    );
    expect(attributeNameCommand('order', dtm, 'physical', '')).toEqual({
      command: {
        type: 'attribute.update',
        entity: 'order',
        id: 'ord_dtm',
        unset: ['physical.name'],
      },
    });
    const total = attributeOf(model, 'order', 'total_amt');
    // No physical name: the cell opens blank, and blank is the same value.
    expect(attributeNameCommand('order', total, 'physical', '')).toEqual({});
  });

  test('the type: a domain, a type, a clear, an error, and nothing when the same', async () => {
    const model = await read(example());
    const addr = attributeOf(model, 'address', 'addr');
    expect(typeCommand(model, 'address', addr, '명')).toEqual({
      command: {
        type: 'attribute.update',
        entity: 'address',
        id: 'addr',
        set: { domain: 'name' },
        unset: ['type'],
      },
    });
    expect(typeCommand(model, 'address', addr, 'string(300)')).toEqual({
      command: {
        type: 'attribute.update',
        entity: 'address',
        id: 'addr',
        set: { type: { base: 'string', length: 300 } },
        unset: ['domain'],
      },
    });
    expect(typeCommand(model, 'address', addr, '')).toEqual({
      command: {
        type: 'attribute.update',
        entity: 'address',
        id: 'addr',
        unset: ['domain', 'type'],
      },
    });
    expect(typeCommand(model, 'address', addr, 'string(200)')).toEqual({});
    expect(typeCommand(model, 'address', addr, 'text')).toEqual({
      error:
        '타입을 읽지 못했습니다. 예: string(100), decimal(12,2), 또는 도메인 이름',
    });
    const dtm = attributeOf(model, 'order', 'ord_dtm');
    expect(typeCommand(model, 'order', dtm, '일시')).toEqual({});
    expect(typeCommand(model, 'order', dtm, 'datetime')).toEqual({});
  });

  describe('appendix C.3: the opening text committed unchanged gives no command', () => {
    /** The example with two domains named 코드 and a domain named `integer`. */
    const withDomains = () =>
      read({
        ...example(),
        'dictionary/extra.yaml': lines(
          'words: []',
          'domains:',
          '  - id: code_a',
          '    name: 겹친코드',
          '    type:',
          '      base: string',
          '      length: 10',
          '  - id: code_b',
          '    name: 겹친코드',
          '    type:',
          '      base: string',
          '      length: 20',
          '  - id: int_domain',
          '    name: integer',
          '    type:',
          '      base: integer',
        ),
      });
    const base = { id: 'x', name: '엑스' } as const;

    test('a scale with no precision is kept (decimal opens as "decimal")', async () => {
      const model = await withDomains();
      const attribute = {
        ...base,
        type: { base: 'decimal', scale: 2 },
      } as const;
      expect(typeCommand(model, 'order', attribute, 'decimal')).toEqual({});
      expect(typeCommand(model, 'order', attribute, ' decimal ')).toEqual({});
    });

    test('the second of two same-named domains stays the second', async () => {
      const model = await withDomains();
      expect(
        model.dictionaries
          .flatMap(({ data }) => data.domains ?? [])
          .map((domain) => domain.id),
      ).toEqual(expect.arrayContaining(['code_a', 'code_b']));
      const attribute = { ...base, domain: 'code_b' };
      expect(typeCommand(model, 'order', attribute, '겹친코드')).toEqual({});
    });

    test('a plain integer stays a type although a domain is named integer', async () => {
      const model = await withDomains();
      const attribute = { ...base, type: { base: 'integer' } } as const;
      expect(typeCommand(model, 'order', attribute, 'integer')).toEqual({});
      // Typed afresh, the domain's name comes first (appendix C.3 step 2).
      const other = { ...base, type: { base: 'string' } } as const;
      expect(typeCommand(model, 'order', other, 'integer')).toEqual({
        command: {
          type: 'attribute.update',
          entity: 'order',
          id: 'x',
          set: { domain: 'int_domain' },
          unset: ['type'],
        },
      });
    });

    test('a domain ID missing from the dictionary opens as its ID and gives no error', async () => {
      const model = await withDomains();
      const attribute = { ...base, domain: 'ghost' };
      expect(typeCommand(model, 'order', attribute, 'ghost')).toEqual({});
      expect(typeCommand(model, 'order', attribute, 'string(5)')).toMatchObject(
        { command: { set: { type: { base: 'string', length: 5 } } } },
      );
    });
  });

  test('the type commands run in the core and keep domain and type apart', async () => {
    const model = await read(example());
    const editor = createEditor(model);
    const addr = attributeOf(model, 'address', 'addr');
    expect(
      editor.execute(typeCommand(model, 'address', addr, '명').command!),
    ).toMatchObject({ ok: true });
    const named = attributeOf(editor.model, 'address', 'addr');
    expect(named.domain).toBe('name');
    expect(named.type).toBeUndefined();
    expect(
      editor.execute(
        typeCommand(editor.model, 'address', named, 'decimal(12,2)').command!,
      ),
    ).toMatchObject({ ok: true });
    const typed = attributeOf(editor.model, 'address', 'addr');
    expect(typed.domain).toBeUndefined();
    expect(typed.type).toEqual({ base: 'decimal', precision: 12, scale: 2 });
  });
});

describe('엔터티·속성 폼과 주제영역의 명령 (FR-10, FR-14, 부록 C.2)', () => {
  test('entity text fields: set, unset when blank, none when the same', async () => {
    const model = await read(example());
    const order = entityOf(model, 'order');
    expect(entityFieldCommand(order, 'name', '주문서')).toEqual({
      command: { type: 'entity.update', id: 'order', set: { name: '주문서' } },
    });
    expect(entityFieldCommand(order, 'name', ' ')).toEqual({
      error: '논리명은 비울 수 없습니다',
    });
    expect(entityFieldCommand(order, 'physical-name', '')).toEqual({
      command: { type: 'entity.update', id: 'order', unset: ['physical.name'] },
    });
    expect(entityFieldCommand(order, 'physical-name', 'ORDERS')).toEqual({});
    expect(entityFieldCommand(order, 'schema', 'shop')).toEqual({
      command: {
        type: 'entity.update',
        id: 'order',
        set: { physical: { schema: 'shop' } },
      },
    });
    expect(entityFieldCommand(order, 'schema', '')).toEqual({});
    expect(entityFieldCommand(order, 'definition', '')).toEqual({
      command: { type: 'entity.update', id: 'order', unset: ['definition'] },
    });
    expect(entityFieldCommand(order, 'note', '메모')).toEqual({
      command: { type: 'entity.update', id: 'order', set: { note: '메모' } },
    });
    expect(entityFieldCommand(order, 'note', '')).toEqual({});
  });

  test('the entity scope: both unsets it, the others set it', async () => {
    const model = await read(example());
    const order = entityOf(model, 'order');
    expect(entityFieldCommand(order, 'scope', 'both')).toEqual({});
    expect(entityFieldCommand(order, 'scope', 'logical')).toEqual({
      command: {
        type: 'entity.update',
        id: 'order',
        set: { scope: 'logical' },
      },
    });
    const logical = { ...order, scope: 'logical' as const };
    expect(entityFieldCommand(logical, 'scope', 'both')).toEqual({
      command: { type: 'entity.update', id: 'order', unset: ['scope'] },
    });
  });

  test('the attribute scope: following the entity unsets it, both is set', async () => {
    const model = await read(example());
    const dtm = attributeOf(model, 'order', 'ord_dtm');
    expect(attributeFieldCommand('order', dtm, 'scope', '')).toEqual({});
    expect(attributeFieldCommand('order', dtm, 'scope', 'both')).toEqual({
      command: {
        type: 'attribute.update',
        entity: 'order',
        id: 'ord_dtm',
        set: { scope: 'both' },
      },
    });
    const total = attributeOf(model, 'order', 'total_amt');
    expect(attributeFieldCommand('order', total, 'scope', '')).toEqual({
      command: {
        type: 'attribute.update',
        entity: 'order',
        id: 'total_amt',
        unset: ['scope'],
      },
    });
  });

  test('attribute text fields: definition and note', async () => {
    const model = await read(example());
    const total = attributeOf(model, 'order', 'total_amt');
    expect(attributeFieldCommand('order', total, 'definition', '')).toEqual({
      command: {
        type: 'attribute.update',
        entity: 'order',
        id: 'total_amt',
        unset: ['definition'],
      },
    });
    expect(attributeFieldCommand('order', total, 'note', '메모')).toEqual({
      command: {
        type: 'attribute.update',
        entity: 'order',
        id: 'total_amt',
        set: { note: '메모' },
      },
    });
  });

  test('a subject area check: addEntities or removeEntities, none when the same', async () => {
    const model = await read(example());
    expect(areaCommand(model, 'order', 'catalog', true)).toEqual({
      type: 'subjectArea.addEntities',
      id: 'catalog',
      entities: ['order'],
    });
    expect(areaCommand(model, 'order', 'sales', false)).toEqual({
      type: 'subjectArea.removeEntities',
      id: 'sales',
      entities: ['order'],
    });
    expect(areaCommand(model, 'order', 'sales', true)).toBeNull();
    expect(areaCommand(model, 'order', 'catalog', false)).toBeNull();
  });
});

describe('lostDraftMessage (FR-04 "편집 중인 칸", 부록 E.4)', () => {
  test('null while the target is there; the core’s not-found message and the text once it is gone', async () => {
    const model = await read(example());
    expect(lostDraftMessage(model, { entity: 'order' }, '글')).toBeNull();
    expect(
      lostDraftMessage(model, { entity: 'order', attribute: 'ord_dtm' }, '글'),
    ).toBeNull();
    expect(lostDraftMessage(undefined, { entity: 'nope' }, '글')).toBeNull();
    expect(lostDraftMessage(model, { entity: 'nope' }, '글')).toBe(
      'entity "nope" does not exist — 적은 글 "글"은 저장하지 않았습니다',
    );
    // A gone entity is told before its attribute, as the core finds them.
    expect(
      lostDraftMessage(model, { entity: 'nope', attribute: 'x' }, '글'),
    ).toBe('entity "nope" does not exist — 적은 글 "글"은 저장하지 않았습니다');
    expect(
      lostDraftMessage(model, { entity: 'order', attribute: 'x' }, ' 두\n줄 '),
    ).toBe(
      'attribute "x" does not exist in entity "order" — 적은 글 "두 줄"은 저장하지 않았습니다',
    );
  });

  test('a text longer than 30 characters is cut with …, by characters not code units', async () => {
    const model = await read(example());
    const text = '😀'.repeat(LOST_TEXT_LIMIT + 1);
    expect(lostDraftMessage(model, { entity: 'nope' }, text)).toBe(
      `entity "nope" does not exist — 적은 글 "${'😀'.repeat(LOST_TEXT_LIMIT)}…"은 저장하지 않았습니다`,
    );
    expect(
      lostDraftMessage(model, { entity: 'nope' }, '가'.repeat(LOST_TEXT_LIMIT)),
    ).toContain(`"${'가'.repeat(LOST_TEXT_LIMIT)}"`);
  });
});

describe('끌어 놓기의 명령과 격자 고정 (FR-11, 결정 6, 부록 C.2, 4.01)', () => {
  const placesIn = (
    model: ReadonlyModel,
    tab: string,
    level: 'attribute' | 'entity',
  ) =>
    Object.fromEntries(
      buildView(model, { tab, names: 'logical', level, filter: undefined })
        .nodes.filter((node) => node.kind === 'entity')
        .map((node) => [node.id, { x: node.x, y: node.y }]),
    );

  test('a tab with no layout: the moved box and every grid box of the tab at its place now', async () => {
    const model = await read(example());
    const grid = Object.fromEntries(gridPlaces(model, 'party', 'attribute'));
    expect(
      placeNodesCommand(model, 'party', 'attribute', {
        customer: { x: 500, y: 600 },
      }),
    ).toEqual({
      type: 'layout.placeNodes',
      subjectArea: 'party',
      nodes: { ...grid, customer: { x: 500, y: 600 } },
    });
  });

  test('a fully placed tab: only the moved box; the whole model tab has no subjectArea', async () => {
    const model = await read(example());
    expect(
      placeNodesCommand(model, 'sales', 'attribute', {
        order: { x: 1, y: 2 },
      }),
    ).toEqual({
      type: 'layout.placeNodes',
      subjectArea: 'sales',
      nodes: { order: { x: 1, y: 2 } },
    });
    const all = placeNodesCommand(model, ALL_TAB, 'attribute', {
      tag: { x: 3, y: 4 },
    });
    expect(all).not.toHaveProperty('subjectArea');
    expect(Object.keys((all as { nodes: object }).nodes)).toHaveLength(10);
  });

  test('run: the other boxes stay where they were, then stay under another level and the filter', async () => {
    const model = await read(example());
    const before = placesIn(model, 'party', 'attribute');
    const editor = createEditor(model);
    expect(
      editor.execute(
        placeNodesCommand(model, 'party', 'attribute', {
          customer: { x: 900, y: 40 },
        }),
      ),
    ).toMatchObject({ ok: true });
    const after = placesIn(editor.model, 'party', 'attribute');
    expect(after).toEqual({ ...before, customer: { x: 900, y: 40 } });
    expect(placesIn(editor.model, 'party', 'entity')).toEqual(after);
    expect(gridPlaces(editor.model, 'party', 'attribute').size).toBe(0);
  });
});

describe('새 엔터티의 묶음 (FR-09, 결정 6·7, 부록 C.1, 4.03)', () => {
  const fields = { id: 'delivery', name: '배송', physicalName: 'DELIVERY' };

  test('an area tab with a layout: entity.create in the area, then the box at the flow center less (98, 16)', async () => {
    const model = await read(example());
    expect(
      newEntityBatch(model, 'sales', 'attribute', { x: 710, y: 300 }, fields),
    ).toEqual({
      type: 'batch',
      commands: [
        {
          type: 'entity.create',
          id: 'delivery',
          name: '배송',
          physical: { name: 'DELIVERY' },
          subjectArea: 'sales',
        },
        {
          type: 'layout.placeNodes',
          subjectArea: 'sales',
          nodes: { delivery: { x: 612, y: 284 } },
        },
      ],
    });
  });

  test('a tab with grid boxes pins them; a taken top left moves 24 right and down', async () => {
    const model = await read(example());
    const grid = Object.fromEntries(gridPlaces(model, 'party', 'attribute'));
    expect(grid.address).toEqual({ x: 40, y: 40 });
    const command = newEntityBatch(
      model,
      'party',
      'attribute',
      { x: 40 + 98, y: 40 + 16 },
      { id: 'delivery', name: '배송', physicalName: '' },
    ) as { commands: readonly unknown[] };
    expect(command.commands[0]).toEqual({
      type: 'entity.create',
      id: 'delivery',
      name: '배송',
      subjectArea: 'party',
    });
    expect(command.commands[1]).toEqual({
      type: 'layout.placeNodes',
      subjectArea: 'party',
      nodes: { ...grid, delivery: { x: 64, y: 64 } },
    });
  });

  test('a layout node at the place counts as taken too; the whole model tab has no subjectArea', async () => {
    const model = await read(example());
    // sales places order at (380, 40).
    const sales = newEntityBatch(
      model,
      'sales',
      'attribute',
      { x: 380 + 98, y: 40 + 16 },
      fields,
    ) as { commands: readonly { nodes?: Record<string, unknown> }[] };
    expect(sales.commands[1].nodes!.delivery).toEqual({ x: 404, y: 64 });
    const all = newEntityBatch(
      model,
      ALL_TAB,
      'attribute',
      { x: 500, y: 500 },
      fields,
    ) as { commands: readonly object[] };
    for (const each of all.commands)
      expect(each).not.toHaveProperty('subjectArea');
  });

  test('no canvas to ask: the box goes to the grid origin (40, 40), or off it', async () => {
    const model = await read(example());
    const files = example();
    delete files['layouts/catalog.json'];
    const bare = await read(files);
    const at = (from: ReadonlyModel, tab: string) =>
      (
        newEntityBatch(from, tab, 'attribute', null, fields) as {
          commands: readonly { nodes: Record<string, unknown> }[];
        }
      ).commands[1].nodes.delivery;
    // sales places customer at (40, 40), the party grid address.
    expect(at(model, 'sales')).toEqual({ x: 64, y: 64 });
    expect(at(model, 'party')).toEqual({ x: 64, y: 64 });
    // Without its layout catalog's boxes are on the grid from (40, 40) too.
    expect(at(bare, 'catalog')).toEqual({ x: 64, y: 64 });
    const empty = await read(
      replaceIn(
        example(),
        'subject-areas/party.yaml',
        'entities:\n  - address\n  - corporate_customer\n  - customer\n  - personal_customer\n',
        'entities: []\n',
      ),
    );
    expect(at(empty, 'party')).toEqual({ x: 40, y: 40 });
  });

  test('run: the new entity is in the area at its place and no grid box moved', async () => {
    const model = await read(example());
    const before = buildView(model, {
      tab: 'party',
      names: 'logical',
      level: 'attribute',
      filter: undefined,
    }).nodes.filter((node) => node.kind === 'entity');
    const editor = createEditor(model);
    expect(
      editor.execute(
        newEntityBatch(model, 'party', 'attribute', { x: 900, y: 900 }, fields),
      ),
    ).toMatchObject({ ok: true });
    const after = buildView(editor.model, {
      tab: 'party',
      names: 'logical',
      level: 'attribute',
      filter: undefined,
    }).nodes;
    for (const node of before) {
      expect(
        after.find((each) => each.id === node.id),
        node.id,
      ).toMatchObject({
        x: node.x,
        y: node.y,
      });
    }
    expect(after.find((each) => each.id === 'delivery')).toMatchObject({
      x: 802,
      y: 884,
    });
  });
});
