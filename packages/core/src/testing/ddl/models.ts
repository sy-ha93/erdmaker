import type {
  AttributeData,
  DataType,
  DictionaryData,
  EntityData,
  ManifestData,
  Model,
  ModelItem,
  RelationshipData,
  SubtypeData,
} from '../../model/types.js';
import { deepFreeze } from '../editing.js';

/** The dictionary file of `ddlModel`'s `domains`. */
export const DDL_DICTIONARY = 'dictionary/standard.yaml';

/** What `ddlModel` builds a model from. */
export interface DdlModelParts {
  /** The model id of the manifest (`m`). */
  id?: string;
  /** The model folder (`''`). */
  dir?: string;
  /** No manifest at all. */
  noManifest?: boolean;
  /** The manifest's `schemas`. */
  schemas?: ManifestData['schemas'];
  /** At `entities/<id>.yaml` unless given as an item. */
  entities?: readonly (EntityData | ModelItem<EntityData>)[];
  /** At `relationships/<id>.yaml`. */
  relationships?: readonly RelationshipData[];
  /** At `subtypes/<id>.yaml`. */
  subtypes?: readonly SubtypeData[];
  /** The domains of one dictionary file, `DDL_DICTIONARY`. */
  domains?: readonly unknown[];
  /** More dictionary items, after that one. */
  dictionaries?: readonly ModelItem<DictionaryData>[];
}

const isItem = (
  value: EntityData | ModelItem<EntityData>,
): value is ModelItem<EntityData> => 'data' in value && 'file' in value;

/**
 * A small hand-made model for the DDL tests, frozen all the way down: a
 * manifest `m` (unless `noManifest`), the entities, links and domains
 * given, each at the file its kind lives in.
 */
export function ddlModel(parts: DdlModelParts = {}): Model {
  const dir = parts.dir ?? '';
  const at = (file: string) => (dir === '' ? file : `${dir}/${file}`);
  const dictionaries: ModelItem<DictionaryData>[] = [];
  if (parts.domains !== undefined) {
    dictionaries.push({
      file: at(DDL_DICTIONARY),
      data: { domains: [...parts.domains] } as DictionaryData,
    });
  }
  for (const item of parts.dictionaries ?? []) dictionaries.push(item);
  const manifest: ManifestData = {
    formatVersion: '0.1',
    id: parts.id ?? 'm',
    name: 'M',
  };
  if (parts.schemas !== undefined) manifest.schemas = parts.schemas;
  if (dictionaries.length > 0) manifest.dictionaries = ['dictionary'];
  const model: Model = {
    dir,
    entities: (parts.entities ?? []).map((entity) =>
      isItem(entity)
        ? entity
        : { file: at(`entities/${entity.id}.yaml`), data: entity },
    ),
    relationships: (parts.relationships ?? []).map((data) => ({
      file: at(`relationships/${data.id}.yaml`),
      data,
    })),
    subtypes: (parts.subtypes ?? []).map((data) => ({
      file: at(`subtypes/${data.id}.yaml`),
      data,
    })),
    subjectAreas: [],
    layouts: [],
    dictionaries,
  };
  if (!parts.noManifest)
    model.manifest = { file: at('model.yaml'), data: manifest };
  return deepFreeze(model);
}

/** An attribute whose name and physical name are its id. */
export const column = (
  id: string,
  extra: Partial<AttributeData> = {},
): AttributeData => ({ id, name: id, physical: { name: id }, ...extra });

/** An attribute of logical type `type`, named as `column` names it. */
export const typed = (
  id: string,
  type: DataType,
  extra: Partial<AttributeData> = {},
): AttributeData => column(id, { type, ...extra });

/** An entity whose name and physical name are its id. */
export const table = (
  id: string,
  attributes: AttributeData[],
  extra: Partial<EntityData> = {},
): EntityData => ({
  id,
  name: id,
  physical: { name: id },
  attributes,
  ...extra,
});

/** A primary key `pk` on `attributes`. */
export const primaryKey = (...attributes: string[]): EntityData['keys'] => [
  { id: 'pk', kind: 'primary', attributes },
];

/** A non-identifying relationship from `parent` to `child`. */
export const relationship = (
  id: string,
  parent: string,
  child: string,
  extra: Partial<RelationshipData> = {},
): RelationshipData => ({
  id,
  kind: 'non-identifying',
  parent,
  child,
  ...extra,
});

/** `migratedFrom` of one link and one parent attribute. */
export const migratedFrom = (
  relationshipId: string,
  attribute: string,
): AttributeData['migratedFrom'] => [
  { relationship: relationshipId, attribute },
];

const QUOTES: Readonly<Record<string, string>> = {
  postgresql: '"',
  mysql: '`',
};

/**
 * The type written on the line of column `name` in `text` (a built-in
 * dialect's): what follows the quoted name up to `NOT NULL`, `DEFAULT`,
 * `COMMENT`, the comma or the end of the line. `undefined` when no line
 * holds that column. Reads the text, not the dialect's code.
 */
export function columnType(
  text: string,
  dialect: 'postgresql' | 'mysql',
  name: string,
): string | undefined {
  const quote = QUOTES[dialect]!;
  const start = `  ${quote}${name}${quote} `;
  const line = text.split('\n').find((one) => one.startsWith(start));
  if (line === undefined) return undefined;
  const rest = line.slice(start.length);
  const ends = [' NOT NULL', ' DEFAULT ', ' COMMENT ']
    .map((end) => rest.indexOf(end))
    .filter((at) => at !== -1);
  const cut = Math.min(rest.length, ...ends);
  const type = rest.slice(0, cut);
  return type.endsWith(',') ? type.slice(0, -1) : type;
}
