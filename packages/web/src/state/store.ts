import { createStore, type StoreApi } from 'zustand/vanilla';
import {
  isSupported,
  requestReadAccess,
  type HostWindow,
  type ReadAccess,
} from '../fs/open';
import type { WatchKind } from '../fs/watch';

/** Which screen the app is on (FR-08). */
export type Status =
  'unsupported' | 'start' | 'loading' | 'no-model' | 'ready' | 'model-error';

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

/** The app's state: what appendix F's `state()` sums up, and the start screen's. */
export interface AppState {
  status: Status;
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
  watch: WatchKind;
  generation: { folder: number; model: number };
  revision: number;
  reloads: number;
  issues: { errors: number; warnings: number };
  notices: string[];
  remembered: RememberedPicked | null;
  /** A drag with files is over the window. */
  dragging: boolean;

  /**
   * Asks for read permission on the remembered folder and opens it when
   * granted. The request leaves before any await, so the click that calls
   * this keeps its user activation (FR-03, AC-09).
   */
  reopenRemembered(): Promise<void>;
  setDragging(dragging: boolean): void;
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
}

export function createAppStore(deps: AppStoreDeps): AppStore {
  const files = deps.files ?? { isSupported, requestReadAccess };
  const onFolderGranted = deps.onFolderGranted ?? (() => undefined);
  return createStore<AppState>()((set, get) => ({
    status: files.isSupported(deps.win) ? 'start' : 'unsupported',
    folder: null,
    models: [],
    model: null,
    tabs: [],
    activeTab: null,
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
    remembered: null,
    dragging: false,

    async reopenRemembered() {
      const remembered = get().remembered;
      if (remembered === null) return;
      const access = await files.requestReadAccess(remembered.handle);
      if (access === 'granted') {
        onFolderGranted(remembered.handle);
      } else if (access === 'denied' && get().remembered === remembered) {
        set({ remembered: { ...remembered, access: 'denied' } });
      }
    },

    setDragging(dragging) {
      if (get().dragging !== dragging) set({ dragging });
    },
  }));
}
