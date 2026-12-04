import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { colors, textPairs } from './theme';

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

const styles = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');

describe('AC-25 명암', () => {
  test('AC-25: the formula gives 21 for black on white and 1 for a color on itself', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#5a6577', '#5a6577')).toBe(1);
    // A known pair: mid grey #777777 on white is about 4.48 (below 4.5).
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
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

  test('AC-25: the stylesheet writes text only in the colors the pairs check', () => {
    const checked = new Set(textPairs.map(([text]) => colors[text]));
    const used = [
      ...styles.matchAll(/(?:^|[^-])(?:color|fill): (#[0-9a-f]{6})/gim),
    ]
      // Fills of shapes, not of text, are the canvas's own background.
      .map((match) => match[1].toLowerCase())
      .filter((color) => color !== colors.canvas);
    expect(used.length).toBeGreaterThan(0);
    expect(
      [...new Set(used)].filter((color) => !checked.has(color as never)),
    ).toEqual([]);
  });

  test('AC-25: a rule that writes text and its own background writes a checked pair', () => {
    const pairs = new Set(
      textPairs.map(([text, back]) => `${colors[text]} on ${colors[back]}`),
    );
    const written: string[] = [];
    for (const [, selector, body] of styles.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      const text = /(?:^|[;\s])color: (#[0-9a-f]{6})/i.exec(body)?.[1];
      const back = /background(?:-color)?: (#[0-9a-f]{6})/i.exec(body)?.[1];
      if (text !== undefined && back !== undefined) {
        written.push(`${text.toLowerCase()} on ${back.toLowerCase()}`);
        expect(pairs, selector.trim()).toContain(
          `${text.toLowerCase()} on ${back.toLowerCase()}`,
        );
      }
    }
    // The band, the start screen's problem line and the filled button at least.
    expect(written).toContain('#6b4500 on #fff6e0');
    expect(written.length).toBeGreaterThan(2);
  });

  test('AC-25: a rule that writes text but no background has a checked pair on the panel it sits in', () => {
    const pairs = new Set(
      textPairs.map(([text, back]) => `${colors[text]} on ${colors[back]}`),
    );
    const inherited: string[] = [];
    for (const [, selector, body] of styles.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      const text = /(?:^|[;\s])color: (#[0-9a-f]{6})/i.exec(body)?.[1];
      if (text === undefined || /background(?:-color)?:/i.test(body)) continue;
      const pair = `${text.toLowerCase()} on ${colors.panel}`;
      inherited.push(pair);
      expect(pairs, selector.trim()).toContain(pair);
    }
    // The issues tab's error mark is on the right panel's white.
    expect(inherited).toContain(`${colors.warningText} on ${colors.panel}`);
  });

  test('AC-25: React Flow’s link is the secondary color on opaque white, not its own #999 on half-white', () => {
    const rule = (selector: string) =>
      new RegExp(`${selector.replace(/[.]/g, '\\.')} \\{([^}]*)\\}`).exec(
        styles,
      )?.[1] ?? '';
    expect(rule('.canvas .react-flow__attribution')).toContain(
      `background: ${colors.panel}`,
    );
    expect(rule('.canvas .react-flow__attribution a')).toContain(
      `color: ${colors.secondary}`,
    );
    expect(contrast(colors.secondary, colors.panel)).toBeGreaterThanOrEqual(
      4.5,
    );
    expect(contrast('#999999', '#ffffff')).toBeLessThan(4.5);
  });

  test('AC-25: the theme holds the Design System’s light values the stylesheet uses', () => {
    for (const value of Object.values(colors)) {
      expect(styles.toLowerCase()).toContain(value);
    }
    expect(colors).toMatchObject({
      canvas: '#f6f8fb',
      panel: '#ffffff',
      text: '#1c2433',
      secondary: '#5a6577',
      accent: '#3868e9',
      selected: '#e9effd',
      warningText: '#6b4500',
      warningBack: '#fff6e0',
    });
  });
});
