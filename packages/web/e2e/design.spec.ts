/**
 * 디자인 시스템 맞추기(F10 FR-17·20, AC-21): 부록 J의 줄마다 그 구성요소의
 * 계산된 스타일을 본다. 색은 브라우저가 그린 대로(캔버스로 읽은 sRGB) 견주므로
 * `oklch()`와 `color-mix()` 토큰도 화면의 값으로 본다(스펙 7장 7).
 *
 * 5단계가 이미 넣은 계산값 단언은 복사하지 않고 아래 표의 "다른 시험" 열로
 * 가리킨다. 이 파일은 그 열에 없는 것만 본다.
 *
 * | 부록 J의 줄                               | 이 파일                                                                 | 다른 시험                                                                                       |
 * | ----------------------------------------- | ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
 * | `styles.css`, `theme.ts`(토큰·글꼴·크기)  | J1: 토큰 21개가 그린 색 = `colors`, 글꼴 목록, 14/20, `tabular-nums`     | `src/ui/contrast.test.ts`(원본 글의 값)                                                         |
 * | `textPairs`                               | J1: 그린 색으로 낸 명암비와 16진값의 판정이 같고 모두 4.5:1 이상         | `a11y.spec` "every text in sight is 4.5:1"(보이는 글 전부)                                      |
 * | `TopBar.tsx`                              | J2: 56·흰 바탕·아래 1px `--border`, 문제 수 뱃지, 저장 표시의 점과 글    | `a11y.spec` 첫 시험(버튼 40·32, 세그먼트 32), `fit.spec` "단계 5"(세그먼트 40/32, 아이콘 32)     |
 * | `Notices.tsx`                             | J3: 주의 뱃지 색, 모서리 8, 닫기 아이콘 버튼 32와 16px 아이콘            | —                                                                                               |
 * | `LeftPanel`·`Tree`·`EntityList`·`SearchBox`·`SchemaFilter` | J4: 흰 바탕, hover·선택 바탕, 고른 트리 600, 수의 글꼴, 스키마 선택 40 | `a11y.spec` 첫 시험(줄 44, 검색 입력란 40)                                                     |
 * | `TabBar.tsx`(와 오른쪽 패널의 탭)         | J5: 고른 탭 2px `--primary`와 600, 다른 탭 500·투명 밑줄, 닫기 아이콘 16 | `a11y.spec` 첫 시험(탭 44)                                                                      |
 * | `Canvas.tsx`, `nodes.tsx`                 | J6: 상자 흰 바탕, 머리 12px · 600, 줄 12px, 타입 11px 고정폭, 키 10px    | `canvas.spec` "단계 5"(바탕·16px 점, 모서리 8·1px 선·고른 상자의 고리), `structure.spec`(기하) |
 * | `Legend`·`ZoomButtons`·미니맵             | J7: 카드(흰 바탕, 모서리 12·8, 카드 그림자)                              | `a11y.spec` 첫 시험(확대 버튼 32), `canvas.spec` "단계 5"(좁은 캔버스의 범례)                   |
 * | `ui/right/*`                              | —                                                                       | `a11y.spec` "단계 5: the right panel …"(머리 40·행 48·체크 20·폼·토스트·대화상자), FK 뱃지      |
 * | `StartScreen`·`UnsupportedScreen`·`screens/*`·`DropOverlay` | J8: 지원 안 됨 화면의 카드와 화면 제목                 | `a11y.spec` "단계 5: 화면 제목과 카드"(시작 화면), `broken.spec`(모델 오류 화면)                |
 * | 새 구성요소(토스트·대화상자·위험 버튼)    | —                                                                       | `a11y.spec` "단계 5: the right panel …", "the dialog buttons are 40px"                          |
 * | `public/manifest.webmanifest`             | J9: 빌드가 낸 매니페스트와 `theme-color`                                 | `src/ui/contrast.test.ts`(원본 파일)                                                            |
 * | 옛 색(AC-21)                              | J10: 화면 일곱에서 모든 요소와 가상 요소의 색 속성에 옛 색 넷이 없다     | `src/ui/contrast.test.ts`(원본 글)                                                              |
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { colors, textPairs, type ColorName } from '../src/ui/theme';
import { openArea, openExample } from './support/canvas';
import { EXAMPLE, exampleText, openOpfsText } from './support/example';
import { idleState, whenIdle } from './support/idle';
import { debugExecute } from './support/log';
import { toNumbers, writeOpfsFiles } from './support/opfs';
import { watchHeld } from './support/poll';

type Rgba = [number, number, number, number];

/** CSS colors as the browser paints them: sRGB 0–255 and alpha 0–1, through a canvas. */
const paint = (page: Page, css: string[]): Promise<Rgba[]> =>
  page.evaluate((css) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    return css.map((value) => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = 'transparent';
      context.fillStyle = value;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
      return [r!, g!, b!, Math.round((a! / 255) * 100) / 100] as Rgba;
    });
  }, css);

