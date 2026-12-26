import {
  findModels,
  listReservedFiles,
  loadModel,
  validateModel,
  type FileSystemAdapter,
  type FolderMergePlan,
  type FolderMergeResult,
  type FoundModels,
  type Issue,
  type ReadonlyModel,
} from '@erdmaker/core';
import {
  listChangesetIds,
  readChangesetText,
  removeChangeset,
} from '@erdmaker/mcp/changeset';
import {
  openGitVersion,
  readGitVersions,
  readStoppedMerge,
  UnreadMerge,
  type GitVersions,
  type StoppedMerge,
} from '../fs/git';
import { createHandleFileSystem } from '../fs/handle-fs';
import {
  copyExample,
  EXAMPLE_FOLDER,
  folderFromDrop,
  getOpfsRoot,
  isSupported,
  openOpfs,
  pickFolder,
  queryReadAccess,
  requestReadAccess,
  sameFolder,
  type HostWindow,
  type ReadAccess,
} from '../fs/open';
import {
  askWritePermission,
  writePermission,
  type WriteAccess,
  type WritePlace,
} from '../fs/permission';
import { probeRoot, type RootState } from '../fs/probe';
import { watchFolder, type WatchDeps } from '../fs/watch';
import type { Clock, Listenable, VisibleDocument } from './clock';
import { isOutsideChange, Reading, readingFileSystem } from './disk-record';
import {
  createEditing,
  type Dialog,
  type EditorSource,
  type Editing,
  type ResetReason,
  type UnsavedChoice,
} from './edit';
import {
  createGenerations,
  type Generations,
  type Held,
} from './generation-guard';
import type { KeyValueStore } from './kv';
import { dropModelLoaded, markModelLoaded } from './marks';
import {
  createMemoryWriter,
  emptyState,
  FOLDER_KEY,
  parseRememberedFolder,
  parseRememberedState,
  readMemory,
  STATE_KEY,
  type RememberedFolder,
  type RememberedModel,
  type RememberedState,
  type TabDisplay,
} from './memory';
import {
  closeNotice,
  leftModelNotices,
  modelNotices,
  noticeReason,
  showNotice,
  withModelNotices,
  type NoticeKind,
} from './notices';
import { own, withOwn } from './own';
import { keptRelationship, keptSelection } from './reveal';
import { createSignalCollector, type SignalCollector } from './signals';
import {
  createAppStore,
  RIGHT_PANEL_WIDTH,
  clampPanelWidth,
  type AppState,
  type AppStore,
  type ChangesetFile,
} from './store';
import { defaultTab, isTab, modelLabel, tabDisplay } from './tabs';
import { createModelFolder, type CreateResult } from './create';
import { formatAddress, parseAddress, type Address } from './url';
import { modelAt } from './versions';
import {
  keyOf,
  openStoppedMerge,
  planStoppedMerge,
  samePlan,
  unreadText,
  writePlan,
  type MergeOpened,
  type MergePlanned,
  type MergeSession,
  type MergeWritten,
} from './stopped-merge';
import { evaluateChangeset } from '../view/compare';

/** How long a failed read waits before its one more try (FR-07). */
export const RETRY_DELAY = 300;

/** The file layer the controller calls; `src/fs/` by default (plan 2장 2). */
export interface ControllerFiles {
  isSupported(win: HostWindow): boolean;
  pickFolder(
    win: HostWindow,
    mode?: 'read' | 'readwrite',
  ): Promise<FileSystemDirectoryHandle | null>;
  folderFromDrop(
    items: ArrayLike<DataTransferItem>,
  ): Promise<FileSystemDirectoryHandle | 'not-folder'>;
  queryReadAccess(handle: FileSystemHandle): Promise<ReadAccess>;
  requestReadAccess(handle: FileSystemHandle): Promise<ReadAccess>;
  getOpfsRoot(): Promise<FileSystemDirectoryHandle>;
  openOpfs(name: string): Promise<FileSystemDirectoryHandle>;
  copyExample(
    files: Readonly<Record<string, string>>,
    opfsRoot: FileSystemDirectoryHandle,
  ): Promise<FileSystemDirectoryHandle>;
  probeRoot(root: FileSystemDirectoryHandle): Promise<RootState>;
  fsFor(root: FileSystemDirectoryHandle): FileSystemAdapter;
  watch(
    root: FileSystemDirectoryHandle,
    onSignal: () => void,
    deps: WatchDeps,
  ): () => void;
  sameFolder(a: FileSystemHandle, b: FileSystemHandle): Promise<boolean>;
  writePermission(
    root: FileSystemDirectoryHandle,
    place?: WritePlace,
  ): Promise<WriteAccess>;
  askWritePermission(
    root: FileSystemDirectoryHandle,
    place?: WritePlace,
  ): Promise<WriteAccess>;
  gitVersions(root: FileSystemDirectoryHandle): Promise<GitVersions | null>;
  gitVersion(
    root: FileSystemDirectoryHandle,
    ref: string,
  ): Promise<FileSystemAdapter>;
  gitMerge(root: FileSystemDirectoryHandle): Promise<StoppedMerge | null>;
}

const defaultFiles: ControllerFiles = {
  isSupported,
  pickFolder,
  folderFromDrop,
  queryReadAccess,
  requestReadAccess,
  getOpfsRoot: () => getOpfsRoot(),
  openOpfs: (name) => openOpfs(name),
  copyExample,
  probeRoot,
  fsFor: createHandleFileSystem,
  watch: watchFolder,
  sameFolder,
  writePermission,
  askWritePermission,
  gitVersions: readGitVersions,
  gitVersion: openGitVersion,
  gitMerge: readStoppedMerge,
};

/** What the controller reads and writes of the address bar (FR-09). */
export interface AddressWindow {
  readonly location: { readonly hash: string };
  readonly history: {
    replaceState(data: unknown, unused: string, url: string): void;
  };
}

export interface ControllerDeps {
  /** Where the memory is kept (appendix C). */
  kv: KeyValueStore;
  win: HostWindow & Listenable & AddressWindow;
  doc: VisibleDocument;
  clock: Clock;
  /** Resolves once the canvas has drawn two frames. */
  frames(): Promise<void>;
  files?: Partial<ControllerFiles>;
  /** The example as `example-shop.json` gives it (FR-04). */
  fetchExample?(): Promise<Record<string, string>>;
}

export interface Controller {
  readonly store: AppStore;
  /** Opens the remembered folder, if any (FR-03 "시작할 때"). */
  start(): Promise<void>;
  /** Opens the OPFS folder `name` (appendix F; tests make the folder). */
  openOpfsFolder(name: string): Promise<void>;
  /** Resolves when the current generation is idle (FR-18, appendix I.1). */
  whenIdle(): Promise<void>;
  /** The command log of the opened folder, oldest first (F10 appendix F). */
  commands(): ReturnType<Editing['commands']>;
  /** Stops watching, removes every listener and drops every timer. */
  dispose(): void;
}

async function fetchExampleJson(): Promise<Record<string, string>> {
  const response = await fetch('./example-shop.json');
  if (!response.ok) {
    throw new Error(`Cannot read the example: HTTP ${response.status}`);
  }
  return (await response.json()) as Record<string, string>;
}

/** The second frame from now (the canvas has drawn what was set before). */
function browserFrames(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
}

export const defaultControllerFrames = browserFrames;

/** What a leave leaves (analysis 5.4): `stayHere` drops only a model switch. */
type LeaveKind = 'model' | 'folder';

/** Work dropped because a newer folder or model was chosen meanwhile. */
class Stale extends Error {}

/** The folder is gone or no longer readable (FR-07 "폴더를 잃음"). */
class Lost extends Error {
  constructor(readonly state: Exclude<RootState, 'alive'>) {
    super(state);
  }
}

const isNotAllowed = (error: unknown) =>
  error instanceof DOMException && error.name === 'NotAllowedError';

const reason = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** A model read: the folder's model list and the chosen model with its issues. */
interface ModelRead {
  found: FoundModels;
  dir: string;
  model: ReadonlyModel;
  issues: Issue[];
  /** The parts of `issues` an edit keeps around its own (F10 FR-04 "문제 목록"). */
  loadIssues: Issue[];
  projectIssues: Issue[];
  /** What `loadModel` read: the disk text record of this read (F10 FR-07). */
  reading: Reading;
  /** `listReservedFiles`'s answer, `undefined` when it failed (F10 FR-04). */
  reservedFiles?: string[];
}

/** The opened folder and what runs on it. */
interface Session {
  readonly held: Held;
  readonly root: FileSystemDirectoryHandle;
  readonly fs: FileSystemAdapter;
  readonly folder: RememberedFolder;
  /** Where the folder lives, for its write permission (F10 FR-05). */
  readonly place: WritePlace;
  memory: RememberedState;
  found?: FoundModels;
  /** The model list of a folder holding none, to tell a reload that changed nothing (FR-07). */
  lastRead?: string;
  stopWatch?: () => void;
  collector?: SignalCollector;
  /** The stopped merge last told of: each is told once. */
  mergeTold?: string;
  /** Notice kinds the user closed while this folder is open. */
  closed: Set<NoticeKind>;
}

