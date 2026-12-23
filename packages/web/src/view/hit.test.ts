import { describe, expect, test } from 'vitest';
import { boxAt, lineAt, lineMiddle } from './hit';
import type { ViewEdge, ViewNode } from './view';

const line = (id: string, points: [number, number][], kind = 'identifying') =>
  ({ id, kind, points: points.map(([x, y]) => ({ x, y })) }) as ViewEdge;
const box = (id: string, x: number, kind = 'entity') =>
  ({ id, kind, x, y: 0, width: 100, height: 50 }) as ViewNode;

describe('선과 상자 고르기 (F11)', () => {
  const edges = [
    line('a', [
      [0, 0],
      [100, 0],
      [100, 100],
    ]),
    line('b', [
      [0, 8],
      [90, 8],
    ]),
    line(
      's:x',
      [
        [0, 50],
        [90, 50],
      ],
      'subtype',
    ),
  ];

  test('the nearest line within reach; subtype lines are not chosen', () => {
    expect(lineAt(edges, { x: 50, y: 3 }, 6)).toBe('a');
    expect(lineAt(edges, { x: 50, y: 5 }, 6)).toBe('b');
    expect(lineAt(edges, { x: 105, y: 80 }, 6)).toBe('a');
    expect(lineAt(edges, { x: 120, y: 80 }, 6)).toBeNull();
    expect(lineAt(edges, { x: 50, y: 50 }, 6)).toBeNull();
    // Past the end of a segment it is the distance to the end.
    expect(
      lineAt(
        [
          line('c', [
            [0, 0],
            [10, 0],
          ]),
        ],
        { x: 30, y: 0 },
        6,
      ),
    ).toBeNull();
  });

  test('the box under a point: the front one, else the last drawn; not a symbol', () => {
    const nodes = [box('a', 0), box('b', 50), box('subtype:s', 200, 'subtype')];
    expect(boxAt(nodes, { x: 70, y: 10 })?.id).toBe('b');
    expect(boxAt(nodes, { x: 70, y: 10 }, 'a')?.id).toBe('a');
    expect(boxAt(nodes, { x: 250, y: 10 })).toBeNull();
    expect(boxAt(nodes, { x: 70, y: 60 })).toBeNull();
  });

  test('the middle of the longest segment', () => {
    expect(
      lineMiddle(
        line('a', [
          [0, 0],
          [10, 0],
          [10, 100],
        ]).points,
      ),
    ).toEqual({
      x: 10,
      y: 50,
    });
  });
});
