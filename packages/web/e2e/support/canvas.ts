import { expect, type Page } from '@playwright/test';
import { erdReady, idleState, whenIdle } from './idle';

/** `__erd.view()` as a page script sees it (appendix F). */
export interface PageView {
  tab: string | null;
  nodes: {
    id: string;
    kind: 'entity' | 'ghost' | 'subtype';
    x: number;
    y: number;
    width: number;
    height: number;
    title: string;
    rows: { id: string; key: string; name: string; type: string }[];
  }[];
  edges: {
    id: string;
    kind: string;
    parent: string;
    child: string;
    dashed: boolean;
    points: { x: number; y: number }[];
  }[];
}

/** `__erd.view()` once the app is idle. */
export async function idleView(page: Page): Promise<PageView> {
  await whenIdle(page);
  return page.evaluate(() =>
    (window as unknown as { __erd: { view(): PageView } }).__erd.view(),
  );
}

/** Opens the page and the example ("예제 모델 열기"), and waits until it is shown. */
export async function openExample(page: Page, hash = ''): Promise<void> {
  await page.goto(`/${hash}`);
  await erdReady(page);
  await page.getByTestId('open-example').click();
  await expect.poll(async () => (await idleState(page)).status).toBe('ready');
}

/** Opens tab `area` from the tree and waits until the app is idle. */
export async function openArea(page: Page, area: string): Promise<void> {
  await page.getByTestId(`tree-area-${area}`).click();
  await expect.poll(async () => (await idleState(page)).activeTab).toBe(area);
}

/** Presses a zoom button `times` times, the app idle after each. */
export async function zoom(
  page: Page,
  button: 'zoom-in' | 'zoom-out',
  times: number,
): Promise<void> {
  for (let k = 0; k < times; k += 1) {
    await page.getByTestId(button).click();
    await whenIdle(page);
  }
}

/** Zooms out until `state().tier` is `tier`; gives the zoom reached. */
export async function zoomOutTo(
  page: Page,
  tier: 'head' | 'box',
): Promise<number> {
  for (let k = 0; k < 40; k += 1) {
    const state = await idleState(page);
    if (state.tier === tier) return state.zoom as number;
    await page.getByTestId('zoom-out').click();
  }
  throw new Error(`The canvas never reached tier ${tier}`);
}

/** How many `<path>`s the `<g>` of `testId` holds. */
export const pathCount = (page: Page, testId: string): Promise<number> =>
  page.getByTestId(testId).locator('path').count();

/** Whether two client rectangles overlap. */
export const meets = (
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): boolean =>
  a.x <= b.x + b.width &&
  b.x <= a.x + a.width &&
  a.y <= b.y + b.height &&
  b.y <= a.y + a.height;
