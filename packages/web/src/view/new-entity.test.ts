import {
  createEditor,
  createMemoryFileSystem,
  loadModel,
  type ReadonlyModel,
} from '@erdmaker/core';
import { describe, expect, test } from 'vitest';
import { ALL_TAB } from '../state/tabs';
import { example, lines } from '../testing/example';
import {
  ENTITY_ID_ERROR,
  entityIdError,
  NAME_REQUIRED,
  newEntityCommand,
  NEW_BOX,
  newEntityPlace,
  suggestEntityId,
} from './new-entity';
import type { Rect } from './ghosts';

/** A model of bare entities with these IDs (no attributes, so any ID length loads). */
const bare = (...ids: string[]): Record<string, string> => ({
  'model.yaml': lines('formatVersion: "0.1"', 'id: m', 'name: m'),
  ...Object.fromEntries(
    ids.map((id) => [
      `entities/${id}.yaml`,
      lines(`id: ${id}`, `name: ${id}`, 'attributes: []'),
    ]),
  ),
});

const read = async (files: Record<string, string>): Promise<ReadonlyModel> =>
  (await loadModel(createMemoryFileSystem(files), '')).model;

describe('새 엔터티의 ID 제안 (FR-09, AC-20, 부록 C.1)', () => {
  test('from the physical name, else the logical name, else entity', async () => {
    const model = await read(example());
    expect(suggestEntityId(model, '고객님', 'DELIVERY')).toBe('delivery');
    expect(suggestEntityId(model, '고객', '')).toBe('gogaek');
    expect(suggestEntityId(model, '고객', '  ')).toBe('gogaek');
    expect(suggestEntityId(model, '', '')).toBe('entity');
    expect(suggestEntityId(model, '!!!', '???')).toBe('entity');
  });

  test('a taken ID gets the first free _2, _3, …', async () => {
    const model = await read(example());
    expect(suggestEntityId(model, '고객', 'CUSTOMER')).toBe('customer_2');
    const more = await read(bare('customer', 'customer_2', 'customer_4'));
    expect(suggestEntityId(more, '', 'customer')).toBe('customer_3');
  });

  test('a long stem is cut so the suffixed ID fits 63 characters', async () => {
    const long = 'a'.repeat(63);
    const model = await read(bare(long));
    expect(model.entities).toHaveLength(1);
    expect(suggestEntityId(model, '', long)).toBe(`${'a'.repeat(61)}_2`);
    // A cut that ends in `_` drops it.
    const stem = `${'b'.repeat(60)}_cc`;
    const taken = await read(bare(stem));
    expect(taken.entities).toHaveLength(1);
    expect(suggestEntityId(taken, '', stem)).toBe(`${'b'.repeat(60)}_2`);
  });

  test('the suggestion always fits the ID pattern', async () => {
    const model = await read(example());
    for (const [logical, physical] of [
      ['고객', ''],
      ['', 'Order Item'],
      ['', ''],
      ['x'.repeat(300), ''],
    ] as const) {
      expect(entityIdError(suggestEntityId(model, logical, physical))).toBe(
        undefined,
      );
    }
  });

  test('a written ID must fit the pattern', () => {
    for (const ok of ['a', '0', 'a-b_c', 'a'.repeat(63)]) {
      expect(entityIdError(ok), ok).toBeUndefined();
    }
    for (const bad of ['', '_a', '-a', 'A', 'a b', '가', 'a'.repeat(64)]) {
      expect(entityIdError(bad), bad).toBe(ENTITY_ID_ERROR);
    }
    expect(ENTITY_ID_ERROR).toBe('ID는 영문 소문자·숫자·_·-로 63자까지입니다');
    expect(NAME_REQUIRED).toBe('논리명을 적어 주세요');
  });
});

describe('새 엔터티의 자리 (FR-09, 부록 C.1)', () => {
  const identity = (point: { x: number; y: number }) => point;

  test('the canvas center in flow coordinates, less half the box head, rounded', () => {
    const toFlow = (point: { x: number; y: number }) => ({
      x: (point.x - 100) / 2,
      y: (point.y - 50) / 2,
    });
    expect(newEntityPlace({ x: 801, y: 451 }, toFlow, [])).toEqual({
      // (350.5, 200.5) less (80, 13), each .5 rounded up.
      x: 271,
      y: 188,
    });
  });

  const free = (at: { x: number; y: number }, box: Rect) =>
    at.x >= box.x + box.width ||
    at.x + NEW_BOX.width <= box.x ||
    at.y >= box.y + box.height ||
    at.y + NEW_BOX.height <= box.y;

  test('taken, the nearest place with room off every box; one after another none overlap (U-12)', () => {
    const taken: Rect[] = [{ x: 0, y: 0, width: 280, height: 200 }];
    for (let k = 0; k < 12; k += 1) {
      const at = newEntityPlace({ x: 140, y: 100 }, identity, taken);
      expect(taken.every((box) => free(at, box))).toBe(true);
      expect(Math.hypot(at.x, at.y)).toBeLessThan(1500);
      taken.push({ ...at, ...NEW_BOX });
    }
  });

  test('no room near: right of everything', () => {
    const taken = [{ x: -5000, y: -5000, width: 10000, height: 10000 }];
    expect(newEntityPlace({ x: 100, y: 20 }, identity, taken)).toEqual({
      x: 5024,
      y: 7,
    });
  });
});

describe('만들기의 명령 (FR-09, 부록 C.1)', () => {
  test('an area tab: entity.create in the area, then layout.placeNodes with the grid pinned', () => {
    expect(
      newEntityCommand({
        id: 'delivery',
        name: '배송',
        physicalName: 'DELIVERY',
        tab: 'sales',
        place: { x: 612, y: 284 },
        pinned: new Map([['zone', { x: 40, y: 400 }]]),
      }),
    ).toEqual({
      type: 'batch',
      commands: [
        {
          type: 'entity.create',
          id: 'delivery',
          name: '배송',
          physical: { name: 'DELIVERY' },
          subjectArea: 'sales',
        },
        {
          type: 'layout.placeNodes',
          subjectArea: 'sales',
          nodes: { zone: { x: 40, y: 400 }, delivery: { x: 612, y: 284 } },
        },
      ],
    });
  });

  test('the whole tab and no physical name: neither has subjectArea, no physical', () => {
    expect(
      newEntityCommand({
        id: 'delivery',
        name: '배송',
        physicalName: '',
        tab: ALL_TAB,
        place: { x: 1, y: 2 },
        pinned: new Map(),
      }),
    ).toEqual({
      type: 'batch',
      commands: [
        { type: 'entity.create', id: 'delivery', name: '배송' },
        { type: 'layout.placeNodes', nodes: { delivery: { x: 1, y: 2 } } },
      ],
    });
  });

  test('it runs in the core: the entity in the area, placed in the layout', async () => {
    const model = await read(example());
    const editor = createEditor(model);
    const result = editor.execute(
      newEntityCommand({
        id: suggestEntityId(model, '배송', 'DELIVERY'),
        name: '배송',
        physicalName: 'DELIVERY',
        tab: 'sales',
        place: { x: 612, y: 284 },
        pinned: new Map(),
      }),
    );
    expect(result).toMatchObject({ ok: true });
    const sales = editor.model.subjectAreas.find(
      (area) => area.data.id === 'sales',
    )!.data;
    expect(sales.entities).toContain('delivery');
    const layout = editor.model.layouts.find(
      (each) => each.data.subjectArea === 'sales',
    )!.data;
    expect(layout.nodes?.delivery).toMatchObject({ x: 612, y: 284 });
  });
});
