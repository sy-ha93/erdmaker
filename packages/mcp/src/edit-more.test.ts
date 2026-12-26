import { afterEach, describe, expect, test } from 'vitest';
import { serve, type Served } from '../testing/connect.js';
import { applyDirect, filesWithout } from '../testing/direct.js';
import { exampleCopy, readAll } from '../testing/files.js';
import { changesetFile, D_ID, over } from '../testing/fixtures.js';

// Appendix A.5: the tools that change and delete. Each row's commands are
// written by hand; the applied files are held against the core's own.

type Json = Record<string, unknown>;

interface Row {
  name: string;
  tool: string;
  input: Json;
  added: Json[];
}

const ROWS: readonly Row[] = [
  {
    name: 'a new type drops the DBMS types of the old one (U-01)',
    tool: 'update_attribute',
    input: {
      entity: 'product',
      id: 'spec',
      set: { type: { base: 'string', length: 300 } },
    },
    added: [
      {
        type: 'attribute.update',
        entity: 'product',
        id: 'spec',
        set: { type: { base: 'string', length: 300 } },
        unset: ['physical.types'],
      },
    ],
  },
  {
    name: "a domain's new type drops its DBMS types",
    tool: 'update_domain',
    input: { id: 'number', set: { type: { base: 'decimal', precision: 20 } } },
    added: [
      {
        type: 'domain.update',
        id: 'number',
        set: { type: { base: 'decimal', precision: 20 } },
        unset: ['physicalTypes'],
      },
    ],
  },
  {
    name: 'the type a domain has already leaves its DBMS types',
    tool: 'update_domain',
    input: {
      id: 'number',
      set: { type: { base: 'integer' }, definition: '새 정의' },
    },
    added: [
      {
        type: 'domain.update',
        id: 'number',
        set: { type: { base: 'integer' }, definition: '새 정의' },
      },
    ],
  },
  {
    name: 'a type unset and set again to itself leaves the DBMS types',
    tool: 'update_attribute',
    input: {
      entity: 'product',
      id: 'spec',
      unset: ['type'],
      set: { type: { base: 'json' } },
    },
    added: [
      {
        type: 'attribute.update',
        entity: 'product',
        id: 'spec',
        unset: ['type'],
        set: { type: { base: 'json' } },
      },
    ],
  },
  {
    name: 'a type and a default of an attribute',
    tool: 'update_attribute',
    input: {
      entity: 'product',
      id: 'prod_nm',
      set: { type: { base: 'string', length: 300 }, nullable: true },
      unset: ['definition'],
    },
    added: [
      {
        type: 'attribute.update',
        entity: 'product',
        id: 'prod_nm',
        set: { type: { base: 'string', length: 300 }, nullable: true },
        unset: ['definition'],
      },
    ],
  },
  {
    name: 'fields, primary key and place of an attribute at once',
    tool: 'update_attribute',
    input: {
      entity: 'tag',
      id: 'tag_nm',
      set: { nullable: false },
      primaryKey: true,
      before: 'tag_no',
    },
    added: [
      {
        type: 'attribute.update',
        entity: 'tag',
        id: 'tag_nm',
        set: { nullable: false },
      },
      {
        type: 'key.update',
        entity: 'tag',
        id: 'pk',
        set: { attributes: ['tag_no', 'tag_nm'] },
      },
      {
        type: 'attribute.move',
        entity: 'tag',
        id: 'tag_nm',
        before: 'tag_no',
      },
    ],
  },
  {
    name: 'an attribute out of the primary key',
    tool: 'update_attribute',
    input: { entity: 'order_item', id: 'line_no', primaryKey: false },
    added: [
      {
        type: 'key.update',
        entity: 'order_item',
        id: 'pk',
        set: { attributes: ['ord_no'] },
      },
    ],
  },
  {
    name: 'an entity',
    tool: 'update_entity',
    input: { id: 'tag', set: { physical: { name: 'TAGS' }, note: '메모' } },
    added: [
      {
        type: 'entity.update',
        id: 'tag',
        set: { physical: { name: 'TAGS' }, note: '메모' },
      },
    ],
  },
  {
    name: 'a relationship made identifying',
    tool: 'update_relationship',
    input: { id: 'customer_places_order', set: { kind: 'identifying' } },
    added: [
      {
        type: 'relationship.update',
        id: 'customer_places_order',
        set: { kind: 'identifying' },
      },
    ],
  },
  {
    name: 'an alternate key with a given id',
    tool: 'create_key',
    input: {
      entity: 'tag',
      kind: 'alternate',
      attributes: ['tag_nm'],
      id: 'ak',
    },
    added: [
      {
        type: 'key.create',
        entity: 'tag',
        kind: 'alternate',
        attributes: ['tag_nm'],
        id: 'ak',
      },
    ],
  },
  {
    name: 'the attributes of an index',
    tool: 'update_key',
    input: {
      entity: 'order',
      id: 'ie_ord_dtm',
      set: { attributes: ['ord_dtm'] },
    },
    added: [
      {
        type: 'key.update',
        entity: 'order',
        id: 'ie_ord_dtm',
        set: { attributes: ['ord_dtm'] },
      },
    ],
  },
  {
    name: 'a subject area',
    tool: 'create_subject_area',
    input: { name: '배송', id: 'delivery', entities: ['order', 'address'] },
    added: [
      {
        type: 'subjectArea.create',
        name: '배송',
        id: 'delivery',
        entities: ['order', 'address'],
      },
    ],
  },
  {
    name: 'name and entities of a subject area',
    tool: 'update_subject_area',
    input: {
      id: 'sales',
      set: { name: '판매' },
      addEntities: ['tag'],
      removeEntities: ['address'],
    },
    added: [
      { type: 'subjectArea.update', id: 'sales', set: { name: '판매' } },
      { type: 'subjectArea.addEntities', id: 'sales', entities: ['tag'] },
      {
        type: 'subjectArea.removeEntities',
        id: 'sales',
        entities: ['address'],
      },
    ],
  },
  {
    name: 'members of a subtype cluster, the new one before the old one goes',
    tool: 'update_subtype',
    input: {
      id: 'customer_type',
      unset: ['completeness'],
      addMembers: [{ entity: 'tag', id: 'customer_is_tag' }],
      removeMembers: ['customer_is_personal'],
    },
    added: [
      { type: 'subtype.update', id: 'customer_type', unset: ['completeness'] },
      {
        type: 'subtype.addMember',
        subtype: 'customer_type',
        entity: 'tag',
        id: 'customer_is_tag',
      },
      {
        type: 'subtype.removeMember',
        subtype: 'customer_type',
        id: 'customer_is_personal',
      },
    ],
  },
  {
    name: 'a word',
    tool: 'create_word',
    input: { name: '배송', id: 'dlvr', abbreviation: 'DLVR' },
    added: [
      { type: 'word.create', name: '배송', id: 'dlvr', abbreviation: 'DLVR' },
    ],
  },
  {
    name: 'a term',
    tool: 'update_term',
    input: { id: 'ord_dtm', set: { physicalName: 'ORDER_DTM' } },
    added: [
      {
        type: 'term.update',
        id: 'ord_dtm',
        set: { physicalName: 'ORDER_DTM' },
      },
    ],
  },
  {
    name: 'a domain',
    tool: 'update_domain',
    input: { id: 'code', set: { type: { base: 'string', length: 20 } } },
    added: [
      {
        type: 'domain.update',
        id: 'code',
        set: { type: { base: 'string', length: 20 } },
      },
    ],
  },
  ...(
    [
      ['entity', 'tag'],
      ['relationship', 'order_ships_to'],
      ['subjectArea', 'sales'],
      ['subtype', 'customer_type'],
    ] as const
  ).map(([kind, id]): Row => ({
    name: `delete of ${kind}`,
    tool: 'delete_object',
    input: { kind, id },
    added: [{ type: `${kind}.delete`, id }],
  })),
  ...(
    [
      ['attribute', 'ord_dtm'],
      ['key', 'ie_ord_dtm'],
    ] as const
  ).map(([kind, id]): Row => ({
    name: `delete of ${kind}`,
    tool: 'delete_object',
    input: { kind, entity: 'order', id },
    added: [{ type: `${kind}.delete`, entity: 'order', id }],
  })),
];

