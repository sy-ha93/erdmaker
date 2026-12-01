import { namingFor, type ReadonlyModel } from '@erdmaker/core';
import { compareCodeUnits } from '../changeset/index.js';
import { successResult, ToolFailure } from '../errors.js';
import { seeModel } from '../model.js';
import { page, parseCursor } from '../paging.js';
import { PAGE_SIZES, SEARCH_KINDS } from '../schemas/tools.js';
import { DESCRIPTIONS } from './descriptions.js';
import { READ_ONLY, type ToolDefinition } from './define.js';

// FR-08: the five read tools. They read the view of FR-02 and write nothing.

type Json = Record<string, unknown>;
type Entity = ReadonlyModel['entities'][number];
type SubjectArea = ReadonlyModel['subjectAreas'][number];

/** `value` under `key` when there is one (appendix B: no key for a missing value). */
const optional = (key: string, value: unknown): Json =>
  value === undefined ? {} : { [key]: value };

const byId = (a: { data: { id: string } }, b: { data: { id: string } }) =>
  compareCodeUnits(a.data.id, b.data.id);

/** The one item of `items`, or `not-found` / `ambiguous-target` with the core's words. */
function only<T>(items: readonly T[], what: string, id: string): T {
  if (items.length === 0) {
    throw new ToolFailure({
      code: 'not-found',
      message: `${what} "${id}" does not exist`,
    });
  }
  if (items.length > 1) {
    throw new ToolFailure({
      code: 'ambiguous-target',
      message: `${what} "${id}" is not unique in the model`,
    });
  }
  return items[0]!;
}

const subjectArea = (model: ReadonlyModel, id: string): SubjectArea =>
  only(
    model.subjectAreas.filter((area) => area.data.id === id),
    'subject area',
    id,
  );

/** An entity row (appendix B.1). */
function entityRow({ data }: Entity): Json {
  return {
    id: data.id,
    ...optional('name', data.name),
    ...optional('physicalName', data.physical?.name),
    ...optional('schema', data.physical?.schema),
    ...optional('scope', data.scope),
    attributes: data.attributes?.length ?? 0,
  };
}

/** The entities of `ids` the model has, in id order. */
const entitiesIn = (model: ReadonlyModel, ids: readonly string[]): Entity[] => {
  const wanted = new Set(ids);
  return [...model.entities].sort(byId).filter((e) => wanted.has(e.data.id));
};

/** A page of `items` for an input with `limit` and `cursor`. */
function paged<T>(
  items: readonly T[],
  input: Json,
  size: { default: number },
  key: string,
): Json {
  const limit = (input.limit as number | undefined) ?? size.default;
  const {
    total,
    items: shown,
    nextCursor,
  } = page(items, limit, parseCursor(input.cursor as string | undefined));
  return { total, [key]: shown, ...optional('nextCursor', nextCursor) };
}

const listEntities: ToolDefinition = {
  name: 'list_entities',
  description: DESCRIPTIONS.list_entities,
  annotations: READ_ONLY,
  async run(input, ctx) {
    const { head, view } = await seeModel(ctx.fs, input);
    const entities =
      input.subjectArea === undefined
        ? [...view.model.entities].sort(byId)
        : entitiesIn(
            view.model,
            subjectArea(view.model, input.subjectArea as string).data.entities,
          );
    return successResult({
      model: head,
      ...paged(
        entities.map(entityRow),
        input,
        PAGE_SIZES.list_entities,
        'entities',
      ),
    });
  },
};

