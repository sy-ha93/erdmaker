import type { DdlWorkKind } from '../command/work.js';

const KINDS = {
  'ddl-object': true,
  'ddl-name': true,
  'ddl-issue': true,
  'ddl-text': true,
} as const satisfies Record<DdlWorkKind, true>;

/** The four work kinds of F06 (plan decision 5). */
export const DDL_WORK_KINDS: ReadonlySet<string> = new Set(Object.keys(KINDS));

/**
 * A `noteWork` stand-in that remembers each DDL work kind reported with no
 * cell (plan decision 5: a count of zero is never reported), as
 * `zeroDictionaryWork` does for the dictionary kinds: the F03 to F05
 * work-count tests sum the calls of every kind they get.
 */
export function zeroDdlWork(): {
  note: (kind: string, entries: number) => void;
  seen: string[];
} {
  const seen: string[] = [];
  return {
    note: (kind, entries) => {
      if (DDL_WORK_KINDS.has(kind) && !(entries > 0)) {
        seen.push(`${kind} ${entries}`);
      }
    },
    seen,
  };
}
