import { expect, type Page } from '@playwright/test';
import type { PageView } from '../support/canvas';
import { idleState, whenIdle } from '../support/idle';

/**
 * The four interactions of the canvas spike's benchmark (P4) that AC-13
 * budgets: a view, then a pointer drag on the empty pane or 120 wheel turns.
 */
export const ACTIONS = {
  panZ1: { view: 'zoom1', kind: 'pan' },
  zoomZ1: { view: 'zoom1', kind: 'zoom' },
  panFit: { view: 'fit', kind: 'pan' },
  zoomFit: { view: 'fit', kind: 'zoom' },
} as const;

export type ActionName = keyof typeof ACTIONS;

interface Point {
  x: number;
  y: number;
}

/** Two frames. */
const settle = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );

/** The canvas's client rectangle. */
async function canvasRect(page: Page) {
  const rect = await page.getByTestId('canvas').boundingBox();
  if (rect === null) throw new Error('No canvas on the page');
  return rect;
}

/**
 * The entity boxes of the open tab nearest to the middle of all its boxes,
 * nearest first: the spike centred zoom 1 on the middle of the nodes.
 */
async function middleEntities(page: Page): Promise<string[]> {
  await whenIdle(page);
  const view = await page.evaluate(() =>
    (window as unknown as { __erd: { view(): PageView } }).__erd.view(),
  );
  const boxes = view.nodes.filter((node) => node.kind === 'entity');
  const left = Math.min(...boxes.map((node) => node.x));
  const top = Math.min(...boxes.map((node) => node.y));
  const right = Math.max(...boxes.map((node) => node.x + node.width));
  const bottom = Math.max(...boxes.map((node) => node.y + node.height));
  const cx = (left + right) / 2;
  const cy = (top + bottom) / 2;
  const distance = (node: (typeof boxes)[number]) =>
    Math.hypot(node.x + node.width / 2 - cx, node.y + node.height / 2 - cy);
  return [...boxes]
    .sort((a, b) => distance(a) - distance(b) || (a.id < b.id ? -1 : 1))
    .slice(0, 2)
    .map((node) => node.id);
}

/**
 * Puts the canvas at `view`: `fit` presses the fit button; `zoom1` reveals the
 * entity nearest the middle from the address (zoom 1, centred. FR-09, FR-14),
 * going through its neighbour first so that the address changes every time.
 */
export async function toView(page: Page, view: 'fit' | 'zoom1') {
  if (view === 'fit') {
    await page.getByTestId('fit-view').click();
    await whenIdle(page);
  } else {
    const [middle, neighbour] = await middleEntities(page);
    for (const entity of [neighbour, middle]) {
      await page.evaluate((entity) => {
        location.hash = `#/m/./all/table/${entity}`;
      }, entity);
      await expect
        .poll(async () => (await idleState(page)).selection)
        .toEqual({ entity });
    }
    expect((await idleState(page)).zoom).toBe(1);
  }
  await settle(page);
  await page.waitForTimeout(500);
}

/** A point on the empty pane well inside the canvas, for a drag that stays on it. */
export async function panePoint(page: Page): Promise<Point> {
  const rect = await canvasRect(page);
  const point = await page.evaluate(
    ({ x0, y0, x1, y1 }) => {
      for (let y = y0; y < y1; y += 7) {
        for (let x = x0; x < x1; x += 7) {
          const element = document.elementFromPoint(x, y);
          if (element?.classList.contains('react-flow__pane')) return { x, y };
        }
      }
      return null;
    },
    {
      x0: Math.round(rect.x + 220),
      y0: Math.round(rect.y + 40),
      x1: Math.round(rect.x + rect.width - 220),
      y1: Math.round(rect.y + rect.height - 280),
    },
  );
  if (point === null) throw new Error('No empty pane to drag on');
  return point;
}

/** The React Flow viewport's transform. */
const transform = (page: Page) =>
  page.evaluate(
    () =>
      (document.querySelector('.react-flow__viewport') as HTMLElement | null)
        ?.style.transform ?? '',
  );

/**
 * The interaction itself: the spike's 250 pointer moves or 120 wheel turns.
 * Gives whether it moved the canvas (a pan by its end, a zoom after the first
 * 20 turns in), so that a measure of nothing cannot pass.
 */
export async function drive(
  page: Page,
  kind: 'pan' | 'zoom',
  point: Point,
): Promise<boolean> {
  const before = await transform(page);
  if (kind === 'zoom') {
    let moved = false;
    const rect = await canvasRect(page);
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
    for (let k = 0; k < 120; k += 1) {
      // 20 in, 20 out, three times: it ends near where it began.
      await page.mouse.wheel(0, k % 40 < 20 ? -80 : 80);
      await page.waitForTimeout(12);
      if (k === 19) moved = (await transform(page)) !== before;
    }
    return moved;
  }
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  for (let k = 1; k <= 250; k += 1) {
    const a = (k / 250) * Math.PI * 3.5;
    await page.mouse.move(
      point.x + Math.sin(a) * 200,
      point.y + (1 - Math.cos(a)) * 120,
    );
    await page.waitForTimeout(4);
  }
  await page.mouse.up();
  return (await transform(page)) !== before;
}
