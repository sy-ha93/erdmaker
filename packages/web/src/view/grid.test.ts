import {
  createMemoryFileSystem,
  loadModel,
  type ReadonlyModel,
} from '@erdmaker/core';
import { describe, expect, test } from 'vitest';
import { example } from '../testing/example';
import { gridPositions } from './grid';
import { buildView } from './view';

const read = async (files: Record<string, string>): Promise<ReadonlyModel> =>
  (await loadModel(createMemoryFileSystem(files), '')).model;

const item = (id: string, height = 32) => ({ id, height });

describe('격자 (부록 E.2)', () => {
  test('ceil(sqrt(n)) columns 340 apart from (40, 40), in ID code-unit order', () => {
    const places = gridPositions(
      ['e', 'b', 'a', 'd', 'c'].map((id) => item(id)),
    );
    expect(Object.fromEntries(places)).toEqual({
      a: { x: 40, y: 40 },
      b: { x: 380, y: 40 },
      c: { x: 720, y: 40 },
      d: { x: 40, y: 152 },
      e: { x: 380, y: 152 },
    });
  });

  test('a row is as high as its tallest box plus 80', () => {
    const places = gridPositions([
      item('a', 81),
      item('b', 177),
      item('c', 32),
      item('d', 32),
      item('e', 32),
    ]);
    expect(places.get('c')).toEqual({ x: 720, y: 40 });
    expect(places.get('d')).toEqual({ x: 40, y: 40 + 177 + 80 });
  });

  test('code-unit order: upper case before lower case, "a-b" before "a_b"', () => {
    const places = gridPositions([
      item('a_b'),
      item('B'),
      item('a-b'),
      item('a'),
    ]);
    expect([...places.keys()]).toEqual(['B', 'a', 'a-b', 'a_b']);
  });

  test('one entity, none', () => {
    expect(Object.fromEntries(gridPositions([item('x')]))).toEqual({
      x: { x: 40, y: 40 },
    });
    expect(gridPositions([]).size).toBe(0);
  });

  test('a layout placing some: the grid starts 80 under the lowest placed box, at x 40', async () => {
    // sales without order_item and product in its layout: the placed boxes'
    // bottom is address 320 + 129 = 449.
    const files = example();
    const layout = JSON.parse(files['layouts/sales.json']) as {
      nodes: Record<string, unknown>;
    };
    delete layout.nodes.order_item;
    delete layout.nodes.product;
    files['layouts/sales.json'] = JSON.stringify(layout);
    const view = buildView(await read(files), {
      tab: 'sales',
      names: 'logical',
      level: 'attribute',
      filter: undefined,
    });
    const at = (id: string) => {
      const found = view.nodes.find((node) => node.id === id)!;
      return { x: found.x, y: found.y };
    };
    expect(at('order_item')).toEqual({ x: 40, y: 449 + 80 });
    expect(at('product')).toEqual({ x: 380, y: 449 + 80 });
    expect(at('order')).toEqual({ x: 380, y: 40 });
  });

  test('the level changes the row heights: party at level entity has y2 = 40 + 32 + 80', async () => {
    const view = buildView(await read(example()), {
      tab: 'party',
      names: 'logical',
      level: 'entity',
      filter: undefined,
    });
    expect(view.nodes.find((node) => node.id === 'customer')).toMatchObject({
      x: 40,
      y: 152,
    });
  });
});
