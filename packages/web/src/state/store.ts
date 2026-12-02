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

/** Which screen the app is on (FR-08). */
export type Status =
  'unsupported' | 'start' | 'loading' | 'no-model' | 'ready' | 'model-error';

/** The tab of the whole model in the state, the memory and `view()` (P-04). */
export const ALL_TAB = '*';

/** The right panel's width when nothing is remembered (FR-10). */
export const RIGHT_PANEL_WIDTH = 420;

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
}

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
  /** The active tab's names and level. */
  names: Names;
  level: Level;
  schemaFilter: string | null | undefined;
  zoom: number;
  tier: 'full' | 'head' | 'box';
  watch: WatchKind;
  generation: { folder: number; model: number };
  revision: number;
  reloads: number;
  issues: { errors: number; warnings: number };
  notices: Notice[];
  rightPanelWidth: number;
  remembered: RememberedPicked | null;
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
  setNames(names: Names): void;
  setLevel(level: Level): void;
  setSchemaFilter(filter: string | null | undefined): void;
  select(selection: { entity: string; attribute?: string } | null): void;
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
      const next = { ...display[activeTab], ...change };
      set({
        display: { ...display, [activeTab]: next },
        names: next.names,
        level: next.level,
      });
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
      names: 'logical',
      level: 'attribute',
      schemaFilter: undefined,
      zoom: 1,
      tier: 'full',
      watch: 'off',
      generation: { folder: 0, model: 0 },
      revision: 0,
      reloads: 0,
      issues: { errors: 0, warnings: 0 },
      notices: [],
      rightPanelWidth: RIGHT_PANEL_WIDTH,
      remembered: null,
      dropRefused: false,
      exampleError: null,
      dragging: false,

      openFolder: actions.openFolder ?? nothing,
      openExample: actions.openExample ?? nothing,
      openDropped: actions.openDropped ?? nothing,
      selectModel: actions.selectModel ?? nothing,
      reopenLost: actions.reopenLost ?? nothing,

      async reopenRemembered() {
        const remembered = get().remembered;
        if (remembered === null || reopening) return;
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
        if (access === 'granted') {
          onFolderGranted(remembered.handle);
        } else if (access === 'denied' && get().remembered === remembered) {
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
        const shown = display[tab] ?? layoutDisplay(loaded?.model, tab);
        set({
          tabs: tabs.includes(tab) ? tabs : [...tabs, tab],
          activeTab: tab,
          display: { ...display, [tab]: shown },
          names: shown.names,
          level: shown.level,
        });
      },

      setNames: (names) => setDisplay({ names }),
      setLevel: (level) => setDisplay({ level }),

      setSchemaFilter(schemaFilter) {
        set({ schemaFilter });
      },

      select(selection) {
        set({ selection });
      },
    };
  });
}
