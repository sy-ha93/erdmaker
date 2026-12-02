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
    const rows = page.locator('[data-testid^="issue-row-"]');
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
    await write(page, 'entities/tag.yaml', tag);
    await expectWithinLimit(page, errors, 0);
    await expect(page.getByTestId('entity-row-tag')).toBeVisible();
    await expect(page.getByTestId('issue-empty')).toBeVisible();
    await expect(page.getByTestId('issues-button')).toHaveText('문제 없음');
  });

  test('AC-22: a broken model.yaml is "모델을 읽지 못했다"; fixed, the model is back', async ({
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
      '모델을 읽지 못했다',
    );
    await expect(page.getByTestId('screen-model-error')).toContainText(
      'model.yaml',
    );
    await write(page, 'model.yaml', manifest);
    await expectWithinLimit(page, status, 'ready');
    await expect(page.getByTestId('screen-model-error')).toHaveCount(0);
    await expect(page.getByTestId('canvas')).toBeVisible();
  });
});
