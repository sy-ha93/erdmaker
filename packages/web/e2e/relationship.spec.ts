import { expect, test, type Page } from '@playwright/test';
import { idleView, openArea, openExample } from './support/canvas';
import { EXAMPLE } from './support/example';
import { entityIn, opfsTexts } from './support/files';
import { idleState, whenIdle } from './support/idle';
import { logMark, logSince } from './support/log';
import { validateOpfs } from './support/validate';

/** The middle of the element `testId`, in screen pixels. */
async function middle(page: Page, testId: string) {
  const box = await page.getByTestId(testId).boundingBox();
  if (box === null) throw new Error(`${testId} is not drawn`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Draws from `from`'s knob to the head of `to` with the mouse. */
async function draw(page: Page, from: string, to: string) {
  await page.getByTestId(`node-${from}`).locator('.entity-head').click();
  const start = await middle(page, `connector-${from}`);
  const head = await page
    .getByTestId(`node-${to}`)
    .locator('.entity-head')
    .boundingBox();
  if (head === null) throw new Error(`${to} is not drawn`);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(head.x + head.width / 2, head.y + head.height / 2, {
    steps: 8,
  });
  await expect(page.getByTestId(`connect-target-${to}`)).toBeAttached();
  await page.mouse.up();
  await whenIdle(page);
}

/** The key marks of a row as the canvas has it, or `undefined` with no such row. */
const keyOf = async (page: Page, entity: string, attribute: string) =>
  (await idleView(page)).nodes
    .find((node) => node.id === entity)
    ?.rows.find((row) => row.id === attribute)?.key;

/** Presses the pane on the line of `id`, where no box covers it. */
async function pressLine(page: Page, id: string) {
  const { edges } = await idleView(page);
  const points = edges.find((edge) => edge.id === id)!.points;
  const spot = await page.evaluate((line) => {
    const viewport = document.querySelector('.react-flow__viewport')!;
    const matrix = new DOMMatrix(getComputedStyle(viewport).transform);
    const frame = document
      .querySelector('.react-flow')!
      .getBoundingClientRect();
    for (let k = 1; k < line.length; k += 1) {
      for (const t of [0.5, 0.3, 0.7]) {
        const x = line[k - 1].x + (line[k].x - line[k - 1].x) * t;
        const y = line[k - 1].y + (line[k].y - line[k - 1].y) * t;
        const at = {
          x: frame.x + x * matrix.a + matrix.e,
          y: frame.y + y * matrix.d + matrix.f,
        };
        if (
          document
            .elementFromPoint(at.x, at.y)
            ?.classList.contains('react-flow__pane')
        ) {
          return at;
        }
      }
    }
    return null;
  }, points);
  if (spot === null) throw new Error(`No free spot on ${id}`);
  await page.mouse.click(spot.x, spot.y);
  await whenIdle(page);
}

test.describe('F11 관계 편집', () => {
  test('drawing a relationship puts the FK in the child at once and in the files; one undo takes it all back', async ({
    page,
  }) => {
    await openExample(page);
    await openArea(page, 'sales');
    const before = await opfsTexts(page, EXAMPLE);
    const mark = await logMark(page);

    await draw(page, 'customer', 'order_item');

    expect(await logSince(page, mark)).toMatchObject([
      {
        command: {
          type: 'relationship.create',
          kind: 'non-identifying',
          parent: 'customer',
          child: 'order_item',
        },
        ok: true,
      },
    ]);
    const id = (await idleState(page)).relationship as string;
    await expect(page.getByTestId('relationship-id')).toHaveText(id);
    await expect(page.getByTestId(`edge-${id}`)).toBeAttached();
    expect(await keyOf(page, 'order_item', 'cust_no')).toBe('FK');
    const item = await entityIn(await opfsTexts(page, EXAMPLE), 'order_item');
    expect(
      item?.attributes.find((each) => each.id === 'cust_no')?.migratedFrom,
    ).toEqual([{ relationship: id, attribute: 'cust_no' }]);
    await validateOpfs(page, EXAMPLE);

    await page.keyboard.press('Control+z');
    await whenIdle(page);
    await expect(page.getByTestId(`edge-${id}`)).toHaveCount(0);
    expect(await keyOf(page, 'order_item', 'cust_no')).toBeUndefined();
    expect(await opfsTexts(page, EXAMPLE)).toEqual(before);
  });

  test('released on the empty canvas or cancelled with Escape: no command', async ({
    page,
  }) => {
    await openExample(page);
    await openArea(page, 'sales');
    const mark = await logMark(page);
    await page.getByTestId('node-customer').locator('.entity-head').click();
    const start = await middle(page, 'connector-customer');
    const target = await middle(page, 'node-order');
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(target.x, target.y, { steps: 5 });
    await expect(page.getByTestId('connecting')).toBeAttached();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('connecting')).toHaveCount(0);
    await page.mouse.up();
    await whenIdle(page);
    expect(await logSince(page, mark)).toEqual([]);
    expect((await idleState(page)).selection).toEqual({ entity: 'customer' });
  });

  test('a line pressed is chosen; 식별 makes it solid and puts the FK in the PK, 비식별 back; Delete deletes it', async ({
    page,
  }) => {
    await openExample(page);
    await openArea(page, 'sales');
    const id = 'customer_places_order';
    await pressLine(page, id);
    expect(await idleState(page)).toMatchObject({
      relationship: id,
      selection: null,
    });
    await expect(page.getByTestId(`edge-${id}`)).toHaveClass(/highlighted/);

    // The canvas draws a line dashed as `view()` says (canvas.spec.ts).
    const dashed = async () =>
      (await idleView(page)).edges.find((edge) => edge.id === id)?.dashed;
    expect(await dashed()).toBe(true);
    expect(await keyOf(page, 'order', 'cust_no')).toBe('FK');
    await page.getByTestId('rel-field-kind').selectOption('identifying');
    expect(await dashed()).toBe(false);
    expect(await keyOf(page, 'order', 'cust_no')).toBe('PK FK');
    await page.getByTestId('rel-field-kind').selectOption('non-identifying');
    expect(await dashed()).toBe(true);
    expect(await keyOf(page, 'order', 'cust_no')).toBe('FK');

    await pressLine(page, id);
    await page.keyboard.press('Delete');
    await whenIdle(page);
    await expect(page.getByTestId(`edge-${id}`)).toHaveCount(0);
    expect((await idleState(page)).relationship).toBeNull();
    await validateOpfs(page, EXAMPLE);
  });
});
