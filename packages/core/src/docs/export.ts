import { indexOf } from '../command/dictionary/index-cache.js';
import type { ReadonlyModel } from '../model/types.js';
import {
  createFacts,
  defaultText,
  markedDefault,
  markedList,
  markedValidValues,
  markedWords,
  type AttributeFacts,
  type DocsDialect,
  type EntityFacts,
  type IndexFacts,
  typeText,
  validValuesText,
} from './facts.js';
import { docsTemplate } from './template.js';
import {
  fillTemplate,
  type Row,
  type TemplateData,
  type TemplateProblem,
  type Value,
} from './xlsx.js';

export interface DocsOptions {
  /** An `.xlsx` file with `{{…}}` cells; the built-in one when not given. */
  template?: Uint8Array;
  /** The DBMS of the types; the model's first target when not given. */
  dialect?: DocsDialect;
  /** The text of `{{model.date}}`; empty when not given. */
  date?: string;
  /** The dictionary's texts marked so that an import reads them back as they are. */
  readBack?: boolean;
}

export interface DocsExport {
  /** The filled workbook; absent when the template has a problem. */
  bytes?: Uint8Array;
  problems: TemplateProblem[];
  counts: {
    tables: number;
    columns: number;
    indexes: number;
    entities: number;
    terms: number;
    words: number;
    domains: number;
  };
}

const lines = (texts: readonly string[] | undefined) =>
  (texts ?? []).join('\n');
const comma = (texts: readonly string[] | undefined) =>
  (texts ?? []).join(', ');

/** The fields of an entity a table shares. */
const entityFields = (entity: EntityFacts) => ({
  id: entity.id,
  name: entity.name,
  definition: entity.definition,
  note: entity.note,
  areas: lines(entity.areas),
  groups: lines(entity.groups),
});

const keyText = ({ primary, foreign, unique }: AttributeFacts): string =>
  comma([
    ...(primary ? ['PK'] : []),
    ...(foreign ? ['FK'] : []),
    ...(unique ? ['AK'] : []),
  ]);

const yes = (value: boolean | undefined) => (value === true ? 'Y' : '');

/** `items` as a list of the template, numbered from 1. */
function listOf<T>(
  root: string,
  items: readonly T[],
  fields: (item: T) => Record<string, Value>,
  sample: T,
  outer: { within: string[]; of(item: T): Row } = {
    within: [],
    of: () => new Map(),
  },
) {
  const named = (item: T, no: number) =>
    Object.entries({ no, ...fields(item) }).map(
      ([name, value]) => [`${root}.${name}`, value] as const,
    );
  return {
    within: outer.within,
    // Known without an item: a model may have none.
    fields: new Set(named(sample, 0).map(([name]) => name)),
    rows: items.map(
      (item, k): Row => new Map([...outer.of(item), ...named(item, k + 1)]),
    ),
  };
}

const NO_ENTITY: EntityFacts = {
  id: '',
  scope: 'both',
  name: '',
  physicalName: '',
  schema: '',
  linked: false,
  definition: '',
  note: '',
  areas: [],
  groups: [],
  attributes: [],
  indexes: [],
};
const NO_INDEX: IndexFacts = {
  id: '',
  physicalName: '',
  unique: false,
  columns: [],
  names: [],
};
const NO_ATTRIBUTE: AttributeFacts = {
  id: '',
  scope: 'both',
  name: '',
  physicalName: '',
  type: '',
  physicalType: '',
  domain: '',
  term: '',
  nullable: true,
  primary: false,
  foreign: false,
  unique: false,
  references: '',
  default: '',
  validValues: '',
  definition: '',
  note: '',
};

