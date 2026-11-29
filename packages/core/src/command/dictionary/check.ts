import { compareCodeUnits } from '../../compare.js';
import type { Scope } from '../../model/types.js';
import type { FilePositions } from '../../validate/issues.js';
import { field, indexed } from '../../validate/plain.js';
import { readEntity } from '../../validate/rules/read.js';
import { basisOf } from './basis.js';
import type { Scan } from './decompose.js';
import type {
  DictionaryIndex,
  DomainSet,
  IndexedTerm,
  NameGroup,
} from './dictionary-index.js';
import { followPhysicalName } from './follow.js';
import {
  blankMessage,
  domainMessage,
  physicalNameMessage,
  termCheckMessage,
  termNameMessage,
  tooLongMessage,
  unassessableTermMessage,
  unassessableWordsMessage,
  unknownTermMessage,
  unmatchedMessage,
  type TypeHeld,
} from './messages.js';
import { readDataType, readScope, readText } from './read.js';
import type {
  Decomposition,
  NamingReport,
  NamingViolation,
  ViolationKind,
} from './types.js';

/** Appendix B: a message names at most three of its basis. */
const SHOWN = 3;

type Outcome = 'compliant' | 'violation' | 'unassessable';

/** What FR-07 reads of one target attribute. */
export interface Target {
  readonly file: string;
  readonly entity: string;
  readonly id: string;
  readonly index: number;
  readonly name: string;
  readonly term?: string;
  readonly scope: Scope;
  /** P: `physical.name`. */
  readonly physical?: string;
  /** D: `domain`. */
  readonly domain?: string;
  readonly held: TypeHeld;
  readonly rolenamed: boolean;
  /** Has a source (then it is a target only as a rolename). */
  readonly migrated: boolean;
}

/** The first `SHOWN` of `values`. */
function firstOf(values: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (const value of values) {
    if (out.length === SHOWN) break;
    out.push(value);
  }
  return out;
}

/** The first `SHOWN` keys of `map`, in its order. */
function firstKeysOf(map: ReadonlyMap<string, unknown>): string[] {
  const out: string[] = [];
  for (const [key] of map) {
    if (out.length === SHOWN) break;
    out.push(key);
  }
  return out;
}

const beyond = (size: number): number => Math.max(size - SHOWN, 0);

/** A name group of the one term an attribute gives (FR-05 3): constant work. */
function groupOfOne(term: IndexedTerm): NameGroup {
  const domains = new Map<string, string>();
  if (term.domain !== undefined) domains.set(term.domain, term.id);
  const set: DomainSet =
    term.domain === undefined
      ? { first: term.id, noDomain: term.id, domains }
      : { first: term.id, domains };
  const physical = new Map<string, DomainSet>();
  if (term.physicalName === undefined) {
    return { terms: [term], all: set, physical, unnamed: set };
  }
  physical.set(term.physicalName, set);
  return { terms: [term], all: set, physical };
}

/**
 * The violations of one attribute and their outcome; each violation is
 * made by `make` from the parts that differ.
 */
interface Judgment {
  readonly outcome: Outcome;
  readonly violations: NamingViolation[];
}

/** The base of every violation of `target`. */
function baseOf(
  target: Target,
  kind: ViolationKind,
  path: string,
  message: string,
): NamingViolation {
  return {
    kind,
    severity: 'warning',
    file: target.file,
    path: `/attributes/${target.index}${path}`,
    message,
    entity: target.entity,
    attribute: target.id,
  };
}

/** The `domain` violation of `target` against the domains `set` gives (all of them other than D). */
function domainViolation(target: Target, set: DomainSet): NamingViolation {
  const domains = firstKeysOf(set.domains);
  const standard = domains[0]!;
  const term = set.domains.get(standard)!;
  const path =
    target.held === 'domain'
      ? '/domain'
      : target.held === 'type'
        ? '/type'
        : '';
  const violation = baseOf(
    target,
    'domain',
    path,
    domainMessage(
      target.id,
      target.held,
      target.domain,
      standard,
      term,
      set.domains.size - 1,
    ),
  );
  violation.term = term;
  violation.expected = { domains, moreDomains: beyond(set.domains.size) };
  return violation;
}

