import { describe, expect, test } from 'vitest';
import { loadModel } from '../model/load.js';
import type { LayoutData, ReadonlyModel } from '../model/types.js';
import {
  adapterFiles,
  cachedExampleFiles,
  succeeded,
} from '../testing/editing.js';
import type { Files } from '../testing/example.js';
import { from } from '../testing/link-models.js';
import {
  entityOf,
  relationshipOf,
  scenario,
} from '../testing/link-scenario.js';
import { recordingFileSystem } from '../testing/recording-fs.js';
import { writeChanges } from './write-changes.js';

/** The example (or `files`) in a recording adapter, and its model. */
async function saved(files: Files = cachedExampleFiles()) {
  const fs = recordingFileSystem(files);
  const model = (await loadModel(fs, '')).model;
  return { fs, model, files: await adapterFiles(fs) };
}

const remove = (id: string) => ({ type: 'relationship.delete', id });

/**
 * Runs `command` on the example, saves it and expects `save`; then undo and
 * a save give the example's bytes back.
 */
async function deleted(
  command: unknown,
  save: { written: string[]; removed: string[] },
): Promise<ReadonlyModel> {
  const { fs, model, files } = await saved();
  const { editor, result } = scenario(model, command);
  expect(succeeded(result).issues).toEqual([]);
  const end = editor.model;
  expect(await writeChanges(fs, model, end)).toEqual(save);
  succeeded(editor.undo());
  await writeChanges(fs, end, editor.model);
  expect(await adapterFiles(fs)).toEqual(files);
  return end;
}

/** The layout of `area` in `model`. */
const layoutOf = (model: ReadonlyModel, area: string) =>
  model.layouts.find((item) => item.data.subjectArea === area)!
    .data as LayoutData;

/** The example's files with an edge `id` put in the layout of `area`. */
function withEdge(area: string, id: string): Files {
  const files = cachedExampleFiles();
  const file = `layouts/${area}.json`;
  const layout = JSON.parse(files[file]!) as LayoutData & {
    edges?: Record<string, unknown>;
  };
  layout.edges = { ...layout.edges, [id]: { parentSide: 'left' } };
  files[file] = JSON.stringify(layout, null, 2);
  return files;
}

describe('관계 삭제', () => {
  test('order_ships_to: the rolenamed order.ship_addr_no goes; its file is removed and order written', async () => {
    const end = await deleted(remove('order_ships_to'), {
      written: ['entities/order.yaml'],
      removed: ['relationships/order_ships_to.yaml'],
    });
    const order = entityOf(end, 'order');
    expect(order.attributes.map((a) => a.id)).toEqual([
      'ord_no',
      'cust_no',
      'bill_addr_no',
      'ord_dtm',
      'total_amt',
      'created_at',
    ]);
    expect(relationshipOf(end, 'order_ships_to')).toBeUndefined();
  });

  test('customer_places_order: order.cust_no goes, out of the user’s key ie_ord_dtm too', async () => {
    const end = await deleted(remove('customer_places_order'), {
      written: ['entities/order.yaml'],
      removed: ['relationships/customer_places_order.yaml'],
    });
    const order = entityOf(end, 'order');
    expect(order.attributes.some((a) => a.id === 'cust_no')).toBe(false);
    expect(order.keys!.find((k) => k.id === 'ie_ord_dtm')!.attributes).toEqual([
      'ord_dtm',
    ]);
  });

  test('order_bills_to: its edge goes, the emptied edges with it, the nodes stay', async () => {
    const { model } = await saved();
    const end = await deleted(remove('order_bills_to'), {
      written: ['entities/order.yaml', 'layouts/sales.json'],
      removed: ['relationships/order_bills_to.yaml'],
    });
    const sales = layoutOf(end, 'sales');
    expect('edges' in sales).toBe(false);
    expect(sales.nodes).toEqual(layoutOf(model, 'sales').nodes);
  });

  test('another edge stays; an edge of the id in two layouts goes from both', async () => {
    const { model: kept } = await saved(withEdge('sales', 'order_ships_to'));
    const one = scenario(kept, remove('order_bills_to'));
    expect(succeeded(one.result).issues).toEqual([]);
    expect(Object.keys(layoutOf(one.editor.model, 'sales').edges!)).toEqual([
      'order_ships_to',
    ]);

    const files = withEdge('catalog', 'order_bills_to');
    const { model: twice } = await saved(files);
    const two = scenario(twice, remove('order_bills_to'));
    expect(succeeded(two.result).issues).toEqual([]);
    expect('edges' in layoutOf(two.editor.model, 'sales')).toBe(false);
    expect('edges' in layoutOf(two.editor.model, 'catalog')).toBe(false);
  });

  test('order_contains_item: the primary key of order_item is [line_no]', async () => {
    const end = await deleted(remove('order_contains_item'), {
      written: ['entities/order_item.yaml'],
      removed: ['relationships/order_contains_item.yaml'],
    });
    expect(entityOf(end, 'order_item').keys).toEqual([
      { id: 'pk', kind: 'primary', attributes: ['line_no'] },
    ]);
  });

  test('product_has_tag (many-to-many): no entity file changes', async () => {
    await deleted(remove('product_has_tag'), {
      written: [],
      removed: ['relationships/product_has_tag.yaml'],
    });
  });

  test('replaced: deleting order_bills_to and making it again with the same id, values and rolename keeps nothing', async () => {
    const { model } = await saved();
    const old = relationshipOf(model, 'order_bills_to')!;
    const { editor, result } = scenario(model, {
      type: 'batch',
      commands: [
        remove('order_bills_to'),
        {
          type: 'relationship.create',
          kind: old.kind,
          parent: old.parent,
          child: old.child,
          id: old.id,
          verbPhrase: old.verbPhrase,
          cardinality: old.cardinality,
          referentialIntegrity: old.referentialIntegrity,
          rolenames: {
            addr_no: {
              name: '청구주소번호',
              physical: { name: 'BILL_ADDR_NO' },
            },
          },
        },
      ],
    });
    expect(succeeded(result).issues).toEqual([]);
    const order = entityOf(editor.model, 'order');
    expect(order.attributes.map((a) => a.id)).toEqual([
      'ord_no',
      'cust_no',
      'ship_addr_no',
      'ord_dtm',
      'total_amt',
      'created_at',
      'bill_addr_no',
    ]);
    expect(order.attributes[6]).toEqual({
      id: 'bill_addr_no',
      name: '청구주소번호',
      domain: 'number',
      physical: { name: 'BILL_ADDR_NO' },
      migratedFrom: [from('order_bills_to', 'addr_no')],
      rolenamed: true,
    });
    expect(relationshipOf(editor.model, 'order_bills_to')).toEqual(old);
    expect('edges' in layoutOf(editor.model, 'sales')).toBe(false);
  });
});
