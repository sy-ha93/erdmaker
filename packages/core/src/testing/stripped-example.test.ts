import { describe, expect, test } from 'vitest';
import { validateModel } from '../validate/index.js';
import { exampleModel } from './editing.js';
import { stripped, strippedExample } from './stripped-example.js';

describe('벗긴 예제', () => {
  test('validates to exactly the one R09 of spec section 6', async () => {
    expect(validateModel(await strippedExample())).toEqual([
      {
        rule: 'R09',
        severity: 'error',
        file: 'layouts/sales.json',
        path: '/edges/order_bills_to',
        message: 'edge for unknown relationship "order_bills_to"',
      },
    ]);
  });

  test('has no link and no migrated attribute, and leaves the example as it was', async () => {
    const example = await exampleModel();
    const before = JSON.stringify(example);
    const model = stripped(example);
    expect(JSON.stringify(example)).toBe(before);
    expect(model.relationships).toEqual([]);
    expect(model.subtypes).toEqual([]);
    for (const item of model.entities) {
      for (const attribute of item.data.attributes) {
        expect(attribute.migratedFrom).toBeUndefined();
      }
    }
    const tag = model.entities.find((item) => item.data.id === 'product_tag');
    expect(tag?.data.attributes).toEqual([]);
    expect(tag?.data).not.toHaveProperty('keys');
    const order = model.entities.find((item) => item.data.id === 'order');
    expect(order?.data.keys).toEqual([
      { id: 'pk', kind: 'primary', attributes: ['ord_no'] },
      {
        id: 'ie_ord_dtm',
        kind: 'inversion',
        attributes: ['ord_dtm'],
        physical: { name: 'IX_ORDERS_CUST_DTM' },
      },
    ]);
  });
});
