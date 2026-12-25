import { expect, test, type Page } from '@playwright/test';
import { openArea, openExample } from './support/canvas';
import { whenIdle } from './support/idle';

/** The heights of the elements matching `selector`. */
const heights = (page: Page, selector: string) =>
  page
    .locator(selector)
    .evaluateAll((elements) =>
      elements.map((element) => element.getBoundingClientRect().height),
    );

/**
 * The texts in sight below 4.5:1 (3:1 for large text: 24px, or 18.66px
 * bold) against what they sit on: the first opaque background up the tree,
 * with the see-through ones over it blended in. Colors are read through a
 * canvas, so oklch() and color-mix() count as the browser draws them. Text
 * of a control at reduced opacity (an inactive one, which WCAG leaves out),
 * hidden text and SVG text (the canvas's line counts) are not looked at.
 */
const lowContrast = (page: Page) =>
  page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const paint = canvas.getContext('2d', { willReadFrequently: true })!;
    const rgba = (css: string): number[] => {
      paint.clearRect(0, 0, 1, 1);
      paint.fillStyle = 'transparent';
      paint.fillStyle = css;
      paint.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = paint.getImageData(0, 0, 1, 1).data;
      return [r!, g!, b!, a! / 255];
    };
    const over = (top: number[], below: number[]) =>
      [0, 1, 2].map((k) => top[k]! * top[3]! + below[k]! * (1 - top[3]!));
    const luminance = (rgb: number[]) => {
      const [r, g, b] = rgb.map((c) => {
        const v = c / 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const ratio = (a: number[], b: number[]) => {
      const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (light! + 0.05) / (dark! + 0.05);
    };
    /** The opaque color behind `element`. */
    const backdrop = (element: Element): number[] => {
      const layers: number[][] = [];
      for (let at: Element | null = element; at; at = at.parentElement) {
        const color = rgba(getComputedStyle(at).backgroundColor);
        if (color[3]! > 0) layers.push(color);
        if (color[3] === 1) break;
      }
      let result = [255, 255, 255];
      for (const layer of layers.reverse()) result = over(layer, result);
      return result;
    };
    const faded = (element: Element) => {
      for (let at: Element | null = element; at; at = at.parentElement) {
        if (Number(getComputedStyle(at).opacity) < 1) return true;
      }
      return false;
    };
    const low: string[] = [];
    const seen = new Set<Element>();
    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
    );
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const element = node.parentElement;
      if (!element || seen.has(element)) continue;
      if ((node.textContent ?? '').trim() === '') continue;
      seen.add(element);
      if (element.closest('svg, .visually-hidden, [hidden]')) continue;
      const box = element.getBoundingClientRect();
      if (box.width < 2 || box.height < 2) continue;
      if (box.bottom < 0 || box.top > innerHeight) continue;
      if (box.right < 0 || box.left > innerWidth) continue;
      const style = getComputedStyle(element);
      if (style.visibility !== 'visible' || faded(element)) continue;
      const text = rgba(style.color);
      const back = backdrop(element);
      const size = parseFloat(style.fontSize);
      const large =
        size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
      const found = ratio(over(text, back), back);
      if (found < (large ? 3 : 4.5)) {
        low.push(
          `${element.getAttribute('data-testid') ?? `${element.tagName.toLowerCase()}.${element.className}`} "${(node.textContent ?? '').trim().slice(0, 20)}" ${found.toFixed(2)}`,
        );
      }
    }
    return low;
  });

