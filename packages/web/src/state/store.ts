import type { DictionaryKind } from '../view/dictionary';
import type {
  Command,
  FolderMergePlan,
  FolderMergeResult,
  Issue,
  ReadonlyModel,
} from '@erdmaker/core';
import { createStore, type StoreApi } from 'zustand/vanilla';
import {
  isSupported,
  requestReadAccess,
  type HostWindow,
  type ReadAccess,
} from '../fs/open';
import type { CreateResult } from './create';
import type { GitVersions } from '../fs/git';
import type { WatchKind } from '../fs/watch';
import { shownModel } from '../view/compare';
import {
  NOT_EDITABLE_MESSAGE,
  type ConflictChoice,
  type Dialog,
  type UnsavedChoice,
  type EditOrigin,
  type EditResult,
  type EditState,
  type Toast,
} from './edit';
import type { Level, Names, TabDisplay } from './memory';
import { closeNotice, type Notice, type NoticeKind } from './notices';
import {
  keptRelationship,
  keptSelection,
  reveal,
  revealRelationship,
  type Focus,
  type RevealOptions,
} from './reveal';
import { own, withOwn } from './own';
import type {
  MergeOpened,
  MergePlanned,
  MergeSession,
  MergeWritten,
  StoppedInfo,
} from './stopped-merge';
import { ALL_TAB, layoutDisplay, tabDisplay } from './tabs';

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

/** The left panel's width (FR-10, Design System). */
export const LEFT_PANEL_WIDTH = 300;
/** The narrowest the canvas region gets beside the panels (F10 단계 4 리뷰 3회차). */
export const CANVAS_MIN_WIDTH = 360;
/** The right panel's left border, outside its width (`.right-panel`). */
const RIGHT_PANEL_BORDER = 1;

/**
 * The widest the right panel is drawn in a window `windowWidth` wide: 720,
 * or less so the canvas keeps `CANVAS_MIN_WIDTH` beside the left panel and
 * the right one's border, but never under 320. The
 * remembered width is not changed by it; it is cut when drawn (P-44).
 */
export const rightPanelMaxFor = (windowWidth: number): number =>
  Math.max(
    RIGHT_PANEL_MIN,
    Math.min(
      RIGHT_PANEL_MAX,
      Math.floor(windowWidth) -
        LEFT_PANEL_WIDTH -
        CANVAS_MIN_WIDTH -
        RIGHT_PANEL_BORDER,
    ),
  );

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
  /**
   * Asks for an empty folder, writes `model` in it and opens it (ddl-screen
   * FR-03). Call it within the click (user activation).
   */
  createModel(model: ReadonlyModel): Promise<CreateResult>;
  /** Opens the first folder dropped. Call it within the drop event. */
  openDropped(items: ArrayLike<DataTransferItem>): Promise<void>;
  /** Reads another model of the opened folder (FR-06). */
  selectModel(dir: string): Promise<void>;
  /** Asks again for the lost folder and opens it (FR-07 "다시 열기"). */
  reopenLost(): Promise<void>;
  /** Reads the opened folder again, as one watch signal (P-41 "다시 읽기"). */
  reread(): Promise<void>;
  /**
   * Runs a command on the model (F10 FR-04). Call it within the user's
   * action: a write permission still to be asked leaves before any await.
   * Settles once the command ran and the state changed, not the write.
   */
  execute(command: unknown, origin?: EditOrigin): Promise<EditResult>;
  /** Undoes the last command, the same way (F10 FR-08). */
  undo(origin?: EditOrigin): Promise<EditResult>;
  /** Redoes the last undone command, the same way (F10 FR-08). */
  redo(origin?: EditOrigin): Promise<EditResult>;
  /** "다시 시도" after a failed write; asks for a lost write permission within the click (F10 FR-05). */
  retrySave(): Promise<void>;
  /** The conflict dialog's choice: "밖의 것 받기" or "내 편집으로 덮어쓰기" (F10 FR-07). */
  resolveConflict(choice: ConflictChoice): void;
  /** The `dialog-unsaved` choice of a switch: "버리고 옮기기" or "취소" (F10 FR-06). */
  resolveUnsaved(choice: UnsavedChoice): void;
  /** Closes the toast (F10 FR-16). */
  closeToast(): void;
  /**
   * Shows a refusal the screen found itself as the toast (F10 FR-04: a
   * draft whose target an outside change, an undo or MCP took away).
   */
  refuse(message: string): void;
  /** Shows what an edit did besides, as the toast. */
  tell(message: string): void;
  setOutside(outside: boolean): void;
  /** Reads the repository's branches and tags (F14). */
  readVersions(): Promise<void>;
  /** Compares the open model with the version `ref`, called `name` (F14). */
  compareWith(ref: string, name: string): Promise<void>;
  /** Looks at the changeset files again (F14); quiet when nothing changed. */
  refreshChangesets(): Promise<void>;
  /**
   * Runs the changeset as one edit and removes its file once the model is
   * written (F14). `text` is what the person saw: another text is refused.
   */
  acceptChangeset(id: string, text: string): Promise<void>;
  /**
   * Reads the merge Git stopped in, from `start` when there are several to
   * start from (merge-screen FR-02). Never rejects.
   */
  openMerge(start?: string): Promise<MergeOpened>;
  /** What writing `merged` would do to the folder. */
  planMerge(
    session: MergeSession,
    merged: FolderMergeResult,
  ): Promise<MergePlanned>;
  /**
   * Writes `merged` when that still does what `shown` says. Call it within
   * the click: it may ask for the write permission.
   */
  writeMerge(
    session: MergeSession,
    merged: FolderMergeResult,
    shown: FolderMergePlan,
  ): Promise<MergeWritten>;

  /** Removes the changeset's file, the text being the one seen (F14). */
  rejectChangeset(id: string, text: string): Promise<void>;
}

