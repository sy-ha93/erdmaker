import type { DataType } from '../../model/types.js';

/** The answer of `decomposeTerm` (F05 FR-04). */
export interface Decomposition {
  status: 'matched' | 'unmatched' | 'blank' | 'too-long';
  /** 1 to 50 when `matched`, `[]` otherwise. */
  candidates: { words: string[]; physicalName?: string }[];
  /** `true` only when `matched` and there are more than 50 decompositions. */
  truncated: boolean;
  /** One or more when `unmatched`, `[]` otherwise. */
  unmatched: string[];
}

/** A candidate of `namingFor`: a term, or a decomposition (no `term`, no `domain`). */
export interface NamingCandidate {
  term?: string;
  words: string[];
  physicalName?: string;
  domain?: string;
}

/** The answer of `namingFor` (F05 FR-05). */
export interface Naming {
  status:
    | 'term'
    | 'words'
    | 'unknown-term'
    | 'term-name'
    | 'unmatched'
    | 'blank'
    | 'too-long';
  candidates: NamingCandidate[];
  truncated: boolean;
  unmatched: string[];
}

/** The answer of `resolveType` (F05 FR-06). */
export type ResolvedType =
  /** Text that goes into DDL as it is. */
  | {
      kind: 'physical';
      from: 'attribute' | 'domain';
      text: string;
      domain?: string;
    }
  /** A logical type, not the text of a DBMS (F06 turns it into one). */
  | {
      kind: 'logical';
      from: 'attribute' | 'domain';
      type: DataType;
      domain?: string;
    }
  | { kind: 'none' };
