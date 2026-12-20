import type { ReadonlyModel } from '@erdmaker/core';
import { tabDraws, type SchemaFilter } from '../view/filter';
import { areasInTreeOrder } from '../view/tree';
import type { Names, TabDisplay } from './memory';
import { own, withOwn } from './own';
import { ALL_TAB, isTab, tabDisplay } from './tabs';

/** What the canvas is asked to center on, and at which zoom (FR-14 4번; stage 7 takes it). */
export interface Focus {
  entity: string;
  zoom: number;
  /** Rises with each request, so the same entity asked twice is two requests. */
  seq: number;
}

/** The part of the state a reveal reads and writes. */
export interface RevealView {
  tabs: string[];
  activeTab: string | null;
  /** The window's overrides by tab (F10 FR-12). */
  display: Record<string, TabDisplay>;
  names: Names;
  level: Required<TabDisplay>['level'];
  schemaFilter: SchemaFilter;
  selection: { entity: string; attribute?: string } | null;
  zoom: number;
  focus: Focus | null;
}

export interface RevealOptions {
  /** The given tab: the address's, or an area link's (FR-14 1번). */
  tab?: string;
  attribute?: string;
  /** From the address: zoom 1 (FR-09); else `max(zoom, 0.5)`. */
  fromAddress?: boolean;
}

/** The names the tab shows the entity with (FR-14 2번): one-sided entities turn it their way. */
function namesFor(scope: string | undefined, names: Names): Names {
  if (scope === 'physical') return 'physical';
  if (scope === 'logical') return 'logical';
  return names;
}

/**
 * Reveals entity `entity` (FR-14 드러내기, decision 29): picks the tab,
 * turns its names to the entity's side, lets go of a filter that hides it,
 * selects it and asks the canvas to center on it. `undefined` when the model
 * has no such entity.
 */
export function reveal(
  model: ReadonlyModel,
  view: RevealView,
  entity: string,
  options: RevealOptions = {},
): RevealView | undefined {
  const target = model.entities.find((item) => item.data.id === entity)?.data;
  if (target === undefined) return undefined;
  const tabNames = (tab: string) =>
    namesFor(
      target.scope,
      tabDisplay(model, tab, own(view.display, tab)).names,
    );
  // "가진다": a box or a ghost of the tab, the filter aside, the names turned (1번).
  const has = (tab: string | null | undefined): tab is string =>
    tab !== null &&
    tab !== undefined &&
    isTab(model, tab) &&
    tabDraws(model, tab, tabNames(tab), undefined, entity);
  let tab: string;
  if (has(options.tab)) tab = options.tab;
  else if (has(view.activeTab)) tab = view.activeTab;
  else {
    tab =
      areasInTreeOrder(model).find((area) => area.entities.includes(entity))
        ?.id ?? ALL_TAB;
  }

  const names = tabNames(tab);
  const override = own(view.display, tab);
  const before = tabDisplay(model, tab, override);
  const shown = { ...before, names };
  // A turn of the names is this window's only: it is never saved (F10 FR-12).
  const display =
    names === before.names
      ? view.display
      : withOwn<TabDisplay>(view.display, tab, { ...override, names });
  const schemaFilter =
    view.schemaFilter !== undefined &&
    !tabDraws(model, tab, names, view.schemaFilter, entity)
      ? undefined
      : view.schemaFilter;
  const selection: RevealView['selection'] =
    options.attribute === undefined
      ? { entity }
      : { entity, attribute: options.attribute };
  return {
    tabs: view.tabs.includes(tab) ? view.tabs : [...view.tabs, tab],
    activeTab: tab,
    display,
    names: shown.names,
    level: shown.level,
    schemaFilter,
    selection,
    zoom: view.zoom,
    focus: {
      entity,
      zoom: options.fromAddress === true ? 1 : Math.max(view.zoom, 0.5),
      seq: (view.focus?.seq ?? 0) + 1,
    },
  };
}

/**
 * The selection kept when the open tab, its names or the filter change: an
 * entity the open tab no longer draws is let go (FR-12 "선택").
 */
export function keptSelection(
  model: ReadonlyModel | undefined,
  view: Pick<RevealView, 'activeTab' | 'names' | 'schemaFilter' | 'selection'>,
): RevealView['selection'] {
  const { selection, activeTab } = view;
  if (selection === null || model === undefined || activeTab === null) {
    return null;
  }
  return tabDraws(
    model,
    activeTab,
    view.names,
    view.schemaFilter,
    selection.entity,
  )
    ? selection
    : null;
}
