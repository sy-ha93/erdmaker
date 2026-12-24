import { describe, expect, test } from 'vitest';
import {
  declared,
  parseRules,
  ruleOf,
  rules,
  selectorsOf,
  valueOf,
} from '../testing/css';

/**
 * The stylesheet's type, focus and spacing rules against CLAUDE.md "Design
 * System" (F10 FR-17, 단계 5 리뷰 1회차). The computed values are the E2E's
 * (`a11y.spec.ts`, `broken.spec.ts`, `canvas.spec.ts`); these read the rules.
 */
describe('단계 5 리뷰 1회차: Design System의 글자, 초점, 간격', () => {
  test('A: every screen title (start, unsupported, drop, the five state screens) is 28/36 · 700 at -0.03em', () => {
    for (const selector of [
      '.start-title',
      '.drop-title',
      '.state-screen .state-title',
    ]) {
      expect(
        [
          valueOf(selector, /font-size/),
          valueOf(selector, /line-height/),
          valueOf(selector, /font-weight/),
          valueOf(selector, /letter-spacing/),
        ],
        selector,
      ).toEqual(['28px', '36px', '700', '-0.03em']);
    }
    // A long folder name in "읽는 중" still wraps inside the card.
    expect(valueOf('.state-screen .state-title', /overflow-wrap/)).toBe(
      'anywhere',
    );
  });

  test('B: 10px and 11px are the canvas’s and the side panels’ secondary text alone', () => {
    const canvas = new Set([
      '.entity-key',
      '.entity-schema',
      '.entity-type',
      '.subtype-symbol text',
      '.edge-count',
      '.edge-issue text',
      '.issue-mark',
      '.naming-mark',
      '.legend-key',
      // The panels, as dense as the canvas's boxes.
      '.panel-more',
      '.entity-facts dt',
      '.entity-areas-label',
      '.attr-type-physical',
      '.attr-other-name',
      '.attr-table th',
      '.key-kind',
      '.key-badge',
      '.relationship-role',
      '.relationship-kind',
      '.issue-place',
      '.tree-count',
      '.entity-row-other',
      '.search-more',
      '.search-empty',
      '.scope-mark',
      '.form-id',
      // The comparison (F14).
      '.tab-count',
      '.change-kind',
      '.change-details',
      '.changeset-meta',
      '.change-mark',
      '.entity-row-change',
    ]);
    const outside: string[] = [];
    for (const [selector, body] of rules) {
      const size = declared(body, /font-size/);
      if (size !== '10px' && size !== '11px') continue;
      for (const one of selectorsOf(selector)) {
        if (!canvas.has(one)) outside.push(`${one}: ${size}`);
      }
    }
    expect(outside).toEqual([]);
  });

  test('B: the attribute table’s key marks are badges (10px · 600, radius 4, --muted, the darker secondary); its physical type is 11px', () => {
    expect([
      valueOf('.key-badge', /font-size/),
      valueOf('.key-badge', /font-weight/),
      valueOf('.key-badge', /border-radius/),
      valueOf('.key-badge', /background/),
      valueOf('.key-badge', /color/),
    ]).toEqual([
      '10px',
      '600',
      '4px',
      'var(--muted)',
      'var(--secondary-on-muted)',
    ]);
    expect(valueOf('.attr-type-physical', /font-size/)).toBe('11px');
  });

  test('C: a 12px text is 12/16 (the Design System’s 보조), but a 20px tag', () => {
    const wrong: string[] = [];
    for (const [selector, body] of rules) {
      if (declared(body, /font-size/) !== '12px') continue;
      const height = declared(body, /line-height/);
      // A ghost box is the one line of its 26px head (the canvas).
      const want = selector === '.ghost-box' ? '24px' : '16px';
      if (height !== want) wrong.push(`${selector}: ${height ?? 'inherited'}`);
    }
    expect(wrong).toEqual([]);
  });

  test('C: the right panel’s and the issue lists’ secondary texts are 11/14 · 400, as a box’s type', () => {
    for (const selector of [
      '.panel-more',
      '.entity-facts dt',
      '.entity-areas-label',
      '.attr-type-physical',
      '.attr-other-name',
      '.key-kind',
      '.relationship-role',
      '.relationship-kind',
      '.issue-place',
      '.entity-row-other',
    ]) {
      expect(
        [
          valueOf(selector, /font-size/),
          valueOf(selector, /line-height/),
          valueOf(selector, /font-weight/),
        ],
        selector,
      ).toEqual(['11px', '14px', '400']);
    }
  });

  test('E: a focused canvas node draws its ring on its box (the chosen box’s look), not a line the box covers', () => {
    expect(declared(ruleOf('.react-flow__node:focus-visible'), /outline/)).toBe(
      'none',
    );
    for (const box of ['.entity-box', '.ghost-box']) {
      const selector = `.react-flow__node:focus-visible ${box}`;
      expect(valueOf(selector, /box-shadow/), selector).toBe(
        '0 0 0 3px var(--focus-ring)',
      );
    }
    expect(
      valueOf('.react-flow__node:focus-visible .entity-box', /outline-color/),
    ).toBe('var(--primary)');
    expect(
      valueOf('.react-flow__node:focus-visible .ghost-box', /border-color/),
    ).toBe('var(--primary)');
    // Dragged while focused: the lift and the ring together.
    expect(
      valueOf(
        ".react-flow__node:focus-visible .entity-box[data-dragging='true']",
        /box-shadow/,
      ),
    ).toMatch(/3px var\(--focus-ring\)[\s\S]*0 8px 24px/);
  });

  test('J: every title of 16px and up is at -0.03em', () => {
    const loose: string[] = [];
    for (const [selector, body] of rules) {
      const size = parseFloat(declared(body, /font-size/) ?? '0');
      if (size < 16) continue;
      if (Number(declared(body, /font-weight/) ?? '400') < 600) continue;
      if (declared(body, /letter-spacing/) !== '-0.03em') loose.push(selector);
    }
    expect(loose).toEqual([]);
    expect(valueOf('.dialog-title', /letter-spacing/)).toBe('-0.03em');
  });

  test('L: a focused tree group draws its line on its head row only, on the row’s radius', () => {
    expect(declared(ruleOf('.tree-group:focus-visible'), /outline/)).toBe(
      'none',
    );
    expect(
      valueOf('.tree-group:focus-visible > .tree-group-head', /outline/),
    ).toBe('2px solid var(--primary)');
    expect(valueOf('.tree-row', /border-radius/)).toBe('4px');
  });

  test('단계 5 리뷰 2회차 D: a rule inside @media or @container comes with its own selector, the first one too; no at-rule head is a selector', () => {
    // The first (and only) rule of each at-rule.
    expect(valueOf('.top-bar .radio', /padding-right/)).toBe('8px');
    expect(valueOf('.canvas .react-flow__panel.legend', /margin-bottom/)).toBe(
      'calc(15px + 150px + 8px)',
    );
    expect(rules.filter(([selector]) => selector.includes('@'))).toEqual([]);
    expect(
      parseRules(
        '@import "x.css";\n/* a { } */ .a { color: red; }\n@media (x) {\n  .b, .c { margin: 0; }\n  .d { padding: 0; }\n}\n@container n (y) { .e { gap: 0; } }\n.f { top: 0; }',
      ).map(([selector, body]) => [selector, body.trim()]),
    ).toEqual([
      ['.a', 'color: red;'],
      ['.b, .c', 'margin: 0;'],
      ['.d', 'padding: 0;'],
      ['.e', 'gap: 0;'],
      ['.f', 'top: 0;'],
    ]);
    // The rule after an at-rule is whole too.
    expect(valueOf(".radio[aria-checked='true']", /background/)).toBe(
      'var(--white)',
    );
  });

  test('단계 5 리뷰 2회차 G: a state screen’s title breaks no Korean word in its middle; a long path still wraps anywhere', () => {
    expect(valueOf('.state-screen .state-title', /word-break/)).toBe(
      'keep-all',
    );
    expect(valueOf('.state-screen .state-title', /overflow-wrap/)).toBe(
      'anywhere',
    );
  });

  test('단계 5 리뷰 2회차 H: the top bar’s folder name is 12/16 · 500 (보조)', () => {
    for (const selector of ['.folder-name']) {
      expect(
        [
          valueOf(selector, /font-size/),
          valueOf(selector, /line-height/),
          valueOf(selector, /font-weight/),
        ],
        selector,
      ).toEqual(['12px', '16px', '500']);
    }
    // `.mono` changes the family alone.
    expect(declared(ruleOf('.mono'), /font-weight/)).toBeUndefined();
  });

  test('N: the issue rows and the save state keep to the 4px grid (no 6px)', () => {
    for (const selector of ['.issue-row', '.sync-status']) {
      for (const body of [ruleOf(selector)]) {
        for (const property of [/gap/, /padding/]) {
          const value = declared(body, property) ?? '';
          expect(value, `${selector} ${property.source}`).not.toMatch(/\b6px/);
        }
      }
    }
  });
});
