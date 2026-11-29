import type { DataType, DefaultValue } from '../../model/types.js';
import { field, indexed } from '../../validate/plain.js';
import { noteWork } from '../work.js';
import {
  readAbbreviation,
  readDataType,
  readDefaultValue,
  readEntryId,
  readPhysicalName,
  readTermWords,
  readText,
} from './read.js';
import { joinAbbreviations, normalizeName } from './text.js';

/** A word of the index (FR-03). */
export interface IndexedWord {
  readonly id: string;
  /** Its normalized name; absent when the name is blank or too long (it matches nothing). */
  readonly key?: string;
  readonly abbreviation?: string;
}

/** The words of one normalized name, for decomposing and following (FR-04, FR-07). */
export interface NameEntry {
  /** In dictionary order. */
  readonly words: readonly IndexedWord[];
  /** The abbreviations of those words, by their length in code units. */
  readonly abbreviations: ReadonlyMap<number, ReadonlySet<string>>;
  /** Whether one of those words has no abbreviation. */
  readonly withoutAbbreviation: boolean;
}

/** A term of the index (FR-03). */
export interface IndexedTerm {
  readonly id: string;
  /** The raw name, as written. */
  readonly name: string;
  /** Its normalized name; absent when it is blank or too long. */
  readonly key?: string;
  readonly words?: readonly string[];
  /** The written `physicalName`. */
  readonly written?: string;
  /** The abbreviations of `words` joined, when every word is in the index and has one. */
  readonly joined?: string;
  /** FR-03 "용어의 물리명": `written`, otherwise `joined`. */
  readonly physicalName?: string;
  readonly domain?: string;
  /** The dictionary file and the place in its `terms` list. */
  readonly file: string;
  readonly index: number;
  /** The place in dictionary order among the terms that read (`termList`). */
  readonly order: number;
}

/**
 * The domains of some terms (FR-03 "이름 묶음"): the first term, the first
 * term without a domain, and each domain with the first term that has it,
 * in dictionary order.
 */
export interface DomainSet {
  readonly first: string;
  readonly noDomain?: string;
  readonly domains: ReadonlyMap<string, string>;
}

/** The terms of one normalized name, gathered once (FR-03 "이름 묶음"). */
export interface NameGroup {
  /** In dictionary order. */
  readonly terms: readonly IndexedTerm[];
  /** The domains of all of them. */
  readonly all: DomainSet;
  /** Each physical name, in dictionary order, with the domains of the terms that have it. */
  readonly physical: ReadonlyMap<string, DomainSet>;
  /** The domains of the terms without a physical name. */
  readonly unnamed?: DomainSet;
}

/** A domain of the index (FR-03). */
export interface IndexedDomain {
  readonly id: string;
  readonly type?: DataType;
  /** The domain's `physicalTypes` value, read one key at a time (`readPhysicalType`). */
  readonly physicalTypes: unknown;
}

/**
 * Where a domain of the index comes from, and its `default` (F06 FR-04):
 * the dictionary file, the place in that file's `domains` list, and the
 * `default` when it reads as the format's `defaultValue`.
 */
export interface DomainSource {
  readonly default?: DefaultValue;
  readonly file: string;
  readonly index: number;
}

/**
 * The dictionary of a model as the four functions read it (FR-03): what
 * reads, the first of each id, in dictionary order. Holds the files and
 * values read from the items' data, never an item object.
 */
export interface DictionaryIndex {
  readonly words: ReadonlyMap<string, IndexedWord>;
  readonly names: ReadonlyMap<string, NameEntry>;
  /** The most code points of a word name that matches (W of FR-04). */
  readonly longest: number;
  readonly terms: ReadonlyMap<string, IndexedTerm>;
  /** The terms that read, first of each id, in dictionary order. */
  readonly termList: readonly IndexedTerm[];
  readonly groups: ReadonlyMap<string, NameGroup>;
  readonly domains: ReadonlyMap<string, IndexedDomain>;
  /** Each domain of `domains`, by id: where it is and its `default` (F06 FR-04). */
  readonly domainSources: ReadonlyMap<string, DomainSource>;
}

type Writable<T> = { -readonly [K in keyof T]: T[K] };

interface DomainBuild {
  first: string;
  noDomain?: string;
  domains: Map<string, string>;
}

interface GroupBuild {
  terms: IndexedTerm[];
  all: DomainBuild;
  physical: Map<string, DomainBuild>;
  unnamed?: DomainBuild;
}

interface NameBuild {
  words: IndexedWord[];
  abbreviations: Map<number, Set<string>>;
  withoutAbbreviation: boolean;
}

/** `set` with `term` added (a new one for the first term). */
function addDomain(
  set: DomainBuild | undefined,
  term: IndexedTerm,
): DomainBuild {
  const out = set ?? { first: term.id, domains: new Map<string, string>() };
  if (term.domain === undefined) {
    out.noDomain ??= term.id;
  } else if (!out.domains.has(term.domain)) {
    out.domains.set(term.domain, term.id);
  }
  return out;
}

