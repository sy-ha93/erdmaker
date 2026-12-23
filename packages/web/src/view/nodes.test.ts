import {
  createMemoryFileSystem,
  loadModel,
  type ReadonlyModel,
} from '@erdmaker/core';
import { describe, expect, test } from 'vitest';
import { example, lines } from '../testing/example';
import { tinyModel } from '../testing/model-text';
import type { Level, Names } from '../state/memory';
import { buildView, publicView, type CanvasView } from './view';

const read = async (files: Record<string, string>): Promise<ReadonlyModel> =>
  (await loadModel(createMemoryFileSystem(files), '')).model;

let shop: ReadonlyModel | undefined;
const exampleModel = async () => (shop ??= await read(example()));

async function viewOf(
  tab: string,
  names: Names = 'logical',
  level: Level = 'attribute',
): Promise<CanvasView> {
  return buildView(await exampleModel(), {
    tab,
    names,
    level,
    filter: undefined,
  });
}

const node = (view: CanvasView, id: string) => {
  const found = view.nodes.find((item) => item.id === id);
  if (found === undefined) throw new Error(`no node ${id}`);
  return found;
};
const edge = (view: CanvasView, id: string) => {
  const found = view.edges.find((item) => item.id === id);
  if (found === undefined) throw new Error(`no edge ${id}`);
  return found;
};
const place = (view: CanvasView, id: string) => {
  const { x, y, width, height } = node(view, id);
  return { x, y, width, height };
};
const ids = (view: CanvasView, kind: string) =>
  view.nodes.filter((item) => item.kind === kind).map((item) => item.id);

