import {
  createMemoryFileSystem,
  loadModel,
  type ReadonlyModel,
} from '@erdmaker/core';
import { describe, expect, test } from 'vitest';
import { example, lines } from '../testing/example';
import { withSchema } from '../testing/model-text';
import type { SchemaFilter } from './filter';
import { symbolBox, symbolCenter, symbolShape } from './subtype';
import { buildView } from './view';

const read = async (files: Record<string, string>): Promise<ReadonlyModel> =>
  (await loadModel(createMemoryFileSystem(files), '')).model;

async function party(files = example(), filter: SchemaFilter = undefined) {
  return buildView(await read(files), {
    tab: 'party',
    names: 'logical',
    level: 'attribute',
    filter,
  });
}

const p = (x: number, y: number) => ({ x, y });

describe('서브타입 기호 (부록 E.6)', () => {
  test('the circle’s centre: under the supertype’s centre, 54 below its bottom; the box 28 × 36', () => {
    const center = symbolCenter({ x: 40, y: 249, width: 196, height: 129 }, 0);
    expect(center).toEqual(p(138, 432));
    expect(symbolBox(center)).toEqual({
      x: 124,
      y: 418,
      width: 28,
      height: 36,
    });
  });

  test('two subtypes of one supertype: the second 44 right, in ID order', async () => {
    const files = example();
    files['subtypes/customer_a.yaml'] = lines(
      'id: customer_a',
      'supertype: customer',
      'members:',
      '  - id: customer_is_a',
      '    entity: address',
    );
    const view = await party(files);
    const at = (id: string) => {
      const node = view.nodes.find((item) => item.id === id)!;
      return p(node.x, node.y);
    };
    expect(at('customer_a')).toEqual(p(124, 418));
    expect(at('customer_type')).toEqual(p(168, 418));
  });

  test('underlines 4 and 8 under the circle: two when complete, one when incomplete or unset (schema default incomplete)', () => {
    const c = p(138, 432);
    expect(symbolShape(c, 'complete', undefined).underlines).toEqual([
      { from: p(124, 450), to: p(152, 450) },
      { from: p(124, 454), to: p(152, 454) },
    ]);
    expect(symbolShape(c, 'incomplete', undefined).underlines).toEqual([
      { from: p(124, 450), to: p(152, 450) },
    ]);
    expect(symbolShape(c, undefined, undefined).underlines).toHaveLength(1);
  });

  test('an X inside when exclusive or unset (schema default exclusive), none when inclusive', () => {
    const c = p(138, 432);
    expect(symbolShape(c, undefined, undefined).cross).toHaveLength(2);
    expect(symbolShape(c, undefined, 'exclusive').cross).toHaveLength(2);
    expect(symbolShape(c, undefined, 'inclusive').cross).toEqual([]);
  });

  test('the discriminator’s name starts 8 right of the circle, at its middle', () => {
    expect(symbolShape(p(138, 432), 'complete', undefined).label).toEqual(
      p(160, 432),
    );
  });

  test('the lines: supertype bottom → symbol top, symbol bottom → each member by 1번', async () => {
    const view = await party();
    const points = (id: string) =>
      view.edges.find((edge) => edge.id === id)!.points;
    expect(points('customer_type:super')).toEqual([
      p(138, 378),
      p(138, 398),
      p(138, 418),
    ]);
    expect(points('customer_type:personal_customer')).toEqual([
      p(138, 454),
      p(138, 290),
      p(380, 290),
    ]);
    expect(points('customer_type:corporate_customer')).toEqual([
      p(138, 454),
      p(138, 81),
      p(380, 81),
    ]);
  });

  test('the filter: only the members left are drawn; none left, or no supertype, no symbol', async () => {
    const files = example();
    files['entities/personal_customer.yaml'] = withSchema(
      files['entities/personal_customer.yaml'],
      'other',
    );
    const view = await party(files, null);
    expect(
      view.edges
        .filter((edge) => edge.kind === 'subtype')
        .map((edge) => edge.id),
    ).toEqual(['customer_type:corporate_customer', 'customer_type:super']);

    files['entities/corporate_customer.yaml'] = withSchema(
      files['entities/corporate_customer.yaml'],
      'other',
    );
    const none = await party(files, null);
    expect(none.nodes.some((node) => node.kind === 'subtype')).toBe(false);
    expect(none.edges.some((edge) => edge.kind === 'subtype')).toBe(false);

    const noSuper = example();
    noSuper['entities/customer.yaml'] = withSchema(
      noSuper['entities/customer.yaml'],
      'other',
    );
    const gone = await party(noSuper, null);
    expect(gone.nodes.some((node) => node.kind === 'subtype')).toBe(false);
  });
});
