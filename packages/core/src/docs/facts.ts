import { indexOf } from '../command/dictionary/index-cache.js';
import { resolveWith } from '../command/dictionary/resolve.js';
import { compareCodeUnits } from '../compare.js';
import { columnType, keptParameters } from '../ddl/column-type.js';
import { checkDialect } from '../ddl/dialect-check.js';
import { ddlDialects } from '../ddl/dialects/index.js';
import { linkedSchemas } from '../ddl/read.js';
import type {
  AttributeData,
  DataType,
  ReadonlyModel,
  Scope,
  ValidValue,
} from '../model/types.js';

export type DocsDialect = 'mysql' | 'postgresql';

type Entity = ReadonlyModel['entities'][number]['data'];
type Attribute = Entity['attributes'][number];

/** An attribute as the documents say it: every text there is, `''` for none. */
export interface AttributeFacts {
  id: string;
  scope: Scope;
  name: string;
  physicalName: string;
  type: string;
  physicalType: string;
  domain: string;
  term: string;
  nullable: boolean;
  primary: boolean;
  foreign: boolean;
  unique: boolean;
  /** `CUSTOMER.CUST_NO`: where a foreign key's value comes from. */
  references: string;
  default: string;
  validValues: string;
  definition: string;
  note: string;
}

export interface EntityFacts {
  id: string;
  scope: Scope;
  name: string;
  physicalName: string;
  schema: string;
  /** Of a schema another team owns: its table is not this model's to define. */
  linked: boolean;
  definition: string;
  note: string;
  /** The subject areas it is in. */
  areas: string[];
  /** The areas' groups, each once. */
  groups: string[];
  attributes: AttributeFacts[];
  /** The unique keys and indexes the DDL has. */
  indexes: IndexFacts[];
}

export interface IndexFacts {
  id: string;
  physicalName: string;
  unique: boolean;
  /** Its columns' names, in order. */
  columns: string[];
  names: string[];
}

/** `decimal(10,2)`. */
export function typeText(type: Readonly<DataType> | undefined): string {
  if (type === undefined) return '';
  const { base, length, precision, scale } = keptParameters(type, () => {});
  const sizes = [length ?? precision, scale].filter((x) => x !== undefined);
  return sizes.length === 0 ? base : `${base}(${sizes.join(',')})`;
}

export const validValuesText = (
  values: readonly Readonly<ValidValue>[] | undefined,
): string =>
  (values ?? [])
    .map(({ value, meaning }) =>
      meaning === undefined ? String(value) : `${value}: ${meaning}`,
    )
    .join('\n');

export const defaultText = (
  value: Readonly<AttributeData>['default'] | undefined,
): string =>
  value === undefined
    ? ''
    : typeof value === 'object'
      ? value.expression
      : String(value);

