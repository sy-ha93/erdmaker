/**
 * The string handling of the dictionary code, in one file (F05 plan
 * decision 2): every text here is one name (at most 400 raw code units,
 * 100 code points once normalized), one abbreviation (at most 100 code
 * units), one physical name or one message, never a list of the model.
 */

/** A name normalized by FR-03: its code points, and the code unit offset of each (and of the end). */
export interface NormalName {
  /** The normalized text: NFC, every white space code point dropped. */
  readonly text: string;
  /** The number of code points. */
  readonly length: number;
  /** `offsets[i]` is where code point `i` starts in `text`; `offsets[length]` is its end. */
  readonly offsets: readonly number[];
}

/** FR-03: a raw name longer than this many code units is too long and not normalized. */
export const RAW_LIMIT = 400;
/** FR-03: a normalized name longer than this many code points is too long. */
export const NAME_LIMIT = 100;
/** FR-03: an abbreviation is one only up to this many code units. */
export const ABBREVIATION_LIMIT = 100;
/** FR-04: the longest physical name of a decomposition (100 words × 100, and 99 separators). */
export const PHYSICAL_LIMIT = 10_099;
/** Appendix B: quoted text is cut after this many code points. */
const QUOTE_LIMIT = 50;

const SPACE = /^\s$/u;

/**
 * FR-03 "이름의 정규화": `too-long` when the raw text has more than 400
 * code units (it is not normalized); otherwise NFC with every code point
 * that is ECMAScript white space dropped, `blank` when nothing is left and
 * `too-long` past 100 code points. A value that is not a string is blank.
 */
export function normalizeName(raw: unknown): NormalName | 'blank' | 'too-long' {
  if (typeof raw !== 'string') return 'blank';
  if (raw.length > RAW_LIMIT) return 'too-long';
  let text = '';
  const offsets: number[] = [];
  for (const point of raw.normalize('NFC')) {
    if (SPACE.test(point)) continue;
    offsets.push(text.length);
    text += point;
    if (offsets.length > NAME_LIMIT) return 'too-long';
  }
  if (offsets.length === 0) return 'blank';
  const length = offsets.length;
  offsets.push(text.length);
  return { text, length, offsets };
}

/** The code points `from` to `to` (exclusive) of a normalized name, as text. */
export function pointsOf(name: NormalName, from: number, to: number): string {
  return name.text.slice(name.offsets[from], name.offsets[to]); // work-ok: a string: one name (at most 100 code points)
}

/** The code units of `text` from `from`, `length` of them. */
export function unitsOf(text: string, from: number, length: number): string {
  return text.slice(from, from + length); // work-ok: a string: at most one abbreviation (100 code units) of one physical name
}

/** FR-04: abbreviations joined with `_`, as written. */
export function joinAbbreviations(abbreviations: readonly string[]): string {
  return abbreviations.join('_'); // work-ok: a string: one physical name (at most 100 abbreviations)
}

/** Appendix B: `"<text>"`, cut after 50 code points with `…`. */
export function quote(text: string): string {
  let out = '';
  let count = 0;
  for (const point of text) {
    if (count === QUOTE_LIMIT) return `"${out}…"`;
    out += point;
    count += 1;
  }
  return `"${out}"`;
}

/** Appendix B: each text quoted, joined with `, `. */
export function quoteList(texts: readonly string[]): string {
  let out = '';
  for (const text of texts)
    out += out === '' ? quote(text) : `, ${quote(text)}`;
  return out;
}
