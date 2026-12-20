import type { Page } from '@playwright/test';

/** How many mouse moves a drag takes (F10 appendix G.2). */
export const DRAG_STEPS = 10;

/**
 * Drags the canvas box of `testId` (`node-<id>`) by `by` screen pixels with
 * the mouse (F10 FR-11, appendix G.2): down at the middle of its head, ten
 * moves, up. `whileDragging` runs before the button goes up. What the drag
 * did is for the test to read from the command log and the files
 * (`CLAUDE.md` 작업 방식), after `whenIdle()`.
 */
export async function dragNode(
  page: Page,
  testId: string,
  by: { x: number; y: number },
  whileDragging?: () => Promise<void>,
): Promise<void> {
  const head = await page
    .getByTestId(testId)
    .locator('.entity-head')
    .boundingBox();
  if (head === null) throw new Error(`No head drawn for ${testId}`);
  const start = { x: head.x + head.width / 2, y: head.y + head.height / 2 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + by.x, start.y + by.y, {
    steps: DRAG_STEPS,
  });
  await whileDragging?.();
  await page.mouse.up();
}
