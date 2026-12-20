import type { ReadonlyModel } from '@erdmaker/core';
import { layoutOf } from '../view/boxes';
import { areasInTreeOrder } from '../view/tree';
import type { TabDisplay } from './memory';

/** The tab of the whole model in the state, the memory and `view()` (P-04). */
export const ALL_TAB = '*';

/**
 * A tab's names and level from its layout's `display` (`both` shows logical
 * names, spec 8장), else logical and attribute (decision 17, F10 FR-12).
 */
export function layoutDisplay(
  model: ReadonlyModel | undefined,
  tab: string,
): Required<TabDisplay> {
  const display =
    model === undefined ? undefined : layoutOf(model, tab)?.display;
  return {
    names: display?.names === 'physical' ? 'physical' : 'logical',
    level: display?.level ?? 'attribute',
  };
}

/** A tab's names and level: the layout's, then this window's override over it (F10 FR-12). */
export function tabDisplay(
  model: ReadonlyModel | undefined,
  tab: string,
  override: TabDisplay | undefined,
): Required<TabDisplay> {
  return { ...layoutDisplay(model, tab), ...override };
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
