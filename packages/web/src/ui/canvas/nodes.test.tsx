import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { render, screen } from '@testing-library/react';
import { ReactFlowProvider, type NodeProps } from '@xyflow/react';
import { describe, expect, test } from 'vitest';
import type { HostWindow } from '../../fs/open';
import type { Names } from '../../state/memory';
import { createAppStore } from '../../state/store';
import { symbolShape } from '../../view/subtype';
import type { ViewNode } from '../../view/view';
import { StoreContext } from '../store-context';
import { EntityNode, SubtypeNode, type CanvasNode } from './nodes';

/** A subtype symbol whose discriminator label reads `title`. */
function drawSubtype(title: string, names: Names) {
  const node: ViewNode = {
    id: 'subtype:customer_type',
    kind: 'subtype',
    x: 0,
    y: 0,
    width: 120,
    height: 40,
    title,
    rows: [],
    symbol: symbolShape({ x: 14, y: 14 }, 'complete', 'exclusive'),
  };
  const props = { data: { node, names } } as unknown as NodeProps<CanvasNode>;
  render(
    <ReactFlowProvider>
      <SubtypeNode {...props} />
    </ReactFlowProvider>,
  );
  return screen.getByTestId('subtype-customer_type').querySelector('text')!;
}

describe('FR-13 서브타입 기호의 구분자 글', () => {
  test('the physical name of the discriminator is in the fixed-width font', () => {
    const label = drawSubtype('CUST_TYPE_CD', 'physical');
    expect(label.textContent).toBe('CUST_TYPE_CD');
    expect(label.classList.contains('mono')).toBe(true);
  });

  test('the logical name is not', () => {
    const label = drawSubtype('고객유형코드', 'logical');
    expect(label.textContent).toBe('고객유형코드');
    expect(label.classList.contains('mono')).toBe(false);
  });
});

/** WCAG 2's contrast ratio of two `#rrggbb` colors (the test's own formula). */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((at) => {
      const c = parseInt(hex.slice(at, at + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [light, dark] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** An entity box whose layout color is `color`; the head's text and background as rendered. */
function drawEntity(color: string) {
  const node: ViewNode = {
    id: 'order',
    kind: 'entity',
    x: 0,
    y: 0,
    width: 196,
    height: 32,
    title: '주문',
    rows: [],
    color,
  };
  const props = {
    data: { node, names: 'logical' },
  } as unknown as NodeProps<CanvasNode>;
  const store = createAppStore({
    win: {} as HostWindow,
    files: {
      isSupported: () => true,
      requestReadAccess: () => Promise.resolve('granted'),
    },
  });
  render(
    <StoreContext value={store}>
      <ReactFlowProvider>
        <EntityNode {...props} />
      </ReactFlowProvider>
    </StoreContext>,
  );
  const box = screen.getByTestId('node-order');
  return {
    back: box.style.getPropertyValue('--head-color'),
    text: box.style.getPropertyValue('--head-text'),
  };
}

describe('FR-16 레이아웃 색의 머리 글자 (4.5:1)', () => {
  test.each([
    ['dark', '#1c2433', '#ffffff'],
    ['dark blue', '#2f5bd6', '#ffffff'],
    ['light', '#fff6e0', '#1c2433'],
    ['white', '#ffffff', '#1c2433'],
    [
      'mid grey, where neither the text color nor white reaches 4.5',
      '#808080',
      '#000000',
    ],
    ['mid green', '#4caf50', '#1c2433'],
  ])('%s head %s gets %s, 4.5:1 or more', (_, color, expected) => {
    const { back, text } = drawEntity(color);
    expect(back).toBe(color);
    expect(text).toBe(expected);
    expect(contrast(text, back)).toBeGreaterThanOrEqual(4.5);
  });

  test('the head rule writes its text in --head-text', () => {
    // happy-dom's import.meta.url is no file URL: the repository is found from the working folder.
    let dir = process.cwd();
    while (!existsSync(join(dir, 'pnpm-workspace.yaml'))) dir = dirname(dir);
    const styles = readFileSync(
      join(dir, 'packages/web/src/styles.css'),
      'utf8',
    );
    const rule = /\.entity-head \{([^}]*)\}/.exec(styles)?.[1] ?? '';
    expect(rule).toContain('background: var(--head-color)');
    expect(rule).toContain('color: var(--head-text, inherit)');
  });
});
