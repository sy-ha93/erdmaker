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