describe('`AC-01`·`AC-18`·`AC-19` 노드와 엣지', () => {
  test('AC-01 sales: the five boxes stand at the layout places, order 240 wide', async () => {
    const view = await viewOf('sales');
    expect(ids(view, 'entity')).toEqual([
      'address',
      'customer',
      'order',
      'order_item',
      'product',
    ]);
    expect(place(view, 'address')).toEqual({
      x: 40,
      y: 320,
      width: 160,
      height: 113,
    });
    expect(place(view, 'customer')).toEqual({
      x: 40,
      y: 40,
      width: 184,
      height: 113,
    });
    expect(place(view, 'order')).toEqual({
      x: 380,
      y: 40,
      width: 240,
      height: 149,
    });
    expect(place(view, 'order_item')).toMatchObject({ x: 720, y: 40 });
    expect(place(view, 'product')).toMatchObject({ x: 720, y: 320 });
  });

  test('AC-01 sales: the layout color is the head background of product only', async () => {
    const view = await viewOf('sales');
    expect(node(view, 'product').color).toBe('#eef3ff');
    expect(node(view, 'order').color).toBeUndefined();
  });

  test('AC-01 sales: order_bills_to runs (200, 380) → (520, 380) → (520, 189) through its waypoint', async () => {
    const view = await viewOf('sales');
    expect(edge(view, 'order_bills_to').points).toEqual([
      { x: 200, y: 380 },
      { x: 520, y: 380 },
      { x: 520, y: 189 },
    ]);
  });

  test('AC-01 sales: order_ships_to attaches at (200, 395) and runs three segments to (380, 139)', async () => {
    const view = await viewOf('sales');
    expect(edge(view, 'order_ships_to').points).toEqual([
      { x: 200, y: 395 },
      { x: 290, y: 395 },
      { x: 290, y: 139 },
      { x: 380, y: 139 },
    ]);
  });

  test('AC-01 sales: customer_places_order attaches to order’s left side at (380, 90)', async () => {
    const view = await viewOf('sales');
    const points = edge(view, 'customer_places_order').points;
    expect(points[points.length - 1]).toEqual({ x: 380, y: 90 });
  });

  test('AC-01 party: no layout, so the grid of appendix E.2 with y2 = 233', async () => {
    const view = await viewOf('party');
    expect(place(view, 'address')).toMatchObject({ x: 40, y: 40 });
    expect(place(view, 'corporate_customer')).toMatchObject({ x: 380, y: 40 });
    expect(place(view, 'customer')).toMatchObject({ x: 40, y: 233 });
    expect(place(view, 'personal_customer')).toMatchObject({ x: 380, y: 233 });
  });

  test('AC-01 party: the grid boxes are as wide as their texts and as high as their rows', async () => {
    const view = await viewOf('party');
    expect(place(view, 'address').height).toBe(113);
    expect(place(view, 'corporate_customer')).toMatchObject({
      width: 192,
      height: 77,
    });
  });

  test('AC-18 sales: non-identifying lines are dashed, identifying and subtype ones solid', async () => {
    const view = await viewOf('sales');
    expect(edge(view, 'order_ships_to')).toMatchObject({
      kind: 'non-identifying',
      dashed: true,
    });
    expect(edge(view, 'order_contains_item')).toMatchObject({
      kind: 'identifying',
      dashed: false,
    });
    expect(edge(view, 'product_has_tag')).toMatchObject({
      kind: 'many-to-many',
      dashed: false,
    });
    expect(edge(view, 'customer_type:super')).toMatchObject({
      kind: 'subtype',
      dashed: false,
    });
  });

  test('AC-18 sales: segment counts are points − 1 (bills_to 2, ships_to 3)', async () => {
    const view = await viewOf('sales');
    expect(edge(view, 'order_bills_to').points.length - 1).toBe(2);
    expect(edge(view, 'order_ships_to').points.length - 1).toBe(3);
    expect(edge(view, 'order_ships_to').dashOffsets).toHaveLength(3);
  });

  test('AC-18 sales: the lines are the relationships with a drawn box at one end at least, then the subtype’s, in ID order', async () => {
    const view = await viewOf('sales');
    expect(view.edges.map((item) => item.id)).toEqual([
      'category_classifies_product',
      'customer_has_address',
      'customer_places_order',
      'customer_type:corporate_customer',
      'customer_type:personal_customer',
      'customer_type:super',
      'order_bills_to',
      'order_contains_item',
      'order_ships_to',
      'product_has_tag',
      'product_ordered_as_item',
    ]);
  });

  test('AC-18 party: one subtype symbol and three lines (supertype, two members)', async () => {
    const view = await viewOf('party');
    expect(ids(view, 'subtype')).toEqual(['subtype:customer_type']);
    const lines = view.edges.filter((item) => item.kind === 'subtype');
    expect(lines.map((item) => [item.id, item.parent, item.child])).toEqual([
      [
        'customer_type:corporate_customer',
        'subtype:customer_type',
        'corporate_customer',
      ],
      [
        'customer_type:personal_customer',
        'subtype:customer_type',
        'personal_customer',
      ],
      ['customer_type:super', 'customer', 'subtype:customer_type'],
    ]);
  });

  test('AC-18 party: the symbol is the 28 × 36 box 54 under customer’s centre, titled by the discriminator', async () => {
    const view = await viewOf('party');
    // customer at (40, 233), 113 high: centre x 132, bottom 346, circle centre y 400.
    expect(node(view, 'subtype:customer_type')).toMatchObject({
      x: 118,
      y: 386,
      width: 28,
      height: 36,
      title: '고객유형코드',
      rows: [],
    });
    expect(
      node(await viewOf('party', 'physical'), 'subtype:customer_type').title,
    ).toBe('CUST_TYPE_CD');
  });

  test('AC-18 catalog: logical names draw product_has_tag but not product_tag', async () => {
    const view = await viewOf('catalog');
    expect(ids(view, 'entity')).toEqual(['category', 'product', 'tag']);
    const lines = view.edges.map((item) => item.id);
    expect(lines).toContain('product_has_tag');
    expect(lines).not.toContain('product_tag_product');
  });

  test('AC-18 catalog: physical names draw product_tag but not product_has_tag', async () => {
    const view = await viewOf('catalog', 'physical');
    expect(ids(view, 'entity')).toEqual([
      'category',
      'product',
      'product_tag',
      'tag',
    ]);
    const lines = view.edges.map((item) => item.id);
    expect(lines).not.toContain('product_has_tag');
    expect(lines).toEqual(
      expect.arrayContaining(['product_tag_product', 'product_tag_tag']),
    );
  });

  test('AC-18 catalog: the recursive category_has_subcategory loops right and under the box', async () => {
    const view = await viewOf('catalog');
    // category at (40, 40), 164 wide, 3 rows: 95 high.
    expect(edge(view, 'category_has_subcategory').points).toEqual([
      { x: 204, y: 72 },
      { x: 236, y: 72 },
      { x: 236, y: 167 },
      { x: 149, y: 167 },
      { x: 149, y: 135 },
    ]);
  });

  test('AC-19 key level: order shows ord_no, cust_no, ship_addr_no, bill_addr_no', async () => {
    const view = await viewOf('sales', 'logical', 'key');
    expect(node(view, 'order').rows.map((row) => row.id)).toEqual([
      'ord_no',
      'cust_no',
      'ship_addr_no',
      'bill_addr_no',
    ]);
    expect(node(view, 'order').height).toBe(26 + 4 * 18 + 15);
  });

  test('AC-19 entity level: order shows no row and is 26 high', async () => {
    const view = await viewOf('sales', 'logical', 'entity');
    expect(node(view, 'order')).toMatchObject({ rows: [], height: 26 });
  });

  test('AC-19 the names setting switches the head and the rows: 주문 ↔ ORDERS', async () => {
    const logical = node(await viewOf('sales'), 'order');
    const physical = node(await viewOf('sales', 'physical'), 'order');
    expect(logical.title).toBe('주문');
    expect(physical.title).toBe('ORDERS');
    expect(logical.rows[0]).toEqual({
      id: 'ord_no',
      key: 'PK',
      name: '주문번호',
      type: '번호',
    });
    expect(physical.rows[0]).toEqual({
      id: 'ord_no',
      key: 'PK',
      name: 'ORD_NO',
      type: 'bigint',
    });
  });

  test('AC-19 logical order has no created_at, physical order no total_amt', async () => {
    const logical = node(await viewOf('sales'), 'order').rows.map((r) => r.id);
    const physical = node(await viewOf('sales', 'physical'), 'order').rows.map(
      (r) => r.id,
    );
    expect(logical).toEqual([
      'ord_no',
      'cust_no',
      'ship_addr_no',
      'bill_addr_no',
      'ord_dtm',
      'total_amt',
    ]);
    expect(physical).toEqual([
      'ord_no',
      'cust_no',
      'ship_addr_no',
      'bill_addr_no',
      'ord_dtm',
      'created_at',
    ]);
  });

  test('AC-19 the key marks: PK, FK, PK FK and none', async () => {
    const view = await viewOf('sales');
    const keys = (id: string) =>
      Object.fromEntries(node(view, id).rows.map((row) => [row.id, row.key]));
    expect(keys('order_item')).toEqual({
      ord_no: 'PK FK',
      line_no: 'PK',
      prod_no: 'FK',
      qty: '',
      unit_price: '',
    });
  });

  test('AC-01 heights: address 113 and order 149 (logical, attribute)', async () => {
    const view = await viewOf('sales');
    expect(node(view, 'address').height).toBe(113);
    expect(node(view, 'order').height).toBe(149);
  });

  test('AC-01 the whole model: every entity, no ghost, the grid (no layout without subjectArea)', async () => {
    const view = await viewOf('*');
    expect(view.tab).toBe('*');
    expect(ids(view, 'ghost')).toEqual([]);
    expect(ids(view, 'entity')).toHaveLength(9); // product_tag is physical-only
    // The grid places all ten entities (P-21): 4 columns in ID order.
    expect(place(view, 'address')).toMatchObject({ x: 40, y: 40 });
    expect(place(view, 'category')).toMatchObject({ x: 380, y: 40 });
    expect(place(view, 'corporate_customer')).toMatchObject({ x: 720, y: 40 });
    expect(place(view, 'customer')).toMatchObject({ x: 1060, y: 40 });
    // The first row's tallest is 113: the next row at 40 + 113 + 80.
    expect(place(view, 'order')).toMatchObject({ x: 40, y: 233 });
  });

  test('AC-01 the names setting does not move grid boxes: product_tag keeps its grid cell (P-21)', async () => {
    const logical = await viewOf('*');
    const physical = await viewOf('*', 'physical');
    // Row 2: order, order_item, personal_customer, product; row 3 at
    // 233 + 167 + 80: order draws 6 rows (149) under either names but is
    // laid out with its 7 (the logical-only total_amt and the physical-only
    // created_at, P-48): product_tag, tag.
    expect(place(logical, 'personal_customer')).toMatchObject({
      x: 720,
      y: 233,
    });
    expect(place(physical, 'personal_customer')).toMatchObject({
      x: 720,
      y: 233,
    });
    expect(place(logical, 'tag')).toMatchObject({ x: 380, y: 480 });
    expect(place(physical, 'tag')).toMatchObject({ x: 380, y: 480 });
    expect(place(physical, 'product_tag')).toMatchObject({ x: 40, y: 480 });
  });

  test('AC-01 publicView keeps appendix F’s fields only', async () => {
    const view = publicView(await viewOf('sales'));
    expect(Object.keys(view.nodes[0]).sort()).toEqual([
      'height',
      'id',
      'kind',
      'rows',
      'title',
      'width',
      'x',
      'y',
    ]);
    expect(Object.keys(view.edges[0]).sort()).toEqual([
      'child',
      'dashed',
      'id',
      'kind',
      'parent',
      'points',
    ]);
  });

  test('AC-01 an unknown tab draws nothing', async () => {
    const view = await viewOf('nowhere');
    expect(view.nodes).toEqual([]);
    expect(view.edges).toEqual([]);
  });
});