interface Task {
  held: Held;
}

/** The `P02` issues of the folder that fall in the model folder `dir` (FR-06). */
function projectIssuesOf(found: FoundModels, dir: string): Issue[] {
  const prefix = dir === '' ? '' : `${dir}/`;
  return found.issues.filter((issue) => issue.file.startsWith(prefix));
}

const countIssues = (issues: readonly Issue[]) => ({
  errors: issues.filter((issue) => issue.severity === 'error').length,
  warnings: issues.filter((issue) => issue.severity === 'warning').length,
});

/** The selection less an attribute an edit took away (F10 FR-04 4번). */
function withoutGoneAttribute(
  model: ReadonlyModel,
  selection: AppState['selection'],
): AppState['selection'] {
  if (selection?.attribute === undefined) return selection;
  const entity = model.entities.find(
    (item) => item.data.id === selection.entity,
  );
  const there = entity?.data.attributes?.some(
    (attribute) => attribute.id === selection.attribute,
  );
  return there === true ? selection : { entity: selection.entity };
}

/** Whether a list of issues says the same as another, for a reload that changed nothing (F10 FR-07 3번). */
const sameIssues = (a: readonly Issue[], b: readonly Issue[]) =>
  a === b || JSON.stringify(a) === JSON.stringify(b);

/** Whether the schema filter `filter` still picks something this model can show (FR-07). */
function isFilter(model: ReadonlyModel, filter: string | null): boolean {
  const schemas = model.entities.map((entity) => entity.data.physical?.schema);
  if (filter === null) return schemas.includes(undefined);
  return (
    schemas.includes(filter) ||
    (model.manifest?.data.schemas ?? []).some(
      (schema) => schema.name === filter,
    )
  );
}

/** The overrides of the tabs the model still has, open or not. */
function keptDisplay(
  model: ReadonlyModel,
  from: Readonly<Record<string, TabDisplay>> | undefined,
): Record<string, TabDisplay> {
  return Object.fromEntries(
    Object.entries(from ?? {}).filter(([tab]) => isTab(model, tab)),
  );
}

/** The tabs, display and filter of a model as remembered, less what is no longer there (FR-08). */
function restoreView(
  model: ReadonlyModel,
  entry: RememberedModel | undefined,
): Pick<
  AppState,
  'tabs' | 'activeTab' | 'display' | 'names' | 'level' | 'schemaFilter'
> {
  const tabs = [...new Set(entry?.tabs ?? [])].filter((tab) =>
    isTab(model, tab),
  );
  if (tabs.length === 0) tabs.push(defaultTab(model));
  const activeTab =
    entry?.activeTab !== undefined && tabs.includes(entry.activeTab)
      ? entry.activeTab
      : tabs[0];
  const display = keptDisplay(model, entry?.display);
  const shown = tabDisplay(model, activeTab, own(display, activeTab));
  const filter = entry?.schemaFilter;
  return {
    tabs,
    activeTab,
    display,
    names: shown.names,
    level: shown.level,
    schemaFilter:
      filter !== undefined && isFilter(model, filter) ? filter : undefined,
  };
}

/** The view kept over a reload that changed the model: what is gone is let go (FR-07 "남는 것"). */
function keepView(
  state: AppState,
  model: ReadonlyModel,
): Pick<
  AppState,
  | 'tabs'
  | 'activeTab'
  | 'display'
  | 'names'
  | 'level'
  | 'schemaFilter'
  | 'selection'
  | 'relationship'
> {
  const tabs = state.tabs.filter((tab) => isTab(model, tab));
  let activeTab = state.activeTab;
  if (activeTab === null || !tabs.includes(activeTab)) {
    const at = activeTab === null ? -1 : state.tabs.indexOf(activeTab);
    const left = state.tabs
      .slice(0, Math.max(0, at))
      .reverse()
      .find((tab) => tabs.includes(tab));
    activeTab = left ?? defaultTab(model);
    if (!tabs.includes(activeTab)) tabs.push(activeTab);
  }
  const display = keptDisplay(model, state.display);
  const schemaFilter =
    state.schemaFilter !== undefined && isFilter(model, state.schemaFilter)
      ? state.schemaFilter
      : undefined;
  const { names, level } = tabDisplay(
    model,
    activeTab,
    own(display, activeTab),
  );
  return {
    tabs,
    activeTab,
    display,
    names,
    level,
    schemaFilter,
    // An entity gone, or no longer drawn in the open tab, is let go (FR-07, FR-12).
    selection: keptSelection(model, {
      activeTab,
      names,
      schemaFilter,
      selection: state.selection,
    }),
    relationship: keptRelationship(model, {
      activeTab,
      names,
      schemaFilter,
      relationship: state.relationship,
    }),
  };
}

/** No comparison and no changeset known: another model's are not this one's (F14). */
const NO_COMPARISON = {
  compare: null,
  comparing: false,
  compareError: null,
  changesets: [],
} satisfies Partial<AppState>;

/** The state of an app with no folder's model in it (FR-08 "state를 지우고"). */
const clearedModel = (): Partial<AppState> => ({
  models: [],
  model: null,
  switching: null,
  loaded: null,
  tabs: [],
  activeTab: null,
  display: {},
  selection: null,
  relationship: null,
  newEntity: null,
  deleting: null,
  relating: null,
  leftTab: 'model',
  dictionary: { kind: 'word', item: null },
  focus: null,
  query: '',
  names: 'logical',
  level: 'attribute',
  schemaFilter: undefined,
  revision: 0,
  reloads: 0,
  issues: { errors: 0, warnings: 0 },
  notices: [],
  watch: 'off',
  folderLost: false,
  ...NO_COMPARISON,
  versions: null,
  stoppedMerge: null,
  merging: false,
});

/**
 * The app's controller (plan 2장 2): it opens folders, reads and switches
 * models, reloads on change signals, keeps the memory and answers
 * `whenIdle()`. Every write after an await goes through the generations
 * (FR-08, appendix I): work of an older folder or model is dropped.
 */
