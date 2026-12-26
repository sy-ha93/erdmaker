import type { ReadonlyModel } from '@erdmaker/core';
import { tabDraws, tabMembers, type SchemaFilter } from '../view/filter';
import { fitsNames } from '../view/names';
import { relationshipOf } from '../view/relationship-edit';
import { areasInTreeOrder } from '../view/tree';
import type { Names, TabDisplay } from './memory';
import { own, withOwn } from './own';
import { ALL_TAB, isTab, layoutDisplay, tabDisplay } from './tabs';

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
  /** The chosen relationship (F11): never with a chosen entity. */
  relationship: string | null;
  zoom: number;
  focus: Focus | null;
  /** False: the outside boxes are hidden, so a tab that has the entity as one does not show it. */
  outside?: boolean;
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
    (view.outside === false
      ? tabMembers(model, tab, tabNames(tab), undefined).boxes.has(entity)
      : tabDraws(model, tab, tabNames(tab), undefined, entity));
  let tab: string;
  if (has(options.tab)) tab = options.tab;
  else if (has(view.activeTab)) tab = view.activeTab;
  else {
    tab =
      areasInTreeOrder(model).find((area) => area.entities.includes(entity))
        ?.id ?? ALL_TAB;
  }

  const names = tabNames(tab);
  const selection: RevealView['selection'] =
    options.attribute === undefined
      ? { entity }
      : { entity, attribute: options.attribute };
  return {
    ...shownIn(model, view, tab, names, (filter) =>
      tabDraws(model, tab, names, filter, entity),
    ),
    selection,
    relationship: null,
    zoom: view.zoom,
    focus: focusOn(view, entity, options.fromAddress === true),
  };
}

/** The view with `tab` open under `names`, and no filter when it hides what is shown. */
function shownIn(
  model: ReadonlyModel,
  view: RevealView,
  tab: string,
  names: Names,
  draws: (filter: SchemaFilter) => boolean,
) {
  const override = own(view.display, tab);
  const before = tabDisplay(model, tab, override);
  return {
    tabs: view.tabs.includes(tab) ? view.tabs : [...view.tabs, tab],
    activeTab: tab,
    // A turn of the names is this window's only: it is never saved (F10 FR-12).
    display:
      names === before.names
        ? view.display
        : turned(view.display, tab, {
            ...override,
            // The layout's own value is no choice of this browser (as the segments).
            names:
              layoutDisplay(model, tab).names === names ? undefined : names,
          }),
    names,
    level: before.level,
    schemaFilter: draws(view.schemaFilter) ? view.schemaFilter : undefined,
  };
}

function turned(
  display: Record<string, TabDisplay>,
  tab: string,
  { names, level }: { names?: Names; level?: TabDisplay['level'] },
): Record<string, TabDisplay> {
  const override: TabDisplay = {
    ...(names === undefined ? {} : { names }),
    ...(level === undefined ? {} : { level }),
  };
  if (Object.keys(override).length > 0) return withOwn(display, tab, override);
  const kept = { ...display };
  delete kept[tab];
  return kept;
}

const focusOn = (
  view: RevealView,
  entity: string,
  fromAddress = false,
): Focus => ({
  entity,
  zoom: fromAddress ? 1 : Math.max(view.zoom, 0.5),
  seq: (view.focus?.seq ?? 0) + 1,
});

/**
 * Whether the tab draws the relationship's line: both ends drawn, not both
 * outside boxes (as `buildView`).
 */
export function drawsLine(
  model: ReadonlyModel,
  tab: string,
  names: Names,
  filter: SchemaFilter,
  id: string,
): boolean {
  const data = relationshipOf(model, id);
  if (data === undefined || !fitsNames(data.scope, names)) return false;
  const { boxes, ghosts } = tabMembers(model, tab, names, filter);
  const drawn = (entity: string) => boxes.has(entity) || ghosts.has(entity);
  return (
    drawn(data.parent) &&
    drawn(data.child) &&
    (boxes.has(data.parent) || boxes.has(data.child))
  );
}

/**
 * Reveals a relationship (F11): the open tab if it can draw its line, else
 * the first area that does, else the whole model; names turned and filter
 * let go as for an entity; chosen, and one of its ends centered.
 * `undefined` when no tab can draw it (an end is missing).
 */
export function revealRelationship(
  model: ReadonlyModel,
  view: RevealView,
  id: string,
): RevealView | undefined {
  const data = relationshipOf(model, id);
  if (data === undefined) return undefined;
  const tabs = [
    ...(view.activeTab === null ? [] : [view.activeTab]),
    ...areasInTreeOrder(model).map((area) => area.id),
    ALL_TAB,
  ];
  for (const tab of tabs) {
    if (!isTab(model, tab)) continue;
    const now = tabDisplay(model, tab, own(view.display, tab)).names;
    const other: Names = now === 'logical' ? 'physical' : 'logical';
    const names = [now, other].find((each) =>
      drawsLine(model, tab, each, undefined, id),
    );
    if (names === undefined) continue;
    const { boxes } = tabMembers(model, tab, names, undefined);
    return {
      ...shownIn(model, view, tab, names, (filter) =>
        drawsLine(model, tab, names, filter, id),
      ),
      selection: null,
      relationship: id,
      zoom: view.zoom,
      focus: focusOn(view, boxes.has(data.child) ? data.child : data.parent),
    };
  }
  return undefined;
}

/** The chosen relationship kept while the open tab still draws its line. */
export function keptRelationship(
  model: ReadonlyModel | undefined,
  view: Pick<
    RevealView,
    'activeTab' | 'names' | 'schemaFilter' | 'relationship'
  >,
): string | null {
  const { relationship, activeTab, names, schemaFilter } = view;
  return relationship !== null &&
    model !== undefined &&
    activeTab !== null &&
    drawsLine(model, activeTab, names, schemaFilter, relationship)
    ? relationship
    : null;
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
