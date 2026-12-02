import {
  createMemoryFileSystem,
  loadModel,
  type ReadonlyModel,
} from '@erdmaker/core';
import { describe, expect, test } from 'vitest';
import { example } from '../testing/example';
import type { Rect } from './ghosts';
import {
  dashOffsets,
  loop,
  memberRoute,
  orthogonal,
  pickSides,
  routeLines,
  throughWaypoints,
  type LineSpec,
} from './routes';
import { buildView } from './view';

const rect = (x: number, y: number, width = 196, height = 100): Rect => ({
  x,
  y,
  width,
  height,
});
const p = (x: number, y: number) => ({ x, y });
const link = (
  id: string,
  start: string,
  end: string,
  extra: Partial<Extract<LineSpec, { start: unknown }>> = {},
): LineSpec => ({ id, start: { rect: start }, end: { rect: end }, ...extra });

describe('관계선의 길 (부록 E.4)', () => {
  test('1번 sides: apart across → right·left, whichever is left', () => {
    expect(pickSides(rect(0, 0), rect(300, 500))).toEqual(['right', 'left']);
    expect(pickSides(rect(300, 500), rect(0, 0))).toEqual(['left', 'right']);
  });

  test('1번 sides: overlapping across but apart down → bottom·top', () => {
    expect(pickSides(rect(0, 0), rect(100, 300))).toEqual(['bottom', 'top']);
    expect(pickSides(rect(100, 300), rect(0, 0))).toEqual(['top', 'bottom']);
  });

  test('1번 sides: overlapping both ways (touching counts as overlapping) → right·right', () => {
    expect(pickSides(rect(0, 0), rect(50, 50))).toEqual(['right', 'right']);
    expect(pickSides(rect(0, 0), rect(196, 0))).toEqual(['right', 'right']);
    expect(pickSides(rect(0, 0), rect(197, 0))).toEqual(['right', 'left']);
  });

  test('2번 one side from the layout, the other from 1번', () => {
    const routes = routeLines(
      new Map([
        ['a', rect(0, 0)],
        ['b', rect(400, 0)],
      ]),
      [{ id: 'r', start: { rect: 'a', side: 'bottom' }, end: { rect: 'b' } }],
    );
    // a's bottom (98, 100), b's left (400, 50): perpendicular, one corner.
    expect(routes.get('r')).toEqual([p(98, 100), p(98, 50), p(400, 50)]);
  });

  test('2번 a side divided by n + 1 in the order of the other ends’ centres', () => {
    const routes = routeLines(
      new Map([
        ['a', rect(0, 0, 196, 120)],
        ['low', rect(400, 300)],
        ['mid', rect(400, 0)],
        ['high', rect(400, -300)],
      ]),
      [link('x1', 'a', 'low'), link('x2', 'a', 'mid'), link('x3', 'a', 'high')],
    );
    expect(routes.get('x3')![0]).toEqual(p(196, 30));
    expect(routes.get('x2')![0]).toEqual(p(196, 60));
    expect(routes.get('x1')![0]).toEqual(p(196, 90));
  });

  test('2번 equal centres go by line ID in code units: sales customer bottom (W13)', async () => {
    const model = (await loadModel(createMemoryFileSystem(example()), ''))
      .model as ReadonlyModel;
    const view = buildView(model, {
      tab: 'sales',
      names: 'logical',
      level: 'attribute',
      filter: undefined,
    });
    const first = (id: string) =>
      view.edges.find((edge) => edge.id === id)!.points[0];
    // customer (40, 40, 196 × 129): its bottom at x 105 and 171.
    expect(first('customer_has_address')).toEqual(p(105, 169));
    expect(first('customer_type:super')).toEqual(p(171, 169));
  });

  test('2번 a line with waypoints keeps its place empty and attaches where its waypoint drops', () => {
    const rects = new Map([
      ['address', rect(40, 320, 196, 129)],
      ['order', rect(380, 40, 240, 177)],
    ]);
    const routes = routeLines(rects, [
      {
        id: 'order_bills_to',
        start: { rect: 'address', side: 'right' },
        end: { rect: 'order', side: 'bottom' },
        waypoints: [p(520, 380)],
      },
      link('order_ships_to', 'address', 'order'),
    ]);
    expect(routes.get('order_bills_to')).toEqual([
      p(236, 380),
      p(520, 380),
      p(520, 217),
    ]);
    // Not (236, 385): bills_to holds the first of two places.
    expect(routes.get('order_ships_to')![0]).toEqual(p(236, 406));
  });

  test('2번 a waypoint beyond the side drops onto its nearest end', () => {
    const routes = routeLines(
      new Map([
        ['a', rect(0, 0)],
        ['b', rect(400, 0)],
      ]),
      [
        {
          id: 'r',
          start: { rect: 'a', side: 'right' },
          end: { rect: 'b', side: 'left' },
          waypoints: [p(300, 500)],
        },
      ],
    );
    // Start: y 500 kept within 0..100 → (196, 100); end: (400, 100).
    expect(routes.get('r')).toEqual([
      p(196, 100),
      p(300, 100),
      p(300, 500),
      p(400, 500),
      p(400, 100),
    ]);
  });

  test('3번 opposite sides: three segments turning halfway (rounded)', () => {
    expect(orthogonal(p(236, 406), 'right', p(380, 158), 'left')).toEqual([
      p(236, 406),
      p(308, 406),
      p(308, 158),
      p(380, 158),
    ]);
    expect(orthogonal(p(105, 169), 'bottom', p(138, 320), 'top')).toEqual([
      p(105, 169),
      p(105, 245),
      p(138, 245),
      p(138, 320),
    ]);
  });

  test('3번 perpendicular sides: two segments, leaving the first side straight (P-25)', () => {
    expect(orthogonal(p(0, 0), 'bottom', p(100, 50), 'left')).toEqual([
      p(0, 0),
      p(0, 50),
      p(100, 50),
    ]);
    expect(orthogonal(p(0, 0), 'right', p(100, 50), 'top')).toEqual([
      p(0, 0),
      p(100, 0),
      p(100, 50),
    ]);
  });

  test('3번 right·right: out 24 past the outer side, three segments', () => {
    expect(orthogonal(p(196, 30), 'right', p(250, 80), 'right')).toEqual([
      p(196, 30),
      p(274, 30),
      p(274, 80),
      p(250, 80),
    ]);
    expect(orthogonal(p(10, 30), 'top', p(50, 20), 'top')).toEqual([
      p(10, 30),
      p(10, -4),
      p(50, -4),
      p(50, 20),
    ]);
  });

  test('3번 segments of length 0 are dropped; segments in line are kept (P-26)', () => {
    expect(orthogonal(p(196, 50), 'right', p(400, 50), 'left')).toEqual([
      p(196, 50),
      p(298, 50),
      p(400, 50),
    ]);
  });

  test('4번 waypoints not in line get a corner going across first', () => {
    expect(throughWaypoints([p(0, 0), p(50, 80), p(50, 120)])).toEqual([
      p(0, 0),
      p(50, 0),
      p(50, 80),
      p(50, 120),
    ]);
  });

  test('5번 recursive: four segments, right 32, under 32, into a third from the right', () => {
    expect(loop(rect(0, 0, 196, 90))).toEqual([
      p(196, 30),
      p(228, 30),
      p(228, 122),
      p(131, 122),
      p(131, 90),
    ]);
  });

  test('5번 a loop takes no part in dividing the side', () => {
    const routes = routeLines(
      new Map([
        ['a', rect(0, 0, 196, 90)],
        ['b', rect(400, 0, 196, 90)],
      ]),
      [{ id: 'self', loop: 'a' }, link('r', 'a', 'b')],
    );
    expect(routes.get('r')![0]).toEqual(p(196, 45));
    expect(routes.get('self')![0]).toEqual(p(196, 30));
  });

  test('6번 each dashed segment’s offset is the length before it modulo 10', () => {
    // 72, 248, 72 long.
    expect(
      dashOffsets([p(236, 406), p(308, 406), p(308, 158), p(380, 158)]),
    ).toEqual([0, 2, 0]);
    expect(dashOffsets([p(0, 0), p(13, 0), p(13, 9), p(0, 9)])).toEqual([
      0, 3, 2,
    ]);
  });
});

