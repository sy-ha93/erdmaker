import { describe, expect, test } from 'vitest';
import { avoiding, crossings } from './avoid';
import { orthogonal, routeLines } from './routes';

const box = (x: number, y: number, width = 100, height = 60) => ({
  x,
  y,
  width,
  height,
});

const straight = (points: { x: number; y: number }[]) =>
  points.every(
    (point, k) =>
      k === 0 || point.x === points[k - 1]!.x || point.y === points[k - 1]!.y,
  );

describe('a line goes round the boxes between its ends (U-07)', () => {
  test('nothing between: the line as it was', () => {
    const line = orthogonal({ x: 0, y: 0 }, 'right', { x: 200, y: 50 }, 'left');
    expect(avoiding(line, 'right', 'left', [box(50, 200)])).toBe(line);
  });

  test.each([
    ['across', 'right', 'left', { x: 100, y: 30 }, { x: 500, y: 30 }],
    ['back across', 'left', 'right', { x: 500, y: 30 }, { x: 100, y: 30 }],
    ['down', 'bottom', 'top', { x: 250, y: -200 }, { x: 250, y: 300 }],
    ['up', 'top', 'bottom', { x: 250, y: 300 }, { x: 250, y: -200 }],
    ['same side', 'right', 'right', { x: 180, y: -200 }, { x: 180, y: 300 }],
  ] as const)('%s', (_, from, to, start, end) => {
    const between = [box(200, 0)];
    const line = orthogonal(start, from, end, to);
    expect(crossings(line, between)).toBe(1);
    const way = avoiding(line, from, to, between);
    expect(crossings(way, between)).toBe(0);
    expect(way[0]).toEqual(start);
    expect(way.at(-1)).toEqual(end);
    expect(straight(way)).toBe(true);
  });

  test('two boxes one after the other are both gone round', () => {
    const between = [box(200, 0), box(350, -40)];
    const line = orthogonal(
      { x: 100, y: 30 },
      'right',
      { x: 600, y: 10 },
      'left',
    );
    const way = avoiding(line, 'right', 'left', between);
    expect(crossings(way, between)).toBe(0);
  });

  test('routeLines goes round, and leaves waypoints alone', () => {
    const rects = new Map([
      ['a', box(0, 0)],
      ['between', box(200, 0)],
      ['b', box(400, 0)],
    ]);
    const line = { id: 'l', start: { rect: 'a' }, end: { rect: 'b' } };
    const free = routeLines(rects, [line]).get('l')!;
    expect(crossings(free, [rects.get('between')!])).toBe(0);
    const bent = { ...line, waypoints: [{ x: 250, y: 30 }] };
    const kept = routeLines(rects, [bent]).get('l')!;
    expect(crossings(kept, [rects.get('between')!])).toBe(1);
  });
});
