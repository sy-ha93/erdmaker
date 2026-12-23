import { createMemoryFileSystem, loadModel } from '@erdmaker/core';
import { describe, expect, test } from 'vitest';
import { example } from '../testing/example';
import { nearLine, neighbors } from './focus';
import { buildView } from './view';

const viewOf = async (tab: string) =>
  buildView((await loadModel(createMemoryFileSystem(example()), '')).model, {
    tab,
    names: 'logical',
    level: 'attribute',
    filter: undefined,
  });

const sorted = (set: ReadonlySet<string> | null) => [...set!].sort();

describe('what stays bright around a chosen entity', () => {
  test('nothing chosen, or a chosen entity not drawn: nothing is dimmed', async () => {
    const view = await viewOf('sales');
    expect(neighbors(view.nodes, view.edges, null)).toBeNull();
    expect(neighbors(view.nodes, view.edges, 'gone')).toBeNull();
  });

  test('itself and the entities a line ties to it; only its own lines', async () => {
    const view = await viewOf('sales');
    const near = neighbors(view.nodes, view.edges, 'order_item')!;
    expect(sorted(near)).toEqual(['order', 'order_item', 'product']);
    const bright = view.edges
      .filter((edge) => nearLine(edge, near, 'order_item'))
      .map((edge) => edge.id);
    expect(bright).toEqual(['order_contains_item', 'product_ordered_as_item']);
  });

  test('from a supertype, its symbol and all members', async () => {
    const view = await viewOf('party');
    const near = neighbors(view.nodes, view.edges, 'customer')!;
    expect(sorted(near)).toEqual(
      expect.arrayContaining([
        'corporate_customer',
        'personal_customer',
        'subtype:customer_type',
      ]),
    );
  });

  test('from a member, the symbol and the supertype but not the other members', async () => {
    const view = await viewOf('party');
    const near = neighbors(view.nodes, view.edges, 'personal_customer')!;
    expect(sorted(near)).toEqual([
      'customer',
      'personal_customer',
      'subtype:customer_type',
    ]);
    expect(
      view.edges
        .filter((edge) => nearLine(edge, near, 'personal_customer'))
        .map((edge) => edge.id),
    ).toEqual(['customer_type:personal_customer', 'customer_type:super']);
  });
});
