import { compareCodeUnits } from '../compare.js';
import { fitId, MAX_ID_LENGTH, slugify } from '../command/slug.js';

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
  /**
   * Per tail space, the suffix to try next: every suffix below it is used or
   * reserved, and the used set only grows. A tail space is the stem a
   * suffix of so many digits goes after (`tailSpace`), so that bases cut to
   * the same stem share one cursor (FR-15: D-06, stage 7 review).
   */
  private readonly next = new Map<string, number>();
  /**
   * Per set of blocked ids, per tail space, the suffix a call with that set
   * tries next: every suffix below it is used or in the set (FR-15: D-06,
   * stage 5 review).
   */
  private readonly blockedNext = new WeakMap<
    ReadonlySet<string>,
    Map<string, number>
  >();
  private tried = 0;

  constructor(readonly files: boolean) {}

  has(id: string): boolean {
    return this.used.has(id);
  }

  /** Marks `id` as given without asking (the first group of FR-07). */
  take(id: string): void {
    this.used.add(id);
  }

  /**
   * The first usable of `base`, `base_2`, `base_3`, … (FR-04), now given.
   * `blocked` ids are not usable for this call only (FR-07's second group).
   */
  give(base: string, blocked?: ReadonlySet<string>): string {
    if (this.usable(base, blocked)) return this.add(base);
    let cursors: Map<string, number> | undefined;
    if (blocked !== undefined && blocked.size > 0) {
      cursors = this.blockedNext.get(blocked);
      if (!cursors) {
        cursors = new Map();
        this.blockedNext.set(blocked, cursors);
      }
    }
    for (let digits = 1; ; digits += 1) {
      const space = tailSpace(base, digits);
      let n = Math.max(
        space.first,
        this.next.get(space.key) ?? 0,
        cursors?.get(space.key) ?? 0,
      );
      for (; n < space.end; n += 1) {
        const candidate = `${space.stem}_${n}`;
        if (this.usable(candidate, blocked)) {
          cursors?.set(space.key, n + 1);
          this.add(candidate);
          this.advance(space);
          return candidate;
        }
      }
      // Every suffix of these digits is used, reserved or blocked.
      if (cursors) cursors.set(space.key, space.end);
      else this.next.set(space.key, space.end);
    }
  }

  /** How many suffixed ids `give` looked at: about linear in the ids given (FR-15). */
  get candidatesTried(): number {
    return this.tried;
  }

  /** Moves the suffix to try next in `space` past the ones now used. */
  private advance(space: TailSpace): void {
    let n = Math.max(space.first, this.next.get(space.key) ?? 0);
    while (n < space.end && !this.usable(`${space.stem}_${n}`)) n += 1;
    this.next.set(space.key, n);
  }

  private usable(id: string, blocked?: ReadonlySet<string>): boolean {
    this.tried += 1;
    return (
      !this.used.has(id) &&
      !(this.files && WINDOWS_RESERVED.has(id)) &&
      !blocked?.has(id)
    );
  }

  private add(id: string): string {
    this.used.add(id);
    return id;
  }
}

/** The suffixes of so many digits after one stem, and its cursor key. */
interface TailSpace {
  stem: string;
  key: string;
  first: number;
  end: number;
}

/**
 * Where `<base>_<n>` goes for `n` of `digits` digits: the base, its end cut
 * (and its `_` dropped) to fit 63 characters with the suffix.
 */
function tailSpace(base: string, digits: number): TailSpace {
  const room = MAX_ID_LENGTH - 1 - digits;
  const stem = base.length <= room ? base : fitId(base.slice(0, room));
  return {
    stem,
    key: `${digits}:${stem}`,
    first: digits === 1 ? 2 : 10 ** (digits - 1),
    end: 10 ** digits,
  };
}

const ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,62}$/;

/** A key or a relationship to give an id (FR-07). */
export interface Named {
  /** The table name (of the child, for a relationship) as the model has it. */
  table: string;
  schema?: string;
  name?: string;
  /** The base when there is no name: `pk`, `ak`, `ie`, or `<parent>_<child>` cut to 63. */
  unnamed: string;
  /** The base when the slug of the name is empty: `key` or `relationship`. */
  empty: string;
  /** The place in the input as written: the third group's tie-break (D-06, stage 5 review). */
  order: number;
}

/** An id of FR-07 and the `physical.name` to write, if any. */
export interface NamedId {
  id: string;
  physicalName?: string;
}

/**
 * FR-07's three groups (decision 23), in `ids`. (1) A name `<table>_R`
 * whose rest `R` is an id (and, for files, not a Windows name) is a made
 * name. (2) The first group: a rest no other made name has is the id, with
 * no `physical.name`; a rest two have sends both to the third group, and
 * the second group cannot use it. (3) The second group: the unnamed, in the
 * order given. (4) The third group: the rest, by schema, table and name
 * (then the order written in the input), from the slug of the name, with
 * `physical.name`.
 */
export function giveNamedIds(
  items: readonly Named[],
  ids: IdNamespace,
): NamedId[] {
  const out: NamedId[] = new Array<NamedId>(items.length);
  const rests = new Map<string, number[]>();
  items.forEach((item, k) => {
    const prefix = `${item.table}_`;
    if (item.name === undefined || !item.name.startsWith(prefix)) return;
    const rest = item.name.slice(prefix.length);
    if (!ID_PATTERN.test(rest)) return;
    if (ids.files && WINDOWS_RESERVED.has(rest)) return;
    const list = rests.get(rest);
    if (list) list.push(k);
    else rests.set(rest, [k]);
  });
  const repeated = new Set<string>();
  for (const [rest, list] of rests) {
    if (list.length === 1) {
      ids.take(rest);
      out[list[0]!] = { id: rest };
    } else {
      repeated.add(rest);
    }
  }
  const third: number[] = [];
  items.forEach((item, k) => {
    if (out[k] !== undefined) return;
    if (item.name === undefined)
      out[k] = { id: ids.give(item.unnamed, repeated) };
    else third.push(k);
  });
  third.sort((a, b) => {
    const x = items[a]!;
    const y = items[b]!;
    return (
      Number(x.schema !== undefined) - Number(y.schema !== undefined) ||
      compareCodeUnits(x.schema ?? '', y.schema ?? '') ||
      compareCodeUnits(x.table, y.table) ||
      compareCodeUnits(x.name!, y.name!) ||
      x.order - y.order
    );
  });
  for (const k of third) {
    const name = items[k]!.name!;
    out[k] = {
      id: ids.give(slugify(name) || items[k]!.empty),
      physicalName: name,
    };
  }
  return out;
}