const getEntity: ToolDefinition = {
  name: 'get_entity',
  description: DESCRIPTIONS.get_entity,
  annotations: READ_ONLY,
  async run(input, ctx) {
    const { head, view } = await seeModel(ctx.fs, input);
    const id = input.entity as string;
    const { model } = view;
    const entity = only(
      model.entities.filter((e) => e.data.id === id),
      'entity',
      id,
    );
    const relationships = model.relationships
      .filter(({ data }) => data.parent === id || data.child === id)
      .sort(byId)
      .map(({ data }) => ({
        id: data.id,
        kind: data.kind,
        parent: data.parent,
        child: data.child,
        ...optional('name', data.name),
      }));
    const subtypes = [...model.subtypes].sort(byId).flatMap(({ data }) => {
      const member = data.members.find((m) => m.entity === id);
      if (data.supertype !== id && member === undefined) return [];
      return [
        {
          id: data.id,
          supertype: data.supertype,
          ...optional('member', member?.id),
        },
      ];
    });
    const subjectAreas = model.subjectAreas
      .filter(({ data }) => data.entities.includes(id))
      .map(({ data }) => data.id)
      .sort(compareCodeUnits);
    return successResult({
      model: head,
      file: entity.file,
      entity: entity.data,
      relationships,
      subtypes,
      subjectAreas,
    });
  },
};

/** A thing `search_model` looks at (appendix A.1). */
interface Target {
  kind: (typeof SEARCH_KINDS)[number];
  id: string;
  entity?: string;
  name: unknown;
  /** The texts of its physical side; the first is the row's `physicalName`. */
  physical: readonly unknown[];
  definition: unknown;
}

function* targets(model: ReadonlyModel): Generator<Target> {
  for (const { data } of model.entities) {
    yield {
      kind: 'entity',
      id: data.id,
      name: data.name,
      physical: [data.physical?.name],
      definition: data.definition,
    };
  }
  for (const { data: entity } of model.entities) {
    for (const data of entity.attributes ?? []) {
      yield {
        kind: 'attribute',
        id: data.id,
        entity: entity.id,
        name: data.name,
        physical: [data.physical?.name],
        definition: data.definition,
      };
    }
  }
  for (const { data } of model.relationships) {
    yield {
      kind: 'relationship',
      id: data.id,
      name: data.name,
      physical: [data.physical?.name],
      definition: data.definition,
    };
  }
  for (const { data } of model.subjectAreas) {
    yield {
      kind: 'subjectArea',
      id: data.id,
      name: data.name,
      physical: [],
      definition: data.definition,
    };
  }
  for (const { data: dictionary } of model.dictionaries) {
    for (const data of dictionary.words ?? []) {
      yield {
        kind: 'word',
        id: data.id,
        name: data.name,
        physical: [data.abbreviation, data.englishName],
        definition: data.definition,
      };
    }
  }
  for (const { data: dictionary } of model.dictionaries) {
    for (const data of dictionary.terms ?? []) {
      yield {
        kind: 'term',
        id: data.id,
        name: data.name,
        physical: [data.physicalName],
        definition: data.definition,
      };
    }
  }
  for (const { data: dictionary } of model.dictionaries) {
    for (const data of dictionary.domains ?? []) {
      yield {
        kind: 'domain',
        id: data.id,
        name: data.name,
        physical: [],
        definition: data.definition,
      };
    }
  }
}

const normal = (text: string): string => text.normalize('NFKC').toLowerCase();

interface Hit {
  same: boolean;
  rank: number;
  row: Json;
}

/**
 * The hit of `target` for the normalized `query`, if any. Only texts are
 * looked at; "the same" is the id, name or a physical-side name equal to
 * the query, never the definition (plan 2.16).
 */
function hit(target: Target, query: string): Hit | undefined {
  const fields: [string, readonly unknown[]][] = [
    ['id', [target.id]],
    ['name', [target.name]],
    ['physicalName', target.physical],
    ['definition', [target.definition]],
  ];
  const matched: string[] = [];
  let same = false;
  for (const [field, values] of fields) {
    for (const value of values) {
      if (typeof value !== 'string') continue;
      const text = normal(value);
      if (!text.includes(query)) continue;
      if (!matched.includes(field)) matched.push(field);
      if (field !== 'definition' && text === query) same = true;
    }
  }
  if (matched.length === 0) return undefined;
  const physicalName = target.physical[0];
  return {
    same,
    rank: SEARCH_KINDS.indexOf(target.kind),
    row: {
      kind: target.kind,
      id: target.id,
      ...optional('entity', target.entity),
      ...optional(
        'name',
        typeof target.name === 'string' ? target.name : undefined,
      ),
      ...optional(
        'physicalName',
        typeof physicalName === 'string' ? physicalName : undefined,
      ),
      matched,
    },
  };
}

