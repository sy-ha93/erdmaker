import { expect, test, type Page } from '@playwright/test';
import {
  idleView,
  meets,
  openArea,
  openExample,
  type PageView,
} from './support/canvas';
import { EXAMPLE } from './support/example';
import { fileChanges, opfsHex, opfsTexts } from './support/files';
import { idleState, whenIdle } from './support/idle';

/** F12: 자동 배치 with the built worker, and boxes moved by the arrow keys. */

const boxes = (view: PageView) =>
  view.nodes.filter((node) => node.kind === 'entity');

function overlapping(view: PageView): string[] {
  const all = boxes(view);
  return all.flatMap((a, k) =>
    all.slice(k + 1).flatMap((b) => (meets(a, b) ? [`${a.id} ${b.id}`] : [])),
  );
}

async function autoLayout(page: Page) {
  const button = page.getByTestId('auto-layout');
  await button.click();
  await expect(button).toHaveText('자동 배치');
  await whenIdle(page);
}

test('sales: every box placed without overlap in one file, all in view; one undo gives the bytes back', async ({
  page,
}) => {
  await openExample(page);
  await openArea(page, 'sales');
  const before = await opfsHex(page, EXAMPLE);
  await autoLayout(page);

  const view = await idleView(page);
  expect(overlapping(view)).toEqual([]);
  expect(fileChanges(before, await opfsHex(page, EXAMPLE))).toEqual({
    added: [],
    removed: [],
    changed: ['layouts/sales.json'],
  });
  const layout = JSON.parse(
    (await opfsTexts(page, EXAMPLE))['layouts/sales.json'],
  ) as { nodes: Record<string, object>; edges?: object };
  expect(Object.keys(layout.nodes).sort()).toEqual(
    boxes(view)
      .map(({ id }) => id)
      .sort(),
  );
  expect(layout.edges).toBeUndefined();

  const canvas = (await page.getByTestId('canvas').boundingBox())!;
  for (const { id } of boxes(view)) {
    const at = (await page.getByTestId(`node-${id}`).boundingBox())!;
    expect(at.x, id).toBeGreaterThanOrEqual(canvas.x);
    expect(at.x + at.width, id).toBeLessThanOrEqual(canvas.x + canvas.width);
    expect(at.y, id).toBeGreaterThanOrEqual(canvas.y);
    expect(at.y + at.height, id).toBeLessThanOrEqual(canvas.y + canvas.height);
  }

  await page.getByTestId('undo').click();
  await whenIdle(page);
  expect(await opfsHex(page, EXAMPLE)).toEqual(before);
});

test('the whole model and an area without a layout each get their own file', async ({
  page,
}) => {
  await openExample(page);
  const before = await opfsHex(page, EXAMPLE);
  await openArea(page, 'party');
  await autoLayout(page);
  expect(overlapping(await idleView(page))).toEqual([]);
  await page.getByTestId('tree-all').click();
  await expect.poll(async () => (await idleState(page)).activeTab).toBe('*');
  await autoLayout(page);
  expect(overlapping(await idleView(page))).toEqual([]);
  expect(fileChanges(before, await opfsHex(page, EXAMPLE))).toEqual({
    added: ['layouts/_model.json', 'layouts/party.json'],
    removed: [],
    changed: [],
  });
});

test('arrow keys move the focused box by 20, with Shift by 100, one command per press', async ({
  page,
}) => {
  await openExample(page);
  await openArea(page, 'sales');
  const at = async () =>
    boxes(await idleView(page)).find(({ id }) => id === 'customer')!;
  const start = await at();
  await page.getByTestId('node-customer').click();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');
  const moved = await at();
  expect({ x: moved.x, y: moved.y }).toEqual({
    x: start.x + 20,
    y: start.y + 100,
  });
  await page.keyboard.press('Control+z');
  const back = await at();
  expect({ x: back.x, y: back.y }).toEqual({ x: start.x + 20, y: start.y });
});
