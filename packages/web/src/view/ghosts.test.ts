import {
  createMemoryFileSystem,
  loadModel,
  type ReadonlyModel,
} from '@erdmaker/core';
import { describe, expect, test } from 'vitest';
import type { Names } from '../state/memory';
import { example } from '../testing/example';
import { withSchema } from '../testing/model-text';
import type { SchemaFilter } from './filter';
import { ghostPositions } from './ghosts';
import { buildView } from './view';

const read = async (files: Record<string, string>): Promise<ReadonlyModel> =>
  (await loadModel(createMemoryFileSystem(files), '')).model;

async function ghosts(
  tab: string,
  names: Names = 'logical',
  filter: SchemaFilter = undefined,
  files = example(),
) {
  const view = buildView(await read(files), {
    tab,
    names,
    level: 'attribute',
    filter,
  });
  return view.nodes
    .filter((node) => node.kind === 'ghost')
    .map(({ id, x, y, width, height }) => ({ id, x, y, width, height }));
}

const at = (id: string, y: number, x = 1024) => ({
  id,
  x,
  y,
  width: 196,
  height: 26,
});

describe('`AC-20` 바깥 상자', () => {
  test('AC-20 sales, logical: category, corporate_customer, personal_customer, tag at x 1024, y 40, 120, 200, 280', async () => {
    expect(await ghosts('sales')).toEqual([
      at('category', 40),
      at('corporate_customer', 120),
      at('personal_customer', 200),
      at('tag', 280),
    ]);
  });

  test('AC-20 sales, physical: product_tag instead of tag (only drawn relationships count, P-17)', async () => {
    expect(await ghosts('sales', 'physical')).toEqual([
      at('category', 40, 1080),
      at('corporate_customer', 120, 1080),
      at('personal_customer', 200, 1080),
      at('product_tag', 280, 1080),
    ]);
  });

  test('AC-20 the whole model has no ghost', async () => {
    expect(await ghosts('*')).toEqual([]);
    expect(await ghosts('*', 'physical')).toEqual([]);
  });

  test('AC-20 the filter hides a ghost like a box and the rest close up', async () => {
    const files = example();
    files['entities/category.yaml'] = withSchema(
      files['entities/category.yaml'],
      'other',
    );
    expect(await ghosts('sales', 'logical', null, files)).toEqual([
      at('corporate_customer', 40),
      at('personal_customer', 120),
      at('tag', 200),
    ]);
  });

  test('AC-20 a ghost is a head only, titled by the names setting', async () => {
    const view = buildView(await read(example()), {
      tab: 'sales',
      names: 'physical',
      level: 'attribute',
      filter: undefined,
    });
    expect(view.nodes.find((node) => node.id === 'category')).toMatchObject({
      kind: 'ghost',
      title: 'CATEGORY',
      rows: [],
    });
  });

  test('AC-20 party: order is a ghost right of corporate_customer (572 + 144)', async () => {
    expect(await ghosts('party')).toEqual([at('order', 40, 716)]);
  });

  test('AC-20 the column starts at the boxes’ top and steps 80 (a gap of 48)', () => {
    const places = ghostPositions(
      ['b', 'a', 'c'],
      [
        { x: 100, y: 300, width: 196, height: 100 },
        { x: 400, y: 120, width: 300, height: 50 },
      ],
    );
    expect(Object.fromEntries(places)).toEqual({
      a: { x: 844, y: 120 },
      b: { x: 844, y: 200 },
      c: { x: 844, y: 280 },
    });
  });

  test('AC-20 no box in the area: no ghost', () => {
    expect(ghostPositions(['a'], []).size).toBe(0);
  });
});
