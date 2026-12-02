import { describe, expect, test } from 'vitest';
import type { Focus } from './reveal';
import {
  centerOn,
  createCanvasActivity,
  createTabViewports,
  tierOf,
  type Box,
} from './viewport';

const order: Box = { x: 380, y: 40, width: 240, height: 177 };
const boxes = (id: string) => (id === 'order' ? order : undefined);
const focusOn = (entity: string, zoom: number, seq = 1): Focus => ({
  entity,
  zoom,
  seq,
});

describe('단계', () => {
  test('from 0.5 up is full; 0.5 itself is full', () => {
    expect(tierOf(2)).toBe('full');
    expect(tierOf(1)).toBe('full');
    expect(tierOf(0.5)).toBe('full');
  });

  test('from 0.3 up to below 0.5 is head', () => {
    expect(tierOf(0.4999)).toBe('head');
    expect(tierOf(0.4)).toBe('head');
    expect(tierOf(0.3)).toBe('head');
  });

  test('below 0.3 is box, down to the smallest zoom', () => {
    expect(tierOf(0.2999)).toBe('box');
    expect(tierOf(0.2)).toBe('box');
    expect(tierOf(0.05)).toBe('box');
  });
});

describe('탭마다의 뷰포트', () => {
  test('a tab shown the first time is fitted; staying on it does nothing more', () => {
    const viewports = createTabViewports();
    expect(viewports.plan('sales', true, null, boxes)).toEqual({
      kind: 'fit',
    });
    expect(viewports.plan('sales', false, null, boxes)).toEqual({
      kind: 'none',
    });
  });

  test('a tab shown again gets back the viewport it was left at, not a fit', () => {
    const viewports = createTabViewports();
    viewports.plan('sales', true, null, boxes);
    viewports.save('sales', { x: -120, y: 30, zoom: 0.8 });
    expect(viewports.plan('party', true, null, boxes)).toEqual({
      kind: 'fit',
    });
    viewports.save('party', { x: 5, y: 6, zoom: 1.5 });
    expect(viewports.plan('sales', true, null, boxes)).toEqual({
      kind: 'restore',
      viewport: { x: -120, y: 30, zoom: 0.8 },
    });
    expect(viewports.plan('party', true, null, boxes)).toEqual({
      kind: 'restore',
      viewport: { x: 5, y: 6, zoom: 1.5 },
    });
  });

  test('the kept viewport is a copy: changing the given one later changes nothing', () => {
    const viewports = createTabViewports();
    const viewport = { x: 1, y: 2, zoom: 1 };
    viewports.save('sales', viewport);
    viewport.zoom = 0.1;
    expect(viewports.saved('sales')).toEqual({ x: 1, y: 2, zoom: 1 });
  });

  test('a reveal centers its entity at the asked zoom instead of fitting the new tab (an address with table)', () => {
    const viewports = createTabViewports();
    expect(viewports.plan('sales', true, focusOn('order', 1), boxes)).toEqual({
      kind: 'center',
      box: order,
      zoom: 1,
    });
  });

  test('a reveal on the shown tab centers at max(zoom, 0.5) as asked, once', () => {
    const viewports = createTabViewports();
    viewports.plan('sales', true, null, boxes);
    const focus = focusOn('order', 0.5);
    expect(viewports.plan('sales', false, focus, boxes)).toEqual({
      kind: 'center',
      box: order,
      zoom: 0.5,
    });
    expect(viewports.plan('sales', false, focus, boxes)).toEqual({
      kind: 'none',
    });
  });

  test('a reveal already taken does not move a tab shown again: its kept viewport comes back', () => {
    const viewports = createTabViewports();
    const focus = focusOn('order', 1);
    viewports.plan('sales', true, focus, boxes);
    viewports.save('sales', { x: 7, y: 8, zoom: 1 });
    viewports.plan('party', true, focus, boxes);
    expect(viewports.plan('sales', true, focus, boxes)).toEqual({
      kind: 'restore',
      viewport: { x: 7, y: 8, zoom: 1 },
    });
  });

  test('a reveal of an entity the tab does not draw falls back to the entering plan', () => {
    const viewports = createTabViewports();
    expect(viewports.plan('sales', true, focusOn('tag', 1), boxes)).toEqual({
      kind: 'fit',
    });
  });

  test('centering puts the box center in the middle of the screen', () => {
    expect(centerOn(order, 1, 1000, 600)).toEqual({
      x: 500 - 500,
      y: 300 - 128.5,
      zoom: 1,
    });
    expect(centerOn(order, 0.5, 1000, 600)).toEqual({
      x: 500 - 250,
      y: 300 - 64.25,
      zoom: 0.5,
    });
  });
});

describe('캔버스의 일', () => {
  test('settled() resolves at once with nothing under way', async () => {
    const activity = createCanvasActivity();
    expect(activity.busy()).toBe(false);
    await activity.settled();
  });

  test('settled() waits until every begun move has ended; ending twice counts once', async () => {
    const activity = createCanvasActivity();
    const endA = activity.begin();
    const endB = activity.begin();
    let done = false;
    const waiting = activity.settled().then(() => {
      done = true;
    });
    endA();
    endA();
    await Promise.resolve();
    expect(done).toBe(false);
    expect(activity.busy()).toBe(true);
    endB();
    await waiting;
    expect(done).toBe(true);
    expect(activity.busy()).toBe(false);
  });
});
