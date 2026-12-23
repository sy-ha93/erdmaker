import { expect, test, type Page } from '@playwright/test';
import {
  idleView,
  openArea,
  openExample,
  pathCount,
  zoomOutTo,
} from './support/canvas';
import { dragNode } from './support/drag';
import { EXAMPLE, exampleText, openOpfsText, under } from './support/example';
import { idleState, whenIdle } from './support/idle';
import { readOpfsFiles } from './support/opfs';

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
    // And one solid path of marks at each end.
    expect(ships.filter((path) => path.dash === null)).toHaveLength(2);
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
    // F10 FR-14: the header is the entity form's; its logical name field holds the name.
    await expect(
      page.getByTestId('entity-form').getByTestId('entity-field-name'),
    ).toHaveValue('카테고리');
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
    expect(await pathCount(page, 'edge-order_ships_to')).toBe(5);
    expect(await pathCount(page, 'edge-order_contains_item')).toBe(3);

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

/** The React Flow node wrapping the element of `testId`. */
const flowNode = (page: Page, testId: string) =>
  page.locator(`.react-flow__node:has([data-testid="${testId}"])`);

/** The text of `path` in the OPFS folder `folder`, or `undefined` when it is not there. */
async function opfsText(
  page: Page,
  folder: string,
  path: string,
): Promise<string | undefined> {
  const bytes = (await readOpfsFiles(page, folder))[path];
  return bytes === undefined
    ? undefined
    : new TextDecoder().decode(new Uint8Array(bytes));
}