/** The right panel's tabs (FR-15). */
export type RightTab = 'attributes' | 'issues' | 'chat';

/** The left panel's tabs (F13). */
export type LeftTab = 'model' | 'dictionary' | 'changes';

/**
 * What the canvas compares (F14): the open model with an earlier version of
 * it, or with what a changeset would make of it.
 */
export type Compare =
  | { kind: 'version'; name: string; before: ReadonlyModel }
  | { kind: 'changeset'; id: string };

/** A changeset file as read. */
export interface ChangesetFile {
  id: string;
  text: string;
}

/**
 * The dictionary's list and what stands in the canvas's place: an item by its
 * ID, a new one with the name it starts from, or nothing (F13).
 */
export interface DictionaryView {
  kind: DictionaryKind;
  item: { id: string } | { create: string } | null;
}

/** What the new entity form gives the command maker (F10 FR-09, appendix C.1). */
export interface NewEntityFields {
  id: string;
  name: string;
  /** Blank: no physical name. */
  physicalName: string;
}

/**
 * The open new entity form (F10 FR-09): `make` turns its fields into the
 * create command when 만들기 is pressed (the opener knows the tab, the
 * place and the grid).
 */
export interface NewEntityRequest {
  make(fields: NewEntityFields): Command;
}

/**
 * A relationship to make, or one to change to `kind` (`id` given), that
 * needs rolenames first (F11).
 */
