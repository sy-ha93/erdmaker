import type { Page } from '@playwright/test';

/**
 * Drags the real paths `paths` (folders or files on this computer) onto the
 * page at (x, y) and drops them, through CDP (`Input.dispatchDragEvent` with
 * `files`). The page receives them as a drop from the desktop would be.
 */
export async function dropPaths(
  page: Page,
  paths: string[],
  at: { x: number; y: number } = { x: 200, y: 200 },
): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  const data = { items: [], files: paths, dragOperationsMask: 1 };
  for (const type of ['dragEnter', 'dragOver', 'drop'] as const) {
    await cdp.send('Input.dispatchDragEvent', { type, ...at, data });
  }
  await cdp.detach();
}