test.describe('F10 캔버스 편집 (FR-09·11·16·20·21, AC-02·22)', () => {
  test('AC-02: entity boxes can be dragged; ghosts and subtype symbols stay put', async ({
    page,
  }) => {
    await openExample(page);
    await openArea(page, 'sales');
    for (const entity of ['order', 'customer', 'order_item']) {
      await expect(flowNode(page, `node-${entity}`)).toHaveClass(/draggable/);
    }
    for (const ghost of ['ghost-category', 'ghost-tag']) {
      await expect(flowNode(page, ghost)).not.toHaveClass(/draggable/);
    }
    await openArea(page, 'party');
    const symbol = page.locator(
      '.react-flow__node:has([data-testid^="subtype-"]:not([data-testid^="subtype-link-"]))',
    );
    await expect(symbol).toHaveCount(1);
    await expect(symbol).not.toHaveClass(/draggable/);
  });

  test('AC-02: dragging a box in party (no layout) writes layouts/party.json, the grid pinned', async ({
    page,
  }) => {
    await openExample(page);
    await openArea(page, 'party');
    expect(await opfsText(page, EXAMPLE, 'layouts/party.json')).toBeUndefined();
    const before = await idleView(page);
    const at = (view: typeof before, id: string) => {
      const node = view.nodes.find((item) => item.id === id)!;
      return { x: node.x, y: node.y };
    };
    await dragNode(page, 'node-customer', { x: 80, y: 60 }, () =>
      expect(page.getByTestId('node-customer')).toHaveAttribute(
        'data-dragging',
        'true',
      ),
    );
    await expect(page.getByTestId('node-customer')).not.toHaveAttribute(
      'data-dragging',
    );
    const after = await idleView(page);
    const moved = at(after, 'customer');
    expect(moved).not.toEqual(at(before, 'customer'));
    expect(Number.isInteger(moved.x) && Number.isInteger(moved.y)).toBe(true);
    const text = await opfsText(page, EXAMPLE, 'layouts/party.json');
    expect(text).toBeDefined();
    const layout = JSON.parse(text!) as {
      subjectArea: string;
      nodes: Record<string, { x: number; y: number }>;
    };
    expect(layout.subjectArea).toBe('party');
    expect(Object.keys(layout.nodes).sort()).toEqual([
      'address',
      'corporate_customer',
      'customer',
      'personal_customer',
    ]);
    expect(layout.nodes.customer).toEqual(moved);
    for (const id of ['address', 'corporate_customer', 'personal_customer']) {
      expect(layout.nodes[id], id).toEqual(at(before, id));
      expect(at(after, id), id).toEqual(at(before, id));
    }
  });

  test('단계 4 리뷰 1회차: a press with a few pixels of jitter does not move the box or write a layout; it chooses it', async ({
    page,
  }) => {
    await openExample(page);
    await openArea(page, 'party');
    const before = await idleView(page);
    const box = (await page.getByTestId('node-customer').boundingBox())!;
    const start = { x: box.x + box.width / 2, y: box.y + 16 };
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + 3, start.y + 2, { steps: 3 });
    await page.mouse.up();
    await whenIdle(page);
    const after = await idleView(page);
    const at = (view: typeof before) =>
      view.nodes.find((item) => item.id === 'customer')!;
    expect({ x: at(after).x, y: at(after).y }).toEqual({
      x: at(before).x,
      y: at(before).y,
    });
    expect(await opfsText(page, EXAMPLE, 'layouts/party.json')).toBeUndefined();
    expect((await idleState(page)).selection).toEqual({ entity: 'customer' });
  });

  test('단계 4 리뷰 1회차: the dragged box has a soft shadow and keeps its size', async ({
    page,
  }) => {
    await openExample(page);
    await openArea(page, 'party');
    await whenIdle(page);
    const node = page.getByTestId('node-customer');
    const look = () =>
      node.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return {
          shadow: getComputedStyle(element).boxShadow,
          width: rect.width,
          height: rect.height,
          border: getComputedStyle(element).borderTopWidth,
        };
      });
    const resting = await look();
    let dragging = resting;
    await dragNode(page, 'node-customer', { x: 80, y: 60 }, async () => {
      await expect(node).toHaveAttribute('data-dragging', 'true');
      dragging = await look();
    });
    expect(dragging.shadow).not.toBe(resting.shadow);
    expect(dragging.shadow).toMatch(/rgba\(0, 0, 0, 0\.18\) 0px 8px 24px/);
    expect({
      width: dragging.width,
      height: dragging.height,
      border: dragging.border,
    }).toEqual({
      width: resting.width,
      height: resting.height,
      border: resting.border,
    });
  });

  test('단계 4 리뷰 1회차: the refusal toast sits at the bottom centre of the canvas, within it, above the legend and minimap', async ({
    page,
  }) => {
    await openExample(page);
    await openArea(page, 'sales');
    await whenIdle(page);
    await page.evaluate(() =>
      (
        window as unknown as {
          __erd: { execute(command: unknown): Promise<unknown> };
        }
      ).__erd.execute({
        type: 'entity.update',
        id: 'no_such_entity',
        set: { name: '없음' },
      }),
    );
    const toast = page.getByTestId('toast');
    await expect(toast).toBeVisible();
    const rect = (testId: string) =>
      page.getByTestId(testId).evaluate((element) => {
        const r = element.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      });
    const region = await rect('canvas-region');
    const card = await rect('toast');
    const legend = await rect('legend');
    const minimap = await page
      .locator('.react-flow__minimap')
      .evaluate((element) => element.getBoundingClientRect().top);
    expect(card.left).toBeGreaterThanOrEqual(region.left + 16);
    expect(card.right).toBeLessThanOrEqual(region.right - 16);
    expect(
      Math.abs((card.left + card.right) / 2 - (region.left + region.right) / 2),
    ).toBeLessThanOrEqual(1);
    expect(card.bottom).toBeLessThanOrEqual(region.bottom);
    expect(card.bottom).toBeLessThanOrEqual(legend.top - 8);
    expect(card.bottom).toBeLessThanOrEqual(minimap - 8);
  });

  test('FR-16: an empty tab keeps add-entity outside its cover; the new entity lands in that area', async ({
    page,
  }) => {
    await page.goto('/');
    await openOpfsText(
      page,
      'empty-area',
      under('shop', {
        ...exampleText(),
        'subject-areas/empty.yaml': 'id: empty\nname: 빈 영역\nentities: []\n',
      }),
    );
    await expect.poll(async () => (await idleState(page)).status).toBe('ready');
    await openArea(page, 'empty');
    await expect(page.getByTestId('canvas-empty')).toBeVisible();
    const add = page.getByTestId('add-entity');
    await expect(add).toBeVisible();
    expect(
      await add.evaluate(
        (button) => button.closest('[data-testid="canvas-empty"]') === null,
      ),
    ).toBe(true);
    await add.click();
    await expect(page.getByTestId('new-entity-form')).toBeVisible();
    await page.getByTestId('new-entity-name').fill('배송');
    await page.getByTestId('new-entity-physical').fill('DELIVERY');
    await page.getByTestId('new-entity-id').fill('delivery');
    await page.getByTestId('new-entity-create').click();
    await expect(page.getByTestId('node-delivery')).toBeVisible();
    await expect(page.getByTestId('canvas-empty')).toHaveCount(0);
    await expect(page.getByTestId('attr-add')).toBeFocused();
    await whenIdle(page);
    expect(
      await opfsText(page, 'empty-area', 'shop/entities/delivery.yaml'),
    ).toContain('name: 배송');
    expect(
      await opfsText(page, 'empty-area', 'shop/subject-areas/empty.yaml'),
    ).toContain('- delivery');
  });

  test('FR-09: add-entity from the issues tab opens the new entity form in the attributes tab', async ({
    page,
  }) => {
    await openExample(page);
    await openArea(page, 'sales');
    await page.getByTestId('panel-tab-issues').click();
    await expect(page.getByTestId('panel-tab-issues')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await page.getByTestId('add-entity').click();
    await expect(page.getByTestId('panel-tab-attributes')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(page.getByTestId('new-entity-form')).toBeVisible();
    await expect(page.getByTestId('new-entity-name')).toBeFocused();
  });
});