/** The `abbreviation` violation of `target`, with its basis of physical names. */
function abbreviationViolation(
  target: Target,
  names: string[],
  size: number,
  atLeast: boolean,
  term: string | undefined,
): NamingViolation {
  const violation = baseOf(
    target,
    'abbreviation',
    target.physical === undefined ? '' : '/physical/name',
    physicalNameMessage(
      target.id,
      target.physical,
      names,
      beyond(size),
      atLeast,
    ),
  );
  if (term !== undefined) violation.term = term;
  violation.expected = {
    physicalNames: names,
    morePhysicalNames: beyond(size),
  };
  return violation;
}

/**
 * FR-07 3: the table over the candidate terms of `group`, in order. All
 * set lookups: nothing here walks the terms of the group.
 */
function byTerms(
  target: Target,
  group: NameGroup,
  terms: ReadonlyMap<string, IndexedTerm>,
): Judgment {
  const fits = (set: DomainSet | undefined): boolean =>
    set !== undefined &&
    (target.rolenamed ||
      set.noDomain !== undefined ||
      (target.domain !== undefined && set.domains.has(target.domain)));
  const logical = target.scope === 'logical';
  const named = logical
    ? group.all
    : target.physical === undefined
      ? undefined
      : group.physical.get(target.physical);
  const unnamed = logical ? undefined : group.unnamed;
  if (fits(named)) return { outcome: 'compliant', violations: [] };
  if (fits(unnamed)) {
    const set = unnamed!;
    // The first term in dictionary order whose domain fits.
    let first = set.first;
    if (!target.rolenamed) {
      const without = set.noDomain;
      const same =
        target.domain === undefined
          ? undefined
          : set.domains.get(target.domain);
      first =
        without === undefined
          ? same!
          : same === undefined
            ? without
            : terms.get(without)!.order < terms.get(same)!.order
              ? without
              : same;
    }
    const violation = baseOf(
      target,
      'unassessable',
      '',
      unassessableTermMessage(target.id, first),
    );
    violation.term = first;
    return { outcome: 'unassessable', violations: [violation] };
  }
  if (named !== undefined) {
    return {
      outcome: 'violation',
      violations: [domainViolation(target, named)],
    };
  }
  if (unnamed !== undefined) {
    return {
      outcome: 'violation',
      violations: [domainViolation(target, unnamed)],
    };
  }
  const names = firstKeysOf(group.physical);
  const out = [
    abbreviationViolation(
      target,
      names,
      group.physical.size,
      false,
      group.physical.get(names[0]!)!.first,
    ),
  ];
  if (!fits(group.all)) out.push(domainViolation(target, group.all));
  return { outcome: 'violation', violations: out };
}

/**
 * FR-07 4: a decomposition basis. A logical scope complies; otherwise a
 * decomposition whose physical name is P (followed exactly), else one with
 * a word without an abbreviation (unassessable), else `abbreviation` with
 * the physical names of the first 50 candidates.
 */
function byWords(
  target: Target,
  scan: Scan,
  decomposition: Decomposition,
): Judgment {
  if (target.scope === 'logical')
    return { outcome: 'compliant', violations: [] };
  if (
    target.physical !== undefined &&
    followPhysicalName(scan, target.physical)
  ) {
    return { outcome: 'compliant', violations: [] };
  }
  if (scan.bare[0]) {
    return {
      outcome: 'unassessable',
      violations: [
        baseOf(
          target,
          'unassessable',
          '/name',
          unassessableWordsMessage(target.id, target.name),
        ),
      ],
    };
  }
  const seen = new Set<string>();
  for (const candidate of decomposition.candidates) {
    if (candidate.physicalName !== undefined) seen.add(candidate.physicalName);
  }
  return {
    outcome: 'violation',
    violations: [
      abbreviationViolation(
        target,
        firstOf(seen),
        seen.size,
        decomposition.truncated,
        undefined,
      ),
    ],
  };
}

/** FR-07 1 to 4 for one target. */
function judge(index: DictionaryIndex, target: Target): Judgment {
  const basis = basisOf(index, target.name, target.term);
  switch (basis.status) {
    case 'unknown-term': {
      const violation = baseOf(
        target,
        'term',
        '/term',
        unknownTermMessage(target.id, basis.id),
      );
      violation.term = basis.id;
      return { outcome: 'violation', violations: [violation] };
    }
    case 'term-name': {
      const violation = baseOf(
        target,
        'term',
        '/term',
        termNameMessage(target.id, target.name, basis.term.id, basis.term.name),
      );
      violation.term = basis.term.id;
      return { outcome: 'violation', violations: [violation] };
    }
    case 'term':
      return byTerms(
        target,
        'group' in basis ? basis.group : groupOfOne(basis.term),
        index.terms,
      );
    case 'words':
      return byWords(target, basis.scan, basis.decomposition);
    case 'unmatched': {
      const parts = basis.decomposition.unmatched;
      const shown: string[] = [];
      for (const part of parts) {
        if (shown.length === SHOWN) break;
        shown.push(part);
      }
      const violation = baseOf(
        target,
        'unknown-word',
        '/name',
        unmatchedMessage(target.id, target.name, shown, parts.length - SHOWN),
      );
      violation.unmatched = parts;
      return { outcome: 'violation', violations: [violation] };
    }
    default: {
      const message =
        basis.status === 'blank'
          ? blankMessage(target.id)
          : tooLongMessage(target.id);
      return {
        outcome: 'violation',
        violations: [baseOf(target, 'unknown-word', '/name', message)],
      };
    }
  }
}

