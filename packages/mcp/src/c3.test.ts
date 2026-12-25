import { afterEach, describe, expect, test } from 'vitest';
import { serve, type Connected } from '../testing/connect.js';
import { exampleCopy, readAll } from '../testing/files.js';
import { over } from '../testing/fixtures.js';

// Appendix C.3: the opened folder is one above the example (`shop`), with
// no changeset. Every expected value is the table's.

const ORDERS_TAKEN =
  'table name "ORDERS" is already used by "order" in the same schema';
const NO_DOMAIN = 'attribute "memo": unknown domain "nodomain"';
const R04 =
  '"order_order": order.ord_no must migrate to exactly one attribute of "order" (found 0)';

const ROWS: readonly [string, string, Record<string, unknown>, unknown][] = [
  [
    'create_entity {}',
    'create_entity',
    {},
    { code: 'invalid-input', message: "/ must have required property 'name'" },
  ],
  [
    'create_entity { name: 3, bogus: 1 }',
    'create_entity',
    { name: 3, bogus: 1 },
    {
      code: 'invalid-input',
      message: '/ must NOT have additional properties: "bogus"',
    },
  ],
  [
    'add_attribute { entity: nope }',
    'add_attribute',
    { entity: 'nope', name: 'x' },
    {
      code: 'not-found',
      message: 'commands[0]: entity "nope" does not exist',
      index: 0,
      command: { type: 'attribute.create', entity: 'nope', name: 'x' },
    },
  ],
  [
    'create_entity { id: order }',
    'create_entity',
    { name: '배송', id: 'order' },
    {
      code: 'id-taken',
      message: 'commands[0]: entity id "order" is already used',
      index: 0,
      command: { type: 'entity.create', name: '배송', id: 'order' },
    },
  ],
  [
    'create_entity { physical: ORDERS }',
    'create_entity',
    { name: '주문2', physical: { name: 'ORDERS' } },
    {
      code: 'validation',
      message: `The command would break the model: shop/entities/orders.yaml: ${ORDERS_TAKEN}`,
      issues: [
        {
          rule: 'R11',
          severity: 'error',
          file: 'shop/entities/orders.yaml',
          path: '/physical/name',
          message: ORDERS_TAKEN,
        },
      ],
      issueTotal: 1,
    },
  ],
  [
    'add_attribute { domain: nodomain }',
    'add_attribute',
    { entity: 'order', name: '메모', domain: 'nodomain' },
    {
      code: 'validation',
      message: `The command would break the model: shop/entities/order.yaml: ${NO_DOMAIN}`,
      issues: [
        {
          rule: 'R02',
          severity: 'error',
          file: 'shop/entities/order.yaml',
          path: '/attributes/7/domain',
          message: NO_DOMAIN,
        },
      ],
      issueTotal: 1,
    },
  ],
  [
    'create_relationship order → order',
    'create_relationship',
    { kind: 'non-identifying', parent: 'order', child: 'order' },
    {
      code: 'validation',
      message:
        'The command would break the model: relationship "order_order" needs a rolename for "order.ord_no": a self-reference needs one',
      issues: [
        {
          rule: 'R04',
          severity: 'error',
          file: 'shop/relationships/order_order.yaml',
          path: '',
          message: R04,
        },
      ],
      issueTotal: 1,
      rolenameNeeds: [
        { attribute: 'ord_no', needed: true, reason: 'self-reference' },
      ],
    },
  ],
  [
    'rename { kind: attribute } without entity',
    'rename',
    { kind: 'attribute', id: 'ord_no', name: '주문 번호' },
    { code: 'invalid-input', message: 'rename of attribute needs entity' },
  ],
  [
    'generate_ddl { dialect: oracle }',
    'generate_ddl',
    { dialect: 'oracle' },
    {
      code: 'invalid-input',
      message: '/dialect must be equal to one of the allowed values',
    },
  ],
  [
    'get_entity { entity: nope }',
    'get_entity',
    { entity: 'nope' },
    { code: 'not-found', message: 'entity "nope" does not exist' },
  ],
  [
    'apply_changeset { changeset: nope }',
    'apply_changeset',
    { changeset: 'nope' },
    {
      code: 'changeset-not-found',
      message: 'No changeset "nope" for model "shop". Pending: none',
      changesets: [],
    },
  ],
];

describe('AC-04 잘못된 입력', () => {
  let open: Connected[] = [];
  afterEach(async () => {
    for (const c of open) await c.close();
    open = [];
  });

  test.each(ROWS)('%s', async (_name, tool, args, error) => {
    const c = await serve(over(exampleCopy('shop/')));
    open.push(c);
    const result = await c.call(tool, args);
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toEqual({ error });
    const { code, message } = error as { code: string; message: string };
    expect(result.texts[0]!.split('\n')[0]).toBe(`${code}: ${message}`);
  });

  test('after the eleven calls no file was written or removed and every file is as it was', async () => {
    const files = exampleCopy('shop/');
    const fs = over(files);
    const c = await serve(fs);
    open.push(c);
    for (const [, tool, args] of ROWS) {
      expect((await c.call(tool, args)).isError).toBe(true);
    }
    expect(fs.counts.writeText).toBe(0);
    expect(fs.counts.remove).toBe(0);
    expect(await readAll(fs)).toEqual(files);
  });

  test('the text of the create_relationship error is the three lines of appendix C.3', async () => {
    const c = await serve(over(exampleCopy('shop/')));
    open.push(c);
    const result = await c.call('create_relationship', {
      kind: 'non-identifying',
      parent: 'order',
      child: 'order',
    });
    expect(result.texts).toEqual([
      [
        'validation: The command would break the model: relationship "order_order" needs a rolename for "order.ord_no": a self-reference needs one',
        `shop/relationships/order_order.yaml: ${R04} [R04]`,
        'rolename needed for "ord_no": self-reference',
      ].join('\n'),
    ]);
  });
});
