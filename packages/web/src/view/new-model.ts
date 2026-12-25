import { slugify, type ReadonlyModel } from '@erdmaker/core';

/** An empty model named `name`, for `dbms` when one is chosen: what `model.yaml` alone holds. */
export function newModel(name: string, dbms: string): ReadonlyModel {
  const given = name.trim();
  return {
    dir: '',
    manifest: {
      file: 'model.yaml',
      data: {
        formatVersion: '0.1',
        id: slugify(given) || 'model',
        name: given,
        ...(dbms === '' ? {} : { targets: [{ dbms }] }),
      },
    },
    entities: [],
    relationships: [],
    subtypes: [],
    subjectAreas: [],
    layouts: [],
    dictionaries: [],
  };
}
