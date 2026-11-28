import type { ReadonlyModel } from '../../model/types.js';
import { field } from '../../validate/plain.js';
import { relationshipId } from '../ids.js';
import { readModelShape } from '../model-shape.js';
import {
  dictionaryFolders,
  fileSpace,
  InitialPaths,
  newItemFile,
  pathKey,
} from '../paths.js';
import type {
  RolenameNeed,
  RolenameQuery,
  RolenameSuggestion,
} from '../types.js';
import type { Item } from '../working.js';
import { Working } from '../working.js';
import { linkSync } from './links.js';
import { reconcile, type ReconcileStart, type Unmade } from './reconcile.js';
import { Roots } from './roots.js';

/**
 * The names suggested for the pairs that need a rolename for a name clash
 * (F04 FR-05 "제안 이름"), in pair order. `taken` holds the names the child
 * will have (what stays, and what migrates without a rolename) and gets
 * each suggestion as it is given, so two suggestions never meet. Logical:
 * `<parent name> <source name>`, then ` 2`, ` 3`, … while taken. Physical,
 * only when the source has one: `<parent physical name, else its id in
 * capitals>_<source physical name>`, not checked against others (F06).
 * Pure and deterministic; the editor's rolename message uses it too.
 */
export function suggestions(
  pairs: readonly { parent: unknown; source: unknown }[],
  taken: Set<unknown>,
): (RolenameSuggestion | undefined)[] {
  const out: (RolenameSuggestion | undefined)[] = [];
  for (const { parent, source } of pairs) {
    const sourceName = field(source, 'name');
    const parentName = field(parent, 'name');
    const parentId = field(parent, 'id');
    const prefix = typeof parentName === 'string' ? parentName : parentId;
    if (typeof sourceName !== 'string' || typeof prefix !== 'string') {
      out.push(undefined);
      continue;
    }
    const base = `${prefix} ${sourceName}`;
    let name = base;
    for (let n = 2; taken.has(name); n += 1) name = `${base} ${n}`;
    taken.add(name);
    const sourcePhysical = field(field(source, 'physical'), 'name');
    if (typeof sourcePhysical !== 'string') {
      out.push({ name });
      continue;
    }
    const parentPhysical = field(field(parent, 'physical'), 'name');
    const table =
      typeof parentPhysical === 'string'
        ? parentPhysical
        : typeof parentId === 'string'
          ? parentId.toUpperCase()
          : '';
    out.push({ name, physical: { name: `${table}_${sourcePhysical}` } });
  }
  return out;
}

/**
 * Whether `relationship.create` of this relationship, without rolenames,
 * would leave pairs of its own without a target (F04 FR-05): per attribute
 * of the key it would select, in that key's order. It adds the one link to
 * a working state of `model` and runs the same `reconcile` on the child,
 * the link's id being `query.id` or the one `relationshipId` makes from the
 * model (an editor's reserved paths and initial paths are not known here;
 * a caller with those passes the id). Only the link's own pairs are
 * answered. `[]` for many-to-many, a link that cannot be synced, or any
 * input it cannot read; never throws.
 */
export function rolenameNeeds(
  model: ReadonlyModel,
  query: RolenameQuery,
): RolenameNeed[] {
  try {
    return needs(model, query);
  } catch {
    return [];
  }
}

function needs(model: unknown, query: unknown): RolenameNeed[] {
  const read = readModelShape(model);
  if ('reason' in read) return [];
  const parent = field(query, 'parent');
  const child = field(query, 'child');
  const kind = field(query, 'kind');
  const parentKey = field(query, 'parentKey');
  const given = field(query, 'id');
  if (typeof parent !== 'string' || typeof child !== 'string') return [];
  if (kind !== 'identifying' && kind !== 'non-identifying') return [];
  if (parentKey !== undefined && typeof parentKey !== 'string') return [];
  if (given !== undefined && typeof given !== 'string') return [];
  const { shape } = read;
  const files: string[] = [];
  if (shape.manifest) files.push(shape.manifest.file);
  for (const item of shape.items) files.push(item.file);
  for (const item of shape.dictionaries) files.push(item.file);
  const initial = new InitialPaths(files);
  const folders = dictionaryFolders(shape.dir, shape.manifest?.item);
  const working = new Working(model as never, {
    initial,
    reservedKeys: new Set(),
    dictionaryFolders: folders,
  });
  let id = given;
  if (id === undefined) {
    const used = new Set<string>();
    for (const file of files) used.add(pathKey(file));
    const chosen = relationshipId(
      {
        kind: 'relationship',
        hasId: (one) => working.linksWithId(one).length > 0,
        files: fileSpace({
          dir: shape.dir,
          folder: 'relationships',
          used,
          initial,
          dictionaryFolders: folders,
        }),
      },
      { kind: 'relationship', parent, child },
    );
    if (!chosen.ok) return [];
    id = chosen.id;
  }
  const data: Record<string, unknown> = { id, kind, parent, child };
  if (parentKey !== undefined) data.parentKey = parentKey;
  const item: Item = {
    file: newItemFile(shape.dir, 'relationships', id),
    data,
  };
  working.append('relationships', item);
  const links = working.linksWithId(id);
  if (links.length !== 1) return [];
  const sync = linkSync(working, links[0]!);
  if (!sync.syncable) return [];
  const made = id;
  const start: ReconcileStart = {
    originsAtStart: (entity, attribute) =>
      field(working.onlyAttribute(entity, attribute), 'migratedFrom'),
    identifyingAtStart: (link) => {
      if (link === made) return false;
      const found = working.linksWithId(link);
      return found.length === 1 && found[0]!.identifying;
    },
  };
  const result = reconcile({
    world: working,
    start,
    roots: new Roots(working),
    entity: sync.child,
  });
  if (!result.ok) return [];
  const unmade = new Map<string, Unmade>();
  for (const one of result.unmade) {
    if (one.link === made) unmade.set(one.attribute, one);
  }
  const taken = new Set<unknown>();
  const attributes =
    result.change?.attributes ??
    field(working.item('entities', sync.child).data, 'attributes');
  if (Array.isArray(attributes)) {
    for (const attribute of attributes) taken.add(field(attribute, 'name'));
  }
  const clashing: { parent: unknown; source: unknown }[] = [];
  const parentData = working.item('entities', sync.parent).data;
  for (const attribute of sync.key.attributes) {
    if (unmade.get(attribute)?.reason !== 'name-clash') continue;
    clashing.push({
      parent: parentData,
      source: working.onlyAttribute(sync.parent, attribute),
    });
  }
  const suggested = suggestions(clashing, taken);
  const out: RolenameNeed[] = [];
  let next = 0;
  for (const attribute of sync.key.attributes) {
    const one = unmade.get(attribute);
    if (!one) {
      out.push({ attribute, needed: false });
      continue;
    }
    if (one.reason === 'self-reference') {
      out.push({ attribute, needed: true, reason: 'self-reference' });
      continue;
    }
    const suggestion = suggested[next++];
    out.push(
      suggestion
        ? { attribute, needed: true, reason: 'name-clash', suggestion }
        : { attribute, needed: true, reason: 'name-clash' },
    );
  }
  return out;
}