/** `#rrggbb` as an opaque `Rgba`. */
const hex = (value: string): Rgba => [
  parseInt(value.slice(1, 3), 16),
  parseInt(value.slice(3, 5), 16),
  parseInt(value.slice(5, 7), 16),
  1,
];

/** The token of a `colors` name: `mutedForeground` → `--muted-foreground`. */
const token = (name: string) =>
  `--${name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;

/** The computed values of `properties` on the element of `locator`. */
const computed = (locator: Locator, properties: string[]) =>
  locator.evaluate((element, properties) => {
    const style = getComputedStyle(element);
    return Object.fromEntries(
      properties.map((name) => [name, style.getPropertyValue(name)]),
    );
  }, properties);

/** The painted color of the CSS property `property` on `locator`. */
async function colorOf(
  page: Page,
  locator: Locator,
  property: string,
): Promise<Rgba> {
  const value = (await computed(locator, [property]))[property]!;
  return (await paint(page, [value]))[0]!;
}

/** Every `colors` token as the page paints it, resolved on an element (`var()` is read where it is used). */
async function drawnTokens(page: Page): Promise<Record<ColorName, Rgba>> {
  const names = Object.keys(colors) as ColorName[];
  const values = await page.evaluate((tokens) => {
    const probe = document.createElement('span');
    document.body.append(probe);
    const out = tokens.map((name) => {
      probe.style.color = `var(${name})`;
      return getComputedStyle(probe).color;
    });
    probe.remove();
    return out;
  }, names.map(token));
  const painted = await paint(page, values);
  return Object.fromEntries(
    names.map((name, k) => [name, painted[k]!]),
  ) as Record<ColorName, Rgba>;
}

/** The painted color of `name`'s token. */
const tokenColor = async (page: Page, name: ColorName) =>
  (await drawnTokens(page))[name];

/** Expects two painted colors within one step of each channel, the same alpha. */
function expectColor(found: Rgba, wanted: Rgba, where: string): void {
  const off = [0, 1, 2].map((k) => Math.abs(found[k]! - wanted[k]!));
  expect(
    { channels: off.every((step) => step <= 1), alpha: found[3] },
    `${where}: ${found.join(',')} for ${wanted.join(',')}`,
  ).toEqual({ channels: true, alpha: wanted[3] });
}

/** A font list as names: quotes off, in order. */
const fontNames = (list: string) =>
  list.split(',').map((name) => name.trim().replace(/^["']|["']$/g, ''));

/** WCAG 2's contrast of two opaque sRGB colors. */
function contrast(a: Rgba, b: Rgba): number {
  const luminance = (rgb: Rgba) => {
    const [r, g, b] = [0, 1, 2].map((k) => {
      const v = rgb[k]! / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light! + 0.05) / (dark! + 0.05);
}

/** The example open in sales with order chosen. */
async function openOrder(page: Page): Promise<void> {
  await openExample(page);
  await openArea(page, 'sales');
  await page.getByTestId('entity-row-order').click();
  await whenIdle(page);
}

test.describe('F10 부록 J (FR-17·20, AC-21)', () => {
  test('J1 styles.css·theme.ts: every token paints as its colors value; textPairs judged on the painted colors are those of the hex values, all 4.5:1 or more; the fonts and sizes of :root', async ({
    page,
  }) => {
    await openExample(page);
    const names = Object.keys(colors) as ColorName[];
    const drawn = await drawnTokens(page);
    for (const name of names) {
      expectColor(drawn[name], hex(colors[name]), token(name));
    }
    expect(textPairs.length).toBeGreaterThan(0);
    for (const [text, back, where] of textPairs) {
      const onScreen = contrast(drawn[text], drawn[back]);
      const inTheme = contrast(hex(colors[text]), hex(colors[back]));
      expect(
        { screen: onScreen >= 4.5, theme: inTheme >= 4.5 },
        `${text} on ${back} (${where}): ${onScreen.toFixed(2)} / ${inTheme.toFixed(2)}`,
      ).toEqual({ screen: true, theme: true });
    }

    const root = await computed(page.locator(':root'), [
      'font-family',
      'font-size',
      'line-height',
      'font-variant-numeric',
    ]);
    expect(fontNames(root['font-family']!)).toEqual([
      'SF Pro Display',
      'SF UI Display',
      'Pretendard',
      'Apple SD Gothic Neo',
      'Malgun Gothic',
      'sans-serif',
    ]);
    expect(root).toMatchObject({
      'font-size': '14px',
      'line-height': '20px',
      'font-variant-numeric': 'tabular-nums',
    });
    expectColor(
      await colorOf(page, page.locator(':root'), 'background-color'),
      drawn.panel,
      ':root background',
    );
    expectColor(
      await colorOf(page, page.locator(':root'), 'color'),
      drawn.foreground,
      ':root color',
    );
  });

  test('J2 TopBar: 56px, white, a 1px --border under it; the issues badge in its tone with a 6px dot; the sync dot and its secondary text', async ({
    page,
  }) => {
    await openOrder(page);
    const bar = page.getByTestId('top-bar');
    const box = (await bar.boundingBox())!;
    expect(box.height).toBe(56);
    expectColor(
      await colorOf(page, bar, 'background-color'),
      await tokenColor(page, 'white'),
      'top bar',
    );
    expect(await computed(bar, ['border-bottom-width'])).toEqual({
      'border-bottom-width': '1px',
    });
    expectColor(
      await colorOf(page, bar, 'border-bottom-color'),
      await tokenColor(page, 'border'),
      'top bar line',
    );

    const issues = (await idleState(page)).issues as {
      errors: number;
      warnings: number;
    };
    const tone =
      issues.errors > 0
        ? 'danger'
        : issues.warnings > 0
          ? 'warning'
          : 'success';
    const badge = page.getByTestId('issues-button').locator('.badge');
    await expect(badge).toHaveAttribute('data-tone', tone);
    expectColor(
      await colorOf(page, badge, 'background-color'),
      await tokenColor(page, `${tone}Back`),
      'issues badge',
    );
    expectColor(
      await colorOf(page, badge, 'color'),
      await tokenColor(page, `${tone}Text`),
      'issues badge text',
    );
    expect(
      await computed(badge, [
        'height',
        'border-radius',
        'font-size',
        'font-weight',
      ]),
    ).toEqual({
      height: '24px',
      'border-radius': '4px',
      'font-size': '12px',
      'font-weight': '600',
    });
    const badgeDot = badge.locator('.badge-dot');
    expect(await badgeDot.boundingBox()).toMatchObject({ width: 6, height: 6 });
    expectColor(
      await colorOf(page, badgeDot, 'background-color'),
      await tokenColor(page, `${tone}Text`),
      'issues badge dot',
    );

    const sync = page.getByTestId('sync-status');
    await expect(sync).toHaveAttribute('data-state', 'same');
    const dot = sync.locator('.sync-dot');
    expect(await dot.boundingBox()).toMatchObject({ width: 6, height: 6 });
    expectColor(
      await colorOf(page, dot, 'background-color'),
      await tokenColor(page, 'success'),
      'sync dot',
    );
    expectColor(
      await colorOf(page, sync, 'color'),
      await tokenColor(page, 'mutedForeground'),
      'sync text',
    );
    expect(
      await computed(sync, ['font-size', 'line-height', 'font-weight']),
    ).toEqual({
      'font-size': '12px',
      'line-height': '16px',
      'font-weight': '500',
    });
  });

  test('J3 Notices: a band is the warning badge’s colors with radius 8; its close is a 32px icon button with a 16px icon', async ({
    page,
  }) => {
    await openExample(page);
    await watchHeld(page);
    await openArea(page, 'sales');
    // An outside change after an edit is the external-change band (FR-07).
    const result = await debugExecute(page, {
      type: 'entity.update',
      id: 'order',
      set: { note: '메모' },
    });
    expect(result.ok).toBe(true);
    await whenIdle(page);
    await writeOpfsFiles(page, EXAMPLE, {
      'entities/tag.yaml': toNumbers(
        exampleText()['entities/tag.yaml'].replace(
          'name: 태그\n',
          'name: 꼬리표\n',
        ),
      ),
    });
    const band = page.getByTestId('notice-external-change');
    await expect(band).toBeVisible({ timeout: 3_000 });
    expectColor(
      await colorOf(page, band, 'background-color'),
      await tokenColor(page, 'warningBack'),
      'band',
    );
    expectColor(
      await colorOf(page, band, 'color'),
      await tokenColor(page, 'warningText'),
      'band text',
    );
    expect(await computed(band, ['border-radius'])).toEqual({
      'border-radius': '8px',
    });
    const close = page.getByTestId('notice-external-change-close');
    expect(await close.boundingBox()).toMatchObject({ width: 32, height: 32 });
    expect(await close.locator('svg').boundingBox()).toMatchObject({
      width: 16,
      height: 16,
    });
    expect(await computed(close.locator('svg'), ['stroke-width'])).toEqual({
      'stroke-width': '2px',
    });
  });

  test('J4 left panel: white; a hovered row --hover, the chosen row the selected background, the chosen tree row 600; counts in tabular figures; the schema select 40px', async ({
    page,
  }) => {
    const files = exampleText();
    files['model.yaml'] += 'schemas:\n  - name: shop\n';
    await page.goto('/');
    await openOpfsText(page, 'design-schemas', files);
    await expect.poll(async () => (await idleState(page)).status).toBe('ready');
    await openArea(page, 'sales');
    await page.getByTestId('entity-row-order').click();
    await whenIdle(page);

    expectColor(
      await colorOf(page, page.locator('.left-panel'), 'background-color'),
      await tokenColor(page, 'white'),
      'left panel',
    );
    const chosen = page.getByTestId('entity-row-order');
    await expect(chosen).toHaveAttribute('data-selected', 'true');
    expectColor(
      await colorOf(page, chosen, 'background-color'),
      await tokenColor(page, 'selected'),
      'chosen row',
    );
    const other = page.getByTestId('entity-row-tag');
    await other.hover();
    expectColor(
      await colorOf(page, other, 'background-color'),
      await tokenColor(page, 'hover'),
      'hovered row',
    );
    const area = page.locator('.tree-row[aria-selected="true"]');
    await expect(area).toHaveCount(1);
    expect(await computed(area, ['font-weight'])).toEqual({
      'font-weight': '600',
    });
    expectColor(
      await colorOf(page, area, 'background-color'),
      await tokenColor(page, 'selected'),
      'chosen tree row',
    );
    const counts = page.locator('.tree-count');
    expect(await counts.count()).toBeGreaterThan(0);
    expect(
      new Set(
        await counts.evaluateAll((elements) =>
          elements.map(
            (element) => getComputedStyle(element).fontVariantNumeric,
          ),
        ),
      ),
    ).toEqual(new Set(['tabular-nums']));
    const schema = page.getByTestId('schema-filter');
    expect((await schema.boundingBox())!.height).toBe(40);
    expect(await computed(schema, ['border-radius'])).toEqual({
      'border-radius': '8px',
    });
  });

  test('J5 tabs: the chosen tab has a 2px --primary line and 600, the others 500 and a clear line; the close icon is 16px; the panel tabs the same', async ({
    page,
  }) => {
    await openOrder(page);
    await openArea(page, 'catalog');
    for (const bar of ['tab-bar', 'right-panel']) {
      const tabs = page.getByTestId(bar).locator('.tab-button');
      const all = await tabs.evaluateAll((elements) =>
        elements.map((element) => ({
          selected: element.getAttribute('aria-selected') === 'true',
          width: getComputedStyle(element).borderBottomWidth,
          line: getComputedStyle(element).borderBottomColor,
          weight: getComputedStyle(element).fontWeight,
        })),
      );
      expect(
        all.filter((tab) => tab.selected),
        bar,
      ).toHaveLength(1);
      expect(all.length, bar).toBeGreaterThan(1);
      const primary = await tokenColor(page, 'primary');
      for (const tab of all) {
        const [line] = await paint(page, [tab.line]);
        expect(tab.width, bar).toBe('2px');
        expect(tab.weight, bar).toBe(tab.selected ? '600' : '500');
        if (tab.selected) expectColor(line!, primary, `${bar} chosen line`);
        else expect(line![3], `${bar} line`).toBe(0);
      }
    }
    const close = page.getByTestId('tab-bar').locator('.tab-close svg');
    expect(await close.count()).toBeGreaterThan(0);
    expect(
      new Set(
        await close.evaluateAll((elements) =>
          elements.map((element) => {
            const box = element.getBoundingClientRect();
            return `${box.width}×${box.height}`;
          }),
        ),
      ),
    ).toEqual(new Set(['16×16']));
  });

  test('J6 canvas boxes: white; the head 12px · 600, rows 12px, a PK name 600, the type 11px monospace and the key 10px · 600', async ({
    page,
  }) => {
    await openOrder(page);
    const box = page.getByTestId('node-order_item');
    await expect(box).toHaveClass(/entity-box/);
    expectColor(
      await colorOf(page, box, 'background-color'),
      await tokenColor(page, 'white'),
      'box',
    );
    expect(
      await computed(box.locator('.entity-head'), ['font-size', 'font-weight']),
    ).toEqual({ 'font-size': '12px', 'font-weight': '600' });
    const pk = box.locator('.entity-row-line.pk').first();
    expect(
      await computed(pk.locator('.entity-name'), ['font-size', 'font-weight']),
    ).toEqual({ 'font-size': '12px', 'font-weight': '600' });
    const type = await computed(pk.locator('.entity-type'), [
      'font-size',
      'font-family',
    ]);
    expect(type['font-size']).toBe('11px');
    expect(fontNames(type['font-family']!)).toEqual([
      'SF Mono',
      'ui-monospace',
      'Menlo',
      'monospace',
    ]);
    expect(
      await computed(pk.locator('.entity-key'), ['font-size', 'font-weight']),
    ).toEqual({ 'font-size': '10px', 'font-weight': '600' });
    const plain = box.locator('.entity-row-line:not(.pk)').first();
    expect(
      await computed(plain.locator('.entity-name'), [
        'font-size',
        'font-weight',
      ]),
    ).toEqual({ 'font-size': '12px', 'font-weight': '400' });
  });

  test('J7 legend, zoom buttons and minimap are cards: white, radius 12 (8 for the 32px buttons), the card shadow', async ({
    page,
  }) => {
    await openOrder(page);
    const white = await tokenColor(page, 'white');
    const border = await tokenColor(page, 'border');
    const cards: [string, Locator, string][] = [
      ['legend', page.getByTestId('legend'), '12px'],
      ['zoom-in', page.getByTestId('zoom-in'), '8px'],
      ['zoom-out', page.getByTestId('zoom-out'), '8px'],
      ['minimap', page.locator('.react-flow__minimap'), '12px'],
    ];
    for (const [name, card, radius] of cards) {
      const style = await computed(card, ['border-radius', 'box-shadow']);
      expect(style['border-radius'], name).toBe(radius);
      // The card shadow: a 1px ring of --border, then the soft one.
      const ring =
        /^(\S+\([^)]*\)) 0px 0px 0px 1px, rgba\(16, 24, 40, 0\.04\) 0px 1px 2px 0px$/.exec(
          style['box-shadow']!,
        );
      expect(ring, `${name}: ${style['box-shadow']}`).not.toBeNull();
      expectColor((await paint(page, [ring![1]!]))[0]!, border, `${name} ring`);
    }
    for (const [name, card] of cards) {
      expectColor(await colorOf(page, card, 'background-color'), white, name);
    }
  });

  test('J8 the unsupported screen is one card (radius 16, 24px inside, white) with the 28/36 · 700 screen title', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      delete (Window.prototype as unknown as Record<string, unknown>)
        .showDirectoryPicker;
      delete (window as unknown as Record<string, unknown>).showDirectoryPicker;
    });
    await page.goto('/');
    const screen = page.getByTestId('screen-unsupported');
    await expect(screen).toBeVisible();
    const card = screen.locator('.card');
    await expect(card).toHaveCount(1);
    expect(
      await computed(card, ['border-radius', 'padding-top', 'padding-left']),
    ).toEqual({
      'border-radius': '16px',
      'padding-top': '24px',
      'padding-left': '24px',
    });
    expectColor(
      await colorOf(page, card, 'background-color'),
      await tokenColor(page, 'white'),
      'card',
    );
    expect(
      await computed(card.locator('h1'), [
        'font-size',
        'line-height',
        'font-weight',
      ]),
    ).toEqual({
      'font-size': '28px',
      'line-height': '36px',
      'font-weight': '700',
    });
  });

  test('J9 the built manifest has background_color #eef0f4 and theme_color #1447e6 and no id; the page’s theme-color is the same', async ({
    page,
  }) => {
    await page.goto('/');
    const href = await page
      .locator('link[rel="manifest"]')
      .getAttribute('href');
    const manifest = (await (
      await page.request.get(new URL(href!, page.url()).href)
    ).json()) as Record<string, unknown>;
    expect({
      background: manifest.background_color,
      theme: manifest.theme_color,
      id: 'id' in manifest,
    }).toEqual({ background: colors.panel, theme: colors.primary, id: false });
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
      'content',
      colors.primary,
    );
  });
});

/** F09's colors that must not be drawn anywhere (AC-21 and the plan's three). */
const OLD = ['#3868e9', '#f6f8fb', '#1c2433', '#dde3ec'] as const;

/**
 * Every color in a computed style of every element and its `::before`,
 * `::after`, `::placeholder` and `::marker`, painted, whose color is within
 * one step of each channel of one of `OLD` (alpha above 0). Also how many
 * elements were looked at and whether `--foreground` was found, so a sweep
 * that reads nothing fails.
 */
const oldColors = (page: Page) =>
  page.evaluate((old) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    const cache = new Map<string, number[]>();
    const paint = (css: string) => {
      let found = cache.get(css);
      if (found === undefined) {
        context.clearRect(0, 0, 1, 1);
        context.fillStyle = 'transparent';
        context.fillStyle = css;
        context.fillRect(0, 0, 1, 1);
        found = [...context.getImageData(0, 0, 1, 1).data];
        cache.set(css, found);
      }
      return found;
    };
    const near = (a: number[], b: number[]) =>
      a[3]! > 0 && [0, 1, 2].every((k) => Math.abs(a[k]! - b[k]!) <= 1);
    const wanted = old.map((value) => paint(value));
    const foreground = paint('#0c0a09');
    const properties = [
      'color',
      'background-color',
      'background-image',
      'border-top-color',
      'border-right-color',
      'border-bottom-color',
      'border-left-color',
      'outline-color',
      'box-shadow',
      'text-decoration-color',
      'text-shadow',
      'caret-color',
      'column-rule-color',
      'fill',
      'stroke',
      'stop-color',
      'flood-color',
      'lighting-color',
    ];
    const colorPattern =
      /(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\)|#[0-9a-fA-F]{3,8}\b/g;
    const hits: string[] = [];
    let elements = 0;
    let sawForeground = false;
    const look = (style: CSSStyleDeclaration, where: string) => {
      for (const property of properties) {
        const value = style.getPropertyValue(property);
        for (const css of value.match(colorPattern) ?? []) {
          const color = paint(css);
          if (near(color, foreground)) sawForeground = true;
          const k = wanted.findIndex((item) => near(color, item));
          if (k >= 0) hits.push(`${where} ${property} ${css} (${old[k]})`);
        }
      }
    };
    for (const element of [
      document.documentElement,
      ...document.documentElement.querySelectorAll('*'),
    ]) {
      elements += 1;
      const where =
        element.getAttribute('data-testid') ??
        `${element.tagName.toLowerCase()}.${String(element.getAttribute('class') ?? '')}`;
      look(getComputedStyle(element), where);
      for (const pseudo of [
        '::before',
        '::after',
        '::placeholder',
        '::marker',
      ]) {
        look(getComputedStyle(element, pseudo), `${where}${pseudo}`);
      }
    }
    return { hits, elements, sawForeground };
  }, OLD);

/** Expects no old color drawn on the page as it is now. */
async function expectNoOldColor(page: Page, scene: string): Promise<void> {
  const swept = await oldColors(page);
  expect(swept.elements, scene).toBeGreaterThan(0);
  expect(swept.sawForeground, scene).toBe(true);
  expect(swept.hits, scene).toEqual([]);
}

test.describe('F10 옛 색 (FR-17·20, AC-21)', () => {
  test('J10: no element draws F09’s #3868e9, #f6f8fb, #1c2433 or #dde3ec on seven screens', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByTestId('screen-start')).toBeVisible();
    // The sweep itself: an old color planted in a shadow and a ::before is found.
    await page.evaluate(() => {
      const style = document.createElement('style');
      style.id = 'planted';
      style.textContent =
        '#planted-box { box-shadow: 0 0 0 1px #3868e9 } #planted-box::before { content: "x"; background-color: rgb(28 36 51) }';
      const box = document.createElement('div');
      box.id = 'planted-box';
      document.head.append(style);
      document.body.append(box);
    });
    expect((await oldColors(page)).hits).toEqual([
      'div. box-shadow rgb(56, 104, 233) (#3868e9)',
      'div.::before background-color rgb(28, 36, 51) (#1c2433)',
    ]);
    await page.evaluate(() => {
      document.getElementById('planted')!.remove();
      document.getElementById('planted-box')!.remove();
    });
    await expectNoOldColor(page, 'start screen');

    await openOrder(page);
    await page
      .getByTestId('attr-row-ord_dtm')
      .click({ position: { x: 2, y: 2 } });
    await expectNoOldColor(page, 'sales, order and ord_dtm chosen');

    await page.getByTestId('names-physical').click();
    await page.getByTestId('panel-tab-issues').click();
    await whenIdle(page);
    await expectNoOldColor(page, 'physical names, issues tab');

    await page.getByTestId('add-entity').click();
    await expect(page.getByTestId('new-entity-form')).toBeVisible();
    await expectNoOldColor(page, 'new entity form');
    await page.getByTestId('new-entity-cancel').click();

    await debugExecute(page, {
      type: 'entity.update',
      id: 'nope',
      set: { name: '없음' },
    });
    await expect(page.getByTestId('toast')).toBeVisible();
    await expectNoOldColor(page, 'toast');

    await openArea(page, 'catalog');
    await page.getByTestId('node-tag').click();
    await page.keyboard.press('Delete');
    await expect(page.getByTestId('dialog-delete')).toBeVisible();
    await expectNoOldColor(page, 'delete dialog');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('dialog-delete')).toHaveCount(0);

    await page.addInitScript(() => {
      delete (Window.prototype as unknown as Record<string, unknown>)
        .showDirectoryPicker;
      delete (window as unknown as Record<string, unknown>).showDirectoryPicker;
    });
    await page.goto('about:blank');
    await page.goto('/');
    await expect(page.getByTestId('screen-unsupported')).toBeVisible();
    await expectNoOldColor(page, 'unsupported screen');
  });
});
