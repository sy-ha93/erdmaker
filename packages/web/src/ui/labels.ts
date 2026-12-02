import type { AppState } from '../state/store';
import { ALL_TAB, modelLabel } from '../state/tabs';

export { modelLabel };

/** The label of the model on screen. */
export function currentModelLabel(state: AppState): string {
  const dir = state.model;
  if (dir === null) return '';
  return modelLabel(state.models.find((model) => model.dir === dir) ?? { dir });
}

/** A tab's label: the area's name, or "전체". */
export function tabLabel(state: Pick<AppState, 'loaded'>, tab: string): string {
  if (tab === ALL_TAB) return '전체';
  return (
    state.loaded?.model.subjectAreas.find((area) => area.data.id === tab)?.data
      .name ?? tab
  );
}

/** A tab's `data-testid` in the tab bar: `tab-all`, or `tab-area-<id>` (P-04, appendix D). */
export const tabTestId = (tab: string): string =>
  tab === ALL_TAB ? 'tab-all' : `tab-area-${tab}`;
