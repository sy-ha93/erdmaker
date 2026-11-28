import type { LinkWorkKind } from '../command/work.js';

const KINDS = {
  'link-index': true,
  'link-update': true,
  reconcile: true,
  queue: true,
  root: true,
  'guard-count': true,
} as const satisfies Record<LinkWorkKind, true>;

/** The six work kinds of F04 (plan decision 3). */
export const LINK_WORK_KINDS: ReadonlySet<string> = new Set(Object.keys(KINDS));

/**
 * A `noteWork` stand-in that remembers each link work kind reported with no
 * cell (plan decision 3: a count of zero is never reported). The F03
 * work-count tests sum the calls of every kind they get, so a link kind
 * reported with zero cells on a model with no links would change their
 * call counts.
 */
export function zeroLinkWork(): {
  note: (kind: string, entries: number) => void;
  seen: string[];
} {
  const seen: string[] = [];
  return {
    note: (kind, entries) => {
      if (LINK_WORK_KINDS.has(kind) && !(entries > 0)) {
        seen.push(`${kind} ${entries}`);
      }
    },
    seen,
  };
}
