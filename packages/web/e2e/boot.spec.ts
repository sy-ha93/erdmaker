import { expect, test } from '@playwright/test';

test.describe('빌드한 페이지', () => {
  test('serves the page with status 200 and a Korean document', async ({
    page,
  }) => {
    const response = await page.goto('/');
    expect(response?.status()).toBe(200);
    await expect(page.locator('html')).toHaveAttribute('lang', 'ko');
    await expect(page.locator('#root > *')).not.toHaveCount(0);
  });

  test('loads without console errors or page errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('/');
    await expect(page.locator('#root > *')).not.toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
