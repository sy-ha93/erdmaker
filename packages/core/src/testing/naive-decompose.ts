import type { ReadonlyModel } from '../model/types.js';

/**
 * A reference for `decomposeTerm` (F05 FR-03, FR-04), written from the
 * spec's text alone before the product code (plan 3.1, decision 9). It
 * shares no code with the product: it imports types only, reads the model
 * its own plain way and lists every decomposition by recursion, with no
 * index, no cache and no limit but `LIMIT`. Meant for small dictionaries
 * and names (the random comparison keeps names to 6 code points).
 */

/** More of one listing (decompositions, or coverings by pieces) than this is `too-many`. */
export const LIMIT = 2000;

export type NaiveAnswer =
  | {
      status: 'matched' | 'unmatched' | 'blank' | 'too-long';
      candidates: { words: string[]; physicalName?: string }[];
      truncated: boolean;
      unmatched: string[];
    }
  | { status: 'too-many' };

/** A word as FR-03 reads it: its id, its name as code points, its abbreviation if it has one. */
interface PlainWord {
  id: string;
  name: string[];
  abbreviation?: string;
  order: number;
}

const own = (value: unknown, key: string): unknown =>
  typeof value === 'object' &&
  value !== null &&
  Object.prototype.hasOwnProperty.call(value, key)
    ? (value as Record<string, unknown>)[key]
    : undefined;

const isObject = (value: unknown): boolean =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * FR-03 "이름의 정규화": too long when the raw text has more than 400 code
 * units; otherwise NFC, every code point that is ECMAScript white space
 * dropped; blank when nothing is left, too long past 100 code points.
 */
export function naiveNormalize(name: unknown): string[] | 'blank' | 'too-long' {
  if (typeof name !== 'string') return 'blank';
  if (name.length > 400) return 'too-long';
  const points: string[] = [];
  for (const point of name.normalize('NFC')) {
    if (!/^\s$/u.test(point)) points.push(point);
  }
  if (points.length === 0) return 'blank';
  if (points.length > 100) return 'too-long';
  return points;
}

/**
 * The words of the model in dictionary order (FR-03): the dictionary items
 * in model order, the `words` list of each in written order; an entry that
 * is not an object with a string `id` and `name` is left out, and of the
 * rest only the first of each id is kept. A word whose name is blank or too
 * long is kept (it holds its id) but matches nothing.
 */
export function naiveWords(model: unknown): PlainWord[] {
  const out: PlainWord[] = [];
  const seen = new Set<string>();
  const items = own(model, 'dictionaries');
  if (!Array.isArray(items)) return out;
  for (const item of items) {
    const list = own(own(item, 'data'), 'words');
    if (!isObject(own(item, 'data')) || !Array.isArray(list)) continue;
    for (const entry of list) {
      if (!isObject(entry)) continue;
      const id = own(entry, 'id');
      const name = own(entry, 'name');
      if (typeof id !== 'string' || typeof name !== 'string') continue;
      if (seen.has(id)) continue;
      seen.add(id);
      const normal = naiveNormalize(name);
      const abbreviation = own(entry, 'abbreviation');
      out.push({
        id,
        name: typeof normal === 'string' ? [] : normal,
        ...(typeof abbreviation === 'string' &&
        abbreviation.length >= 1 &&
        abbreviation.length <= 100
          ? { abbreviation }
          : {}),
        order: out.length,
      });
    }
  }
  return out;
}

/** Whether `word` (a usable name) is the code points of `input` from `at`. */
function fits(word: PlainWord, input: string[], at: number): boolean {
  if (word.name.length === 0 || at + word.name.length > input.length) {
    return false;
  }
  for (let k = 0; k < word.name.length; k += 1) {
    if (input[at + k] !== word.name[k]) return false;
  }
  return true;
}

/** Every decomposition of `input` (a word sequence covering it with no gap), or `too-many`. */
export function allDecompositions(
  words: readonly PlainWord[],
  input: string[],
): PlainWord[][] | 'too-many' {
  const out: PlainWord[][] = [];
  let over = false;
  const go = (at: number, path: PlainWord[]): void => {
    if (over) return;
    if (at === input.length) {
      out.push([...path]);
      if (out.length > LIMIT) over = true;
      return;
    }
    for (const word of words) {
      if (fits(word, input, at)) {
        path.push(word);
        go(at + word.name.length, path);
        path.pop();
      }
    }
  };
  go(0, []);
  return over ? 'too-many' : out;
}

