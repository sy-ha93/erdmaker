import {
  createMemoryFileSystem,
  loadModel,
  type ReadonlyModel,
} from '@erdmaker/core';
import { describe, expect, test } from 'vitest';
import { example, lines, replaceIn } from '../testing/example';
import type { Attribute } from './names';
import { dbmsOf, logicalTypeText, typeText } from './types';

const read = async (files: Record<string, string>): Promise<ReadonlyModel> =>
  (await loadModel(createMemoryFileSystem(files), '')).model;

const attributeOf = (model: ReadonlyModel, entity: string, id: string) => {
  const found = model.entities
    .find((item) => item.data.id === entity)
    ?.data.attributes.find((item) => item.id === id);
  if (found === undefined) throw new Error(`no ${entity}.${id}`);
  return found;
};

/** The example without `targets`: no DBMS. */
const withoutTargets = () =>
  replaceIn(
    example(),
    'model.yaml',
    lines('targets:', '  - dbms: postgresql', '  - dbms: mysql'),
    '',
  );

describe('타입 글자 (부록 E.1)', () => {
  test('a domain in the dictionary: its name in the logical view', async () => {
    const model = await read(example());
    expect(
      typeText(model, attributeOf(model, 'order', 'ord_no'), 'logical'),
    ).toBe('번호');
  });

  test('a domain the dictionary lacks: its ID in the logical view, blank in the physical view', async () => {
    const model = await read(example());
    const attribute: Attribute = { id: 'x', name: 'x', domain: 'nowhere' };
    expect(typeText(model, attribute, 'logical')).toBe('nowhere');
    expect(typeText(model, attribute, 'physical')).toBe('');
  });

  test('a type only: its logical notation, and in the physical view the type of the DDL (U-11)', async () => {
    const model = await read(example());
    const addr = attributeOf(model, 'address', 'addr');
    expect(typeText(model, addr, 'logical')).toBe('string(200)');
    expect(typeText(model, addr, 'physical')).toBe('varchar(200)');
  });

  test('neither: blank, unless the attribute’s own physical.types gives a type', async () => {
    const model = await read(example());
    const bare: Attribute = { id: 'x', name: 'x' };
    expect(typeText(model, bare, 'logical')).toBe('');
    expect(typeText(model, bare, 'physical')).toBe('');
    const own: Attribute = {
      id: 'x',
      name: 'x',
      physical: { types: { postgresql: 'text' } },
    };
    expect(typeText(model, own, 'logical')).toBe('');
    expect(typeText(model, own, 'physical')).toBe('text');
  });

  test('the example order in the physical view is postgresql’s (analysis 4.1)', async () => {
    const model = await read(example());
    const order = model.entities.find((item) => item.data.id === 'order')!;
    expect(
      Object.fromEntries(
        order.data.attributes.map((attribute) => [
          attribute.id,
          typeText(model, attribute, 'physical'),
        ]),
      ),
    ).toEqual({
      ord_no: 'bigint',
      cust_no: 'bigint',
      ship_addr_no: 'bigint',
      bill_addr_no: 'bigint',
      ord_dtm: 'timestamp',
      total_amt: 'numeric(15,2)',
      created_at: 'timestamp',
    });
  });

  test('the attribute’s own physical type wins: product.spec is jsonb, its logical type json', async () => {
    const model = await read(example());
    const spec = attributeOf(model, 'product', 'spec');
    expect(typeText(model, spec, 'physical')).toBe('jsonb');
    expect(typeText(model, spec, 'logical')).toBe('json');
  });

  test('without targets the physical view shows the types the DDL takes, PostgreSQL’s', async () => {
    const model = await read(withoutTargets());
    expect(dbmsOf(model)).toBe('');
    for (const [entity, id, text] of [
      ['order', 'ord_no', 'bigint'],
      ['order', 'total_amt', 'numeric(15,2)'],
      ['product', 'spec', 'jsonb'],
      ['address', 'zip_cd', 'varchar(10)'],
    ] as const) {
      expect(typeText(model, attributeOf(model, entity, id), 'physical')).toBe(
        text,
      );
    }
  });

  test('the DBMS is the first target’s; a broken model.yaml gives none', async () => {
    expect(dbmsOf(await read(example()))).toBe('postgresql');
    const broken = await read({ ...example(), 'model.yaml': ':\n' });
    expect(broken.manifest).toBeUndefined();
    expect(dbmsOf(broken)).toBe('');
  });

  test('the logical notation: base, length, precision, precision and scale', () => {
    expect(logicalTypeText({ base: 'date' })).toBe('date');
    expect(logicalTypeText({ base: 'string', length: 20 })).toBe('string(20)');
    expect(logicalTypeText({ base: 'decimal', precision: 10 })).toBe(
      'decimal(10)',
    );
    expect(logicalTypeText({ base: 'decimal', precision: 10, scale: 0 })).toBe(
      'decimal(10,0)',
    );
  });
});
