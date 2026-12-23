import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import {
  declared,
  rootBlock,
  ruleOf,
  rules,
  srcDir as src,
} from '../testing/css';
import { colors, textPairs, type ColorName } from './theme';

/** sRGB's transfer function, encoded to linear. */
const linear = (c: number) =>
  c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;

/** WCAG 2's relative luminance of `#rrggbb`. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const channel = parseInt(hex.slice(at, at + 2), 16) / 255;
    return channel <= 0.03928
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2's contrast ratio of two colors. */
function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

type Lab = [number, number, number];

/** OKLab of `#rrggbb` (Björn Ottosson's matrices, as CSS Color 4). */
function oklab(hex: string): Lab {
  const [r, g, b] = [1, 3, 5].map((at) =>
    linear(parseInt(hex.slice(at, at + 2), 16) / 255),
  );
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** `#rrggbb` of an OKLab color, clipped to sRGB. */
function fromOklab([L, a, b]: Lab): string {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return `#${rgb
    .map((c) => {
      const clipped = Math.min(1, Math.max(0, c));
      const encoded =
        clipped <= 0.0031308
          ? 12.92 * clipped
          : 1.055 * clipped ** (1 / 2.4) - 0.055;
      return Math.round(encoded * 255)
        .toString(16)
        .padStart(2, '0');
    })
    .join('')}`;
}

const web = join(src, '..');

const tokens = new Map(
  [...rootBlock.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)].map(
    ([, name, value]) => [name, value.trim()] as const,
  ),
);

/** A CSS value with every `var(--x)` replaced by the token's value. */
function resolve(value: string, depth = 0): string {
  if (depth > 8) throw new Error(`var() loop in ${value}`);
  const next = value.replace(/var\((--[a-z0-9-]+)\)/g, (whole, name) => {
    const found = tokens.get(name as string);
    if (found === undefined) throw new Error(`no token ${name as string}`);
    return found;
  });
  return next === value ? value : resolve(next, depth + 1);
}

/**
 * `#rrggbb` of a resolved CSS color: a hex, `white`, `oklch(L C h)` or
 * `color-mix(in oklab, A p%, B)` of two opaque colors; `undefined` for
 * anything else (a see-through mix, a keyword).
 */
function toHex(value: string): string | undefined {
  const text = value.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(text)) return text;
  if (text === 'white') return '#ffffff';
  const lch = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(text);
  if (lch !== null) {
    const [L, C, h] = lch.slice(1).map(Number);
    const angle = (h * Math.PI) / 180;
    return fromOklab([L, C * Math.cos(angle), C * Math.sin(angle)]);
  }
  const mix =
    /^color-mix\(in oklab, (.+) ([\d.]+)%, ([^,]+)\)$/.exec(text) ?? undefined;
  if (mix !== undefined) {
    const [, first, share, second] = mix;
    const a = toHex(first);
    const b = toHex(second);
    if (a === undefined || b === undefined) return undefined;
    const p = Number(share) / 100;
    const [x, y] = [oklab(a), oklab(b)];
    return fromOklab([0, 1, 2].map((k) => p * x[k] + (1 - p) * y[k]) as Lab);
  }
  return undefined;
}

/** `mutedForeground` → `--muted-foreground`. */
const tokenOf = (name: ColorName) =>
  `--${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;

/** The theme's name of a `var(--x)` text color, or `undefined`. */
const nameOf = (value: string): ColorName | undefined =>
  (Object.keys(colors) as ColorName[]).find(
    (name) => `var(${tokenOf(name)})` === value.trim(),
  );

/**
 * A hex color of 3, 4, 6 or 8 digits (`#rgb`, `#rgba`, `#rrggbb`,
 * `#rrggbbaa`), standing alone: `#12` and a longer run are no color.
 */
const HEX = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![0-9a-z_-])/gi;

const pairSet = new Set(textPairs.map(([text, back]) => `${text} on ${back}`));

/** Channel distance of two `#rrggbb`. */
const distance = (a: string, b: string) =>
  Math.max(
    ...[1, 3, 5].map((at) =>
      Math.abs(
        parseInt(a.slice(at, at + 2), 16) - parseInt(b.slice(at, at + 2), 16),
      ),
    ),
  );

