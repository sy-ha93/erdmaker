import type { Model, ModelItem } from '../../model/types.js';
import { Random } from '../generate.js';

/** `list` in an order the seeded `random` picks (Fisher-Yates). */
function shuffled<T>(list: readonly T[], random: Random): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = random.int(0, i);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * A deep copy of `value` whose every object has its keys in reverse order.
 * Arrays keep their order. Walks with a stack, not by recursion.
 */
function reversedKeys<T>(value: T): T {
  const copy = (one: unknown): unknown =>
    Array.isArray(one)
      ? [...(one as unknown[])]
      : typeof one === 'object' && one !== null
        ? Object.fromEntries(Object.entries(one).reverse())
        : one;
  const root = copy(value);
  const stack: unknown[] = [root];
  while (stack.length > 0) {
    const next = stack.pop() as Record<string, unknown> | unknown[];
    if (typeof next !== 'object' || next === null) continue;
    const keys = Array.isArray(next)
      ? next.map((_, i) => i)
      : Object.keys(next);
    for (const key of keys) {
      const holder = next as Record<string | number, unknown>;
      const child = copy(holder[key]);
      holder[key] = child;
      if (typeof child === 'object' && child !== null) stack.push(child);
    }
  }
  return root as T;
}

/** The item at another file of the same folder, so the item keeps its kind. */
function moved<T>(item: ModelItem<T>, n: number): ModelItem<T> {
  const at = item.file.lastIndexOf('/');
  return {
    ...item,
    file: `${item.file.slice(0, at + 1)}moved-${n}-${item.file.slice(at + 1)}`,
  };
}

/**
 * The model with what FR-10 says must not change the text: the items of
 * `entities`, `relationships`, `subtypes` and `dictionaries` and the
 * members of each subtype in an order `seed` picks, the keys of every
 * object reversed (the manifest's too, its `schemas` entries included),
 * the `domains` of each dictionary reversed, each item at another file,
 * and `dir` and every file under the folder `shuffled-<seed>`.
 */
export function shuffleModel(model: Model, seed: number): Model {
  const random = new Random(seed);
  // One prefix on every path keeps where the files are from each other.
  const prefix = `shuffled-${seed}`;
  const dir = model.dir === '' ? prefix : `${prefix}/${model.dir}`;
  const at = <T>(item: ModelItem<T>): ModelItem<T> => ({
    ...item,
    file: `${prefix}/${item.file}`,
  });
  const items = <T>(list: readonly ModelItem<T>[]): ModelItem<T>[] =>
    shuffled(list, random).map((item, n) => at(moved(reversedKeys(item), n)));
  const subtypes = items(model.subtypes).map((item) => ({
    ...item,
    data: { ...item.data, members: shuffled(item.data.members, random) },
  }));
  const dictionaries = items(model.dictionaries).map((item) =>
    item.data.domains === undefined
      ? item
      : {
          ...item,
          data: { ...item.data, domains: [...item.data.domains].reverse() },
        },
  );
  const out: Model = {
    ...model,
    dir,
    entities: items(model.entities),
    relationships: items(model.relationships),
    subtypes,
    dictionaries,
  };
  if (model.manifest !== undefined)
    out.manifest = at(reversedKeys(model.manifest));
  return out;
}
