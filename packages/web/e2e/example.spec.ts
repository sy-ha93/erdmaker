import { expect, test } from '@playwright/test';
import { idleView, openArea, openExample } from './support/canvas';
import { exampleText } from './support/example';
import { idleState, type PageErd } from './support/idle';

type Erd = PageErd & {
  model(): {
    manifest?: { data: { id: string } };
    layouts: { data: { subjectArea?: string } }[];
  } | null;
  issues(): unknown[];
};

const erd = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    const api = (window as unknown as { __erd: Erd }).__erd;
    const model = api.model();
    return {
      id: model?.manifest?.data.id,
      layouts: model?.layouts.length,
      issues: api.issues().length,
    };
  });

test.describe('AC-01 예제 열기', () => {
  test('AC-01: the example opens: shop, three areas, two layouts, no issue, the sales boxes and lines of appendix E.4, the party grid', async ({
    page,
  }) => {
    await openExample(page);
    const state = await idleState(page);
    expect(state.model).toBe('');
    expect(state.folder).toEqual({ kind: 'opfs', name: 'example-shop' });
    expect(state.issues).toEqual({ errors: 0, warnings: 0 });
    expect(await erd(page)).toEqual({ id: 'shop', layouts: 2, issues: 0 });
    for (const area of ['catalog', 'party', 'sales']) {
      await expect(page.getByTestId(`tree-area-${area}`)).toBeVisible();
    }

    await openArea(page, 'sales');
    const sales = await idleView(page);
    const layout = JSON.parse(exampleText()['layouts/sales.json']) as {
      nodes: Record<string, { x: number; y: number }>;
    };
    const boxes = sales.nodes.filter((node) => node.kind === 'entity');
    expect(boxes.map((node) => node.id)).toEqual(
      Object.keys(layout.nodes).sort(),
    );
    for (const node of boxes) {
      expect({ x: node.x, y: node.y }).toEqual({
        x: layout.nodes[node.id].x,
        y: layout.nodes[node.id].y,
      });
    }
    expect(boxes.find((node) => node.id === 'order')?.width).toBe(240);
    const edge = (id: string) => sales.edges.find((item) => item.id === id);
    expect(edge('order_bills_to')?.points).toEqual([
      { x: 236, y: 380 },
      { x: 520, y: 380 },
      { x: 520, y: 217 },
    ]);
    expect(edge('order_ships_to')?.points).toEqual([
      { x: 236, y: 406 },
      { x: 308, y: 406 },
      { x: 308, y: 158 },
      { x: 380, y: 158 },
    ]);
    // What the canvas draws is that view.
    await expect(page.getByTestId('node-order')).toBeVisible();

    await openArea(page, 'party');
    const party = await idleView(page);
    const at = (id: string) => {
      const node = party.nodes.find((item) => item.id === id)!;
      return { x: node.x, y: node.y, height: node.height };
    };
    const y2 =
      40 + Math.max(at('address').height, at('corporate_customer').height) + 80;
    expect(
      [
        at('address'),
        at('corporate_customer'),
        at('customer'),
        at('personal_customer'),
      ].map(({ x, y }) => ({ x, y })),
    ).toEqual([
      { x: 40, y: 40 },
      { x: 380, y: 40 },
      { x: 40, y: y2 },
      { x: 380, y: y2 },
    ]);
  });

  test('AC-01: one erd:model-loaded and then one erd:canvas-ready (P-02)', async ({
    page,
  }) => {
    await openExample(page);
    await idleState(page);
    const marks = await page.evaluate(() =>
      ['erd:model-loaded', 'erd:canvas-ready'].map((name) =>
        performance.getEntriesByName(name).map((entry) => entry.startTime),
      ),
    );
    expect(marks[0]).toHaveLength(1);
    expect(marks[1]).toHaveLength(1);
    expect(marks[1][0]).toBeGreaterThanOrEqual(marks[0][0]);
    // Another tab draws no new first screen.
    await openArea(page, 'sales');
    const after = await page.evaluate(
      () => performance.getEntriesByName('erd:canvas-ready').length,
    );
    expect(after).toBe(1);
  });
});
