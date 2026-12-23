import { expect, test, type Page } from '@playwright/test';
import {
  idleView,
  openArea,
  openExample,
  type PageView,
} from './support/canvas';
import { DRAG_STEPS, dragNode } from './support/drag';
import { EXAMPLE } from './support/example';
import { fileChanges, opfsHex, opfsTexts } from './support/files';
import { idleState, whenIdle } from './support/idle';
import { logMark, logSince } from './support/log';

/** How far the tests drag a box, in screen pixels. */
const BY = { x: 80, y: 60 } as const;

/** Where `id` is in `view`. */
const at = (view: PageView, id: string) => {
  const node = view.nodes.find((item) => item.id === id);
  if (node === undefined) throw new Error(`No node ${id} in the view`);
  return { x: node.x, y: node.y };
};

/**
 * The screen pixels a box travels when the mouse drags it `BY`: React Flow
 * starts a drag at the first move past its threshold (`nodeDragThreshold`
 * 4px; the first of `dragNode`'s ten moves is 10px) and the box follows
 * the pointer from there, so that first move is not part of its travel.
 */
const TRAVEL = {
  x: (BY.x * (DRAG_STEPS - 1)) / DRAG_STEPS,
  y: (BY.y * (DRAG_STEPS - 1)) / DRAG_STEPS,
} as const;

/**
 * Where a box at `from` lands when the mouse drags it `BY` screen pixels
 * at `zoom` (F10 FR-11: the place rounded to whole numbers).
 */
const landing = (from: { x: number; y: number }, zoom: number) => ({
  x: Math.round(from.x + TRAVEL.x / zoom),
  y: Math.round(from.y + TRAVEL.y / zoom),
});

/** The page's zoom now. */
const zoomOf = async (page: Page) => (await idleState(page)).zoom as number;

test.describe('F10 엔터티 옮기기 (FR-11·20, AC-02)', () => {
  test('AC-02: dragging customer in sales is one layout.placeNodes; only its line of layouts/sales.json changes, to the command’s place', async ({
    page,
  }) => {
    await openExample(page);
    await openArea(page, 'sales');
    const view = await idleView(page);
    const zoom = await zoomOf(page);
    const bytes = await opfsHex(page, EXAMPLE);
    const before = await opfsTexts(page, EXAMPLE);
    const mark = await logMark(page);

    await dragNode(page, 'node-customer', BY);
    await whenIdle(page);

    const moved = landing(at(view, 'customer'), zoom);
    expect(moved).not.toEqual(at(view, 'customer'));
    expect(await logSince(page, mark)).toEqual([
      {
        seq: mark + 1,
        kind: 'execute',
        origin: 'ui',
        model: '',
        command: {
          type: 'layout.placeNodes',
          subjectArea: 'sales',
          nodes: { customer: moved },
        },
        ok: true,
        changed: true,
      },
    ]);
    // Bytes, not text: nothing else in the folder was touched.
    expect(fileChanges(bytes, await opfsHex(page, EXAMPLE))).toEqual({
      added: [],
      removed: [],
      changed: ['layouts/sales.json'],
    });
    // The old layout file stays as it was but for customer's line: width,
    // color, display and the edge's waypoint are kept, nothing reordered.
    const after = await opfsTexts(page, EXAMPLE);
    const oldLines = before['layouts/sales.json'].split('\n');
    const newLines = after['layouts/sales.json'].split('\n');
    expect(newLines).toHaveLength(oldLines.length);
    const differ = oldLines.flatMap((line, k) =>
      line === newLines[k] ? [] : [k],
    );
    expect(differ).toHaveLength(1);
    expect(oldLines[differ[0]]).toBe('    "customer": { "x": 40, "y": 40 },');
    expect(newLines[differ[0]]).toBe(
      `    "customer": { "x": ${moved.x}, "y": ${moved.y} },`,
    );

    // The canvas draws the box where the file has it; the others did not move.
    const drawn = await idleView(page);
    expect(at(drawn, 'customer')).toEqual(moved);
    for (const id of ['address', 'order', 'order_item', 'product']) {
      expect(at(drawn, id), id).toEqual(at(view, id));
    }
    expect((await idleState(page)).selection).toEqual({ entity: 'customer' });
  });

  test('AC-02: dragging address in party (no layout) adds layouts/party.json alone: the dragged node and the three grid boxes where they were', async ({
    page,
  }) => {
    await openExample(page);
    await openArea(page, 'party');
    const view = await idleView(page);
    const zoom = await zoomOf(page);
    const bytes = await opfsHex(page, EXAMPLE);
    expect(Object.keys(bytes)).not.toContain('layouts/party.json');
    const mark = await logMark(page);

    await dragNode(page, 'node-address', BY);
    await whenIdle(page);

    const moved = landing(at(view, 'address'), zoom);
    expect(moved).not.toEqual(at(view, 'address'));
    const pinned = ['corporate_customer', 'customer', 'personal_customer'];
    const nodes = {
      address: moved,
      ...Object.fromEntries(pinned.map((id) => [id, at(view, id)])),
    };
    expect(await logSince(page, mark)).toEqual([
      {
        seq: mark + 1,
        kind: 'execute',
        origin: 'ui',
        model: '',
        command: { type: 'layout.placeNodes', subjectArea: 'party', nodes },
        ok: true,
        changed: true,
      },
    ]);
    expect(fileChanges(bytes, await opfsHex(page, EXAMPLE))).toEqual({
      added: ['layouts/party.json'],
      removed: [],
      changed: [],
    });
    const layout = JSON.parse(
      (await opfsTexts(page, EXAMPLE))['layouts/party.json'],
    ) as Record<string, unknown>;
    expect(layout).toEqual({
      formatVersion: '0.1',
      subjectArea: 'party',
      nodes,
    });

    // After the drag the three keep the places they had on the grid.
    const drawn = await idleView(page);
    expect(at(drawn, 'address')).toEqual(moved);
    for (const id of pinned) expect(at(drawn, id), id).toEqual(at(view, id));
  });
});

test('while a box is dragged its lines follow it, and dropping leaves them there', async ({
  page,
}) => {
  await openExample(page);
  await openArea(page, 'sales');
  await whenIdle(page);
  const line = page.getByTestId('edge-customer_places_order');
  const other = page.getByTestId('edge-product_ordered_as_item');
  const paths = (of: typeof line) =>
    of
      .locator('path')
      .evaluateAll((all) =>
        all.map((path) => path.getAttribute('d')).join(' '),
      );
  const before = await paths(line);
  const still = await paths(other);
  const mark = await logMark(page);
  let during = '';

  await dragNode(page, 'node-customer', BY, async () => {
    await expect.poll(() => paths(line)).not.toBe(before);
    during = await paths(line);
    expect(await paths(other)).toBe(still);
    // Nothing is written before the button goes up.
    expect(await logSince(page, mark)).toEqual([]);
  });
  await whenIdle(page);

  expect(await paths(line)).toBe(during);
});
