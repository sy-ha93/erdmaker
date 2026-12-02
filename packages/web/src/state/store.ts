import type { Issue, ReadonlyModel } from '@erdmaker/core';
import { createStore, type StoreApi } from 'zustand/vanilla';
import {
  isSupported,
  requestReadAccess,
  type HostWindow,
  type ReadAccess,
} from '../fs/open';
import type { WatchKind } from '../fs/watch';
import type { Level, Names, TabDisplay } from './memory';
import { closeNotice, type Notice, type NoticeKind } from './notices';
import {
  keptSelection,
  reveal,
  type Focus,
  type RevealOptions,
} from './reveal';
import { own, withOwn } from './own';
import { layoutDisplay } from './tabs';

/** Which screen the app is on (FR-08). */
export type Status =
  'unsupported' | 'start' | 'loading' | 'no-model' | 'ready' | 'model-error';

export { ALL_TAB } from './tabs';

/** The right panel's width when nothing is remembered (FR-10). */
export const RIGHT_PANEL_WIDTH = 420;
/** How narrow and how wide the right panel can be dragged (FR-10). */
export const RIGHT_PANEL_MIN = 320;
export const RIGHT_PANEL_MAX = 720;

/** A right panel width kept within its bounds (P-44). */
export const clampPanelWidth = (width: number): number =>
  Math.min(RIGHT_PANEL_MAX, Math.max(RIGHT_PANEL_MIN, Math.round(width)));

/**
 * A remembered picked folder the start screen offers to open again (FR-03
 * "시작할 때"): its read permission is still to be asked (`prompt`), was
 * refused (`denied`), or the folder is gone (`missing`).
 */
export interface RememberedPicked {
  name: string;
  handle: FileSystemDirectoryHandle;
  access: 'prompt' | 'denied' | 'missing';
}

/** The model on screen: as the core read it, and its issues (FR-06). */
export interface LoadedModel {
  model: ReadonlyModel;
  issues: readonly Issue[];
}

/** What the screens ask the controller to do; nothing until it is given. */
export interface AppActions {
  /** Opens the folder picker. Call it within the click (user activation). */
  openFolder(): Promise<void>;
  openExample(): Promise<void>;
  /** Opens the first folder dropped. Call it within the drop event. */
  openDropped(items: ArrayLike<DataTransferItem>): Promise<void>;
  /** Reads another model of the opened folder (FR-06). */
  selectModel(dir: string): Promise<void>;
  /** Asks again for the lost folder and opens it (FR-07 "다시 열기"). */
  reopenLost(): Promise<void>;
  /** Reads the opened folder again, as one watch signal (P-41 "다시 읽기"). */
  reread(): Promise<void>;
}

/** The right panel's tabs (FR-15). */
export type RightTab = 'attributes' | 'issues';

/** The app's state: what appendix F's `state()` sums up, and the screens'. */
export interface AppState extends AppActions {
  status: Status;
  folder: { kind: 'picked' | 'opfs'; name: string } | null;
  models: { dir: string; name?: string }[];
  model: string | null;
  /** The model folder being read for a switch; the screen stays meanwhile. */
  switching: string | null;
  loaded: LoadedModel | null;
  tabs: string[];
  activeTab: string | null;
  /** Each open tab's names and level (decision 17). */
  display: Record<string, Required<TabDisplay>>;
  selection: { entity: string; attribute?: string } | null;
  /** The entity the canvas is asked to center on (FR-14 4번), or `null`. */
  focus: Focus | null;
  /** The search box's text (FR-11); not remembered. */
  query: string;
  rightTab: RightTab;
  /** The active tab's names and level. */
  names: Names;
  level: Level;
  schemaFilter: string | null | undefined;
  zoom: number;
  tier: 'full' | 'head' | 'box';
  /** Rises with each "화면 맞춤" asked of the canvas (FR-14). */
  fitRequest: number;
  watch: WatchKind;
  generation: { folder: number; model: number };
  revision: number;
  reloads: number;
  issues: { errors: number; warnings: number };
  notices: Notice[];
  rightPanelWidth: number;
  remembered: RememberedPicked | null;
  /** The opened folder was lost: watching stopped until it is opened again (FR-07). */
  folderLost: boolean;
  /** Only files were dropped: "폴더를 놓아 주세요" (FR-03). */
  dropRefused: boolean;
  /** Why the example could not be fetched or copied (P-15), or `null`. */
  exampleError: string | null;
  /** A drag with files is over the window. */
  dragging: boolean;