test.describe('단계 5: 캔버스의 카드와 상자 (Design System)', () => {
  /** The legend's and the minimap's rectangles. */
  const corners = (page: Page) =>
    page.evaluate(() => {
      const rect = (selector: string) =>
        document.querySelector(selector)!.getBoundingClientRect().toJSON() as {
          left: number;
          right: number;
          top: number;
          bottom: number;
        };
      return {
        legend: rect('[data-testid="legend"]'),
        minimap: rect('.react-flow__minimap'),
      };
    });

  const meet = (
    a: { left: number; right: number; top: number; bottom: number },
    b: { left: number; right: number; top: number; bottom: number },
  ) =>
    a.left < b.right &&
    b.left < a.right &&
    a.top < b.bottom &&
    b.top < a.bottom;

  test('단계 5: on a 360px canvas the legend stands above the minimap, open or folded; on a wide one beside it', async ({
    page,
  }) => {
    await openExample(page);
    await openArea(page, 'sales');
    await whenIdle(page);
    const wide = await corners(page);
    expect(meet(wide.legend, wide.minimap)).toBe(false);
    expect(Math.abs(wide.legend.bottom - wide.minimap.bottom)).toBeLessThan(1);

    await page.setViewportSize({ width: 1024, height: 768 });
    await whenIdle(page);
    const region = await page
      .getByTestId('canvas-region')
      .evaluate((element) => element.getBoundingClientRect().width);
    expect(region).toBe(360);
    const open = await corners(page);
    expect(meet(open.legend, open.minimap), JSON.stringify(open)).toBe(false);
    expect(open.legend.bottom).toBeLessThanOrEqual(open.minimap.top - 8 + 0.5);
    await page.getByTestId('legend-toggle').click();
    const folded = await corners(page);
    expect(meet(folded.legend, folded.minimap), JSON.stringify(folded)).toBe(
      false,
    );
  });

  test('단계 5 (5.08): the canvas is --canvas-back with 20px dots of 1px radius at any zoom, in --canvas-dot', async ({
    page,
  }) => {
    await openExample(page);
    await openArea(page, 'sales');
    await whenIdle(page);
    /** The dot pattern against the zoom, and its colors against the tokens. */
    const dots = () =>
      page.getByTestId('canvas').evaluate((canvas) => {
        const probe = document.createElement('span');
        const computed = (property: 'color', value: string) => {
          probe.style[property] = value;
          document.body.append(probe);
          const found = getComputedStyle(probe)[property];
          probe.remove();
          return found;
        };
        const viewport = canvas.querySelector<HTMLElement>(
          '.react-flow__viewport',
        )!;
        const zoom = new DOMMatrix(getComputedStyle(viewport).transform).a;
        const pattern = canvas.querySelector(
          '.react-flow__background pattern',
        )!;
        const dot = pattern.querySelector('circle')!;
        return {
          gap: Number(pattern.getAttribute('width')) / zoom,
          gapY: Number(pattern.getAttribute('height')) / zoom,
          radius: Number(dot.getAttribute('r')) / zoom,
          fill:
            getComputedStyle(dot).fill ===
            computed('color', 'var(--canvas-dot)'),
          back:
            getComputedStyle(canvas.querySelector('.react-flow')!)
              .backgroundColor === computed('color', 'var(--canvas-back)'),
        };
      });
    const near = (found: Awaited<ReturnType<typeof dots>>) => ({
      gap: Math.round(found.gap * 100) / 100,
      gapY: Math.round(found.gapY * 100) / 100,
      radius: Math.round(found.radius * 100) / 100,
      fill: found.fill,
      back: found.back,
    });
    const want = { gap: 20, gapY: 20, radius: 1, fill: true, back: true };
    expect(near(await dots())).toEqual(want);
    await page.getByTestId('zoom-in').click();
    await whenIdle(page);
    expect(near(await dots())).toEqual(want);
    // The canvas region behind it (before the canvas is drawn): the same 20px dots.
    expect(
      await page.getByTestId('canvas-region').evaluate((region) => {
        const style = getComputedStyle(region);
        return [
          style.backgroundSize,
          style.backgroundImage.startsWith('radial-gradient('),
        ];
      }),
    ).toEqual(['20px 20px', true]);
  });

  test('단계 5: an entity box has radius 3 and a 1px slate line inside it; chosen, a 2px --primary line and the 3px ring', async ({
    page,
  }) => {
    await openExample(page);
    await openArea(page, 'sales');
    await whenIdle(page);
    const node = page.getByTestId('node-order');
    const look = () =>
      node.evaluate((element) => {
        const style = getComputedStyle(element);
        return {
          radius: style.borderTopLeftRadius,
          outline: `${style.outlineWidth} ${style.outlineStyle} ${style.outlineColor}`,
          offset: style.outlineOffset,
          ring: /oklab\([^)]*\) 0px 0px 0px 3px/.test(style.boxShadow),
        };
      });
    expect(await look()).toEqual({
      radius: '3px',
      outline: '1px solid rgb(90, 106, 134)',
      offset: '-1px',
      ring: false,
    });
    await node.click();
    await expect(node).toHaveAttribute('data-selected', 'true');
    expect(await look()).toEqual({
      radius: '3px',
      outline: '2px solid rgb(20, 71, 230)',
      offset: '-2px',
      ring: true,
    });
  });

  test('단계 5 리뷰 1회차: Tab to an entity box or a ghost shows the chosen look on the box (a --primary edge and the 3px ring); the box keeps its size', async ({
    page,
  }) => {
    await openExample(page);
    await openArea(page, 'sales');
    await whenIdle(page);
    // From the search input, Tab walks the tab bar into the canvas's nodes.
    await page.getByTestId('search-input').focus();
    /** The focused node's box: its kind, edge, ring and size. */
    const focused = () =>
      page.evaluate(() => {
        const node = document.activeElement;
        if (node === null || !node.matches('.react-flow__node')) return null;
        const box = node.querySelector<HTMLElement>('.entity-box, .ghost-box');
        if (box === null) return null;
        const style = getComputedStyle(box);
        const ghost = box.classList.contains('ghost-box');
        const rect = box.getBoundingClientRect();
        const zoom = rect.width / box.offsetWidth;
        return {
          kind: ghost ? 'ghost' : 'entity',
          selected: box.dataset.selected === 'true',
          visible: node.matches(':focus-visible'),
          nodeOutline: getComputedStyle(node).outlineStyle,
          edge: ghost ? style.borderTopColor : style.outlineColor,
          ring: /oklab\([^)]*\) 0px 0px 0px 3px/.test(style.boxShadow),
          size: [Math.round(rect.width / zoom), Math.round(rect.height / zoom)],
        };
      });
    const seen = new Map<string, Awaited<ReturnType<typeof focused>>>();
    for (let k = 0; k < 80 && seen.size < 2; k += 1) {
      await page.keyboard.press('Tab');
      const found = await focused();
      if (found !== null && !seen.has(found.kind)) seen.set(found.kind, found);
    }
    expect(seen.get('entity')).toMatchObject({
      selected: false,
      visible: true,
      nodeOutline: 'none',
      edge: 'rgb(20, 71, 230)',
      ring: true,
    });
    expect(seen.get('entity')!.size[0]).toBe(160);
    expect(seen.get('ghost')).toMatchObject({
      selected: false,
      visible: true,
      nodeOutline: 'none',
      edge: 'rgb(20, 71, 230)',
      ring: true,
      size: [196, 26],
    });
  });

  test('단계 5 리뷰 2회차: a row’s key mark (PK FK, PK, FK or none) is one line inside its 18px row, and key, name and type do not meet, in either names', async ({
    page,
  }) => {
    // At 1920×1080 the fitted sales tab is at tier full (the box's own
    // pixels do not change with the window).
    await openExample(page);
    await openArea(page, 'sales');
    await whenIdle(page);
    /** Every row line of the tab's boxes, in the box's own pixels. */
    const lines = () =>
      page.evaluate(() =>
        [
          ...document.querySelectorAll<HTMLElement>(
            '.react-flow__node .entity-row-line',
          ),
        ].map((line) => {
          const box = line.closest<HTMLElement>('.entity-box')!;
          const zoom = box.getBoundingClientRect().width / box.offsetWidth;
          const [key, name, type] = (
            ['.entity-key', '.entity-name', '.entity-type'] as const
          ).map((selector) => line.querySelector<HTMLElement>(selector)!);
          const row = line.getBoundingClientRect();
          const at = (element: HTMLElement) => {
            const rect = element.getBoundingClientRect();
            return {
              left: (rect.left - row.left) / zoom,
              right: (rect.right - row.left) / zoom,
              top: (rect.top - row.top) / zoom,
              bottom: (rect.bottom - row.top) / zoom,
            };
          };
          const [k, n, t] = [at(key), at(name), at(type)];
          return {
            id: line.dataset.testid,
            key: key.textContent,
            // The box keeps its node's width (196, or the layout's).
            box:
              box.offsetWidth ===
              box.closest<HTMLElement>('.react-flow__node')!.offsetWidth,
            row: line.offsetHeight,
            keyHeight: key.offsetHeight,
            keyWrap: getComputedStyle(key).whiteSpace,
            keyFits: key.scrollWidth <= key.clientWidth,
            keyInside: k.top >= -0.5 && k.bottom <= line.offsetHeight + 0.5,
            apart: k.right <= n.left + 0.5 && n.right <= t.left + 0.5,
            inside: t.right <= line.offsetWidth + 0.5,
          };
        }),
      );
    for (const names of ['logical', 'physical'] as const) {
      await page.getByTestId(`names-${names}`).click();
      await whenIdle(page);
      const found = await lines();
      // order_item has all four: PK FK (ord_no), PK (line_no), FK (prod_no), none (qty).
      expect(
        Object.fromEntries(
          found
            .filter((line) => line.id?.startsWith('node-order_item-attr-'))
            .map((line) => [line.id, line.key]),
        ),
        names,
      ).toMatchObject({
        'node-order_item-attr-ord_no': 'PF',
        'node-order_item-attr-line_no': 'PK',
        'node-order_item-attr-prod_no': 'FK',
        'node-order_item-attr-qty': '',
      });
      expect(found.length, names).toBeGreaterThan(10);
      for (const line of found) {
        expect(line.keyHeight, `${names} ${line.id}`).toBeLessThanOrEqual(16);
        expect(line, `${names} ${line.id}`).toMatchObject({
          box: true,
          row: 18,
          keyWrap: 'nowrap',
          keyFits: true,
          keyInside: true,
          apart: true,
          inside: true,
        });
      }
    }
  });
});
