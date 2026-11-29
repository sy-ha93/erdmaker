import type { DictionaryWorkKind } from '../command/work.js';

const KINDS = {
  'dictionary-target': true,
  'dictionary-index': true,
  'dictionary-lookup': true,
  'dictionary-walk': true,
  'dictionary-follow': true,
} as const satisfies Record<DictionaryWorkKind, true>;

/** The five work kinds of F05 (plan decision 6). */
export const DICTIONARY_WORK_KINDS: ReadonlySet<string> = new Set(
  Object.keys(KINDS),
);

/**
 * A `noteWork` stand-in that remembers each dictionary work kind reported
 * with no cell (plan decision 6: a count of zero is never reported), as
 * `zeroLinkWork` does for the link kinds: the F03 and F04 work-count tests
 * sum the calls of every kind they get.
 */
export function zeroDictionaryWork(): {
  note: (kind: string, entries: number) => void;
  seen: string[];
} {
  const seen: string[] = [];
  return {
    note: (kind, entries) => {
      if (DICTIONARY_WORK_KINDS.has(kind) && !(entries > 0)) {
        seen.push(`${kind} ${entries}`);
      }
    },
    seen,
  };
}

/** The cells of each kind in `calls` (`vi.mocked(noteWork).mock.calls`). */
export function workByKind(
  calls: readonly (readonly [string, number])[],
): Map<string, number> {
  const out = new Map<string, number>();
  for (const [kind, entries] of calls) {
    out.set(kind, (out.get(kind) ?? 0) + entries);
  }
  return out;
}