/** The target attributes of `model` (FR-07 "대상 속성", FR-03's reading), in model order. */
export function* targetsOf(model: unknown): Generator<Target> {
  for (const [, item] of indexed(field(model, 'entities'))) {
    const file = field(item, 'file');
    const data = field(item, 'data');
    const entity = readEntity(typeof file === 'string' ? file : '', data);
    if (entity === undefined) continue;
    const list = field(data, 'attributes');
    for (const attribute of entity.attributes) {
      if (attribute.migratedFrom.length > 0 && !attribute.rolenamed) continue;
      const raw = field(list, String(attribute.index));
      const physical = readText(field(raw, 'physical'), 'name');
      const held: TypeHeld =
        attribute.domain !== undefined
          ? 'domain'
          : readDataType(field(raw, 'type')) === undefined
            ? 'none'
            : 'type';
      const target: {
        -readonly [K in keyof Target]: Target[K];
      } = {
        file: entity.file,
        entity: entity.id,
        id: attribute.id,
        index: attribute.index,
        name: attribute.name,
        scope: readScope(attribute.scope) ?? readScope(entity.scope) ?? 'both',
        held,
        rolenamed: attribute.rolenamed,
        migrated: attribute.migratedFrom.length > 0,
      };
      if (attribute.term !== undefined) target.term = attribute.term;
      if (physical !== undefined) target.physical = physical;
      if (attribute.domain !== undefined) target.domain = attribute.domain;
      yield target;
    }
  }
}

/** Gives `violation` the line and column of its path when `positions` has them (as `placeIssue`). */
function place(violation: NamingViolation, positions?: FilePositions): void {
  const at = positions?.get(violation.file)?.get(violation.path);
  if (at !== undefined) {
    violation.line = at.line;
    violation.column = at.column;
  }
}

/**
 * `checkNaming` over the index (FR-07): each target attribute is one of
 * compliant, violating or unassessable; then the term check. Violations by
 * file in code unit order, then by their place in the file's list, then
 * `abbreviation` before `domain` (each attribute's are made in that order).
 */
export function checkWith(
  index: DictionaryIndex,
  model: unknown,
  positions?: FilePositions,
): NamingReport {
  let checked = 0;
  let compliant = 0;
  let unassessable = 0;
  const byFile = new Map<string, NamingViolation[]>();
  const add = (violation: NamingViolation): void => {
    place(violation, positions);
    let list = byFile.get(violation.file);
    if (!list) {
      list = [];
      byFile.set(violation.file, list);
    }
    list.push(violation);
  };
  for (const term of index.termList) {
    if (
      term.written !== undefined &&
      term.joined !== undefined &&
      term.written !== term.joined
    ) {
      add({
        kind: 'abbreviation',
        severity: 'warning',
        file: term.file,
        path: `/terms/${term.index}/physicalName`,
        message: termCheckMessage(term.id, term.written, term.joined),
        term: term.id,
      });
    }
  }
  for (const target of targetsOf(model)) {
    const { outcome, violations } = judge(index, target);
    if (outcome === 'compliant') compliant += 1;
    if (outcome === 'unassessable') unassessable += 1;
    else checked += 1;
    for (const violation of violations) add(violation);
  }
  const files: string[] = [];
  for (const [file] of byFile) files.push(file);
  files.sort(compareCodeUnits); // work-ok: the report's files once, by code unit (FR-07 "순서")
  const violations: NamingViolation[] = [];
  for (const file of files) {
    for (const violation of byFile.get(file)!) violations.push(violation);
  }
  return {
    checked,
    compliant,
    unassessable,
    rate: checked === 0 ? null : Math.floor((compliant * 1000) / checked) / 10,
    violations,
  };
}
