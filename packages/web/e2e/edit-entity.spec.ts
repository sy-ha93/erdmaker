import { existsSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { idleView, openArea, openExample } from './support/canvas';
import { EXAMPLE, exampleText, openOpfsText } from './support/example';
import {
  coreAnswer,
  entityIn,
  fileChanges,
  loadTexts,
  opfsTexts,
  type TextFiles,
} from './support/files';
import { idleState, whenIdle } from './support/idle';
import { logMark, logSince, type LogLine } from './support/log';
import { toNumbers } from './support/opfs';
import { validateFiles, validateOpfs } from './support/validate';
import { refusalText } from '../src/view/refusal-text';

/** What `erdmaker validate` says of the example with `delivery` added (F10 AC-01). */
const OK_WITH_DELIVERY =
  'OK: 11 entities, 11 relationships, 1 subtype clusters, 3 subject areas, 2 layouts, 5 words, 4 terms, 8 domains\n';

/** The members of the subject area `id` in `files`. */
async function membersIn(files: TextFiles, id: string) {
  const { model } = await loadTexts(files);
  return model.subjectAreas.find((item) => item.data.id === id)?.data.entities;
}

/** The nodes of the layout of the area `id` in `files`. */
async function nodesIn(files: TextFiles, id: string) {
  const { model } = await loadTexts(files);
  return model.layouts.find((item) => item.data.subjectArea === id)?.data.nodes;
}

/** Fills the new entity form and presses 만들기 (FR-09). */
async function createEntity(
  page: Page,
  fields: { name: string; physical?: string; id?: string },
): Promise<void> {
  await page.getByTestId('add-entity').click();
  await expect(page.getByTestId('new-entity-form')).toBeVisible();
  await page.getByTestId('new-entity-name').fill(fields.name);
  await page.getByTestId('new-entity-physical').fill(fields.physical ?? '');
  await page.getByTestId('new-entity-id').fill(fields.id ?? '');
  await page.getByTestId('new-entity-create').click();
}

test.describe('6.01 CLI 검증 도우미', () => {
  test('it runs validate on the restored bytes and removes its folder after a pass and a failure', () => {
    const files = Object.fromEntries(
      Object.entries(exampleText()).map(([path, text]) => [
        path,
        toNumbers(text),
      ]),
    );
    const passed = validateFiles(files);
    expect(passed.code).toBe(0);
    expect(passed.stderr).toBe('');
    expect(existsSync(passed.folder)).toBe(false);

    const failed = validateFiles({
      ...files,
      'entities/tag.yaml': toNumbers('id: tag\nname: 태그\nbogus: 1\n'),
    });
    expect(failed.code).toBe(1);
    expect(failed.stdout).toBe('');
    expect(failed.stderr).toContain('entities/tag.yaml');
    expect(existsSync(failed.folder)).toBe(false);
  });
});

test.describe('F10 엔터티 편집 (FR-04·06·09·15·20, AC-01)', () => {
  test('AC-01: 배송 with three attributes in sales is one create batch and three attribute.create; the files hold them and validate passes', async ({
    page,
  }) => {
    await openExample(page);
    await openArea(page, 'sales');
    await whenIdle(page);
    const before = await opfsTexts(page, EXAMPLE);
    const mark = await logMark(page);

    await createEntity(page, { name: '배송', physical: 'DELIVERY' });
    const add = page.getByTestId('attr-add');
    await expect(add).toBeFocused();
    const names = ['배송번호', '배송일시', '수령인'];
    for (const name of names) {
      await add.fill(name);
      await add.press('Enter');
      await expect(add).toHaveValue('');
      await expect(add).toBeFocused();
    }
    await whenIdle(page);

    const after = await opfsTexts(page, EXAMPLE);
    const delivery = await entityIn(after, 'delivery');
    expect(delivery?.name).toBe('배송');
    expect(delivery?.physical).toEqual({ name: 'DELIVERY' });
    expect(delivery?.attributes.map((item) => item.name)).toEqual(names);
    const ids = delivery!.attributes.map((item) => item.id);
    expect(await membersIn(after, 'sales')).toContain('delivery');

    const place = (await idleView(page)).nodes.find(
      (node) => node.id === 'delivery',
    )!;
    expect((await nodesIn(after, 'sales'))?.delivery).toEqual({
      x: place.x,
      y: place.y,
    });
    expect(await logSince(page, mark)).toEqual([
      {
        seq: mark + 1,
        kind: 'execute',
        origin: 'ui',
        model: '',
        command: {
          type: 'batch',
          commands: [
            {
              type: 'entity.create',
              id: 'delivery',
              name: '배송',
              physical: { name: 'DELIVERY' },
              subjectArea: 'sales',
            },
            {
              type: 'layout.placeNodes',
              subjectArea: 'sales',
              nodes: { delivery: { x: place.x, y: place.y } },
            },
          ],
        },
        ok: true,
        ids: ['delivery', null],
        changed: true,
      },
      ...names.map((name, k) => ({
        seq: mark + 2 + k,
        kind: 'execute',
        origin: 'ui',
        model: '',
        command: { type: 'attribute.create', entity: 'delivery', name },
        ok: true,
        id: ids[k],
        changed: true,
      })),
    ]);
    expect(fileChanges(before, after)).toEqual({
      added: ['entities/delivery.yaml'],
      removed: [],
      changed: ['layouts/sales.json', 'subject-areas/sales.yaml'],
    });

    const run = await validateOpfs(page, EXAMPLE);
    expect({ code: run.code, stdout: run.stdout, stderr: run.stderr }).toEqual({
      code: 0,
      stdout: OK_WITH_DELIVERY,
      stderr: '',
    });
  });
});

test.describe('F10 엔터티 폼 (FR-10·14·16·20, AC-10)', () => {
  test('AC-10: the definition is one entity.update; only entities/order.yaml changes', async ({
    page,
  }) => {
    await openExample(page);
    await openArea(page, 'sales');
    await page.getByTestId('entity-row-order').click();
    const field = page.getByTestId('entity-field-definition');
    await expect(field).toHaveValue('고객이 한 번에 결제하는 상품 묶음.');
    await whenIdle(page);
    const before = await opfsTexts(page, EXAMPLE);
    const mark = await logMark(page);

    const text = '고객이 한 번에 결제하고 함께 받는 상품 묶음.';
    await field.fill(text);
    await expect(field).toHaveAttribute('data-editing', 'true');
    await field.press('Control+Enter');
    await expect(field).not.toHaveAttribute('data-editing');
    await whenIdle(page);

    expect(await logSince(page, mark)).toEqual([
      {
        seq: mark + 1,
        kind: 'execute',
        origin: 'ui',
        model: '',
        command: {
          type: 'entity.update',
          id: 'order',
          set: { definition: text },
        },
        ok: true,
        changed: true,
      },
    ]);
    const after = await opfsTexts(page, EXAMPLE);
    expect(fileChanges(before, after)).toEqual({
      added: [],
      removed: [],
      changed: ['entities/order.yaml'],
    });
    expect((await entityIn(after, 'order'))?.definition).toBe(text);
    await expect(field).toHaveValue(text);
  });

  test('AC-10: a logical scope is refused by R08: the toast has the core’s words, and the files, the model and the choice stay', async ({
    page,
  }) => {
    await openExample(page);
    await openArea(page, 'sales');
    await page.getByTestId('entity-row-order').click();
    const scope = page.getByTestId('entity-field-scope');
    await expect(scope).toHaveValue('both');
    const start = await idleState(page);
    const before = await opfsTexts(page, EXAMPLE);
    const mark = await logMark(page);

    await scope.selectOption('logical');
    await expect(page.getByTestId('toast')).toBeVisible();
    await whenIdle(page);

    const command = {
      type: 'entity.update',
      id: 'order',
      set: { scope: 'logical' },
    };
    const answer = await coreAnswer(before, command);
    if (answer.ok) throw new Error('The core took a logical order');
    expect(answer.code).toBe('validation');
    expect(answer.issues.map((issue) => issue.rule)).toContain('R08');
    await expect(page.getByTestId('toast').locator('.toast-text')).toHaveText(
      `고치지 못했습니다: ${refusalText(answer.message)}`,
    );
    expect(await logSince(page, mark)).toEqual([
      {
        seq: mark + 1,
        kind: 'execute',
        origin: 'ui',
        model: '',
        command,
        ok: false,
        code: 'validation',
      },
    ]);
    await expect(scope).toHaveValue('both');
    const end = await idleState(page);
    expect(end.revision).toBe(start.revision);
    expect(end.edit).toEqual(start.edit);
    expect(await opfsTexts(page, EXAMPLE)).toEqual(before);
  });

  test('AC-10: checking catalog is subjectArea.addEntities; only the area file changes and order sits in catalog’s grid', async ({
    page,
  }) => {
    await openExample(page);
    await openArea(page, 'sales');
    await page.getByTestId('entity-row-order').click();
    const check = page.getByTestId('entity-area-catalog');
    await expect(check).not.toBeChecked();
    await whenIdle(page);
    const before = await opfsTexts(page, EXAMPLE);
    const mark = await logMark(page);

    await check.click();
    await expect(check).toBeChecked();
    await expect(page.getByTestId('entity-area-link-catalog')).toBeVisible();
    await whenIdle(page);
    expect(await logSince(page, mark)).toEqual([
      {
        seq: mark + 1,
        kind: 'execute',
        origin: 'ui',
        model: '',
        command: {
          type: 'subjectArea.addEntities',
          id: 'catalog',
          entities: ['order'],
        },
        ok: true,
        changed: true,
      },
    ]);
    const after = await opfsTexts(page, EXAMPLE);
    expect(fileChanges(before, after)).toEqual({
      added: [],
      removed: [],
      changed: ['subject-areas/catalog.yaml'],
    });
    expect(await membersIn(after, 'catalog')).toEqual([
      'category',
      'order',
      'product',
      'product_tag',
      'tag',
    ]);

    // In catalog, order has no layout node: the grid places it under the
    // layout's boxes (F09 appendix E.2), and opening the tab writes nothing.
    await openArea(page, 'catalog');
    const view = await idleView(page);
    // product_tag (physical only) is not drawn under logical names; its
    // two-row box (40 + 77) ends above product's, the lowest of the layout.
    const placed = view.nodes.filter((node) =>
      ['category', 'product', 'tag'].includes(node.id),
    );
    expect(placed).toHaveLength(3);
    const bottom = Math.max(...placed.map((node) => node.y + node.height));
    expect(bottom).toBe(40 + 131);
    const order = view.nodes.find((node) => node.id === 'order');
    expect(order?.kind).toBe('entity');
    expect({ x: order?.x, y: order?.y }).toEqual({ x: 40, y: bottom + 80 });
    expect(await opfsTexts(page, EXAMPLE)).toEqual(after);
    expect(Object.keys((await nodesIn(after, 'catalog')) ?? {})).not.toContain(
      'order',
    );
  });
});

/** The delete dialog's title and text lines, and which of its buttons are there. */
async function deleteDialog(page: Page) {
  const dialog = page.getByTestId('dialog-delete');
  await expect(dialog).toBeVisible();
  return {
    title: await dialog.locator('.dialog-title').innerText(),
    lines: await dialog.locator('.dialog-text').allInnerTexts(),
    buttons: await dialog
      .locator('button[data-testid]')
      .evaluateAll((buttons) =>
        buttons.map((button) => button.getAttribute('data-testid')),
      ),
  };
}

/** Clicks the canvas box of `testId` and presses Delete there (FR-10). */
async function pressDeleteOn(page: Page, testId: string): Promise<void> {
  await page.getByTestId(testId).click();
  await page.keyboard.press('Delete');
}

/** The second line of tag's delete dialog (appendix E.3). */
const TAG_CASCADE =
  '모델에서 지우면 관계 2개, 주제영역 1곳의 자리와 자식 엔터티의 이주된 속성도 없어집니다.';

test.describe('F10 엔터티 지우기 (FR-10·16·20, AC-11)', () => {
  test('AC-11: in catalog, Delete on tag offers both; 이 주제영역에서 빼기 is subjectArea.removeEntities and entities/tag.yaml stays', async ({
    page,
  }) => {
    await openExample(page);
    await openArea(page, 'catalog');
    await whenIdle(page);
    const before = await opfsTexts(page, EXAMPLE);
    const mark = await logMark(page);

    await pressDeleteOn(page, 'node-tag');
    expect(await deleteDialog(page)).toEqual({
      title: '태그 지우기',
      lines: [
        '이 주제영역에서만 빼거나 모델에서 지울 수 있습니다.',
        TAG_CASCADE,
      ],
      buttons: [
        'dialog-delete-remove-from-area',
        'dialog-delete-entity',
        'dialog-delete-cancel',
      ],
    });
    await page.getByTestId('dialog-delete-remove-from-area').click();
    await expect(page.getByTestId('dialog-delete')).toHaveCount(0);
    await expect(page.getByTestId('node-tag')).toHaveCount(0);
    await whenIdle(page);

    expect(await logSince(page, mark)).toEqual([
      {
        seq: mark + 1,
        kind: 'execute',
        origin: 'ui',
        model: '',
        command: {
          type: 'subjectArea.removeEntities',
          id: 'catalog',
          entities: ['tag'],
        },
        ok: true,
        changed: true,
      },
    ]);
    const after = await opfsTexts(page, EXAMPLE);
    expect(fileChanges(before, after)).toEqual({
      added: [],
      removed: [],
      changed: ['layouts/catalog.json', 'subject-areas/catalog.yaml'],
    });
    expect(after['entities/tag.yaml']).toBe(before['entities/tag.yaml']);
    expect(await membersIn(after, 'catalog')).not.toContain('tag');
    expect(Object.keys((await nodesIn(after, 'catalog')) ?? {})).not.toContain(
      'tag',
    );
  });

  test('AC-11: 모델에서 지우기 is entity.delete: tag and its two relationships are gone, no issue, and validate passes', async ({
    page,
  }) => {
    await openExample(page);
    await openArea(page, 'catalog');
    await whenIdle(page);
    const before = await opfsTexts(page, EXAMPLE);
    const mark = await logMark(page);

    await pressDeleteOn(page, 'node-tag');
    await expect(page.getByTestId('dialog-delete')).toBeVisible();
    await page.getByTestId('dialog-delete-entity').click();
    await expect(page.getByTestId('node-tag')).toHaveCount(0);
    await whenIdle(page);

    expect(await logSince(page, mark)).toEqual([
      {
        seq: mark + 1,
        kind: 'execute',
        origin: 'ui',
        model: '',
        command: { type: 'entity.delete', id: 'tag' },
        ok: true,
        changed: true,
      },
    ]);
    const after = await opfsTexts(page, EXAMPLE);
    expect(fileChanges(before, after)).toEqual({
      added: [],
      removed: [
        'entities/tag.yaml',
        'relationships/product_has_tag.yaml',
        'relationships/product_tag_tag.yaml',
      ],
      changed: [
        'entities/product_tag.yaml',
        'layouts/catalog.json',
        'subject-areas/catalog.yaml',
      ],
    });
    expect((await idleState(page)).issues).toEqual({ errors: 0, warnings: 0 });
    expect(
      await page.evaluate(() =>
        (
          window as unknown as {
            __erd: { issues(): readonly { severity: string }[] };
          }
        ).__erd
          .issues()
          .filter((issue) => issue.severity === 'error'),
      ),
    ).toEqual([]);
    const run = await validateOpfs(page, EXAMPLE);
    expect({ code: run.code, stderr: run.stderr }).toEqual({
      code: 0,
      stderr: '',
    });
  });

  test('AC-11·22: the whole tab and an outside box offer 모델에서 지우기 only; 취소 runs nothing', async ({
    page,
  }) => {
    await openExample(page);
    await page.getByTestId('tree-all').click();
    await expect.poll(async () => (await idleState(page)).activeTab).toBe('*');
    await whenIdle(page);
    const before = await opfsTexts(page, EXAMPLE);
    const mark = await logMark(page);

    await pressDeleteOn(page, 'node-tag');
    expect(await deleteDialog(page)).toEqual({
      title: '태그 지우기',
      lines: ['모델에서 지웁니다.', TAG_CASCADE],
      buttons: ['dialog-delete-entity', 'dialog-delete-cancel'],
    });
    await page.getByTestId('dialog-delete-cancel').click();
    await expect(page.getByTestId('dialog-delete')).toHaveCount(0);

    // tag is drawn in sales as an outside box (a relationship of product's).
    await openArea(page, 'sales');
    await pressDeleteOn(page, 'ghost-tag');
    expect(await deleteDialog(page)).toEqual({
      title: '태그 지우기',
      lines: [
        '이 엔터티는 이 주제영역에 없습니다. 모델에서 지울 수만 있습니다.',
        TAG_CASCADE,
      ],
      buttons: ['dialog-delete-entity', 'dialog-delete-cancel'],
    });
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('dialog-delete')).toHaveCount(0);
    await whenIdle(page);

    expect(await logSince(page, mark)).toEqual([]);
    expect(await opfsTexts(page, EXAMPLE)).toEqual(before);
  });
});

