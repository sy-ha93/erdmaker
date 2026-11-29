import { noteWork } from '../work.js';
import { decompose, type Scan } from './decompose.js';
import type {
  DictionaryIndex,
  IndexedTerm,
  NameGroup,
} from './dictionary-index.js';
import { normalizeName } from './text.js';
import type { Decomposition } from './types.js';

/**
 * The basis of a name (FR-05), the one internal function `namingFor` and
 * `checkNaming` share (spec decision 12):
 * - `unknown-term`: a `term` was given and no term of the index has that id;
 * - `term-name`: its name and the name differ once normalized (either blank or too long included);
 * - `term`, with `term`: the given term, the only basis;
 * - `term`, with `group`: no term was given and the terms of that name are the basis;
 * - `words`: the decomposition, with its scan (for FR-07's exact questions);
 * - `unmatched`, `blank`, `too-long`: the decomposition's.
 */
export type Basis =
  | { readonly status: 'unknown-term'; readonly id: string }
  | { readonly status: 'term-name'; readonly term: IndexedTerm }
  | { readonly status: 'term'; readonly term: IndexedTerm }
  | { readonly status: 'term'; readonly group: NameGroup }
  | {
      readonly status: 'words' | 'unmatched';
      readonly scan: Scan;
      readonly decomposition: Decomposition;
    }
  | { readonly status: 'blank' | 'too-long' };

/**
 * The basis of `name` and `term` in `index` (FR-05, its table in order).
 * A `term` that is not a string is not given. The lookups by id and by
 * name are cells of `'dictionary-lookup'`.
 */
export function basisOf(
  index: DictionaryIndex,
  name: unknown,
  term: unknown,
): Basis {
  const normal = normalizeName(name);
  if (typeof term === 'string') {
    noteWork('dictionary-lookup', 1);
    const found = index.terms.get(term);
    if (found === undefined) return { status: 'unknown-term', id: term };
    return typeof normal === 'string' ||
      found.key === undefined ||
      found.key !== normal.text
      ? { status: 'term-name', term: found }
      : { status: 'term', term: found };
  }
  if (typeof normal === 'string') return { status: normal };
  noteWork('dictionary-lookup', 1);
  const group = index.groups.get(normal.text);
  if (group !== undefined) return { status: 'term', group };
  const { scan, decomposition } = decompose(index, normal);
  return {
    status: decomposition.status === 'matched' ? 'words' : 'unmatched',
    scan,
    decomposition,
  };
}
