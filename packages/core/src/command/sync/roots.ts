import { field } from '../../validate/plain.js';
import { noteWork } from '../work.js';
import type { LinkView, Origin } from './links.js';

/**
 * The root of an attribute (F04 FR-05): an attribute without `migratedFrom`
 * is its own; otherwise every origin's source has a root, and they are all
 * the same attribute. No root when a link or a source is not found as
 * exactly one, when the paths reach different roots, or when a walk comes
 * back to an attribute on the path it is walking (a cycle). Two paths to one
 * root are not a cycle: an attribute already walked gives what it found.
 *
 * The walk keeps its own stack (no recursion over user data), and each step
 * it newly takes is reported as `root` work. Answers are kept until
 * `newGeneration()`, which the caller makes whenever a sources list changes
 * (an answer is never older than the last change of one, FR-05).
 */

/** An attribute that is a root: the entity's position and the attribute's id. */
export interface Root {
  readonly entity: number;
  readonly attribute: string;
}

export const sameRoot = (a: Root, b: Root): boolean =>
  a.entity === b.entity && a.attribute === b.attribute;

/**
 * The sources of the entity being reconciled, as the reconcile has decided
 * them so far (FR-05): for an attribute it gives, the walk reads these
 * instead of the attribute's list; for one it does not (`undefined`), the
 * list as it is.
 */
export interface Bundles {
  readonly entity: number;
  origins(attribute: string): readonly Origin[] | undefined;
}

/** What the walk reads of a model: the working state answers it. */
export interface RootWorld {
  linksWithId(id: string): readonly LinkView[];
  positions(list: 'entities', id: string): readonly number[];
  /** A lookup it builds is reported as `kind`. */
  onlyAttribute(
    entity: number,
    id: string,
    kind?: 'reconcile' | 'root',
  ): unknown;
  /**
   * A number that moves whenever links, entities, attributes or sources
   * may have changed (Phase 2 review N2): the answers kept are dropped when
   * it has moved since they were found. A world without it never changes.
   */
  generation?(): number;
}

/** An answer kept: the root, or `null` for none. */
type Answer = Root | null;

/** An attribute on the walk's stack, with the origins it has left to read. */
interface Frame {
  /** The attribute's key; none for a list of origins asked on its own. */
  readonly key: string | undefined;
  readonly origins: unknown;
  readonly length: number;
  next: number;
  /** The root its origins agree on so far; `null` once they cannot. */
  root: Answer | undefined;
}

const keyOf = (entity: number, attribute: string) =>
  `${entity}\u0000${attribute}`;

/** The root of the origins of a frame, from what it found. */
const agree = (so: Answer | undefined, found: Answer): Answer =>
  found === null || so === null
    ? null
    : so === undefined || sameRoot(so, found)
      ? found
      : null;

export class Roots {
  private memo = new Map<string, Answer>();
  /** The world's generation the answers kept were found in. */
  private seen: number | undefined;
  /** Answers given with bundles, kept apart by the bundles they were given with. */
  private bundleMemo = new WeakMap<Bundles, Map<string, Answer>>();

  /**
   * How many times a walk has read an attribute of the entity of the bundles
   * it was given: an answer found since may hang on what that reconcile has
   * decided so far, which a caller that changes its bundles must not reuse.
   */
  throughBundles = 0;

  constructor(private readonly world: RootWorld) {}

  /** Forgets every answer kept, those given with bundles included: a sources list has changed. */
  newGeneration(): void {
    this.memo = new Map();
    this.bundleMemo = new WeakMap();
  }

  /** Forgets the answers kept when the world has changed since they were found. */
  private current(): void {
    const now = this.world.generation?.();
    if (now === this.seen) return;
    this.seen = now;
    this.newGeneration();
  }

  /** The root of the attribute `attribute` of the entity at `entity`; `undefined`, none. */
  of(entity: number, attribute: string, bundles?: Bundles): Root | undefined {
    this.current();
    const memo = this.memoOf(bundles);
    const key = keyOf(entity, attribute);
    const known = memo.get(key);
    if (known !== undefined) return known ?? undefined;
    const start = this.frameOf(entity, attribute, bundles);
    const found = isFrame(start) ? this.walk(start, memo, bundles) : start;
    memo.set(key, found);
    return found ?? undefined;
  }