/** The entries of the list `key` of an item's data, with their index there. */
const listOf = (data: unknown, key: string): [number, unknown][] =>
  indexed(field(data, key));

/**
 * Builds the index of `items`, the dictionary items of a model in its order
 * (FR-03, FR-11): linear in the words, terms and domains and in the cells
 * of the terms' `words`; each entry and each word cell taken in is one cell
 * of `'dictionary-index'`. Never throws on plain data.
 */
export function buildIndex(items: readonly unknown[]): DictionaryIndex {
  let cells = 0;
  const words = new Map<string, IndexedWord>();
  const names = new Map<string, NameBuild>();
  let longest = 0;
  const domains = new Map<string, IndexedDomain>();
  const domainSources = new Map<string, DomainSource>();
  const terms = new Map<string, IndexedTerm>();
  const termList: IndexedTerm[] = [];
  const groups = new Map<string, GroupBuild>();

  // Words and domains first: a term's joined physical name needs every word.
  for (const item of items) {
    const file = field(item, 'file');
    const data = field(item, 'data');
    for (const [, entry] of listOf(data, 'words')) {
      cells += 1;
      const id = readEntryId('word', entry);
      if (id === undefined || words.has(id)) continue;
      const name = normalizeName(field(entry, 'name'));
      const abbreviation = readAbbreviation(entry);
      const word: Writable<IndexedWord> = { id };
      if (typeof name !== 'string') word.key = name.text;
      if (abbreviation !== undefined) word.abbreviation = abbreviation;
      words.set(id, word);
      if (typeof name === 'string') continue;
      longest = Math.max(longest, name.length);
      let entryOf = names.get(name.text);
      if (!entryOf) {
        entryOf = {
          words: [],
          abbreviations: new Map(),
          withoutAbbreviation: false,
        };
        names.set(name.text, entryOf);
      }
      entryOf.words.push(word);
      if (abbreviation === undefined) {
        entryOf.withoutAbbreviation = true;
      } else {
        let same = entryOf.abbreviations.get(abbreviation.length);
        if (!same) {
          same = new Set();
          entryOf.abbreviations.set(abbreviation.length, same);
        }
        same.add(abbreviation);
      }
    }
    for (const [index, entry] of listOf(data, 'domains')) {
      cells += 1;
      const id = readEntryId('domain', entry);
      if (id === undefined || domains.has(id)) continue;
      const type = readDataType(field(entry, 'type'));
      const domain: Writable<IndexedDomain> = {
        id,
        physicalTypes: field(entry, 'physicalTypes'),
      };
      if (type !== undefined) domain.type = type;
      domains.set(id, domain);
      const source: Writable<DomainSource> = {
        file: typeof file === 'string' ? file : '',
        index,
      };
      const value = readDefaultValue(field(entry, 'default'));
      if (value !== undefined) source.default = value;
      domainSources.set(id, source);
    }
  }

  for (const item of items) {
    const file = field(item, 'file');
    const data = field(item, 'data');
    for (const [index, entry] of listOf(data, 'terms')) {
      cells += 1;
      const id = readEntryId('term', entry);
      if (id === undefined || terms.has(id)) continue;
      const raw = field(entry, 'name');
      const name = normalizeName(raw);
      const termWords = readTermWords(entry);
      let joined: string | undefined;
      if (termWords !== undefined) {
        cells += termWords.length;
        const abbreviations: string[] = [];
        for (const wordId of termWords) {
          const abbreviation = words.get(wordId)?.abbreviation;
          if (abbreviation === undefined) break;
          abbreviations.push(abbreviation);
        }
        if (abbreviations.length === termWords.length) {
          joined = joinAbbreviations(abbreviations);
        }
      }
      const written = readPhysicalName(entry);
      const physicalName = written ?? joined;
      const domain = readText(entry, 'domain');
      const term: Writable<IndexedTerm> = {
        id,
        name: typeof raw === 'string' ? raw : '',
        file: typeof file === 'string' ? file : '',
        index,
        order: termList.length,
      };
      if (typeof name !== 'string') term.key = name.text;
      if (termWords !== undefined) term.words = termWords;
      if (written !== undefined) term.written = written;
      if (joined !== undefined) term.joined = joined;
      if (physicalName !== undefined) term.physicalName = physicalName;
      if (domain !== undefined) term.domain = domain;
      terms.set(id, term);
      termList.push(term);
      if (term.key === undefined) continue;
      let group = groups.get(term.key);
      if (!group) {
        group = {
          terms: [],
          all: { first: id, domains: new Map() },
          physical: new Map(),
        };
        groups.set(term.key, group);
      }
      group.terms.push(term);
      addDomain(group.all, term);
      if (physicalName === undefined) {
        group.unnamed = addDomain(group.unnamed, term);
      } else {
        group.physical.set(
          physicalName,
          addDomain(group.physical.get(physicalName), term),
        );
      }
    }
  }
  if (cells > 0) noteWork('dictionary-index', cells);
  return {
    words,
    names,
    longest,
    terms,
    termList,
    groups,
    domains,
    domainSources,
  };
}
