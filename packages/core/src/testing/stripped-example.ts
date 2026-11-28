import type {
  EntityData,
  KeyData,
  Model,
  ModelItem,
  ReadonlyModel,
} from '../model/types.js';
import { exampleModel } from './editing.js';

/**
 * The stripped example (F04 spec section 6, plan decision 5): the example
 * without its 11 relationship files and its subtype file, each entity
 * without the attributes that have `migratedFrom`, their ids taken out of
 * the keys, a key left with none removed, and `keys` removed when it is
 * left empty. New data; `model` is not changed.
 */
export function stripped(model: ReadonlyModel): Model {
  const entities: ModelItem<EntityData>[] = [];
  for (const item of model.entities) {
    const data = item.data as EntityData;
    const gone = new Set<string>();
    const attributes = [];
    for (const attribute of data.attributes) {
      if (attribute.migratedFrom) gone.add(attribute.id);
      else attributes.push(attribute);
    }
    const keys: KeyData[] = [];
    for (const key of data.keys ?? []) {
      const held = key.attributes.filter((id) => !gone.has(id));
      if (held.length > 0) keys.push({ ...key, attributes: held });
    }
    const next: EntityData = { ...data, attributes };
    if (keys.length > 0) next.keys = keys;
    else delete next.keys;
    entities.push({ file: item.file, data: next });
  }
  return {
    ...(model as Model),
    entities,
    relationships: [],
    subtypes: [],
  };
}

/** The stripped example, read fresh. */
export const strippedExample = async (): Promise<Model> =>
  stripped(await exampleModel());