  /**
   * Asks for read permission on the remembered folder and opens it when
   * granted. The request leaves before any await, so the click that calls
   * this keeps its user activation (FR-03, AC-09).
   */
  reopenRemembered(): Promise<void>;
  setDragging(dragging: boolean): void;
  closeNotice(kind: NoticeKind): void;
  /** Opens `tab` (an area ID or `'*'`) or goes to it when open. */
  openTab(tab: string): void;
  /** Closes `tab`; the last tab is not closed (FR-12). */
  closeTab(tab: string): void;
  /** Reveals an entity: tab, names, filter, selection, centering (FR-14). */
  revealEntity(entity: string, options?: RevealOptions): void;
  setQuery(query: string): void;
  setRightTab(tab: RightTab): void;
  setNames(names: Names): void;
  setLevel(level: Level): void;
  setSchemaFilter(filter: string | null | undefined): void;
  select(selection: { entity: string; attribute?: string } | null): void;
  /** Asks the canvas to fit the open tab (the top bar's "화면 맞춤"). */
  fitView(): void;
  /** What the canvas's viewport is at (FR-14 "단계"). */
  setZoom(zoom: number, tier: AppState['tier']): void;
  /** Sets the right panel's width, kept within 320~720 (FR-10). */
  setRightPanelWidth(width: number): void;
}

export type AppStore = StoreApi<AppState>;

export interface AppStoreDeps {
  win: HostWindow;
  /** The file layer's calls the store makes; `src/fs/open.ts` by default. */
  files?: {
    isSupported(win: HostWindow): boolean;
    requestReadAccess(handle: FileSystemHandle): Promise<ReadAccess>;
  };
  /** Opens a folder whose read permission was just granted. */
  onFolderGranted?: (handle: FileSystemDirectoryHandle) => void;
  /** The controller's work; by default nothing happens. */
  actions?: Partial<AppActions>;
  /** Told when the user closes a notice. */
  onNoticeClosed?: (kind: NoticeKind) => void;
}

const nothing = () => Promise.resolve();

