import {
  createMemoryFileSystem,
  loadModel,
  type ReadonlyModel,
} from '@erdmaker/core';
import { describe, expect, test } from 'vitest';
import { ALL_TAB } from '../state/tabs';
import { example, replaceIn } from '../testing/example';
import { gridPositions } from './grid';
import { buildView, gridPlaces } from './view';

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
    expect(at('order_item')).toEqual({ x: 40, y: 433 + 80 });
    expect(at('product')).toEqual({ x: 380, y: 433 + 80 });
    expect(at('order')).toEqual({ x: 380, y: 40 });
  });

  test('the level changes the row heights: party at level entity has y2 = 40 + 26 + 80', async () => {
    const view = buildView(await read(example()), {
      tab: 'party',
      names: 'logical',
      level: 'entity',
      filter: undefined,
    });
    expect(view.nodes.find((node) => node.id === 'customer')).toMatchObject({
      x: 40,
      y: 146,
    });
  });

  describe('P-48 배치용 높이', () => {
    /** The example with three logical-only and three physical-only attributes added to `address`. */
    const oneSided = (): Record<string, string> => {
      const files = example();
      const extra = (['logical', 'physical'] as const)
        .flatMap((scope) =>
          [1, 2, 3].map((n) =>
            [
              `  - id: ${scope}_only_${n}`,
              `    name: ${scope === 'logical' ? '논리전용' : '물리전용'}${n}`,
              '    type:',
              '      base: string',
              '      length: 10',
              `    scope: ${scope}`,
              '    physical:',
              `      name: ${scope.toUpperCase()}_ONLY_${n}`,
            ].join('\n'),
          ),
        )
        .join('\n');
      const path = 'entities/address.yaml';
      // The attributes end where the keys begin.
      expect(files[path]).toMatch(/^keys:$/m);
      files[path] = files[path].replace(/^keys:$/m, `${extra}\nkeys:`);
      return files;
    };
    const place = async (
      files: Record<string, string>,
      tab: string,
      names: 'logical' | 'physical',
    ) => {
      const view = buildView(await read(files), {
        tab,
        names,
        level: 'attribute',
        filter: undefined,
      });
      return (id: string) => view.nodes.find((node) => node.id === id)!;
    };

    test('a grid row is as high as its tallest box with the rows of both scopes, under either names', async () => {
      // party: address has 4 rows of both scopes and 3 + 3 one-sided ones,
      // so it draws 7 rows (167) and is laid out with 10 (26 + 180 + 15).
      const files = oneSided();
      for (const names of ['logical', 'physical'] as const) {
        const at = await place(files, 'party', names);
        expect(at('address').height, names).toBe(167);
        expect(at('customer'), names).toMatchObject({
          x: 40,
          y: 40 + 221 + 80,
        });
        expect(at('personal_customer'), names).toMatchObject({
          x: 380,
          y: 40 + 221 + 80,
        });
      }
    });

    test('the bottom of the placed boxes is measured with the layout height too', async () => {
      // sales without order_item and product in its layout: the lowest placed
      // box is address at 320, laid out 221 high though drawn 167.
      const files = oneSided();
      const layout = JSON.parse(files['layouts/sales.json']) as {
        nodes: Record<string, unknown>;
      };
      delete layout.nodes.order_item;
      delete layout.nodes.product;
      files['layouts/sales.json'] = JSON.stringify(layout);
      for (const names of ['logical', 'physical'] as const) {
        const at = await place(files, 'sales', names);
        expect(at('address'), names).toMatchObject({ y: 320, height: 167 });
        expect(at('order_item'), names).toMatchObject({
          x: 40,
          y: 320 + 221 + 80,
        });
      }
    });
  });
});

describe('gridPlaces: 그 탭의 격자 자리 (F10 FR-09·11, 결정 6, 4.01)', () => {
  /** The example with `customer` in schema `crm`, so a filter can hide the rest. */
  const withSchema = () =>
    replaceIn(
      example(),
      'entities/customer.yaml',
      'physical:\n  name: CUSTOMER\n',
      'physical:\n  name: CUSTOMER\n  schema: crm\n',
    );

  const drawnPlaces = (
    model: ReadonlyModel,
    tab: string,
    names: 'logical' | 'physical',
    filter: string | null | undefined,
  ) =>
    Object.fromEntries(
      buildView(model, { tab, names, level: 'attribute', filter })
        .nodes.filter((node) => node.kind === 'entity')
        .map((node) => [node.id, { x: node.x, y: node.y }]),
    );

  test('a tab with no layout: every entity of the tab, where buildView draws it', async () => {
    const model = await read(example());
    const places = gridPlaces(model, 'party', 'attribute');
    expect([...places.keys()]).toEqual([
      'address',
      'corporate_customer',
      'customer',
      'personal_customer',
    ]);
    expect(Object.fromEntries(places)).toEqual(
      drawnPlaces(model, 'party', 'logical', undefined),
    );
  });

  test('the filter and the names setting move no grid place (only what is drawn changes)', async () => {
    const model = await read(withSchema());
    for (const tab of ['party', ALL_TAB]) {
      const places = Object.fromEntries(gridPlaces(model, tab, 'attribute'));
      for (const names of ['logical', 'physical'] as const) {
        for (const filter of [undefined, 'crm', null]) {
          const drawn = drawnPlaces(model, tab, names, filter);
          expect(
            Object.keys(drawn).length,
            `${tab} ${names} ${filter}`,
          ).toBeGreaterThan(0);
          for (const [id, place] of Object.entries(drawn)) {
            expect(place, `${tab} ${names} ${filter} ${id}`).toEqual(
              places[id],
            );
          }
        }
      }
    }
    // product_tag is physical only: hidden under logical names, still on the grid.
    expect(
      drawnPlaces(model, ALL_TAB, 'logical', undefined),
    ).not.toHaveProperty('product_tag');
    expect(gridPlaces(model, ALL_TAB, 'attribute').has('product_tag')).toBe(
      true,
    );
  });

  test('a tab whose layout places all its entities has no grid place; one placing some has the rest', async () => {
    const model = await read(example());
    expect(gridPlaces(model, 'sales', 'attribute').size).toBe(0);
    const files = example();
    const layout = JSON.parse(files['layouts/sales.json']) as {
      nodes: Record<string, unknown>;
    };
    delete layout.nodes.order_item;
    delete layout.nodes.product;
    files['layouts/sales.json'] = JSON.stringify(layout);
    expect(
      Object.fromEntries(gridPlaces(await read(files), 'sales', 'attribute')),
    ).toEqual({
      order_item: { x: 40, y: 433 + 80 },
      product: { x: 380, y: 433 + 80 },
    });
  });

  test('the level sets the row heights; an unknown tab has none', async () => {
    const model = await read(example());
    expect(gridPlaces(model, 'party', 'entity').get('customer')).toEqual({
      x: 40,
      y: 146,
    });
    expect(gridPlaces(model, 'nowhere', 'attribute').size).toBe(0);
  });
});
