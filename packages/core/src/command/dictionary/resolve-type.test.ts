import { describe, expect, test } from 'vitest';
import type { ReadonlyModel } from '../../model/types.js';
import { serializeModel } from '../../model/serialize.js';
import { dictionaryItem } from '../../testing/dictionary-models.js';
import { exampleModel, handModel } from '../../testing/editing.js';
import { resolveType } from './naming.js';

async function attributeOf(entity: string, attribute: string) {
  const model = await exampleModel();
  const found = model.entities
    .find((item) => item.data.id === entity)!
    .data.attributes.find((one) => one.id === attribute)!;
  return { model, attribute: found };
}

const withDomains = (domains: unknown[]): ReadonlyModel =>
  handModel({ dictionaries: [dictionaryItem('d.yaml', { domains })] });

describe('타입 풀기', () => {
  test('the three cases of FR-06 in the example', async () => {
    const cust = await attributeOf('customer', 'cust_no');
    expect(resolveType(cust.model, cust.attribute, 'postgresql')).toEqual({
      kind: 'physical',
      from: 'domain',
      domain: 'number',
      text: 'bigint',
    });
    expect(resolveType(cust.model, cust.attribute, 'oracle')).toEqual({
      kind: 'logical',
      from: 'domain',
      domain: 'number',
      type: { base: 'integer' },
    });
    const spec = await attributeOf('product', 'spec');
    expect(resolveType(spec.model, spec.attribute, 'postgresql')).toEqual({
      kind: 'physical',
      from: 'attribute',
      text: 'jsonb',
    });
    expect(resolveType(spec.model, spec.attribute, 'mysql')).toEqual({
      kind: 'logical',
      from: 'attribute',
      type: { base: 'json' },
    });
  });

  test("an attribute's own type is a new object", async () => {
    const email = await attributeOf('customer', 'email');
    const answer = resolveType(email.model, email.attribute, 'mysql');
    expect(answer).toEqual({
      kind: 'logical',
      from: 'attribute',
      type: { base: 'string', length: 320 },
    });
    if (answer.kind !== 'logical') throw new Error('not logical');
    expect(answer.type).not.toBe(email.attribute.type);
  });

  test("a domain's type is a new object each time, and changing it changes neither the model nor the next answer", async () => {
    const cust = await attributeOf('customer', 'cust_no');
    const before = serializeModel(cust.model);
    const first = resolveType(cust.model, cust.attribute, 'oracle');
    if (first.kind !== 'logical') throw new Error('not logical');
    expect(first.type).not.toBe(
      cust.model.dictionaries[0]!.data.domains![0]!.type,
    );
    first.type.base = 'string';
    first.type.length = 9;
    expect(resolveType(cust.model, cust.attribute, 'oracle')).toEqual({
      kind: 'logical',
      from: 'domain',
      domain: 'number',
      type: { base: 'integer' },
    });
    expect(serializeModel(cust.model)).toEqual(before);
  });

  test('a domain that does not exist and an attribute without a type are none', async () => {
    const { model } = await attributeOf('customer', 'cust_no');
    expect(resolveType(model, { domain: 'nope' }, 'postgresql')).toEqual({
      kind: 'none',
    });
    expect(resolveType(model, {}, 'postgresql')).toEqual({ kind: 'none' });
    // The domain wins: a missing one does not fall back to the attribute's type.
    expect(
      resolveType(model, { domain: 'nope', type: { base: 'string' } }, 'mysql'),
    ).toEqual({ kind: 'none' });
  });

  test("the attribute's own DBMS text, then the domain's", async () => {
    const { model } = await attributeOf('customer', 'cust_no');
    const attribute = {
      domain: 'number',
      physical: { types: { postgresql: 'integer' } },
    };
    expect(resolveType(model, attribute, 'postgresql')).toEqual({
      kind: 'physical',
      from: 'attribute',
      text: 'integer',
    });
    expect(resolveType(model, attribute, 'mysql')).toEqual({
      kind: 'physical',
      from: 'domain',
      domain: 'number',
      text: 'bigint',
    });
    // The attribute's text even with a domain that does not exist.
    expect(
      resolveType(
        model,
        { domain: 'nope', physical: { types: { mysql: 'int' } } },
        'mysql',
      ),
    ).toEqual({ kind: 'physical', from: 'attribute', text: 'int' });
  });

  test('a domain written beside a type wins', async () => {
    const { model } = await attributeOf('customer', 'cust_no');
    expect(
      resolveType(
        model,
        { domain: 'number', type: { base: 'string', length: 3 } },
        'oracle',
      ),
    ).toEqual({
      kind: 'logical',
      from: 'domain',
      domain: 'number',
      type: { base: 'integer' },
    });
  });

  test('a DBMS that is not a key of the map, and a DBMS that is not a string', async () => {
    const { model } = await attributeOf('customer', 'cust_no');
    expect(resolveType(model, { domain: 'number' }, 'constructor')).toEqual({
      kind: 'logical',
      from: 'domain',
      domain: 'number',
      type: { base: 'integer' },
    });
    expect(
      resolveType(model, { type: { base: 'uuid' } }, 'hasOwnProperty'),
    ).toEqual({ kind: 'logical', from: 'attribute', type: { base: 'uuid' } });
    expect(
      resolveType(
        model,
        { domain: 'number', physical: { types: { 7: 'x' } } },
        7 as never,
      ),
    ).toEqual({
      kind: 'logical',
      from: 'domain',
      domain: 'number',
      type: { base: 'integer' },
    });
  });

  test('a DBMS that is not a string skips the domain text too', () => {
    const model = withDomains([
      { id: 'd', type: { base: 'integer' }, physicalTypes: { 7: 'seven' } },
    ]);
    expect(resolveType(model, { domain: 'd' }, '7')).toEqual({
      kind: 'physical',
      from: 'domain',
      domain: 'd',
      text: 'seven',
    });
    expect(resolveType(model, { domain: 'd' }, 7 as never)).toEqual({
      kind: 'logical',
      from: 'domain',
      domain: 'd',
      type: { base: 'integer' },
    });
  });

  test('broken values of a hand-made model, as FR-03 reads them', () => {
    const model = withDomains([
      { id: 'seven', type: 7 },
      { id: 'text', type: { base: 'text' } },
      { id: 'zero', type: { base: 'string', length: 0, extra: 1 } },
      {
        id: 'null',
        type: { base: 'integer' },
        physicalTypes: { postgresql: null },
      },
      {
        id: 'empty',
        type: { base: 'integer' },
        physicalTypes: { postgresql: '' },
      },
      { id: 'array', physicalTypes: ['bigint'] },
      { name: 'no id' },
    ]);
    expect(resolveType(model, { domain: 'seven' }, 'postgresql')).toEqual({
      kind: 'none',
    });
    expect(resolveType(model, { domain: 'text' }, 'postgresql')).toEqual({
      kind: 'none',
    });
    expect(resolveType(model, { domain: 'zero' }, 'postgresql')).toEqual({
      kind: 'logical',
      from: 'domain',
      domain: 'zero',
      type: { base: 'string' },
    });
    for (const id of ['null', 'empty']) {
      expect(resolveType(model, { domain: id }, 'postgresql')).toEqual({
        kind: 'logical',
        from: 'domain',
        domain: id,
        type: { base: 'integer' },
      });
    }
    expect(resolveType(model, { domain: 'array' }, '0')).toEqual({
      kind: 'none',
    });
    expect(
      resolveType(model, { type: { base: 'string', length: 0 } } as never, 'x'),
    ).toEqual({ kind: 'logical', from: 'attribute', type: { base: 'string' } });
    expect(resolveType(model, { type: 7 } as never, 'x')).toEqual({
      kind: 'none',
    });
    expect(
      resolveType(model, { domain: 5, type: { base: 'date' } } as never, 'x'),
    ).toEqual({ kind: 'logical', from: 'attribute', type: { base: 'date' } });
    expect(
      resolveType(
        model,
        { physical: { types: { x: null } }, type: { base: 'date' } } as never,
        'x',
      ),
    ).toEqual({ kind: 'logical', from: 'attribute', type: { base: 'date' } });
  });

  test('values that are not plain do not throw', () => {
    const model = withDomains([{ id: 'd', type: { base: 'integer' } }]);
    for (const attribute of [null, 3, 'x', [], { physical: 3 }]) {
      expect(resolveType(model, attribute as never, 'x')).toEqual({
        kind: 'none',
      });
    }
    expect(resolveType(null as never, { domain: 'd' }, 'x')).toEqual({
      kind: 'none',
    });
  });
});

describe('타입 풀기: 단계 3~4 리뷰 대응', () => {
  test("the attribute's own physical.types: an own key named constructor is read; an inherited one is not", () => {
    const model = withDomains([]);
    const attribute = {
      type: { base: 'string' as const },
      physical: { types: { constructor: 'x' } },
    };
    expect(resolveType(model, attribute, 'constructor')).toEqual({
      kind: 'physical',
      from: 'attribute',
      text: 'x',
    });
    expect(resolveType(model, attribute, 'toString')).toEqual({
      kind: 'logical',
      from: 'attribute',
      type: { base: 'string' },
    });
  });
});
