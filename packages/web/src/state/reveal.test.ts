import {
  createMemoryFileSystem,
  loadModel,
  type ReadonlyModel,
} from '@erdmaker/core';
import { beforeAll, describe, expect, test } from 'vitest';
import { example, lines } from '../testing/example';
import { withSchema } from '../testing/model-text';
import { keptSelection, reveal, type RevealView } from './reveal';

let shop: ReadonlyModel;
let withLogical: ReadonlyModel;
let twoSchemas: ReadonlyModel;

/** The example with a logical-only entity `memo` in catalog. */
function logicalCopy(): Record<string, string> {
  const files = example();
  files['entities/memo.yaml'] = lines(
    'id: memo',
    'name: 메모',
    'scope: logical',
    'attributes:',
    '  - id: memo_no',
    '    name: 메모번호',
    '    type:',
    '      base: integer',
  );
  files['subject-areas/catalog.yaml'] = files[
    'subject-areas/catalog.yaml'
  ].replace('  - tag\n', '  - tag\n  - memo\n');
  return files;
}

/** The example with `order` in schema `sales_db` and the rest in `main`. */
function schemaCopy(): Record<string, string> {
  const files = example();
  for (const [path, text] of Object.entries(files)) {
    if (!path.startsWith('entities/')) continue;
    const schema = path === 'entities/order.yaml' ? 'sales_db' : 'main';
    files[path] = withSchema(text, schema);
  }
  return files;
}

beforeAll(async () => {
  const read = async (files: Record<string, string>) =>
    (await loadModel(createMemoryFileSystem(files), '')).model;
  shop = await read(example());
  withLogical = await read(logicalCopy());
  twoSchemas = await read(schemaCopy());
});

/** A view as a new session opens the example: catalog, logical names. */
function view(change: Partial<RevealView> = {}): RevealView {
  return {
    tabs: ['catalog'],
    activeTab: 'catalog',
    display: { catalog: { names: 'logical', level: 'attribute' } },
    names: 'logical',
    level: 'attribute',
    schemaFilter: undefined,
    selection: null,
    relationship: null,
    zoom: 1,
    focus: null,
    ...change,
  };
}

const display = (names: 'logical' | 'physical') =>
  ({ names, level: 'attribute' }) as const;

