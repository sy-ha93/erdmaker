import { expect, test } from '@playwright/test';
import { exampleText, openOpfsText, under } from './support/example';
import { erdReady, idleState, whenIdle } from './support/idle';

test.describe('AC-02 모델마다의 기억', () => {
  test('AC-02: each model’s tabs, open tab, names and level come back from IndexedDB', async ({
    page,
  }) => {
    await page.goto('/');
    await openOpfsText(page, 'project', {
      ...under('a', exampleText()),
      ...under('b', exampleText()),
    });
    let state = await idleState(page);
    expect(state.model).toBe('a');

    await page.getByTestId('tree-area-sales').click();
    await page.getByTestId('names-physical').click();
    await page.getByTestId('level-key').click();
    await whenIdle(page);
    await page.getByTestId('model-select').selectOption('b');
    await expect.poll(async () => (await idleState(page)).model).toBe('b');
    await page.getByTestId('tree-area-party').click();
    await page.getByTestId('model-select').selectOption('a');
    await expect.poll(async () => (await idleState(page)).model).toBe('a');
    await idleState(page);

    // A new page with no address: the memory.
    await page.goto('about:blank');
    await page.goto('/');
    await erdReady(page);
    state = await idleState(page);
    expect(state.folder).toEqual({ kind: 'opfs', name: 'project' });
    expect(state).toMatchObject({
      model: 'a',
      tabs: ['catalog', 'sales'],
      activeTab: 'sales',
      names: 'physical',
      level: 'key',
    });
    await expect(page.getByTestId('names-physical')).toHaveAttribute(
      'aria-checked',
      'true',
    );

    await page.getByTestId('model-select').selectOption('b');
    await expect.poll(async () => (await idleState(page)).model).toBe('b');
    state = await idleState(page);
    expect(state).toMatchObject({
      tabs: ['catalog', 'party'],
      activeTab: 'party',
      names: 'logical',
      level: 'attribute',
    });
  });
});
