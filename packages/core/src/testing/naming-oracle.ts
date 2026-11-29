import type { ReadonlyModel } from '../model/types.js';

/**
 * A reference for `checkNaming` (F05 FR-03, FR-05, FR-07), written from the
 * spec's text alone before the product code (plan 4.1, decision 9). It
 * shares no code with the product, nor with `naive-decompose.ts`: it
 * imports types only, reads the model its own plain way, lists every
 * decomposition by recursion (no index, no following of the physical
 * name) and picks the basis straight from the table of FR-05. Meant for
 * small dictionaries and names.
 */

/** More decompositions of one name than this is `too-many`. */
export const ORACLE_LIMIT = 2000;

export type Outcome = 'compliant' | 'violation' | 'unassessable';

/** The judgment of one target attribute. */
export interface Judged {
  file: string;
  /** The attribute's index in its entity's `attributes`. */
  index: number;
  outcome: Outcome | 'too-many';
  /** The kinds of its violations in report order (`abbreviation` before `domain`). */
  kinds: string[];
}

interface Word {
  id: string;
  name?: string[];
  abbreviation?: string;
}

interface Term {
  id: string;
  name?: string;
  physical?: string;
  domain?: string;
}

const get = (value: unknown, key: string): unknown =>
  typeof value === 'object' &&
  value !== null &&
  Object.prototype.hasOwnProperty.call(value, key)
    ? (value as Record<string, unknown>)[key]
    : undefined;

const plainObject = (value: unknown): boolean =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const str = (value: unknown, key: string): string | undefined => {
  const found = get(value, key);
  return typeof found === 'string' ? found : undefined;
};

/** FR-03: raw over 400 code units is too long; NFC, white space out; 0 is blank, over 100 code points too long. */
function normal(name: unknown): string[] | undefined {
  if (typeof name !== 'string' || name.length > 400) return undefined;
  const out: string[] = [];
  for (const point of name.normalize('NFC')) {
    if (!/^\s$/u.test(point)) out.push(point);
  }
  return out.length === 0 || out.length > 100 ? undefined : out;
}

const same = (a: string[] | undefined, b: string[] | undefined): boolean =>
  a !== undefined && b !== undefined && a.join('') === b.join('');

/** The entries of each dictionary item's list `key`, in dictionary order. */
function entriesOf(model: unknown, key: string): unknown[] {
  const out: unknown[] = [];
  const items = get(model, 'dictionaries');
  if (!Array.isArray(items)) return out;
  for (const item of items) {
    const data = get(item, 'data');
    const list = get(data, key);
    if (!plainObject(data) || !Array.isArray(list)) continue;
    for (const entry of list) out.push(entry);
  }
  return out;
}

function readWords(model: unknown): Word[] {
  const out: Word[] = [];
  const seen = new Set<string>();
  for (const entry of entriesOf(model, 'words')) {
    if (!plainObject(entry)) continue;
    const id = str(entry, 'id');
    const name = str(entry, 'name');
    if (id === undefined || name === undefined || seen.has(id)) continue;
    seen.add(id);
    const abbreviation = str(entry, 'abbreviation');
    const word: Word = { id };
    const points = normal(name);
    if (points) word.name = points;
    if (
      abbreviation !== undefined &&
      abbreviation.length >= 1 &&
      abbreviation.length <= 100
    ) {
      word.abbreviation = abbreviation;
    }
    out.push(word);
  }
  return out;
}

