import { compareCodeUnits } from '../../compare.js';
import { field } from '../../validate/plain.js';
import { noteWork } from '../work.js';
import type { AttributeFields, Working } from '../working.js';
import { linkSync, type Origin, type Sync } from './links.js';
import {
  type Diverged,
  reconcile,
  type ReconcileInput,
  type ReconcileResult,
} from './reconcile.js';
import { Roots } from './roots.js';
import { phaseStart } from './start.js';
import {
  sameValue,
  TYPE_FIELDS,
  VALUE_FIELDS,
  type ValueField,
  valueOf,
} from './values.js';

/**
 * The reconcile phase of one sub-command (F04 FR-04): the fixpoint over the
 * entities its handler marked. The queue always gives the entity of the
 * first id in code unit order (a binary heap: log of its size per take). An
 * entity whose reconcile changed anything goes back in; one whose keys or
 * key attributes changed brings the children of its outgoing links in. Every
 * reconcile of the phase uses the sub-command's start facts, its rolenames
 * and the `execute`'s suffix memory. When the queue is empty: a diverged
 * bundle, then a frozen attribute that no longer follows, refuse it.
 */

const BROKEN = 'The command would break the model: ';

export interface PhaseOptions {
  /** The reconcile to run; a test may give another. */
  readonly reconcile?: (input: ReconcileInput) => ReconcileResult;
}

export type PhaseResult =
  | {
      readonly ok: true;
      /** The ids of the entities the phase reconciled, in the order first reconciled. */
      readonly reached: readonly string[];
    }
  | {
      readonly ok: false;
      readonly code: 'validation' | 'id-taken';
      readonly message: string;
    };

const NOTHING: PhaseResult = { ok: true, reached: [] };

/** A binary heap of entity ids, each in it once; every cell it looks at is `queue` work. */
class IdQueue {
  private readonly heap: string[] = [];
  private readonly queued = new Set<string>();

  push(id: string): void {
    let cells = 1;
    if (!this.queued.has(id)) {
      this.queued.add(id);
      const heap = this.heap;
      let at = heap.length;
      heap.push(id);
      while (at > 0) {
        const up = (at - 1) >> 1;
        cells += 1;
        if (compareCodeUnits(heap[up]!, id) <= 0) break;
        heap[at] = heap[up]!;
        at = up;
      }
      heap[at] = id;
    }
    noteWork('queue', cells);
  }

  pop(): string | undefined {
    const heap = this.heap;
    if (heap.length === 0) return undefined;
    let cells = 1;
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length > 0) {
      let at = 0;
      for (;;) {
        const left = 2 * at + 1;
        if (left >= heap.length) break;
        const right = left + 1;
        let child = left;
        cells += 1;
        if (right < heap.length) {
          cells += 1;
          if (compareCodeUnits(heap[right]!, heap[left]!) < 0) child = right;
        }
        if (compareCodeUnits(last, heap[child]!) <= 0) break;
        heap[at] = heap[child]!;
        at = child;
      }
      heap[at] = last;
    }
    this.queued.delete(top);
    noteWork('queue', cells);
    return top;
  }
}

/** A name field or type field as `AttributeFields` holds it. */
const START_FIELD: Readonly<Record<ValueField, keyof AttributeFields>> = {
  name: 'name',
  term: 'term',
  'physical.name': 'physicalName',
  domain: 'domain',
  type: 'type',
  'physical.types': 'physicalTypes',
};

