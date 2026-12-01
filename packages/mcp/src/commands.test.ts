import { createEditor, loadModel } from '@erdmaker/core';
import { afterEach, describe, expect, test } from 'vitest';
import { serve, type Connected } from '../testing/connect.js';
import { exampleCopy, memoryFs, withFile } from '../testing/files.js';
import { changesetFile, handChangeset, over } from '../testing/fixtures.js';

// FR-13 3, the independent half (plan 4.3): for each input, the commands
// FR-06 says the tool makes, written here by hand. The only values asked of
// the core are the ids it gives to commands that name none (FR-04 "ID 적기").

type Command = Record<string, unknown>;

/** The ids the core gives `commands` run as one batch on the example. */
async function coreIds(commands: readonly Command[]): Promise<unknown[]> {
  const loaded = await loadModel(memoryFs(exampleCopy()), '');
  const result = createEditor(loaded.model).execute({
    type: 'batch',
    commands,
  });
  if (!result.ok) throw new Error(result.message);
  return result.ids ?? [];
}

interface Row {
  name: string;
  /** Calls made before, on the same server. */
  before?: readonly [string, Command][];
  /** A changeset written by hand that the call joins (`changeset: 'hand'`). */
  hand?: readonly Command[];
  tool: string;
  input: Command;
  expected: () => Promise<Command[]> | Command[];
}

const HAND_KEY: Command = {
  type: 'key.create',
  entity: 'order',
  kind: 'alternate',
  attributes: ['ord_dtm'],
  id: 'ak',
};

const RENAMES: readonly [string, Command, Command][] = (
  [
    ['entity', { id: 'tag' }, { id: 'tag' }, 'TAGS2'],
    [
      'attribute',
      { entity: 'order', id: 'ord_dtm' },
      { entity: 'order', id: 'ord_dtm' },
      'ORD_DTM2',
    ],
    [
      'key',
      { entity: 'order', id: 'pk' },
      { entity: 'order', id: 'pk' },
      'PK_ORDERS2',
    ],
    [
      'relationship',
      { id: 'customer_places_order' },
      { id: 'customer_places_order' },
      'FK_ORDERS_CUST2',
    ],
  ] as const
).flatMap(([kind, target, named, physical]) => {
  const type = `${kind}.update`;
  return [
    [
      `rename ${kind} name only`,
      { kind, ...target, name: '새 이름' },
      { type, ...named, set: { name: '새 이름' } },
    ],
    [
      `rename ${kind} physicalName only`,
      { kind, ...target, physicalName: physical },
      { type, ...named, set: { physical: { name: physical } } },
    ],
    [
      `rename ${kind} name and physicalName`,
      { kind, ...target, name: '새 이름', physicalName: physical },
      {
        type,
        ...named,
        set: { name: '새 이름', physical: { name: physical } },
      },
    ],
  ] as [string, Command, Command][];
});

