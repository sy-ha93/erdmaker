import {
  createEditor,
  createMemoryFileSystem,
  loadModel,
  type Command,
  type ReadonlyModel,
} from '@erdmaker/core';
import { describe, expect, test } from 'vitest';
import { exampleJson } from '../../build/example';
import { fileURLToPath } from 'node:url';
import {
  compareModels,
  evaluateChangeset,
  fieldText,
  summaryText,
} from './compare';
import { buildView } from './view';

const SHOP = fileURLToPath(
  new URL('../../../../format/v0/examples/shop', import.meta.url),
);
const shop = async () =>
  (await loadModel(createMemoryFileSystem(exampleJson(SHOP)), '')).model;

function after(model: ReadonlyModel, ...commands: Command[]): ReadonlyModel {
  const result = createEditor(model, {}).execute({ type: 'batch', commands });
  if (!result.ok) throw new Error(result.message);
  return result.model;
}

describe('비교 (F14)', () => {
  test('what was removed stays in the drawn model, at its old place', async () => {
    const model = await shop();
    const next = after(
      model,
      { type: 'entity.delete', id: 'product_tag' },
      { type: 'attribute.delete', entity: 'customer', id: 'email' },
      {
        type: 'attribute.update',
        entity: 'customer',
        id: 'cust_nm',
        set: { type: { base: 'string', length: 50 } },
      },
      { type: 'entity.create', id: 'coupon', name: '쿠폰' },
    );
    const shown = compareModels(model, next);
    expect(shown.entities.get('coupon')?.change).toBe('added');
    expect(shown.entities.get('product_tag')?.change).toBe('removed');
    expect([...shown.entities.get('customer')!.attributes]).toEqual([
      ['cust_nm', 'modified'],
      ['email', 'removed'],
    ]);
    expect(shown.relationships.size).toBeGreaterThan(0);
    const order = (of: ReadonlyModel) =>
      of.entities
        .find(({ data }) => data.id === 'customer')!
        .data.attributes.map(({ id }) => id);
    expect(order(shown.model)).toEqual(order(model));
    // Drawn where it was, with its lines, in its area's tab.
    const state = {
      tab: 'catalog',
      names: 'physical',
      level: 'attribute',
      filter: undefined,
    } as const;
    const place = (of: ReadonlyModel) => {
      const node = buildView(of, state).nodes.find(
        ({ id }) => id === 'product_tag',
      )!;
      return [node.x, node.y];
    };
    expect(place(shown.model)).toEqual(place(model));
    expect(buildView(shown.model, state).edges.length).toBe(
      buildView(model, state).edges.length,
    );
    expect(summaryText(shown.diff)).toMatch(
      /^엔터티 1개 추가, 엔터티 1개 변경, 엔터티 1개 삭제, 속성 1개 변경\(타입 1건\), 속성 1개 삭제/,
    );
    expect(
      shown.diff.items
        .find(({ id }) => id === 'customer')!
        .attributes[0]!.fields.map(fieldText),
    ).toContainEqual(expect.stringMatching(/^타입: .+ → string\(50\)$/));
    const field = { field: 'attributes', before: ['a', 'b'] };
    expect(fieldText({ ...field, after: ['b', 'a'] })).toBe(
      '속성의 순서가 바뀜',
    );
    expect(fieldText({ ...field, after: ['a', 'c'] })).toBe('속성: + c, − b');
    expect(summaryText(compareModels(model, model).diff)).toBe(
      '다른 것이 없습니다',
    );
  });

  test('a box stays at its old place though its layout went with it', async () => {
    const model = await shop();
    const area = model.layouts.find(
      ({ data }) => data.subjectArea === 'sales',
    )!;
    const next = {
      ...after(model, { type: 'entity.delete', id: 'order_item' }),
      layouts: model.layouts.filter((item) => item !== area),
    };
    const kept = compareModels(model, next).model.layouts.find(
      ({ data }) => data.subjectArea === 'sales',
    );
    expect(kept?.data.nodes).toEqual({
      order_item: area.data.nodes!.order_item,
    });
  });

  test('a changeset on the model, one that does not fit and one that is no changeset', async () => {
    const model = await shop();
    const text = (commands: Command[]) =>
      JSON.stringify({
        version: 1,
        model: 'shop',
        createdAt: '2026-12-24T00:00:00Z',
        commands,
      });
    const good = evaluateChangeset(
      model,
      'a',
      text([{ type: 'entity.create', id: 'coupon', name: '쿠폰' }]),
      [],
    );
    expect(good.ok).toBe(true);
    const bad = evaluateChangeset(
      model,
      'a',
      text([{ type: 'entity.delete', id: 'nope' }]),
      [],
    );
    expect(bad).toMatchObject({ ok: false, changeset: { model: 'shop' } });
    expect(evaluateChangeset(model, 'a', '{', [])).toMatchObject({ ok: false });
  });
});