/** The phase of the sub-command `working` is in. Nothing marked: nothing done, no work. */
export function runPhase(
  working: Working,
  options: PhaseOptions = {},
): PhaseResult {
  const marks = working.marks();
  if (marks.length === 0) return NOTHING;
  const reconcileOne = options.reconcile ?? reconcile;
  const start = phaseStart(working);
  const roots = new Roots(working);
  const rolenames = working.rolenames();
  const queue = new IdQueue();
  for (const id of marks) queue.push(id);
  /** The allowance of the guard: A + L + 1 as last counted; 1 before any count. */
  let allowance = 1;
  const counts = new Map<number, number>();
  const reached: { id: string; entity: number }[] = [];
  const diverged = new Map<number, readonly Diverged[]>();
  const frozen = new Map<number, readonly string[]>();
  /** The source lists changed so far, and the count when each entity was last reconciled (닫기). */
  let sourceChanges = 0;
  const reconciledAt = new Map<number, number>();
  for (;;) {
    const id = queue.pop();
    if (id === undefined) {
      // A root may read the sources of an attribute no key names: an entity
      // reconciled before the last change of any source list goes again.
      let again = false;
      if (reached.length > 0) noteWork('queue', reached.length);
      for (const one of reached) {
        if ((reconciledAt.get(one.entity) ?? -1) < sourceChanges) {
          queue.push(one.id);
          again = true;
        }
      }
      if (!again) break;
      continue;
    }
    const at = working.positions('entities', id);
    // A mark of an id no entity or several have is passed over (R01).
    if (at.length !== 1) continue;
    const entity = at[0]!;
    const count = (counts.get(entity) ?? 0) + 1;
    if (count > allowance) {
      allowance = guardAllowance(working, reached);
      if (count > allowance) {
        return {
          ok: false,
          code: 'validation',
          message: `${BROKEN}the key of entity "${id}" would migrate into itself`,
        };
      }
    }
    counts.set(entity, count);
    if (count === 1) reached.push({ id, entity });
    const result = reconcileOne({
      world: working,
      start,
      roots,
      entity,
      rolenames,
      suffixes: working.attributeSuffixes(entity),
    });
    if (!result.ok) return result;
    diverged.set(entity, result.diverged);
    frozen.set(entity, result.frozen);
    const change = result.change;
    if (!change) {
      reconciledAt.set(entity, sourceChanges);
      continue;
    }
    working.putReconciled(
      entity,
      change.attributes,
      change.keys,
      change.originsChanged,
    );
    if (change.originsChanged) sourceChanges += 1;
    reconciledAt.set(entity, sourceChanges);
    queue.push(id);
    if (change.keysChanged || change.keyAttributesChanged) {
      for (const link of working.linksFrom(id)) {
        noteWork('reconcile', 1);
        if (link.child !== undefined) queue.push(link.child);
      }
    }
  }
  return endChecks(working, reached, diverged, frozen);
}

/**
 * The guard's A + L + 1 (FR-04 끝남): A the attributes the reached entities
 * had at the start of the sub-command, L the links that start or end at one
 * of them, as they are now. Linear in the reached part, not the model.
 */
function guardAllowance(
  working: Working,
  reached: readonly { id: string; entity: number }[],
): number {
  let attributes = 0;
  const links = new Set<string>();
  let cells = 0;
  for (const one of reached) {
    cells += 1;
    attributes += working.attributesAtStartOf(one.entity);
    for (const side of [working.linksFrom(one.id), working.linksInto(one.id)]) {
      for (const link of side) {
        cells += 1;
        links.add(`${link.from} ${link.position} ${link.member ?? ''}`);
      }
    }
  }
  if (cells > 0) noteWork('guard-count', cells);
  return attributes + links.size + 1;
}

/** The first of the entities that has one, by id in code unit order. */
function first<T>(
  reached: readonly { id: string; entity: number }[],
  find: (entity: number, id: string) => T | undefined,
): T | undefined {
  let best: { id: string; found: T } | undefined;
  for (const one of reached) {
    noteWork('reconcile', 1);
    if (best && compareCodeUnits(one.id, best.id) > 0) continue;
    const found = find(one.entity, one.id);
    if (found !== undefined) best = { id: one.id, found };
  }
  return best?.found;
}

/** The parent entity's id of the one link `link`, as the messages write it. */
function parentOf(working: Working, link: string): string {
  const links = working.linksWithId(link);
  return links.length === 1 ? String(links[0]!.parent) : '';
}

