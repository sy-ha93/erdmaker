import {
  createMemoryFileSystem,
  loadModel,
  type ReadonlyModel,
} from '@erdmaker/core';
import { describe, expect, test } from 'vitest';
import { example, lines } from '../testing/example';
import { withSchema } from '../testing/model-text';
import { filterOptions, filteredEntities, tabMembers } from './filter';
import { entityList, search } from './search';
import { treeOf } from './tree';

const read = async (files: Record<string, string>): Promise<ReadonlyModel> =>
  (await loadModel(createMemoryFileSystem(files), '')).model;

/** The example with `order`, `customer` in `sales_db`, the rest in `main` but `tag` with none. */
async function schemas(withManifest = true) {
  const files = example();
  for (const path of Object.keys(files)) {
    if (!path.startsWith('entities/') || path === 'entities/tag.yaml') continue;
    const schema = ['entities/order.yaml', 'entities/customer.yaml'].includes(
      path,
    )
      ? 'sales_db'
      : 'main';
    files[path] = withSchema(files[path], schema);
  }
  if (withManifest) {
    files['model.yaml'] += lines(
      'schemas:',
      '  - name: main',
      '  - name: sales_db',
    );
  }
  return read(files);
}

const ids = (set: Set<string>) => [...set].sort();

describe('스키마 필터', () => {
  test('the items: all, the schemas as written, then "(스키마 없음)" when an entity has none', async () => {
    expect(filterOptions(await schemas())).toEqual([
      { value: undefined, label: '전체 스키마' },
      { value: 'main', label: 'main' },
      { value: 'sales_db', label: 'sales_db' },
      { value: null, label: '(스키마 없음)' },
    ]);
  });

  test('the example has no schema: no filter', async () => {
    expect(filterOptions(await read(example()))).toEqual([]);
  });

  test('entities naming a schema with no schemas listed still show the filter', async () => {
    const options = filterOptions(await schemas(false));
    expect(options.map((option) => option.label)).toEqual([
      '전체 스키마',
      '(스키마 없음)',
    ]);
  });

  test('the list, the search and the tree counts are the filtered entities', async () => {
    const model = await schemas();
    expect(filteredEntities(model, 'sales_db').map((e) => e.id)).toEqual([
      'customer',
      'order',
    ]);
    expect(
      entityList(model, 'logical', 'sales_db').map((hit) => hit.entity),
    ).toEqual(['customer', 'order']);
    expect(entityList(model, 'logical', null).map((hit) => hit.entity)).toEqual(
      ['tag'],
    );
    const hits = search(model, '번호', 'logical', 'sales_db')!.hits;
    expect(new Set(hits.map((hit) => hit.entity))).toEqual(
      new Set(['customer', 'order']),
    );
    expect(treeOf(model, 'sales_db').all).toBe(2);
    expect(treeOf(model, undefined).all).toBe(10);
  });

  test('a tab draws its area’s boxes and ghosts, filtered; the whole model has no ghosts', async () => {
    const model = await read(example());
    const sales = tabMembers(model, 'sales', 'logical', undefined);
    expect(ids(sales.boxes)).toEqual([
      'address',
      'customer',
      'order',
      'order_item',
      'product',
    ]);
    // Appendix E.3's example.
    expect(ids(sales.ghosts)).toEqual([
      'category',
      'corporate_customer',
      'personal_customer',
      'tag',
    ]);
    const whole = tabMembers(model, '*', 'logical', undefined);
    expect(whole.boxes.size).toBe(9);
    expect(whole.ghosts.size).toBe(0);
    const filtered = tabMembers(
      await schemas(),
      'sales',
      'logical',
      'sales_db',
    );
    expect(ids(filtered.boxes)).toEqual(['customer', 'order']);
    expect(ids(filtered.ghosts)).toEqual([]);
  });

  test('a ghost needs a relationship drawn under the names (P-17): physical sales has product_tag, not tag', async () => {
    const model = await read(example());
    const sales = tabMembers(model, 'sales', 'physical', undefined);
    expect(ids(sales.ghosts)).toEqual([
      'category',
      'corporate_customer',
      'personal_customer',
      'product_tag',
    ]);
    const catalog = tabMembers(model, 'catalog', 'logical', undefined);
    expect(catalog.boxes.has('product_tag')).toBe(false);
    expect(
      tabMembers(model, 'catalog', 'physical', undefined).boxes.has(
        'product_tag',
      ),
    ).toBe(true);
  });
});