/**
 * FR-04 "후보의 순서": at the first word where two decompositions differ
 * (both start there), the longer word first, of equal length the one
 * earlier in dictionary order.
 */
function byOrder(a: PlainWord[], b: PlainWord[]): number {
  for (let k = 0; k < Math.min(a.length, b.length); k += 1) {
    if (a[k] !== b[k]) {
      return b[k]!.name.length - a[k]!.name.length || a[k]!.order - b[k]!.order;
    }
  }
  return a.length - b.length;
}

/** A piece of a covering by pieces: a word, or one code point no word matched. */
type Piece = { word: PlainWord } | { point: string };

/** Every covering of `input` by pieces, or `too-many`. */
function allCoverings(
  words: readonly PlainWord[],
  input: string[],
): Piece[][] | 'too-many' {
  const out: Piece[][] = [];
  let over = false;
  const go = (at: number, path: Piece[]): void => {
    if (over) return;
    if (at === input.length) {
      out.push([...path]);
      if (out.length > LIMIT) over = true;
      return;
    }
    for (const word of words) {
      if (fits(word, input, at)) {
        path.push({ word });
        go(at + word.name.length, path);
        path.pop();
      }
    }
    path.push({ point: input[at]! });
    go(at + 1, path);
    path.pop();
  };
  go(0, []);
  return over ? 'too-many' : out;
}

const unmatchedCount = (cover: Piece[]): number =>
  cover.filter((piece) => 'point' in piece).length;

/**
 * FR-04 "분해가 없으면": fewest unmatched code points, then fewest pieces;
 * then at the first piece where two differ, a word before an unmatched code
 * point and a longer word before a shorter one.
 */
function byBest(a: Piece[], b: Piece[]): number {
  const count = unmatchedCount(a) - unmatchedCount(b);
  if (count !== 0) return count;
  if (a.length !== b.length) return a.length - b.length;
  for (let k = 0; k < a.length; k += 1) {
    const x = a[k]!;
    const y = b[k]!;
    const xLength = 'word' in x ? x.word.name.length : 0;
    const yLength = 'word' in y ? y.word.name.length : 0;
    if (xLength !== yLength) return yLength - xLength;
  }
  return 0;
}

/** The unmatched code points of `cover`, each run of them joined into one text, left to right. */
function runs(cover: Piece[]): string[] {
  const out: string[] = [];
  let run = '';
  for (const piece of cover) {
    if ('point' in piece) {
      run += piece.point;
    } else if (run !== '') {
      out.push(run);
      run = '';
    }
  }
  if (run !== '') out.push(run);
  return out;
}

/** `decomposeTerm(model, name)` as the spec's text says it, or `too-many`. */
export function naiveDecompose(model: unknown, name: unknown): NaiveAnswer {
  const input = naiveNormalize(name);
  if (input === 'blank' || input === 'too-long') {
    return { status: input, candidates: [], truncated: false, unmatched: [] };
  }
  const words = naiveWords(model as ReadonlyModel | null);
  const all = allDecompositions(words, input);
  if (all === 'too-many') return { status: 'too-many' };
  if (all.length > 0) {
    const sorted = [...all].sort(byOrder);
    return {
      status: 'matched',
      candidates: sorted.slice(0, 50).map((path) => ({
        words: path.map((word) => word.id),
        ...(path.every((word) => word.abbreviation !== undefined)
          ? { physicalName: path.map((word) => word.abbreviation).join('_') }
          : {}),
      })),
      truncated: all.length > 50,
      unmatched: [],
    };
  }
  const covers = allCoverings(words, input);
  if (covers === 'too-many') return { status: 'too-many' };
  const best = [...covers].sort(byBest)[0]!;
  return {
    status: 'unmatched',
    candidates: [],
    truncated: false,
    unmatched: runs(best),
  };
}