/** The names of the entities on the other side of each entity's relationships. */
function relatives(model: ReadonlyModel) {
  const names = new Map(model.entities.map(({ data }) => [data.id, data.name]));
  const parents = new Map<string, Set<string>>();
  const children = new Map<string, Set<string>>();
  const add = (map: Map<string, Set<string>>, id: string, other: string) => {
    const name = names.get(other);
    if (name === undefined) return;
    const set = map.get(id) ?? new Set();
    map.set(id, set.add(name));
  };
  const link = (parent: string, child: string) => {
    add(parents, child, parent);
    add(children, parent, child);
  };
  for (const { data } of model.relationships) link(data.parent, data.child);
  for (const { data } of model.subtypes) {
    for (const { entity } of data.members) link(data.supertype, entity);
  }
  const text = (map: Map<string, Set<string>>, id: string) =>
    lines([...(map.get(id) ?? [])]);
  return {
    parents: (id: string) => text(parents, id),
    children: (id: string) => text(children, id),
  };
}

function templateData(
  model: ReadonlyModel,
  { dialect, date = '', readBack = false }: DocsOptions,
): { data: TemplateData; counts: DocsExport['counts'] } {
  const facts = createFacts(model, dialect);
  const tables = facts.entities
    .filter(({ scope, linked }) => scope !== 'logical' && !linked)
    .map((entity) => ({
      entity,
      columns: entity.attributes.filter(({ scope }) => scope !== 'logical'),
    }));
  const entities = facts.entities.filter(({ scope }) => scope !== 'physical');
  const related = relatives(model);

  const tableRows = listOf(
    'table',
    tables,
    ({ entity, columns }) => ({
      ...entityFields(entity),
      physicalName: entity.physicalName,
      schema: entity.schema,
      columns: columns.length,
      primaryKey: comma(
        columns.filter(({ primary }) => primary).map((one) => one.physicalName),
      ),
    }),
    { entity: NO_ENTITY, columns: [] },
  );
  const columns = tables.flatMap((table, t) =>
    table.columns.map((column, k) => ({ column, order: k + 1, table: t })),
  );
  const indexes = tables.flatMap(({ entity }, table) =>
    entity.indexes.map((index) => ({ index, table })),
  );
  const attributeFields = (one: AttributeFacts) => ({
    id: one.id,
    name: one.name,
    type: one.type,
    domain: one.domain,
    term: one.term,
    null: one.nullable ? 'Y' : 'N',
    key: keyText(one),
    references: one.references,
    default: one.default,
    validValues: one.validValues,
    definition: one.definition,
    note: one.note,
  });
  const entityRows = listOf(
    'entity',
    entities,
    (entity) => {
      const own = entity.attributes.filter(({ scope }) => scope !== 'physical');
      return {
        ...entityFields(entity),
        physicalName: entity.scope === 'logical' ? '' : entity.physicalName,
        attributes: own.length,
        identifier: comma(
          own.filter(({ primary }) => primary).map(({ name }) => name),
        ),
        parents: related.parents(entity.id),
        children: related.children(entity.id),
      };
    },
    NO_ENTITY,
  );
  const attributes = entities.flatMap((entity, e) =>
    entity.attributes
      .filter(({ scope }) => scope !== 'physical')
      .map((attribute, k) => ({ attribute, order: k + 1, entity: e })),
  );

  const list = readBack ? markedList : comma;
  const dictionaries = model.dictionaries.map(({ data }) => data);
  const words = dictionaries.flatMap((one) => one.words ?? []);
  const terms = dictionaries.flatMap((one) => one.terms ?? []);
  const domains = dictionaries.flatMap((one) => one.domains ?? []);
  const index = indexOf(model);
  const wordNames = new Map(words.map(({ id, name }) => [id, name]));
  const domainOf = new Map(domains.map((domain) => [domain.id, domain]));

  const counts = {
    tables: tables.length,
    columns: columns.length,
    indexes: indexes.length,
    entities: entities.length,
    terms: terms.length,
    words: words.length,
    domains: domains.length,
  };
  const manifest = model.manifest?.data;
  const lists: TemplateData['lists'] = new Map([
    ['table', tableRows],
    [
      'column',
      listOf(
        'column',
        columns,
        ({ column, order }) => ({
          ...attributeFields(column),
          order,
          physicalName: column.physicalName,
          physicalType: column.physicalType,
        }),
        { column: NO_ATTRIBUTE, order: 0, table: 0 },
        { within: ['table'], of: ({ table }) => tableRows.rows[table]! },
      ),
    ],
    [
      'index',
      listOf(
        'index',
        indexes,
        ({ index }) => ({
          id: index.id,
          physicalName: index.physicalName,
          unique: index.id === '' ? '' : index.unique ? 'Y' : 'N',
          columns: comma(index.columns),
          names: comma(index.names),
        }),
        { index: NO_INDEX, table: 0 },
        { within: ['table'], of: ({ table }) => tableRows.rows[table]! },
      ),
    ],
    ['entity', entityRows],
    [
      'attribute',
      listOf(
        'attribute',
        attributes,
        ({ attribute, order }) => ({ ...attributeFields(attribute), order }),
        { attribute: NO_ATTRIBUTE, order: 0, entity: 0 },
        { within: ['entity'], of: ({ entity }) => entityRows.rows[entity]! },
      ),
    ],
    [
      'term',
      listOf(
        'term',
        terms,
        (term) => ({
          id: term.id,
          name: term.name,
          physicalName:
            // One the words make is left out where it is read back: it would be the term's own.
            (readBack
              ? undefined
              : index.terms.get(term.id)?.physicalName) ??
            term.physicalName ??
            '',
          words: readBack
            ? markedWords(
                (term.words ?? []).map((id) => wordNames.get(id) ?? id),
              )
            : (term.words ?? [])
                .map((id) => wordNames.get(id) ?? id)
                .join(' + '),
          domain:
            term.domain === undefined
              ? ''
              : (domainOf.get(term.domain)?.name ?? term.domain),
          type: typeText(domainOf.get(term.domain ?? '')?.type),
          synonyms: list(term.synonyms),
          definition: term.definition ?? '',
        }),
        { id: '', name: '' },
      ),
    ],
    [
      'word',
      listOf(
        'word',
        words,
        (word) => ({
          id: word.id,
          name: word.name,
          englishName: word.englishName ?? '',
          abbreviation: word.abbreviation ?? '',
          classifier: yes(word.classifier),
          synonyms: list(word.synonyms),
          forbiddenWords: list(word.forbiddenWords),
          definition: word.definition ?? '',
        }),
        { id: '', name: '' },
      ),
    ],
    [
      'domain',
      listOf(
        'domain',
        domains,
        (domain) => ({
          id: domain.id,
          name: domain.name,
          category: domain.category ?? '',
          type: typeText(domain.type),
          physicalTypes: Object.entries(domain.physicalTypes ?? {})
            .map(([dbms, text]) => `${dbms}: ${text}`)
            .join('\n'),
          default: readBack
            ? markedDefault(domain.default, domain.type?.base)
            : defaultText(domain.default),
          validValues: readBack
            ? markedValidValues(domain.validValues, domain.type?.base)
            : validValuesText(domain.validValues),
          definition: domain.definition ?? '',
        }),
        { id: '', name: '', type: { base: 'string' } },
      ),
    ],
  ]);
  const single = new Map<string, Value>(
    Object.entries({
      id: manifest?.id ?? '',
      name: manifest?.name ?? '',
      definition: manifest?.definition ?? '',
      dbms: facts.dialect === 'mysql' ? 'MySQL' : 'PostgreSQL',
      date,
      ...counts,
    }).map(([name, value]) => [`model.${name}`, value]),
  );
  return { data: { single, lists }, counts };
}

/**
 * The table, column and entity definitions and the glossary as one Excel
 * workbook (F15): the template with its `{{…}}` filled. What the DDL export
 * refuses does not stop it. The same input gives the same bytes.
 */
export function exportDocs(
  model: ReadonlyModel,
  options: DocsOptions = {},
): DocsExport {
  const { data, counts } = templateData(model, options);
  return { ...fillTemplate(options.template ?? docsTemplate(), data), counts };
}
