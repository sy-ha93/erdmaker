import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, test } from 'vitest';
import {
  type Command,
  createEditor,
  createMemoryFileSystem,
  diffModels,
  loadModel,
  type MergeConflict,
  mergeModels,
  type ModelMergeOptions,
  type MergeSide,
  type ReadonlyModel,
  serializeModel,
} from '../index.js';

/** `docs/specs/model-merge.md`. */

const SHOP = fileURLToPath(
  new URL('../../../../format/v0/examples/shop', import.meta.url),
);
let base: ReadonlyModel;
beforeAll(async () => {
  const files: Record<string, string> = {};
  for (const name of readdirSync(SHOP, { recursive: true }) as string[]) {
    const path = join(SHOP, name);
    if (statSync(path).isFile()) {
      files[name.split('\\').join('/')] = readFileSync(path, 'utf8');
    }
  }
  base = (await loadModel(createMemoryFileSystem(files), '')).model;
});

function after(model: ReadonlyModel, ...commands: Command[]): ReadonlyModel {
  const editor = createEditor(model, {});
  for (const command of commands) {
    const result = editor.execute(command);
    if (!result.ok) throw new Error(result.message);
  }
  return editor.model;
}
const by = (...commands: Command[]) => after(base, ...commands);
const texts = (model: ReadonlyModel) => serializeModel(model);
const errors = (merged: ReturnType<typeof mergeModels>) =>
  merged.issues
    .filter(({ severity }) => severity === 'error')
    .map(({ message }) => message);
const entity = (model: ReadonlyModel, id: string) =>
  model.entities.find(({ data }) => data.id === id)?.data;
const attribute = (model: ReadonlyModel, of: string, id: string) =>
  entity(model, of)?.attributes.find((one) => one.id === id);
const take = (all: Record<string, MergeSide>): ModelMergeOptions => ({
  take: new Map(Object.entries(all)),
});
const brief = (conflicts: readonly MergeConflict[]) =>
  conflicts.map(({ key, taken }) => (taken ? [key, taken] : key));

const rename = (id: string, name: string): Command => ({
  type: 'entity.update',
  id,
  set: { name },
});
const widen = (of: string, attributes: string[]): Command => ({
  type: 'key.update',
  entity: of,
  id: 'pk',
  set: { attributes },
});
const retype = (of: string, id: string, length: number): Command => ({
  type: 'attribute.update',
  entity: of,
  id,
  set: { type: { base: 'string', length } },
  unset: ['domain'],
});