const tinyRead = async (
  files: Record<string, string>,
): Promise<ReadonlyModel> =>
  (await loadModel(createMemoryFileSystem(files), '')).model;
const areaText = (id: string, ids: string[]) =>
  lines(`id: ${id}`, `name: ${id}`, 'entities:', ...ids.map((e) => `  - ${e}`));
const relText = (id: string, parent: string, child: string) =>
  lines(
    `id: ${id}`,
    'kind: non-identifying',
    `parent: ${parent}`,
    `child: ${child}`,
  );
const layoutText = (area: string, nodes: Record<string, [number, number]>) =>
  JSON.stringify({
    formatVersion: '0.1',
    subjectArea: area,
    nodes: Object.fromEntries(
      Object.entries(nodes).map(([k, [x, y]]) => [k, { x, y }]),
    ),
  });
const tabS = {
  tab: 's',
  names: 'logical',
  level: 'attribute',
  filter: undefined,
} as const;

describe('단계 6 리뷰의 사례 (노드)', () => {
  test('P-21: a placed box hidden by the names setting still counts for where the grid starts', async () => {
    const files = tinyModel('m', { entities: ['a', 'b', 'c'] });
    files['entities/b.yaml'] =
      lines('scope: physical', 'physical:', '  name: B') +
      files['entities/b.yaml'];
    files['subject-areas/s.yaml'] = areaText('s', ['a', 'b', 'c']);
    files['layouts/s.json'] = layoutText('s', { a: [40, 40], b: [40, 500] });
    const model = await tinyRead(files);
    expect(model.entities).toHaveLength(3);
    const view = buildView(model, tabS);
    expect(view.nodes.map((item) => item.id)).toEqual(['a', 'c']);
    // b is not drawn in the logical view but is laid out with its one row
    // (P-48): 500 + 59 + 80.
    const c = node(view, 'c');
    expect([c.x, c.y]).toEqual([40, 639]);
  });

  test('E.4 2번: a tie on one side goes by line ID, subtype lines among them', async () => {
    const files = tinyModel('m', { entities: ['sup', 'mem'] });
    files['subject-areas/s.yaml'] = areaText('s', ['sup', 'mem']);
    files['layouts/s.json'] = layoutText('s', {
      sup: [40, 40],
      mem: [40, 300],
    });
    files['relationships/zrel.yaml'] = relText('zrel', 'sup', 'mem');
    files['subtypes/ast.yaml'] = lines(
      'id: ast',
      'supertype: sup',
      'members:',
      '  - id: ast_mem',
      '    entity: mem',
    );
    const view = buildView(await tinyRead(files), tabS);
    const points = (id: string) => edge(view, id).points;
    expect(points('ast:super')[0]).toEqual({ x: 93, y: 99 });
    expect(points('zrel')).toEqual([
      { x: 147, y: 99 },
      { x: 147, y: 200 },
      { x: 147, y: 300 },
    ]);
    expect(points('ast:mem').at(-1)).toEqual({ x: 93, y: 300 });
  });

  test('P-32: PK is the first primary key, not the last', async () => {
    const files = tinyModel('m', { entities: ['a'] });
    files['entities/a.yaml'] = lines(
      'id: a',
      'name: a',
      'attributes:',
      '  - id: k1',
      '    name: k1',
      '  - id: k2',
      '    name: k2',
      'keys:',
      '  - id: pk',
      '    kind: primary',
      '    attributes: [k1]',
      '  - id: pk2',
      '    kind: primary',
      '    attributes: [k2]',
    );
    const view = buildView(await tinyRead(files), { ...tabS, tab: '*' });
    expect(view.nodes[0].rows.map((row) => [row.id, row.key])).toEqual([
      ['k1', 'PK'],
      ['k2', ''],
    ]);
  });
});

describe('a box drawn somewhere else while it is dragged', () => {
  const state = {
    tab: 'sales',
    names: 'logical',
    level: 'attribute',
    filter: undefined,
  } as const;

  test('its lines are routed to the new place, others stay, and it is what a drop there gives', async () => {
    const model = await exampleModel();
    const before = buildView(model, state);
    const moved = buildView(model, state, { id: 'customer', x: 40, y: -200 });
    expect(node(moved, 'customer')).toMatchObject({ x: 40, y: -200 });
    expect(edge(moved, 'customer_places_order').points).not.toEqual(
      edge(before, 'customer_places_order').points,
    );
    expect(edge(moved, 'order_contains_item').points).toEqual(
      edge(before, 'order_contains_item').points,
    );
  });

  test('a supertype takes its subtype symbol along', async () => {
    const model = await exampleModel();
    const party = { ...state, tab: 'party' };
    const before = node(buildView(model, party), 'subtype:customer_type');
    const after = node(
      buildView(model, party, { id: 'customer', x: 140, y: 233 }),
      'subtype:customer_type',
    );
    expect([after.x, after.y]).toEqual([before.x + 100, before.y]);
  });
});
