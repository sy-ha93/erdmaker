import type { Page } from '@playwright/test';

/** `window.__erd` as a page script sees it (appendix F); only what the tests call. */
export interface PageErd {
  state(): {
    status: string;
    folder: { kind: string; name: string } | null;
    model: string | null;
    revision: number;
    reloads: number;
    watch: string;
    /** The edit session (F10 appendix F). */
    edit: {
      permission: string;
      save: string;
      pending: boolean;
      canUndo: boolean;
      canRedo: boolean;
    };
    [key: string]: unknown;
  };
  whenIdle(): Promise<void>;
  openOpfsFolder(name: string): Promise<void>;
}

/** Waits until the app has `window.__erd`. */
export async function erdReady(page: Page): Promise<void> {
  await page.waitForFunction(() => '__erd' in window);
}

/** Waits for `__erd.whenIdle()` (FR-18). */
export async function whenIdle(page: Page): Promise<void> {
  await erdReady(page);
  await page.evaluate(() =>
    (window as unknown as { __erd: PageErd }).__erd.whenIdle(),
  );
}

/** `__erd.state()` once the app is idle. */
export async function idleState(
  page: Page,
): Promise<ReturnType<PageErd['state']>> {
  await whenIdle(page);
  return page.evaluate(() =>
    (window as unknown as { __erd: PageErd }).__erd.state(),
  );
}