const quoted = (text: string) => `'${text.replaceAll("'", "''")}'`;
/** A text that would read back as a number, a boolean, or SQL. */
const readsOtherwise = (text: string, base: string | undefined): boolean =>
  text.trim() !== text ||
  /^(?:$|-$|[='])|^(?:current_\w+|[a-z_]\w*\(.*\))$/i.test(text) ||
  (base !== 'string' && /^(?:-?\d+(?:\.\d+)?(?:e[-+]?\d+)?|true|false)$/i.test(text));

/**
 * The texts of a dictionary's workbook that is read back
 * (`docs/specs/dictionary-import.md` FR-02): an expression after `=`, and in
 * quotes a text that would read as something else.
 */
export const markedDefault = (
  value: Readonly<AttributeData>['default'] | undefined,
  base: string | undefined,
): string =>
  typeof value === 'object'
    ? `=${value.expression}`
    : typeof value === 'string' && readsOtherwise(value, base)
      ? quoted(value)
      : defaultText(value);

export const markedValidValues = (
  values: readonly Readonly<ValidValue>[] | undefined,
  base: string | undefined,
): string =>
  (values ?? [])
    .map(({ value, meaning }) => {
      const text =
        typeof value === 'string' &&
        (/[:\n]/.test(value) || readsOtherwise(value, base))
          ? quoted(value)
          : String(value);
      if (meaning === undefined) return text;
      return `${text}: ${meaning.includes('\n') ? quoted(meaning) : meaning}`;
    })
    .join('\n');

export const markedList = (texts: readonly string[] | undefined): string =>
  (texts ?? [])
    .map((one) =>
      /[,;\n"]/.test(one) ? `"${one.replaceAll('"', '""')}"` : one,
    )
    .join(', ');

/** The words of a term: `고객 + 번호`, a name with a mark in it quoted. */
export const markedWords = (names: readonly string[]): string =>
  names
    .map((one) =>
      /[+,;\n"]/.test(one) ? `"${one.replaceAll('"', '""')}"` : one,
    )
    .join(' + ');

/** The first of the model's targets that is one of the two; else PostgreSQL. */
export function dialectOf(model: ReadonlyModel): DocsDialect {
  for (const { dbms } of model.manifest?.data.targets ?? []) {
    if (dbms === 'mysql' || dbms === 'postgresql') return dbms;
  }
  return 'postgresql';
}

/**
 * What the documents (F15) say of the model, worked out once: the types
 * resolved, the keys and references told on the attributes. Whether the
 * DDL can be exported does not matter; a type it cannot write is `''`.
 */
export function createFacts(
  model: ReadonlyModel,
  dialect: DocsDialect = dialectOf(model),
): { dialect: DocsDialect; entities: EntityFacts[] } {
  const index = indexOf(model);
  const checked = checkDialect(ddlDialects[dialect]);
  if ('malformed' in checked) throw new Error(checked.malformed);
  const linked = linkedSchemas(model.manifest?.data);
  const byId = new Map(model.entities.map(({ data }) => [data.id, data]));
  const parentOf = new Map<string, string>();
  for (const { data } of model.relationships)
    parentOf.set(data.id, data.parent);
  for (const { data } of model.subtypes) {
    for (const { id } of data.members) parentOf.set(id, data.supertype);
  }
  const domains = new Map<
    string,
    NonNullable<
      ReadonlyModel['dictionaries'][number]['data']['domains']
    >[number]
  >();
  const terms = new Map<string, string>();
  for (const { data } of model.dictionaries) {
    for (const domain of data.domains ?? []) {
      if (!domains.has(domain.id)) domains.set(domain.id, domain);
    }
    for (const { id, name } of data.terms ?? []) {
      if (!terms.has(id)) terms.set(id, name);
    }
  }
  const groupNames = new Map(
    (model.manifest?.data.areaGroups ?? []).map(({ id, name }) => [id, name]),
  );
  const areasOf = new Map<string, { name: string; group?: string }[]>();
  for (const { data } of model.subjectAreas) {
    const area = {
      name: data.name,
      ...(data.group === undefined
        ? {}
        : { group: groupNames.get(data.group) ?? data.group }),
    };
    for (const id of data.entities) {
      const list = areasOf.get(id);
      if (list === undefined) areasOf.set(id, [area]);
      else list.push(area);
    }
  }
  const attributeIds = new Map<string, Map<string, Attribute>>();
  const attributeOf = (entity: Entity, id: string) => {
    let ids = attributeIds.get(entity.id);
    if (ids === undefined) {
      ids = new Map(entity.attributes.map((one) => [one.id, one]));
      attributeIds.set(entity.id, ids);
    }
    return ids.get(id);
  };

  const entities = model.entities.map(({ file, data }): EntityFacts => {
    const scope = data.scope ?? 'both';
    const primary = new Set<string>();
    const unique = new Set<string>();
    for (const key of data.keys ?? []) {
      if (key.kind === 'primary')
        key.attributes.forEach((id) => primary.add(id));
      if (key.kind === 'alternate') {
        key.attributes.forEach((id) => unique.add(id));
      }
    }
    const areas = areasOf.get(data.id) ?? [];
    const attributes = data.attributes.map((one, k): AttributeFacts => {
      const domain =
        one.domain === undefined ? undefined : domains.get(one.domain);
      const logical = resolveWith(index, one, undefined);
      const references: string[] = [];
      for (const from of one.migratedFrom ?? []) {
        const parent = byId.get(parentOf.get(from.relationship) ?? '');
        if (parent === undefined) continue;
        const source = attributeOf(parent, from.attribute);
        references.push(
          `${parent.physical?.name || parent.id}.${source?.physical?.name || from.attribute}`,
        );
      }
      return {
        id: one.id,
        scope: one.scope ?? scope,
        name: one.name,
        physicalName: one.physical?.name || one.id,
        type: logical.kind === 'logical' ? typeText(logical.type) : '',
        physicalType:
          columnType(
            checked.dialect,
            index,
            one,
            { file, index: k, entity: data.id, attribute: one.id },
            [],
          )?.text ?? '',
        domain: domain?.name ?? one.domain ?? '',
        term: one.term === undefined ? '' : (terms.get(one.term) ?? one.term),
        nullable: one.nullable !== false && !primary.has(one.id),
        primary: primary.has(one.id),
        foreign: (one.migratedFrom ?? []).length > 0,
        unique: unique.has(one.id),
        references: [...new Set(references)].join('\n'),
        default: defaultText(one.default ?? domain?.default),
        validValues: validValuesText(one.validValues ?? domain?.validValues),
        definition: one.definition ?? '',
        note: one.note ?? '',
      };
    });
    const schema = data.physical?.schema ?? '';
    return {
      id: data.id,
      scope,
      name: data.name,
      physicalName: data.physical?.name || data.id,
      schema,
      linked: linked.has(schema),
      definition: data.definition ?? '',
      note: data.note ?? '',
      areas: areas.map(({ name }) => name),
      groups: [
        ...new Set(
          areas.flatMap(({ group }) => (group === undefined ? [] : [group])),
        ),
      ],
      attributes,
      indexes: (data.keys ?? [])
        .filter(
          (key) => key.kind !== 'primary' && (key.scope ?? scope) !== 'logical',
        )
        .map((key) => {
          const columns = key.attributes.flatMap(
            (id) => attributes.find((one) => one.id === id) ?? [],
          );
          return {
            id: key.id,
            physicalName:
              key.physical?.name ||
              `${data.physical?.name || data.id}_${key.id}`,
            unique: key.kind === 'alternate',
            columns: columns.map((one) => one.physicalName),
            names: columns.map((one) => one.name),
          };
        }),
    };
  });
  entities.sort(
    (a, b) =>
      compareCodeUnits(a.schema, b.schema) ||
      compareCodeUnits(a.physicalName, b.physicalName) ||
      compareCodeUnits(a.id, b.id),
  );
  return { dialect, entities };
}
