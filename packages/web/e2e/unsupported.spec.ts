import { expect, test } from '@playwright/test';

test.describe('AC-16 안내 화면', () => {
  test('AC-16: without the folder picker the page shows only the notice, with no button', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      // Defined on the prototype in Chromium; removed from both to be sure.
      const host = window as unknown as Record<string, unknown>;
      delete (Window.prototype as unknown as Record<string, unknown>)
        .showDirectoryPicker;
      delete host.showDirectoryPicker;
    });
    await page.goto('/');
    await expect(page.getByTestId('screen-unsupported')).toBeVisible();
    await expect(page.getByTestId('screen-start')).toHaveCount(0);
    await expect(page.locator('button')).toHaveCount(0);
  });

  test('with the folder picker the start screen shows instead', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByTestId('screen-start')).toBeVisible();
    await expect(page.getByTestId('screen-unsupported')).toHaveCount(0);
    await expect(page.getByTestId('open-folder')).toBeVisible();
    await expect(page.getByTestId('open-example')).toBeVisible();
  });
});