/** The source files of the screen (no tests, no test helpers). */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory())
      return entry === 'testing' ? [] : sources(path);
    return /\.(tsx?|css)$/.test(entry) && !/\.test\.tsx?$/.test(entry)
      ? [path]
      : [];
  });
}

/** Every CSS named color (CSS Color 4, `transparent` and `currentColor` aside). */
const NAMED_COLORS = (
  'aliceblue antiquewhite aqua aquamarine azure beige bisque black ' +
  'blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse ' +
  'chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan ' +
  'darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta ' +
  'darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen ' +
  'darkslateblue darkslategray darkslategrey darkturquoise darkviolet ' +
  'deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite ' +
  'forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green ' +
  'greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender ' +
  'lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan ' +
  'lightgoldenrodyellow lightgray lightgreen lightgrey lightpink ' +
  'lightsalmon lightseagreen lightskyblue lightslategray lightslategrey ' +
  'lightsteelblue lightyellow lime limegreen linen magenta maroon ' +
  'mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen ' +
  'mediumslateblue mediumspringgreen mediumturquoise mediumvioletred ' +
  'midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive ' +
  'olivedrab orange orangered orchid palegoldenrod palegreen ' +
  'paleturquoise palevioletred papayawhip peachpuff peru pink plum ' +
  'powderblue purple rebeccapurple red rosybrown royalblue saddlebrown ' +
  'salmon sandybrown seagreen seashell sienna silver skyblue slateblue ' +
  'slategray slategrey snow springgreen steelblue tan teal thistle tomato ' +
  'turquoise violet wheat white whitesmoke yellow yellowgreen'
).split(' ');

/** CSS system colors (CSS Color 4): looked for in CSS values only. */
const SYSTEM_COLORS = (
  'accentcolor accentcolortext activetext buttonborder buttonface ' +
  'buttontext canvas canvastext field fieldtext graytext highlight ' +
  'highlighttext linktext mark marktext selecteditem selecteditemtext ' +
  'visitedtext'
).split(' ');

const named = new Set(NAMED_COLORS);
const system = new Set(SYSTEM_COLORS);

/**
 * The see-through colors a source may write outside :root: the shadows'
 * black and slate, the backdrop's --foreground and white over the dark
 * toast, as `r,g,b` of 0–255.
 */
const ALLOWED_RGB = new Set(['0,0,0', '16,24,40', '12,10,9', '255,255,255']);

/** Properties whose words are names (a container's, an animation's, a font's). */
const NAME_PROPERTIES =
  /^(?:container(?:-name)?|grid-(?:area|template-areas|row|column)|animation(?:-name)?|view-transition-name|font-family|counter-(?:reset|increment|set)|anchor-name|position-anchor|transition-property|will-change)$/i;

/** A channel or alpha of rgb(): a number, or a percent of `full`. */
const amount = (word: string, full: number) =>
  word.endsWith('%') ? (parseFloat(word) / 100) * full : parseFloat(word);

/**
 * The colors a source writes that the theme does not allow (단계 5 리뷰
 * 1·2회차): an rgb()/rgba() that is not a see-through one of
 * `ALLOWED_RGB` (numbers or percents, comma or space, `/` alpha), any
 * other color function (hsl(), hwb(), lab(), lch(), oklab(), oklch(),
 * color()), and a named color: in CSS any word of a value (a `url()`'s
 * inside left out, system colors too), in TSX a quoted word.
 */