export interface Relating {
  parent: string;
  child: string;
  kind: 'identifying' | 'non-identifying';
  id?: string;
  /** The parent attribute of `id` whose merged child attribute gets one of its own. */
  split?: string;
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
  /**
   * What this browser shows of a tab's names and level, by tab: remembered
   * for the model, never written to its files but by `saveDisplay`. A tab
   * shows its layout's `display` under its override (`tabDisplay`).
   * docs/specs/view-settings.md.
   */
  display: Record<string, TabDisplay>;
  selection: { entity: string; attribute?: string } | null;
  /** The chosen relationship, or `null` (F11); choosing one lets go of the entity, and the other way. */
  relationship: string | null;
  /** The entity the canvas is asked to center on (FR-14 4번), or `null`. */
  focus: Focus | null;
  /** The search box's text (FR-11); not remembered. */
  query: string;
  rightTab: RightTab;
  leftTab: LeftTab;
  dictionary: DictionaryView;
  /** The active tab's names and level. */
  names: Names;
  level: Level;
  schemaFilter: string | null | undefined;
  /** Whether an area's tab shows the other areas' entities tied to it; this window's only (U-17). */
  outside: boolean;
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
  /** Closed, the right panel is a strip with the button that opens it. */
  rightPanelOpen: boolean;
  remembered: RememberedPicked | null;
  /** The opened folder was lost: watching stopped until it is opened again (FR-07). */
  folderLost: boolean;
  /** Only files were dropped: "폴더를 놓아 주세요" (FR-03). */
  dropRefused: boolean;
  /** Why the example could not be fetched or copied (P-15), or `null`. */
  exampleError: string | null;
  /** A drag with files is over the window. */
  dragging: boolean;
  /** The edit session (F10 appendix F). */
  edit: EditState;
  /** The dialog asking the user, or `null` (F10 FR-16). */
  dialog: Dialog | null;
  /** The last refusal's toast, or `null` (F10 decision 24). */
  toast: Toast | null;
  /** The new entity form in the right panel, or `null` (F10 FR-09). */
  newEntity: NewEntityRequest | null;
  /**
   * The entity the delete dialog asks about, or `null` (F10 FR-10). Not a
   * `dialog`: those stop edits (decision 25), and this one's choice is one.
   */
  deleting: string | null;
  /** The DDL dialog's side, `new` for the new model dialog, or `null` when closed (ddl-screen). */
  ddl: 'export' | 'import' | 'merge' | 'new' | 'dictionary' | null;
  /** The relationship whose rolenames the dialog asks for, or `null` (F11). */
  relating: Relating | null;
  /** The comparison on the canvas, or `null` (F14); no edit is taken meanwhile. */
  compare: Compare | null;
  /** A version is being read for a comparison. */
  comparing: boolean;
  /** Why the last comparison could not be made, or `null`. */
  compareError: string | null;
  /** The versions to compare with: `null` not read yet, `none` no repository here. */
  versions: GitVersions | 'none' | null;
  /** The merge the repository is stopped in, if any. */
  stoppedMerge: StoppedInfo | null;
  /** The dialog that settles it is open. */
  merging: boolean;
  /** The open model's changeset files, by id. */
  changesets: readonly ChangesetFile[];
  /** The paths a new file must avoid: a changeset is run as the editor will run it. */
  takenFiles: readonly string[];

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
  /** Turns the right panel to `tab`, opening it. */
  setRightTab(tab: RightTab): void;
  setRightPanelOpen(open: boolean): void;
  /** Turns the left panel; the dictionary turns the right one to the checks (F13). */
  setLeftTab(tab: LeftTab): void;
  /** Shows a kind of the dictionary, and an item of it over the canvas. */
  openDictionary(kind: DictionaryKind, item: DictionaryView['item']): void;
  setNames(names: Names): void;
  setLevel(level: Level): void;
  /** Writes the open tab's names and level into its layout, the default everyone starts from. */
  saveDisplay(): Promise<void>;
  setSchemaFilter(filter: string | null | undefined): void;
  select(selection: { entity: string; attribute?: string } | null): void;
  /** Chooses a relationship (its line, or its row in the list; F11). */
  selectRelationship(id: string): void;
  /** Reveals a relationship: tab, names, filter, chosen, one end centered (F11). */
  revealRelationship(id: string): void;
  /** Opens the rolename dialog (F11). */
  askRolenames(relating: Relating): void;
  closeRolenames(): void;
  /** Shows on the canvas what a changeset changes (F14). */
  previewChangeset(id: string): void;
  /** Back to the model as it is. */
  endCompare(): void;
  /** Opens or closes the dialog that settles the stopped merge. */
  setMerging(merging: boolean): void;
  /** Opens the DDL dialog on a side, or closes it. */
  setDdl(
    ddl: 'export' | 'import' | 'merge' | 'new' | 'dictionary' | null,
  ): void;
  /** Asks the canvas to fit the open tab (the top bar's "화면 맞춤"). */
  fitView(): void;
  /** What the canvas's viewport is at (FR-14 "단계"). */
  setZoom(zoom: number, tier: AppState['tier']): void;
  /** Sets the right panel's width, kept within 320~720 (FR-10). */
  setRightPanelWidth(width: number): void;
  /** Opens the new entity form on the attributes tab; the selection stays (F10 FR-09). */
  openNewEntity(make: NewEntityRequest['make']): void;
  /** Closes the new entity form: the chosen entity shows again. */
  closeNewEntity(): void;
  /** Opens the delete dialog for an entity (the entity form's 지우기, the canvas's Delete; F10 FR-10). */
  askDelete(entity: string): void;
  /** Closes the delete dialog. */
  closeDelete(): void;
}

