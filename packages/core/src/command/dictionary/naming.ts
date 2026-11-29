import type {
  DataType,
  PhysicalTypes,
  ReadonlyModel,
} from '../../model/types.js';
import { field } from '../../validate/plain.js';
import type { FilePositions } from '../../validate/issues.js';
import { basisOf } from './basis.js';
import { checkWith } from './check.js';
import { decompose } from './decompose.js';
import type { IndexedTerm } from './dictionary-index.js';
import { indexOf } from './index-cache.js';
import { resolveWith } from './resolve.js';
import { normalizeName } from './text.js';
import type {
  Decomposition,
  Naming,
  NamingCandidate,
  NamingReport,
  ResolvedType,
} from './types.js';

/** FR-05: at most this many term candidates are given. */
const TERM_LIMIT = 50;

const blankDecomposition = (): Decomposition => ({
  status: 'blank',
  candidates: [],
  truncated: false,
  unmatched: [],
});

const blankNaming = (): Naming => ({
  status: 'blank',
  candidates: [],
  truncated: false,
  unmatched: [],
});

/**
 * The words of a name in the dictionary (F05 FR-04): every way to cover the
 * normalized name with dictionary words, in a fixed order, the first 50.
 * Pure, deterministic, and never throws (FR-03: on a model that is not
 * plain data, an error inside gives `blank`).
 */
export function decomposeTerm(
  model: ReadonlyModel,
  name: string,
): Decomposition {
  try {
    // Before the index: a name that cannot be checked costs nothing (plan decision 12).
    const normal = normalizeName(name);
    if (typeof normal === 'string') {
      return {
        status: normal,
        candidates: [],
        truncated: false,
        unmatched: [],
      };
    }
    return decompose(indexOf(model), normal).decomposition;
  } catch {
    return blankDecomposition();
  }
}

/** A term as a candidate of FR-05: no key for a value it does not have; a new object. */
function termCandidate(term: IndexedTerm): NamingCandidate {
  const words: string[] = [];
  for (const word of term.words ?? []) words.push(word);
  const out: NamingCandidate = { term: term.id, words };
  if (term.physicalName !== undefined) out.physicalName = term.physicalName;
  if (term.domain !== undefined) out.domain = term.domain;
  return out;
}

/**
 * The standard of a name (F05 FR-05): the given `term` alone, else the
 * terms of that name, else its decomposition into words. Pure,
 * deterministic, and never throws (an error inside gives `blank`).
 */
export function namingFor(
  model: ReadonlyModel,
  of: { name: string; term?: string },
): Naming {
  try {
    const name = field(of, 'name');
    const term = field(of, 'term');
    if (typeof term !== 'string') {
      const normal = normalizeName(name);
      if (typeof normal === 'string') {
        return {
          status: normal,
          candidates: [],
          truncated: false,
          unmatched: [],
        };
      }
    }
    const basis = basisOf(indexOf(model), name, term);
    switch (basis.status) {
      case 'unknown-term':
        return {
          status: 'unknown-term',
          candidates: [],
          truncated: false,
          unmatched: [],
        };
      case 'term-name':
        return {
          status: 'term-name',
          candidates: [termCandidate(basis.term)],
          truncated: false,
          unmatched: [],
        };
      case 'term': {
        if ('term' in basis) {
          return {
            status: 'term',
            candidates: [termCandidate(basis.term)],
            truncated: false,
            unmatched: [],
          };
        }
        const candidates: NamingCandidate[] = [];
        for (const one of basis.group.terms) {
          if (candidates.length === TERM_LIMIT) break;
          candidates.push(termCandidate(one));
        }
        return {
          status: 'term',
          candidates,
          truncated: basis.group.terms.length > TERM_LIMIT,
          unmatched: [],
        };
      }
      case 'words':
      case 'unmatched': {
        const { candidates, truncated, unmatched } = basis.decomposition;
        return { status: basis.status, candidates, truncated, unmatched };
      }
      default:
        return {
          status: basis.status,
          candidates: [],
          truncated: false,
          unmatched: [],
        };
    }
  } catch {
    return blankNaming();
  }
}

/**
 * The type of an attribute for a DBMS (F05 FR-06): its own text for that
 * DBMS, else its domain's, else the logical type marked `logical` (F06
 * turns it into DBMS text). Pure, deterministic, and never throws (an
 * error inside gives `none`).
 */
export function resolveType(
  model: ReadonlyModel,
  attribute: {
    domain?: string;
    type?: DataType;
    physical?: { types?: PhysicalTypes };
  },
  dbms: string,
): ResolvedType {
  try {
    return resolveWith(indexOf(model), attribute, dbms);
  } catch {
    return { kind: 'none' };
  }
}

const emptyReport = (): NamingReport => ({
  checked: 0,
  compliant: 0,
  unassessable: 0,
  rate: null,
  violations: [],
});

/**
 * Whether the attributes of a model follow its dictionary (F05 FR-07):
 * each target attribute complies, violates or cannot be judged; the
 * compliance rate; the violations (all warnings), with lines and columns
 * when `positions` is given (as `validateModel`). Pure, deterministic, and
 * never throws (an error inside gives a report of nothing).
 */
export function checkNaming(
  model: ReadonlyModel,
  positions?: FilePositions,
): NamingReport {
  try {
    return checkWith(indexOf(model), model, positions);
  } catch {
    return emptyReport();
  }
}
