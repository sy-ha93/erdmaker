import { describe, expect, test } from 'vitest';
import { createMemoryFileSystem } from '../fs/memory.js';
import { loadModel } from '../model/load.js';
import { serializeModel } from '../model/serialize.js';
import type { Model } from '../model/types.js';
import {
  adapterFiles,
  cachedExampleFiles,
  loadFiles,
  succeeded,
} from '../testing/editing.js';
import { stripped } from '../testing/stripped-example.js';
import { validateModel } from '../validate/index.js';
import { createEditor } from './editor.js';
import { writeChanges } from './write-changes.js';

/**
 * AC-05: the stripped example, written to a memory adapter and read back,
 * becomes the example again by the 24 commands of appendix D, to the byte.
 */

const ROLENAMES: Record<string, unknown> = {
  category_has_subcategory: {
    ctgr_no: { name: '상위카테고리번호', physical: { name: 'PARENT_CTGR_NO' } },
  },
  order_ships_to: {
    addr_no: { name: '배송주소번호', physical: { name: 'SHIP_ADDR_NO' } },
  },
  order_bills_to: {
    addr_no: { name: '청구주소번호', physical: { name: 'BILL_ADDR_NO' } },
  },
};

/** Appendix D 1–11, in its order: the example file's values, and the rolenames it gives. */
const RELATIONSHIPS = [
  'category_classifies_product',
  'category_has_subcategory',
  'customer_has_address',
  'customer_places_order',
  'order_ships_to',
  'order_bills_to',
  'order_contains_item',
  'product_ordered_as_item',
  'product_tag_product',
  'product_tag_tag',
  'product_has_tag',
];

const move = (entity: string, id: string, before: string) => ({
  type: 'attribute.move',
  entity,
  id,
  before,
});

/** The 24 commands of appendix D, from the example's own relationship and subtype data. */
function appendixD(example: Model): unknown[] {
  const commands: unknown[] = [];
  for (const id of RELATIONSHIPS) {
    const item = example.relationships.find((one) => one.data.id === id)!;
    const rolenames = ROLENAMES[id];
    commands.push({
      type: 'relationship.create',
      ...item.data,
      ...(rolenames ? { rolenames } : {}),
    });
  }
  const subtype = example.subtypes.find(
    (one) => one.data.id === 'customer_type',
  )!;
  // Appendix D 12: the members in this order, each with its id and value.
  expect(subtype.data.members.map((member) => member.id)).toEqual([
    'customer_is_personal',
    'customer_is_corporate',
  ]);
  commands.push({ type: 'subtype.create', ...subtype.data });
  commands.push(
    move('address', 'cust_no', 'zip_cd'),
    move('order', 'cust_no', 'ord_dtm'),
    move('order', 'ship_addr_no', 'ord_dtm'),
    move('order', 'bill_addr_no', 'ord_dtm'),
    move('order_item', 'ord_no', 'line_no'),
    move('order_item', 'prod_no', 'qty'),
    move('product', 'ctgr_no', 'price'),
    move('personal_customer', 'cust_no', 'birth_dt'),
    move('corporate_customer', 'cust_no', 'biz_reg_no'),
    {
      type: 'key.update',
      entity: 'order_item',
      id: 'pk',
      set: { attributes: ['ord_no', 'line_no'] },
    },
    {
      type: 'key.update',
      entity: 'order',
      id: 'ie_ord_dtm',
      set: { attributes: ['cust_no', 'ord_dtm'] },
    },
    {
      type: 'key.move',
      entity: 'corporate_customer',
      id: 'pk',
      before: 'ak_biz_reg_no',
    },
  );
  return commands;
}

/**
 * A memory adapter holding the stripped example, written by `writeChanges`
 * over the example's files, and the model read back from it.
 */