  /**
   * The root `origins` agree on, as for an attribute that had them (a
   * target whose bundle the reconcile decided); `undefined`, none. No
   * origins, no root.
   */
  ofOrigins(origins: readonly Origin[], bundles?: Bundles): Root | undefined {
    if (origins.length === 0) return undefined;
    this.current();
    const frame: Frame = {
      key: undefined,
      origins,
      length: origins.length,
      next: 0,
      root: undefined,
    };
    return this.walk(frame, this.memoOf(bundles), bundles) ?? undefined;
  }

  private memoOf(bundles: Bundles | undefined): Map<string, Answer> {
    if (!bundles) return this.memo;
    let memo = this.bundleMemo.get(bundles);
    if (!memo) {
      memo = new Map();
      this.bundleMemo.set(bundles, memo);
    }
    return memo;
  }

  /**
   * The frame of an attribute newly walked, or its answer when it needs no
   * walk: its own root without origins, none when it is not found as exactly
   * one or its origins are not a list with entries.
   */
  private frameOf(
    entity: number,
    attribute: string,
    bundles: Bundles | undefined,
  ): Frame | Answer {
    noteWork('root', 1);
    let origins: unknown;
    if (bundles?.entity === entity) {
      this.throughBundles += 1;
      origins = bundles.origins(attribute);
    }
    if (origins === undefined) {
      const found = this.world.onlyAttribute(entity, attribute, 'root');
      if (found === undefined) return null;
      origins = field(found, 'migratedFrom');
      if (origins === undefined) return { entity, attribute };
    }
    if (!Array.isArray(origins) || origins.length === 0) return null;
    return {
      key: keyOf(entity, attribute),
      origins,
      length: origins.length,
      next: 0,
      root: undefined,
    };
  }

  /**
   * The source of one origin: the parent attribute it names, found as
   * exactly one. In the entity being reconciled, an attribute the reconcile
   * has decided is there, a target it makes included (FR-05).
   */
  private sourceOf(
    origin: unknown,
    bundles: Bundles | undefined,
  ): Root | undefined {
    const link = field(origin, 'relationship');
    const attribute = field(origin, 'attribute');
    if (typeof link !== 'string' || typeof attribute !== 'string') {
      return undefined;
    }
    const links = this.world.linksWithId(link);
    if (links.length !== 1) return undefined;
    const parent = links[0]!.parent;
    if (parent === undefined) return undefined;
    const entities = this.world.positions('entities', parent);
    if (entities.length !== 1) return undefined;
    const entity = entities[0]!;
    if (bundles?.entity === entity) {
      this.throughBundles += 1;
      if (bundles.origins(attribute) !== undefined)
        return { entity, attribute };
    }
    return this.world.onlyAttribute(entity, attribute, 'root') === undefined
      ? undefined
      : { entity, attribute };
  }

  /** Walks from `start` with an explicit stack; every attribute it finishes is kept in `memo`. */
  private walk(
    start: Frame,
    memo: Map<string, Answer>,
    bundles: Bundles | undefined,
  ): Answer {
    const frames: Frame[] = [start];
    // The attributes on the path from `start` to the top: only these make a cycle.
    const path = new Set<string>();
    if (start.key !== undefined) path.add(start.key);
    for (;;) {
      const top = frames[frames.length - 1]!;
      if (top.root !== null && top.next < top.length) {
        const origin = field(top.origins, String(top.next));
        top.next += 1;
        noteWork('root', 1);
        const source = this.sourceOf(origin, bundles);
        if (!source) {
          top.root = null;
          continue;
        }
        const key = keyOf(source.entity, source.attribute);
        const known = memo.get(key);
        if (known !== undefined) {
          top.root = agree(top.root, known);
          continue;
        }
        if (path.has(key)) {
          top.root = null;
          continue;
        }
        const next = this.frameOf(source.entity, source.attribute, bundles);
        if (isFrame(next)) {
          frames.push(next);
          path.add(key);
        } else {
          memo.set(key, next);
          top.root = agree(top.root, next);
        }
        continue;
      }
      // Finished: every origin read, or one that cannot agree.
      const found = top.root ?? null;
      frames.pop();
      if (top.key !== undefined) {
        path.delete(top.key);
        memo.set(top.key, found);
      }
      const below = frames[frames.length - 1];
      if (!below) return found;
      below.root = agree(below.root, found);
    }
  }
}

function isFrame(value: Frame | Answer): value is Frame {
  return value !== null && 'origins' in value;
}
