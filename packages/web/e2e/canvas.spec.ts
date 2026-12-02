import { expect, test, type Page } from '@playwright/test';
import {
  idleView,
  openArea,
  openExample,
  pathCount,
  zoomOutTo,
} from './support/canvas';
import { idleState, whenIdle } from './support/idle';

// Wide enough that the fitted sales tab is at tier full.
test.use({ viewport: { width: 1920, height: 1080 } });

/** The `d`s and dash arrays of the `<path>`s in the `<g>` of `testId`. */
const paths = (page: Page, testId: string) =>
  page
    .getByTestId(testId)
    .locator('path')
    .evaluateAll((elements) =>
      elements.map((element) => ({
        d: element.getAttribute('d') ?? '',
        dash: element.getAttribute('stroke-dasharray'),
      })),
    );

/** Whether a `d` is one segment: `M x yL x y`. */
const oneSegment = (d: string) => /^M-?\d+ -?\d+L-?\d+ -?\d+$/.test(d);

/** The `data-testid`s of the rows of box `entity`, in order. */
const rows = (page: Page, entity: string) =>
  page
    .getByTestId(`node-${entity}`)
    .locator('[data-testid^="node-"]')
    .evaluateAll((elements) =>
      elements.map((element) => element.getAttribute('data-testid')),
    );

/**
 * Every entity box, ghost and subtype symbol of the open tab lies inside the
 * canvas with more than 8px to each edge, and there is at least one ghost
 * where the tab has them.
 */
async function expectFitted(page: Page, where: string): Promise<void> {
  const canvas = (await page.getByTestId('canvas').boundingBox())!;
  const boxes = await page
    .locator(
      '[data-testid^="node-"].entity-box, [data-testid^="ghost-"], [data-testid^="subtype-"]:not([data-testid^="subtype-link-"])',
    )
    .evaluateAll((elements) =>
      elements.map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          id: element.getAttribute('data-testid'),
          left: rect.left,
          top: rect.top,
          right: rect.right,
          bottom: rect.bottom,
        };
      }),
    );
  expect(boxes.length, where).toBeGreaterThan(0);
  if (where.startsWith('sales')) {
    expect(
      boxes.filter((box) => box.id?.startsWith('ghost-')).length,
      where,
    ).toBe(4);
  }
  for (const box of boxes) {
    const at = `${where} ${box.id}`;
    expect(box.left - canvas.x, at).toBeGreaterThan(8);
    expect(box.top - canvas.y, at).toBeGreaterThan(8);
    expect(canvas.x + canvas.width - box.right, at).toBeGreaterThan(8);
    expect(canvas.y + canvas.height - box.bottom, at).toBeGreaterThan(8);
  }
}