describe('AC-28·AC-15 드러내기', () => {
  test('AC-28: product_tag (physical only) turns catalog to physical names and is selected', () => {
    const next = reveal(shop, view(), 'product_tag');
    expect(next).toMatchObject({
      activeTab: 'catalog',
      names: 'physical',
      display: { catalog: { names: 'physical', level: 'attribute' } },
      selection: { entity: 'product_tag' },
    });
  });

  test('AC-28: a logical-only entity in a physical tab turns it to logical names', () => {
    const next = reveal(
      withLogical,
      view({ names: 'physical', display: { catalog: display('physical') } }),
      'memo',
    );
    expect(next).toMatchObject({
      activeTab: 'catalog',
      names: 'logical',
      selection: { entity: 'memo' },
    });
    // The layout's own value is no choice of this browser.
    expect(next!.display).toEqual({ catalog: { level: 'attribute' } });
  });

  test('AC-28: an entity of both sides (order) keeps the names setting', () => {
    for (const names of ['logical', 'physical'] as const) {
      const next = reveal(
        shop,
        view({
          tabs: ['sales'],
          activeTab: 'sales',
          names,
          display: { sales: display(names) },
        }),
        'order',
      );
      expect(next?.names).toBe(names);
      expect(next?.activeTab).toBe('sales');
    }
  });

  test('AC-15: the given tab comes first when it has the entity', () => {
    const next = reveal(
      shop,
      view({ tabs: ['catalog', 'sales'], activeTab: 'catalog' }),
      'product',
      { tab: 'sales' },
    );
    expect(next?.activeTab).toBe('sales');
  });

  test('AC-15: without a given tab, the open tab that has the entity', () => {
    const next = reveal(
      shop,
      view({ tabs: ['catalog', 'sales'], activeTab: 'sales' }),
      'product',
    );
    expect(next?.activeTab).toBe('sales');
    expect(next?.tabs).toEqual(['catalog', 'sales']);
  });

  test('AC-15: else the first area holding it in entities, ghosts aside (order → sales, not party)', () => {
    const next = reveal(shop, view(), 'order');
    expect(next?.activeTab).toBe('sales');
    expect(next?.tabs).toEqual(['catalog', 'sales']);
  });

  test('AC-15: a tab that has the entity as a ghost keeps it (party/table/order)', () => {
    const next = reveal(shop, view(), 'order', { tab: 'party' });
    expect(next?.activeTab).toBe('party');
    expect(next?.tabs).toEqual(['catalog', 'party']);
  });

  test('AC-15: a given tab that has not the entity is passed over (party/table/product)', () => {
    const next = reveal(shop, view(), 'product', { tab: 'party' });
    expect(next?.activeTab).toBe('catalog');
    expect(next?.tabs).toEqual(['catalog']);
  });

  test('AC-28: sales open in logical names has product_tag as a ghost once turned physical', () => {
    const next = reveal(
      shop,
      view({
        tabs: ['sales'],
        activeTab: 'sales',
        display: { sales: display('logical') },
      }),
      'product_tag',
    );
    expect(next).toMatchObject({ activeTab: 'sales', names: 'physical' });
  });

  test('AC-15: an entity in no area goes to the whole model', async () => {
    const files = example();
    files['entities/lonely.yaml'] = lines(
      'id: lonely',
      'name: 외톨이',
      'attributes: []',
    );
    const model = (await loadModel(createMemoryFileSystem(files), '')).model;
    expect(reveal(model, view(), 'lonely')?.activeTab).toBe('*');
  });

  test('AC-15: a filter hiding the entity is let go; one that does not is kept', () => {
    const hidden = reveal(
      twoSchemas,
      view({ tabs: ['sales'], activeTab: 'sales', schemaFilter: 'main' }),
      'order',
    );
    expect(hidden?.schemaFilter).toBeUndefined();
    const kept = reveal(
      twoSchemas,
      view({ tabs: ['sales'], activeTab: 'sales', schemaFilter: 'main' }),
      'customer',
    );
    expect(kept?.schemaFilter).toBe('main');
  });

  test('AC-15: centering asks for max(zoom, 0.5), or 1 from the address; each request is new', () => {
    expect(reveal(shop, view({ zoom: 0.2 }), 'tag')?.focus).toMatchObject({
      entity: 'tag',
      zoom: 0.5,
    });
    expect(reveal(shop, view({ zoom: 1.6 }), 'tag')?.focus?.zoom).toBe(1.6);
    expect(
      reveal(shop, view({ zoom: 0.2 }), 'tag', { fromAddress: true })?.focus
        ?.zoom,
    ).toBe(1);
    const first = reveal(shop, view(), 'tag')!;
    expect(reveal(shop, first, 'tag')?.focus?.seq).toBe(
      (first.focus?.seq ?? 0) + 1,
    );
  });

  test('AC-15: an attribute is selected with its entity; an unknown entity reveals nothing', () => {
    expect(
      reveal(shop, view(), 'order', { attribute: 'ord_no' })?.selection,
    ).toEqual({ entity: 'order', attribute: 'ord_no' });
    expect(reveal(shop, view(), 'nope')).toBeUndefined();
  });

  test('AC-15: the selection is let go once the open tab no longer draws it (FR-12)', () => {
    const selected = { entity: 'product_tag' };
    const base = {
      activeTab: 'catalog',
      schemaFilter: undefined,
      selection: selected,
    };
    expect(keptSelection(shop, { ...base, names: 'physical' })).toBe(selected);
    expect(keptSelection(shop, { ...base, names: 'logical' })).toBeNull();
    expect(
      keptSelection(shop, {
        ...base,
        activeTab: 'party',
        names: 'physical',
      }),
    ).toBeNull();
    expect(
      keptSelection(twoSchemas, {
        activeTab: 'sales',
        names: 'logical',
        schemaFilter: 'main',
        selection: { entity: 'order' },
      }),
    ).toBeNull();
  });
});