const ROWS: readonly Row[] = [
  {
    name: 'create_entity { name }: the name and the id the core gives, nothing else',
    tool: 'create_entity',
    input: { name: '배송' },
    expected: async () => [
      {
        type: 'entity.create',
        name: '배송',
        id: (await coreIds([{ type: 'entity.create', name: '배송' }]))[0],
      },
    ],
  },
  {
    name: 'create_entity with every optional field: carried as they are, without the envelope fields',
    tool: 'create_entity',
    input: {
      name: '배송',
      id: 'delivery',
      definition: '배송 정보',
      note: '메모',
      scope: 'both',
      nameSource: 'manual',
      physical: { name: 'DELIVERY', schema: 'shop' },
      ext: { x: 1 },
      subjectArea: 'sales',
      model: '.',
      newChangeset: true,
      title: '제목',
      description: '설명',
    },
    expected: () => [
      {
        type: 'entity.create',
        name: '배송',
        id: 'delivery',
        definition: '배송 정보',
        note: '메모',
        scope: 'both',
        nameSource: 'manual',
        physical: { name: 'DELIVERY', schema: 'shop' },
        ext: { x: 1 },
        subjectArea: 'sales',
      },
    ],
  },
  {
    name: 'create_entity with three attributes, the first and third in the key: key.create lists them in order',
    tool: 'create_entity',
    input: {
      name: '배송',
      id: 'delivery',
      attributes: [
        {
          name: '셋째',
          id: 'c',
          domain: 'number',
          nullable: false,
          primaryKey: true,
        },
        { name: '둘째', id: 'b', domain: 'number' },
        {
          name: '첫째',
          id: 'a',
          domain: 'number',
          nullable: false,
          primaryKey: true,
        },
      ],
    },
    expected: () => [
      { type: 'entity.create', name: '배송', id: 'delivery' },
      {
        type: 'attribute.create',
        entity: 'delivery',
        name: '셋째',
        id: 'c',
        domain: 'number',
        nullable: false,
      },
      {
        type: 'attribute.create',
        entity: 'delivery',
        name: '둘째',
        id: 'b',
        domain: 'number',
      },
      {
        type: 'attribute.create',
        entity: 'delivery',
        name: '첫째',
        id: 'a',
        domain: 'number',
        nullable: false,
      },
      {
        type: 'key.create',
        entity: 'delivery',
        kind: 'primary',
        attributes: ['c', 'a'],
        id: 'pk',
      },
    ],
  },
  {
    name: 'create_entity with primaryKey: false: no key command',
    tool: 'create_entity',
    input: {
      name: '배송',
      id: 'delivery',
      attributes: [
        { name: '번호', id: 'no', domain: 'number', primaryKey: false },
      ],
    },
    expected: () => [
      { type: 'entity.create', name: '배송', id: 'delivery' },
      {
        type: 'attribute.create',
        entity: 'delivery',
        name: '번호',
        id: 'no',
        domain: 'number',
      },
    ],
  },
  {
    name: 'add_attribute without primaryKey: one attribute.create',
    tool: 'add_attribute',
    input: { entity: 'order', name: '메모', id: 'memo', domain: 'name' },
    expected: () => [
      {
        type: 'attribute.create',
        entity: 'order',
        name: '메모',
        id: 'memo',
        domain: 'name',
      },
    ],
  },
  {
    name: 'add_attribute with primaryKey on an entity with a primary key: key.update of the first primary key',
    hand: [HAND_KEY],
    tool: 'add_attribute',
    input: {
      entity: 'order',
      name: '주문구분',
      id: 'ord_div',
      domain: 'number',
      nullable: false,
      primaryKey: true,
      changeset: 'hand',
    },
    expected: () => [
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
    ],
  },
  {
    name: 'add_attribute with primaryKey on an entity without one: key.create',
    before: [['create_entity', { name: '무키', id: 'nopk' }]],
    tool: 'add_attribute',
    input: {
      entity: 'nopk',
      name: '번호',
      id: 'no',
      domain: 'number',
      nullable: false,
      primaryKey: true,
    },
    expected: () => [
      {
        type: 'attribute.create',
        entity: 'nopk',
        name: '번호',
        id: 'no',
        domain: 'number',
        nullable: false,
      },
      {
        type: 'key.create',
        entity: 'nopk',
        kind: 'primary',
        attributes: ['no'],
        id: 'pk',
      },
    ],
  },
  {
    name: 'add_attribute with before: carried as it is',
    tool: 'add_attribute',
    input: { entity: 'order', name: '메모', id: 'memo', before: 'ord_dtm' },
    expected: () => [
      {
        type: 'attribute.create',
        entity: 'order',
        name: '메모',
        id: 'memo',
        before: 'ord_dtm',
      },
    ],
  },
  {
    name: 'create_relationship, the least input: the id the core gives',
    tool: 'create_relationship',
    input: { kind: 'non-identifying', parent: 'order', child: 'tag' },
    expected: async () => {
      const command = {
        type: 'relationship.create',
        kind: 'non-identifying',
        parent: 'order',
        child: 'tag',
      };
      return [{ ...command, id: (await coreIds([command]))[0] }];
    },
  },
  {
    name: 'create_relationship with rolenames and cardinality: carried as they are',
    tool: 'create_relationship',
    input: {
      kind: 'non-identifying',
      parent: 'order',
      child: 'order',
      id: 'order_order',
      cardinality: { parent: 'zero-or-one', child: 'zero-or-more' },
      rolenames: {
        ord_no: {
          name: '원주문번호',
          id: 'org_ord_no',
          physical: { name: 'ORG_ORD_NO' },
        },
      },
    },
    expected: () => [
      {
        type: 'relationship.create',
        kind: 'non-identifying',
        parent: 'order',
        child: 'order',
        id: 'order_order',
        cardinality: { parent: 'zero-or-one', child: 'zero-or-more' },
        rolenames: {
          ord_no: {
            name: '원주문번호',
            id: 'org_ord_no',
            physical: { name: 'ORG_ORD_NO' },
          },
        },
      },
    ],
  },
  ...RENAMES.map(([name, input, command]): Row => ({
    name,
    tool: 'rename',
    input,
    expected: () => [command],
  })),
  {
    name: 'rename subjectArea name',
    tool: 'rename',
    input: { kind: 'subjectArea', id: 'sales', name: '판매2' },
    expected: () => [
      { type: 'subjectArea.update', id: 'sales', set: { name: '판매2' } },
    ],
  },
];

describe('AC-03 코어만 부르는 것: 입력과 명령', () => {
  let open: Connected[] = [];
  afterEach(async () => {
    for (const c of open) await c.close();
    open = [];
  });

  test.each(ROWS)('$name', async (row) => {
    let files = exampleCopy();
    if (row.hand !== undefined) {
      files = withFile(files, changesetFile('hand'), handChangeset(row.hand));
    }
    const c = await serve(over(files));
    open.push(c);
    const earlier: Command[] = [...(row.hand ?? [])];
    for (const [tool, args] of row.before ?? []) {
      const result = await c.call(tool, args);
      expect(result.isError).toBe(false);
      earlier.push(...(result.structuredContent as { added: Command[] }).added);
    }
    const result = await c.call(row.tool, row.input);
    expect(result.isError).toBe(false);
    const { added, changeset } = result.structuredContent as {
      added: Command[];
      changeset: { id: string };
    };
    const expected = await row.expected();
    expect(JSON.stringify(added)).toBe(JSON.stringify(expected));
    const file = JSON.parse(
      await c.fs.readText(changesetFile(changeset.id)),
    ) as { commands: Command[] };
    expect(JSON.stringify(file.commands)).toBe(
      JSON.stringify([...earlier, ...expected]),
    );
  });
});
