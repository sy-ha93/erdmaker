import { expect, test, type Page } from '@playwright/test';
import { bigModel } from './support/big';
import { idleView, openExample } from './support/canvas';
import { openOpfsText } from './support/example';
import { idleState, whenIdle } from './support/idle';

/** Each entity's schema, from the entity files' `physical.schema`. */
function schemasOf(files: Record<string, string>): Map<string, string> {
  const schemas = new Map<string, string>();
  for (const [path, text] of Object.entries(files)) {
    if (!path.startsWith('entities/')) continue;
    const id = /^id: (\S+)$/m.exec(text)![1];
    schemas.set(id, /^ {2}schema: (\S+)$/m.exec(text)![1]);
  }
  return schemas;
}

/** The entity ids of the list's rows. */
const listed = (page: Page) =>
  page
    .getByTestId('entity-list')
    .locator('[data-testid^="entity-row-"]')
    .evaluateAll((elements) =>
      elements.map((element) =>
        element.getAttribute('data-testid')!.slice('entity-row-'.length),
      ),
    );

/** The entity ids of the search's entity hits. */
const found = (page: Page) =>
  page
    .getByTestId('search-results')
    .locator('[data-testid^="search-result-entity-"]')
    .evaluateAll((elements) =>
      elements.map((element) =>
        element
          .getAttribute('data-testid')!
          .slice('search-result-entity-'.length),
      ),
    );

test.describe('AC-04 스키마 필터', () => {
  test('AC-04: in the two-schema model one schema leaves its entities alone in the list, the search and view(); all schemas brings back the start', async ({
    page,
  }) => {
    const files = bigModel(2);
    const schemas = schemasOf(files);
    const names = [...new Set(schemas.values())].sort();
    expect(names).toEqual(['app', 'ref']);
    await page.goto('/');
    await openOpfsText(page, 'big2', files);
    await expect.poll(async () => (await idleState(page)).status).toBe('ready');
    await page.getByTestId('tree-all').click();
    await whenIdle(page);
    const start = await idleView(page);
    expect(start.nodes.filter((node) => node.kind === 'entity')).toHaveLength(
      363,
    );
    expect(await listed(page)).toHaveLength(363);

    const filter = page.getByTestId('schema-filter');
    await filter.selectOption({ label: 'ref' });
    await whenIdle(page);
    const view = await idleView(page);
    const drawn = view.nodes.filter((node) => node.kind !== 'subtype');
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn.length).toBeLessThan(363);
    for (const node of drawn) expect(schemas.get(node.id)).toBe('ref');
    const shown = new Set(drawn.map((node) => node.id));
    for (const edge of view.edges) {
      expect(shown.has(edge.parent)).toBe(true);
      expect(shown.has(edge.child)).toBe(true);
    }
    const rows = await listed(page);
    expect(rows.length).toBe(
      [...schemas.values()].filter((schema) => schema === 'ref').length,
    );
    for (const id of rows) expect(schemas.get(id)).toBe('ref');

    await page.getByTestId('search-input').fill('코드');
    await whenIdle(page);
    const hits = await found(page);
    expect(hits.length).toBeGreaterThan(0);
    for (const id of hits) expect(schemas.get(id)).toBe('ref');
    await page.getByTestId('search-clear').click();

    await filter.selectOption({ label: '전체 스키마' });
    await whenIdle(page);
    expect(await idleView(page)).toEqual(start);
    expect(await listed(page)).toHaveLength(363);
  });

  test('AC-04: the example has no schema, so no filter', async ({ page }) => {
    await openExample(page);
    await expect(page.getByTestId('left-panel')).toBeVisible();
    await expect(page.getByTestId('schema-filter')).toHaveCount(0);
  });
});
