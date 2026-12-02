import { expect, type Page } from '@playwright/test';
import type { PageErd } from './idle';

/**
 * How long an outside change may take to show (FR-07): 3 seconds with the
 * watcher, 8 when the folder is scanned.
 */
export const LIMIT = { observer: 3_000, polling: 8_000 } as const;

/** The limit for the way the page watches now (`state().watch`). */
export async function changeLimit(page: Page): Promise<number> {
  const watch = await page.evaluate(
    () => (window as unknown as { __erd: PageErd }).__erd.state().watch,
  );
  return watch === 'polling' ? LIMIT.polling : LIMIT.observer;
}

/**
 * Polls `read` (run in the page) until it gives `expected`, within the
 * limit of FR-07 for the way the page watches. Not `whenIdle()`: a change
 * not yet seen by the watcher is no work the app knows of.
 */
export async function expectWithinLimit<T>(
  page: Page,
  read: () => T | Promise<T>,
  expected: T,
): Promise<void> {
  const timeout = await changeLimit(page);
  await expect
    .poll(() => page.evaluate(read), { timeout, intervals: [100] })
    .toEqual(expected);
}
