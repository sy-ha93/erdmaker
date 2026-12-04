import { expect, test, type Page } from '@playwright/test';
import { openArea, openExample } from './support/canvas';
import { whenIdle } from './support/idle';

/** The heights of the elements matching `selector`. */
const heights = (page: Page, selector: string) =>
  page
    .locator(selector)
    .evaluateAll((elements) =>
      elements.map((element) => element.getBoundingClientRect().height),
    );

test.describe('AC-25 접근성', () => {
  test.beforeEach(async ({ page }) => {
    await openExample(page);
    await openArea(page, 'sales');
    await page.getByTestId('entity-row-order').click();
    await whenIdle(page);
  });

  test('AC-25: list rows, tabs and tree rows are 44px or more; buttons and inputs 36~40px', async ({
    page,
  }) => {
    for (const selector of [
      '[data-testid^="entity-row-"]',
      '[data-testid="tab-bar"] [role="tab"]',
      '[data-testid^="panel-tab-"]',
      '[role="treeitem"] > .tree-row',
      '[data-testid^="relationship-row-"]',
    ]) {
      const found = await heights(page, selector);
      expect(found.length, selector).toBeGreaterThan(0);
      for (const height of found)
        expect(height, selector).toBeGreaterThanOrEqual(44);
    }
    for (const selector of [
      '[data-testid="top-bar"] button',
      '[data-testid="search-input"]',
      '[data-testid="zoom-in"]',
    ]) {
      const found = await heights(page, selector);
      expect(found.length, selector).toBeGreaterThan(0);
      for (const height of found) {
        expect(height, selector).toBeGreaterThanOrEqual(36);
        expect(height, selector).toBeLessThanOrEqual(40);
      }
    }
  });

  test("the attribute table's 정의 column keeps 160px at the default 420px panel; the panel scrolls sideways instead", async ({
    page,
  }) => {
    const cells = await page
      .locator('[data-testid="attr-table"] tr > :last-child')
      .evaluateAll((elements) =>
        elements.map((element) => element.getBoundingClientRect().width),
      );
    expect(cells.length).toBeGreaterThan(1);
    for (const width of cells) expect(width).toBeGreaterThanOrEqual(160);
    const panelWidth = await page
      .getByTestId('right-panel')
      .evaluate((element) => element.clientWidth);
    expect(panelWidth).toBe(420);
  });

  test('AC-25: every place Tab reaches shows a 2px focus ring in the accent color', async ({
    page,
  }) => {
    const seen: string[] = [];
    const bare: string[] = [];
    for (let k = 0; k < 80; k += 1) {
      await page.keyboard.press('Tab');
      const focus = await page.evaluate(() => {
        const element = document.activeElement as HTMLElement | null;
        if (element === null || element === document.body) return null;
        const style = getComputedStyle(element);
        return {
          name:
            element.getAttribute('data-testid') ??
            `${element.tagName.toLowerCase()}.${element.className}`,
          ring:
            (style.outlineStyle !== 'none' &&
              parseFloat(style.outlineWidth) >= 2 &&
              style.outlineColor === 'rgb(56, 104, 233)') ||
            style.boxShadow.includes('rgb(56, 104, 233)'),
        };
      });
      if (focus === null) continue;
      if (seen.includes(focus.name)) continue;
      seen.push(focus.name);
      if (!focus.ring) bare.push(focus.name);
    }
    // The top bar, the left panel, the tab bar, the canvas and the right panel are all reached.
    for (const id of [
      'focus-search',
      'search-input',
      'tab-area-sales',
      'zoom-in',
      'panel-tab-attributes',
      'right-panel-resizer',
    ]) {
      expect(seen, id).toContain(id);
    }
    expect(bare).toEqual([]);
  });

  test('AC-25: icon-only buttons have an aria-label; the page is in Korean; the band region is there before any band', async ({
    page,
  }) => {
    // No band on the example: the status region is there, empty, ahead of one.
    await expect(page.locator('[role="status"]')).toHaveCount(1);
    await expect(page.locator('[role="status"] > *')).toHaveCount(0);
    await page.getByTestId('search-input').fill('주문');
    await whenIdle(page);
    const unnamed = await page.locator('button').evaluateAll((buttons) =>
      buttons
        .filter((button) => !/[\p{L}\p{N}]/u.test(button.textContent ?? ''))
        .filter((button) => (button.getAttribute('aria-label') ?? '') === '')
        .map((button) => button.outerHTML.slice(0, 120)),
    );
    expect(unnamed).toEqual([]);
    for (const id of [
      'zoom-in',
      'zoom-out',
      'search-clear',
      'tab-area-catalog-close',
    ]) {
      const label = await page.getByTestId(id).getAttribute('aria-label');
      expect(label, id).toBeTruthy();
    }
    await expect(page.locator('html')).toHaveAttribute('lang', 'ko');
  });
});