test.describe('F10 OPFS의 쓰기 권한 (FR-05·06·20, AC-18)', () => {
  test('AC-18: the example (OPFS) is edited and saved with no permission asked', async ({
    page,
  }) => {
    // Records the page's permission calls on folder and file handles with
    // their mode. F09 probes the folder's read permission (`probeRoot`); a
    // write permission is neither queried nor asked for an OPFS folder.
    await page.addInitScript(() => {
      const calls = { present: false, made: [] as string[] };
      (
        window as unknown as { __permissionCalls: typeof calls }
      ).__permissionCalls = calls;
      const proto = (
        globalThis as unknown as {
          FileSystemHandle?: { prototype: Record<string, unknown> };
        }
      ).FileSystemHandle?.prototype;
      if (proto === undefined) return;
      calls.present =
        typeof proto.requestPermission === 'function' &&
        typeof proto.queryPermission === 'function';
      for (const name of ['queryPermission', 'requestPermission']) {
        const original = proto[name] as (...rest: unknown[]) => unknown;
        proto[name] = function (this: unknown, descriptor?: { mode?: string }) {
          calls.made.push(`${name}:${descriptor?.mode ?? 'read'}`);
          return original.call(this, descriptor);
        };
      }
    });
    /** The calls other than the read-permission queries. */
    const permissionCalls = () =>
      page.evaluate(() => {
        const calls = (
          window as unknown as {
            __permissionCalls: { present: boolean; made: string[] };
          }
        ).__permissionCalls;
        return {
          present: calls.present,
          other: calls.made.filter((call) => call !== 'queryPermission:read'),
        };
      });
    await openExample(page);
    await openArea(page, 'sales');
    expect((await idleState(page)).edit.permission).toBe('granted');
    await page.getByTestId('entity-row-order').click();
    const mark = await logMark(page);

    const add = page.getByTestId('attr-add');
    await add.fill('메모');
    await add.press('Enter');
    await expect(add).toHaveValue('');
    await whenIdle(page);

    expect(await permissionCalls()).toEqual({ present: true, other: [] });
    const lines = await logSince(page, mark);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      kind: 'execute',
      command: { type: 'attribute.create', entity: 'order', name: '메모' },
      ok: true,
    });
    const state = await idleState(page);
    expect(state.notices).toEqual([]);
    expect(state.edit).toEqual({
      permission: 'granted',
      save: 'saved',
      pending: false,
      canUndo: true,
      canRedo: false,
    });
    await expect(page.getByTestId('sync-status')).toHaveAttribute(
      'data-state',
      'saved',
    );
    const order = await entityIn(await opfsTexts(page, EXAMPLE), 'order');
    expect(order?.attributes.at(-1)?.name).toBe('메모');
  });
});

