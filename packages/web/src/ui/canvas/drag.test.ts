import { describe, expect, test } from 'vitest';
import type { ViewNode } from '../../view/view';
import { dropPlace, withDrag } from './drag';
import type { CanvasNode } from './nodes';

const node = (id: string, x: number, y: number): CanvasNode => ({
  id,
  type: 'entity',
  position: { x, y },
  data: { node: { id } as ViewNode, names: 'logical' },
});

describe('끄는 동안의 임시 자리 (F10 FR-11, 결정 22, AC-13·14)', () => {
  const nodes = [node('a', 0, 0), node('b', 100, 0), node('c', 200, 0)];

  test('no drag: the same array', () => {
    expect(withDrag(nodes, null)).toBe(nodes);
  });

  test('only the dragged node is a new object, at the drag place and marked dragging', () => {
    const out = withDrag(nodes, { id: 'b', x: 150.5, y: 40.25 });
    expect(out).toHaveLength(3);
    expect(out[0]).toBe(nodes[0]);
    expect(out[2]).toBe(nodes[2]);
    expect(out[1]).not.toBe(nodes[1]);
    expect(out[1]).toMatchObject({
      id: 'b',
      position: { x: 150.5, y: 40.25 },
      dragging: true,
    });
    expect(out[1].data).toBe(nodes[1].data);
    expect(nodes[1].position).toEqual({ x: 100, y: 0 });
  });

  test('the dragged node keeps its size, measure and selection: the box does not change while it moves (4.08)', () => {
    const sized: CanvasNode = {
      ...node('s', 0, 0),
      width: 196,
      height: 104,
      measured: { width: 196, height: 104 },
      selected: true,
    };
    const [out] = withDrag([sized], { id: 's', x: 5, y: 6 });
    expect(out).toMatchObject({
      width: 196,
      height: 104,
      measured: { width: 196, height: 104 },
      selected: true,
      position: { x: 5, y: 6 },
    });
  });

  test('a drag of a node no longer drawn changes nothing', () => {
    expect(withDrag(nodes, { id: 'gone', x: 1, y: 1 })).toEqual(nodes);
  });
});

describe('놓을 때의 자리 (F10 FR-11)', () => {
  test('rounded to whole numbers', () => {
    expect(dropPlace({ x: 10, y: 20 }, { x: 33.5, y: -7.4 })).toEqual({
      x: 34,
      y: -7,
    });
  });

  test('the first place again, after rounding: nothing to do', () => {
    expect(dropPlace({ x: 10, y: 20 }, { x: 10.4, y: 19.6 })).toBeNull();
    expect(dropPlace({ x: 10, y: 20 }, { x: 10, y: 20 })).toBeNull();
    // A layout may hold a fraction: not moved is no command, rounding or not.
    expect(dropPlace({ x: 10.5, y: 2 }, { x: 10.5, y: 2 })).toBeNull();
  });
});