/** FR-03 "용어의 물리명": the written one, else the abbreviations of its words when all are found and have one. */
function readTerms(model: unknown, words: Word[]): Term[] {
  const out: Term[] = [];
  const seen = new Set<string>();
  for (const entry of entriesOf(model, 'terms')) {
    if (!plainObject(entry)) continue;
    const id = str(entry, 'id');
    const name = str(entry, 'name');
    if (id === undefined || name === undefined || seen.has(id)) continue;
    seen.add(id);
    const term: Term = { id, name };
    const written = str(entry, 'physicalName');
    const list = get(entry, 'words');
    let joined: string | undefined;
    if (
      Array.isArray(list) &&
      list.length > 0 &&
      list.every((one) => typeof one === 'string')
    ) {
      const abbreviations = list.map(
        (one) => words.find((word) => word.id === one)?.abbreviation,
      );
      if (abbreviations.every((one) => one !== undefined)) {
        joined = abbreviations.join('_');
      }
    }
    const physical = written !== undefined && written !== '' ? written : joined;
    if (physical !== undefined) term.physical = physical;
    const domain = str(entry, 'domain');
    if (domain !== undefined) term.domain = domain;
    out.push(term);
  }
  return out;
}

/** Every decomposition of `input` into words, or `too-many`. */
function decompositions(words: Word[], input: string[]): Word[][] | 'too-many' {
  const out: Word[][] = [];
  const go = (at: number, path: Word[]): boolean => {
    if (at === input.length) {
      out.push([...path]);
      return out.length <= ORACLE_LIMIT;
    }
    for (const word of words) {
      const name = word.name;
      if (!name || at + name.length > input.length) continue;
      if (name.every((point, k) => input[at + k] === point)) {
        path.push(word);
        if (!go(at + name.length, path)) return false;
        path.pop();
      }
    }
    return true;
  };
  return go(0, []) ? out : 'too-many';
}

type Scope = 'both' | 'logical' | 'physical';

const scopeOf = (value: unknown): Scope | undefined =>
  value === 'both' || value === 'logical' || value === 'physical'
    ? value
    : undefined;

/** FR-07 3: the term table, in order, over the candidates. */
function byTerms(
  candidates: Term[],
  scope: Scope,
  physical: string | undefined,
  domain: string | undefined,
  rolenamed: boolean,
): { outcome: Outcome; kinds: string[] } {
  const nameFits = (t: Term) =>
    scope === 'logical' ||
    (t.physical !== undefined && t.physical === physical);
  const nameUnknown = (t: Term) =>
    scope !== 'logical' && t.physical === undefined;
  const domainFits = (t: Term) =>
    rolenamed || t.domain === undefined || t.domain === domain;
  if (candidates.some((t) => nameFits(t) && domainFits(t))) {
    return { outcome: 'compliant', kinds: [] };
  }
  if (candidates.some((t) => nameUnknown(t) && domainFits(t))) {
    return { outcome: 'unassessable', kinds: ['unassessable'] };
  }
  if (candidates.some(nameFits))
    return { outcome: 'violation', kinds: ['domain'] };
  if (candidates.some(nameUnknown)) {
    return { outcome: 'violation', kinds: ['domain'] };
  }
  return {
    outcome: 'violation',
    kinds: candidates.some(domainFits)
      ? ['abbreviation']
      : ['abbreviation', 'domain'],
  };
}

/** The judgment of one attribute (FR-05's table, then FR-07 1 to 4). */
function judge(
  words: Word[],
  terms: Term[],
  attribute: unknown,
  scope: Scope,
): { outcome: Outcome | 'too-many'; kinds: string[] } {
  const name = get(attribute, 'name');
  const given = str(attribute, 'term');
  const physical = str(get(attribute, 'physical'), 'name');
  const domain = str(attribute, 'domain');
  const rolenamed = get(attribute, 'rolenamed') === true;
  const points = normal(name);
  if (given !== undefined) {
    const term = terms.find((t) => t.id === given);
    if (!term || !same(normal(term.name), points)) {
      return { outcome: 'violation', kinds: ['term'] };
    }
    return byTerms([term], scope, physical, domain, rolenamed);
  }
  if (!points) return { outcome: 'violation', kinds: ['unknown-word'] };
  const named = terms.filter((t) => same(normal(t.name), points));
  if (named.length > 0) {
    return byTerms(named, scope, physical, domain, rolenamed);
  }
  const all = decompositions(words, points);
  if (all === 'too-many') return { outcome: 'too-many', kinds: [] };
  if (all.length === 0)
    return { outcome: 'violation', kinds: ['unknown-word'] };
  if (scope === 'logical') return { outcome: 'compliant', kinds: [] };
  if (
    physical !== undefined &&
    all.some(
      (path) =>
        path.every((word) => word.abbreviation !== undefined) &&
        path.map((word) => word.abbreviation).join('_') === physical,
    )
  ) {
    return { outcome: 'compliant', kinds: [] };
  }
  if (
    all.some((path) => path.some((word) => word.abbreviation === undefined))
  ) {
    return { outcome: 'unassessable', kinds: ['unassessable'] };
  }
  return { outcome: 'violation', kinds: ['abbreviation'] };
}

