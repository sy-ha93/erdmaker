import { noteWork } from '../work.js';
import type {
  DictionaryIndex,
  IndexedWord,
  NameEntry,
} from './dictionary-index.js';
import { joinAbbreviations, type NormalName, pointsOf } from './text.js';
import type { Decomposition } from './types.js';

/** FR-04: at most this many candidates are given. */
export const CANDIDATE_LIMIT = 50;

/** The words of one name that match at a place, and how many code points they take. */
export interface Match {
  readonly length: number;
  readonly entry: NameEntry;
}

/**
 * What FR-04 finds from the back once per name: at each place the matches
 * there (longest first), whether the rest of the name is covered by words
 * from there, and whether such a cover has a word without an abbreviation
 * (FR-07's second question).
 */
export interface Scan {
  readonly name: NormalName;
  /** `matches[i]`, longest first; `matches[n]` is empty. */
  readonly matches: readonly (readonly Match[])[];
  /** `covered[i]`: the code points from `i` to the end are covered by words (`covered[n]` is true). */
  readonly covered: readonly boolean[];
  /** `bare[i]`: some cover from `i` has a word without an abbreviation. */
  readonly bare: readonly boolean[];
}

/**
 * The scan of `name` (FR-04): from the back, at each place, each length up
 * to the longest word name is looked up once in the name map, so the
 * lookups are at most n × min(n, W). Each lookup is one cell of
 * `'dictionary-lookup'`.
 */
export function scanName(index: DictionaryIndex, name: NormalName): Scan {
  const n = name.length;
  const matches: Match[][] = [];
  const covered: boolean[] = [];
  const bare: boolean[] = [];
  for (let i = 0; i <= n; i += 1) {
    matches.push([]);
    covered.push(i === n);
    bare.push(false);
  }
  let lookups = 0;
  for (let i = n - 1; i >= 0; i -= 1) {
    const here = matches[i]!;
    for (
      let length = Math.min(index.longest, n - i);
      length >= 1;
      length -= 1
    ) {
      lookups += 1;
      const entry = index.names.get(pointsOf(name, i, i + length));
      if (entry === undefined) continue;
      here.push({ length, entry });
      if (covered[i + length]) {
        covered[i] = true;
        if (entry.withoutAbbreviation || bare[i + length]) bare[i] = true;
      }
    }
  }
  if (lookups > 0) noteWork('dictionary-lookup', lookups);
  return { name, matches, covered, bare };
}

/** A candidate of FR-04 from its words: their ids, and the joined abbreviations when each has one. */
function candidateOf(path: readonly IndexedWord[]): {
  words: string[];
  physicalName?: string;
} {
  const words: string[] = [];
  const abbreviations: string[] = [];
  for (const word of path) {
    words.push(word.id);
    if (word.abbreviation !== undefined) abbreviations.push(word.abbreviation);
  }
  return abbreviations.length === path.length
    ? { words, physicalName: joinAbbreviations(abbreviations) }
    : { words };
}

/** A place of the walk: which match and which word of it comes next. */
interface Frame {
  readonly at: number;
  match: number;
  word: number;
}

/**
 * The first 50 decompositions in the order of FR-04 (depth first: at each
 * place the longer word first, of the same length in dictionary order),
 * and whether there are more. Never steps onto a place from which the rest
 * is not covered, so each step is on the way to a decomposition given or
 * to the 51st, at most (given + 1) × n steps; each is one cell of
 * `'dictionary-walk'`.
 */