export type AppStore = StoreApi<AppState>;

export interface AppStoreDeps {
  win: HostWindow;
  /** The file layer's calls the store makes; `src/fs/open.ts` by default. */
  files?: {
    isSupported(win: HostWindow): boolean;
    requestReadAccess(handle: FileSystemHandle): Promise<ReadAccess>;
  };
  /**
   * Opens a folder whose read permission was just granted; `asked` is its
   * place among the leaves, taken when the user clicked (F10 FR-06).
   */
  onFolderGranted?: (handle: FileSystemDirectoryHandle, asked?: number) => void;
  /** Takes a place among the leaves (F10 FR-06); by default none. */
  askLeave?: () => number | undefined;
  /** The controller's work; by default nothing happens. */
  actions?: Partial<AppActions>;
  /** Told when the user closes a notice. */
  onNoticeClosed?: (kind: NoticeKind) => void;
}

const nothing = () => Promise.resolve();

const NOT_EDITABLE: EditResult = {
  ok: false,
  code: 'not-editable',
  message: NOT_EDITABLE_MESSAGE,
};
const notEditable = () => Promise.resolve(NOT_EDITABLE);

/** The edit state of an app with no folder open. */
export const NO_EDIT: EditState = {
  permission: 'none',
  save: 'idle',
  pending: false,
  canUndo: false,
  canRedo: false,
};

