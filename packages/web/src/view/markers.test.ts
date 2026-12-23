import { createMemoryFileSystem, loadModel } from '@erdmaker/core';
import { describe, expect, test } from 'vitest';
import { example } from '../testing/example';
import { endMarks, markerPath } from './markers';
import { buildView } from './view';

const across = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
];
const sides = { parent: 'right', child: 'left' } as const;

/** The `d` split into its subpaths, one per `M`. */
const parts = (d: string) =>
  d
    .split('M')
    .filter(Boolean)
    .map((s) => `M${s}`);

/** Both ends' paths as one `d`, with the count. */
const joined = (...args: Parameters<typeof markerPath>) => {
  const { ends, count } = markerPath(...args);
  return { d: ends.join(''), count };
};

describe('끝 기호 (부록 E.5)', () => {
  test('the defaults: parent one = a bar 10 in; child zero-or-more = crow’s foot and a circle 22 in', () => {
    const { d, count } = joined(across, sides, { kind: 'identifying' });
    expect(parts(d)).toEqual([
      'M10 -6L10 6',
      'M88 0L100 6',
      'M88 0L100 0',
      'M88 0L100 -6',
      'M78 4A4 4 0 1 0 78 -4A4 4 0 1 0 78 4',
    ]);
    expect(count).toBeUndefined();
  });

  test('parent zero-or-one: a circle 18 in and a bar 10 in', () => {
    const { d } = joined(across, sides, {
      kind: 'non-identifying',
      cardinality: { parent: 'zero-or-one', child: 'zero-or-one' },
    });
    expect(parts(d)).toEqual([
      'M10 -6L10 6',
      'M18 -4A4 4 0 1 0 18 4A4 4 0 1 0 18 -4',
      'M90 6L90 -6',
      'M82 4A4 4 0 1 0 82 -4A4 4 0 1 0 82 4',
    ]);
  });

  test('child one-or-more: crow’s foot with the bar moved to 16', () => {
    const { d } = joined(across, sides, {
      kind: 'identifying',
      cardinality: { child: 'one-or-more' },
    });
    expect(parts(d).slice(1)).toEqual([
      'M88 0L100 6',
      'M88 0L100 0',
      'M88 0L100 -6',
      'M84 6L84 -6',
    ]);
  });

  test('child exactly: bar and crow’s foot, the count 26 in beside the line', () => {
    const { d, count } = joined(across, sides, {
      kind: 'identifying',
      cardinality: { child: 'exactly', count: 3 },
    });
    expect(parts(d)).toContain('M84 6L84 -6');
    expect(count).toEqual({ text: '3', x: 74, y: -8 });
  });

  test('many-to-many: a crow’s foot at both ends and nothing else', () => {
    const { d } = joined(across, sides, { kind: 'many-to-many' });
    expect(parts(d)).toEqual([
      'M12 0L0 -6',
      'M12 0L0 0',
      'M12 0L0 6',
      'M88 0L100 6',
      'M88 0L100 0',
      'M88 0L100 -6',
    ]);
  });

  test('the marks follow the last segment: a line going down from the parent', () => {
    const { d } = joined(
      [
        { x: 0, y: 0 },
        { x: 0, y: 50 },
        { x: 80, y: 50 },
      ],
      { parent: 'bottom', child: 'left' },
      { kind: 'identifying', cardinality: { child: 'one-or-more' } },
    );
    expect(parts(d)[0]).toBe('M6 10L-6 10');
    expect(parts(d)[1]).toBe('M68 50L80 56');
  });

  test('a line of one point takes the sides’ directions', () => {
    const { d } = joined([{ x: 5, y: 5 }], sides, { kind: 'identifying' });
    expect(parts(d)[0]).toBe('M15 -1L15 11');
  });

  test('the mark table: which marks at which end', () => {
    const none = { bar: false, circle: false, crow: false };
    expect(endMarks('identifying', undefined)).toEqual({
      parent: { ...none, bar: true },
      child: { ...none, circle: true, crow: true },
    });
    expect(
      endMarks('non-identifying', {
        parent: 'zero-or-one',
        child: 'zero-or-one',
      }),
    ).toEqual({
      parent: { ...none, bar: true, circle: true },
      child: { ...none, bar: true, circle: true },
    });
    expect(endMarks('identifying', { child: 'exactly' }).child).toEqual({
      ...none,
      bar: true,
      crow: true,
    });
    expect(
      endMarks('many-to-many', { parent: 'zero-or-one', child: 'zero-or-one' }),
    ).toEqual({
      parent: { ...none, crow: true },
      child: { ...none, crow: true },
    });
  });

  test('one d per relationship in the example: order_contains_item (child one-or-more)', async () => {
    const { model } = await loadModel(createMemoryFileSystem(example()), '');
    const view = buildView(model, {
      tab: 'sales',
      names: 'logical',
      level: 'attribute',
      filter: undefined,
    });
    const edge = view.edges.find((item) => item.id === 'order_contains_item')!;
    // order’s right (620, 115) → order_item’s left (720, 106).
    expect(edge.points[0]).toEqual({ x: 620, y: 115 });
    expect(edge.markers!.ends.flatMap(parts)).toEqual([
      'M630 109L630 121',
      'M708 106L720 112',
      'M708 106L720 106',
      'M708 106L720 100',
      'M704 112L704 100',
    ]);
    expect(
      view.edges
        .filter((item) => item.kind === 'subtype')
        .every((item) => !item.markers),
    ).toBe(true);
  });
});

describe('단계 6 리뷰의 사례 (끝 기호)', () => {
  test('E.5: a mark follows the end segment, not the side', () => {
    const mark = joined(
      [
        { x: 0, y: 0 },
        { x: 0, y: 100 },
      ],
      { parent: 'bottom', child: 'left' },
      { kind: 'identifying', cardinality: { child: 'one-or-more' } },
    );
    expect(mark.d).toContain('M0 88');
  });
});
