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
import { buildView } from './view';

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

/** The example with `personal_customer` alone in `other`, the rest in `main`. */
async function personalApart() {
  const files = example();
  for (const path of Object.keys(files)) {
    if (!path.startsWith('entities/')) continue;
    files[path] = withSchema(
      files[path],
      path === 'entities/personal_customer.yaml' ? 'other' : 'main',
    );
  }
  return read(files);
}

describe('AC-04 필터를 거친 view()', () => {
  const base = { names: 'logical', level: 'attribute' } as const;

  test('AC-04: one schema leaves only its entities as boxes and only lines with both ends drawn', async () => {
    const model = await schemas();
    const view = buildView(model, {
      ...base,
      tab: 'sales',
      filter: 'sales_db',
    });
    expect(view.nodes.map((node) => [node.id, node.kind])).toEqual([
      ['customer', 'entity'],
      ['order', 'entity'],
    ]);
    expect(view.edges.map((edge) => edge.id)).toEqual([
      'customer_places_order',
    ]);
    const drawn = new Set(view.nodes.map((node) => node.id));
    for (const edge of view.edges) {
      expect(drawn.has(edge.parent) && drawn.has(edge.child)).toBe(true);
    }
  });

  test('AC-04: the filter reaches the ghosts too; no line hangs on a hidden end', async () => {
    const model = await schemas();
    const view = buildView(model, { ...base, tab: 'sales', filter: 'main' });
    const ids = view.nodes.map((node) => node.id);
    expect(ids).not.toContain('order');
    expect(ids).not.toContain('customer');
    expect(
      view.nodes.filter((node) => node.kind === 'ghost').map((node) => node.id),
    ).toEqual(['category']);
    // The two customer kinds hang on customer only, which the filter hides.
    for (const edge of view.edges) {
      expect(['order', 'customer']).not.toContain(edge.parent);
      expect(['order', 'customer']).not.toContain(edge.child);
    }
  });

  test('AC-04: "전체 스키마" draws what no filter draws', async () => {
    const model = await schemas();
    for (const tab of ['sales', 'party', 'catalog', '*']) {
      expect(buildView(model, { ...base, tab, filter: undefined })).toEqual(
        buildView(await read(example()), { ...base, tab, filter: undefined }),
      );
    }
  });

  test('AC-04: "(스키마 없음)" on the whole model leaves tag alone, with no line', async () => {
    const model = await schemas();
    const view = buildView(model, { ...base, tab: '*', filter: null });
    expect(view.nodes.map((node) => node.id)).toEqual(['tag']);
    expect(view.edges).toEqual([]);
  });

  test('AC-04: a subtype symbol stays while its supertype and a member do, with the members left', async () => {
    const model = await personalApart();
    const view = buildView(model, { ...base, tab: 'party', filter: 'main' });
    expect(view.nodes.filter((node) => node.kind === 'subtype')).toHaveLength(
      1,
    );
    expect(
      view.edges
        .filter((edge) => edge.kind === 'subtype')
        .map((edge) => edge.id),
    ).toEqual(['customer_type:corporate_customer', 'customer_type:super']);
    const other = buildView(model, { ...base, tab: 'party', filter: 'other' });
    expect(other.nodes.map((node) => node.id)).toEqual(['personal_customer']);
    expect(other.edges).toEqual([]);
  });
});
