import { compareCodeUnits } from '../../compare.js';
import type { Issue, ReadonlyModel } from '../../model/types.js';
import { field } from '../../validate/plain.js';
import { relationshipId } from '../ids.js';
import { readModelShape } from '../model-shape.js';
import { dictionaryFolders, InitialPaths, newItemFile } from '../paths.js';
import type {
  RolenameNeed,
  RolenameQuery,
  RolenameSuggestion,
} from '../types.js';
import { noteWork } from '../work.js';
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
    // The namespace and files the handler asks about too (plan decision 7).
    const chosen = relationshipId(working.relationshipSpace(), {
      kind: 'relationship',
      parent,
      child,
    });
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
  const result = reconcile({
    world: working,
    start: startNow(working, made),
    roots: new Roots(working),
    entity: sync.child,
  });
  if (!result.ok) return [];
  const taken = new Set<unknown>();
  const attributes =
    result.change?.attributes ??
    field(working.item('entities', sync.child).data, 'attributes');
  if (Array.isArray(attributes)) {
    for (const attribute of attributes) taken.add(field(attribute, 'name'));
  }
  // Every unmade name-clash pair of a relationship into the child gets a
  // suggestion in pair order, as the refusal's message gives them, so the
  // names held by pairs of other links before this one are skipped too.
  const unmade = new Map<string, Unmade>();
  const clashing: { parent: unknown; source: unknown }[] = [];
  const own: number[] = [];
  for (const one of result.unmade) {
    if (one.link === made) unmade.set(one.attribute, one);
    if (one.reason !== 'name-clash' || isMember(working, one.link)) continue;
    if (one.link === made) own.push(clashing.length);
    clashing.push({
      parent: working.item('entities', one.parent).data,
      source: working.onlyAttribute(one.parent, one.attribute),
    });
  }
  const all = suggestions(clashing, taken);
  const suggested: (RolenameSuggestion | undefined)[] = [];
  for (const at of own) suggested.push(all[at]);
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

/** The start facts of a reconcile of the model as it is now: nothing recorded. */
function startNow(working: Working, without?: string): ReconcileStart {
  return {
    originsAtStart: (entity, attribute) =>
      field(working.onlyAttribute(entity, attribute), 'migratedFrom'),
    identifyingAtStart: (link) => {
      if (link === without) return false;
      const found = working.linksWithId(link);
      return found.length === 1 && found[0]!.identifying;
    },
  };
}

/** One pair the rolename message may name: its child, its place, and why it was not made. */
interface Needed {
  readonly child: string;
  readonly index: number;
  readonly unmade: Unmade;
  readonly parent: string;
  readonly suggestion: RolenameSuggestion | undefined;
  readonly source: unknown;
  /** A subtype member's pair: it takes no rolename, so its message says to rename. */
  readonly member: boolean;
}

/** A link a refusal's R04 may be of: its item's file, and whether it is a member. */
interface Candidate {
  readonly file: string;
  readonly member: boolean;
}

const R04_TAIL = ' (found 0)';

/**
 * The message of a refusal of the end check (F03 FR-04 (b)) when its
 * issues hold the R04 `found 0` of a live pair the reconcile still does not
 * make for want of a rolename (F04 FR-05 "거부의 문구", plan decision 8):
 * found from the end state alone, each child reconciled once as it is now.
 * Of several such pairs, the first by child id, then pair order; the others
 * are only counted. A subtype member's pair has the member row, and only
 * for a name clash: a member into its own supertype has no row of appendix
 * B, and no rename makes it, so it is neither named nor counted; nor is a
 * member's pair given a suggestion or held among the suggested names.
 * `undefined` when there is none: the F03 message stays.
 */
