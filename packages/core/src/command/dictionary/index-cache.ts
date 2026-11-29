import { field, listed } from '../../validate/plain.js';
import { buildIndex, type DictionaryIndex } from './dictionary-index.js';

/**
 * One step of the chain of weak maps (plan decision 3): the next item of a
 * list leads to the next step, and the index of the list that ends here.
 */
interface Step {
  readonly next: WeakMap<object, Step>;
  index?: DictionaryIndex;
}

const roots = new WeakMap<object, Step>();
let empty: DictionaryIndex | undefined;

/**
 * The index of `model`'s dictionary items (FR-03): built once while the
 * list of item objects is the same, in the same order, and kept while
 * every item of that list is alive. The way to an index goes through each
 * item of its list as a weak key, so two models that share their first
 * items never share an index unless their lists are the same, and the
 * module holds nothing strongly. A list with a value that is not an object
 * (a hand-made model) is indexed each time. Calls `buildIndex` through its
 * module, so a test can replace it (AC-10).
 */
export function indexOf(model: unknown): DictionaryIndex {
  const items = listed(field(model, 'dictionaries'));
  if (items.length === 0) {
    empty ??= Object.freeze(buildIndex(items));
    return empty;
  }
  let map = roots;
  let step: Step | undefined;
  for (const item of items) {
    if (typeof item !== 'object' || item === null) return buildIndex(items);
    step = map.get(item);
    if (!step) {
      step = { next: new WeakMap() };
      map.set(item, step);
    }
    map = step.next;
  }
  step!.index ??= buildIndex(items);
  return step!.index;
}
