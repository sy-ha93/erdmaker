import { expect, test } from '@playwright/test';
import { idleView, openExample } from './support/canvas';
import { whenIdle } from './support/idle';

test.describe('사용자 관점 검수 (docs/specs/user-review.md)', () => {
  test('FR-08: the legend hides the other areas’ entities, and shows them again', async ({
    page,
  }) => {
    await openExample(page);
    await page.evaluate(() => {
      location.hash = '#/m/./area/sales';
    });
    await whenIdle(page);
    const ghosts = async () =>
      (await idleView(page)).nodes.filter(({ kind }) => kind === 'ghost')
        .length;
    const before = await ghosts();
    expect(before).toBeGreaterThan(0);
    await page.getByTestId('toggle-outside').click();
    await expect.poll(ghosts).toBe(0);
    await page.getByTestId('toggle-outside').click();
    await expect.poll(ghosts).toBe(before);
  });

  test('FR-08: the example opens with every box of its first tab in sight (U-23)', async ({
    page,
  }) => {
    await openExample(page);
    await whenIdle(page);
    await page.screenshot({ path: test.info().outputPath('first.png') });
    const canvas = (await page.locator('.react-flow').boundingBox())!;
    const boxes = page.locator('.react-flow__node');
    expect(await boxes.count()).toBeGreaterThan(0);
    for (const box of await boxes.all()) {
      const at = (await box.boundingBox())!;
      expect(at.x).toBeGreaterThanOrEqual(canvas.x);
      expect(at.x + at.width).toBeLessThanOrEqual(canvas.x + canvas.width);
      expect(at.y).toBeGreaterThanOrEqual(canvas.y);
      expect(at.y + at.height).toBeLessThanOrEqual(canvas.y + canvas.height);
    }
  });
});