export function walkCandidates(scan: Scan): {
  candidates: { words: string[]; physicalName?: string }[];
  truncated: boolean;
} {
  const n = scan.name.length;
  const candidates: { words: string[]; physicalName?: string }[] = [];
  let truncated = false;
  if (!scan.covered[0]) return { candidates, truncated };
  const path: IndexedWord[] = [];
  const frames: Frame[] = [{ at: 0, match: 0, word: 0 }];
  let steps = 0;
  while (frames.length > 0) {
    const frame = frames[frames.length - 1]!;
    if (frame.at === n) {
      if (candidates.length === CANDIDATE_LIMIT) {
        truncated = true;
        break;
      }
      candidates.push(candidateOf(path));
      frames.pop();
      path.pop();
      continue;
    }
    const here = scan.matches[frame.at]!;
    let next: IndexedWord | undefined;
    let length = 0;
    while (frame.match < here.length) {
      const match = here[frame.match]!;
      if (
        scan.covered[frame.at + match.length] &&
        frame.word < match.entry.words.length
      ) {
        next = match.entry.words[frame.word]!;
        length = match.length;
        frame.word += 1;
        break;
      }
      frame.match += 1;
      frame.word = 0;
    }
    if (next === undefined) {
      frames.pop();
      path.pop();
      continue;
    }
    steps += 1;
    path.push(next);
    frames.push({ at: frame.at + length, match: 0, word: 0 });
  }
  if (steps > 0) noteWork('dictionary-walk', steps);
  return { candidates, truncated };
}

/**
 * FR-04 "분해가 없으면": of the covers by pieces (a word, or one code point
 * no word matched), one with the fewest unmatched code points, then the
 * fewest pieces; still tied, at the first place two differ a word comes
 * before an unmatched code point and a longer word before a shorter one.
 * Its runs of unmatched code points, left to right. Found from the back
 * over the matches of the scan, then walked once from the front (at most
 * n steps of `'dictionary-walk'`).
 */
export function unmatchedOf(scan: Scan): string[] {
  const n = scan.name.length;
  const missed: number[] = [];
  const pieces: number[] = [];
  /** The length of the word chosen at each place; 0 for an unmatched code point. */
  const choice: number[] = [];
  for (let i = 0; i <= n; i += 1) {
    missed.push(0);
    pieces.push(0);
    choice.push(0);
  }
  for (let i = n - 1; i >= 0; i -= 1) {
    // An unmatched code point last: a word of the same cost comes before it.
    let bestMissed = missed[i + 1]! + 1;
    let bestPieces = pieces[i + 1]! + 1;
    let best = 0;
    // Shortest first with `<=`: of the same cost a longer word replaces a
    // shorter one, and any word replaces the unmatched code point.
    for (let k = scan.matches[i]!.length - 1; k >= 0; k -= 1) {
      const length = scan.matches[i]![k]!.length;
      const m = missed[i + length]!;
      const p = pieces[i + length]! + 1;
      if (m < bestMissed || (m === bestMissed && p <= bestPieces)) {
        bestMissed = m;
        bestPieces = p;
        best = length;
      }
    }
    missed[i] = bestMissed;
    pieces[i] = bestPieces;
    choice[i] = best;
  }
  const out: string[] = [];
  let steps = 0;
  let run = -1;
  let i = 0;
  while (i < n) {
    steps += 1;
    if (choice[i] === 0) {
      if (run < 0) run = i;
      i += 1;
      continue;
    }
    if (run >= 0) {
      out.push(pointsOf(scan.name, run, i));
      run = -1;
    }
    i += choice[i]!;
  }
  if (run >= 0) out.push(pointsOf(scan.name, run, n));
  if (steps > 0) noteWork('dictionary-walk', steps);
  return out;
}

/** `decomposeTerm` of a name that normalized (FR-04), with the scan it came from. */
export function decompose(
  index: DictionaryIndex,
  name: NormalName,
): { scan: Scan; decomposition: Decomposition } {
  const scan = scanName(index, name);
  if (scan.covered[0]) {
    const { candidates, truncated } = walkCandidates(scan);
    return {
      scan,
      decomposition: {
        status: 'matched',
        candidates,
        truncated,
        unmatched: [],
      },
    };
  }
  return {
    scan,
    decomposition: {
      status: 'unmatched',
      candidates: [],
      truncated: false,
      unmatched: unmatchedOf(scan),
    },
  };
}
