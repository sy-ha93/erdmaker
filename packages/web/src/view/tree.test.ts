import {
  createMemoryFileSystem,
  loadModel,
  type ReadonlyModel,
} from '@erdmaker/core';
import { describe, expect, test } from 'vitest';
import { example, lines, tinyModel } from '../testing/example';
import { withSchema } from '../testing/model-text';
import { treeOf } from './tree';

const read = async (files: Record<string, string>): Promise<ReadonlyModel> =>
  (await loadModel(createMemoryFileSystem(files), '')).model;

/** The tree's text, row by row. */
const rows = (model: ReadonlyModel, filter?: string | null) => {
  const tree = treeOf(model, filter);
  return [
    `전체 ${tree.all}`,
    ...tree.groups.flatMap((group) => [
      `# ${group.id ?? '-'} ${group.name}`,
      ...group.areas.map((area) => `${area.id} ${area.name} ${area.count}`),
    ]),
  ];
};

/** A model whose areas mix equal, missing and absent `order` and groups. */
async function mixed() {
  const files = tinyModel('mix', {
    entities: ['a1', 'a2', 'a3'],
    manifest: lines(
      'areaGroups:',
      '  - id: g2',
      '    name: 둘째',
      '  - id: g1',
      '    name: 첫째',
    ),
  });
  const area = (id: string, more: string[]) =>
    lines(`id: ${id}`, `name: 영역 ${id}`, ...more, 'entities:', '  - a1');
  files['subject-areas/z.yaml'] = area('z', ['group: g1', 'order: 1']);
  files['subject-areas/b.yaml'] = area('b', ['group: g1', 'order: 1']);
  files['subject-areas/a.yaml'] = area('a', ['group: g1']);
  files['subject-areas/c.yaml'] = area('c', ['group: g1', 'order: 0']);
  files['subject-areas/y.yaml'] = area('y', ['group: g2']);
  files['subject-areas/n2.yaml'] = area('n2', []);
  files['subject-areas/n1.yaml'] = area('n1', ['order: 5']);
  return read(files);
}

describe('AC-03 트리', () => {
  test('AC-03: the example is 기준 정보 (상품, 고객), then 거래 (주문)', async () => {
    expect(rows(await read(example()))).toEqual([
      '전체 10',
      '# master 기준 정보',
      'catalog 상품 4',
      'party 고객 4',
      '# trade 거래',
      'sales 주문 5',
    ]);
  });

  test('AC-03: groups in areaGroups order; in a group by order then ID, the unordered after by ID', async () => {
    expect(rows(await mixed())).toEqual([
      '전체 3',
      '# g2 둘째',
      'y 영역 y 1',
      '# g1 첫째',
      'c 영역 c 1',
      'b 영역 b 1',
      'z 영역 z 1',
      'a 영역 a 1',
      '# - 묶음 없음',
      'n1 영역 n1 1',
      'n2 영역 n2 1',
    ]);
  });

  test('AC-03: "묶음 없음" shows only when an area has no group', async () => {
    const groups = treeOf(await read(example()), undefined).groups;
    expect(groups.map((group) => group.id)).toEqual(['master', 'trade']);
  });

  test('AC-03: a model with no groups has every area under "묶음 없음"', async () => {
    const files = tinyModel('flat');
    files['subject-areas/s.yaml'] = lines(
      'id: s',
      'name: 에스',
      'entities:',
      '  - thing',
    );
    expect(rows(await read(files))).toEqual([
      '전체 1',
      '# - 묶음 없음',
      's 에스 1',
    ]);
  });

  test('AC-03: counts are of the entities that pass the filter and exist', async () => {
    const files = example();
    for (const path of ['entities/order.yaml', 'entities/customer.yaml']) {
      files[path] = withSchema(files[path], 's1');
    }
    files['subject-areas/sales.yaml'] += '  - ghost_of_nothing\n';
    const model = await read(files);
    expect(rows(model, undefined).at(-1)).toBe('sales 주문 5');
    expect(rows(model, 's1')).toEqual([
      '전체 2',
      '# master 기준 정보',
      'catalog 상품 0',
      'party 고객 1',
      '# trade 거래',
      'sales 주문 2',
    ]);
    expect(rows(model, null)[0]).toBe('전체 8');
  });

  test('AC-03: an entity listed twice in an area counts once', async () => {
    // The schema refuses such a file, so the model is changed after reading.
    const model = structuredClone(await read(example())) as {
      subjectAreas: { data: { id: string; entities: string[] } }[];
    } & ReadonlyModel;
    const sales = model.subjectAreas.find((area) => area.data.id === 'sales')!;
    sales.data.entities.push('order', 'order');
    expect(rows(model).at(-1)).toBe('sales 주문 5');
  });

  test('AC-03: a group with no area still shows, empty', async () => {
    const files = tinyModel('empty', {
      manifest: lines('areaGroups:', '  - id: g', '    name: 빈 묶음'),
    });
    expect(rows(await read(files))).toEqual(['전체 1', '# g 빈 묶음']);
  });
});