describe('고치고 지우는 도구 (부록 A.5)', () => {
  let open: Served[] = [];
  const start = async (options?: { autoApply: boolean }) => {
    const c = await serve(over(exampleCopy()), options);
    open.push(c);
    return c;
  };
  afterEach(async () => {
    for (const c of open) await c.close();
    open = [];
  });
  /** A call that must succeed. */
  const ok = async (c: Served, tool: string, input: Json) => {
    const result = await c.call(tool, input);
    expect(result.isError, result.texts[0]).toBe(false);
    return result.structuredContent as Json & { result: Json; pending: Json[] };
  };

  test.each(ROWS)(
    '$tool, $name: the commands, no model file written, and applied as the core does',
    async ({ tool, input, added }) => {
      const c = await start();
      const done = await ok(c, tool, input);
      expect(done.added).toEqual(added);
      expect(done.applied).toBe(false);
      expect(await filesWithout(c.fs, '.erdmaker/')).toEqual(exampleCopy());
      await ok(c, 'apply_changeset', {});
      expect(await filesWithout(c.fs, '.erdmaker/')).toEqual(
        await applyDirect(exampleCopy(), [added]),
      );
    },
  );

  test.each(ROWS)(
    '$tool, $name: with auto-apply on the files are the core’s at once',
    async ({ tool, input, added }) => {
      const c = await start({ autoApply: true });
      const done = await ok(c, tool, input);
      expect(done.applied).toBe(true);
      expect(await readAll(c.fs)).toEqual(
        await applyDirect(exampleCopy(), [added]),
      );
    },
  );

  test('ids the core made are written in the commands and named in the result', async () => {
    const c = await start();
    for (const [tool, input, field] of [
      ['create_word', { name: '배송', abbreviation: 'DLVR' }, 'word'],
      ['create_term', { name: '배송번호', words: ['ord', 'no'] }, 'term'],
      [
        'create_domain',
        { name: '여부', dataType: { base: 'boolean' } },
        'domain',
      ],
      ['create_subject_area', { name: '배송' }, 'subjectArea'],
      [
        'create_subtype',
        { supertype: 'product', members: [{ entity: 'address' }] },
        'subtype',
      ],
    ] as const) {
      const done = await ok(c, tool, input);
      const [command] = done.added as Json[];
      expect(typeof command!.id).toBe('string');
      expect((done.result[field] as Json).id).toBe(command!.id);
    }
    await ok(c, 'apply_changeset', {});
    const checked = await ok(c, 'validate_model', {});
    expect(JSON.stringify(checked)).not.toContain('"severity":"error"');
  });

  test('create_subtype writes the member ids in its command, and a later call can name them', async () => {
    const c = await start();
    const made = await ok(c, 'create_subtype', {
      supertype: 'product',
      members: [{ entity: 'address' }, { entity: 'tag', id: 'mine' }],
    });
    const [command] = made.added as { id: string; members: Json[] }[];
    const held = (made.result.subtype as { members: Json[] }).members;
    expect(command!.members).toEqual([
      { entity: 'address', id: held[0]!.id },
      { entity: 'tag', id: 'mine' },
    ]);
    expect(typeof held[0]!.id).toBe('string');
    const changed = await ok(c, 'update_subtype', {
      id: command!.id,
      addMembers: [{ entity: 'order' }],
      removeMembers: [held[0]!.id],
    });
    expect(typeof (changed.added as Json[])[0]!.id).toBe('string');
    expect(
      (changed.result.subtype as { members: Json[] }).members.map(
        (item) => item.entity,
      ),
    ).toEqual(['tag', 'order']);
  });

  test('the result shows the object after the change', async () => {
    const c = await start();
    const attribute = await ok(c, 'update_attribute', {
      entity: 'tag',
      id: 'tag_nm',
      set: { definition: '새 정의' },
    });
    expect(
      (
        (attribute.result.entity as Json).attributes as {
          id: string;
          definition?: string;
        }[]
      ).find((item) => item.id === 'tag_nm')!.definition,
    ).toBe('새 정의');
    const relationship = await ok(c, 'update_relationship', {
      id: 'customer_places_order',
      set: { kind: 'identifying' },
    });
    expect((relationship.result.relationship as Json).kind).toBe('identifying');
    expect((relationship.result.child as Json).id).toBe('order');
    const key = await ok(c, 'delete_object', {
      kind: 'key',
      entity: 'order',
      id: 'ie_ord_dtm',
    });
    expect(key.result.deleted).toEqual({
      kind: 'key',
      id: 'ie_ord_dtm',
      entity: 'order',
    });
    expect((key.result.entity as Json).id).toBe('order');
  });

  test('delete of an entity: pending names every file that goes or changes', async () => {
    const c = await start();
    const done = await ok(c, 'delete_object', { kind: 'entity', id: 'tag' });
    expect(done.pending.map((item) => [item.change, item.file])).toEqual([
      ['modified', 'entities/product_tag.yaml'],
      ['removed', 'entities/tag.yaml'],
      ['modified', 'layouts/catalog.json'],
      ['removed', 'relationships/product_has_tag.yaml'],
      ['removed', 'relationships/product_tag_tag.yaml'],
      ['modified', 'subject-areas/catalog.yaml'],
    ]);
  });

  test('make, change and delete in one changeset: nothing of it is left', async () => {
    const c = await start();
    await ok(c, 'create_entity', {
      name: '임시',
      id: 'temp',
      attributes: [{ name: '번호', id: 'no', primaryKey: true }],
    });
    await ok(c, 'update_attribute', {
      entity: 'temp',
      id: 'no',
      primaryKey: false,
    });
    const back = await ok(c, 'update_attribute', {
      entity: 'temp',
      id: 'no',
      primaryKey: true,
    });
    expect((back.added as Json[])[0]!.type).toBe('key.create');
    const gone = await ok(c, 'delete_object', { kind: 'entity', id: 'temp' });
    expect(gone.pending).toEqual([]);
    await ok(c, 'apply_changeset', {});
    expect(await filesWithout(c.fs, '.erdmaker/')).toEqual(exampleCopy());
  });

  test('a domain in use is not deleted, and the changeset is not made', async () => {
    const c = await start();
    const result = await c.call('delete_object', {
      kind: 'domain',
      id: 'date',
    });
    expect(result.isError).toBe(true);
    expect((result.structuredContent as { error: Json }).error.code).toBe(
      'validation',
    );
    expect((await readAll(c.fs))[changesetFile(D_ID)]).toBeUndefined();
  });

  test.each([
    ['update_entity', { id: 'tag' }, 'update_entity needs one of set, unset'],
    [
      'update_subtype',
      { id: 'customer_type' },
      'update_subtype needs one of set, unset, addMembers, removeMembers',
    ],
    [
      'delete_object',
      { kind: 'attribute', id: 'tag_nm' },
      'delete_object of attribute needs entity',
    ],
    [
      'delete_object',
      { kind: 'word', id: 'cust', entity: 'tag' },
      'delete_object of word does not take entity',
    ],
    [
      'update_attribute',
      { entity: 'tag', id: 'tag_no', primaryKey: true },
      'attribute "tag_no" is already in the primary key of "tag"',
    ],
    [
      'update_attribute',
      { entity: 'tag', id: 'tag_nm', primaryKey: false },
      'attribute "tag_nm" is not in the primary key of "tag"',
    ],
  ])('%s %j: invalid-input', async (tool, input, message) => {
    const c = await start();
    const result = await c.call(tool, input);
    expect(result.structuredContent).toEqual({
      error: { code: 'invalid-input', message },
    });
    expect(await readAll(c.fs)).toEqual(exampleCopy());
  });

  test('update_attribute of an entity or attribute that is not there: not-found', async () => {
    const c = await start();
    for (const input of [
      { entity: 'nope', id: 'x', primaryKey: true },
      { entity: 'nope', id: 'x', primaryKey: false },
      { entity: 'tag', id: 'nope', primaryKey: false },
      { entity: 'tag', id: 'nope', set: { nullable: true } },
    ]) {
      const result = await c.call('update_attribute', input);
      expect(
        (result.structuredContent as { error: Json }).error.code,
        JSON.stringify(input),
      ).toBe('not-found');
    }
  });
});
