import { describe, expect, test } from 'vitest';
import type { CanvasView, ViewNode } from '../view/view';
import { pngScale, printPage } from './picture';
import {
  drawingBounds,
  escapeText,
  estimate,
  fitText,
  SVG_MARGIN,
  viewSvg,
} from './svg';

const box = (over: Partial<ViewNode> = {}): ViewNode => ({
  id: 'customer',
  kind: 'entity',
  x: 100,
  y: 50,
  width: 200,
  height: 80,
  title: '고객',
  rows: [
    { id: 'id', key: 'PK', name: '고객번호', type: 'integer' },
    { id: 'name', key: '', name: '이름', type: 'string(40)' },
  ],
  ...over,
});
const view = (...nodes: ViewNode[]): CanvasView => ({
  tab: '*',
  nodes,
  edges: [],
});

describe('viewSvg', () => {
  test('the names and types are texts, and the size holds the drawing and its margin', () => {
    const svg = viewSvg(view(box()), 'logical', '모델')!;
    for (const text of ['고객', '고객번호', '이름', 'string(40)', 'PK']) {
      expect(svg.text).toContain(`>${text}</text>`);
    }
    expect(svg.width).toBe(200 + 2 * SVG_MARGIN);
    expect(svg.height).toBe(80 + 2 * SVG_MARGIN);
    expect(svg.text).toContain(`viewBox="60 10 280 160"`);
    expect(svg.text).not.toContain('foreignObject');
  });

  test('a view with nothing to draw has no picture', () => {
    expect(viewSvg(view(), 'logical', '모델')).toBeUndefined();
    expect(drawingBounds(view())).toBeUndefined();
  });

  test("a model's text is never markup, and what XML cannot hold is replaced", () => {
    const { text } = viewSvg(
      view(
        box({
          id: '"><script>',
          title: '<b>&"\u0001\ud800',
          color: '"/><script>',
        }),
      ),
      'logical',
      '</title><script>',
    )!;
    expect(text).not.toContain('<script>');
    expect(text).toContain('&lt;b&gt;&amp;&quot;\ufffd\ufffd');
    expect(escapeText('😀')).toBe('😀');
  });

  test('a text too long for its box is cut, and the whole is its title', () => {
    const name = '아주 긴 속성 이름 '.repeat(5).trim();
    const { text } = viewSvg(
      view(box({ rows: [{ id: 'a', key: '', name, type: 'string' }] })),
      'logical',
      '모델',
    )!;
    expect(text).toContain(`<title>${name}</title>`);
    expect(text).toMatch(/…<\/text>/);
  });

  test('fitText keeps what fits and never goes over the width', () => {
    expect(fitText('이름', 100, 12, false, estimate)).toBe('이름');
    for (const width of [10, 30, 55, 90]) {
      const cut = fitText(
        '가나다라마바사아자차카타',
        width,
        12,
        false,
        estimate,
      );
      expect(cut.endsWith('…')).toBe(true);
      if (cut !== '…') {
        expect(estimate(cut, 12, false)).toBeLessThanOrEqual(width);
      }
    }
  });
});

describe('PNG와 PDF의 크기', () => {
  test('a PNG is twice the size until a browser could not hold it', () => {
    expect(pngScale({ width: 1000, height: 800 })).toBe(2);
    for (const size of [
      { width: 40_000, height: 500 },
      { width: 12_000, height: 14_000 },
    ]) {
      const scale = pngScale(size);
      expect(size.width * scale).toBeLessThanOrEqual(16_384);
      expect(size.width * size.height * scale ** 2).toBeLessThanOrEqual(
        120_000_001,
      );
    }
  });

  test('the page is the size of the picture, less when a PDF could not be so long', () => {
    const page = (width: number, height: number) =>
      printPage({ text: '<svg/>', width, height }, 'a');
    expect(page(300, 200)).toContain('@page{size:300px 200px');
    expect(page(38_400, 200)).toContain('@page{size:19200px 100px');
  });
});