const searchModel: ToolDefinition = {
  name: 'search_model',
  description: DESCRIPTIONS.search_model,
  annotations: READ_ONLY,
  async run(input, ctx) {
    const { head, view } = await seeModel(ctx.fs, input);
    const query = normal(input.query as string);
    const kinds = new Set<string>(
      (input.kinds as string[] | undefined) ?? SEARCH_KINDS,
    );
    const hits: Hit[] = [];
    for (const target of targets(view.model)) {
      if (!kinds.has(target.kind)) continue;
      const found = hit(target, query);
      if (found) hits.push(found);
    }
    hits.sort(
      (a, b) =>
        Number(b.same) - Number(a.same) ||
        a.rank - b.rank ||
        compareCodeUnits(
          (a.row.entity as string | undefined) ?? '',
          (b.row.entity as string | undefined) ?? '',
        ) ||
        compareCodeUnits(a.row.id as string, b.row.id as string),
    );
    return successResult({
      model: head,
      ...paged(
        hits.map((h) => h.row),
        input,
        PAGE_SIZES.search_model,
        'results',
      ),
    });
  },
};

const getSubjectArea: ToolDefinition = {
  name: 'get_subject_area',
  description: DESCRIPTIONS.get_subject_area,
  annotations: READ_ONLY,
  async run(input, ctx) {
    const { head, view } = await seeModel(ctx.fs, input);
    const { model } = view;
    if (input.subjectArea === undefined) {
      return successResult({
        model: head,
        areaGroups: (model.manifest?.data.areaGroups ?? []).map((group) => ({
          id: group.id,
          name: group.name,
          ...optional('definition', group.definition),
        })),
        subjectAreas: [...model.subjectAreas].sort(byId).map(({ data }) => ({
          id: data.id,
          name: data.name,
          ...optional('group', data.group),
          ...optional('order', data.order),
          entities: data.entities.length,
        })),
      });
    }
    const area = subjectArea(model, input.subjectArea as string);
    const { data } = area;
    const known = new Set(model.entities.map((e) => e.data.id));
    const missing = data.entities.filter((id) => !known.has(id));
    const rows = paged(
      entitiesIn(model, data.entities).map(entityRow),
      input,
      PAGE_SIZES.get_subject_area,
      'entities',
    );
    return successResult({
      model: head,
      file: area.file,
      subjectArea: {
        id: data.id,
        name: data.name,
        ...optional('group', data.group),
        ...optional('order', data.order),
        ...optional('definition', data.definition),
      },
      hasLayout: model.layouts.some(
        (layout) => layout.data.subjectArea === data.id,
      ),
      total: rows.total,
      entities: rows.entities,
      ...optional('missing', missing.length > 0 ? missing : undefined),
      ...optional('nextCursor', rows.nextCursor),
    });
  },
};

const lookupTerm: ToolDefinition = {
  name: 'lookup_term',
  description: DESCRIPTIONS.lookup_term,
  annotations: READ_ONLY,
  async run(input, ctx) {
    const { head, view } = await seeModel(ctx.fs, input);
    const { model } = view;
    const naming = namingFor(model, {
      name: input.name as string,
      ...optional('term', input.term),
    });
    const domains: Json = {};
    for (const { domain } of naming.candidates) {
      if (domain === undefined || Object.hasOwn(domains, domain)) continue;
      const found = model.dictionaries.flatMap(({ data }) =>
        (data.domains ?? []).filter((item) => item.id === domain),
      );
      if (found.length === 1) domains[domain] = found[0];
    }
    return successResult({ model: head, naming, domains });
  },
};

/** The five read tools, in the order of appendix A. */
export const readTools: readonly ToolDefinition[] = [
  listEntities,
  getEntity,
  searchModel,
  getSubjectArea,
  lookupTerm,
];