export function createAppStore(deps: AppStoreDeps): AppStore {
  const files = deps.files ?? { isSupported, requestReadAccess };
  const onFolderGranted = deps.onFolderGranted ?? (() => undefined);
  const actions = deps.actions ?? {};
  // A permission request under way; a second click waits for its answer.
  let reopening = false;
  return createStore<AppState>()((set, get) => {
    const setDisplay = (change: TabDisplay) => {
      const { activeTab, display } = get();
      if (activeTab === null) return;
      const next = {
        ...(own(display, activeTab) ??
          layoutDisplay(get().loaded?.model, activeTab)),
        ...change,
      };
      set({
        display: withOwn(display, activeTab, next),
        names: next.names,
        level: next.level,
      });
      keepSelection();
    };

    /** Lets go of a selection the open tab no longer draws (FR-12 "선택"). */
    const keepSelection = () => {
      const state = get();
      const selection = keptSelection(state.loaded?.model, state);
      if (selection !== state.selection) set({ selection });
    };

    return {
      status: files.isSupported(deps.win) ? 'start' : 'unsupported',
      folder: null,
      models: [],
      model: null,
      switching: null,
      loaded: null,
      tabs: [],
      activeTab: null,
      display: {},
      selection: null,
      focus: null,
      query: '',
      rightTab: 'attributes',
      names: 'logical',
      level: 'attribute',
      schemaFilter: undefined,
      zoom: 1,
      tier: 'full',
      fitRequest: 0,
      watch: 'off',
      generation: { folder: 0, model: 0 },
      revision: 0,
      reloads: 0,
      issues: { errors: 0, warnings: 0 },
      notices: [],
      rightPanelWidth: RIGHT_PANEL_WIDTH,
      remembered: null,
      folderLost: false,
      dropRefused: false,
      exampleError: null,
      dragging: false,

      openFolder: actions.openFolder ?? nothing,
      openExample: actions.openExample ?? nothing,
      openDropped: actions.openDropped ?? nothing,
      selectModel: actions.selectModel ?? nothing,
      reopenLost: actions.reopenLost ?? nothing,
      reread: actions.reread ?? nothing,

      async reopenRemembered() {
        const remembered = get().remembered;
        if (remembered === null || reopening) return;
        const folder = get().generation.folder;
        reopening = true;
        let access: ReadAccess;
        try {
          // Asked before any await: the click's activation must still hold (AC-09).
          access = await files.requestReadAccess(remembered.handle);
        } catch {
          // A request the browser refuses outright is a refusal (FR-03).
          access = 'denied';
        } finally {
          reopening = false;
        }
        // A folder chosen meanwhile is the last choice (decision 28): the answer is dropped.
        if (
          get().remembered !== remembered ||
          get().generation.folder !== folder
        ) {
          return;
        }
        if (access === 'granted') {
          onFolderGranted(remembered.handle);
        } else if (access === 'denied') {
          set({ remembered: { ...remembered, access: 'denied' } });
        }
      },

      setDragging(dragging) {
        if (get().dragging !== dragging) set({ dragging });
      },

      closeNotice(kind) {
        set({ notices: closeNotice(get().notices, kind) });
        deps.onNoticeClosed?.(kind);
      },

      openTab(tab) {
        const { tabs, display, loaded } = get();
        const shown = own(display, tab) ?? layoutDisplay(loaded?.model, tab);
        set({
          tabs: tabs.includes(tab) ? tabs : [...tabs, tab],
          activeTab: tab,
          display: withOwn(display, tab, shown),
          names: shown.names,
          level: shown.level,
        });
        keepSelection();
      },

      closeTab(tab) {
        const { tabs, activeTab, display } = get();
        const at = tabs.indexOf(tab);
        if (at < 0 || tabs.length === 1) return;
        const rest = tabs.filter((item) => item !== tab);
        const kept = { ...display };
        delete kept[tab];
        set({ tabs: rest, display: kept });
        // The left neighbour, as when a reload drops the open tab (FR-07).
        if (activeTab === tab) get().openTab(rest[Math.max(0, at - 1)]);
      },

      revealEntity(entity, options) {
        const state = get();
        const model = state.loaded?.model;
        if (model === undefined) return;
        const next = reveal(model, state, entity, options);
        if (next !== undefined) set(next);
      },

      setQuery(query) {
        set({ query });
      },

      setRightTab(rightTab) {
        set({ rightTab });
      },

      setNames: (names) => setDisplay({ names }),
      setLevel: (level) => setDisplay({ level }),

      setSchemaFilter(schemaFilter) {
        set({ schemaFilter });
        keepSelection();
      },

      select(selection) {
        set({ selection });
      },

      fitView() {
        set({ fitRequest: get().fitRequest + 1 });
      },

      setZoom(zoom, tier) {
        const state = get();
        if (state.zoom !== zoom || state.tier !== tier) set({ zoom, tier });
      },

      setRightPanelWidth(width) {
        const rightPanelWidth = clampPanelWidth(width);
        if (get().rightPanelWidth !== rightPanelWidth) set({ rightPanelWidth });
      },
    };
  });
}
