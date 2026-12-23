import { expect, test, type Page } from '@playwright/test';
import { openArea, openExample } from './support/canvas';
import { exampleText } from './support/example';
import { idleState, whenIdle } from './support/idle';
import { toNumbers, writeOpfsFiles } from './support/opfs';
import { expectWithinLimit } from './support/poll';

const write = (page: Page, path: string, text: string) =>
  writeOpfsFiles(page, 'example-shop', { [path]: toNumbers(text) });

type ErdWindow = {
  __erd: { state(): { status: string; issues: { errors: number } } };
};
const errors = () =>
  (window as unknown as ErdWindow).__erd.state().issues.errors;
const someErrors = () =>
  (window as unknown as ErdWindow).__erd.state().issues.errors > 0;
const status = () => (window as unknown as ErdWindow).__erd.state().status;

test.describe('AC-22 깨진 모델', () => {
  test('AC-22: an entity file against the schema is left out, counted on the issues button and listed; fixed, it comes back', async ({
    page,
  }) => {
    await openExample(page);
    const tag = exampleText()['entities/tag.yaml'];
    await write(
      page,
      'entities/tag.yaml',
      tag.replace('name: 태그\n', 'name: 태그\nbogus: 1\n'),
    );
    // The schema error of tag.yaml, and the references to tag that now miss it.
    await expectWithinLimit(page, someErrors, true);
    await whenIdle(page);
    const state = await idleState(page);
    const counts = state.issues as { errors: number; warnings: number };
    expect(state.status).toBe('ready');
    await expect(page.getByTestId('entity-row-tag')).toHaveCount(0);
    await expect(page.getByTestId('entity-row-product')).toBeVisible();
    // The canvas draws the model without it: catalog has product, not tag.
    await openArea(page, 'catalog');
    await expect(page.getByTestId('node-product')).toBeVisible();
    await expect(page.getByTestId('node-tag')).toHaveCount(0);
    await expect(page.getByTestId('issues-button')).toHaveText(
      `오류 ${counts.errors} · 경고 ${counts.warnings}`,
    );
    await page.getByTestId('issues-button').click();
    await expect(page.getByTestId('panel-tab-issues')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    const line = page
      .getByTestId('issue-list')
      .locator('li', { hasText: 'entities/tag.yaml:3:1' });
    await expect(line).toHaveCount(1);
    await expect(line).toContainText('[schema]');
    await expect(line).toContainText('오류');
    // The issues tab lists as many error rows as the button counts.
    const rows = page.locator('li[data-testid^="issue-row-"]');
    await expect(
      rows.filter({
        has: page.locator('.issue-severity', { hasText: /^오류$/ }),
      }),
    ).toHaveCount(counts.errors);
    await expect(
      rows.filter({
        has: page.locator('.issue-severity', { hasText: /^경고$/ }),
      }),
    ).toHaveCount(counts.warnings);
    // 단계 5 리뷰 1회차: an error is marked in the danger text (as the top
    // bar's badge), a warning in the warning text; the words say which too.
    const marks = await rows.evaluateAll((items) =>
      items.map((item) => {
        const mark = item.querySelector('.issue-severity')!;
        return `${mark.textContent} ${getComputedStyle(mark).color}`;
      }),
    );
    expect(marks.length).toBe(counts.errors + counts.warnings);
    for (const mark of marks) {
      expect(['오류 rgb(193, 0, 7)', '경고 rgb(194, 65, 12)']).toContain(mark);
    }
    expect(marks).toContain('오류 rgb(193, 0, 7)');
    await write(page, 'entities/tag.yaml', tag);
    await expectWithinLimit(page, errors, 0);
    await expect(page.getByTestId('entity-row-tag')).toBeVisible();
    await expect(page.getByTestId('issue-empty')).toBeVisible();
    await expect(page.getByTestId('issues-button')).toHaveText('문제 없음');
  });

  test('AC-22: a broken model.yaml is "모델을 읽지 못했습니다" (F10 분석 5.3) in a card with the screen title (28/36 · 700); fixed, the model is back', async ({
    page,
  }) => {
    await openExample(page);
    const manifest = exampleText()['model.yaml'];
    await write(
      page,
      'model.yaml',
      manifest.replace('id: shop\n', 'id: [shop\n'),
    );
    await expectWithinLimit(page, status, 'model-error');
    await expect(page.getByTestId('screen-model-error')).toContainText(
      '모델을 읽지 못했습니다',
    );
    // 단계 5: the words are the screen title (appendix J, 28/36 · 700), in a card.
    expect(
      await page.getByTestId('screen-model-error').evaluate((screen) => {
        const card = getComputedStyle(screen.querySelector('.card')!);
        const title = getComputedStyle(screen.querySelector('.state-title')!);
        return [
          card.borderTopLeftRadius,
          card.backgroundColor,
          `${title.fontSize}/${title.lineHeight} ${title.fontWeight} ${title.letterSpacing}`,
        ];
      }),
    ).toEqual(['16px', 'rgb(255, 255, 255)', '28px/36px 700 -0.84px']);
    // At the narrowest window (a 360px canvas region) the card and its title stay inside.
    await page.setViewportSize({ width: 1024, height: 768 });
    // The right panel narrows after the resize (min(its width, window − 300 − 360 − 1)).
    await expect
      .poll(() =>
        page
          .getByTestId('screen-model-error')
          .evaluate((screen) =>
            Math.round(screen.getBoundingClientRect().width),
          ),
      )
      .toBe(360);
    expect(
      await page.getByTestId('screen-model-error').evaluate((screen) => {
        const region = screen.getBoundingClientRect();
        const card = screen.querySelector('.card')!;
        const title = screen.querySelector<HTMLElement>('.state-title')!;
        const box = card.getBoundingClientRect();
        const words = title.getBoundingClientRect();
        return {
          region: Math.round(region.width),
          card:
            box.left >= region.left - 0.5 && box.right <= region.right + 0.5,
          title:
            title.scrollWidth <= title.clientWidth &&
            words.left >= box.left &&
            words.right <= box.right,
          // 단계 5 리뷰 2회차: a Korean word does not break in its middle.
          wordBreak: getComputedStyle(title).wordBreak,
        };
      }),
    ).toEqual({ region: 360, card: true, title: true, wordBreak: 'keep-all' });
    await expect(page.getByTestId('screen-model-error')).toContainText(
      'model.yaml',
    );
    await write(page, 'model.yaml', manifest);
    await expectWithinLimit(page, status, 'ready');
    await expect(page.getByTestId('screen-model-error')).toHaveCount(0);
    await expect(page.getByTestId('canvas')).toBeVisible();
  });
});
