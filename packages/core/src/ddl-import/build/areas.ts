import { compareCodeUnits } from '../../compare.js';
import { fitId, slugify } from '../../command/slug.js';
import { asciiLower } from '../../ddl/dialects/raw-type.js';
import type {
  EntityData,
  LayoutData,
  ManifestData,
  SubjectAreaData,
} from '../../model/types.js';
import { IdNamespace } from '../ids.js';

/** Step 13 of FR-01: what goes into `model.yaml`, the areas and their layouts. */
export interface Areas {
  schemas?: ManifestData['schemas'];
  areaGroups?: ManifestData['areaGroups'];
  areas: SubjectAreaData[];
  layouts: LayoutData[];
}

/** Decision 28: the smallest group of tables that makes an area. */
const SMALLEST_AREA = 3;

/** The pieces of a table name between `_`s, empty ones dropped. */
const tokensOf = (name: string): string[] =>
  name.split('_').filter((piece) => piece !== '');

/**
 * Step 13 of FR-01 (FR-09). `entities` are in the table order of FR-04,
 * with the schema spelling of decision 54 already in `physical.schema`.
 */
export function draftAreas(
  entities: readonly EntityData[],
  subjectAreas: boolean,
): Areas {
  const schemaNames = [
    ...new Set(
      entities.flatMap((e) =>
        e.physical?.schema === undefined ? [] : [e.physical.schema],
      ),
    ),
  ].sort(compareCodeUnits);
  const out: Areas = { areas: [], layouts: [] };
  if (schemaNames.length > 0) {
    out.schemas = schemaNames.map((name) => ({ name }));
  }

  const areaIds = new IdNamespace(true);
  if (!subjectAreas) {
    addArea(out, { id: areaIds.give('all'), name: '전체' }, entities);
    return finish(out);
  }

  // The units: no schema first, then by schema name (the table order keeps them together).
  const units: { schema?: string; entities: EntityData[] }[] = [];
  for (const entity of entities) {
    const schema = entity.physical?.schema;
    const last = units[units.length - 1];
    if (last && last.schema === schema) last.entities.push(entity);
    else units.push({ schema, entities: [entity] });
  }

  const several = units.length > 1;
  const groupIds = new IdNamespace(false);
  if (several) out.areaGroups = [];
  for (const unit of units) {
    let group: { id: string; name: string } | undefined;
    if (several) {
      const slug = unit.schema === undefined ? '' : slugify(unit.schema);
      group = {
        id: groupIds.give(slug || 'default'),
        name: unit.schema ?? '스키마 없음',
      };
      out.areaGroups!.push(group);
    }
    const base = (rest: string) =>
      group === undefined ? rest : fitId(`${group.id}_${rest}`);
    const extra = group === undefined ? {} : { group: group.id };

    const prefixed = groupByPrefix(unit.entities);
    if (prefixed.areas.length === 0) {
      addArea(
        out,
        {
          id: areaIds.give(group?.id ?? 'all'),
          name: group?.name ?? '전체',
          ...extra,
        },
        unit.entities,
      );
      continue;
    }
    prefixed.areas.forEach((found, k) => {
      addArea(
        out,
        {
          id: areaIds.give(base(slugify(found.folded) || 'area')),
          name: found.name,
          ...extra,
          order: k + 1,
        },
        found.entities,
      );
    });
    if (prefixed.rest.length > 0) {
      addArea(
        out,
        {
          id: areaIds.give(base('etc')),
          name: '기타',
          ...extra,
          order: prefixed.areas.length + 1,
        },
        prefixed.rest,
      );
    }
  }
  return finish(out);
}

interface PrefixArea {
  folded: string;
  /** The prefix as written in the first table. */
  name: string;
  entities: EntityData[];
}

/** FR-09's tokens and prefixes: the areas by folded prefix, and the tables left. */
function groupByPrefix(entities: readonly EntityData[]): {
  areas: PrefixArea[];
  rest: EntityData[];
} {
  const tokens = entities.map((e) => tokensOf(e.physical!.name!));
  let skip = 0;
  if (entities.length >= 2) {
    for (;;) {
      if (!tokens.every((t) => t.length >= skip + 2)) break;
      const first = asciiLower(tokens[0]![skip]!);
      if (!tokens.every((t) => asciiLower(t[skip]!) === first)) break;
      skip += 1;
    }
  }
  const byPrefix = new Map<string, PrefixArea>();
  const noPrefix: EntityData[] = [];
  entities.forEach((entity, k) => {
    const prefix = tokens[k]![skip];
    if (prefix === undefined) {
      noPrefix.push(entity);
      return;
    }
    const folded = asciiLower(prefix);
    const found = byPrefix.get(folded);
    if (found) found.entities.push(entity);
    else byPrefix.set(folded, { folded, name: prefix, entities: [entity] });
  });
  const areas: PrefixArea[] = [];
  const rest: EntityData[] = [...noPrefix];
  for (const found of byPrefix.values()) {
    if (found.entities.length >= SMALLEST_AREA) areas.push(found);
    else for (const entity of found.entities) rest.push(entity);
  }
  areas.sort((a, b) => compareCodeUnits(a.folded, b.folded));
  return { areas, rest };
}

/** Adds the area of `entities` and its grid layout (decision 31). */
function addArea(
  out: Areas,
  head: Omit<SubjectAreaData, 'entities'>,
  entities: readonly EntityData[],
): void {
  const sorted = [...entities].sort((a, b) => compareCodeUnits(a.id, b.id));
  out.areas.push({ ...head, entities: sorted.map((e) => e.id) });
  const columns = Math.ceil(Math.sqrt(sorted.length));
  const nodes: LayoutData['nodes'] = {};
  let y = 40;
  let tallest = 0;
  sorted.forEach((entity, i) => {
    if (i > 0 && i % columns === 0) {
      y += Math.ceil((32 + 24 * tallest + 60) / 20) * 20;
      tallest = 0;
    }
    tallest = Math.max(tallest, entity.attributes.length);
    nodes[entity.id] = { x: 40 + 340 * (i % columns), y };
  });
  out.layouts.push({ formatVersion: '0.1', subjectArea: head.id, nodes });
}

/** Areas and layouts in area id order (FR-01 "모델"). */
function finish(out: Areas): Areas {
  out.areas.sort((a, b) => compareCodeUnits(a.id, b.id));
  out.layouts.sort((a, b) => compareCodeUnits(a.subjectArea!, b.subjectArea!));
  return out;
}