export function rolenameMessage(
  working: Working,
  issues: readonly Readonly<Issue>[],
  broken: string,
): string | undefined {
  /** The R04 `found 0` errors, by file and message. */
  const wanted = new Set<string>();
  /** The links they may be of: the id the validator writes first. */
  const candidates = new Map<string, string>();
  for (const issue of issues) {
    if (issue.rule !== 'R04' || !issue.message.endsWith(R04_TAIL)) continue;
    wanted.add(`${issue.file}\u0000${issue.message}`);
    const quoted = /^"([^"]*)": /u.exec(issue.message);
    if (quoted) candidates.set(quoted[1]!, issue.file);
  }
  if (candidates.size === 0) return undefined;
  /** By child position: the candidate links into it. */
  const children = new Map<number, Map<string, Candidate>>();
  for (const [id, file] of candidates) {
    noteWork('reconcile', 1);
    const links = working.linksWithId(id);
    if (links.length !== 1) continue;
    const link = links[0]!;
    const list = link.from === 'member' ? 'subtypes' : 'relationships';
    const item = working.cells(list)[link.position];
    if (item?.file !== file) continue;
    const sync = linkSync(working, link);
    if (!sync.syncable) continue;
    let into = children.get(sync.child);
    if (!into) {
      into = new Map();
      children.set(sync.child, into);
    }
    into.set(id, { file, member: link.from === 'member' });
  }
  let first: Needed | undefined;
  let count = 0;
  for (const [child, into] of children) {
    const childId = String(field(working.item('entities', child).data, 'id'));
    const result = reconcile({
      world: working,
      start: startNow(working),
      roots: new Roots(working),
      entity: child,
    });
    if (!result.ok) continue;
    const taken = new Set<unknown>();
    const attributes =
      result.change?.attributes ??
      field(working.item('entities', child).data, 'attributes');
    if (Array.isArray(attributes)) {
      for (const attribute of attributes) {
        noteWork('reconcile', 1);
        taken.add(field(attribute, 'name'));
      }
    }
    /** Whether a pair is a relationship's that a rolename would make. */
    const suggested = (one: Unmade): boolean =>
      one.reason === 'name-clash' && !isMember(working, one.link);
    const clashing: { parent: unknown; source: unknown }[] = [];
    for (const one of result.unmade) {
      noteWork('reconcile', 1);
      if (!suggested(one)) continue;
      const parent = working.item('entities', one.parent).data;
      clashing.push({
        parent,
        source: working.onlyAttribute(one.parent, one.attribute),
      });
    }
    const names = suggestions(clashing, taken);
    let next = 0;
    for (let index = 0; index < result.unmade.length; index += 1) {
      const one = result.unmade[index]!;
      const suggestion = suggested(one) ? names[next++] : undefined;
      const candidate = into.get(one.link);
      if (candidate === undefined) continue;
      if (candidate.member && one.reason !== 'name-clash') continue;
      const parent = String(
        field(working.item('entities', one.parent).data, 'id'),
      );
      const message = `"${one.link}": ${parent}.${one.attribute} must migrate to exactly one attribute of "${childId}"${R04_TAIL}`;
      if (!wanted.has(`${candidate.file}\u0000${message}`)) continue;
      count += 1;
      if (
        first &&
        (compareCodeUnits(childId, first.child) > 0 ||
          (childId === first.child && index > first.index))
      ) {
        continue;
      }
      first = {
        child: childId,
        index,
        unmade: one,
        parent,
        suggestion,
        source: working.onlyAttribute(one.parent, one.attribute),
        member: candidate.member,
      };
    }
  }
  if (!first) return undefined;
  const more = count > 1 ? ` (and ${count - 1} more)` : '';
  const { unmade, parent, child, suggestion } = first;
  const name = String(field(first.source, 'name'));
  const clash = `attribute "${String(unmade.clash)}" is already named "${name}"`;
  if (first.member) {
    return `${broken}subtype member "${unmade.link}" cannot migrate "${parent}.${unmade.attribute}" into entity "${child}": ${clash}; rename one of them${more}`;
  }
  const head = `${broken}relationship "${unmade.link}" needs a rolename for "${parent}.${unmade.attribute}"`;
  if (unmade.reason === 'self-reference') {
    return `${head}: a self-reference needs one${more}`;
  }
  let example = '';
  if (suggestion) {
    example = `; for example name "${suggestion.name}"`;
    if (suggestion.physical) {
      example += `, physical name "${suggestion.physical.name}"`;
    }
  }
  return `${head} in entity "${child}": ${clash}${example}${more}`;
}

/** Whether `link` is the id of a subtype member: a link of one id, a member. */
function isMember(working: Working, link: string): boolean {
  const links = working.linksWithId(link);
  return links.length === 1 && links[0]!.from === 'member';
}