test.describe('AC-25 접근성', () => {
  test.beforeEach(async ({ page }) => {
    await openExample(page);
    await openArea(page, 'sales');
    await page.getByTestId('entity-row-order').click();
    await whenIdle(page);
  });

  test('AC-25: the canvas tabs are 44px, the panels’ rows and tabs 28px or more; buttons 40px, small 32px, in the panels 28px and 24px (단계 5)', async ({
    page,
  }) => {
    for (const [selector, least] of [
      ['[data-testid^="entity-row-"]', 28],
      ['[data-testid="tab-bar"] [role="tab"]', 44],
      ['[data-testid^="panel-tab-"]', 32],
      ['[role="treeitem"] > .tree-row', 28],
      ['[data-testid^="relationship-row-"]', 28],
    ] as const) {
      const found = await heights(page, selector);
      expect(found.length, selector).toBeGreaterThan(0);
      for (const height of found)
        expect(height, selector).toBeGreaterThanOrEqual(least);
    }
    // 1280px wide (Playwright's window): the top bar's text buttons, not the icons under 1280px.
    for (const selector of [
      '[data-testid="top-bar"] button:not([data-testid="undo"], [data-testid="redo"], [role="radio"])',
    ]) {
      const found = await heights(page, selector);
      expect(found.length, selector).toBeGreaterThan(0);
      expect(new Set(found), selector).toEqual(new Set([40]));
    }
    expect(await heights(page, '[data-testid="search-input"]')).toEqual([28]);
    // Every Design System button on the page: 32px small, else 40px; in the panels 24px and 28px.
    const buttons = await page.locator('.button').evaluateAll((elements) =>
      elements.map((element) => ({
        id:
          element.getAttribute('data-testid') ??
          element.textContent ??
          element.className,
        small: element.classList.contains('small'),
        panel: element.closest('.left-panel, .right-panel-body') !== null,
        height: element.getBoundingClientRect().height,
      })),
    );
    expect(buttons.length).toBeGreaterThan(5);
    for (const button of buttons) {
      const [small, full] = button.panel ? [24, 28] : [32, 40];
      expect(button.height, button.id).toBe(button.small ? small : full);
    }
    const small = await heights(
      page,
      '[data-testid="undo"], [data-testid="redo"]',
    );
    expect(small).toEqual([32, 32]);
    expect(await heights(page, '[data-testid="add-entity"]')).toEqual([32]);
    // 단계 5: the canvas's zoom buttons and the segments' radios.
    expect(
      await heights(page, '[data-testid="zoom-in"], [data-testid="zoom-out"]'),
    ).toEqual([32, 32]);
    expect(
      new Set(await heights(page, '[data-testid="top-bar"] [role="radio"]')),
    ).toEqual(new Set([32]));
  });

  test('단계 4 리뷰 1회차: the undo and redo icons are 16×16; undo stays put as the save state changes', async ({
    page,
  }) => {
    const icons = await page
      .locator('[data-testid="undo"] svg, [data-testid="redo"] svg')
      .evaluateAll((elements) =>
        elements.map((element) => {
          const rect = element.getBoundingClientRect();
          return [rect.width, rect.height];
        }),
      );
    expect(icons).toEqual([
      [16, 16],
      [16, 16],
    ]);
    const sync = page.getByTestId('sync-status');
    await expect(sync).toHaveAttribute('data-state', 'same');
    const undoX = () =>
      page
        .getByTestId('undo')
        .evaluate((element) => element.getBoundingClientRect().left);
    const before = await undoX();
    await page.evaluate(() =>
      (
        window as unknown as {
          __erd: { execute(command: unknown): Promise<unknown> };
        }
      ).__erd.execute({
        type: 'entity.update',
        id: 'order',
        set: { name: '주문서' },
      }),
    );
    await whenIdle(page);
    await expect(sync).toHaveAttribute('data-state', 'saved');
    expect(await undoX()).toBe(before);
    // The dot keeps its size; the text is whole in sight (단계 4 리뷰 2회차:
    // no title stands in for a cut text).
    const dot = await page
      .locator('.sync-dot')
      .evaluate((element) => element.getBoundingClientRect().width);
    expect(dot).toBe(6);
    await expect(sync).toHaveText('파일에 저장됨');
    await expect(sync).not.toHaveAttribute('title');
  });

  test('F10 FR-17: the dialog buttons are 40px and show the Design System ring when Tab reaches them', async ({
    page,
  }) => {
    await page.getByTestId('entity-delete').click();
    const dialog = page.getByTestId('dialog-delete');
    await expect(dialog).toBeVisible();
    expect(await heights(page, '[data-testid="dialog-delete"] button')).toEqual(
      [40, 40, 40],
    );
    const rings: string[] = [];
    for (let k = 0; k < 3; k += 1) {
      await page.keyboard.press('Tab');
      const focus = await page.evaluate(() => {
        const element = document.activeElement!;
        return {
          inside:
            element.closest('[data-testid="dialog-delete"]') !== null &&
            element.tagName === 'BUTTON',
          ring: /oklab\([^)]*\) 0px 0px 0px 3px/.test(
            getComputedStyle(element).boxShadow,
          ),
          id: element.getAttribute('data-testid') ?? '',
        };
      });
      expect(focus.inside, focus.id).toBe(true);
      if (focus.ring) rings.push(focus.id);
    }
    expect(rings.sort()).toEqual([
      'dialog-delete-cancel',
      'dialog-delete-entity',
      'dialog-delete-remove-from-area',
    ]);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });

  test('F10 FR-13: the attribute table is 키·이름·타입·NOT NULL and the order buttons; nothing scrolls sideways at 420px or 320px', async ({
    page,
  }) => {
    // The accessible names of the heads (NOT NULL reads NN in its narrow column).
    const table = page.getByTestId('attr-table');
    await expect(table.getByRole('columnheader')).toHaveCount(5);
    for (const name of ['키', '이름', '타입', 'NOT NULL', '순서']) {
      await expect(
        table.getByRole('columnheader', { name, exact: true }),
        name,
      ).toHaveCount(1);
    }
    const rows = page.locator('[data-testid="attr-table"] tbody tr');
    await expect(rows).toHaveCount(7);
    const ids = await rows.evaluateAll((elements) =>
      elements.map((element) => element.getAttribute('data-testid')!),
    );
    for (const row of ids) {
      for (const cell of ['pk', 'name', 'type', 'notnull', 'up', 'down']) {
        await expect(page.getByTestId(`${row}-${cell}`), cell).toBeVisible();
      }
    }
    await page.getByTestId('attr-row-ord_dtm').click();
    await expect(page.getByTestId('attr-form')).toBeVisible();
    /** The panel's width, whether its content scrolls sideways, and buttons past its right edge. */
    const fits = () =>
      page.getByTestId('right-panel').evaluate((panel) => {
        const content = panel.querySelector('.panel-content')!;
        const edge = content.getBoundingClientRect().right;
        return {
          width: panel.clientWidth,
          sideways: content.scrollWidth > content.clientWidth,
          past: [
            ...content.querySelectorAll<HTMLElement>(
              '[data-testid$="-up"], [data-testid$="-down"], [data-testid$="-notnull"]',
            ),
          ]
            .filter((element) => element.getBoundingClientRect().right > edge)
            .map((element) => element.getAttribute('data-testid')),
        };
      });
    expect(await fits()).toEqual({ width: 420, sideways: false, past: [] });
    /** The narrowest name and type cells: each at least 72px wide. */
    const columns = () =>
      page.getByTestId('attr-table').evaluate((table) => {
        const widths = (selector: string) =>
          Math.min(
            ...[...table.querySelectorAll(selector)].map(
              (cell) => cell.getBoundingClientRect().width,
            ),
          );
        return { name: widths('td.attr-name'), type: widths('td.attr-type') };
      });
    /** The page itself does not scroll: only the panels do (the hidden head stays inside). */
    const pageFits = () =>
      page.evaluate(() => ({
        height: document.documentElement.scrollHeight === window.innerHeight,
        top: window.scrollY,
      }));
    expect(await pageFits()).toEqual({ height: true, top: 0 });
    const resizer = page.getByTestId('right-panel-resizer');
    await resizer.focus();
    // Right narrows the panel 16px a press, down to 320.
    for (let k = 0; k < 8; k += 1) await resizer.press('ArrowRight');
    expect(await fits()).toEqual({ width: 320, sideways: false, past: [] });
    const narrow = await columns();
    expect(narrow.name, 'name').toBeGreaterThanOrEqual(72);
    expect(narrow.type, 'type').toBeGreaterThanOrEqual(72);
    expect(await pageFits()).toEqual({ height: true, top: 0 });
  });

  test('F10 FR-13·14: at 320px a 63-character ID wraps in the form heads, and a cell’s error is a row the table’s width', async ({
    page,
  }) => {
    // The longest IDs the format takes (63 characters, no place to break).
    const entity = 'e'.repeat(63);
    const attribute = 'a'.repeat(63);
    const result = await page.evaluate(
      ({ entity, attribute }) =>
        (
          window as unknown as {
            __erd: { execute(command: unknown): Promise<{ ok: boolean }> };
          }
        ).__erd.execute({
          type: 'batch',
          commands: [
            {
              type: 'entity.create',
              id: entity,
              name: '긴 엔터티',
              subjectArea: 'sales',
            },
            {
              type: 'attribute.create',
              entity,
              id: attribute,
              name: '긴 속성',
            },
          ],
        }),
      { entity, attribute },
    );
    expect(result.ok).toBe(true);
    await whenIdle(page);
    await page.getByTestId(`entity-row-${entity}`).click();
    await whenIdle(page);
    const resizer = page.getByTestId('right-panel-resizer');
    await resizer.focus();
    for (let k = 0; k < 8; k += 1) await resizer.press('ArrowRight');
    /** The panel's width and whether its content scrolls sideways. */
    const fits = () =>
      page.getByTestId('right-panel').evaluate((panel) => {
        const content = panel.querySelector('.panel-content')!;
        return {
          width: panel.clientWidth,
          sideways: content.scrollWidth > content.clientWidth,
        };
      });
    await expect(page.getByTestId('entity-id')).toHaveText(entity);
    expect(await fits()).toEqual({ width: 320, sideways: false });
    await page.getByTestId(`attr-row-${attribute}`).click();
    await expect(page.getByTestId('attr-id')).toHaveText(attribute);
    expect(await fits()).toEqual({ width: 320, sideways: false });

    // A type the cell cannot read: its text under the row, across the table.
    const type = page.getByTestId(`attr-row-${attribute}-type`);
    await type.click();
    await type.fill('???');
    await type.press('Enter');
    const error = page.getByTestId(`attr-row-${attribute}-type-error`);
    await expect(error).toBeVisible();
    const shape = await error.evaluate((element) => {
      const table = element.closest('table')!.getBoundingClientRect();
      const tokens = [...element.querySelectorAll('.error-token')];
      const line = getComputedStyle(element).lineHeight;
      return {
        // 단계 5 리뷰 1회차: the Design System's 보조 (12/16), lines counted by it.
        line,
        // The table less its cell's 8px sides (단계 5: the Design System's
        // table): the whole width, not the type column.
        wide: element.getBoundingClientRect().width >= table.width - 16 - 0.5,
        lines: Math.round(
          element.getBoundingClientRect().height / parseFloat(line),
        ),
        tokens: tokens.map((token) => token.getClientRects().length),
      };
    });
    expect(shape.line, 'line height').toBe('16px');
    expect(shape.wide, 'wide').toBe(true);
    expect(shape.lines, 'lines').toBeLessThanOrEqual(3);
    expect(shape.tokens, 'tokens on one line').toEqual([1, 1]);
    // Korean words stay whole (a word longer than the row still breaks).
    expect(
      await error.evaluate((element) => {
        const style = getComputedStyle(element.closest('td')!);
        return [style.wordBreak, style.overflowWrap];
      }),
    ).toEqual(['keep-all', 'anywhere']);
    expect(await fits()).toEqual({ width: 320, sideways: false });
    // The open input is not crowded by the domain list's arrow (a pseudo
    // element the computed style does not reach: its rule is checked).
    const hidden = await page.evaluate(() =>
      [...document.styleSheets].some((sheet) =>
        [...sheet.cssRules].some(
          (rule) =>
            rule instanceof CSSStyleRule &&
            rule.selectorText.includes('.attr-table') &&
            rule.selectorText.includes('::-webkit-calendar-picker-indicator') &&
            rule.style.display === 'none',
        ),
      ),
    );
    expect(hidden).toBe(true);
  });

  test('F10 FR-13: at 320px a long physical name breaks at its _, not inside a word that fits; no _ stands alone, and one starts a line only when it cannot end the one before; ORD_NO stays whole', async ({
    page,
  }) => {
    const result = await page.evaluate(() =>
      (
        window as unknown as {
          __erd: { execute(command: unknown): Promise<{ ok: boolean }> };
        }
      ).__erd.execute({
        type: 'attribute.create',
        entity: 'order',
        id: 'ship_ref_code_no',
        name: '배송 추적 참조',
        physical: { name: 'ship_ref_code_no' },
      }),
    );
    expect(result.ok).toBe(true);
    await whenIdle(page);
    await page.getByTestId('names-physical').click();
    const resizer = page.getByTestId('right-panel-resizer');
    await resizer.focus();
    for (let k = 0; k < 8; k += 1) await resizer.press('ArrowRight');
    await expect(page.getByTestId('right-panel')).toHaveJSProperty(
      'clientWidth',
      320,
    );
    /**
     * How a name cell lays out its text: its lines, and what is wrong: a
     * word that breaks inside though it fits the column on its own, a `_`
     * alone on a line before such a word, and a line that starts with `_`
     * though the line before had room for it.
     */
    const layout = (id: string) =>
      page.getByTestId(`attr-row-${id}-name`).evaluate((button) => {
        const tops: number[] = [];
        let text = '';
        const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const own = node.textContent ?? '';
          for (let i = 0; i < own.length; i += 1) {
            const range = document.createRange();
            range.setStart(node, i);
            range.setEnd(node, i + 1);
            tops.push(Math.round(range.getBoundingClientRect().top));
            text += own[i];
          }
        }
        const style = getComputedStyle(button);
        const room =
          button.clientWidth -
          parseFloat(style.paddingLeft) -
          parseFloat(style.paddingRight);
        /**
         * "It fits" means it fits with this much to spare (about one
         * character). A text within a few px of the column's width can go
         * either way: the line the browser breaks is a little narrower than
         * the cell's content box (2px in Ubuntu Mono), and by how much
         * depends on the font.
         */
        const fits = 8;
        /** A word's width on one line, in the cell's font. */
        const width = (word: string) => {
          const probe = document.createElement('span');
          probe.style.font = style.font;
          probe.style.whiteSpace = 'nowrap';
          probe.style.position = 'absolute';
          probe.textContent = word;
          document.body.append(probe);
          const found = probe.getBoundingClientRect().width;
          probe.remove();
          return found;
        };
        const lines = [...new Set(tops)].map((top) =>
          [...text].filter((_, i) => tops[i] === top).join(''),
        );
        const wrong: string[] = [];
        let at = 0;
        for (const word of text.split('_')) {
          const own = new Set(tops.slice(at, at + word.length));
          if (own.size > 1 && width(word) <= room - fits)
            wrong.push(`${word} split`);
          at += word.length + 1;
        }
        lines.forEach((line, index) => {
          // A _ alone, though the word after it fits the column (one wider
          // than the column breaks inside anyway, and no rule keeps its _).
          const after = lines.slice(index + 1).join('');
          const next = after.split('_')[0] ?? '';
          if (line === '_') {
            if (width(next) <= room - fits)
              wrong.push(`lone _ on line ${index}`);
          } else if (
            line.startsWith('_') &&
            index > 0 &&
            width(`${lines[index - 1]}_`) <= room - fits
          ) {
            wrong.push(`_ moved off line ${index - 1}`);
          }
        });
        return { lines, wrong };
      });
    expect((await layout('ord_no')).lines).toEqual(['ORD_NO']);
    const long = await layout('ship_ref_code_no');
    expect(long.lines.join('')).toBe('ship_ref_code_no');
    expect(long.lines.length).toBeGreaterThan(1);
    expect(long.wrong, JSON.stringify(long.lines)).toEqual([]);
  });

  test('F10 FR-13: at 320px a type keeps its arguments whole: string(200) breaks at most after its (', async ({
    page,
  }) => {
    await page.getByTestId('entity-row-address').click();
    await whenIdle(page);
    const resizer = page.getByTestId('right-panel-resizer');
    await resizer.focus();
    for (let k = 0; k < 8; k += 1) await resizer.press('ArrowRight');
    await expect(page.getByTestId('right-panel')).toHaveJSProperty(
      'clientWidth',
      320,
    );
    /** The lines a type text is laid out in, by the tops of its characters. */
    const lines = (selector: string) =>
      page
        .getByTestId('attr-row-addr-type')
        .locator(selector)
        .evaluate((span) => {
          const tops: number[] = [];
          let text = '';
          const walker = document.createTreeWalker(span, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const own = node.textContent ?? '';
            for (let i = 0; i < own.length; i += 1) {
              const range = document.createRange();
              range.setStart(node, i);
              range.setEnd(node, i + 1);
              tops.push(Math.round(range.getBoundingClientRect().top));
              text += own[i];
            }
          }
          return [...new Set(tops)].map((top) =>
            [...text].filter((_, i) => tops[i] === top).join(''),
          );
        });
    /** Whole, or the base with its ( and then the arguments. */
    const whole = (found: string[], text: string) => {
      const at = text.indexOf('(') + 1;
      return (
        JSON.stringify(found) === JSON.stringify([text]) ||
        JSON.stringify(found) ===
          JSON.stringify([text.slice(0, at), text.slice(at)])
      );
    };
    const logical = await lines('.attr-type-logical');
    expect(logical.join('')).toBe('string(200)');
    expect(whole(logical, 'string(200)'), JSON.stringify(logical)).toBe(true);
    const physical = page
      .getByTestId('attr-row-addr-type')
      .locator('.attr-type-physical');
    if ((await physical.count()) > 0) {
      const text = (await physical.textContent()) ?? '';
      const found = await lines('.attr-type-physical');
      expect(whole(found, text), JSON.stringify(found)).toBe(true);
    }
    // Nothing runs over the panel or the next column.
    const over = await page.getByTestId('right-panel').evaluate((panel) => {
      const content = panel.querySelector('.panel-content')!;
      const spans = [
        ...panel.querySelectorAll<HTMLElement>(
          'td.attr-type .attr-type-logical, td.attr-type .attr-type-physical',
        ),
      ];
      return {
        sideways: content.scrollWidth > content.clientWidth,
        past: spans
          .filter(
            (span) =>
              span.scrollWidth > span.clientWidth + 0.5 ||
              span.getBoundingClientRect().right >
                span.closest('td')!.getBoundingClientRect().right + 0.5,
          )
          .map((span) => span.closest('tr')!.getAttribute('data-testid')),
      };
    });
    expect(over).toEqual({ sideways: false, past: [] });
  });

  test('AC-25: every place Tab reaches shows a focus ring: the 2px --primary line inside (rows, tabs, tree) or the Design System’s 3px ring of --primary at 16% (단계 5; a canvas box’s on the box, 단계 5 리뷰 1회차)', async ({
    page,
  }) => {
    const seen: string[] = [];
    const bare: string[] = [];
    for (let k = 0; k < 600; k += 1) {
      await page.keyboard.press('Tab');
      const focus = await page.evaluate(() => {
        const element = document.activeElement as HTMLElement | null;
        if (element === null || element === document.body) return null;
        // What draws the ring (단계 5 리뷰 1회차): a canvas node's box, a
        // tree group's head row; else the element itself.
        const drawer =
          (element.matches('.react-flow__node')
            ? element.querySelector('.entity-box, .ghost-box')
            : element.matches('.tree-group')
              ? element.querySelector(':scope > .tree-group-head')
              : element) ?? element;
        const style = getComputedStyle(drawer);
        // The Design System's ring: 3px of --primary at 16% (CLAUDE.md "색"),
        // as the browser computes it (its numbers differ in the last digits).
        const probe = document.createElement('span');
        probe.style.color = 'color-mix(in oklab, #1447e6 16%, transparent)';
        document.body.append(probe);
        const numbers = (text: string) =>
          (text.match(/-?[0-9.]+/g) ?? []).map(Number);
        const ring = numbers(getComputedStyle(probe).color);
        probe.remove();
        const dsRing = [
          ...style.boxShadow.matchAll(/oklab\([^)]*\) 0px 0px 0px 3px/g),
        ].some(([shadow]) => {
          const found = numbers(shadow.slice(0, shadow.indexOf(')')));
          return (
            found.length === ring.length &&
            found.every((n, i) => Math.abs(n - ring[i]!) < 0.001)
          );
        });
        return {
          name:
            element.getAttribute('data-testid') ??
            `${element.tagName.toLowerCase()}.${element.className}`,
          ring:
            (style.outlineStyle !== 'none' &&
              parseFloat(style.outlineWidth) >= 2 &&
              // --primary since 단계 5 (F09's accent was rgb(56, 104, 233)).
              style.outlineColor === 'rgb(20, 71, 230)') ||
            dsRing ||
            // An attribute row's ring is drawn by its cells (over a selected
            // row's background): 1px --primary with the 3px ring inside.
            (element instanceof HTMLTableRowElement &&
              [...element.cells].every((cell) => {
                const shadow = getComputedStyle(cell).boxShadow;
                return (
                  shadow.includes('rgb(20, 71, 230) 0px 1px 0px 0px inset') &&
                  /oklab\([^)]*\) 0px 4px 0px 0px inset/.test(shadow)
                );
              })),
        };
      });
      if (focus === null) continue;
      // Once around: the first place again ends the walk.
      if (focus.name === seen[0] && seen.length > 1) break;
      if (seen.includes(focus.name)) continue;
      seen.push(focus.name);
      if (!focus.ring) bare.push(focus.name);
    }
    // The top bar, the left panel, the tab bar, the canvas and the right panel are all reached.
    for (const id of [
      'focus-search',
      'search-input',
      'tab-area-sales',
      'rf__node-order',
      'zoom-in',
      'panel-tab-attributes',
      'right-panel-resizer',
      'entity-field-name',
      'entity-area-sales',
      'entity-delete',
      'attr-row-ord_no',
      'attr-row-ord_no-pk',
      'attr-row-ord_no-name',
      'attr-row-ord_no-type',
      'attr-row-ord_no-notnull',
      'attr-row-ord_no-down',
      'attr-add',
    ]) {
      expect(seen, id).toContain(id);
    }
    expect(bare).toEqual([]);
  });

  test('AC-25: a focused row shows its ring when it is the selected one too; the cells on top draw it', async ({
    page,
  }) => {
    const row = page.getByTestId('attr-row-ord_dtm');
    // A press on the row itself (the key cell's padding), not on a cell's button.
    await row.click({ position: { x: 2, y: 2 } });
    await expect(row).toHaveAttribute('data-highlighted', 'true');
    await expect(row).toBeFocused();
    // Back to the row from its check box by keyboard: a visible focus.
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('attr-row-ord_dtm-pk')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(row).toBeFocused();
    const seen = await row.evaluate((element) => {
      const box = element.getBoundingClientRect();
      // What paints the row's edges: at its top, bottom, left and right.
      const at = (x: number, y: number) => {
        const top = document.elementFromPoint(x, y)!;
        const cell = top.closest('td')!;
        const style = getComputedStyle(cell);
        return {
          row: cell.parentElement === element,
          background: style.backgroundColor,
          line: style.boxShadow.includes('rgb(20, 71, 230)'),
        };
      };
      // The selected background (--selected) as this browser computes it.
      const probe = document.createElement('span');
      probe.style.backgroundColor = 'var(--selected)';
      document.body.append(probe);
      const selected = getComputedStyle(probe).backgroundColor;
      probe.remove();
      const middle = box.top + box.height / 2;
      return {
        selected,
        visible: element.matches(':focus-visible'),
        edges: [
          at(box.left + box.width / 2, box.top + 1),
          at(box.left + box.width / 2, box.bottom - 2),
          at(box.left + 1, middle),
          at(box.right - 2, middle),
        ],
      };
    });
    expect(seen.visible).toBe(true);
    for (const edge of seen.edges) {
      // The selected row's own background, with the ring's 1px --primary on it.
      expect(edge).toEqual({
        row: true,
        background: seen.selected,
        line: true,
      });
    }
  });

  test('단계 5: the right panel in the Design System: a 24px table head, 28px rows with 8px sides, 16px check boxes, 13px titles, the danger 지우기, a 16px dialog card, a 56px toast with a 44px close', async ({
    page,
  }) => {
    const table = page.getByTestId('attr-table');
    expect(
      new Set(await heights(page, '[data-testid="attr-table"] th')),
    ).toEqual(new Set([24]));
    const rows = await heights(page, '[data-testid="attr-table"] tr.attr-row');
    expect(rows.length).toBe(7);
    for (const height of rows) expect(height).toBeGreaterThanOrEqual(28);
    expect(
      await table.evaluate((element) => [
        ...new Set(
          [...element.querySelectorAll('tbody td, th')].map((cell) => {
            const style = getComputedStyle(cell);
            return `${style.paddingLeft} ${style.paddingRight}`;
          }),
        ),
      ]),
    ).toEqual(['8px 8px']);
    // The fixed columns hold their controls inside their 8px sides.
    expect(
      await page.getByTestId('attr-row-ord_no').evaluate((row) => {
        const cells = [...row.querySelectorAll('td')];
        const inside = (cell: Element, selector: string) =>
          [...cell.querySelectorAll(selector)].every((control) => {
            const outer = cell.getBoundingClientRect();
            const inner = control.getBoundingClientRect();
            return (
              inner.left >= outer.left + 8 - 0.5 &&
              inner.right <= outer.right - 8 + 0.5
            );
          });
        return {
          widths: [0, 3, 4].map((k) => cells[k]!.getBoundingClientRect().width),
          inside: [
            inside(cells[0]!, 'input'),
            inside(cells[3]!, 'input'),
            inside(cells[4]!, 'button'),
          ],
        };
      }),
    ).toEqual({ widths: [36, 36, 64], inside: [true, true, true] });
    // The add row is a 24px input in a 28px row too, and an open cell keeps its row's height.
    expect(await heights(page, '[data-testid="attr-add"]')).toEqual([24]);
    // Its cell inside its 1px line (clientHeight leaves the line out).
    expect(
      await page
        .locator('[data-testid="attr-table"] tfoot td')
        .evaluate((cell) => cell.clientHeight),
    ).toBe(28);
    const before = await heights(page, '[data-testid="attr-row-total_amt"]');
    await page.getByTestId('attr-row-total_amt-type').click();
    await expect(page.getByTestId('attr-row-total_amt-type')).toBeFocused();
    expect(await heights(page, '[data-testid="attr-row-total_amt"]')).toEqual(
      before,
    );
    await page.keyboard.press('Escape');

    /** A check box's size, radius, background and edge. */
    const check = (testId: string) =>
      page.getByTestId(testId).evaluate((element) => {
        const style = getComputedStyle(element);
        const box = element.getBoundingClientRect();
        return {
          size: [box.width, box.height],
          radius: style.borderTopLeftRadius,
          background: style.backgroundColor,
          image: style.backgroundImage.startsWith('url('),
          shadow: style.boxShadow,
        };
      });
    const on = await check('attr-row-ord_no-pk');
    expect(on).toMatchObject({
      size: [16, 16],
      radius: '4px',
      background: 'rgb(20, 71, 230)',
      image: true,
    });
    const off = await check('attr-row-ord_dtm-pk');
    expect(off).toMatchObject({
      size: [16, 16],
      radius: '4px',
      background: 'rgb(255, 255, 255)',
      image: false,
      shadow: 'rgb(121, 113, 107) 0px 0px 0px 1px inset',
    });
    // Reached by Tab: the 1px --primary edge inside, the 3px ring outside, both on its radius.
    await page
      .getByTestId('attr-row-ord_dtm')
      .click({ position: { x: 2, y: 2 } });
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('attr-row-ord_dtm-pk')).toBeFocused();
    const focused = (await check('attr-row-ord_dtm-pk')).shadow;
    expect(focused).toContain('rgb(20, 71, 230) 0px 0px 0px 1px inset');
    expect(focused).toMatch(/oklab\([^)]*\) 0px 0px 0px 3px/);
    // The order buttons: 24 × 24 with a 16px Feather arrow.
    expect(
      await page.getByTestId('attr-row-ord_dtm-up').evaluate((button) => {
        const box = button.getBoundingClientRect();
        const icon = button.querySelector('svg')!.getBoundingClientRect();
        return [box.width, box.height, icon.width, icon.height];
      }),
    ).toEqual([24, 24, 16, 16]);

    // 단계 5 리뷰 1회차: a key mark is a badge (10px · 600, radius 4, --muted,
    // the darker secondary) inside its 36px column.
    const badge = await page
      .getByTestId('attr-row-cust_no')
      .locator('td.attr-key .key-badge')
      .evaluate((element) => {
        const style = getComputedStyle(element);
        const probe = document.createElement('span');
        probe.style.backgroundColor = 'var(--muted)';
        document.body.append(probe);
        const muted = getComputedStyle(probe).backgroundColor;
        probe.remove();
        const cell = element.closest('td')!.getBoundingClientRect();
        const box = element.getBoundingClientRect();
        return {
          text: element.textContent,
          font: `${style.fontSize}/${style.lineHeight} ${style.fontWeight}`,
          radius: style.borderTopLeftRadius,
          muted: style.backgroundColor === muted,
          color: style.color,
          inside:
            box.left >= cell.left - 0.5 &&
            box.right <= cell.right + 0.5 &&
            element.scrollWidth <= element.clientWidth,
        };
      });
    expect(badge).toEqual({
      text: 'FK',
      font: '10px/14px 600',
      radius: '4px',
      muted: true,
      color: 'rgb(87, 83, 78)',
      inside: true,
    });
    // Every text of the right panel is one of these: the body as a canvas
    // box's column, the secondary as its type, the titles, the marks.
    expect(
      await page.getByTestId('right-panel').evaluate((panel) => {
        const wrong: string[] = [];
        const walker = document.createTreeWalker(panel, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const element = node.parentElement!;
          if ((node.textContent ?? '').trim() === '') continue;
          // An option's line height is the browser's own.
          if (element.closest('.visually-hidden, [hidden], option')) continue;
          const style = getComputedStyle(element);
          const known = ['12px/16px', '11px/14px', '13px/18px'];
          if (element.closest('.key-badge') !== null) known.push('10px/14px');
          if (element.closest('.scope-mark') !== null) known.push('11px/16px');
          if (!known.includes(`${style.fontSize}/${style.lineHeight}`)) {
            wrong.push(
              `${element.className} ${style.fontSize}/${style.lineHeight} ${style.fontWeight}`,
            );
          }
        }
        return [...new Set(wrong)];
      }),
    ).toEqual([]);

    /** An element's font size, line height and weight. */
    const font = (selector: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((element) => {
          const style = getComputedStyle(element);
          return `${style.fontSize}/${style.lineHeight} ${style.fontWeight}`;
        });
    expect(await font('[data-testid="entity-header"] h2')).toBe(
      '13px/18px 600',
    );
    expect(await font('[data-testid="entity-id"]')).toBe('11px/14px 400');
    expect(await font('.panel-section-title')).toBe('13px/18px 600');
    await page
      .getByTestId('attr-row-ord_dtm')
      .click({ position: { x: 2, y: 2 } });
    expect(await font('[data-testid="attr-id"]')).toBe('11px/14px 400');
    expect(await font('[data-testid="attr-form"] .form-title')).toBe(
      '13px/18px 600',
    );
    expect(await font('.field-label')).toBe('12px/16px 600');
    for (const id of ['entity-delete', 'attr-delete']) {
      expect(
        await page
          .getByTestId(id)
          .evaluate((button) => getComputedStyle(button).color),
        id,
      ).toBe('rgb(193, 0, 7)');
    }

    await page.getByTestId('entity-delete').click();
    const card = await page.getByTestId('dialog-delete').evaluate((element) => {
      const style = getComputedStyle(element);
      return [style.borderTopLeftRadius, style.paddingTop];
    });
    expect(card).toEqual(['16px', '24px']);
    expect(
      await page
        .getByTestId('dialog-delete-entity')
        .evaluate((button) => getComputedStyle(button).backgroundColor),
    ).toBe('rgb(231, 0, 11)');
    await page.keyboard.press('Escape');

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
    await expect(page.getByTestId('toast')).toBeVisible();
    const toast = await page.getByTestId('toast').evaluate((element) => {
      const style = getComputedStyle(element);
      const close = element
        .querySelector('[data-testid="toast-close"]')!
        .getBoundingClientRect();
      return {
        height: element.getBoundingClientRect().height,
        radius: style.borderTopLeftRadius,
        background: style.backgroundColor,
        close: [close.width, close.height],
      };
    });
    expect(toast).toEqual({
      height: 56,
      radius: '12px',
      background: 'rgb(12, 10, 9)',
      close: [44, 44],
    });
  });

  test('단계 5 리뷰 2회차: an FK badge adds no height to its row: it stands under the check on the name cell’s second line, its left edge on the check’s, at 420px and 320px', async ({
    page,
  }) => {
    /** Each attribute row: its height, its name cell's own height, and its badge against the check and the other name. */
    const measure = () =>
      page.getByTestId('attr-table').evaluate((table) =>
        [...table.querySelectorAll<HTMLElement>('tbody tr.attr-row')].map(
          (row) => {
            const name = row.querySelector<HTMLElement>('td.attr-name')!;
            const cell = name.getBoundingClientRect();
            // The name cell's content: its children's bottom, under its 8px top.
            const bottom = Math.max(
              ...[...name.children].map(
                (child) => child.getBoundingClientRect().bottom,
              ),
            );
            const badge = row.querySelector('.key-badge');
            const check = row
              .querySelector('td.attr-key .check')!
              .getBoundingClientRect();
            const other = row
              .querySelector('.attr-other-name')!
              .getBoundingClientRect();
            const at = badge?.getBoundingClientRect();
            return {
              id: row.dataset.testid,
              height: Math.round(row.getBoundingClientRect().height),
              name: Math.round(bottom - cell.top),
              badge:
                at === undefined
                  ? null
                  : {
                      // Right under the check's 24px line (its 16px box and
                      // 4px below), where the name cell's second line is.
                      under: Math.round(at.top - check.bottom),
                      second: Math.abs(at.top - other.top) <= 0.5,
                      within: at.bottom <= bottom + 0.5,
                      left: Math.round(at.left - check.left),
                      inside: at.right <= cell.left + 0.5,
                    },
            };
          },
        ),
      );
    const check = async (width: number) => {
      const found = await measure();
      const marked = found.filter((row) => row.badge !== null);
      expect(marked.length, `${width}`).toBeGreaterThanOrEqual(2);
      for (const row of marked) {
        expect(row.badge, `${width} ${row.id}`).toMatchObject({
          under: 4,
          within: true,
          left: 0,
          inside: true,
        });
        // At 420px every name is one line: the badge is beside the other name.
        if (width === 420) expect(row.badge?.second, row.id).toBe(true);
      }
      // Every row is as much taller than its name cell's content, FK or not:
      // the name cell, not the key cell, sets the height.
      expect(
        [...new Set(found.map((row) => row.height - row.name))],
        `${width} ${JSON.stringify(found)}`,
      ).toHaveLength(1);
    };
    await check(420);
    const resizer = page.getByTestId('right-panel-resizer');
    await resizer.focus();
    for (let k = 0; k < 8; k += 1) await resizer.press('ArrowRight');
    await expect
      .poll(() =>
        page.getByTestId('right-panel').evaluate((panel) => panel.clientWidth),
      )
      .toBe(320);
    await check(320);
  });

  test('단계 5: every text in sight is 4.5:1 or more on what it sits on (3:1 when large), with a toast and the issues tab too', async ({
    page,
  }) => {
    expect(await lowContrast(page)).toEqual([]);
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
    await expect(page.getByTestId('toast')).toBeVisible();
    await page.getByTestId('panel-tab-issues').click();
    await page.getByTestId('names-physical').click();
    expect(await lowContrast(page)).toEqual([]);
  });

  test('AC-25: icon-only buttons have an aria-label; the page is in Korean; the band region is there before any band', async ({
    page,
  }) => {
    // No band on the example: the status region is there, empty, ahead of one.
    await expect(page.locator('[role="status"]')).toHaveCount(1);
    await expect(page.locator('[role="status"] > *')).toHaveCount(0);
    await page.getByTestId('search-input').fill('주문');
    await whenIdle(page);
    const unnamed = await page.locator('button').evaluateAll((buttons) =>
      buttons
        .filter((button) => !/[\p{L}\p{N}]/u.test(button.textContent ?? ''))
        .filter((button) => (button.getAttribute('aria-label') ?? '') === '')
        .map((button) => button.outerHTML.slice(0, 120)),
    );
    expect(unnamed).toEqual([]);
    for (const id of [
      'zoom-in',
      'zoom-out',
      'search-clear',
      'tab-area-catalog-close',
    ]) {
      const label = await page.getByTestId(id).getAttribute('aria-label');
      expect(label, id).toBeTruthy();
    }
    await expect(page.locator('html')).toHaveAttribute('lang', 'ko');
  });
});

test.describe('단계 5: 화면 제목과 카드 (Design System)', () => {
  test('the start screen is one card (radius 16, 24px inside) with the 28/36 · 700 screen title and 40px buttons', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByTestId('open-example')).toBeVisible();
    const look = await page.getByTestId('screen-start').evaluate((screen) => {
      const card = screen.querySelector('.card')!;
      const style = getComputedStyle(card);
      const title = getComputedStyle(card.querySelector('h1')!);
      return {
        card: [
          style.borderTopLeftRadius,
          style.paddingTop,
          style.backgroundColor,
        ],
        title: `${title.fontSize}/${title.lineHeight} ${title.fontWeight}`,
        buttons: [...card.querySelectorAll('button')].map(
          (button) => button.getBoundingClientRect().height,
        ),
      };
    });
    expect(look).toEqual({
      card: ['16px', '24px', 'rgb(255, 255, 255)'],
      title: '28px/36px 700',
      buttons: [40, 40, 40, 40],
    });
    expect(await lowContrast(page)).toEqual([]);
  });
});