export function createController(deps: ControllerDeps): Controller {
  const files: ControllerFiles = { ...defaultFiles, ...deps.files };
  const { clock, kv } = deps;
  const fetchExample = deps.fetchExample ?? fetchExampleJson;

  let session: Session | null = null;
  // The folder just left by `beginFolder`, for the open that began it (P-08).
  let outgoing:
    { folder: RememberedFolder; memory: RememberedState } | undefined;
  let disposed = false;
  let changes = 0;
  let lastMemoryKey: string | undefined;
  const tasks = new Set<Task>();
  // The address read before a model is shown: the first folder opened uses
  // it, and it stays until a model of that folder shows (FR-09). `folder` is
  // the folder generation that took it, `null` until one does.
  let kept: { hash: string; folder: number | null } | null = {
    hash: deps.win.location.hash,
    folder: null,
  };
  // The model being switched to and the address that asked for it (FR-09):
  // whichever read shows that model first applies the address.
  let choice: { model: number; dir: string; address?: Address } | null = null;
  const retries = new Map<number, { held: Held; resolve: () => void }>();
  let waiters: (() => void)[] = [];

  function notify(): void {
    const woken = waiters;
    waiters = [];
    for (const wake of woken) wake();
  }

  const gens: Generations = createGenerations((held) => {
    store.setState({ generation: { ...held } });
    notify();
  });

  const store = createAppStore({
    win: deps.win,
    files,
    onFolderGranted: (handle, asked) => {
      if (disposed) return;
      void openRoot(
        handle,
        { kind: 'picked', name: handle.name, handle },
        'keep',
        undefined,
        asked,
      );
    },
    // Taken when "다시 열기" is clicked (FR-06, 2.18); declared below, called later.
    askLeave: () => askLeave(),
    onNoticeClosed: (kind) => session?.closed.add(kind),
    // Called with `void` from the screen: none of them rejects.
    actions: {
      openFolder: settled(() => openFolder()),
      openExample: settled(() => openExample()),
      // Not `settled`: it answers with the result, and never rejects.
      createModel: (model) => createModel(model),
      openDropped: settled((items: ArrayLike<DataTransferItem>) =>
        openDropped(items),
      ),
      selectModel: settled((dir: string) => selectModel(dir)),
      reopenLost: settled(() => reopenLost()),
      reread: settled(() => {
        session?.collector?.signal();
        return Promise.resolve();
      }),
      // Not `settled`: they answer with the result, and never reject.
      execute: (command: unknown, origin = 'ui') =>
        editing.run('execute', command, origin),
      undo: (origin = 'ui') => editing.run('undo', undefined, origin),
      redo: (origin = 'ui') => editing.run('redo', undefined, origin),
      retrySave: () => editing.retry(),
      resolveConflict: (choice) => editing.resolveConflict(choice),
      resolveUnsaved: (choice) => resolveUnsaved(choice),
      closeToast: () => editing.closeToast(),
      refuse: (message) => editing.refuse(message),
      tell: (message) => editing.tell(message),
      readVersions: settled(() => readVersions()),
      compareWith: settled((ref: string, name: string) =>
        compareWith(ref, name),
      ),
      refreshChangesets: () => refreshChangesets(),
      acceptChangeset: settled((id: string, text: string) =>
        acceptChangeset(id, text),
      ),
      // Not `settled`: they answer with the result, and never reject.
      openMerge: (start) => openMerge(start),
      planMerge: (merge, merged) => planMerge(merge, merged),
      writeMerge: (merge, merged, shown) => writeMerge(merge, merged, shown),
      rejectChangeset: settled((id: string, text: string) =>
        rejectChangeset(id, text),
      ),
    },
  });

  // A reload put off because edits were not yet written (F10 FR-07 "언제
  // 읽나"): one signal once nothing is left to write.
  let owed = false;
  // The edits were dropped and the folder is to be read again as an outside
  // change (F10 FR-06 save-partial, FR-07 "밖의 것 받기"), and how many times
  // that was asked, to drop a reload begun before it.
  let forcing: 'conflict' | 'partial-save' | null = null;
  let forced = 0;

  const editing: Editing = createEditing({
    store,
    clock,
    open: () => {
      const state = store.getState();
      return (
        session !== null &&
        !disposed &&
        state.status === 'ready' &&
        state.switching === null &&
        state.compare === null &&
        !state.folderLost
      );
    },
    ask: () => {
      const s = session;
      if (s === null) return Promise.resolve('prompt');
      return files.askWritePermission(s.root, s.place);
    },
    show: (model, issues) => {
      const state = store.getState();
      const view = keepView(state, model);
      store.setState({
        loaded: { model, issues },
        issues: countIssues(issues),
        revision: state.revision + 1,
        ...view,
        selection: withoutGoneAttribute(model, view.selection),
      });
    },
    clean: () => {
      void settleAccepted();
      if (!owed) return;
      owed = false;
      session?.collector?.signal();
    },
    force: (why) => {
      forcing = why;
      forced += 1;
      session?.collector?.signal();
    },
    settled: notify,
  });

  // The leave asked last (analysis 5.4): a newer one drops one still waiting.
  let leaves = 0;
  // Leaves in the order they were asked (2.18): a picker's open is asked when
  // clicked, though it reaches `beforeLeave` only once the handle is in hand.
  // `entered` is the newest that reached it; an older one reaching it later is dropped.
  let asks = 0;
  let entered = 0;
  const askLeave = () => ++asks;
  // The leave waiting for the saves, and whether it leaves the model or the folder.
  let waitingLeave: { ticket: number; kind: LeaveKind } | null = null;
  // `dialog-unsaved` waiting for the user: the dialog it covers and the leave it holds.
  let unsaved: {
    ticket: number;
    before: Dialog | null;
    go: () => Promise<void>;
    done: (work?: Promise<void>) => void;
  } | null = null;

  /**
   * What every switch of model or folder does right before it raises a
   * generation (F10 FR-06, analysis 5.4): edits stop, the write under way
   * ends, and edits not written are dropped only when the user says so in
   * `dialog-unsaved`. Then `go` runs, synchronously in the same tracked
   * work, so `whenIdle()` never sees a gap; `go` raises the generation
   * before its first await. A newer leave, or the model shown chosen
   * again, drops this one.
   */
  function beforeLeave(
    go: () => Promise<void>,
    kind: LeaveKind,
    asked: number = askLeave(),
  ): Promise<void> {
    // A leave asked before a newer one, whose handle came only now, is dropped (2.18).
    if (asked < entered) return Promise.resolve();
    entered = asked;
    leaves += 1;
    const ticket = leaves;
    waitingLeave = null;
    if (unsaved === null && !editing.busy() && !editing.pending()) {
      editing.block(false);
      return go();
    }
    // Stopped before the wait, so the line empties (analysis R1).
    editing.block(true);
    waitingLeave = { ticket, kind };
    return new Promise<void>((done) => {
      void track(gens.current(), async () => {
        while (editing.busy()) await editing.idle();
        if (ticket !== leaves || disposed) {
          done();
          return;
        }
        if (!editing.pending()) {
          waitingLeave = null;
          editing.block(false);
          done(go());
          return;
        }
        // A failed write or a halted line: the user decides; whenIdle does not wait (FR-18).
        const before = unsaved?.before ?? store.getState().dialog;
        unsaved?.done();
        unsaved = { ticket, before, go, done };
        store.setState({ dialog: { kind: 'unsaved' } });
      });
    });
  }

  function resolveUnsaved(choice: UnsavedChoice): void {
    const asked = unsaved;
    if (asked === null) return;
    unsaved = null;
    if (waitingLeave?.ticket === asked.ticket) waitingLeave = null;
    // "취소" brings back the dialog it covered (a conflict).
    store.setState({ dialog: choice === 'cancel' ? asked.before : null });
    if (asked.ticket !== leaves || disposed) {
      asked.done();
      return;
    }
    // The edits go now, whatever becomes of the leave (a read that fails, a newer choice).
    if (choice === 'discard') editing.discard();
    editing.block(false);
    // Within the user's click: the generation rises now.
    asked.done(choice === 'discard' ? asked.go() : undefined);
  }

  /**
   * The model shown was chosen again (decision 28): a model switch waiting
   * for the saves is dropped. A folder waiting is another choice and stays.
   */
  function stayHere(): void {
    if (waitingLeave === null || waitingLeave.ticket !== leaves) return;
    if (waitingLeave.kind !== 'model') return;
    waitingLeave = null;
    leaves += 1;
    if (unsaved !== null) resolveUnsaved('cancel');
    editing.block(false);
  }

  /**
   * A new editor left nothing to write (the edits were dropped and read
   * again): `dialog-unsaved` asks about edits no longer there, and goes with
   * the stop it put on editing (FR-06).
   */
  function dropMootUnsaved(): void {
    const asked = unsaved;
    if (asked === null || editing.pending()) return;
    unsaved = null;
    if (waitingLeave?.ticket === asked.ticket) waitingLeave = null;
    if (store.getState().dialog?.kind === 'unsaved') {
      store.setState({ dialog: null });
    }
    editing.block(false);
    asked.done();
  }

  const memoryWriter = createMemoryWriter({
    kv,
    clock,
    folderGeneration: () => gens.current().folder,
    read: () =>
      session === null
        ? undefined
        : { folder: session.folder, state: session.memory },
    onSettled: notify,
  });

  const unsubscribe = store.subscribe(() => {
    changes += 1;
    remember();
    writeAddress();
  });

  /** Writes the open model, tab and selection into the address (FR-09 "쓰기"). */
  function writeAddress(): void {
    if (session === null || disposed) return;
    const { model, activeTab, selection, loaded } = store.getState();
    if (model === null || activeTab === null || loaded === null) return;
    const hash = formatAddress(model, activeTab, selection?.entity);
    if (deps.win.location.hash !== hash) {
      deps.win.history.replaceState(null, '', hash);
    }
  }

  /**
   * Applies the address to the model just shown (FR-09 "읽기"): its tab, its
   * entity revealed at zoom 1, and the band for what it names that is not
   * there (the first of model, area, entity. P-20).
   */
  function applyAddress(
    address: Address | undefined,
    missing: 'model' | 'area' | 'entity' | undefined,
  ): void {
    const state = store.getState();
    const model = state.loaded?.model;
    let wrong = missing;
    if (address !== undefined && model !== undefined) {
      let given = address.tab;
      if (given !== undefined && !isTab(model, given)) {
        wrong ??= 'area';
        given = undefined;
      }
      const entity = address.entity;
      if (
        entity !== undefined &&
        model.entities.some((item) => item.data.id === entity)
      ) {
        state.revealEntity(entity, { tab: given, fromAddress: true });
      } else {
        if (entity !== undefined) wrong ??= 'entity';
        if (given !== undefined) state.openTab(given);
        // An address naming no entity there selects none (appendix B).
        if (store.getState().selection !== null) {
          store.setState({ selection: null, relationship: null });
        }
      }
    }
    if (wrong !== undefined) {
      store.setState({
        notices: showNotice(store.getState().notices, {
          kind: 'url',
          target: wrong,
        }),
      });
    }
    writeAddress();
  }

  /** The address as read: the model it names if the folder has it, else the band's target (FR-09). */
  function readAddress(
    hash: string,
    models: readonly string[],
  ): { address?: Address; missing?: 'model' } {
    const parsed = parseAddress(hash);
    if (parsed.kind === 'none') return {};
    if (parsed.kind === 'wrong' || !models.includes(parsed.address.model)) {
      return { missing: 'model' };
    }
    return { address: parsed.address };
  }

  /** A `hashchange` (FR-09): kept until a folder opens, else applied to it. */
  function onHashChange(): void {
    if (disposed) return;
    const hash = deps.win.location.hash;
    const s = session;
    const state = store.getState();
    if (s === null) {
      kept = { hash, folder: null };
      return;
    }
    if (s.found === undefined || state.loaded === null) {
      // No model shown yet (being read, none, unreadable): kept until one is.
      kept = { hash, folder: s.held.folder };
      return;
    }
    const { address, missing } = readAddress(hash, s.found.models);
    if (address !== undefined && address.model !== state.model) {
      const shown = address;
      void settled(() => selectModel(shown.model, shown))();
      return;
    }
    if (address !== undefined) stayHere();
    if (address !== undefined && state.switching !== null) {
      // The newer choice is the model shown: the switch under way is dropped (decision 28).
      gens.nextModel();
      choice = null;
      store.setState({ switching: null });
    }
    applyAddress(address, missing);
  }

  deps.win.addEventListener('hashchange', onHashChange);

  /**
   * Applies an address that came while no model was shown, once one is
   * (FR-09): to the model shown, or by switching to the model it names.
   * Returns whether there was one.
   */
  function applyKeptAddress(found: FoundModels): boolean {
    if (kept === null) return false;
    const { hash } = kept;
    kept = null;
    const { address, missing } = readAddress(hash, found.models);
    if (address !== undefined && address.model !== store.getState().model) {
      const named = address;
      void settled(() => selectModel(named.model, named))();
      return true;
    }
    applyAddress(address, missing);
    return true;
  }

  /** Puts the open model's view into the memory and writes it when it changed (FR-08). */
  function remember(): void {
    const s = session;
    if (s === null || disposed || store.getState().status === 'loading') return;
    const state = store.getState();
    const memory = s.memory;
    if (state.model !== null) {
      memory.lastModel = state.model;
      if (state.loaded !== null) {
        const entry: RememberedModel = { tabs: [...state.tabs] };
        if (Object.keys(state.display).length > 0) {
          entry.display = { ...state.display };
        }
        const name = own(memory.models, state.model)?.name;
        if (name !== undefined) entry.name = name;
        if (state.activeTab !== null) entry.activeTab = state.activeTab;
        if (state.schemaFilter !== undefined) {
          entry.schemaFilter = state.schemaFilter;
        }
        memory.models = withOwn(memory.models, state.model, entry);
      }
    }
    memory.rightPanelWidth = state.rightPanelWidth;
    if (state.rightPanelOpen) delete memory.rightPanelOpen;
    else memory.rightPanelOpen = false;
    const key = JSON.stringify([s.folder.kind, s.folder.name, memory]);
    if (key === lastMemoryKey) return;
    lastMemoryKey = key;
    memoryWriter.schedule(s.held.folder);
  }

  /** Runs `work` as a piece of the generations `held` (whenIdle waits for current ones). */
  function track<T>(held: Held, work: (task: Task) => Promise<T>): Promise<T> {
    const task: Task = { held };
    tasks.add(task);
    notify();
    return work(task).finally(() => {
      tasks.delete(task);
      notify();
    });
  }

  /** Throws `Stale` when `held` is no longer current. */
  function check(held: Held): void {
    if (!gens.isCurrent(held)) throw new Stale();
  }

  /**
   * Runs `write` only while `held` is current (FR-08, appendix I.1 "적기
   * 전"): the one way work touches the state, the bands, the address or the
   * session after an await, catch branches included. Returns whether it ran.
   */
  function commit(held: Held, write: () => void): boolean {
    if (disposed || !gens.isCurrent(held)) return false;
    write();
    return true;
  }

  /** Waits `ms`; the wait ends early when the folder changes (then `Stale`). */
  function wait(held: Held, ms: number): Promise<void> {
    return new Promise<void>((resolve) => {
      const id = clock.setTimeout(() => {
        retries.delete(id);
        resolve();
      }, ms);
      retries.set(id, { held, resolve });
    }).then(() => check(held));
  }

  function clearRetries(): void {
    for (const [id, { resolve }] of retries) {
      clock.clearTimeout(id);
      resolve();
    }
    retries.clear();
  }

  async function probe(s: Session): Promise<RootState> {
    try {
      return await files.probeRoot(s.root);
    } catch {
      return 'denied';
    }
  }

  /**
   * Runs a read, and once more 300 ms later when it fails (FR-07). A refused
   * permission is the folder lost, at once; so is a failure on a folder no
   * longer there.
   */
  async function attempt<T>(
    held: Held,
    s: Session,
    read: () => Promise<T>,
  ): Promise<T> {
    for (let tries = 1; ; tries += 1) {
      try {
        return await read();
      } catch (error) {
        if (error instanceof Stale || error instanceof Lost) throw error;
        check(held);
        if (isNotAllowed(error)) throw new Lost('denied');
        const state = await probe(s);
        check(held);
        if (state !== 'alive') throw new Lost(state);
        if (tries === 2) throw error;
        await wait(held, RETRY_DELAY);
      }
    }
  }

  async function readModel(
    s: Session,
    found: FoundModels,
    dir: string,
  ): Promise<ModelRead> {
    // Only the model's own read is recorded: the folder search reads other models (F10 FR-07).
    const reading = new Reading();
    const loaded = await loadModel(readingFileSystem(s.fs, reading), dir);
    // The editor is made before the model shows (F10 FR-04); without the
    // list it guards the paths it holds only.
    const reservedFiles = await listReservedFiles(s.fs, dir).catch(
      () => undefined,
    );
    const loadIssues = [...loaded.issues];
    const projectIssues = projectIssuesOf(found, dir);
    return {
      found,
      dir,
      model: loaded.model,
      issues: [
        ...loadIssues,
        ...validateModel(loaded.model, loaded.positions),
        ...projectIssues,
      ],
      loadIssues,
      projectIssues,
      reading,
      reservedFiles,
    };
  }

  /** The editor of a model just read (F10 FR-04). */
  function attachEditor(s: Session, read: ModelRead, reason: ResetReason) {
    forcing = null;
    const source: EditorSource = {
      dir: read.dir,
      model: read.model,
      reading: read.reading,
      fs: s.fs,
      loadIssues: read.loadIssues,
      projectIssues: read.projectIssues,
    };
    if (read.reservedFiles !== undefined) {
      source.reservedFiles = read.reservedFiles;
    }
    editing.attach(source, reason);
    accepted.clear();
    store.setState({ takenFiles: read.reservedFiles ?? [] });
    dropMootUnsaved();
  }

  /** Stops what runs on the folder: watching, gathering, retries. */
  function stopWatching(s: Session): void {
    s.stopWatch?.();
    s.stopWatch = undefined;
    s.collector?.stop();
    s.collector = undefined;
    clearRetries();
  }

  /** Watches the opened folder and gathers its signals into reloads (FR-07). */
  function startWatching(s: Session): void {
    if (s.stopWatch !== undefined || disposed) return;
    const collector = createSignalCollector({
      clock,
      doc: deps.doc,
      win: deps.win,
      reload,
    });
    s.collector = collector;
    s.stopWatch = files.watch(
      s.root,
      () => {
        // A signal of an older folder is no signal (appendix I.1).
        if (session === s && gens.isCurrentFolder(s.held)) collector.signal();
      },
      {
        clock,
        doc: deps.doc,
        onKind: (watch) => {
          if (session === s && gens.isCurrentFolder(s.held)) {
            store.setState({ watch });
          }
        },
        onLost: () => {
          if (session === s && gens.isCurrentFolder(s.held)) folderLost(s);
        },
      },
    );
  }

  /** Keeps the last model on screen and says the folder cannot be read (FR-07). */
  function folderLost(s: Session): void {
    stopWatching(s);
    store.setState({
      watch: 'off',
      switching: null,
      folderLost: true,
      notices: showNotice(store.getState().notices, { kind: 'folder-lost' }),
    });
  }

  /** Back to the start screen: the folder could not be read when opened (P-09). */
  function lostOnOpen(s: Session, state: Exclude<RootState, 'alive'>): void {
    stopWatching(s);
    session = null;
    editing.detach();
    editing.setPermission('none');
    memoryWriter.discard();
    store.setState({
      ...clearedModel(),
      status: 'start',
      folder: null,
      remembered:
        s.folder.kind === 'picked'
          ? {
              name: s.folder.name,
              handle: s.folder.handle,
              access: state === 'denied' ? 'denied' : 'missing',
            }
          : null,
    });
  }

  /** The model list with the names known of each model (decision 12). */
  function modelList(s: Session, found: FoundModels) {
    return found.models.map((dir) => {
      const name = own(s.memory.models, dir)?.name;
      return name === undefined ? { dir } : { dir, name };
    });
  }

  /** The model's name as read, if it has one. */
  function nameOf(read: ModelRead): string | undefined {
    const name = read.model.manifest?.data.name;
    return typeof name === 'string' ? name : undefined;
  }

  /** Learns the model's name for the model list (decision 12). */
  function learnName(s: Session, read: ModelRead): void {
    const name = nameOf(read);
    if (name === undefined) return;
    const entry = own(s.memory.models, read.dir) ?? { tabs: [] };
    s.memory.models = withOwn<RememberedModel>(s.memory.models, read.dir, {
      ...entry,
      name,
    });
  }

  /** Shows a model just chosen, with its remembered view (FR-06, FR-08). */
  function showModel(
    s: Session,
    read: ModelRead,
    reason: ResetReason,
    extra: Partial<AppState> = {},
  ) {
    learnName(s, read);
    s.found = read.found;
    s.lastRead = undefined;
    attachEditor(s, read, reason);
    const notices = withModelNotices(
      closeNotice(store.getState().notices, 'reload-error'),
      modelNotices(read.model, s.closed),
    );
    store.setState({
      status: read.model.manifest === undefined ? 'model-error' : 'ready',
      models: modelList(s, read.found),
      model: read.dir,
      switching: null,
      loaded: { model: read.model, issues: read.issues },
      selection: null,
      relationship: null,
      newEntity: null,
      deleting: null,
      relating: null,
      ...NO_COMPARISON,
      // Another model has other words; the tab and the kind stay.
      dictionary: { ...store.getState().dictionary, item: null },
      focus: null,
      issues: countIssues(read.issues),
      ...restoreView(read.model, own(s.memory.models, read.dir)),
      ...extra,
      // Another model: the bands of the one left go (F10 FR-16).
      notices: leftModelNotices(extra.notices ?? notices),
    });
    markShown();
  }

  /** The first-screen marks follow what the state now shows (P-45). */
  function markShown(): void {
    if (store.getState().status === 'ready') markModelLoaded();
    else dropModelLoaded();
  }

  /** Begins a new folder: the generations rise and what ran on the old one stops (FR-08). */
  function beginFolder(folder: {
    kind: 'picked' | 'opfs';
    name: string;
  }): Held {
    const held = gens.nextFolder();
    // An address another folder took is not this one's (FR-09).
    if (kept !== null) {
      if (kept.folder === null) kept = { ...kept, folder: held.folder };
      else kept = null;
    }
    choice = null;
    owed = false;
    forcing = null;
    editing.detach();
    editing.setPermission('none');
    editing.clearLog();
    if (session !== null) {
      stopWatching(session);
      // What it holds in memory, written or not: the same folder reopened keeps it (P-08).
      outgoing = { folder: session.folder, memory: session.memory };
    } else {
      outgoing = undefined;
    }
    session = null;
    memoryWriter.discard();
    lastMemoryKey = undefined;
    store.setState({
      ...clearedModel(),
      status: 'loading',
      folder: { kind: folder.kind, name: folder.name },
      remembered: null,
      dropRefused: false,
      exampleError: null,
    });
    return held;
  }

  /** Whether two remembered folders are the same folder. */
  async function isSame(
    before: RememberedFolder,
    folder: RememberedFolder,
  ): Promise<boolean> {
    if (before.kind !== folder.kind) return false;
    if (before.kind === 'opfs' || folder.kind === 'opfs') {
      return before.name === folder.name;
    }
    try {
      return await files.sameFolder(before.handle, folder.handle);
    } catch {
      return false;
    }
  }

  /** Whether `folder` is the remembered one, whose memory carries over (P-08). */
  async function isRemembered(folder: RememberedFolder): Promise<boolean> {
    const before = parseRememberedFolder(await readMemory(kv, FOLDER_KEY));
    return before !== undefined && (await isSame(before, folder));
  }

  /**
   * Opens a folder whose handle is in hand. `keep` carries the memory over,
   * `same` only when it is the remembered folder, `reset` never (P-08).
   */
  function openRoot(
    root: FileSystemDirectoryHandle,
    folder: RememberedFolder,
    memory: 'keep' | 'same' | 'reset',
    started?: Held,
    asked?: number,
  ): Promise<void> {
    const open = (held: Held) => {
      const left = outgoing;
      outgoing = undefined;
      return track(held, () => loadFolder(held, root, folder, memory, left));
    };
    if (started !== undefined) return open(started);
    // The handle is in hand; the folder is begun only once the edits are settled (F10 FR-06).
    return beforeLeave(
      () => (disposed ? Promise.resolve() : open(beginFolder(folder))),
      'folder',
      asked,
    );
  }

  async function loadFolder(
    held: Held,
    root: FileSystemDirectoryHandle,
    folder: RememberedFolder,
    keep: 'keep' | 'same' | 'reset',
    left?: { folder: RememberedFolder; memory: RememberedState },
  ): Promise<void> {
    try {
      // The folder left open just now, if it is this one: its memory in hand
      // is newer than any write still waiting (P-08).
      const reopened =
        keep !== 'reset' &&
        left !== undefined &&
        (await isSame(left.folder, folder));
      check(held);
      const carried =
        reopened ||
        keep === 'keep' ||
        (keep === 'same' && (await isRemembered(folder)));
      check(held);
      const remembered = reopened
        ? structuredClone(left.memory)
        : carried
          ? parseRememberedState(await readMemory(kv, STATE_KEY))
          : undefined;
      check(held);
      const place: WritePlace = { opfs: folder.kind === 'opfs' };
      // Known without asking (F10 FR-05); a failing query is `prompt`.
      const access = await files
        .writePermission(root, place)
        .catch((): WriteAccess => 'prompt');
      check(held);
      const s: Session = {
        held,
        root,
        fs: files.fsFor(root),
        folder,
        place,
        memory: remembered ?? emptyState(),
        closed: new Set(),
      };
      const begun = commit(held, () => {
        session = s;
        editing.setPermission(access);
        store.setState({
          rightPanelWidth: clampPanelWidth(
            s.memory.rightPanelWidth ?? RIGHT_PANEL_WIDTH,
          ),
          rightPanelOpen: s.memory.rightPanelOpen ?? true,
        });
      });
      if (!begun) return;
      await openModels(held, s);
      await lookForMerge(s);
    } catch (error) {
      // Never thrown on: `onFolderGranted` calls this with `void` (FR-07).
      failed(held, error);
    }
  }

  /** An unforeseen failure of the current work: shown as the reload band, never thrown (FR-07). */
  function failed(held: Held, error: unknown): void {
    if (error instanceof Stale) return;
    commit(held, () => {
      store.setState({
        ...(store.getState().status === 'loading'
          ? { status: 'model-error' as const }
          : {}),
        notices: showNotice(store.getState().notices, {
          kind: 'reload-error',
          reason: noticeReason(error),
        }),
      });
      if (store.getState().status === 'model-error') dropModelLoaded();
    });
  }

  /**
   * `action` as the screen calls it, with `void`: it never rejects. Its
   * failure belongs to the generations once its synchronous part has run (a
   * folder it began is its own); a newer choice drops it.
   */
  function settled<A extends unknown[]>(
    action: (...args: A) => Promise<void>,
  ): (...args: A) => Promise<void> {
    return (...args) => {
      let running: Promise<void>;
      try {
        running = action(...args);
      } catch (error) {
        running = Promise.reject(error);
      }
      const held = gens.current();
      return running.catch((error: unknown) => failed(held, error));
    };
  }

  /** Finds the models and reads the chosen one (FR-03 "연 뒤", FR-06). */
  async function openModels(held: Held, s: Session): Promise<void> {
    let found: FoundModels;
    let read: ModelRead | undefined;
    let address: Address | undefined;
    let missing: 'model' | undefined;
    try {
      found = await attempt(held, s, () => findModels(s.fs, ''));
      if (found.models.length === 0) {
        const state = await probe(s);
        if (state !== 'alive') throw new Lost(state);
        commit(held, () => {
          s.found = found;
          s.lastRead = JSON.stringify([found.models]);
          store.setState({ status: 'no-model' });
          remember();
          startWatching(s);
        });
        return;
      }
      // Read, not taken: it stays until a model shows (FR-09).
      const chosen = commit(held, () => {
        const from = kept === null ? {} : readAddress(kept.hash, found.models);
        address = from.address;
        missing = from.missing;
      });
      if (!chosen) return;
      const last = s.memory.lastModel;
      const dir =
        address?.model ??
        (last !== undefined && found.models.includes(last)
          ? last
          : found.models[0]);
      commit(held, () =>
        store.setState({ models: modelList(s, found), model: dir }),
      );
      try {
        read = await attempt(held, s, () => readModel(s, found, dir));
      } catch (error) {
        if (error instanceof Stale || error instanceof Lost) throw error;
        // P-11: the model could not be read; watching may bring it back.
        commit(held, () => {
          s.found = found;
          openFailed(error);
          startWatching(s);
        });
        return;
      }
    } catch (error) {
      if (error instanceof Stale) return;
      if (error instanceof Lost) {
        const { state } = error;
        commit(held, () => lostOnOpen(s, state));
        return;
      }
      // P-11, P-16: the folder is there but could not be read; the next signal tries again.
      commit(held, () => {
        openFailed(error);
        startWatching(s);
      });
      return;
    }
    const shown = read;
    commit(held, () => {
      showModel(s, shown, 'open');
      if (!applyKeptAddress(shown.found)) applyAddress(address, missing);
      startWatching(s);
    });
  }

  /** The folder was opened but its model could not be read (P-11, P-16). */
  function openFailed(error: unknown): void {
    store.setState({
      status: 'model-error',
      notices: showNotice(store.getState().notices, {
        kind: 'reload-error',
        reason: noticeReason(error),
      }),
    });
    dropModelLoaded();
  }

  async function readVersions(): Promise<void> {
    const s = session;
    if (s === null) return;
    const held = gens.current();
    void track(held, () => lookForMerge(s));
    try {
      const versions = await track(held, () => files.gitVersions(s.root));
      commit(held, () => store.setState({ versions: versions ?? 'none' }));
    } catch (error) {
      commit(held, () =>
        store.setState({
          versions: 'none',
          compareError: `Git 저장소를 읽지 못했습니다: ${noticeReason(error)}`,
        }),
      );
    }
  }

  /**
   * Whether Git waits in a merge (merge-screen FR-01): told once in a band,
   * and in the changes tab as long as it waits. The watcher leaves `.git`
   * out, but a merge changes the model's files too, or the tab is opened.
   */
  async function lookForMerge(s: Session): Promise<void> {
    const found = await files.gitMerge(s.root).then(
      (merge) => merge && { kind: merge.kind, key: keyOf(merge) },
      // Told too: the dialog says why, and what to do instead.
      (error: unknown) =>
        error instanceof UnreadMerge
          ? { kind: error.kind, key: `${error.kind}:unread:${error.theirs}` }
          : null,
    );
    if (disposed || session !== s) return;
    const { stoppedMerge, notices } = store.getState();
    if (found === null) {
      s.mergeTold = undefined;
      if (stoppedMerge !== null) {
        store.setState({
          stoppedMerge: null,
          notices: closeNotice(notices, 'merge-stopped'),
        });
      }
      return;
    }
    const { key } = found;
    if (stoppedMerge?.key !== key) {
      store.setState({ stoppedMerge: { kind: found.kind, key } });
    }
    if (s.mergeTold === key || s.memory.mergeDone === key) return;
    s.mergeTold = key;
    store.setState({
      notices: showNotice(store.getState().notices, {
        kind: 'merge-stopped',
        what: found.kind,
      }),
    });
  }

  const NO_FOLDER = '폴더가 닫혔거나 다른 것을 열었습니다.';

  /** `work` on the opened folder; its answer when the folder was left meanwhile, or it failed. */
  async function merging<T>(
    work: (s: Session, held: Held) => Promise<T>,
  ): Promise<T | { ok: false; message: string }> {
    const s = session;
    if (s === null) return { ok: false, message: NO_FOLDER };
    const held = gens.current();
    try {
      return await track(held, () => work(s, held));
    } catch (error) {
      return {
        ok: false,
        message: error instanceof Stale ? NO_FOLDER : unreadText(error),
      };
    }
  }

  const openMerge = (start?: string): Promise<MergeOpened> =>
    merging(async (s) => openStoppedMerge(await files.gitMerge(s.root), start));

  const planMerge = (
    merge: MergeSession,
    merged: FolderMergeResult,
  ): Promise<MergePlanned> =>
    merging((s) => planStoppedMerge(merge, merged, s.fs));

  const writeMerge = (
    merge: MergeSession,
    merged: FolderMergeResult,
    shown: FolderMergePlan,
  ): Promise<MergeWritten> =>
    merging(async (s, held): Promise<MergeWritten> => {
      // First, within the click.
      if (!(await writable(s, held))) {
        return { ok: false, message: '이 폴더에 쓸 권한이 없습니다.' };
      }
      // No edit comes between what is looked at here and the writing.
      editing.block(true);
      try {
        while (editing.busy()) await editing.idle();
        if (editing.pending() || editing.halted()) {
          return {
            ok: false,
            message: '저장하지 못한 편집이 있습니다. 먼저 저장하세요.',
          };
        }
        const now = await files.gitMerge(s.root);
        if (now === null || keyOf(now) !== merge.key) {
          return {
            ok: false,
            message:
              'Git의 병합이 그 사이에 끝났거나 바뀌었습니다. 창을 닫고 다시 여세요.',
          };
        }
        const planned = await planStoppedMerge(merge, merged, s.fs);
        if (!planned.ok) return planned;
        if (!samePlan(planned.plan, shown)) {
          return {
            ok: false,
            message:
              '폴더의 파일이 그 사이에 바뀌었습니다. 쓸 파일을 다시 확인하세요.',
            plan: planned.plan,
          };
        }
        check(held);
        const written = await writePlan(planned.plan, s.fs);
        if (session !== s) return written;
        if (written.ok) {
          s.memory.mergeDone = merge.key;
          remember();
          store.setState({
            notices: closeNotice(store.getState().notices, 'merge-stopped'),
          });
        }
        return written;
      } finally {
        editing.block(false);
        s.collector?.signal();
      }
    });

  // The comparison asked last: one that took longer to read is dropped.
  let comparisonsAsked = 0;

  async function compareWith(ref: string, name: string): Promise<void> {
    const s = session;
    const dir = store.getState().model;
    // While another model is being read, this one's comparison would come up on it.
    if (s === null || dir === null || store.getState().switching !== null) {
      return;
    }
    const held = gens.current();
    comparisonsAsked += 1;
    const asked = comparisonsAsked;
    const finish = (change: Partial<AppState>) => {
      if (disposed || asked !== comparisonsAsked) return;
      const current = commit(held, () =>
        store.setState({ comparing: false, ...change }),
      );
      // Dropped for a switch, which may yet leave this model shown.
      if (!current) store.setState({ comparing: false });
    };
    store.setState({ comparing: true, compareError: null });
    try {
      const before = await track(held, async () =>
        modelAt(await files.gitVersion(s.root, ref), name, s.fs, dir),
      );
      finish({
        compare: { kind: 'version', name, before },
        newEntity: null,
        dictionary: { ...store.getState().dictionary, item: null },
      });
    } catch (error) {
      finish({ compareError: `비교하지 못했습니다: ${noticeReason(error)}` });
    }
  }

  /**
   * The changeset files of the open model, read again (F14). The watcher
   * leaves `.erdmaker` out, as they are no part of the model, so the screen
   * asks for this on its own; it is no work `whenIdle()` waits for.
   */
  async function refreshChangesets(): Promise<void> {
    const s = session;
    const dir = store.getState().model;
    if (s === null || dir === null || store.getState().folderLost) return;
    const held = gens.current();
    const next: ChangesetFile[] = [];
    try {
      for (const id of await listChangesetIds(s.fs, dir)) {
        const text = await readChangesetText(s.fs, dir, id);
        if (text !== undefined) next.push({ id, text });
      }
    } catch {
      // Being written, or the folder just went: the next look tells.
      return;
    }
    commit(held, () => {
      const { changesets, compare } = store.getState();
      if (JSON.stringify(changesets) === JSON.stringify(next)) return;
      store.setState({ changesets: next });
      if (
        compare?.kind === 'changeset' &&
        !next.some(({ id }) => id === compare.id)
      ) {
        store.getState().endCompare();
      }
    });
  }

  /** Whether the changeset file still says what the person saw; else shows what it says now. */
  async function asSeen(
    s: Session,
    held: Held,
    dir: string,
    id: string,
    text: string,
  ): Promise<boolean> {
    const now = await readChangesetText(s.fs, dir, id);
    check(held);
    if (now === text) return true;
    await refreshChangesets();
    check(held);
    editing.refuse('변경안이 그 사이에 바뀌었습니다. 다시 확인해 주세요');
    return false;
  }

  /** Asks for the write permission when it is still to be asked; call it first after a click. */
  async function writable(s: Session, held: Held): Promise<boolean> {
    if (store.getState().edit.permission === 'granted') return true;
    const access = await files.askWritePermission(s.root, s.place);
    check(held);
    editing.setPermission(access);
    if (access === 'granted') return true;
    store.setState({
      notices: showNotice(store.getState().notices, { kind: 'permission' }),
    });
    return false;
  }

  /**
   * The changesets accepted whose edit is not written yet, by id, and the
   * last line of the command log then.
   */
  const accepted = new Map<string, { text: string; seq: number }>();

  const lastSeq = () => editing.commands().at(-1)?.seq ?? 0;

  /** All edits are written: the files of the changesets accepted go, but for one whose edit may be taken back. */
  async function settleAccepted(): Promise<void> {
    const s = session;
    const dir = store.getState().model;
    if (accepted.size === 0 || s === null || dir === null) return;
    const log = editing.commands();
    const written = [...accepted].filter(
      ([, { seq }]) =>
        !log.some((line) => line.seq > seq && line.kind !== 'execute'),
    );
    accepted.clear();
    const held = gens.current();
    await track(held, async () => {
      for (const [id, { text }] of written) {
        // Added to while this ran: what was added must not go with the file.
        if (!(await asSeen(s, held, dir, id, text))) continue;
        try {
          await removeChangeset(s.fs, dir, id);
        } catch {
          check(held);
          editing.refuse(
            '변경안은 적용했지만 그 파일을 지우지 못했습니다. "거절"로 지우세요',
          );
        }
      }
      await refreshChangesets();
    });
  }

  async function acceptChangeset(id: string, text: string): Promise<void> {
    const s = session;
    const dir = store.getState().model;
    if (s === null || dir === null) return;
    const held = gens.current();
    await track(held, async () => {
      if (!(await writable(s, held))) return;
      // Nothing is waited for from here to the edit: what runs is what was seen.
      if (!(await asSeen(s, held, dir, id, text))) return;
      const model = store.getState().loaded?.model;
      if (model === undefined) return;
      const run = evaluateChangeset(
        model,
        id,
        text,
        store.getState().takenFiles,
      );
      if (!run.ok) {
        editing.refuse(run.message);
        return;
      }
      // Edits are not taken while comparing.
      store.getState().endCompare();
      const { commands } = run.changeset;
      const result = await editing.run(
        'execute',
        { type: 'batch', commands },
        'ui',
      );
      if (!result.ok) return;
      accepted.set(id, { text, seq: lastSeq() });
      while (editing.busy()) await editing.idle();
      check(held);
      // Not written (a failure, a conflict): the file stays until it is.
      if (editing.pending() || editing.halted()) return;
      await settleAccepted();
    });
  }

  async function rejectChangeset(id: string, text: string): Promise<void> {
    const s = session;
    const dir = store.getState().model;
    if (s === null || dir === null) return;
    const held = gens.current();
    await track(held, async () => {
      if (!(await writable(s, held))) return;
      if (!(await asSeen(s, held, dir, id, text))) return;
      await removeChangeset(s.fs, dir, id);
      await refreshChangesets();
    });
  }

  async function openFolder(): Promise<void> {
    // The picker is asked for before any await: it needs the click's activation.
    const picking = files.pickFolder(deps.win);
    // Its place among the leaves is when it was asked, not when the picker answers (2.18).
    const asked = askLeave();
    const handle = await picking.catch(() => null);
    if (handle === null || disposed) return;
    await openRoot(
      handle,
      { kind: 'picked', name: handle.name, handle },
      'same',
      undefined,
      asked,
    );
  }

  async function createModel(model: ReadonlyModel): Promise<CreateResult> {
    // As `openFolder`: the picker first, and its place among the leaves.
    const picking = files.pickFolder(deps.win, 'readwrite');
    const asked = askLeave();
    const handle = await picking.catch(() => null);
    if (handle === null || disposed) {
      return { ok: false, reason: 'cancelled', message: '' };
    }
    const result = await createModelFolder(files.fsFor(handle), model);
    if (!result.ok || disposed) return result;
    store.setState({ ddl: null });
    const opened = openRoot(
      handle,
      { kind: 'picked', name: handle.name, handle },
      'reset',
      undefined,
      asked,
    );
    await settled(() => opened)();
    return result;
  }

  async function openDropped(
    items: ArrayLike<DataTransferItem>,
  ): Promise<void> {
    // Asked within the drop event: the items stop answering once it ends.
    const dropping = files.folderFromDrop(items);
    const asked = askLeave();
    const handle = await dropping.catch((): 'not-folder' => 'not-folder');
    if (disposed) return;
    // The leaves are ordered by the ticket alone (FR-06, 2.18): a leave asked
    // after this one wins, whichever handle came first; `beforeLeave` drops it.
    if (handle === 'not-folder') {
      if (asked === asks && store.getState().status === 'start') {
        store.setState({ dropRefused: true });
      }
      return;
    }
    await openRoot(
      handle,
      { kind: 'picked', name: handle.name, handle },
      'same',
      undefined,
      asked,
    );
  }

  function openExample(): Promise<void> {
    // The copy replaces the OPFS folder: not before leaving is settled (F10 FR-06).
    return beforeLeave(
      () => (disposed ? Promise.resolve() : copyAndOpen()),
      'folder',
    );
  }

  function copyAndOpen(): Promise<void> {
    const folder: RememberedFolder = { kind: 'opfs', name: EXAMPLE_FOLDER };
    // The generation rises before copying (FR-08): the copy is this open's work.
    const held = beginFolder(folder);
    return track(held, async () => {
      let root: FileSystemDirectoryHandle;
      try {
        const json = await fetchExample();
        check(held);
        const opfs = await files.getOpfsRoot();
        check(held);
        root = await files.copyExample(json, opfs);
        check(held);
      } catch (error) {
        // Back to the start screen with the reason (P-15).
        commit(held, () =>
          store.setState({
            ...clearedModel(),
            status: 'start',
            folder: null,
            exampleError: reason(error),
          }),
        );
        return;
      }
      await loadFolder(held, root, folder, 'reset');
    });
  }

  async function openOpfsFolder(name: string): Promise<void> {
    const asked = askLeave();
    const root = await files.openOpfs(name);
    // Ordered by the ticket alone (FR-06, 2.18), as `openDropped`.
    if (disposed) return;
    await openRoot(root, { kind: 'opfs', name }, 'same', undefined, asked);
  }

  async function reopenLost(): Promise<void> {
    const s = session;
    if (s === null) return;
    // Ordered by the ticket alone (FR-06, 2.18), as `openDropped`: an open
    // asked earlier whose handle came first does not drop this one.
    if (s.folder.kind === 'picked') {
      // Asked before any await: it needs the click's activation (FR-03).
      const asking = files.requestReadAccess(s.folder.handle);
      const asked = askLeave();
      const access = await asking.catch((): ReadAccess => 'denied');
      if (access !== 'granted' || disposed) return;
      await openRoot(s.folder.handle, s.folder, 'keep', undefined, asked);
      return;
    }
    const asked = askLeave();
    let root: FileSystemDirectoryHandle;
    try {
      root = await files.openOpfs(s.folder.name);
    } catch {
      // Still not there: the band stays (FR-07).
      return;
    }
    if (disposed) return;
    await openRoot(root, s.folder, 'keep', undefined, asked);
  }

  function selectModel(dir: string, address?: Address): Promise<void> {
    const s = session;
    if (s === null || s.found === undefined || !s.found.models.includes(dir)) {
      return Promise.resolve();
    }
    return beforeLeave(() => switchModel(s, dir, address), 'model');
  }

  function switchModel(
    s: Session,
    dir: string,
    address: Address | undefined,
  ): Promise<void> {
    const found = s.found;
    if (session !== s || disposed || !found?.models.includes(dir)) {
      return Promise.resolve();
    }
    const held = gens.nextModel();
    choice = { model: held.model, dir, address };
    store.setState({ switching: dir });
    return track(held, async () => {
      let read: ModelRead;
      try {
        read = await attempt(held, s, () => readModel(s, found, dir));
        check(held);
      } catch (error) {
        if (error instanceof Stale) return;
        if (error instanceof Lost) {
          commit(held, () => folderLost(s));
          return;
        }
        commit(held, () =>
          store.setState({
            switching: null,
            notices: showNotice(store.getState().notices, {
              kind: 'reload-error',
              reason: noticeReason(error),
            }),
          }),
        );
        return;
      }
      commit(held, () => {
        choice = null;
        showModel(s, read, 'switch');
        if (address !== undefined) applyAddress(address, undefined);
      });
    });
  }

  /** One reload of the opened folder (FR-07); the collector never overlaps two. */
  function reload(): Promise<void> {
    const s = session;
    const held = gens.current();
    if (s === null || !gens.isCurrentFolder(s.held)) return Promise.resolve();
    if (forcing === null && (editing.pending() || editing.busy())) {
      // Edits not yet written: read once they are (F10 FR-07 "언제 읽나").
      owed = true;
      return Promise.resolve();
    }
    return track(held, (task) => reloadFolder(s, task));
  }

  /**
   * Whether a reload begun at `begun` is overtaken by the saves (F10 FR-07
   * 1번): a write began since, or edits are not yet written. Then it owes one
   * more once they are. One begun before the edits were dropped is dropped
   * for the reload that was asked then.
   */
  function overtaken(begun: { writes: number; forced: number }): boolean {
    if (forcing !== null) return begun.forced !== forced;
    if (
      editing.writes() !== begun.writes ||
      editing.pending() ||
      editing.busy()
    ) {
      if (editing.pending() || editing.busy()) owed = true;
      // Written meanwhile and nothing left: the one more read is now.
      else session?.collector?.signal();
      return true;
    }
    return false;
  }

  async function reloadFolder(s: Session, task: Task): Promise<void> {
    const held = task.held;
    const begun = { writes: editing.writes(), forced };
    let result:
      { found: FoundModels; read?: ModelRead; chosen?: string } | undefined;
    try {
      result = await attempt(held, s, async () => {
        const first = await probe(s);
        check(held);
        if (first !== 'alive') throw new Lost(first);
        const found = await findModels(s.fs, '');
        check(held);
        // The model being switched to, else the one shown, else the first (FR-06).
        const { switching, model } = store.getState();
        let read: ModelRead | undefined;
        let chosen: string | undefined;
        if (found.models.length > 0) {
          chosen = [switching, model].find(
            (dir): dir is string => dir !== null && found.models.includes(dir),
          );
          chosen ??= found.models[0];
          read = await readModel(s, found, chosen);
          check(held);
        }
        // Read again before writing: a folder gone meanwhile reads as empty (FR-07).
        const second = await probe(s);
        check(held);
        if (second !== 'alive') throw new Lost(second);
        return { found, read, chosen };
      });
    } catch (error) {
      if (dropped(s, held)) return;
      if (error instanceof Lost) {
        commit(held, () => folderLost(s));
        return;
      }
      // As on success: a read the saves overtook is no failure; the owed one reads again (FR-07).
      if (gens.isCurrent(held) && overtaken(begun)) return;
      commit(held, () =>
        store.setState({
          notices: showNotice(store.getState().notices, {
            kind: 'reload-error',
            reason: noticeReason(error),
          }),
        }),
      );
      return;
    }
    // Checked right before writing (FR-08): microtasks have run since the last check.
    if (dropped(s, held)) return;
    if (gens.isCurrent(held) && overtaken(begun)) return;
    const read = result;
    commit(held, () => applyReload(s, task, read));
    await lookForMerge(s);
  }

  /** Whether a reload holding `held` is overtaken; one dropped for a newer model counts as a signal (FR-08). */
  function dropped(s: Session, held: Held): boolean {
    const standing = gens.standing(held);
    if (standing === 'folder-changed') return true;
    if (standing === 'model-changed') {
      s.collector?.signal();
      return true;
    }
    return false;
  }

  /**
   * Applies a reload. Its three ways to raise the model generation need no
   * `beforeLeave()` wait: a reload is applied only with nothing to write and
   * no write under way (`overtaken`), which is what that wait ends in.
   */
  function applyReload(
    s: Session,
    task: Task,
    result: { found: FoundModels; read?: ModelRead; chosen?: string },
  ): void {
    const state = store.getState();
    const reloads = state.reloads + 1;
    const notices = closeNotice(state.notices, 'reload-error');
    const { found, read } = result;
    if (state.switching !== null && read?.dir !== state.switching) {
      // The model being switched to is gone: that switch is dropped (FR-08).
      task.held = gens.nextModel();
      choice = null;
      store.setState({ switching: null });
    }
    if (read === undefined) {
      // The folder is there and holds no model (FR-07).
      const key = JSON.stringify([found.models]);
      if (key === s.lastRead) {
        store.setState({ reloads, notices });
        return;
      }
      s.found = found;
      s.lastRead = key;
      forcing = null;
      editing.detach();
      store.setState({
        ...clearedModel(),
        status: 'no-model',
        watch: state.watch,
        revision: state.revision + 1,
        reloads,
        notices: withModelNotices(notices, []),
      });
      dropModelLoaded();
      return;
    }
    if (read.dir === state.switching) {
      // The reload read the model being switched to, newer than the switch's
      // own read: the switch is dropped and this read is shown (FR-08), with
      // the address that chose it (FR-09).
      const asked =
        choice !== null &&
        choice.dir === read.dir &&
        choice.model === gens.current().model
          ? choice.address
          : undefined;
      choice = null;
      task.held = gens.nextModel();
      showModel(s, read, 'switch', { reloads });
      if (asked !== undefined) applyAddress(asked, undefined);
      return;
    }
    if (read.dir !== state.model || state.loaded === null) {
      // Another model now, or one unreadable until now (P-11): it shows with
      // its remembered view and the generation of models rises (FR-08).
      task.held = gens.nextModel();
      // The model shown is no longer in the list: the switch and the shown
      // model are the first choices of the read (FR-07).
      const moved =
        state.model !== null && state.loaded !== null
          ? showNotice(notices, {
              kind: 'model-moved',
              from: state.model,
              to: modelLabel({
                dir: read.dir,
                name: nameOf(read) ?? own(s.memory.models, read.dir)?.name,
              }),
            })
          : notices;
      showModel(s, read, state.loaded === null ? 'open' : 'switch', {
        revision: state.revision + 1,
        reloads,
        notices: withModelNotices(moved, modelNotices(read.model, s.closed)),
      });
      // The first model shown takes an address that came meanwhile (FR-09).
      if (state.loaded === null) applyKeptAddress(found);
      return;
    }
    learnName(s, read);
    s.found = found;
    const record = editing.record();
    const kept = editing.model();
    const why = forcing;
    if (
      why === null &&
      record !== undefined &&
      kept !== undefined &&
      !isOutsideChange(record, read.reading, kept, read.model)
    ) {
      // What the screen wrote or read before (F10 FR-07 3번): the editor, its
      // history and the model stay; the list and the issues may be newer.
      record.replace(read.reading);
      editing.reread(read.loadIssues, read.projectIssues);
      const models = modelList(s, found);
      const change: Partial<AppState> = { reloads, notices };
      if (JSON.stringify(models) !== JSON.stringify(state.models)) {
        change.models = models;
      }
      if (
        state.loaded.model !== kept ||
        !sameIssues(read.issues, state.loaded.issues)
      ) {
        change.loaded = { model: kept, issues: read.issues };
        change.issues = countIssues(read.issues);
      }
      store.setState(change);
      return;
    }
    // An outside change, or edits dropped (F10 FR-07 4번): a new editor over
    // what was read, the view kept. The band says the history went (FR-16).
    const cleared = why === 'conflict' || (why === null && editing.history());
    attachEditor(s, read, why ?? 'external');
    const shown = withModelNotices(notices, modelNotices(read.model, s.closed));
    store.setState({
      status: read.model.manifest === undefined ? 'model-error' : 'ready',
      models: modelList(s, found),
      loaded: { model: read.model, issues: read.issues },
      issues: countIssues(read.issues),
      ...keepView(state, read.model),
      revision: state.revision + 1,
      reloads,
      notices: cleared ? showNotice(shown, { kind: 'external-change' }) : shown,
    });
    markShown();
  }

  async function start(): Promise<void> {
    if (store.getState().status !== 'start') return;
    const held = gens.current();
    const asked = askLeave();
    // Ordered by the ticket alone (FR-06, 2.18): only a leave asked later
    // and already entered drops this one, not a generation raised meanwhile.
    const dropped = () => disposed || asked < entered;
    await track(held, async () => {
      const folder = parseRememberedFolder(await readMemory(kv, FOLDER_KEY));
      if (folder === undefined || dropped()) return;
      if (folder.kind === 'opfs') {
        let root: FileSystemDirectoryHandle;
        try {
          root = await files.openOpfs(folder.name);
        } catch {
          return;
        }
        if (dropped()) return;
        await openRoot(root, folder, 'keep', undefined, asked);
        return;
      }
      let access: ReadAccess;
      try {
        access = await files.queryReadAccess(folder.handle);
      } catch {
        access = 'denied';
      }
      if (dropped()) return;
      if (access === 'granted') {
        let state: RootState;
        try {
          state = await files.probeRoot(folder.handle);
        } catch {
          state = 'denied';
        }
        if (dropped()) return;
        if (state === 'alive') {
          await openRoot(folder.handle, folder, 'keep', undefined, asked);
          return;
        }
        commit(held, () =>
          store.setState({
            remembered: {
              name: folder.name,
              handle: folder.handle,
              access: state === 'denied' ? 'denied' : 'missing',
            },
          }),
        );
        return;
      }
      commit(held, () =>
        store.setState({
          remembered: {
            name: folder.name,
            handle: folder.handle,
            access: access === 'prompt' ? 'prompt' : 'denied',
          },
        }),
      );
    });
  }

  /** Whether work of the current generations is under way or waiting (appendix I.1). */
  function busy(): boolean {
    for (const task of tasks) if (gens.isCurrent(task.held)) return true;
    return (
      (session?.collector?.pending() ?? false) ||
      [...retries.values()].some((retry) => gens.isCurrent(retry.held)) ||
      memoryWriter.busy() ||
      // A write under way; a halted one waits for the user, not for work (F10 FR-18).
      editing.busy() ||
      // A write permission request: its answer may start a write (F10 FR-05).
      editing.waiting()
    );
  }

  async function whenIdle(): Promise<void> {
    for (;;) {
      if (disposed) return;
      if (busy()) {
        await new Promise<void>((resolve) => waiters.push(resolve));
        continue;
      }
      const before = changes;
      const { folder, model } = gens.current();
      await deps.frames();
      const now = gens.current();
      if (
        !busy() &&
        changes === before &&
        now.folder === folder &&
        now.model === model
      ) {
        return;
      }
    }
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    unsaved?.done();
    unsaved = null;
    gens.close();
    if (session !== null) stopWatching(session);
    clearRetries();
    memoryWriter.stop();
    editing.dispose();
    unsubscribe();
    deps.win.removeEventListener('hashchange', onHashChange);
    notify();
  }

  return {
    store,
    start,
    openOpfsFolder,
    whenIdle,
    commands: () => editing.commands(),
    dispose,
  };
}