describe('단계 6 리뷰의 사례 (길)', () => {
  test('E.4 2번: the end attaches where the last waypoint drops', () => {
    const routes = routeLines(
      new Map([
        ['a', rect(0, 0)],
        ['b', rect(600, 300)],
      ]),
      [
        {
          id: 'w',
          start: { rect: 'a' },
          end: { rect: 'b' },
          waypoints: [p(300, 50), p(300, 350)],
        },
      ],
    );
    expect(routes.get('w')).toEqual([
      p(196, 50),
      p(300, 50),
      p(300, 350),
      p(600, 350),
    ]);
  });

  test('P-27: the halfway turn is Math.round', () => {
    expect(orthogonal(p(0, 0), 'right', p(101, 50), 'left')).toEqual([
      p(0, 0),
      p(51, 0),
      p(51, 50),
      p(101, 50),
    ]);
  });

  test('many lines on one side spread in the order of the other centres', () => {
    const many: LineSpec[] = [
      { id: 'r1', start: { rect: 'a' }, end: { rect: 'b1' } },
      { id: 'r2', start: { rect: 'a' }, end: { rect: 'b2' } },
      { id: 'r3', start: { rect: 'a' }, end: { rect: 'b3' } },
    ];
    const routes = routeLines(
      new Map([
        ['a', rect(0, 0)],
        ['b1', rect(400, 0)],
        ['b2', rect(400, 200)],
        ['b3', rect(400, -200)],
      ]),
      many,
    );
    expect([
      routes.get('r3')![0],
      routes.get('r1')![0],
      routes.get('r2')![0],
    ]).toEqual([p(196, 25), p(196, 50), p(196, 75)]);
  });

  test('P-34: a member line goes down 24 to its bus first, then into a top side or in from 24 outside a left or right side', () => {
    const start = p(138, 454);
    expect(memberRoute(start, p(300, 600), 'top')).toEqual([
      p(138, 454),
      p(138, 478),
      p(300, 478),
      p(300, 600),
    ]);
    expect(memberRoute(start, p(380, 81), 'left')).toEqual([
      p(138, 454),
      p(138, 478),
      p(356, 478),
      p(356, 81),
      p(380, 81),
    ]);
    expect(memberRoute(start, p(-60, 300), 'right')).toEqual([
      p(138, 454),
      p(138, 478),
      p(-36, 478),
      p(-36, 300),
      p(-60, 300),
    ]);
    // Straight below: the segment of length 0 is dropped; the two in line stay (P-26).
    expect(memberRoute(start, p(138, 600), 'top')).toEqual([
      p(138, 454),
      p(138, 478),
      p(138, 600),
    ]);
  });
});
