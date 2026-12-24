import { estimate, FONT, type Measure } from './svg';

/** Measures with the browser's own fonts, so a text is cut where it really ends. */
export function browserMeasure(): Measure {
  const context = document.createElement('canvas').getContext('2d');
  if (context === null) return estimate;
  let font = '';
  return (text, size, bold) => {
    const next = `${bold ? 700 : 400} ${size}px ${FONT}`;
    // Setting the font is most of the work.
    if (next !== font) context.font = font = next;
    return context.measureText(text).width;
  };
}
