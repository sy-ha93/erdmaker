import type { AppState } from '../state/store';
import { ALL_TAB } from '../state/tabs';

/** A model's label in the model list: its name once read, else its folder (decision 12). */
export const modelLabel = (model: { dir: string; name?: string }): string =>
  model.name ?? (model.dir === '' ? '.' : model.dir);

/** The label of the model on screen. */
export function currentModelLabel(state: AppState): string {
  const dir = state.model;
  if (dir === null) return '';
  return modelLabel(state.models.find((model) => model.dir === dir) ?? { dir });
}

/** A tab's label: the area's name, or "전체". */
export function tabLabel(state: AppState, tab: string): string {
  if (tab === ALL_TAB) return '전체';
  return (
    state.loaded?.model.subjectAreas.find((area) => area.data.id === tab)?.data
      .name ?? tab
  );
}
