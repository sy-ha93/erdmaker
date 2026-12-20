import { expect, type Page } from '@playwright/test';
import type { PageErd } from './idle';

/**
 * How long an outside change may take to show (FR-07): 3 seconds with the
 * watcher, 8 when the folder is scanned.
 */
export const LIMIT = { observer: 3_000, polling: 8_000 } as const;

/** The clock `sampleWithin` reads and sleeps by; a test gives a fake one. */
export interface SampleClock {
  /** Milliseconds, monotonic. */
  now(): number;
  sleep(ms: number): Promise<void>;
}

/** The process's monotonic clock: take `since` from it. */
export const systemClock: SampleClock = {
  now: () => performance.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/** What `sampleWithin` waits for, and how long. */
export interface SampleWithin<T> {
  /** `clock.now()` just before the outside change. */
  since: number;
  limit: number;
  done: (now: T) => boolean;
  /** Asserted on every sample on the way. */
  each?: (now: T) => void;
  clock?: SampleClock;
}

/**
 * Takes a sample every 100 ms until `done` holds, asserting `each` on every
 * sample on the way. The deadline runs from `since`, not from the call, and
 * is checked on the time each sample is received, before `done`: a sample
 * received more than `limit` ms after `since` fails even when it is the one
 * awaited (FR-07: seen within the limit).
 */
export async function sampleWithin<T>(
  take: () => Promise<T>,
  { since, limit, done, each = () => {}, clock = systemClock }: SampleWithin<T>,
): Promise<T> {
  for (;;) {
    const now = await take();
    const elapsed = clock.now() - since;
    each(now);
    if (elapsed > limit) {
      throw new Error(
        `Not seen within ${limit} ms (sample at ${Math.round(elapsed)} ms): ${JSON.stringify(now)}`,
      );
    }
    if (done(now)) return now;
    await clock.sleep(100);
  }
}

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

/**
 * Waits, within the limit of FR-07, for the one reload that follows once
 * watching holds (the observer registered or the first scan done), then for
 * idle. `whenIdle()` alone does not wait for it: watching is future work
 * (FR-18, appendix I.1). A test that counts reloads from here starts after it.
 */
export async function watchHeld(page: Page): Promise<void> {
  const timeout = await changeLimit(page);
  await expect
    .poll(
      () =>
        page.evaluate(
          () => (window as unknown as { __erd: PageErd }).__erd.state().reloads,
        ),
      { timeout, intervals: [100] },
    )
    .toBeGreaterThanOrEqual(1);
  await page.evaluate(() =>
    (window as unknown as { __erd: PageErd }).__erd.whenIdle(),
  );
}
