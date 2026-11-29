import { noteWork } from '../work.js';
import type { Scan } from './decompose.js';
import { PHYSICAL_LIMIT, unitsOf } from './text.js';

/**
 * Whether some decomposition of the scanned name has exactly `physical` as
 * its physical name (F05 FR-07 4, decision 23), independent of the 50
 * candidates and of the dictionary order. Follows the states (place i of
 * the name, place j of the physical name) that can be reached: at i, for
 * each pair (word length, abbreviation length) of the words with an
 * abbreviation that match there, one lookup of the next code units of the
 * physical name in that set of abbreviations; a fit that ends the name must
 * end the physical name too, one that does not must be followed by `_`,
 * and moves to (i + word length, j + abbreviation length + 1) unless that
 * state was reached already. Abbreviations are taken as written: an `_` in
 * one is not a separator. Each lookup and each move is one cell of
 * `'dictionary-follow'`, at most 2K per state, so the work is at most
 * (n + 1) × (m + 1) × max(K, 1). A physical name longer than 10,099 code
 * units is no decomposition's and is not followed. The one entry for
 * `checkNaming`, called through this module (plan 4.2).
 */
export function followPhysicalName(scan: Scan, physical: string): boolean {
  const m = physical.length;
  if (m > PHYSICAL_LIMIT) return false;
  const n = scan.name.length;
  let cells = 0;
  const reached = new Set<number>([0]);
  const states: number[] = [0, 0];
  let found = false;
  while (states.length > 0 && !found) {
    const j = states.pop()!;
    const i = states.pop()!;
    for (const match of scan.matches[i]!) {
      const end = i + match.length;
      if (!scan.covered[end]) continue;
      for (const [length, abbreviations] of match.entry.abbreviations) {
        if (j + length > m) continue;
        cells += 1;
        if (!abbreviations.has(unitsOf(physical, j, length))) continue;
        const after = j + length;
        if (end === n) {
          if (after === m) found = true;
          continue;
        }
        if (physical.charCodeAt(after) !== 0x5f) continue;
        const state = end * (m + 1) + after + 1;
        if (reached.has(state)) continue;
        reached.add(state);
        cells += 1;
        states.push(end, after + 1);
      }
      if (found) break;
    }
  }
  if (cells > 0) noteWork('dictionary-follow', cells);
  return found;
}
