import type { ModelCounts, ReadonlyModel } from '@erdmaker/core';

// The counts of `validateProject` (`ModelCounts`), made again here because
// the core does not export its `countModel` (plan chapter 2).

const length = (list: unknown): number =>
  Array.isArray(list) ? list.length : 0;

/** What a model holds: its items, and the dictionary entries of all its files. */
export function countModel(model: ReadonlyModel): ModelCounts {
  const counts: ModelCounts = {
    entities: model.entities.length,
    relationships: model.relationships.length,
    subtypes: model.subtypes.length,
    subjectAreas: model.subjectAreas.length,
    layouts: model.layouts.length,
    words: 0,
    terms: 0,
    domains: 0,
  };
  for (const { data } of model.dictionaries) {
    counts.words += length(data.words);
    counts.terms += length(data.terms);
    counts.domains += length(data.domains);
  }
  return counts;
}