async function strippedOnDisk() {
  const fs = createMemoryFileSystem(cachedExampleFiles());
  const example = (await loadModel(fs, '')).model;
  await writeChanges(fs, example, stripped(example));
  const files = await adapterFiles(fs);
  const loaded = await loadModel(fs, '');
  return { fs, example, files, start: loaded.model, issues: loaded.issues };
}

const R09 = {
  rule: 'R09',
  severity: 'error',
  file: 'layouts/sales.json',
  path: '/edges/order_bills_to',
  message: 'edge for unknown relationship "order_bills_to"',
};

describe('예제 다시 만들기', () => {
  test('the stripped example on disk has the one R09 and no relationship or subtype file', async () => {
    const { start, issues, files } = await strippedOnDisk();
    expect(issues).toEqual([]);
    expect(validateModel(start)).toEqual([R09]);
    expect(start.relationships).toEqual([]);
    expect(start.subtypes).toEqual([]);
    expect(files.size).toBe(17);
  });

  test('the 24 commands of appendix D, one by one, give the example back to the byte', async () => {
    const { fs, example, start } = await strippedOnDisk();
    const editor = createEditor(start);
    const commands = appendixD(example);
    expect(commands).toHaveLength(24);
    const counts: number[] = [];
    for (const command of commands) {
      counts.push(succeeded(editor.execute(command)).issues.length);
    }
    // One issue (the R09) before command 6, none from it on.
    expect(counts).toEqual([1, 1, 1, 1, 1, ...Array<number>(19).fill(0)]);
    await writeChanges(fs, start, editor.model);
    const expected = new Map(
      Object.entries(cachedExampleFiles()).sort(([a], [b]) =>
        a < b ? -1 : a > b ? 1 : 0,
      ),
    );
    expect(expected.size).toBe(29);
    expect(await adapterFiles(fs)).toEqual(expected);

    // Read back: no issue, and it serializes as the editor's model does.
    const back = await loadModel(fs, '');
    expect(back.issues).toEqual([]);
    expect(validateModel(back.model)).toEqual([]);
    expect(serializeModel(back.model)).toEqual(serializeModel(editor.model));
  });

  test('the 24 commands as one batch on a new editor give the same bytes', async () => {
    const { fs, example, start } = await strippedOnDisk();
    const editor = createEditor(start);
    const result = succeeded(
      editor.execute({ type: 'batch', commands: appendixD(example) }),
    );
    expect(result.issues).toEqual([]);
    await writeChanges(fs, start, editor.model);
    expect(await adapterFiles(fs)).toEqual(
      new Map(
        Object.entries(cachedExampleFiles()).sort(([a], [b]) =>
          a < b ? -1 : a > b ? 1 : 0,
        ),
      ),
    );
  });

  test('24 undos give the start model back, the same object, and saving it gives the stripped bytes', async () => {
    const { fs, example, start, files } = await strippedOnDisk();
    const editor = createEditor(start);
    for (const command of appendixD(example)) {
      succeeded(editor.execute(command));
    }
    const end = editor.model;
    for (let index = 0; index < 24; index += 1) {
      succeeded(editor.undo());
    }
    expect(editor.canUndo).toBe(false);
    expect(editor.model).toBe(start);
    await writeChanges(fs, start, end);
    await writeChanges(fs, end, editor.model);
    expect(await adapterFiles(fs)).toEqual(files);

    // The batch is one undo.
    const once = createEditor(start);
    succeeded(once.execute({ type: 'batch', commands: appendixD(example) }));
    succeeded(once.undo());
    expect(once.canUndo).toBe(false);
    expect(once.model).toBe(start);
  });

  test('the example read fresh is what the commands rebuild, item by item', async () => {
    const example = await loadFiles(cachedExampleFiles());
    const { start } = await strippedOnDisk();
    const editor = createEditor(start);
    succeeded(editor.execute({ type: 'batch', commands: appendixD(example) }));
    expect(serializeModel(editor.model)).toEqual(serializeModel(example));
  });
});
