import { escapeText } from './svg';

export interface Picture {
  /** The SVG document. */
  text: string;
  width: number;
  height: number;
}

/** Twice the size, for sharp text on a dense screen and in a document. */
const PNG_SCALE = 2;
/** What a browser's canvas takes on a side, and pixels that fit in memory (4 bytes each). */
const PNG_SIDE = 16_384;
const PNG_PIXELS = 120_000_000;

/** How much larger than the drawing its PNG is: 2, less when it would be too large. */
export const pngScale = ({
  width,
  height,
}: {
  width: number;
  height: number;
}): number =>
  Math.min(
    PNG_SCALE,
    PNG_SIDE / Math.max(width, height),
    Math.sqrt(PNG_PIXELS / (width * height)),
  );

/** The picture as a PNG; throws when the browser cannot draw it. */
export async function pngOf(picture: Picture): Promise<Blob> {
  const url = URL.createObjectURL(
    new Blob([picture.text], { type: 'image/svg+xml' }),
  );
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = pngScale(picture);
    const canvas = document.createElement('canvas');
    // At least a pixel: a drawing may be thousands of times wider than high.
    canvas.width = Math.max(1, Math.floor(picture.width * scale));
    canvas.height = Math.max(1, Math.floor(picture.height * scale));
    const context = canvas.getContext('2d');
    if (context === null) throw new Error('No canvas');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve, reject) =>
      canvas.toBlob(
        (blob) =>
          blob === null ? reject(new Error('No picture')) : resolve(blob),
        'image/png',
      ),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The longest side a PDF page may have (200 inches), in CSS pixels. */
const PDF_SIDE = 19_200;
/** The shortest: a page of a pixel or two comes out empty. */
const PDF_LEAST = 96;

/** A page of exactly the picture, to print into a PDF. */
export function printPage(picture: Picture, title: string): string {
  const scale = Math.min(1, PDF_SIDE / Math.max(picture.width, picture.height));
  const side = (length: number) =>
    Math.max(PDF_LEAST, Math.ceil(length * scale));
  const width = side(picture.width);
  const height = side(picture.height);
  return (
    `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${escapeText(title)}</title><style>` +
    `@page{size:${width}px ${height}px;margin:0}` +
    `html,body{margin:0;width:${width}px;height:${height}px;overflow:hidden}` +
    // A little lower than the page: rounding must not start a second one.
    `svg{display:block;width:${width}px;height:${height - 1}px;print-color-adjust:exact;-webkit-print-color-adjust:exact}` +
    `</style></head><body>${picture.text}</body></html>`
  );
}

/**
 * Opens the browser's print window with the picture as its one page: saved
 * as a PDF from there, its texts are texts in the reader's own fonts.
 */
export function printPicture(picture: Picture, title: string): void {
  const frame = document.createElement('iframe');
  frame.style.cssText =
    'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.srcdoc = printPage(picture, title);
  frame.addEventListener('load', () => {
    const page = frame.contentWindow;
    if (page === null) return;
    page.addEventListener('afterprint', () =>
      // Not inside the event: the frame's own print call is still running.
      setTimeout(() => frame.remove(), 0),
    );
    page.focus();
    page.print();
  });
  document.body.append(frame);
}