function endChecks(
  working: Working,
  reached: readonly { id: string; entity: number }[],
  diverged: ReadonlyMap<number, readonly Diverged[]>,
  frozen: ReadonlyMap<number, readonly string[]>,
): PhaseResult {
  const split = first(reached, (entity, id) => {
    const one = diverged.get(entity)?.[0];
    if (!one) return undefined;
    const { first: a, other: b } = one;
    return `${BROKEN}attribute "${one.attribute}" of entity "${id}" would get different values from "${a.relationship}" (${parentOf(working, a.relationship)}.${a.attribute}) and "${b.relationship}" (${parentOf(working, b.relationship)}.${b.attribute}): give one of them a rolename`;
  });
  if (split !== undefined) {
    return { ok: false, code: 'validation', message: split };
  }
  const stuck = first(reached, (entity, id) =>
    unfollowed(working, entity, id, frozen.get(entity) ?? []),
  );
  if (stuck !== undefined) {
    return { ok: false, code: 'validation', message: stuck };
  }
  const ids: string[] = [];
  for (const one of reached) ids.push(one.id);
  return { ok: true, reached: ids };
}

/**
 * The first frozen attribute of the entity at `entity`, in attribute order,
 * with an origin of a link that can be synced, in origin order, whose
 * source it agreed with at the start and does not now (FR-04 "언 속성의
 * 확인"), as the refusal's message. The fields are those the attribute
 * takes: name and type fields, or the type fields of a rolenamed one.
 */
function unfollowed(
  working: Working,
  entity: number,
  id: string,
  frozenIds: readonly string[],
): string | undefined {
  if (frozenIds.length === 0) return undefined;
  const wanted = new Set(frozenIds);
  const list = field(working.item('entities', entity).data, 'attributes');
  if (!Array.isArray(list)) return undefined;
  // Each link synced once for this entity: n targets of one link of a key
  // of n attributes would otherwise walk that key n times (FR-10).
  const syncs = new Map<string, Sync>();
  for (const attribute of list) {
    noteWork('reconcile', 1);
    const own = field(attribute, 'id');
    if (typeof own !== 'string' || !wanted.has(own)) continue;
    const fields =
      field(attribute, 'rolenamed') === true ? TYPE_FIELDS : VALUE_FIELDS;
    const origins = field(attribute, 'migratedFrom');
    if (!Array.isArray(origins)) continue;
    for (const item of origins) {
      noteWork('reconcile', 1);
      const origin = originOf(item);
      if (!origin) continue;
      const links = working.linksWithId(origin.relationship);
      if (links.length !== 1) continue;
      let sync = syncs.get(origin.relationship);
      if (sync === undefined) {
        sync = linkSync(working, links[0]!);
        syncs.set(origin.relationship, sync);
      }
      if (!sync.syncable) continue;
      const source = working.onlyAttribute(sync.parent, origin.attribute);
      let now = source !== undefined;
      for (const name of fields) {
        if (!now) break;
        now = sameValue(name, valueOf(attribute, name), valueOf(source, name));
      }
      if (now) continue;
      const was = working.attributeFieldsAtStart(entity, own);
      const from = working.attributeFieldsAtStart(
        sync.parent,
        origin.attribute,
      );
      if (!was || !from) continue;
      let then = true;
      for (const name of fields) {
        if (!then) break;
        const key = START_FIELD[name];
        then = sameValue(name, was[key], from[key]);
      }
      if (!then) continue;
      return `${BROKEN}attribute "${own}" of entity "${id}" cannot follow "${origin.relationship}" (${String(links[0]!.parent)}.${origin.attribute}) because another relationship it comes from is broken: repair or remove that relationship first`;
    }
  }
  return undefined;
}

function originOf(item: unknown): Origin | undefined {
  const relationship = field(item, 'relationship');
  const attribute = field(item, 'attribute');
  return typeof relationship === 'string' && typeof attribute === 'string'
    ? { relationship, attribute }
    : undefined;
}