/** The new box's top left for the canvas center now (FR-09): the center in flow coordinates less (98, 16), rounded. */
const centerPlace = (page: Page) =>
  page.evaluate(() => {
    const canvas = document
      .querySelector('[data-testid="canvas"]')!
      .getBoundingClientRect();
    const flow = document.querySelector('.react-flow')!.getBoundingClientRect();
    const viewport = new DOMMatrixReadOnly(
      getComputedStyle(document.querySelector('.react-flow__viewport')!)
        .transform,
    );
    const center = {
      x: canvas.left + canvas.width / 2,
      y: canvas.top + canvas.height / 2,
    };
    return {
      x: Math.round((center.x - flow.left - viewport.e) / viewport.a - 80),
      y: Math.round((center.y - flow.top - viewport.f) / viewport.d - 13),
    };
  });

/** The `layout.placeNodes` place of `id` in the create batch `line` logged. */
function placeIn(line: LogLine | undefined, id: string) {
  const command = (line as { command?: unknown } | undefined)?.command as
    | { commands: { nodes?: Record<string, { x: number; y: number }> }[] }
    | undefined;
  return command?.commands[1]?.nodes?.[id];
}

test.describe('F10 새 엔터티 폼 (FR-09·20, AC-20)', () => {
  test('AC-20: the ID is offered, a wrong one is told with no command, and a taken one gives the core’s words with the form kept', async ({
    page,
  }) => {
    await openExample(page);
    await openArea(page, 'sales');
    await whenIdle(page);
    const before = await opfsTexts(page, EXAMPLE);
    const mark = await logMark(page);

    await page.getByTestId('add-entity').click();
    const id = page.getByTestId('new-entity-id');
    await page.getByTestId('new-entity-name').fill('고객');
    await expect(id).toHaveAttribute('placeholder', 'gogaek');
    await page.getByTestId('new-entity-physical').fill('CUSTOMER');
    await expect(id).toHaveAttribute('placeholder', 'customer_2');

    await id.fill('Bad ID');
    await page.getByTestId('new-entity-create').click();
    await expect(page.getByTestId('new-entity-error')).toHaveText(
      'ID는 영문 소문자·숫자·_·-로 63자까지입니다',
    );
    await whenIdle(page);
    expect(await logSince(page, mark)).toEqual([]);

    await id.fill('order');
    await expect(page.getByTestId('new-entity-error')).toHaveCount(0);
    await page.getByTestId('new-entity-create').click();
    await expect(page.getByTestId('new-entity-error')).toBeVisible();
    await whenIdle(page);
    const lines = await logSince(page, mark);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      seq: mark + 1,
      kind: 'execute',
      origin: 'ui',
      ok: false,
      code: 'id-taken',
    });
    const command = (lines[0] as { command: unknown }).command;
    expect(command).toMatchObject({
      type: 'batch',
      commands: [
        {
          type: 'entity.create',
          id: 'order',
          name: '고객',
          physical: { name: 'CUSTOMER' },
          subjectArea: 'sales',
        },
        { type: 'layout.placeNodes', subjectArea: 'sales' },
      ],
    });
    const answer = await coreAnswer(before, command);
    if (answer.ok) throw new Error('The core took a second order');
    await expect(page.getByTestId('new-entity-error')).toHaveText(
      refusalText(answer.message),
    );
    await expect(page.getByTestId('new-entity-form')).toBeVisible();
    await expect(page.getByTestId('new-entity-name')).toHaveValue('고객');
    await expect(page.getByTestId('new-entity-physical')).toHaveValue(
      'CUSTOMER',
    );
    await expect(id).toHaveValue('order');
    expect(await opfsTexts(page, EXAMPLE)).toEqual(before);
  });

  test('AC-20: a new box goes to the canvas center, and one more at the same place 24 right and down', async ({
    page,
  }) => {
    await openExample(page);
    await openArea(page, 'sales');
    await whenIdle(page);
    const taken = (await idleView(page)).nodes.map((node) => ({
      x: node.x,
      y: node.y,
    }));
    const center = await centerPlace(page);
    expect(taken).not.toContainEqual(center);
    const mark = await logMark(page);

    await createEntity(page, { name: '배송', physical: 'DELIVERY' });
    await expect(page.getByTestId('node-delivery')).toBeVisible();
    await whenIdle(page);
    const first = placeIn((await logSince(page, mark))[0], 'delivery');
    expect(first).toEqual(center);

    // Revealed, the new box is at the center: another lands on it, so it moves.
    expect(await centerPlace(page)).toEqual(first);
    await createEntity(page, { name: '배송항목', physical: 'DELIVERY_ITEM' });
    await expect(page.getByTestId('node-delivery_item')).toBeVisible();
    await whenIdle(page);
    const lines = await logSince(page, mark);
    expect(lines.map((line) => line.kind === 'execute' && line.ok)).toEqual([
      true,
      true,
    ]);
    expect(placeIn(lines[1], 'delivery_item')).toEqual({
      x: first!.x + 24,
      y: first!.y + 24,
    });
    const view = await idleView(page);
    const at = (id: string) => {
      const node = view.nodes.find((item) => item.id === id)!;
      return { x: node.x, y: node.y };
    };
    expect(at('delivery')).toEqual(first);
    expect(at('delivery_item')).toEqual({ x: first!.x + 24, y: first!.y + 24 });
  });

  test('AC-20: with the schema filter on, the new entity (no schema) is revealed: the filter goes', async ({
    page,
  }) => {
    const files = exampleText();
    files['model.yaml'] += 'schemas:\n  - name: shop\n';
    const order = files['entities/order.yaml'];
    if (!order.includes('physical:\n  name: ORDERS\n')) {
      throw new Error('order has no ORDERS physical name');
    }
    files['entities/order.yaml'] = order.replace(
      'physical:\n  name: ORDERS\n',
      'physical:\n  name: ORDERS\n  schema: shop\n',
    );
    await page.goto('/');
    await openOpfsText(page, 'schema-copy', files);
    await expect.poll(async () => (await idleState(page)).status).toBe('ready');
    await openArea(page, 'sales');
    await page.getByTestId('schema-filter').selectOption({ label: 'shop' });
    await expect
      .poll(async () => (await idleState(page)).schemaFilter)
      .toBe('shop');
    expect(
      (await idleView(page)).nodes
        .filter((node) => node.kind === 'entity')
        .map((node) => node.id),
    ).toEqual(['order']);

    await createEntity(page, { name: '배송', physical: 'DELIVERY' });
    await expect(page.getByTestId('node-delivery')).toBeVisible();
    const state = await idleState(page);
    expect(state.schemaFilter).toBeUndefined();
    expect(state.selection).toEqual({ entity: 'delivery' });
    await expect(
      page.getByTestId('schema-filter').locator('option:checked'),
    ).toHaveText('전체 스키마');
    const files2 = await opfsTexts(page, 'schema-copy');
    expect((await entityIn(files2, 'delivery'))?.name).toBe('배송');
  });
});