test.describe('AC-18·AC-19·AC-20·AC-25 캔버스', () => {
  test.beforeEach(async ({ page }) => {
    await openExample(page);
  });

  test('AC-18: in sales, order_ships_to is dashed segments, one path each, and order_contains_item has no dash', async ({
    page,
  }) => {
    await openArea(page, 'sales');
    expect((await idleState(page)).tier).toBe('full');
    const ships = await paths(page, 'edge-order_ships_to');
    const dashed = ships.filter((path) => path.dash !== null);
    const view = await idleView(page);
    const segments =
      view.edges.find((edge) => edge.id === 'order_ships_to')!.points.length -
      1;
    expect(dashed).toHaveLength(segments);
    for (const path of dashed) {
      expect(path.dash).toBe('6 4');
      expect(oneSegment(path.d)).toBe(true);
    }
    // And one solid path of end marks.
    expect(ships.filter((path) => path.dash === null)).toHaveLength(1);
    const contains = await paths(page, 'edge-order_contains_item');
    expect(contains.length).toBeGreaterThan(0);
    expect(contains.every((path) => path.dash === null)).toBe(true);
  });

  test('AC-18: party has one subtype symbol and its three lines, the supertype’s and two members’', async ({
    page,
  }) => {
    await openArea(page, 'party');
    await expect(page.getByTestId('subtype-customer_type')).toBeVisible();
    const links = await page
      .getByTestId('relationships')
      .locator('[data-testid^="subtype-link-"]')
      .evaluateAll((elements) =>
        elements.map((element) => element.getAttribute('data-testid')).sort(),
      );
    expect(links).toEqual([
      'subtype-link-customer_type-corporate_customer',
      'subtype-link-customer_type-personal_customer',
      'subtype-link-customer_type-super',
    ]);
  });

  test('AC-18: catalog draws product_has_tag but not product_tag in logical names, the other way in physical', async ({
    page,
  }) => {
    await expect(page.getByTestId('node-product_tag')).toHaveCount(0);
    await expect(page.getByTestId('edge-product_has_tag')).toHaveCount(1);
    await page.getByTestId('names-physical').click();
    await whenIdle(page);
    await expect(page.getByTestId('node-product_tag')).toHaveCount(1);
    await expect(page.getByTestId('edge-product_has_tag')).toHaveCount(0);
  });

  test('AC-19: order’s rows by level, its head and rows by names', async ({
    page,
  }) => {
    await openArea(page, 'sales');
    const head = page.getByTestId('node-order').locator('.entity-head');
    await expect(head).toHaveText('주문');
    expect(await rows(page, 'order')).not.toContain(
      'node-order-attr-created_at',
    );
    expect(await rows(page, 'order')).toContain('node-order-attr-total_amt');
    await page.getByTestId('names-physical').click();
    await whenIdle(page);
    await expect(head).toHaveText('ORDERS');
    expect(await rows(page, 'order')).toContain('node-order-attr-created_at');
    expect(await rows(page, 'order')).not.toContain(
      'node-order-attr-total_amt',
    );
    await page.getByTestId('level-key').click();
    await whenIdle(page);
    expect(await rows(page, 'order')).toEqual([
      'node-order-attr-ord_no',
      'node-order-attr-cust_no',
      'node-order-attr-ship_addr_no',
      'node-order-attr-bill_addr_no',
    ]);
    await page.getByTestId('level-entity').click();
    await whenIdle(page);
    expect(await rows(page, 'order')).toEqual([]);
    await expect(head).toHaveText('ORDERS');
  });

  test('AC-20: sales has the four ghosts; clicking one selects it; the whole model has none', async ({
    page,
  }) => {
    await openArea(page, 'sales');
    const ghosts = () =>
      page
        .locator('[data-testid^="ghost-"]')
        .evaluateAll((elements) =>
          elements.map((element) => element.getAttribute('data-testid')).sort(),
        );
    expect(await ghosts()).toEqual([
      'ghost-category',
      'ghost-corporate_customer',
      'ghost-personal_customer',
      'ghost-tag',
    ]);
    await page.getByTestId('ghost-category').click();
    await expect
      .poll(async () => (await idleState(page)).selection)
      .toEqual({ entity: 'category' });
    await expect(page.getByTestId('ghost-category')).toHaveAttribute(
      'data-selected',
      'true',
    );
    await page.getByTestId('names-physical').click();
    await whenIdle(page);
    expect(await ghosts()).toEqual([
      'ghost-category',
      'ghost-corporate_customer',
      'ghost-personal_customer',
      'ghost-product_tag',
    ]);
    await page.getByTestId('tree-all').click();
    await whenIdle(page);
    expect((await idleState(page)).activeTab).toBe('*');
    expect(await ghosts()).toEqual([]);
  });

  test('AC-20: a ghost chosen in sales shows its area link, which opens that area with it chosen', async ({
    page,
  }) => {
    await openArea(page, 'sales');
    await page.getByTestId('ghost-category').click();
    await whenIdle(page);
    await expect(page.getByTestId('entity-header')).toContainText('카테고리');
    await page.getByTestId('entity-area-link-catalog').click();
    await expect
      .poll(async () => {
        const state = await idleState(page);
        return [state.activeTab, state.selection];
      })
      .toEqual(['catalog', { entity: 'category' }]);
    await expect(page.getByTestId('tab-area-catalog')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(page.getByTestId('node-category')).toHaveAttribute(
      'data-selected',
      'true',
    );
  });

  test('AC-25: the canvas parts are there, and clicking a box selects it, the background lets go', async ({
    page,
  }) => {
    await openArea(page, 'sales');
    for (const id of [
      'tab-bar',
      'tab-area-sales',
      'canvas',
      'relationships',
      'minimap',
      'zoom-in',
      'zoom-out',
      'legend',
      'legend-toggle',
    ]) {
      await expect(page.getByTestId(id)).toHaveCount(1);
    }
    await expect(page.getByTestId('zoom-in')).toHaveAttribute(
      'aria-label',
      '확대',
    );
    await expect(page.getByTestId('zoom-out')).toHaveAttribute(
      'aria-label',
      '축소',
    );
    await expect(page.getByTestId('canvas')).toHaveAttribute(
      'data-tier',
      'full',
    );
    await expect(page.getByTestId('node-order-attr-ord_no')).toHaveCount(1);
    const toggle = page.getByTestId('legend-toggle');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByTestId('legend')).toContainText('비식별');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByTestId('legend')).not.toContainText('비식별');

    await page.getByTestId('node-order').click();
    await expect
      .poll(async () => (await idleState(page)).selection)
      .toEqual({ entity: 'order' });
    await expect(page.getByTestId('node-order')).toHaveAttribute(
      'data-selected',
      'true',
    );
    // A line touching the selection takes the accent.
    await expect(page.getByTestId('edge-order_contains_item')).toHaveClass(
      /highlighted/,
    );
    await expect(
      page.getByTestId('edge-product_ordered_as_item'),
    ).not.toHaveClass(/highlighted/);
    const empty = await page.evaluate(() => {
      const pane = document.querySelector('.react-flow__pane')!;
      const rect = pane.getBoundingClientRect();
      for (let y = rect.top + 10; y < rect.bottom; y += 20) {
        for (let x = rect.left + 10; x < rect.right; x += 20) {
          if (document.elementFromPoint(x, y) === pane) return { x, y };
        }
      }
      return null;
    });
    await page.mouse.click(empty!.x, empty!.y);
    await expect.poll(async () => (await idleState(page)).selection).toBeNull();
  });

  test('AC-25: a line whose child end is the chosen entity takes the accent too', async ({
    page,
  }) => {
    await openArea(page, 'sales');
    const view = await idleView(page);
    const asChild = view.edges.filter(
      (edge) => edge.child === 'order' && edge.parent !== 'order',
    );
    expect(asChild.length).toBeGreaterThan(0);
    await page.getByTestId('node-order').click();
    await expect
      .poll(async () => (await idleState(page)).selection)
      .toEqual({ entity: 'order' });
    for (const edge of asChild) {
      await expect(page.getByTestId(`edge-${edge.id}`)).toHaveClass(
        /highlighted/,
      );
    }
  });

  test('AC-25: after 화면 맞춤 every box keeps a margin from the canvas edges', async ({
    page,
  }) => {
    for (const area of ['sales', 'party', 'catalog']) {
      await openArea(page, area);
      await page.getByTestId('fit-view').click();
      await whenIdle(page);
      await expectFitted(page, area);
    }
  });

  test('AC-25: 화면 맞춤 fits the canvas as it is now: with an entity shown in the right panel, a narrower window and a wider panel', async ({
    page,
  }) => {
    await openArea(page, 'sales');
    // The reveal centers order (zoom 0.5 or more); the ghosts may then be off screen.
    await page.getByTestId('entity-row-order').click();
    await whenIdle(page);
    await expect(page.getByTestId('entity-header')).toBeVisible();
    await page.getByTestId('fit-view').click();
    await whenIdle(page);
    await expectFitted(page, 'sales, order chosen');

    await page.setViewportSize({ width: 1280, height: 720 });
    await whenIdle(page);
    await page.getByTestId('fit-view').click();
    await whenIdle(page);
    await expectFitted(page, 'sales, 1280×720');

    const resizer = page.getByTestId('right-panel-resizer');
    await resizer.focus();
    for (let k = 0; k < 10; k += 1) await page.keyboard.press('ArrowLeft');
    await whenIdle(page);
    await page.getByTestId('fit-view').click();
    await whenIdle(page);
    await expectFitted(page, 'sales, right panel 580');

    await openArea(page, 'party');
    await page.getByTestId('fit-view').click();
    await whenIdle(page);
    await expectFitted(page, 'party, 1280×720, right panel 580');
  });

  test('AC-25: each tab keeps its own viewport: zoomed out and moved in sales, party fitted, back again', async ({
    page,
  }) => {
    const zoomOf = async () => (await idleState(page)).zoom as number;
    const transform = () =>
      page
        .locator('.react-flow__viewport')
        .evaluate((element) => (element as HTMLElement).style.transform);
    await openArea(page, 'party');
    const party = await transform();
    await openArea(page, 'sales');
    const fitted = await zoomOf();
    await page.getByTestId('zoom-out').click();
    await whenIdle(page);
    await page.getByTestId('zoom-out').click();
    await whenIdle(page);
    // A drag on the empty pane moves it too: x and y, not only the zoom.
    const canvas = (await page.getByTestId('canvas').boundingBox())!;
    await page.mouse.move(canvas.x + 30, canvas.y + 30);
    await page.mouse.down();
    await page.mouse.move(canvas.x + 130, canvas.y + 90, {
      steps: 5,
    });
    await page.mouse.up();
    await whenIdle(page);
    const sales = await transform();
    expect(await zoomOf()).toBeLessThan(fitted);
    expect(sales).not.toBe(party);
    await page.getByTestId('tab-area-party').click();
    await expect.poll(transform).toBe(party);
    await page.getByTestId('tab-area-sales').click();
    await expect.poll(transform).toBe(sales);
  });

  test('AC-25: tiers: full has rows and marks, head and box neither, box no text; the boxes keep their size', async ({
    page,
  }) => {
    await openArea(page, 'sales');
    const full = await idleView(page);
    expect(await pathCount(page, 'edge-order_ships_to')).toBe(4);
    expect(await pathCount(page, 'edge-order_contains_item')).toBe(2);

    await zoomOutTo(page, 'head');
    await expect(page.getByTestId('canvas')).toHaveAttribute(
      'data-tier',
      'head',
    );
    await expect(page.locator('[data-testid^="node-order-attr-"]')).toHaveCount(
      0,
    );
    await expect(page.getByTestId('node-order')).toContainText('주문');
    expect(await pathCount(page, 'edge-order_ships_to')).toBe(1);
    expect(await pathCount(page, 'edge-order_contains_item')).toBe(1);

    await zoomOutTo(page, 'box');
    await expect(page.getByTestId('canvas')).toHaveAttribute(
      'data-tier',
      'box',
    );
    await expect(page.locator('[data-testid^="node-order-attr-"]')).toHaveCount(
      0,
    );
    expect(await page.getByTestId('node-order').innerText()).toBe('');
    expect(await pathCount(page, 'edge-order_ships_to')).toBe(1);

    const small = await idleView(page);
    expect(small.nodes).toEqual(full.nodes);
    expect(small.edges).toEqual(full.edges);

    // Fitting again brings the whole tab back to tier full.
    await page.getByTestId('fit-view').click();
    await expect.poll(async () => (await idleState(page)).tier).toBe('full');
    await expect(page.getByTestId('node-order-attr-ord_no')).toHaveCount(1);
  });
});
