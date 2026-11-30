import { fitId, MAX_ID_LENGTH } from '../command/slug.js';

/**
 * The reserved file names on Windows (F03 FR-05). The same 24 names as
 * `command/ids.ts`; `ids.test.ts` checks that the two agree (plan decision 4).
 */
export const WINDOWS_RESERVED: ReadonlySet<string> = (() => {
  const names = new Set(['con', 'prn', 'aux', 'nul']);
  for (let n = 0; n <= 9; n += 1) names.add(`com${n}`).add(`lpt${n}`);
  return names;
})();

/**
 * One id namespace of FR-04 ("ID 주기"). `files`: the ids become file names
 * (entities, relationships, subject areas), so the Windows names cannot be
 * used. Bases are at most 63 characters.
 */
export class IdNamespace {
  private readonly used = new Set<string>();
  /** Per base, the suffix to try next: the used set only grows. */
  private readonly next = new Map<string, number>();

  constructor(private readonly files: boolean) {}

  has(id: string): boolean {
    return this.used.has(id);
  }

  /** Marks `id` as given without asking (the first group of FR-07). */
  take(id: string): void {
    this.used.add(id);
  }

  /** The first usable of `base`, `base_2`, `base_3`, … (FR-04), now given. */
  give(base: string): string {
    if (this.usable(base)) return this.add(base);
    for (let n = this.next.get(base) ?? 2; ; n += 1) {
      const candidate = suffixed(base, n);
      if (this.usable(candidate)) {
        this.next.set(base, n + 1);
        return this.add(candidate);
      }
    }
  }

  private usable(id: string): boolean {
    return !this.used.has(id) && !(this.files && WINDOWS_RESERVED.has(id));
  }

  private add(id: string): string {
    this.used.add(id);
    return id;
  }
}

/** `<base>_<n>`, the end of the base cut (and its `_` dropped) to fit 63 characters. */
function suffixed(base: string, n: number): string {
  const suffix = `_${n}`;
  const room = MAX_ID_LENGTH - suffix.length;
  return base.length <= room
    ? `${base}${suffix}`
    : `${fitId(base.slice(0, room))}${suffix}`;
}
