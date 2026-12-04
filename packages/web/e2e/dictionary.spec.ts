import { expect, test } from '@playwright/test';
import { exampleText, openOpfsText, under } from './support/example';
import { idleState, type PageErd } from './support/idle';

/** The example as a model of a project whose dictionary sits beside it (appendix H5). */
function project(): Record<string, string> {
  const shop = exampleText();
  const model: Record<string, string> = {};
  for (const [path, text] of Object.entries(shop)) {
    if (path.startsWith('dictionary/')) continue;
    model[path] =
      path === 'model.yaml'
        ? text + ['dictionaries:', '  - ../dictionary', ''].join('\n')
        : text;
  }
  return {
    ...under('shop', model),
    'dictionary/standard.yaml': shop['dictionary/standard.yaml'],
  };
}

/** Only the files below `dir/`, as when that folder itself is opened. */
const inside = (files: Record<string, string>, dir: string) =>
  Object.fromEntries(
    Object.entries(files)
      .filter(([path]) => path.startsWith(`${dir}/`))
      .map(([path, text]) => [path.slice(dir.length + 1), text]),
  );

const dictionaries = (page: import('@playwright/test').Page) =>
  page.evaluate(
    () =>
      (
        window as unknown as {
          __erd: PageErd & { model(): { dictionaries: unknown[] } | null };
        }
      ).__erd.model()?.dictionaries.length,
  );

test.describe('AC-23 공용 사전', () => {
  test('AC-23: the model folder alone shows the dictionary band with the path as written', async ({
    page,
  }) => {
    await page.goto('/');
    await openOpfsText(page, 'shop-only', inside(project(), 'shop'));
    const state = await idleState(page);
    expect(state.status).toBe('ready');
    expect(state.notices).toEqual(['dictionary']);
    await expect(page.getByTestId('notice-dictionary')).toContainText(
      '이 모델은 폴더 밖의 사전(../dictionary)을 씁니다.',
    );
    await expect(page.getByTestId('notice-dictionary-action')).toBeVisible();
    expect(await dictionaries(page)).toBe(0);
  });

  test('AC-23: the project folder shows no band and the dictionary is read', async ({
    page,
  }) => {
    await page.goto('/');
    await openOpfsText(page, 'with-dictionary', project());
    const state = await idleState(page);
    expect(state.model).toBe('shop');
    expect(state.notices).toEqual([]);
    await expect(page.getByTestId('notice-dictionary')).toHaveCount(0);
    expect(await dictionaries(page)).toBeGreaterThan(0);
  });
});