describe('mergeModels', () => {
  test('one side changed: that side, whichever it is', () => {
    const changed = by(
      rename('customer', '손님'),
      { type: 'entity.delete', id: 'tag' },
      { type: 'layout.placeNodes', nodes: { order: { x: 7, y: 9 } } } as never,
    );
    for (const merged of [
      mergeModels(base, changed, base),
      mergeModels(base, base, changed),
      mergeModels(base, changed, changed),
    ]) {
      expect(merged.conflicts).toEqual([]);
      expect(texts(merged.model)).toEqual(texts(changed));
    }
  });

  test('two fields, two attributes and two objects: all of it, no question', () => {
    const ours = by(
      rename('customer', '손님'),
      retype('customer', 'email', 100),
      {
        type: 'attribute.create',
        entity: 'product',
        name: '무게',
      },
    );
    const theirs = by(
      { type: 'entity.update', id: 'customer', set: { definition: '뜻' } },
      {
        type: 'attribute.create',
        entity: 'product',
        name: '색',
      },
      { type: 'entity.create', name: '창고' },
    );
    const merged = mergeModels(base, ours, theirs);
    expect(merged.conflicts).toEqual([]);
    expect(errors(merged)).toEqual([]);
    expect(entity(merged.model, 'customer')).toMatchObject({
      name: '손님',
      definition: '뜻',
    });
    expect(attribute(merged.model, 'customer', 'email')?.type?.length).toBe(
      100,
    );
    const names = entity(merged.model, 'product')!.attributes.map(
      (a) => a.name,
    );
    expect(names).toEqual(expect.arrayContaining(['무게', '색']));
    expect(merged.model.entities).toHaveLength(base.entities.length + 1);
  });

  test('the same field: a conflict, ours until told', () => {
    const ours = by(retype('customer', 'email', 100));
    const theirs = by(retype('customer', 'email', 200));
    const key = 'entity:customer/attribute:email/type';
    const open = mergeModels(base, ours, theirs);
    expect(open.conflicts).toEqual([
      {
        key,
        kind: 'entity',
        id: 'customer',
        name: '고객',
        part: { kind: 'attribute', id: 'email', name: '이메일' },
        field: 'type',
        base: { base: 'string', length: 320 },
        ours: { base: 'string', length: 100 },
        theirs: { base: 'string', length: 200 },
      },
    ]);
    expect(attribute(open.model, 'customer', 'email')?.type?.length).toBe(100);
    const told = mergeModels(base, ours, theirs, take({ [key]: 'theirs' }));
    expect(brief(told.conflicts)).toEqual([[key, 'theirs']]);
    expect(told.unknown).toEqual([]);
    expect(attribute(told.model, 'customer', 'email')?.type?.length).toBe(200);
    const all = mergeModels(base, ours, theirs, { prefer: 'theirs' });
    expect(texts(all.model)).toEqual(texts(told.model));
  });

  test('a key nothing has is told', () => {
    expect(
      mergeModels(base, base, base, take({ 'entity:nobody/type': 'ours' }))
        .unknown,
    ).toEqual(['entity:nobody/type']);
  });

  test('the type of a parent key: one question, and the children follow', () => {
    const ours = by(retype('customer', 'cust_no', 10));
    const theirs = by(retype('customer', 'cust_no', 20));
    const merged = mergeModels(
      base,
      ours,
      theirs,
      take({ 'entity:customer/attribute:cust_no/type': 'theirs' }),
    );
    expect(brief(merged.conflicts)).toEqual([
      ['entity:customer/attribute:cust_no/type', 'theirs'],
    ]);
    expect(errors(merged)).toEqual([]);
    expect(attribute(merged.model, 'order', 'cust_no')?.type?.length).toBe(20);
    expect(texts(merged.model)).toEqual(texts(theirs));
  });

  test('ours widens a key, theirs adds a child of it: the child has the new key', () => {
    const wide = by(
      {
        type: 'attribute.create',
        entity: 'customer',
        id: 'branch',
        name: '지점번호',
      },
      widen('customer', ['cust_no', 'branch']),
    );
    const added = by(
      { type: 'entity.create', id: 'coupon', name: '쿠폰' },
      {
        type: 'relationship.create',
        id: 'customer_has_coupon',
        kind: 'non-identifying',
        parent: 'customer',
        child: 'coupon',
      },
    );
    for (const [a, b] of [
      [wide, added],
      [added, wide],
    ] as const) {
      const merged = mergeModels(base, a, b);
      expect(merged.conflicts).toEqual([]);
      expect(errors(merged)).toEqual([]);
      expect(entity(merged.model, 'coupon')!.attributes).toHaveLength(2);
    }
  });

  test('removed here and changed there', () => {
    const ours = by({ type: 'entity.delete', id: 'customer' });
    const theirs = by(rename('customer', '손님'));
    const open = mergeModels(base, ours, theirs);
    expect(brief(open.conflicts)).toEqual(['entity:customer']);
    expect(entity(open.model, 'customer')).toBeUndefined();
    expect(errors(open)).toEqual([]);
    // Brought back whole: its relationships and what they made too.
    const back = mergeModels(
      base,
      ours,
      theirs,
      take({ 'entity:customer': 'theirs' }),
    );
    expect(errors(back)).toEqual([]);
    expect(diffModels(theirs, back.model).items).toEqual([]);
  });

  test('a relationship to what the other removed is a question too', () => {
    const ours = by({ type: 'entity.delete', id: 'tag' });
    const theirs = by({
      type: 'relationship.create',
      id: 'tag_order',
      kind: 'non-identifying',
      parent: 'tag',
      child: 'order',
    });
    const open = mergeModels(base, ours, theirs);
    expect(open.conflicts).toMatchObject([{ key: 'entity:tag', used: true }]);
    expect(errors(open).join()).toContain('tag');
    const back = mergeModels(
      base,
      ours,
      theirs,
      take({ 'entity:tag': 'theirs' }),
    );
    expect(errors(back)).toEqual([]);
    expect(diffModels(theirs, back.model).items).toEqual([]);
    expect(back.unknown).toEqual([]);
    const all = mergeModels(base, ours, theirs, { prefer: 'theirs' });
    expect(brief(all.conflicts)).toEqual([['entity:tag', 'theirs']]);
    expect(texts(all.model)).toEqual(texts(back.model));
  });

  test('one removes an entity, the other puts it in an area: gone from there', () => {
    const ours = by({ type: 'entity.delete', id: 'tag' });
    const theirs = by({
      type: 'subjectArea.addEntities',
      id: 'sales',
      entities: ['tag'],
    });
    const merged = mergeModels(base, ours, theirs);
    expect(errors(merged)).toEqual([]);
    expect(merged.conflicts).toEqual([]);
  });

  test('the same id made twice, and boxes moved twice', () => {
    const make = (name: string, x: number) =>
      by({ type: 'entity.create', id: 'coupon', name }, {
        type: 'layout.placeNodes',
        nodes: { coupon: { x, y: 0 } },
      } as never);
    const merged = mergeModels(base, make('쿠폰', 1), make('할인권', 2));
    expect(brief(merged.conflicts)).toEqual(['entity:coupon/name']);
    expect(errors(merged)).toEqual([]);
    const whole = merged.model.layouts.find(
      ({ data }) => data.subjectArea === undefined,
    )!;
    expect(whole.data.nodes.coupon!.x).toBe(1);
  });

  test('two new things in one file name get two files', () => {
    const at = (id: string): ReadonlyModel => ({
      ...base,
      entities: [
        ...base.entities,
        {
          file: 'entities/new.yaml',
          data: { id, name: id, attributes: [] },
        },
      ],
    });
    const { model } = mergeModels(base, at('one'), at('two'));
    expect(model.entities.slice(-2).map(({ file }) => file)).toEqual([
      'entities/new.yaml',
      'entities/new_2.yaml',
    ]);
  });

  test('the order of the attributes: of who changed it, asked when both did', () => {
    const move = (id: string): Command => ({
      type: 'attribute.move',
      entity: 'customer',
      id,
      before: 'cust_no',
    });
    const ids = (model: ReadonlyModel) =>
      entity(model, 'customer')!.attributes.map(({ id }) => id);
    const ours = by(move('email'));
    const theirs = by({
      type: 'attribute.create',
      entity: 'customer',
      id: 'tel',
      name: '전화',
    });
    for (const [a, b] of [
      [ours, theirs],
      [theirs, ours],
    ] as const) {
      const merged = mergeModels(base, a, b);
      expect(merged.conflicts).toEqual([]);
      expect(ids(merged.model)[0]).toBe('email');
      expect(ids(merged.model)).toContain('tel');
    }
    const other = by(move('cust_nm'));
    const key = 'entity:customer/attributes.order';
    expect(brief(mergeModels(base, ours, other).conflicts)).toEqual([key]);
    const told = mergeModels(base, ours, other, take({ [key]: 'theirs' }));
    expect(ids(told.model)).toEqual(ids(other));
  });

  test('words of the dictionary are merged one by one', () => {
    const [word] = base.dictionaries.flatMap(({ data }) => data.words ?? []);
    const ours = by(
      { type: 'word.create', name: '창고', abbreviation: 'WH' },
      { type: 'word.update', id: word!.id, set: { abbreviation: 'AAA' } },
    );
    const theirs = by(
      { type: 'word.create', name: '배송', abbreviation: 'DLV' },
      { type: 'word.update', id: word!.id, set: { abbreviation: 'BBB' } },
    );
    const merged = mergeModels(base, ours, theirs);
    expect(brief(merged.conflicts)).toEqual([
      `dictionary/standard.yaml::word:${word!.id}/abbreviation`,
    ]);
    const names = merged.model.dictionaries.flatMap(({ data }) =>
      (data.words ?? []).map(({ name }) => name),
    );
    expect(names).toEqual(expect.arrayContaining(['창고', '배송']));
    expect(new Set(names).size).toBe(names.length);
  });

  test('changes none of the models, and needs no common version', () => {
    const ours = by(rename('customer', '손님'));
    const before = JSON.stringify([base, ours]);
    const merged = mergeModels(undefined, ours, base);
    expect(brief(merged.conflicts)).toEqual(['entity:customer/name']);
    expect(JSON.stringify([base, ours])).toBe(before);
  });

  test('a domain and a type are one value', () => {
    const domains = base.dictionaries.flatMap(({ data }) => data.domains ?? []);
    const other = domains.find(({ id }) => id !== 'name')!.id;
    const ours = by({
      type: 'attribute.update',
      entity: 'customer',
      id: 'cust_nm',
      set: { domain: other },
    });
    const theirs = by(retype('customer', 'cust_nm', 70));
    for (const side of ['ours', 'theirs'] as const) {
      const merged = mergeModels(base, ours, theirs, { prefer: side });
      expect(brief(merged.conflicts)).toEqual([
        ['entity:customer/attribute:cust_nm/type', side],
      ]);
      expect(errors(merged)).toEqual([]);
      const { domain, type } = attribute(merged.model, 'customer', 'cust_nm')!;
      expect([domain, type?.length]).toEqual(
        side === 'ours' ? [other, undefined] : [undefined, 70],
      );
    }
  });

  test('an attribute kept against its parent key stays as a plain one', () => {
    const ours = by({
      type: 'attribute.update',
      entity: 'order',
      id: 'ship_addr_no',
      set: { definition: '받는 곳' },
    });
    const theirs = by(
      { type: 'attribute.create', entity: 'address', id: 'code', name: '코드' },
      widen('address', ['code']),
    );
    const key = 'entity:order/attribute:ship_addr_no';
    expect(attribute(theirs, 'order', 'ship_addr_no')).toBeUndefined();
    const merged = mergeModels(base, ours, theirs, take({ [key]: 'ours' }));
    expect(brief(merged.conflicts)).toEqual([[key, 'ours']]);
    const kept = attribute(merged.model, 'order', 'ship_addr_no');
    expect(kept).toMatchObject({ definition: '받는 곳' });
    expect(kept).not.toHaveProperty('migratedFrom');
    expect(errors(merged)).toEqual([]);
  });

  test('a key with what a removed relationship made asks for the relationship', () => {
    const ours = by({
      type: 'relationship.delete',
      id: 'customer_places_order',
    });
    const theirs = by({
      type: 'key.create',
      entity: 'order',
      id: 'ak_new',
      kind: 'alternate',
      attributes: ['cust_no'],
    });
    const open = mergeModels(base, ours, theirs);
    const back = mergeModels(base, ours, theirs, { prefer: 'theirs' });
    expect(open.conflicts.map(({ key }) => key)).toContain(
      'relationship:customer_places_order',
    );
    expect(errors(back)).toEqual([]);
    expect(diffModels(theirs, back.model).items).toEqual([]);
  });

  test('a kept column is a plain one when its relationship is gone', () => {
    const ours = by({
      type: 'attribute.update',
      entity: 'order',
      id: 'bill_addr_no',
      set: { definition: '청구지' },
    });
    const theirs = by({ type: 'relationship.delete', id: 'order_bills_to' });
    const merged = mergeModels(base, ours, theirs, { prefer: 'ours' });
    expect(brief(merged.conflicts)).toEqual([
      ['entity:order/attribute:bill_addr_no', 'ours'],
    ]);
    expect(errors(merged)).toEqual([]);
    expect(attribute(merged.model, 'order', 'bill_addr_no')).toMatchObject({
      definition: '청구지',
    });
  });

  test('a key on what a removed subtype member made asks for the member', () => {
    const { data } = base.subtypes[0]!;
    const member = data.members.find(
      ({ entity: of }) => of === 'corporate_customer',
    )!;
    const ours = by({
      type: 'subtype.removeMember',
      subtype: data.id,
      id: member.id,
    });
    const theirs = by({
      type: 'key.create',
      entity: 'corporate_customer',
      id: 'ie_new',
      kind: 'inversion',
      attributes: ['cust_no'],
    });
    const open = mergeModels(base, ours, theirs);
    expect(open.conflicts.map(({ key }) => key)).toContain(
      `subtype:${data.id}/members:${member.id}`,
    );
    const back = mergeModels(base, ours, theirs, { prefer: 'theirs' });
    expect(errors(back)).toEqual([]);
    expect(diffModels(theirs, back.model).items).toEqual([]);
  });

  /** The model with the entries `ids` of its dictionary in the file `to`, changed by `change`. */
  const refiled = (
    model: ReadonlyModel,
    to: string,
    ids: (id: string) => boolean = () => true,
  ): ReadonlyModel => {
    const [first] = model.dictionaries;
    const part = (test: (id: string) => boolean) =>
      Object.fromEntries(
        (['words', 'terms', 'domains'] as const).flatMap((list) => {
          const found = (first!.data[list] ?? []).filter(({ id }) => test(id));
          return found.length === 0 ? [] : [[list, found]];
        }),
      );
    const rest = part((id) => !ids(id));
    return {
      ...model,
      dictionaries: [
        ...(Object.keys(rest).length > 0 ? [{ ...first!, data: rest }] : []),
        { file: to, data: part(ids) },
      ],
    };
  };
  const reworded = (model: ReadonlyModel, id: string): ReadonlyModel => ({
    ...model,
    dictionaries: model.dictionaries.map((item) => ({
      ...item,
      data: {
        ...item.data,
        ...(item.data.words && {
          words: item.data.words.map((one) =>
            one.id === id ? { ...one, abbreviation: 'NEW' } : one,
          ),
        }),
      },
    })),
  });

  test('a dictionary file both renamed, or one, and what else changed in it', () => {
    const TO = 'dictionary/words.yaml';
    const word = base.dictionaries[0]!.data.words![0]!.id;
    const words = (model: ReadonlyModel) =>
      model.dictionaries.flatMap(({ file, data }) =>
        (data.words ?? []).map(({ id, abbreviation }) => [
          file,
          id,
          abbreviation,
        ]),
      );
    const renamed = refiled(base, TO);
    const without: ReadonlyModel = {
      ...renamed,
      dictionaries: renamed.dictionaries.map((item) => ({
        ...item,
        data: {
          ...item.data,
          words: item.data.words!.filter(({ id }) => id !== word),
        },
      })),
    };
    // Both renamed it; one took a word away. It does not come back.
    for (const [ours, theirs] of [
      [refiled(base, TO), without],
      [without, refiled(base, TO)],
    ] as const) {
      const merged = mergeModels(base, ours, theirs);
      expect(words(merged.model).map(([, id]) => id)).not.toContain(word);
    }
    // One renamed it, or moved the word; the other changed the word.
    for (const moved of [
      refiled(base, TO),
      refiled(base, TO, (id) => id === word),
    ]) {
      for (const [ours, theirs] of [
        [moved, reworded(base, word)],
        [reworded(base, word), moved],
      ] as const) {
        const merged = mergeModels(base, ours, theirs);
        expect(merged.conflicts).toEqual([]);
        expect(errors(merged)).toEqual([]);
        expect(words(merged.model).filter(([, id]) => id === word)).toEqual([
          [TO, word, 'NEW'],
        ]);
      }
    }
  });

  test('a dictionary one stops listing and the other newly uses is asked for as that', () => {
    const extra = {
      id: 'extra',
      name: '추가',
      type: { base: 'string', length: 5 },
    };
    const two = (listed: boolean): ReadonlyModel => ({
      ...base,
      manifest: {
        ...base.manifest!,
        data: {
          ...base.manifest!.data,
          dictionaries: ['dictionary', ...(listed ? ['two'] : [])],
        },
      },
      dictionaries: [
        ...base.dictionaries,
        { file: 'two/a.yaml', data: { domains: [extra] } } as never,
      ],
    });
    const theirs = after(two(true), {
      type: 'attribute.update',
      entity: 'customer',
      id: 'email',
      set: { domain: 'extra' },
    });
    const open = mergeModels(two(true), two(false), theirs);
    expect(brief(open.conflicts)).toEqual(['model/dictionaries:two']);
    const back = mergeModels(two(true), two(false), theirs, {
      prefer: 'theirs',
    });
    expect(errors(back)).toEqual([]);
    expect(back.model.manifest?.data.dictionaries).toEqual([
      'dictionary',
      'two',
    ]);
  });

  test('the default dictionary folder one leaves out by listing another, newly used by the other', () => {
    const { data } = base.manifest!;
    const listing: ReadonlyModel = {
      ...base,
      manifest: {
        ...base.manifest!,
        data: { ...data, dictionaries: ['two'] },
      },
    };
    const domain = base.dictionaries[0]!.data.domains![0]!.id;
    const uses = by({
      type: 'attribute.create',
      entity: 'customer',
      id: 'fresh',
      name: '새것',
      domain,
    } as Command);
    for (const [ours, theirs, side] of [
      [listing, uses, 'theirs'],
      [uses, listing, 'ours'],
    ] as const) {
      const open = mergeModels(base, ours, theirs);
      expect(brief(open.conflicts)).toEqual(['model/dictionaries:dictionary']);
      const back = mergeModels(base, ours, theirs, { prefer: side });
      expect(errors(back)).toEqual([]);
      // Both folders: taking the one does not put the other away.
      expect([...back.model.manifest!.data.dictionaries!].sort()).toEqual([
        'dictionary',
        'two',
      ]);
      expect(attribute(back.model, 'customer', 'fresh')?.domain).toBe(domain);
    }
  });

  test('what is made of a column whose relationship the other removed is asked for', () => {
    const id = 'product_ordered_as_item';
    const gone = by({ type: 'relationship.delete', id });
    const wide = by(
      {
        type: 'attribute.create',
        entity: 'product',
        id: 'zone',
        name: '구역',
        domain: 'number',
      },
      widen('product', ['prod_no', 'zone']),
    );
    const key = (kind: 'alternate' | 'inversion', attributes: string[]) =>
      after(wide, {
        type: 'key.create',
        entity: 'order_item',
        id: 'made',
        kind,
        attributes,
      });
    // Nothing made of it: it goes with the relationship.
    const plain = mergeModels(base, gone, wide);
    expect(plain.conflicts).toEqual([]);
    expect(attribute(plain.model, 'order_item', 'zone')).toBeUndefined();
    for (const used of [
      key('alternate', ['zone', 'qty']),
      key('inversion', ['zone']),
      after(wide, {
        type: 'attribute.update',
        entity: 'order_item',
        id: 'zone',
        set: { definition: '적은 것' },
      }),
    ]) {
      for (const [ours, theirs, side] of [
        [gone, used, 'theirs'],
        [used, gone, 'ours'],
      ] as const) {
        const open = mergeModels(base, ours, theirs);
        expect(brief(open.conflicts)).toEqual([`relationship:${id}`]);
        const back = mergeModels(base, ours, theirs, { prefer: side });
        expect(errors(back)).toEqual([]);
        expect(diffModels(used, back.model).items).toEqual([]);
        const other = mergeModels(base, ours, theirs, {
          prefer: side === 'ours' ? 'theirs' : 'ours',
        });
        expect(errors(other)).toEqual([]);
        expect(attribute(other.model, 'order_item', 'zone')).toBeUndefined();
      }
    }
  });

  test('a column made further up that goes is asked for where it is used', () => {
    const column = (of: string, id: string): Command => ({
      type: 'attribute.create',
      entity: of,
      id,
      name: id,
      domain: 'number',
    });
    const child = (id: string, own: string): Command[] => [
      { type: 'entity.create', id, name: id },
      column(id, own),
      {
        type: 'key.create',
        entity: id,
        id: 'pk',
        kind: 'primary',
        attributes: [own],
      },
    ];
    const link = (
      id: string,
      kind: 'identifying' | 'non-identifying',
      parent: string,
      to: string,
    ): Command => ({
      type: 'relationship.create',
      id,
      kind,
      parent,
      child: to,
    });
    const made = (first: string): Command[] => [
      {
        type: 'key.create',
        entity: 'leaf',
        id: 'uq',
        kind: 'alternate',
        attributes: [first, 'l_no'],
      },
      {
        type: 'attribute.update',
        entity: 'leaf',
        id: first,
        set: { definition: '적은 것' },
      },
    ];
    const remove = (id: string): Command => ({
      type: 'relationship.delete',
      id,
    });
    const chain = by(
      ...child('detail', 'd_no'),
      link('item_detail', 'identifying', 'order_item', 'detail'),
      ...child('leaf', 'l_no'),
    );
    const leaf = link('detail_leaf', 'non-identifying', 'detail', 'leaf');
    const wide = by(
      column('product', 'zone'),
      widen('product', ['prod_no', 'zone']),
      ...child('leaf', 'l_no'),
    );
    const hung = after(
      wide,
      link('p_leaf', 'non-identifying', 'product', 'leaf'),
      ...made('zone'),
    );
    const linked = after(chain, leaf);
    for (const [from, gone, used, column, first] of [
      [
        linked,
        after(linked, remove('item_detail'), remove('detail_leaf')),
        after(linked, ...made('line_no')),
        'line_no',
        undefined,
      ],
      [
        chain,
        after(chain, remove('item_detail')),
        after(chain, leaf, ...made('line_no')),
        'line_no',
        'relationship:item_detail',
      ],
      [
        wide,
        after(wide, widen('product', ['prod_no'])),
        hung,
        'zone',
        'entity:leaf/attribute:zone',
      ],
      [
        wide,
        after(wide, {
          type: 'attribute.delete',
          entity: 'product',
          id: 'zone',
        }),
        hung,
        'zone',
        'entity:product/attribute:zone',
      ],
    ] as const) {
      for (const [ours, theirs, side] of [
        [gone, used, 'theirs'],
        [used, gone, 'ours'],
      ] as const) {
        const open = mergeModels(from, ours, theirs);
        if (first) expect(brief(open.conflicts)).toEqual([first]);
        else expect(open.conflicts.length).toBeGreaterThan(0);
        const back = mergeModels(from, ours, theirs, { prefer: side });
        expect(errors(back)).toEqual([]);
        expect(
          entity(back.model, 'leaf')?.keys?.find(({ id }) => id === 'uq')
            ?.attributes,
        ).toEqual([column, 'l_no']);
        expect(attribute(back.model, 'leaf', column)?.definition).toBe(
          '적은 것',
        );
        const other = mergeModels(from, ours, theirs, {
          prefer: side === 'ours' ? 'theirs' : 'ours',
        });
        // A column that was there before stays named in the new key: told.
        expect(errors(other)).toEqual(
          first !== undefined && first.startsWith('relationship:')
            ? []
            : expect.any(Array),
        );
      }
    }
  });

  test('a relationship made non-identifying, the parent key widened: no column of it in the child key', () => {
    const wide = by(
      {
        type: 'attribute.create',
        entity: 'order',
        id: 'zone',
        name: 'zone',
        domain: 'number',
      },
      widen('order', ['ord_no', 'zone']),
    );
    const kind = by({
      type: 'relationship.update',
      id: 'order_contains_item',
      set: { kind: 'non-identifying' },
    });
    for (const [ours, theirs] of [
      [wide, kind],
      [kind, wide],
    ] as const) {
      const merged = mergeModels(base, ours, theirs);
      expect(merged.conflicts).toEqual([]);
      expect(errors(merged)).toEqual([]);
      const item = entity(merged.model, 'order_item');
      expect(item?.keys?.find(({ id }) => id === 'pk')?.attributes).toEqual([
        'line_no',
      ]);
      expect(attribute(merged.model, 'order_item', 'zone')).toBeDefined();
    }
  });

  test('a question another answer brought up is told on once it is answered', () => {
    const ours = by({ type: 'entity.delete', id: 'category' });
    const theirs = by({
      type: 'relationship.update',
      id: 'category_classifies_product',
      set: { name: 'other' },
    });
    const link = 'relationship:category_classifies_product';
    const asked = mergeModels(base, ours, theirs, {
      take: new Map([[link, 'theirs']]),
    });
    expect(
      new Map(asked.conflicts.map(({ key, taken }) => [key, taken])),
    ).toEqual(
      new Map([
        [link, 'theirs'],
        ['entity:category', undefined],
      ]),
    );
    const take = new Map([
      [link, 'theirs'],
      ['entity:category', 'theirs'],
    ] as const);
    const both = mergeModels(base, ours, theirs, { take });
    expect(
      new Map(both.conflicts.map(({ key, taken }) => [key, taken])),
    ).toEqual(take);
  });

  test('a layout whose one box goes here and moves there has none', () => {
    const start = by(
      { type: 'entity.create', id: 'lone', name: 'lone' },
      {
        type: 'subjectArea.create',
        id: 'far',
        name: 'far',
        entities: ['lone'],
      },
      {
        type: 'layout.placeNodes',
        subjectArea: 'far',
        nodes: { lone: { x: 0, y: 0 } },
      },
    );
    const gone = after(start, { type: 'entity.delete', id: 'lone' });
    const moved = after(start, {
      type: 'layout.placeNodes',
      subjectArea: 'far',
      nodes: { lone: { x: 40, y: 40 } },
    });
    for (const [ours, theirs] of [
      [gone, moved],
      [moved, gone],
    ] as const) {
      expect(errors(mergeModels(start, ours, theirs))).toEqual([]);
    }
  });

  test('two relationships of a key made non-identifying, one by each: no key and no question', () => {
    const [ours, theirs] = ['product_tag_product', 'product_tag_tag'].map(
      (id) =>
        by({
          type: 'relationship.update',
          id,
          set: { kind: 'non-identifying' },
        }),
    );
    const merged = mergeModels(base, ours!, theirs!);
    expect(merged.conflicts).toEqual([]);
    expect(errors(merged)).toEqual([]);
    expect(
      entity(merged.model, 'product_tag')?.keys?.some(
        ({ kind }) => kind === 'primary',
      ) ?? false,
    ).toBe(false);

    // Another key of the same two columns is a question still.
    const start = by({
      type: 'key.create',
      entity: 'product_tag',
      id: 'uq',
      kind: 'alternate',
      attributes: ['prod_no', 'tag_no'],
    });
    const each = (id: string, column: string) =>
      after(
        start,
        {
          type: 'relationship.update',
          id,
          set: { kind: 'non-identifying' },
        },
        {
          type: 'key.update',
          entity: 'product_tag',
          id: 'uq',
          set: { attributes: [column] },
        },
      );
    expect(
      brief(
        mergeModels(
          start,
          each('product_tag_product', 'tag_no'),
          each('product_tag_tag', 'prod_no'),
        ).conflicts,
      ),
    ).toEqual(['entity:product_tag/key:uq/attributes']);
  });

  test('a column put in the key by hand is asked for when the other removes the entity', () => {
    const start = by({
      type: 'relationship.update',
      id: 'product_ordered_as_item',
      set: { kind: 'non-identifying' },
    });
    const wide = after(
      start,
      {
        type: 'attribute.create',
        entity: 'product',
        id: 'zone',
        name: 'zone',
        domain: 'number',
      },
      widen('product', ['prod_no', 'zone']),
    );
    const pk = entity(wide, 'order_item')!.keys!.find(({ id }) => id === 'pk')!;
    const own = after(wide, widen('order_item', [...pk.attributes, 'zone']));
    const gone = after(start, { type: 'entity.delete', id: 'order_item' });
    for (const [ours, theirs] of [
      [own, gone],
      [gone, own],
    ] as const) {
      expect(brief(mergeModels(start, ours, theirs).conflicts)).toContain(
        'entity:order_item',
      );
    }
    expect(mergeModels(start, wide, gone).conflicts).toEqual([]);

    // Put there before the two parted, and gone with its relationship.
    const held = after(
      start,
      widen('order_item', [...pk.attributes, 'prod_no']),
    );
    const unlinked = after(held, {
      type: 'relationship.delete',
      id: 'product_ordered_as_item',
    });
    const removed = after(held, { type: 'entity.delete', id: 'order_item' });
    for (const [ours, theirs] of [
      [unlinked, removed],
      [removed, unlinked],
    ] as const) {
      expect(mergeModels(held, ours, theirs).conflicts).toEqual([]);
    }
  });

  test('what only a parent changed is no question when the other removes it', () => {
    const renamed = by({
      type: 'attribute.update',
      entity: 'product',
      id: 'prod_no',
      set: { name: '상품 코드' },
    });
    const wide = by(
      {
        type: 'attribute.create',
        entity: 'product',
        id: 'zone',
        name: 'zone',
        domain: 'number',
      },
      widen('product', ['prod_no', 'zone']),
    );
    for (const [changed, gone] of [
      [
        renamed,
        by({ type: 'relationship.delete', id: 'product_ordered_as_item' }),
      ],
      [wide, by({ type: 'entity.delete', id: 'order_item' })],
      [
        by({ type: 'relationship.delete', id: 'order_contains_item' }),
        by({ type: 'entity.delete', id: 'order_item' }),
      ],
    ] as const) {
      for (const [ours, theirs] of [
        [changed, gone],
        [gone, changed],
      ] as const) {
        const merged = mergeModels(base, ours, theirs);
        expect(merged.conflicts).toEqual([]);
        expect(errors(merged)).toEqual([]);
        expect(attribute(merged.model, 'order_item', 'prod_no')).toBe(
          undefined,
        );
      }
    }
    // Done something to by hand: asked still.
    const own = by({
      type: 'attribute.update',
      entity: 'order_item',
      id: 'prod_no',
      set: { definition: '적은 것' },
    });
    expect(
      brief(
        mergeModels(
          base,
          own,
          by({ type: 'relationship.delete', id: 'product_ordered_as_item' }),
        ).conflicts,
      ),
    ).toEqual(['entity:order_item/attribute:prod_no']);
  });

  test('a file that stays keeps what it says, and an edit beside a listed copy is asked for', () => {
    const one = (id: string, abbreviation?: string) => ({
      id,
      name: id,
      ...(abbreviation && { abbreviation }),
    });
    const of = (list: string[], files: Record<string, unknown>) =>
      ({
        ...base,
        manifest: {
          ...base.manifest!,
          data: { ...base.manifest!.data, dictionaries: list },
        },
        entities: [],
        relationships: [],
        subtypes: [],
        subjectAreas: [],
        layouts: [],
        dictionaries: Object.entries(files).map(([file, data]) => ({
          file,
          data,
        })),
      }) as unknown as ReadonlyModel;
    const ext = { owner: 'team' };
    const start = of(['dictionary', 'old'], {
      'dictionary/a.yaml': { words: [one('a')] },
      'old/o.yaml': { words: [one('b'), one('c')], ext },
    });
    const moved = of(['dictionary'], {
      'dictionary/a.yaml': { words: [one('a'), one('b')] },
      'old/o.yaml': { words: [one('c')], ext },
    });
    const { model } = mergeModels(start, moved, start);
    expect(model.dictionaries).toEqual(moved.dictionaries);

    const copied = of(['dictionary'], {
      'dictionary/a.yaml': { words: [one('a'), one('b')] },
      'old/o.yaml': { words: [one('b'), one('c')], ext },
    });
    const edited = of(['dictionary', 'old'], {
      'dictionary/a.yaml': { words: [one('a')] },
      'old/o.yaml': { words: [one('b', 'NEW'), one('c')], ext },
    });
    expect(brief(mergeModels(start, copied, edited).conflicts)).toEqual([
      'model/dictionaries:old',
    ]);
    expect(mergeModels(start, copied, start).conflicts).toEqual([]);
  });

  test('a dictionary folder one renamed: what the other did there goes along', () => {
    const { data } = base.dictionaries[0]!;
    const { words = [], ...rest } = data;
    const placed = (
      files: Record<string, unknown>,
      listed?: string[],
    ): ReadonlyModel => ({
      ...base,
      manifest: {
        ...base.manifest!,
        data: {
          ...base.manifest!.data,
          ...(listed && { dictionaries: listed }),
        },
      },
      dictionaries: Object.entries(files).map(
        ([file, one]) => ({ file, data: one }) as never,
      ),
    });
    const fresh = { id: 'fresh', name: '새것', abbreviation: 'FRS' };
    const files = (folder: string, name = 'words') => ({
      [`${folder}/${name}.yaml`]: { words },
      [`${folder}/rest.yaml`]: rest,
    });
    const from = placed(files('dictionary'));
    const std = placed(files('std'), ['std']);
    const where = (model: ReadonlyModel) =>
      model.dictionaries.flatMap(({ file, data }) =>
        (data.words ?? []).map(({ id }) => `${file} ${id}`),
      );
    const ids = words.map(({ id }) => id);
    for (const [other, expected] of [
      // A new word in a file there was, and in a new one.
      [
        placed({
          ...files('dictionary'),
          'dictionary/words.yaml': { words: [...words, fresh] },
        }),
        [...ids, 'fresh'].map((id) => `std/words.yaml ${id}`),
      ],
      [
        placed({
          ...files('dictionary'),
          'dictionary/new.yaml': { words: [fresh] },
        }),
        [...ids.map((id) => `std/words.yaml ${id}`), 'std/new.yaml fresh'],
      ],
      // The file renamed.
      [
        placed(files('dictionary', 'renamed')),
        ids.map((id) => `std/words.yaml ${id}`),
      ],
    ] as const) {
      for (const [ours, theirs] of [
        [std, other],
        [other, std],
      ] as const) {
        const merged = mergeModels(from, ours, theirs);
        expect(merged.conflicts).toEqual([]);
        expect(errors(merged)).toEqual([]);
        expect(where(merged.model).sort()).toEqual([...expected].sort());
        expect(merged.model.manifest?.data.dictionaries).toEqual(['std']);
      }
    }
  });

  test('a new word in a folder the other no longer lists is asked for, used or not', () => {
    const extra = (ids: string[]) => ({
      file: 'two/a.yaml',
      data: { words: ids.map((id) => ({ id, name: id, abbreviation: 'X' })) },
    });
    const of = (list: string[], ids: string[]): ReadonlyModel => ({
      ...base,
      manifest: {
        ...base.manifest!,
        data: { ...base.manifest!.data, dictionaries: list },
      },
      dictionaries: [...base.dictionaries, extra(ids) as never],
    });
    const from = of(['dictionary', 'two'], ['a']);
    const dropped = of(['dictionary'], ['a']);
    const more = of(['dictionary', 'two'], ['a', 'b']);
    expect(mergeModels(from, dropped, from).conflicts).toEqual([]);
    for (const [ours, theirs] of [
      [dropped, more],
      [more, dropped],
    ] as const) {
      expect(brief(mergeModels(from, ours, theirs).conflicts)).toEqual([
        'model/dictionaries:two',
      ]);
    }
  });

  test('a whole from one side and a part of it from the other is no answer', () => {
    const ours = by(rename('customer', 'A'), retype('customer', 'email', 100));
    const theirs = by(
      rename('customer', 'B'),
      retype('customer', 'email', 200),
    );
    const part = 'entity:customer/attribute:email';
    const both = (side: MergeSide) =>
      mergeModels(base, ours, theirs, {
        take: new Map([
          ['entity:customer', 'theirs'],
          [part, side],
        ]),
      }).unknown;
    expect(both('theirs')).toEqual([]);
    expect(both('ours')).toEqual([part]);
  });

  test('a subtype comes back whole, and goes with what its new member made', () => {
    const { data } = base.subtypes[0]!;
    const gone = by({ type: 'subtype.delete', id: data.id });
    const indexed = by({
      type: 'key.create',
      entity: 'corporate_customer',
      id: 'ie_new',
      kind: 'inversion',
      attributes: ['cust_no'],
    });
    const open = mergeModels(base, gone, indexed);
    expect(brief(open.conflicts)).toEqual([`subtype:${data.id}`]);
    const back = mergeModels(base, gone, indexed, { prefer: 'theirs' });
    expect(errors(back)).toEqual([]);
    expect(diffModels(indexed, back.model).items).toEqual([]);

    const more = by({
      type: 'subtype.addMember',
      subtype: data.id,
      entity: 'tag',
      discriminatorValue: 'T',
    });
    expect(attribute(more, 'tag', 'cust_no')).toBeDefined();
    const removed = mergeModels(base, more, gone, { prefer: 'theirs' });
    expect(brief(removed.conflicts)).toEqual([
      [`subtype:${data.id}`, 'theirs'],
    ]);
    expect(errors(removed)).toEqual([]);
    expect(attribute(removed.model, 'tag', 'cust_no')).toBeUndefined();
  });

  test('a part of an entity that is asked for is not asked, and may be given', () => {
    const { data } = base.subtypes[0]!;
    const ours = by({ type: 'entity.delete', id: 'customer' });
    const theirs = by({
      type: 'subtype.updateMember',
      subtype: data.id,
      id: data.members[0]!.id,
      set: { discriminatorValue: 'Z' },
    });
    const keys = new Map<string, 'theirs'>();
    for (let n = 0; n < 4; n += 1) {
      const { conflicts, unknown } = mergeModels(base, ours, theirs, {
        take: keys,
      });
      expect(unknown).toEqual([]);
      const open = conflicts.filter(({ taken }) => !taken);
      if (open.some(({ key }) => key === 'entity:customer')) {
        expect(open.some(({ key }) => key.startsWith('entity:customer/'))).toBe(
          false,
        );
      }
      for (const { key } of open) keys.set(key, 'theirs');
    }
    keys.set('entity:customer/attribute:cust_type_cd', 'theirs');
    const done = mergeModels(base, ours, theirs, { take: keys });
    expect(done.unknown).toEqual([]);
    expect(errors(done)).toEqual([]);
    expect(diffModels(theirs, done.model).items).toEqual([]);
    expect(
      mergeModels(base, ours, theirs, {
        take: new Map([...keys, ['entity:customer/attribute:none', 'ours']]),
      }).unknown,
    ).toEqual(['entity:customer/attribute:none']);
  });

  test('each takes another away and none is left: asked', () => {
    const two = after(base, {
      type: 'key.create',
      entity: 'product',
      id: 'ie',
      kind: 'inversion',
      attributes: ['prod_nm', 'price'],
    });
    const only = (id: string) =>
      after(two, {
        type: 'key.update',
        entity: 'product',
        id: 'ie',
        set: { attributes: [id] },
      });
    const open = mergeModels(two, only('prod_nm'), only('price'));
    expect(brief(open.conflicts)).toEqual(['entity:product/key:ie/attributes']);
    expect(errors(open)).toEqual([]);
  });

  test('a group one removes and the other uses is asked', () => {
    const grouped: ReadonlyModel = {
      ...base,
      manifest: {
        ...base.manifest!,
        data: {
          ...base.manifest!.data,
          areaGroups: [{ id: 'g', name: '묶음' }],
        },
      },
    };
    const theirs = after(grouped, {
      type: 'subjectArea.update',
      id: 'sales',
      set: { group: 'g' },
    });
    const open = mergeModels(grouped, base, theirs);
    expect(open.conflicts).toMatchObject([
      { key: 'model/areaGroups:g', used: true },
    ]);
    expect(
      errors(mergeModels(grouped, base, theirs, { prefer: 'theirs' })),
    ).toEqual([]);
  });

  test('a box moved here and coloured there', () => {
    const change = (
      area: string,
      change: (node: object) => object,
    ): ReadonlyModel => ({
      ...base,
      layouts: base.layouts.map((item) =>
        item.data.subjectArea === area
          ? {
              ...item,
              data: {
                ...item.data,
                nodes: {
                  ...item.data.nodes,
                  order: change(item.data.nodes.order!) as {
                    x: number;
                    y: number;
                  },
                },
              },
            }
          : item,
      ),
    });
    const { model } = mergeModels(
      base,
      change('sales', (node) => ({ ...node, x: 1, y: 2 })),
      change('sales', (node) => ({ ...node, x: 3, color: '#ff0000' })),
    );
    const sales = model.layouts.find(
      ({ data }) => data.subjectArea === 'sales',
    )!;
    expect(sales.data.nodes.order).toMatchObject({
      x: 1,
      y: 2,
      color: '#ff0000',
    });
  });

  test('what a dictionary file itself holds, and one that is removed', () => {
    const [file] = base.dictionaries;
    const theirs: ReadonlyModel = {
      ...base,
      dictionaries: [{ ...file!, data: { ...file!.data, ext: { a: 1 } } }],
    };
    expect(
      mergeModels(base, base, theirs).model.dictionaries[0]!.data.ext,
    ).toEqual({ a: 1 });
    expect(
      mergeModels(base, base, { ...base, dictionaries: [] }).model.dictionaries,
    ).toEqual([]);
  });

  test('take names a field inside another, a conflict or not', () => {
    const ours = by({
      type: 'entity.update',
      id: 'customer',
      set: { physical: { name: 'CLIENT' } },
    });
    const merged = mergeModels(
      base,
      ours,
      base,
      take({ 'entity:customer/physical.name': 'theirs' }),
    );
    expect(merged.unknown).toEqual([]);
    expect(entity(merged.model, 'customer')?.physical?.name).toBe('CUSTOMER');
  });

  test('random edits of two sides: no error, both orders ask the same', () => {
    let seed = 7;
    const next = (n: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    };
    const edits = (model: ReadonlyModel, tag: string): ReadonlyModel => {
      const editor = createEditor(model, {});
      for (let n = 0; n < 6; n += 1) {
        const { data } =
          editor.model.entities[next(editor.model.entities.length)]!;
        const other =
          editor.model.entities[next(editor.model.entities.length)]!.data;
        const one = data.attributes[next(data.attributes.length)];
        const commands: Command[] = [
          rename(data.id, `${tag}${n}`),
          { type: 'attribute.create', entity: data.id, name: `${tag}_${n}` },
          retype(data.id, one?.id ?? 'none', 10 + next(5)),
          {
            type: 'attribute.delete',
            entity: data.id,
            id: one?.id ?? 'none',
          },
          widen(data.id, [
            ...(data.keys?.find(({ id }) => id === 'pk')?.attributes ?? []),
            one?.id ?? 'none',
          ]),
          {
            type: 'relationship.create',
            id: `${tag}_link_${n}`,
            kind: 'non-identifying',
            parent: data.id,
            child: other.id,
          },
          { type: 'entity.create', name: `${tag}표${n}` },
        ];
        editor.execute(commands[next(commands.length)]!);
      }
      return editor.model;
    };
    let asked = 0;
    for (let round = 0; round < 150; round += 1) {
      const ours = edits(base, 'a');
      const theirs = edits(base, 'b');
      const one = mergeModels(base, ours, theirs);
      const two = mergeModels(base, theirs, ours);
      asked += one.conflicts.length;
      const keys = one.conflicts.map(({ key }) => key).sort();
      // No change of a side is lost without a word: what the result has not is asked.
      const now = JSON.stringify(one.model);
      for (const [side, version] of [
        ['ours', ours],
        ['theirs', theirs],
      ] as const) {
        for (const item of diffModels(base, version).items) {
          for (const part of [item, ...item.attributes]) {
            if (part.change === 'removed') continue;
            if (
              part !== item &&
              attribute(version, item.id, part.id)?.migratedFrom
            )
              continue;
            const named = `${item.kind}:${item.id}${part === item ? '' : `/attribute:${part.id}`}`;
            const told = keys.some(
              (key) => named.startsWith(key) || key.startsWith(named),
            );
            for (const { after: value } of part.change === 'added'
              ? [{ after: part.name }]
              : part.fields) {
              if (part === item && item.kind !== 'entity') continue;
              const there =
                value === undefined || now.includes(JSON.stringify(value));
              expect({
                round,
                side,
                named,
                value,
                ok: there || told,
              }).toMatchObject({ ok: true });
            }
          }
        }
      }
      expect(two.conflicts.map(({ key }) => key).sort()).toEqual(keys);
      // Wrong as a whole only while it is open whether something is removed.
      if (one.conflicts.every(({ field }) => field !== undefined)) {
        expect(errors(one)).toEqual([]);
        expect(errors(two)).toEqual([]);
      }
      // Of each question the version that still has the thing: always a right model.
      const kept = mergeModels(base, ours, theirs, {
        take: new Map(
          one.conflicts.map(({ key, ours: a, field }) => [
            key,
            field === undefined && a === undefined ? 'theirs' : 'ours',
          ]),
        ),
      });
      expect(errors(kept)).toEqual([]);
    }
    expect(asked).toBeGreaterThan(10);
  }, 30_000);
});
