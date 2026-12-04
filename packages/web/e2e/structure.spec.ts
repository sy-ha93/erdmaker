import { expect, test, type Page } from '@playwright/test';
import { bigModel } from './support/big';
import { idleView, meets, openExample } from './support/canvas';
import { openOpfsText } from './support/example';
import { erdReady, idleState } from './support/idle';
import { farEnd, loopOnly, turnOnly } from './support/scenes';

test.use({ viewport: { width: 1920, height: 1080 } });

/** Opens `files` from OPFS folder `folder`, then the page again at `hash`. */
async function openAt(
  page: Page,
  folder: string,
  files: Record<string, string>,
  hash: string,
): Promise<void> {
  await page.goto('/');
  await openOpfsText(page, folder, files);
  await expect.poll(async () => (await idleState(page)).status).toBe('ready');
  await page.goto('about:blank');
  await page.goto(`/${hash}`);
  await erdReady(page);
  await expect
    .poll(async () => (await idleState(page)).status, { timeout: 30_000 })
    .toBe('ready');
}

/** The 363-table model at zoom 1 around `acct_addr`, in the whole-model tab. */
async function openBig(page: Page): Promise<void> {
  await openAt(page, 'big', bigModel(), '#/m/./all/table/acct_addr');
  const state = await idleState(page);
  expect(state.activeTab).toBe('*');
  expect(state.zoom).toBe(1);
}

/** Presses zoom-out `times` times and gives the zoom reached. */
async function zoomOut(page: Page, times: number): Promise<number> {
  for (let k = 0; k < times; k += 1) {
    await page.getByTestId('zoom-out').click();
  }
  return (await idleState(page)).zoom as number;
}

/** The canvas's client rectangle. */
const canvasRect = async (page: Page) =>
  (await page.getByTestId('canvas').boundingBox())!;

/** The client rectangle of the `<g>` of `testId`, or null when not in the DOM. */
const lineRect = (page: Page, testId: string) =>
  page.evaluate((id) => {
    const element = document.querySelector(`[data-testid="${id}"]`);
    if (element === null) return null;
    const rect = element.getBoundingClientRect();
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  }, testId);

test.describe('AC-14 구조', () => {
  test('AC-14 (가): every dashed path is one segment, M then L once', async ({
    page,
  }) => {
    await openBig(page);
    const dashed = await page
      .locator('[data-testid="relationships"] path[stroke-dasharray]')
      .evaluateAll((elements) =>
        elements.map((element) => element.getAttribute('d') ?? ''),
      );
    expect(dashed.length).toBeGreaterThan(0);
    for (const d of dashed) {
      expect(d).toMatch(/^M-?\d+ -?\d+L-?\d+ -?\d+$/);
    }
  });

  test('AC-14 (나): at zoom 0.4 no attribute rows and no end marks; at 0.2 no text in the boxes', async ({
    page,
  }) => {
    await openBig(page);
    expect(await zoomOut(page, 5)).toBeCloseTo(0.4, 2);
    expect((await idleState(page)).tier).toBe('head');
    expect(await page.locator('.react-flow__node').count()).toBeGreaterThan(0);
    await expect(page.locator('[data-testid*="-attr-"]')).toHaveCount(0);
    await expect(page.locator('.edge-mark')).toHaveCount(0);
    expect(await zoomOut(page, 4)).toBeCloseTo(0.2, 1);
    expect((await idleState(page)).tier).toBe('box');
    const texts = await page
      .locator('.react-flow__node')
      .evaluateAll((elements) =>
        elements.map((element) => element.textContent ?? ''),
      );
    expect(texts.length).toBeGreaterThan(0);
    expect(texts.filter((text) => text !== '')).toEqual([]);
  });

  test('AC-14 (다): at zoom 1 fewer boxes than 363 and fewer line groups than relationships are in the DOM', async ({
    page,
  }) => {
    await openBig(page);
    const view = await idleView(page);
    const relationships = view.edges.filter(
      (edge) => edge.kind !== 'subtype',
    ).length;
    expect(view.nodes.filter((node) => node.kind === 'entity')).toHaveLength(
      363,
    );
    const boxes = await page.locator('.react-flow__node').count();
    const groups = await page
      .getByTestId('relationships')
      .locator('[data-testid^="edge-"]')
      .count();
    expect(boxes).toBeGreaterThan(0);
    expect(boxes).toBeLessThan(363);
    expect(groups).toBeGreaterThan(0);
    expect(groups).toBeLessThan(relationships);
  });

  test('AC-14 (라): the boxes in view() keep their size through the tiers', async ({
    page,
  }) => {
    await openBig(page);
    const sizes = async () =>
      (await idleView(page)).nodes.map(({ id, width, height }) => ({
        id,
        width,
        height,
      }));
    const full = await sizes();
    await zoomOut(page, 5);
    expect((await idleState(page)).tier).toBe('head');
    expect(await sizes()).toEqual(full);
    await zoomOut(page, 4);
    expect((await idleState(page)).tier).toBe('box');
    expect(await sizes()).toEqual(full);
  });

  test('AC-14 (마): lines with both ends off screen are drawn and meet the screen (appendix E.7)', async ({
    page,
  }) => {
    await openExample(page);
    const { width } = await canvasRect(page);
    const camera = '#/m/./area/s/table/camera';

    // (a) only the line's turn is on screen.
    await openAt(page, 'scene-a', turnOnly(width), camera);
    await expect(page.getByTestId('node-camera')).toHaveCount(1);
    await expect(page.getByTestId('node-a')).toHaveCount(0);
    await expect(page.getByTestId('node-b')).toHaveCount(0);
    let rect = await lineRect(page, 'edge-a_b');
    expect(rect).not.toBeNull();
    expect(meets(rect!, await canvasRect(page))).toBe(true);

    // (b) a recursive loop of a box just off screen.
    await openAt(page, 'scene-b', loopOnly(width), camera);
    await expect(page.getByTestId('node-camera')).toHaveCount(1);
    await expect(page.getByTestId('node-r')).toHaveCount(0);
    rect = await lineRect(page, 'edge-r_r');
    expect(rect).not.toBeNull();
    expect(meets(rect!, await canvasRect(page))).toBe(true);

    // (c) one end very far.
    await openAt(page, 'scene-c', farEnd(), camera);
    await expect(page.getByTestId('node-a')).toHaveCount(1);
    await expect(page.getByTestId('node-c')).toHaveCount(0);
    await expect(page.getByTestId('node-d')).toHaveCount(0);
    for (const id of ['edge-a_c', 'edge-d_a']) {
      rect = await lineRect(page, id);
      expect(rect).not.toBeNull();
      expect(meets(rect!, await canvasRect(page))).toBe(true);
    }
  });
});