function strayColors(text: string, css: boolean): string[] {
  const found: string[] = [];
  for (const [whole, inside] of text.matchAll(/\brgba?\(([^)]*)\)/gi)) {
    const words = inside!.trim().split(/[\s,/]+/);
    const [r, g, b] = words.slice(0, 3).map((word) => amount(word, 255));
    const alpha = words[3] === undefined ? 1 : amount(words[3], 1);
    const triple = [r, g, b].map((c) => Math.round(c!)).join(',');
    if (words.length < 3 || !ALLOWED_RGB.has(triple) || !(alpha < 1))
      found.push(whole);
  }
  for (const [whole] of text.matchAll(
    /\b(?:hsla?|hwb|lab|lch|oklab|oklch|color)\([^)]*\)/gi,
  ))
    found.push(whole);
  if (css) {
    for (const [, property, value] of text.matchAll(
      /([a-z-]+)\s*:\s*([^;{}]+);/gi,
    )) {
      // A name, not a color: `container: canvas / inline-size`.
      if (NAME_PROPERTIES.test(property!)) continue;
      for (const word of value!
        .replace(/url\([^)]*\)/g, '')
        .replace(/\b[a-z-]+\([^)]*\)/gi, '')
        .split(/[^a-z-]+/i)) {
        const lower = word.toLowerCase();
        if (named.has(lower) || system.has(lower)) found.push(word);
      }
    }
  } else {
    for (const [quoted, word] of text.matchAll(/['"`]([a-z]+)['"`]/gi)) {
      if (named.has(word!.toLowerCase())) found.push(quoted);
    }
  }
  return found;
}

describe('AC-25 명암 (F10 FR-17·AC-21: Design System 토큰)', () => {
  test('AC-25: the formula gives 21 for black on white and 1 for a color on itself', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#79716b', '#79716b')).toBe(1);
    // A known pair: mid grey #777777 on white is about 4.48 (below 4.5).
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
  });

  test('F10 FR-17: the color conversions agree with the Design System’s ≈ values', () => {
    expect(toHex('oklch(0.968 0.005 264)')).toBe('#f3f4f8');
    expect(toHex('oklch(0.955 0.006 264)')).toBe('#eef0f4');
    expect(toHex('oklch(0.945 0.008 264)')).toBe('#eaedf2');
    expect(toHex('oklch(0.968 0.012 27)')).toBe('#fdf2f0');
    expect(toHex('color-mix(in oklab, #1447e6 100%, white)')).toBe('#1447e6');
    expect(toHex('color-mix(in oklab, #1447e6 16%, transparent)')).toBe(
      undefined,
    );
  });

  test('F10 FR-17: :root holds the Design System tokens, and var() resolves', () => {
    expect(Object.fromEntries(tokens)).toMatchObject({
      '--primary': '#1447e6',
      '--foreground': '#0c0a09',
      '--muted-foreground': '#79716b',
      '--muted': 'oklch(0.968 0.005 264)',
      '--panel': 'oklch(0.955 0.006 264)',
      '--hover': 'oklch(0.945 0.008 264)',
      '--border': '#e7e5e4',
      '--destructive': '#e7000b',
      '--warning': '#ea580c',
      '--success': '#00a63e',
      '--white': '#ffffff',
      '--selected': 'color-mix(in oklab, var(--primary) 8%, var(--white))',
      '--focus-ring': 'color-mix(in oklab, var(--primary) 16%, transparent)',
      '--secondary-on-muted': '#57534e',
      '--danger-back': 'oklch(0.968 0.012 27)',
      '--danger-text': '#c10007',
      '--warning-back': '#fff0e0',
      '--warning-text': '#c2410c',
      '--success-back': '#dcfce7',
      '--success-text': '#008236',
      '--canvas-dot': '#dde3ee',
    });
    expect(resolve('var(--selected)')).toBe(
      'color-mix(in oklab, #1447e6 8%, #ffffff)',
    );
  });

  test('F10 FR-17: every theme color is its token’s value or its ≈ hex (one step per channel at most)', () => {
    for (const name of Object.keys(colors) as ColorName[]) {
      const value = tokens.get(tokenOf(name));
      expect(value, tokenOf(name)).toBeDefined();
      const hex = toHex(resolve(value!));
      expect(hex, tokenOf(name)).toBeDefined();
      expect(distance(hex!, colors[name]), name).toBeLessThanOrEqual(1);
    }
  });

  test('F10 FR-17: the theme’s ≈ values are the Design System’s (CLAUDE.md "색")', () => {
    expect(colors).toMatchObject({
      primary: '#1447e6',
      foreground: '#0c0a09',
      mutedForeground: '#79716b',
      secondaryOnMuted: '#57534e',
      muted: '#f3f4f8',
      panel: '#eef0f4',
      hover: '#eaedf2',
      border: '#e7e5e4',
      destructive: '#e7000b',
      warning: '#ea580c',
      success: '#00a63e',
      white: '#ffffff',
      dangerBack: '#fdf2f0',
      dangerText: '#c10007',
      warningBack: '#fff0e0',
      warningText: '#c2410c',
      successBack: '#dcfce7',
      successText: '#008236',
    });
  });

  test('AC-25: every text-on-background pair of the theme is 4.5:1 or more', () => {
    const low = textPairs
      .map(([text, back, where]) => ({
        where,
        ratio: contrast(colors[text], colors[back]),
      }))
      .filter(({ ratio }) => ratio < 4.5);
    expect(low).toEqual([]);
  });

  test('F10 AC-21: the pairs of appendix J are checked', () => {
    for (const pair of [
      'foreground on white',
      'mutedForeground on white',
      'secondaryOnMuted on panel',
      'secondaryOnMuted on muted',
      'foreground on selected',
      'white on primary',
      'white on destructive',
      'white on dangerText',
      'white on warningText',
      'dangerText on dangerBack',
      'warningText on warningBack',
      'successText on successBack',
      'white on foreground',
    ]) {
      expect(pairSet, pair).toContain(pair);
    }
  });

  test('AC-25: the stylesheet writes text only in token colors the pairs check', () => {
    const checked = new Set(textPairs.map(([text]) => text));
    const used: string[] = [];
    for (const [selector, body] of rules) {
      const text = declared(body, /color/);
      // A shape's fill on the canvas background is no text.
      const fill = declared(body, /fill/);
      for (const value of [text, fill]) {
        if (value === undefined) continue;
        if (/^(inherit|currentColor|none|transparent)$/i.test(value)) continue;
        if (value === 'var(--panel)' && value === fill) continue;
        // An entity head's text is chosen per layout color (`headTextColor`).
        if (value.startsWith('var(--head-text')) continue;
        const name = nameOf(value);
        expect(name, `${selector}: ${value}`).toBeDefined();
        used.push(name!);
        expect(checked, `${selector}: ${value}`).toContain(name);
      }
    }
    expect(used.length).toBeGreaterThan(10);
  });

  test('AC-25: a rule that writes text and its own background writes a checked pair', () => {
    const written: string[] = [];
    for (const [selector, body] of rules) {
      const text = declared(body, /color/);
      const back = declared(body, /background(?:-color)?/);
      if (text === undefined || back === undefined) continue;
      const [t, b] = [nameOf(text), nameOf(back)];
      if (t === undefined || b === undefined) continue;
      written.push(`${t} on ${b}`);
      expect(pairSet, selector).toContain(`${t} on ${b}`);
    }
    // The band, the filled buttons and the toast at least.
    expect(written).toContain('warningText on warningBack');
    expect(written).toContain('white on primary');
    expect(written).toContain('white on foreground');
  });

  test('AC-25: text on the muted or panel background is the darker secondary (#57534e), never #79716b', () => {
    // #79716b is 4.2~4.35:1 there (CLAUDE.md "명암비").
    expect(contrast(colors.mutedForeground, colors.muted)).toBeLessThan(4.5);
    for (const [selector, body] of rules) {
      const back = declared(body, /background(?:-color)?/);
      if (back === undefined) continue;
      if (!['muted', 'panel', 'hover', 'selected'].includes(nameOf(back) ?? ''))
        continue;
      expect(declared(body, /color/), selector).not.toBe(
        'var(--muted-foreground)',
      );
    }
    // On the canvas and the segment, without a background of their own.
    expect(declared(ruleOf('.state-screen'), /color/)).toBe(
      'var(--secondary-on-muted)',
    );
    expect(declared(ruleOf('.radio'), /color/)).toBe(
      'var(--secondary-on-muted)',
    );
  });

  test('AC-25: React Flow’s link is the secondary color on opaque white, not its own #999 on half-white', () => {
    expect(
      declared(ruleOf('.canvas .react-flow__attribution'), /background/),
    ).toBe('var(--white)');
    expect(
      declared(ruleOf('.canvas .react-flow__attribution a'), /color/),
    ).toBe('var(--muted-foreground)');
    expect(pairSet).toContain('mutedForeground on white');
    expect(contrast('#999999', '#ffffff')).toBeLessThan(4.5);
  });

  test('단계 5 리뷰 1회차: in an issues list an error is marked in the danger text and a warning in the warning text, both pairs on white', () => {
    // The top bar's badge says the same: errors danger, warnings warning.
    expect(declared(ruleOf('.issue-row.error .issue-severity'), /color/)).toBe(
      'var(--danger-text)',
    );
    expect(
      declared(ruleOf('.issue-row.warning .issue-severity'), /color/),
    ).toBe('var(--warning-text)');
    expect(pairSet).toContain('dangerText on white');
    expect(pairSet).toContain('warningText on white');
  });

  test('단계 5 리뷰 1회차: an input’s placeholder is the secondary text on the input’s white, 4.5:1 or more', () => {
    expect(declared(ruleOf('::placeholder'), /color/)).toBe(
      'var(--muted-foreground)',
    );
    expect(pairSet).toContain('mutedForeground on white');
    expect(
      contrast(colors.mutedForeground, colors.white),
    ).toBeGreaterThanOrEqual(4.5);
  });

  test('단계 5 리뷰 1회차: the hex pattern finds #rgb, #rgba, #rrggbb and #rrggbbaa, not an ID such as #root', () => {
    const found = (text: string) => [...text.matchAll(HEX)].map(([m]) => m);
    expect(
      found('#fff #ffff #1447e6 #1447e680 #12 #root #123456789 #a1b2c3d'),
    ).toEqual(['#fff', '#ffff', '#1447e6', '#1447e680']);
  });

  test('F10 AC-21: a hex color is written only in :root, theme.ts and the manifest (index.html’s theme color matches it)', () => {
    const hex = HEX;
    const found: string[] = [];
    for (const path of sources(src)) {
      if (path.endsWith(join('ui', 'theme.ts'))) continue;
      let text = readFileSync(path, 'utf8');
      if (path.endsWith('styles.css')) text = text.replace(rootBlock, '');
      for (const [match] of text.matchAll(hex))
        found.push(`${path.slice(src.length)}: ${match}`);
    }
    expect(found).toEqual([]);
    const manifest = JSON.parse(
      readFileSync(join(web, 'public', 'manifest.webmanifest'), 'utf8'),
    ) as { theme_color: string };
    const html = readFileSync(join(web, 'index.html'), 'utf8');
    const meta = /<meta name="theme-color" content="([^"]+)"/.exec(html)?.[1];
    expect(meta).toBe(manifest.theme_color);
    expect([...html.matchAll(hex)].map(([m]) => m)).toEqual([meta]);
  });

  test('단계 5 리뷰 1회차: an rgb() or rgba() is only a see-through shadow, backdrop or white-on-dark of the allowed few; no named color outside url()', () => {
    const found: string[] = [];
    for (const path of sources(src)) {
      // theme.ts names its colors (`'white'` is a key there, not a color).
      if (path.endsWith(join('ui', 'theme.ts'))) continue;
      let text = readFileSync(path, 'utf8');
      if (path.endsWith('styles.css'))
        text = text.replace(rootBlock, '').replace(/\/\*[\s\S]*?\*\//g, '');
      const at = path.slice(src.length);
      for (const color of strayColors(text, path.endsWith('.css')))
        found.push(`${at}: ${color}`);
    }
    expect(found).toEqual([]);
  });

  test('단계 5 리뷰 2회차: the color check refuses every named color, rgb() in percents or with a % alpha that is opaque, and hsl() and the other color functions; it lets the allowed see-through ones by', () => {
    // Every CSS named color, in a value and as a TSX string.
    for (const name of NAMED_COLORS) {
      expect(strayColors(`a { color: ${name}; }`, true), name).toEqual([name]);
      expect(strayColors(`const c = '${name}';`, false), name).toEqual([
        `'${name}'`,
      ]);
    }
    expect(NAMED_COLORS.length).toBe(148);
    for (const name of ['lightblue', 'rebeccapurple', 'LightGoldenRodYellow']) {
      expect(strayColors(`a { border: 1px solid ${name}; }`, true)).toEqual([
        name,
      ]);
    }
    // A system color in a value; a container's name is no color.
    expect(strayColors('a { color: CanvasText; }', true)).toEqual([
      'CanvasText',
    ]);
    expect(strayColors('a { background: Canvas; }', true)).toEqual(['Canvas']);
    expect(strayColors('a { container: canvas / inline-size; }', true)).toEqual(
      [],
    );
    for (const value of [
      'rgb(100% 0% 0%)',
      'rgb(100%, 0%, 0%)',
      'rgb(0 0 0)',
      'rgb(0 0 0 / 100%)',
      'rgba(0, 0, 0, 1)',
      'rgb(12 10 9 / 1.0)',
      'rgb(56 104 233 / 50%)',
      'rgba(56, 104, 233, 0.5)',
      'hsl(0 100% 50%)',
      'hsla(0, 100%, 50%, 0.5)',
      'hwb(0 0% 0%)',
      'lab(50% 40 59)',
      'lch(50% 80 30)',
      'oklab(0.5 0.1 0.1)',
      'oklch(0.5 0.1 264)',
      'color(srgb 1 0 0)',
    ]) {
      expect(strayColors(`a { color: ${value}; }`, true), value).toHaveLength(
        1,
      );
      expect(strayColors(`const c = '${value}';`, false), value).toHaveLength(
        1,
      );
    }
    // The allowed: see-through black, slate, --foreground and white, in any notation.
    for (const value of [
      'rgba(0, 0, 0, 0.18)',
      'rgb(0 0 0 / 50%)',
      'rgb(0% 0% 0% / 0.5)',
      'rgba(16, 24, 40, 0.04)',
      'rgb(12 10 9 / 40%)',
      'rgba(255, 255, 255, 0.4)',
      'rgb(100% 100% 100% / 40%)',
    ]) {
      expect(strayColors(`a { color: ${value}; }`, true), value).toEqual([]);
    }
    // No color: words of other values, color-mix of tokens, a hex-free url().
    expect(
      strayColors(
        'a { white-space: nowrap; color: currentColor; background: transparent; outline: 2px solid var(--primary); box-shadow: 0 0 0 3px color-mix(in oklab, var(--primary) 16%, transparent); mask: url("data:image/svg+xml,stroke=\'white\'"); }',
        true,
      ),
    ).toEqual([]);
  });

  test('F10 FR-17 (5.07): the manifest’s background is --panel’s ≈ hex and its theme --primary; index.html says the same; no id (the release decides it)', () => {
    const manifest = JSON.parse(
      readFileSync(join(web, 'public', 'manifest.webmanifest'), 'utf8'),
    ) as Record<string, unknown>;
    expect(manifest.background_color).toBe(colors.panel);
    expect(manifest.background_color).toBe(toHex(resolve('var(--panel)')));
    expect(manifest.theme_color).toBe(colors.primary);
    expect(manifest).not.toHaveProperty('id');
    const html = readFileSync(join(web, 'index.html'), 'utf8');
    expect(/<meta name="theme-color" content="([^"]+)"/.exec(html)?.[1]).toBe(
      colors.primary,
    );
  });

  test('F10 AC-21: none of F09’s old colors is left in the screen’s sources, as hex or rgb()', () => {
    const old: [string, string][] = [
      ['#3868e9', '56,104,233'],
      ['#2f5bd6', '47,91,214'],
      ['#f6f8fb', '246,248,251'],
      ['#dde3ec', '221,227,236'],
      ['#c9d2df', '201,210,223'],
      ['#e9effd', '233,239,253'],
      ['#5a6577', '90,101,119'],
      ['#1c2433', '28,36,51'],
      ['#fff6e0', '255,246,224'],
      ['#e3c06a', '227,192,106'],
      ['#6b4500', '107,69,0'],
    ];
    const left: string[] = [];
    for (const path of sources(src)) {
      const text = readFileSync(path, 'utf8').toLowerCase();
      // rgb(56 104 233 / 0.3) and rgba(56, 104, 233, 0.3) alike.
      const rgb = [
        ...text.matchAll(/rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/g),
      ].map((m) => `${m[1]},${m[2]},${m[3]}`);
      for (const [hex, triple] of old) {
        if (text.includes(hex) || rgb.includes(triple))
          left.push(`${path.slice(src.length)}: ${hex}`);
      }
    }
    expect(left).toEqual([]);
  });
});
