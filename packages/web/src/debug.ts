import type { Issue, ReadonlyModel } from '@erdmaker/core';
import type { Controller } from './state/controller';
import type { AppState } from './state/store';
import { buildView, publicView } from './view/view';

/** Appendix F's `state()`. */
export interface ErdState {
  status: AppState['status'];
  folder: { kind: 'picked' | 'opfs'; name: string } | null;
  models: { dir: string; name?: string }[];
  model: string | null;
  tabs: string[];
  activeTab: string | null;
  selection: { entity: string; attribute?: string } | null;
  names: 'logical' | 'physical';
  level: 'entity' | 'key' | 'attribute';
  schemaFilter: string | null | undefined;
  zoom: number;
  tier: 'full' | 'head' | 'box';
  watch: 'observer' | 'polling' | 'off';
  generation: { folder: number; model: number };
  revision: number;
  reloads: number;
  issues: { errors: number; warnings: number };
  notices: string[];
}

/** Appendix F's `view()`: what the canvas was given for the open tab. */
export interface ErdView {
  tab: string | null;
  nodes: {
    id: string;
    kind: 'entity' | 'ghost' | 'subtype';
    x: number;
    y: number;
    width: number;
    height: number;
    title: string;
    rows: {
      id: string;
      key: '' | 'PK' | 'FK' | 'PK FK';
      name: string;
      type: string;
    }[];
  }[];
  edges: {
    id: string;
    kind: 'identifying' | 'non-identifying' | 'many-to-many' | 'subtype';
    parent: string;
    child: string;
    dashed: boolean;
    points: { x: number; y: number }[];
  }[];
}

/** `window.__erd` (FR-18, appendix F). */
export interface ErdDebug {
  readonly version: 1;
  state(): ErdState;
  model(): ReadonlyModel | null;
  issues(): readonly Issue[];
  view(): ErdView;
  whenIdle(): Promise<void>;
  openOpfsFolder(name: string): Promise<void>;
}

/** Freezes `value` and everything in it. */
function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const item of Object.values(value)) deepFreeze(item);
  }
  return value;
}

/** A frozen copy: what a caller does to it never reaches the app (FR-18). */
const frozenCopy = <T>(value: T): T => deepFreeze(structuredClone(value));

/** Appendix F's summary of the app's state. */
export function summarize(state: AppState): ErdState {
  return {
    status: state.status,
    folder: state.folder,
    models: state.models,
    model: state.model,
    tabs: state.tabs,
    activeTab: state.activeTab,
    selection: state.selection,
    names: state.names,
    level: state.level,
    schemaFilter: state.schemaFilter,
    zoom: state.zoom,
    tier: state.tier,
    watch: state.watch,
    generation: state.generation,
    revision: state.revision,
    reloads: state.reloads,
    issues: state.issues,
    notices: state.notices.map((notice) => notice.kind),
  };
}

/** Appendix F's `view()`: the open tab's nodes and lines as `src/view/` computes them. */
export function viewOf(state: AppState): ErdView {
  const model = state.loaded?.model;
  const tab = state.activeTab;
  if (model === undefined || tab === null) return { tab, nodes: [], edges: [] };
  return publicView(
    buildView(model, {
      tab,
      names: state.names,
      level: state.level,
      filter: state.schemaFilter,
    }),
  );
}

/** The `window.__erd` of the app the controller runs. */
export function createDebug(controller: Controller): ErdDebug {
  const { store } = controller;
  return Object.freeze({
    version: 1 as const,
    state: () => frozenCopy(summarize(store.getState())),
    model: () => frozenCopy(store.getState().loaded?.model ?? null),
    issues: () => frozenCopy(store.getState().loaded?.issues ?? []),
    view: () => frozenCopy(viewOf(store.getState())),
    whenIdle: () => controller.whenIdle(),
    openOpfsFolder: (name: string) => controller.openOpfsFolder(name),
  });
}

/** Puts `window.__erd` on `host` (every build. Decision 25). */
export function installDebug(host: object, controller: Controller): ErdDebug {
  const debug = createDebug(controller);
  (host as { __erd?: ErdDebug }).__erd = debug;
  return debug;
}
