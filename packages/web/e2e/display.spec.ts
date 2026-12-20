/**
 * 탭의 표시 설정(F10 FR-12·20, AC-15, 결정 18). 쓰기 권한이 있는 예제(OPFS)에서
 * 세그먼트는 `layout.update` 하나이고 그 탭의 배치 파일만 바뀐다. 드러내기의
 * 이름 전환은 이 창의 덮어쓰기라 기록과 파일이 그대로다. 쓰기 권한이 `prompt`인
 * 폴더에서 이름 전환이 명령도 권한 요청도 없이 보기만 바꾸는 것은 계획 2.20의
 * 가짜 핸들 단위 시험(`src/state/edit-session.test.ts`의 "AC-15 표시 설정")이
 * 닫는다(E2E의 OPFS는 언제나 쓸 수 있다).
 */
import { expect, test, type Page } from '@playwright/test';
import { idleView, openArea, openExample } from './support/canvas';
import { EXAMPLE } from './support/example';
import { fileChanges, opfsHex, opfsTexts } from './support/files';
import { erdReady, idleState, whenIdle } from './support/idle';
import { logMark, logSince } from './support/log';

/** The radio of `group` (`names` or `level`) checked now. */
const checked = (page: Page, group: 'names' | 'level') =>
  page
    .locator(`[data-testid^="${group}-"][aria-checked="true"]`)
    .getAttribute('data-testid');

/** A new page of the same context: the remembered folder and tab open again. */
async function reload(page: Page): Promise<void> {
  await page.goto('about:blank');
  await page.goto('/');
  await erdReady(page);
  await expect.poll(async () => (await idleState(page)).status).toBe('ready');
}

/** The one command line a segment press gives (appendix C.2). */
const updateLine = (
  seq: number,
  subjectArea: string,
  display: { names?: string; level?: string },
) => ({
  seq,
  kind: 'execute',
  origin: 'ui',
  model: '',
  command: { type: 'layout.update', subjectArea, set: { display } },
  ok: true,
  changed: true,
});

/** The parsed layout file `path` of the example in OPFS. */
async function layoutIn(page: Page, path: string) {
  return JSON.parse((await opfsTexts(page, EXAMPLE))[path]) as Record<
    string,
    unknown
  >;
}

test.describe('F10 표시 설정 (FR-12·20, AC-15)', () => {
  test('AC-15: names-physical in catalog is one layout.update; only layouts/catalog.json changes, display before nodes, and a reload shows physical names', async ({
    page,
  }) => {
    await openExample(page);
    await openArea(page, 'catalog');
    await whenIdle(page);
    const bytes = await opfsHex(page, EXAMPLE);
    const before = await layoutIn(page, 'layouts/catalog.json');
    expect(before.display).toBeUndefined();
    const mark = await logMark(page);

    await page.getByTestId('names-physical').click();
    await whenIdle(page);

    expect(await logSince(page, mark)).toEqual([
      updateLine(mark + 1, 'catalog', { names: 'physical' }),
    ]);
    expect(fileChanges(bytes, await opfsHex(page, EXAMPLE))).toEqual({
      added: [],
      removed: [],
      changed: ['layouts/catalog.json'],
    });
    const after = await layoutIn(page, 'layouts/catalog.json');
    expect(after).toEqual({ ...before, display: { names: 'physical' } });
    // The schema's key order: display comes before nodes (appendix A.4).
    expect(Object.keys(after)).toEqual([
      'formatVersion',
      'subjectArea',
      'display',
      'nodes',
    ]);
    expect(await checked(page, 'names')).toBe('names-physical');

    await reload(page);
    const state = await idleState(page);
    expect(state.activeTab).toBe('catalog');
    expect(state.names).toBe('physical');
    expect(await checked(page, 'names')).toBe('names-physical');
    const titles = Object.fromEntries(
      (await idleView(page)).nodes.map((node) => [node.id, node.title]),
    );
    expect(titles.product).toBe('PRODUCT');
    expect(titles.product_tag).toBe('PRODUCT_TAG');
  });

  test('AC-15: level-key in party, which has no layout, adds layouts/party.json alone with empty nodes', async ({
    page,
  }) => {
    await openExample(page);
    await openArea(page, 'party');
    await whenIdle(page);
    const bytes = await opfsHex(page, EXAMPLE);
    const mark = await logMark(page);

    await page.getByTestId('level-key').click();
    await whenIdle(page);

    expect(await logSince(page, mark)).toEqual([
      updateLine(mark + 1, 'party', { level: 'key' }),
    ]);
    expect(fileChanges(bytes, await opfsHex(page, EXAMPLE))).toEqual({
      added: ['layouts/party.json'],
      removed: [],
      changed: [],
    });
    expect((await opfsTexts(page, EXAMPLE))['layouts/party.json']).toBe(
      [
        '{',
        '  "formatVersion": "0.1",',
        '  "subjectArea": "party",',
        '  "display": {',
        '    "level": "key"',
        '  },',
        '  "nodes": {}',
        '}',
        '',
      ].join('\n'),
    );
    expect(await checked(page, 'level')).toBe('level-key');
    // No node was placed: the four stay on the grid.
    expect(
      (await idleView(page)).nodes.filter((n) => n.kind === 'entity'),
    ).toHaveLength(4);
  });

  test('AC-15: revealing product_tag turns catalog physical with no command and no file changed; level-key then writes the level alone and the turn stays', async ({
    page,
  }) => {
    await openExample(page);
    // party has no box or ghost of product_tag: revealing it opens catalog.
    await openArea(page, 'party');
    await whenIdle(page);
    expect(await checked(page, 'names')).toBe('names-logical');
    const bytes = await opfsHex(page, EXAMPLE);
    const mark = await logMark(page);

    // product_tag is physical-only: revealing it turns its tab to physical names.
    await page.getByTestId('entity-row-product_tag').click();
    await whenIdle(page);
    const state = await idleState(page);
    expect(state.activeTab).toBe('catalog');
    expect(state.selection).toEqual({ entity: 'product_tag' });
    expect(state.names).toBe('physical');
    expect(await checked(page, 'names')).toBe('names-physical');
    expect(await logSince(page, mark)).toEqual([]);
    expect(fileChanges(bytes, await opfsHex(page, EXAMPLE))).toEqual({
      added: [],
      removed: [],
      changed: [],
    });

    // Only the axis pressed is written and its override dropped: the
    // revealed names stay this window's (FR-12).
    await page.getByTestId('level-key').click();
    await whenIdle(page);
    expect(await logSince(page, mark)).toEqual([
      updateLine(mark + 1, 'catalog', { level: 'key' }),
    ]);
    expect(fileChanges(bytes, await opfsHex(page, EXAMPLE))).toEqual({
      added: [],
      removed: [],
      changed: ['layouts/catalog.json'],
    });
    expect((await layoutIn(page, 'layouts/catalog.json')).display).toEqual({
      level: 'key',
    });
    expect((await idleState(page)).names).toBe('physical');
    expect(await checked(page, 'level')).toBe('level-key');

    // A reload drops the window's turn: catalog's layout has no names.
    await reload(page);
    const reloaded = await idleState(page);
    expect(reloaded.activeTab).toBe('catalog');
    expect(reloaded.names).toBe('logical');
    expect(reloaded.level).toBe('key');
  });
});