export function createAppStore(deps: AppStoreDeps): AppStore {
  const files = deps.files ?? { isSupported, requestReadAccess };
  const onFolderGranted = deps.onFolderGranted ?? (() => undefined);
  const askLeave = deps.askLeave ?? (() => undefined);
  const actions = deps.actions ?? {};
  // A permission request under way; a second click waits for its answer.
  let reopening = false;
  return createStore<AppState>()((set, get, api) => {
    /**
     * The segments: the value chosen again does nothing; the layout's own
     * value leaves no override of its axis, any other is this browser's.
     */
    const setDisplay = (
      change:
        | Required<Pick<TabDisplay, 'names'>>
        | Required<Pick<TabDisplay, 'level'>>,
    ) => {
      const { activeTab, display, loaded } = get();
      if (activeTab === null) return;
      const override = own(display, activeTab);
      const axis = 'names' in change ? 'names' : 'level';
      const value = 'names' in change ? change.names : change.level;
      if (tabDisplay(loaded?.model, activeTab, override)[axis] === value)
        return;
      let next: TabDisplay = { ...override, ...change };
      if (layoutDisplay(loaded?.model, activeTab)[axis] === value) {
        next = { ...override };
        delete next[axis];
      }
      putDisplay(activeTab, next);
    };

    /** Puts the override of the open tab `tab`, none when it is empty. */
    const putDisplay = (tab: string, override: TabDisplay) => {
      const kept = { ...get().display };
      delete kept[tab];
      const shown = tabDisplay(get().loaded?.model, tab, override);
      set({
        display:
          Object.keys(override).length === 0
            ? kept
            : withOwn(kept, tab, override),
        names: shown.names,
        level: shown.level,
      });
      keepSelection();
    };

    /** Lets go of a selection the open tab no longer draws (FR-12 "선택"). */
    const keepSelection = () => {
      const state = get();
      const model = shownModel(state);
      const selection = keptSelection(model, state);
      if (selection !== state.selection) set({ selection });
      const relationship = keptRelationship(model, state);
      if (relationship !== state.relationship) set({ relationship });
    };

    /** The dictionary's item let go: it stands in the canvas's place. */
    const canvasShown = (): DictionaryView => {
      const { dictionary } = get();
      return dictionary.item === null
        ? dictionary
        : { ...dictionary, item: null };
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
      relationship: null,
      focus: null,
      query: '',
      rightTab: 'attributes',
      leftTab: 'model',
      dictionary: { kind: 'word', item: null },
      names: 'logical',
      level: 'attribute',
      schemaFilter: undefined,
      outside: true,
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
      rightPanelOpen: true,
      remembered: null,
      folderLost: false,
      dropRefused: false,
      exampleError: null,
      dragging: false,
      edit: NO_EDIT,
      dialog: null,
      toast: null,
      newEntity: null,
      deleting: null,
      relating: null,
      ddl: null,
      compare: null,
      comparing: false,
      compareError: null,
      versions: null,
      stoppedMerge: null,
      merging: false,
      changesets: [],
      takenFiles: [],

      openFolder: actions.openFolder ?? nothing,
      openExample: actions.openExample ?? nothing,
      createModel:
        actions.createModel ??
        (() =>
          Promise.resolve({ ok: false, reason: 'cancelled', message: '' })),
      setDdl: (ddl) => set({ ddl }),
      openDropped: actions.openDropped ?? nothing,
      selectModel: actions.selectModel ?? nothing,
      reopenLost: actions.reopenLost ?? nothing,
      reread: actions.reread ?? nothing,
      execute: actions.execute ?? notEditable,
      undo: actions.undo ?? notEditable,
      redo: actions.redo ?? notEditable,
      retrySave: actions.retrySave ?? nothing,
      resolveConflict: actions.resolveConflict ?? (() => undefined),
      resolveUnsaved: actions.resolveUnsaved ?? (() => undefined),
      closeToast:
        actions.closeToast ??
        (() => {
          set({ toast: null });
        }),
      refuse: actions.refuse ?? (() => undefined),
      tell: actions.tell ?? (() => undefined),
      readVersions: actions.readVersions ?? nothing,
      compareWith: actions.compareWith ?? nothing,
      refreshChangesets: actions.refreshChangesets ?? nothing,
      acceptChangeset: actions.acceptChangeset ?? nothing,
      openMerge:
        actions.openMerge ??
        (() => Promise.resolve({ ok: false, message: '' })),
      planMerge:
        actions.planMerge ??
        (() => Promise.resolve({ ok: false, message: '' })),
      writeMerge:
        actions.writeMerge ??
        (() => Promise.resolve({ ok: false, message: '' })),
      rejectChangeset: actions.rejectChangeset ?? nothing,

      previewChangeset(id) {
        set({
          compare: { kind: 'changeset', id },
          compareError: null,
          newEntity: null,
          dictionary: canvasShown(),
        });
        keepSelection();
      },

      setMerging: (merging) => set({ merging }),
      endCompare() {
        if (get().compare === null) return;
        set({ compare: null });
        keepSelection();
      },

      async reopenRemembered() {
        const remembered = get().remembered;
        if (remembered === null || reopening) return;
        const folder = get().generation.folder;
        reopening = true;
        let asking: Promise<ReadAccess>;
        try {
          // Asked before any await: the click's activation must still hold (AC-09).
          asking = files.requestReadAccess(remembered.handle);
        } catch (error) {
          asking = Promise.reject(error);
        }
        // Its place among the leaves is the click, not the answer (F10 FR-06).
        const asked = askLeave();
        let access: ReadAccess;
        try {
          access = await asking;
        } catch {
          // A request the browser refuses outright is a refusal (FR-03).
          access = 'denied';
        } finally {
          reopening = false;
        }
        if (access === 'granted') {
          // Ordered by the ticket alone: a folder asked later wins, whichever came first.
          onFolderGranted(remembered.handle, asked);
        } else if (
          access === 'denied' &&
          get().remembered === remembered &&
          get().generation.folder === folder
        ) {
          // A folder chosen meanwhile is the last choice (decision 28): the refusal is dropped.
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

      async saveDisplay() {
        const { activeTab: tab, names, level, loaded, execute } = get();
        const model = loaded?.model;
        if (tab === null || model === undefined) return;
        const written = layoutDisplay(model, tab);
        const result = await execute({
          type: 'layout.update',
          ...(tab === ALL_TAB ? {} : { subjectArea: tab }),
          set: {
            display: {
              ...(names === written.names ? {} : { names }),
              ...(level === written.level ? {} : { level }),
            },
          },
        });
        if (!result.ok) return;
        const { folder, model: dir } = get();
        /** Whether there is nothing left to wait for. */
        const settle = (): boolean => {
          const now = get();
          if (now.folder !== folder || now.model !== dir) return true;
          const file = layoutDisplay(now.loaded?.model, tab);
          // Undone, or another's taken: the browser's own stays.
          if (file.names !== names || file.level !== level) return true;
          // Its file may not be written yet, or not at first (a clash, a folder gone).
          if (now.edit.save !== 'saved' && now.edit.save !== 'idle') {
            return false;
          }
          // A value chosen meanwhile stays, on another tab too.
          const chosen = own(now.display, tab) ?? {};
          if (
            (chosen.names ?? names) === names &&
            (chosen.level ?? level) === level
          ) {
            if (now.activeTab === tab) putDisplay(tab, {});
            else {
              const kept = { ...now.display };
              delete kept[tab];
              set({ display: kept });
            }
          }
          return true;
        };
        await new Promise<void>((resolve) => {
          if (settle()) {
            resolve();
            return;
          }
          let settling = false;
          const look = () => {
            // `settle` writes to the store, which comes back here.
            if (settling) return;
            settling = true;
            if (settle()) {
              stop();
              resolve();
            } else {
              const { save } = get().edit;
              // Not waited for any more, but a second try still counts.
              if (save === 'failed' || save === 'conflict') resolve();
            }
            settling = false;
          };
          const stop = api.subscribe(look);
          look();
        });
      },

      openTab(tab) {
        const { tabs, display, loaded } = get();
        const shown = tabDisplay(loaded?.model, tab, own(display, tab));
        set({
          tabs: tabs.includes(tab) ? tabs : [...tabs, tab],
          activeTab: tab,
          names: shown.names,
          level: shown.level,
        });
        keepSelection();
      },

      closeTab(tab) {
        const { tabs, activeTab } = get();
        const at = tabs.indexOf(tab);
        if (at < 0 || tabs.length === 1) return;
        const rest = tabs.filter((item) => item !== tab);
        set({ tabs: rest });
        // The left neighbour, as when a reload drops the open tab (FR-07).
        if (activeTab === tab) get().openTab(rest[Math.max(0, at - 1)]);
      },

      revealEntity(entity, options) {
        const state = get();
        const model = shownModel(state);
        if (model === undefined) return;
        const next = reveal(model, state, entity, options);
        // Another entity chosen drops the new entity form unasked (F10 FR-09).
        if (next !== undefined) {
          set({ ...next, newEntity: null, dictionary: canvasShown() });
        }
      },

      setQuery(query) {
        set({ query });
      },

      setRightTab(rightTab) {
        set({ rightTab, rightPanelOpen: true });
      },

      setRightPanelOpen(rightPanelOpen) {
        set({ rightPanelOpen });
      },

      setLeftTab(leftTab) {
        set(
          leftTab === 'dictionary'
            ? { leftTab, rightTab: 'issues' }
            : { leftTab },
        );
      },

      openDictionary(kind, item) {
        set({
          leftTab: 'dictionary',
          dictionary: { kind, item },
          // As `setLeftTab`: the check is what the dictionary is worked with.
          ...(get().leftTab === 'dictionary' ? {} : { rightTab: 'issues' }),
        });
      },

      setNames: (names) => setDisplay({ names }),
      setLevel: (level) => setDisplay({ level }),

      setOutside(outside) {
        set({ outside });
      },

      setSchemaFilter(schemaFilter) {
        set({ schemaFilter });
        keepSelection();
      },

      select(selection) {
        // Choosing an entity drops the new entity form unasked (F10 FR-09).
        set(
          selection === null
            ? { selection, relationship: null }
            : { selection, relationship: null, newEntity: null },
        );
      },

      selectRelationship(relationship) {
        set({ selection: null, relationship, newEntity: null });
      },

      revealRelationship(id) {
        const state = get();
        const model = shownModel(state);
        if (model === undefined) return;
        const next = revealRelationship(model, state, id);
        // No tab draws it (an end is missing): its form alone.
        if (next === undefined) state.selectRelationship(id);
        else set({ ...next, newEntity: null });
        set({ dictionary: canvasShown() });
      },

      askRolenames(relating) {
        set({ relating });
      },

      closeRolenames() {
        if (get().relating !== null) set({ relating: null });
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

      openNewEntity(make) {
        set({
          dictionary: canvasShown(),
          newEntity: { make },
          rightTab: 'attributes',
          rightPanelOpen: true,
        });
      },

      closeNewEntity() {
        if (get().newEntity !== null) set({ newEntity: null });
      },

      askDelete(deleting) {
        set({ deleting });
      },

      closeDelete() {
        if (get().deleting !== null) set({ deleting: null });
      },
    };
  });
}
