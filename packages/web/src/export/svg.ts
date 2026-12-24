import type { Names } from '../state/memory';
import { headTextColor, colors } from '../ui/theme';
import {
  BODY_PAD,
  BOX_PAD,
  DIVIDER_HEIGHT,
  HEAD_HEIGHT,
  KEY_WIDTH,
  keyMark,
  ROW_HEIGHT,
  TEXT_GAP,
  textWidth,
} from '../view/boxes';
import type { Rect } from '../view/ghosts';
import type { CanvasView, ViewEdge, ViewNode } from '../view/view';

/** The space around the drawing. */
export const SVG_MARGIN = 40;

export const FONT =
  "'SF Pro Display', 'SF UI Display', Pretendard, 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif";
const MONO = "'SF Mono', ui-monospace, Menlo, monospace";

/** How wide `text` is at `size` px; the canvas measures it, a test estimates. */
export type Measure = (text: string, size: number, bold: boolean) => number;

export const estimate: Measure = (text, size, bold) =>
  textWidth(text, size) * (bold ? 1.05 : 1);

/** What XML cannot hold, even escaped: most control characters, lone surrogates, two others. */
const NOT_XML =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** A text as XML and HTML hold it, in an element or a quoted attribute. */
export const escapeText = (text: string): string =>
  text.replace(NOT_XML, '\ufffd').replace(/[&<>"']/g, (char) => ESCAPES[char]);

/** `text` cut to `width` with an ellipsis, as the canvas cuts it. */
export function fitText(
  text: string,
  width: number,
  size: number,
  bold: boolean,
  measure: Measure,
): string {
  if (measure(text, size, bold) <= width) return text;
  const chars = [...text];
  let low = 0;
  let high = chars.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    const cut = `${chars.slice(0, middle).join('')}…`;
    if (measure(cut, size, bold) <= width) low = middle;
    else high = middle - 1;
  }
  return `${chars.slice(0, low).join('')}…`;
}

interface TextLook {
  size: number;
  fill: string;
  bold?: boolean;
  anchor?: 'middle' | 'end';
  mono?: boolean;
}

/** One text, `y` its middle; one that was cut carries the whole as its title. */
function textAt(
  x: number,
  y: number,
  text: string,
  look: TextLook,
  whole = text,
): string {
  // Not `dominant-baseline`: drawing programs do not all follow it.
  const base = Math.round((y + look.size * 0.35) * 100) / 100;
  return (
    `<text x="${x}" y="${base}" font-size="${look.size}" fill="${look.fill}"` +
    (look.bold ? ' font-weight="700"' : '') +
    (look.anchor === undefined ? '' : ` text-anchor="${look.anchor}"`) +
    (look.mono ? ` font-family="${escapeText(MONO)}"` : '') +
    `>${whole === text ? '' : `<title>${escapeText(whole)}</title>`}` +
    `${escapeText(text)}</text>`
  );
}

function entityBox(node: ViewNode, measure: Measure): string {
  const { x, y, width, height, rows } = node;
  const inner = width - 2 * BOX_PAD;
  const head = node.color ?? colors.erdHead;
  const headText =
    node.color === undefined ? colors.erdText : headTextColor(node.color);
  const parts = [
    // Half a pixel in, so the 1px edge is inside the box as on the canvas.
    `<rect x="${x + 0.5}" y="${y + 0.5}" width="${width - 1}" height="${height - 1}" rx="2.5" fill="${colors.white}"/>`,
    `<path d="M${x} ${y + HEAD_HEIGHT}V${y + 3}a3 3 0 0 1 3 -3H${x + width - 3}a3 3 0 0 1 3 3V${y + HEAD_HEIGHT}Z" fill="${escapeText(head)}"/>`,
    `<path d="M${x} ${y + HEAD_HEIGHT - 0.5}H${x + width}" stroke="${colors.erdBorder}"/>`,
  ];
  let titleWidth = inner;
  const middle = y + (HEAD_HEIGHT - 1) / 2;
  if (node.schema !== undefined) {
    const schema = fitText(node.schema, inner / 2, 11, false, measure);
    titleWidth -= measure(schema, 11, false) + TEXT_GAP;
    parts.push(
      `<g class="detail">${textAt(
        x + width - BOX_PAD,
        middle,
        schema,
        {
          size: 11,
          anchor: 'end',
          fill: node.color === undefined ? colors.erdMuted : headText,
        },
        node.schema,
      )}</g>`,
    );
  }
  parts.push(
    `<g class="head">${textAt(
      x + BOX_PAD,
      middle,
      fitText(node.title, titleWidth, 12.5, true, measure),
      { size: 12.5, bold: true, fill: headText },
      node.title,
    )}</g>`,
  );
  if (rows.length > 0) {
    const pkRows = rows.filter((row) => row.key.startsWith('PK')).length;
    parts.push('<g class="detail">');
    let top = y + HEAD_HEIGHT + BODY_PAD;
    rows.forEach((row, k) => {
      if (k === pkRows) top += DIVIDER_HEIGHT;
      const at = top + ROW_HEIGHT / 2;
      const type = fitText(row.type, inner * 0.55, 11, false, measure);
      const typeWidth = type === '' ? 0 : measure(type, 11, false) + TEXT_GAP;
      if (row.key !== '') {
        parts.push(
          textAt(x + BOX_PAD, at, keyMark(row.key), {
            size: 9.5,
            bold: true,
            fill: row.key.startsWith('PK') ? colors.erdPk : colors.erdFk,
          }),
        );
      }
      parts.push(
        textAt(
          x + BOX_PAD + KEY_WIDTH,
          at,
          fitText(row.name, inner - KEY_WIDTH - typeWidth, 12, false, measure),
          { size: 12, fill: colors.erdText },
          row.name,
        ),
      );
      if (type !== '') {
        parts.push(
          textAt(
            x + width - BOX_PAD,
            at,
            type,
            { size: 11, fill: colors.erdMuted, anchor: 'end' },
            row.type,
          ),
        );
      }
      top += ROW_HEIGHT;
    });
    if (pkRows > 0) {
      const line =
        y + HEAD_HEIGHT + BODY_PAD + pkRows * ROW_HEIGHT + DIVIDER_HEIGHT / 2;
      parts.push(
        `<path d="M${x} ${line}H${x + width}" stroke="${colors.erdBorder}"/>`,
      );
    }
    parts.push('</g>');
  }
  parts.push(
    `<rect class="edge" x="${x + 0.5}" y="${y + 0.5}" width="${width - 1}" height="${height - 1}" rx="2.5" fill="none" stroke="${colors.erdBorder}"/>`,
  );
  return parts.join('');
}

function ghostBox(node: ViewNode, names: Names, measure: Measure): string {
  const { x, y, width, height } = node;
  return (
    `<rect class="edge" x="${x + 0.5}" y="${y + 0.5}" width="${width - 1}" height="${height - 1}" rx="2.5" fill="${colors.erdGhostHead}" stroke="${colors.erdGhostLine}" stroke-dasharray="3 3"/>` +
    `<g class="head">${textAt(
      x + BOX_PAD,
      y + height / 2,
      fitText(node.title, width - 2 * BOX_PAD, 12, false, measure),
      {
        size: 12,
        fill: colors.secondaryOnMuted,
        mono: names === 'physical',
      },
      node.title,
    )}</g>`
  );
}

function symbol(node: ViewNode, names: Names): string {
  const shape = node.symbol;
  if (shape === undefined) return '';
  const lines = [...shape.cross, ...shape.underlines]
    .map(({ from, to }) => `M${from.x} ${from.y}L${to.x} ${to.y}`)
    .join('');
  return (
    `<circle cx="${shape.circle.cx}" cy="${shape.circle.cy}" r="${shape.circle.r}" fill="${colors.white}" stroke="${colors.erdLine}" stroke-width="1.4"/>` +
    `<path d="${lines}" stroke="${colors.erdLine}" stroke-width="1.4"/>` +
    (node.title === ''
      ? ''
      : `<g class="detail">${textAt(shape.label.x, shape.label.y, node.title, {
          size: 11,
          fill: colors.secondaryOnMuted,
          mono: names === 'physical',
        })}</g>`)
  );
}

function line(edge: ViewEdge): string {
  const { points } = edge;
  // A dash path a segment, as on the canvas: one long dashed path is slow to draw.
  const paths = edge.dashed
    ? points
        .slice(1)
        .map(
          (to, k) =>
            `<path d="M${points[k].x} ${points[k].y}L${to.x} ${to.y}" stroke-dasharray="6 4" stroke-dashoffset="${edge.dashOffsets[k]}"/>`,
        )
        .join('')
    : `<path d="M${points.map((point) => `${point.x} ${point.y}`).join('L')}"/>`;
  const marks = (edge.markers?.ends ?? [])
    .filter((d) => d !== '')
    .map((d) => `<path d="${d}" fill="${colors.white}"/>`)
    .join('');
  const count = edge.markers?.count;
  return (
    paths +
    (marks === '' && count === undefined
      ? ''
      : `<g class="detail">${marks}${
          count === undefined
            ? ''
            : `<g stroke="none">${textAt(count.x, count.y, count.text, {
                size: 10,
                fill: colors.erdText,
                anchor: 'middle',
              })}</g>`
        }</g>`)
  );
}

/** The rectangle the drawing takes, its margin included; `undefined` when there is nothing. */
export function drawingBounds(
  view: CanvasView,
  measure: Measure = estimate,
): Rect | undefined {
  if (view.nodes.length === 0) return undefined;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  const take = (x: number, y: number) => {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  };
  for (const node of view.nodes) {
    take(node.x, node.y);
    take(node.x + node.width, node.y + node.height);
    if (node.symbol !== undefined && node.title !== '') {
      const { label } = node.symbol;
      take(label.x + measure(node.title, 11, false), label.y);
    }
  }
  for (const { points } of view.edges)
    for (const { x, y } of points) take(x, y);
  left = Math.floor(left) - SVG_MARGIN;
  top = Math.floor(top) - SVG_MARGIN;
  return {
    x: left,
    y: top,
    width: Math.ceil(right) + SVG_MARGIN - left,
    height: Math.ceil(bottom) + SVG_MARGIN - top,
  };
}

/**
 * The drawing's elements (F16): lines, then boxes, as the canvas stacks
 * them. Every text of the model is escaped, so it goes into a page as is.
 * `data-node`, `data-parent` and `data-child` are for the viewer.
 */
export function drawing(
  view: CanvasView,
  names: Names,
  measure: Measure = estimate,
): string {
  const lines = view.edges
    .map(
      (edge) =>
        `<g class="line" data-parent="${escapeText(edge.parent)}" data-child="${escapeText(edge.child)}">${line(edge)}</g>`,
    )
    .join('');
  const boxes = view.nodes
    .map(
      (node) =>
        `<g class="${node.kind}" data-node="${escapeText(node.id)}">${
          node.kind === 'entity'
            ? entityBox(node, measure)
            : node.kind === 'ghost'
              ? ghostBox(node, names, measure)
              : symbol(node, names)
        }</g>`,
    )
    .join('');
  return (
    `<g fill="none" stroke="${colors.erdLine}" stroke-width="1.4">${lines}</g>` +
    `<g>${boxes}</g>`
  );
}

/** A view as an SVG document (F16): vector, its texts `<text>`; `undefined` for an empty view. */
export function viewSvg(
  view: CanvasView,
  names: Names,
  title: string,
  measure: Measure = estimate,
): { text: string; width: number; height: number } | undefined {
  const bounds = drawingBounds(view, measure);
  if (bounds === undefined) return undefined;
  const { x, y, width, height } = bounds;
  return {
    width,
    height,
    text:
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${x} ${y} ${width} ${height}" font-family="${escapeText(FONT)}">` +
      `<title>${escapeText(title)}</title>` +
      `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${colors.white}"/>` +
      `${drawing(view, names, measure)}</svg>\n`,
  };
}
