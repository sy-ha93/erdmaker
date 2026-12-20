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

/** One edit measured in the page (F10 AC-14). */
export interface EditTiming {
  /** From the `__erd.execute` call to two frames after it settled. */
  ms: number;
  /** Long tasks (over 50 ms) that began within that span. */
  longTasks: number;
  ok: boolean;
}

/**
 * The definition of the first attribute of entity `entity` changed through
 * `__erd.execute` (an `attribute.update`), timed from the call to the second
 * frame after it. The write it starts runs on its own; the reload it brings
 * waits for the watch's 300 ms gathering, after the span (AC-14).
 */
export async function measureEdit(
  page: Page,
  entity: string,
  attribute: string,
  definition: string,
): Promise<EditTiming> {
  return page.evaluate(
    async ({ entity, attribute, definition }) => {
      const erd = (
        window as unknown as {
          __erd: { execute(command: unknown): Promise<{ ok: boolean }> };
        }
      ).__erd;
      const long: PerformanceEntry[] = [];
      const observer = new PerformanceObserver((list) => {
        long.push(...list.getEntries());
      });
      observer.observe({ type: 'longtask' });
      const start = performance.now();
      const result = await erd.execute({
        type: 'attribute.update',
        entity,
        id: attribute,
        set: { definition },
      });
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      const end = performance.now();
      // Long task entries come after their task: one more turn to take them.
      await new Promise((resolve) => setTimeout(resolve, 0));
      long.push(...observer.takeRecords());
      observer.disconnect();
      return {
        ms: end - start,
        longTasks: long.filter(
          (entry) =>
            entry.duration > 50 &&
            entry.startTime >= start - 1 &&
            entry.startTime < end,
        ).length,
        ok: result.ok,
      };
    },
    { entity, attribute, definition },
  );
}

/** The React Flow node of entity `id`'s transform (its place on the canvas). */
const nodeTransform = (page: Page, id: string) =>
  page.evaluate(
    (id) =>
      (
        document.querySelector(
          `.react-flow__node[data-id="${CSS.escape(id)}"]`,
        ) as HTMLElement | null
      )?.style.transform ?? '',
    id,
  );

/**
 * Presses the mouse on the middle of entity `id`'s head (F10 FR-11): what
 * `dragMoves` then drags. Gives where it pressed.
 */
export async function grabBox(page: Page, id: string): Promise<Point> {
  const head = await page
    .getByTestId(`node-${id}`)
    .locator('.entity-head')
    .boundingBox();
  if (head === null) throw new Error(`No head drawn for ${id}`);
  const start = { x: head.x + head.width / 2, y: head.y + head.height / 2 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  return start;
}

/**
 * Drags the box grabbed at `start` along the pan's path (250 moves, R9):
 * the box follows the pointer and the lines wait for the drop (decision
 * 22). Gives whether the box moved and is still being dragged, so that a
 * measure of nothing cannot pass. The button stays down.
 */
export async function dragMoves(
  page: Page,
  id: string,
  start: Point,
): Promise<boolean> {
  const before = await nodeTransform(page, id);
  for (let k = 1; k <= 250; k += 1) {
    const a = (k / 250) * Math.PI * 3.5;
    await page.mouse.move(
      start.x + Math.sin(a) * 200,
      start.y + (1 - Math.cos(a)) * 120,
    );
    await page.waitForTimeout(4);
  }
  const dragging = await page
    .getByTestId(`node-${id}`)
    .getAttribute('data-dragging');
  return dragging === 'true' && (await nodeTransform(page, id)) !== before;
}

/** What a run of edits in a row cost while their reloads were thrown away (R10). */
export interface BurstTiming {
  /** Long tasks (over 50 ms) from the first edit to the last edit's gathering (300 ms) after it. */
  burstLongTasks: number;
  /** The longest of them, ms. */
  burstLongestMs: number;
  /** Reloads applied in that span: a reload begun under a write is thrown away (FR-07). */
  burstReloads: number;
  /** Long tasks after it until the one reload that is applied ends. */
  afterLongTasks: number;
  afterLongestMs: number;
  /** Reloads applied after it. */
  afterReloads: number;
}

/**
 * `count` definitions of attribute `attribute` of entity `entity` changed
 * through `__erd.execute`, `gapMs` apart: longer than the watch's 300 ms
 * gathering, so a reload of the last write begins and the next write throws
 * it away (FR-07 1번). The long tasks of that span, then of the reload that
 * is applied after the last write, until it is done (`settle`, given the
 * reload count at the burst's end).
 */
export async function measureBurst(
  page: Page,
  entity: string,
  attribute: string,
  count: number,
  gapMs: number,
  settle: (reloads: number) => Promise<void>,
): Promise<BurstTiming> {
  type Erd = {
    __erd: {
      execute(command: unknown): Promise<{ ok: boolean }>;
      state(): { reloads: number };
    };
  };
  const startReloads = await page.evaluate(
    () => (window as unknown as Erd).__erd.state().reloads,
  );
  await page.evaluate(() => {
    const host = window as unknown as { __longTasks: PerformanceEntry[] };
    host.__longTasks = [];
    new PerformanceObserver((list) => {
      host.__longTasks.push(...list.getEntries());
    }).observe({ type: 'longtask' });
  });
  const span = await page.evaluate(
    async ({ entity, attribute, count, gapMs }) => {
      const erd = (window as unknown as Erd).__erd;
      const start = performance.now();
      for (let k = 1; k <= count; k += 1) {
        const result = await erd.execute({
          type: 'attribute.update',
          entity,
          id: attribute,
          set: { definition: `R10 edit ${k}` },
        });
        if (!result.ok) throw new Error(`Edit ${k} was refused`);
        if (k < count)
          await new Promise((resolve) => setTimeout(resolve, gapMs));
      }
      await new Promise((resolve) => setTimeout(resolve, 300));
      return {
        start,
        end: performance.now(),
        reloads: erd.state().reloads,
      };
    },
    { entity, attribute, count, gapMs },
  );
  await settle(span.reloads);
  const after = await page.evaluate(() => {
    const host = window as unknown as {
      __longTasks: PerformanceEntry[];
      __erd: { state(): { reloads: number } };
    };
    return {
      tasks: host.__longTasks.map((entry) => ({
        start: entry.startTime,
        duration: entry.duration,
      })),
      reloads: host.__erd.state().reloads,
    };
  });
  const long = after.tasks.filter((task) => task.duration > 50);
  const inBurst = long.filter(
    (task) => task.start >= span.start - 1 && task.start < span.end,
  );
  const later = long.filter((task) => task.start >= span.end);
  const longest = (tasks: { duration: number }[]) =>
    Math.round(Math.max(0, ...tasks.map((task) => task.duration)));
  return {
    burstLongTasks: inBurst.length,
    burstLongestMs: longest(inBurst),
    burstReloads: span.reloads - startReloads,
    afterLongTasks: later.length,
    afterLongestMs: longest(later),
    afterReloads: after.reloads - span.reloads,
  };
}
