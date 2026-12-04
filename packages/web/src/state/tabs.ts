import type { ReadonlyModel } from '@erdmaker/core';
import { areasInTreeOrder } from '../view/tree';
import type { TabDisplay } from './memory';

/** The tab of the whole model in the state, the memory and `view()` (P-04). */
export const ALL_TAB = '*';

/**
 * A tab's names and level before the user changes them: its layout's
 * `display` (`both` shows logical names, spec 8장), else logical and
 * attribute (decision 17). The whole model's layout has no `subjectArea`.
 */
export function layoutDisplay(
  model: ReadonlyModel | undefined,
  tab: string,
): Required<TabDisplay> {
  const layout = model?.layouts.find((item) =>
    tab === ALL_TAB
      ? item.data.subjectArea === undefined
      : item.data.subjectArea === tab,
  );
  const display = layout?.data.display;
  return {
    names: display?.names === 'physical' ? 'physical' : 'logical',
    level: display?.level ?? 'attribute',
  };
}

/** A model's label in the model list: its name once read, else its folder (decision 12). */
export const modelLabel = (model: { dir: string; name?: string }): string =>
  model.name ?? (model.dir === '' ? '.' : model.dir);

/** The tab shown when nothing is remembered: the tree's first area, else the whole model (FR-08). */
export function defaultTab(model: ReadonlyModel): string {
  return areasInTreeOrder(model)[0]?.id ?? ALL_TAB;
}

/** Whether `tab` is a tab of the model: the whole model or one of its areas. */
export const isTab = (model: ReadonlyModel, tab: string): boolean =>
  tab === ALL_TAB || model.subjectAreas.some((area) => area.data.id === tab);
