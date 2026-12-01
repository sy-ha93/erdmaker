import type { ReadonlyModel } from '@erdmaker/core';
import { compareCodeUnits } from './changeset/index.js';

/** One file a pending changeset would change (FR-05 `pending`). */
export interface PendingChange {
  change: 'added' | 'removed' | 'modified';
  kind:
    | 'entity'
    | 'relationship'
    | 'subtype'
    | 'subjectArea'
    | 'layout'
    | 'dictionary';
  /** The item's `id`; a layout's `subjectArea`; none for a dictionary file. */
  id?: string;
  file: string;
}

type Kind = PendingChange['kind'];
type Item = { readonly file: string; readonly data: object };

/** The six lists of a model and the kind of their items. */
const LISTS = [
  ['entities', 'entity'],
  ['relationships', 'relationship'],
  ['subtypes', 'subtype'],
  ['subjectAreas', 'subjectArea'],
  ['layouts', 'layout'],
  ['dictionaries', 'dictionary'],
] as const;

/** The id `pending` gives an item (plan 2.17). */
function idOf(kind: Kind, data: object): string | undefined {
  if (kind === 'dictionary') return undefined;
  const value = (data as { id?: unknown; subjectArea?: unknown })[
    kind === 'layout' ? 'subjectArea' : 'id'
  ];
  return typeof value === 'string' ? value : undefined;
}

function entry(
  change: PendingChange['change'],
  kind: Kind,
  item: Item,
): PendingChange {
  const id = idOf(kind, item.data);
  return id === undefined
    ? { change, kind, file: item.file }
    : { change, kind, id, file: item.file };
}

/**
 * What `after` changes in the files of `before` (FR-05): the items of the
 * six lists paired by `file`, an item object that is not the same object
 * being `modified` (the rule `writeChanges` chooses files by), in code unit
 * order of `file`.
 */
export function pendingChanges(
  before: ReadonlyModel,
  after: ReadonlyModel,
): PendingChange[] {
  const changes: PendingChange[] = [];
  for (const [list, kind] of LISTS) {
    const was = new Map<string, Item>(
      before[list].map((item) => [item.file, item]),
    );
    const now = new Map<string, Item>(
      after[list].map((item) => [item.file, item]),
    );
    for (const [file, item] of now) {
      const old = was.get(file);
      if (old === undefined) changes.push(entry('added', kind, item));
      else if (old !== item) changes.push(entry('modified', kind, item));
    }
    for (const [file, item] of was) {
      if (!now.has(file)) changes.push(entry('removed', kind, item));
    }
  }
  return changes.sort((a, b) => compareCodeUnits(a.file, b.file));
}
