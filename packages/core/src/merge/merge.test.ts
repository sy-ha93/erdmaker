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
    expect(brief(merged.conflicts)).toEqual([`word:${word!.id}/abbreviation`]);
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
  });
});
