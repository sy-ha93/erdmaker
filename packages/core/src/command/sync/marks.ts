import { field } from '../../validate/plain.js';
import { noteWork } from '../work.js';
import type { Working } from '../working.js';
import type { LinkView } from './links.js';
import { sameValue, VALUE_FIELDS, valueOf } from './values.js';

/**
 * The marks a handler raises (F04 FR-04 "표시"): the entities the phase of
 * its sub-command reconciles. A handler does its own work and says, through
 * these, whose migrations may have to follow.
 */

/** Marks the entity `entity` (its id) itself. */
export function markEntity(working: Working, entity: string): void {
  working.mark(entity);
}

/** Marks the child of `link`. */
export function markChild(working: Working, link: LinkView): void {
  if (link.child !== undefined) working.mark(link.child);
}

/** Marks the child of every link out of the entity `entity` (its id). */
export function markChildren(working: Working, entity: string): void {
  for (const link of working.linksFrom(entity)) {
    noteWork('reconcile', 1);
    markChild(working, link);
  }
}

function primaryCount(keys: readonly unknown[]): number {
  let count = 0;
  for (const key of keys) if (field(key, 'kind') === 'primary') count += 1;
  return count;
}

const listOf = (keys: unknown): readonly unknown[] =>
  Array.isArray(keys) ? keys : [];

/** Whether two key lists hold the same keys: by id, the same kind and attributes; their order aside. */
function sameKeys(
  before: readonly unknown[],
  after: readonly unknown[],
): boolean {
  if (before.length !== after.length) return false;
  const byId = new Map<unknown, unknown>();
  for (const key of before) {
    const id = field(key, 'id');
    // Keys that share an id cannot be told apart: only the same list is the same.
    if (byId.has(id)) return before === after;
    byId.set(id, key);
  }
  for (const key of after) {
    const id = field(key, 'id');
    if (!byId.has(id)) return false;
    const other = byId.get(id);
    byId.delete(id);
    if (field(key, 'kind') !== field(other, 'kind')) return false;
    const a = field(key, 'attributes');
    const b = field(other, 'attributes');
    if (!Array.isArray(a) || !Array.isArray(b)) {
      if (a !== b) return false;
      continue;
    }
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * The keys of the entity `entity` went from `before` to `after` (lists, or
 * none): when a key came or went, or its kind or attributes changed, the
 * children of its outgoing links; when two primary keys or more became one
 * or none, the entity too (FR-04). A move of keys alone marks nothing.
 */
export function markKeys(
  working: Working,
  entity: string,
  before: unknown,
  after: unknown,
): void {
  const from = listOf(before);
  const to = listOf(after);
  if (sameKeys(from, to)) return;
  markChildren(working, entity);
  if (primaryCount(from) >= 2 && primaryCount(to) <= 1) {
    markEntity(working, entity);
  }
}

/** Whether one of the key lists of `keys` names the attribute `id`. */
function named(keys: readonly unknown[], id: unknown): boolean {
  for (const list of keys) {
    for (const key of listOf(list)) {
      const held = field(key, 'attributes');
      if (!Array.isArray(held)) continue;
      for (const one of held) if (one === id) return true;
    }
  }
  return false;
}

/**
 * An attribute of the entity `entity` went from `before` to `after` (none
 * when made or removed). When a key of `keys` (the entity's key lists, as
 * before and after) names it, and it came or went or a name field or type
 * field changed, rolenamed or not: the children of the outgoing links
 * (FR-04). Its `nullable`, `scope`, `definition`, `note` or `ext` alone
 * marks nothing.
 */
export function markKeyAttribute(
  working: Working,
  entity: string,
  keys: readonly unknown[],
  before: unknown,
  after: unknown,
): void {
  const id = field(before ?? after, 'id');
  if (!named(keys, id)) return;
  let changed = before === undefined || after === undefined;
  for (const name of VALUE_FIELDS) {
    if (changed) break;
    if (!sameValue(name, valueOf(before, name), valueOf(after, name))) {
      changed = true;
    }
  }
  if (changed) markChildren(working, entity);
}