/**
 * The judgment of every target attribute of `model` (FR-07 "대상 속성"):
 * each entity item whose data is an object with a string `id`, each of its
 * attributes that is an object with a string `id` and `name`, except a
 * migrated one (a source with string `relationship` and `attribute`) that
 * is not rolenamed. In model order.
 */
export function oracleJudge(model: ReadonlyModel | unknown): Judged[] {
  const words = readWords(model);
  const terms = readTerms(model, words);
  const out: Judged[] = [];
  const entities = get(model, 'entities');
  if (!Array.isArray(entities)) return out;
  for (const item of entities) {
    const file = get(item, 'file');
    const data = get(item, 'data');
    if (!plainObject(data) || str(data, 'id') === undefined) continue;
    const attributes = get(data, 'attributes');
    if (!Array.isArray(attributes)) continue;
    attributes.forEach((attribute, index) => {
      if (
        !plainObject(attribute) ||
        str(attribute, 'id') === undefined ||
        str(attribute, 'name') === undefined
      ) {
        return;
      }
      const from = get(attribute, 'migratedFrom');
      const migrated =
        Array.isArray(from) &&
        from.some(
          (one) =>
            plainObject(one) &&
            str(one, 'relationship') !== undefined &&
            str(one, 'attribute') !== undefined,
        );
      if (migrated && get(attribute, 'rolenamed') !== true) return;
      const scope =
        scopeOf(get(attribute, 'scope')) ??
        scopeOf(get(data, 'scope')) ??
        'both';
      out.push({
        file: typeof file === 'string' ? file : '',
        index,
        ...judge(words, terms, attribute, scope),
      });
    });
  }
  return out;
}

/**
 * FR-07 "용어의 검사": each term (first of its id, reading) with a written
 * `physicalName` whose words give a joined physical name too, and the two
 * differ. By its file and its index in that file's `terms`.
 */
export function oracleTermChecks(
  model: ReadonlyModel | unknown,
): { file: string; index: number }[] {
  const words = readWords(model);
  const out: { file: string; index: number }[] = [];
  const seen = new Set<string>();
  const items = get(model, 'dictionaries');
  if (!Array.isArray(items)) return out;
  for (const item of items) {
    const data = get(item, 'data');
    const list = get(data, 'terms');
    if (!plainObject(data) || !Array.isArray(list)) continue;
    list.forEach((entry, index) => {
      if (!plainObject(entry)) return;
      const id = str(entry, 'id');
      if (
        id === undefined ||
        str(entry, 'name') === undefined ||
        seen.has(id)
      ) {
        return;
      }
      seen.add(id);
      const written = str(entry, 'physicalName');
      const ids = get(entry, 'words');
      if (written === undefined || written === '') return;
      if (
        !Array.isArray(ids) ||
        ids.length === 0 ||
        !ids.every((one) => typeof one === 'string')
      ) {
        return;
      }
      const abbreviations = ids.map(
        (one) => words.find((word) => word.id === one)?.abbreviation,
      );
      if (!abbreviations.every((one) => one !== undefined)) return;
      if (abbreviations.join('_') !== written) {
        out.push({ file: String(get(item, 'file')), index });
      }
    });
  }
  return out;
}
