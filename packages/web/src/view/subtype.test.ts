import {
  createMemoryFileSystem,
  loadModel,
  type ReadonlyModel,
} from '@erdmaker/core';
import { describe, expect, test } from 'vitest';
import { example, lines } from '../testing/example';
import { tinyModel, withSchema } from '../testing/model-text';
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
    expect(at('subtype:customer_a')).toEqual(p(124, 418));
    expect(at('subtype:customer_type')).toEqual(p(168, 418));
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

  test('the lines: supertype bottom → symbol top; symbol bottom down 24 to the bus, then to each member by 1번 (P-34)', async () => {
    const view = await party();
    const points = (id: string) =>
      view.edges.find((edge) => edge.id === id)!.points;
    expect(points('customer_type:super')).toEqual([
      p(138, 378),
      p(138, 398),
      p(138, 418),
    ]);
    // Both members' left sides: in from 24 outside them (x 356), off the bus at y 478.
    expect(points('customer_type:personal_customer')).toEqual([
      p(138, 454),
      p(138, 478),
      p(356, 478),
      p(356, 290),
      p(380, 290),
    ]);
    expect(points('customer_type:corporate_customer')).toEqual([
      p(138, 454),
      p(138, 478),
      p(356, 478),
      p(356, 81),
      p(380, 81),
    ]);
  });

  test('P-34: a member above the symbol no longer runs back up over the symbol, customer or customer_has_address', async () => {
    const view = await party();
    const member = view.edges.find(
      (edge) => edge.id === 'customer_type:corporate_customer',
    )!.points;
    // Nothing of it at x 138 above the symbol's bottom (y 454): the symbol
    // (418–454), customer (249–378) and the dashed customer_has_address.
    for (let k = 1; k < member.length; k += 1) {
      const [a, b] = [member[k - 1], member[k]];
      if (a.x === 138 && b.x === 138) {
        expect(Math.min(a.y, b.y)).toBeGreaterThanOrEqual(454);
      }
    }
    // It leaves straight down, and climbs only right of customer (x 236).
    expect(member[1]).toEqual(p(138, 478));
    const up = member.find((point, k) => k > 0 && point.y < 454)!;
    expect(up.x).toBeGreaterThan(236);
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

describe('단계 6 리뷰의 사례 (서브타입)', () => {
  test('P-31: a subtype with no member line drawn takes no 44 step', async () => {
    const files = tinyModel('m', { entities: ['sup', 'hid', 'mem'] });
    files['entities/hid.yaml'] =
      lines('scope: physical', 'physical:', '  name: HID') +
      files['entities/hid.yaml'];
    files['subject-areas/s.yaml'] = areaText('s', ['sup', 'hid', 'mem']);
    files['layouts/s.json'] = layoutText('s', {
      sup: [40, 40],
      hid: [400, 300],
      mem: [40, 300],
    });
    files['subtypes/a1.yaml'] = lines(
      'id: a1',
      'supertype: sup',
      'members:',
      '  - id: a1_h',
      '    entity: hid',
    );
    files['subtypes/b2.yaml'] = lines(
      'id: b2',
      'supertype: sup',
      'members:',
      '  - id: b2_m',
      '    entity: mem',
    );
    const view = buildView(await tinyRead(files), tabS);
    expect(
      view.nodes
        .filter((item) => item.kind === 'subtype')
        .map((item) => [item.id, item.x]),
    ).toEqual([['subtype:b2', 124]]);
  });

  test('P-31: a supertype ghost and a member ghost draw no subtype', async () => {
    const files = tinyModel('m', { entities: ['x', 'g', 'gm'] });
    files['subject-areas/s.yaml'] = areaText('s', ['x']);
    files['relationships/r1.yaml'] = relText('r1', 'x', 'g');
    files['relationships/r2.yaml'] = relText('r2', 'x', 'gm');
    files['subtypes/st.yaml'] = lines(
      'id: st',
      'supertype: g',
      'members:',
      '  - id: st_gm',
      '    entity: gm',
    );
    const view = buildView(await tinyRead(files), tabS);
    expect(view.nodes.map((item) => `${item.kind}:${item.id}`)).toEqual([
      'entity:x',
      'ghost:g',
      'ghost:gm',
    ]);
    expect(view.edges.map((item) => item.id)).toEqual(['r1', 'r2']);
  });

  test('a member that is its own supertype draws no line', async () => {
    const files = tinyModel('m', { entities: ['sup', 'mem'] });
    files['subject-areas/s.yaml'] = areaText('s', ['sup', 'mem']);
    files['subtypes/st.yaml'] = lines(
      'id: st',
      'supertype: sup',
      'members:',
      '  - id: st_s',
      '    entity: sup',
      '  - id: st_m',
      '    entity: mem',
    );
    const view = buildView(await tinyRead(files), tabS);
    expect(view.edges.map((item) => item.id)).toEqual(['st:mem', 'st:super']);
  });

  test('P-23: a discriminator not found is shown by its ID', async () => {
    const files = tinyModel('m', { entities: ['sup', 'mem'] });
    files['subject-areas/s.yaml'] = areaText('s', ['sup', 'mem']);
    files['subtypes/st.yaml'] = lines(
      'id: st',
      'supertype: sup',
      'discriminator: nope',
      'members:',
      '  - id: st_m',
      '    entity: mem',
    );
    const view = buildView(await tinyRead(files), tabS);
    expect(view.nodes.find((item) => item.kind === 'subtype')!.title).toBe(
      'nope',
    );
  });

  test('P-35: an entity and a subtype with the same ID are two nodes; the lines name the subtype by subtype:<id>', async () => {
    const files = tinyModel('m', { entities: ['sup', 'st'] });
    files['subject-areas/s.yaml'] = areaText('s', ['sup', 'st']);
    files['subtypes/st.yaml'] = lines(
      'id: st',
      'supertype: sup',
      'members:',
      '  - id: st_m',
      '    entity: st',
    );
    const model = await tinyRead(files);
    expect(model.subtypes).toHaveLength(1);
    const view = buildView(model, tabS);
    const ids = view.nodes.map((item) => item.id);
    expect(ids).toEqual(['st', 'sup', 'subtype:st']);
    expect(new Set(ids).size).toBe(ids.length);
    expect(
      view.edges.map((item) => [item.id, item.parent, item.child]),
    ).toEqual([
      ['st:st', 'subtype:st', 'st'],
      ['st:super', 'sup', 'subtype:st'],
    ]);
  });

  test('E.6: a member entity named super keeps its own line apart from the supertype leg', async () => {
    const files = tinyModel('m', { entities: ['sup', 'super'] });
    files['subject-areas/s.yaml'] = areaText('s', ['sup', 'super']);
    files['layouts/s.json'] = layoutText('s', {
      sup: [40, 40],
      super: [400, 300],
    });
    files['subtypes/st.yaml'] = lines(
      'id: st',
      'supertype: sup',
      'members:',
      '  - id: st_s',
      '    entity: super',
    );
    const view = buildView(await tinyRead(files), tabS);
    const symbol = view.nodes.find((item) => item.id === 'subtype:st')!;
    const top = p(symbol.x + 14, symbol.y);
    const bottom = p(symbol.x + 14, symbol.y + 36);
    const legs = view.edges.filter((item) => item.kind === 'subtype');
    // Both keep the public ID of appendix E.6; the lines are two.
    expect(legs.map((item) => item.id)).toEqual(['st:super', 'st:super']);
    expect(new Set(legs.map((item) => item.key)).size).toBe(2);
    const superLeg = legs.find((item) => item.parent === 'sup')!;
    const memberLeg = legs.find((item) => item.child === 'super')!;
    expect(superLeg.child).toBe('subtype:st');
    expect(superLeg.points.at(-1)).toEqual(top);
    expect(superLeg.points[0].y).toBeLessThan(top.y);
    expect(memberLeg.parent).toBe('subtype:st');
    expect(memberLeg.points[0]).toEqual(bottom);
    // The member's line ends on the member's box (x 400).
    expect(memberLeg.points.at(-1)!.x).toBe(400);
  });
});
